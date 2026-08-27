/**
 * pymupdf-client.ts
 * ─────────────────
 * HTTP client for the PyMuPDF redaction sidecar.
 *
 * Instead of doing brittle in-process PDF stream scrubbing (the old redact.ts
 * approach), we send the PDF + PII strings to a Python microservice that uses
 * PyMuPDF's native `page.apply_redactions()` — which permanently removes
 * underlying text from content streams, XRef tables, and metadata.
 *
 * The sidecar runs at PYMUPDF_URL (default: http://localhost:8100).
 */

/** Base URL of the PyMuPDF sidecar. Defaults to localhost for local dev. */
const PYMUPDF_URL = process.env.PYMUPDF_URL || "http://localhost:8100";

/** Request timeout in milliseconds (redaction of large PDFs can take a few seconds). */
const TIMEOUT_MS = 30_000;

/** Number of retry attempts if the sidecar request fails. */
const MAX_RETRIES = 2;

/** Delay between retries in milliseconds. */
const RETRY_DELAY_MS = 500;

/**
 * Check if the PyMuPDF sidecar is reachable and healthy.
 *
 * @returns An object with `ok: true` and version info, or `ok: false` with an error message.
 */
export async function checkSidecarHealth(): Promise<
  | { ok: true; pymupdfVersion: string; mupdfVersion: string }
  | { ok: false; error: string }
> {
  try {
    const res = await fetch(`${PYMUPDF_URL}/health`, {
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) {
      return { ok: false, error: `Health check returned ${res.status}` };
    }
    const data = (await res.json()) as {
      status: string;
      pymupdf_version: string;
      mupdf_version: string;
    };
    return {
      ok: true,
      pymupdfVersion: data.pymupdf_version,
      mupdfVersion: data.mupdf_version,
    };
  } catch (err) {
    return {
      ok: false,
      error: `PyMuPDF sidecar unreachable at ${PYMUPDF_URL}: ${err instanceof Error ? err.message : err}`,
    };
  }
}

/**
 * Send a PDF to the PyMuPDF sidecar for redaction.
 *
 * The sidecar will:
 * 1. Search every page for each PII string and mark redaction annotations
 * 2. Apply redactions — permanently removing underlying text/images from the PDF
 * 3. Scrub all metadata, JavaScript, XMP, embedded files, and tracking data
 * 4. Return a compact, forensically clean PDF
 *
 * @param pdfBuffer   - The original PDF file bytes
 * @param piiStrings  - Array of PII strings to find and redact (e.g. emails, names, phone numbers)
 * @returns The redacted PDF as a Buffer
 * @throws Error if the sidecar is unreachable or redaction fails after retries
 */
export async function redactWithPyMuPDF(
  pdfBuffer: Buffer,
  piiStrings: string[]
): Promise<Buffer> {
  if (!pdfBuffer || pdfBuffer.length === 0) {
    throw new Error("Empty PDF buffer provided to redactWithPyMuPDF");
  }

  // Filter out empty/very short strings that would cause excessive matches
  const filtered = piiStrings.filter((s) => s.trim().length > 2);
  if (filtered.length === 0) {
    console.warn("[pymupdf-client] No PII strings to redact — returning original PDF");
    return pdfBuffer;
  }

  let lastError: Error | undefined;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      // Build multipart/form-data with native FormData (available in Node 18+)
      const form = new FormData();

      // Attach the PDF file
      const blob = new Blob([new Uint8Array(pdfBuffer)], { type: "application/pdf" });
      form.append("file", blob, "input.pdf");

      // Attach the PII strings as a JSON array
      form.append("pii", JSON.stringify(filtered));

      const res = await fetch(`${PYMUPDF_URL}/redact`, {
        method: "POST",
        body: form,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });

      if (!res.ok) {
        // Try to parse error message from JSON body
        let detail = `HTTP ${res.status}`;
        try {
          const errBody = (await res.json()) as { error?: string };
          if (errBody.error) detail = errBody.error;
        } catch {
          // Body wasn't JSON — use status text
          detail = `HTTP ${res.status} ${res.statusText}`;
        }
        throw new Error(`PyMuPDF redaction failed: ${detail}`);
      }

      // Read response headers for logging
      const hits = res.headers.get("X-Redact-Hits");
      const pages = res.headers.get("X-Redact-Pages");
      const elapsed = res.headers.get("X-Redact-Elapsed-Ms");
      console.log(
        `[pymupdf-client] Redacted ${hits ?? "?"} hits across ${pages ?? "?"} pages in ${elapsed ?? "?"}ms`
      );

      // Convert response body to Buffer
      const arrayBuffer = await res.arrayBuffer();
      return Buffer.from(arrayBuffer);

    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));

      // Don't retry on client-side errors (bad input)
      if (lastError.message.includes("HTTP 4")) {
        throw lastError;
      }

      if (attempt < MAX_RETRIES) {
        console.warn(
          `[pymupdf-client] Attempt ${attempt + 1} failed, retrying in ${RETRY_DELAY_MS}ms:`,
          lastError.message
        );
        await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
      }
    }
  }

  throw new Error(
    `PyMuPDF redaction failed after ${MAX_RETRIES + 1} attempts. ` +
    `Is the sidecar running at ${PYMUPDF_URL}? ` +
    `Last error: ${lastError?.message}`
  );
}
