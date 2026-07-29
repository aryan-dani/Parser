import type { DocumentCorpus, ExtractMethod, OcrEngine } from "./types";
import { TEXT_THRESHOLD } from "./types";

export { TEXT_THRESHOLD };
export type { DocumentCorpus, ExtractMethod, OcrEngine };

const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const PHONE_RE =
  /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?)?\d{3,4}[\s.-]?\d{3,4}(?:[\s.-]?\d{1,4})?/g;

/** Full URLs with protocol */
const URL_PROTO_RE = /https?:\/\/[^\s<>"'）】\]|•]+/gi;
/** Bare domains commonly found on resumes (avoid matching Node.js / Express.js) */
const URL_BARE_RE =
  /(?:(?:www\.)?linkedin\.com\/in\/[a-zA-Z0-9\-_%]+|(?:www\.)?github\.com\/[a-zA-Z0-9\-_.]+|www\.[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?(?:\.[a-zA-Z]{2,})+(?:\/[^\s<>"'）】\]|•]*)?|forms\.gle\/[a-zA-Z0-9]+)/gi;

export function normalizeHintUrl(raw: string): string {
  let u = raw.trim().replace(/[.,);:]+$/, "");
  if (!u) return "";
  if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
  return u;
}

export function guessProbableName(text: string): string | undefined {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/^--- Page \d+ ---\s*/, "").trim())
    .filter(Boolean)
    .slice(0, 8);

  for (const line of lines) {
    if (line.length < 3 || line.length > 60) continue;
    if (/@|http|www\.|linkedin|github|\d{3,}/i.test(line)) continue;
    if (/^(professional|summary|experience|education|skills|projects|contact)/i.test(line)) {
      continue;
    }
    const words = line.split(/\s+/).filter(Boolean);
    if (words.length < 2 || words.length > 5) continue;
    // Prefer lines where most words start with a capital letter
    const capped = words.filter((w) => /^[A-ZÀ-ÖØ-Þ]/.test(w)).length;
    if (capped >= Math.ceil(words.length * 0.6)) return line.replace(/\s+/g, " ");
  }
  return undefined;
}

export function extractHints(text: string): DocumentCorpus["hints"] {
  const emails = [...new Set((text.match(EMAIL_RE) || []).map((e) => e.trim()))].slice(0, 5);
  const phones = [
    ...new Set(
      (text.match(PHONE_RE) || [])
        .map((p) => p.trim())
        .filter((p) => p.replace(/\D/g, "").length >= 10)
    ),
  ].slice(0, 5);

  const rawUrls = [
    ...(text.match(URL_PROTO_RE) || []),
    ...(text.match(URL_BARE_RE) || []),
  ];
  const urls = [
    ...new Set(
      rawUrls
        .map(normalizeHintUrl)
        .filter(Boolean)
        // Drop emails mistaken as bare domains
        .filter((u) => !u.includes("@"))
    ),
  ].slice(0, 30);

  const probableName = guessProbableName(text);
  return { emails, phones, urls, probableName };
}

function packageCorpus(
  pages: string[],
  method: ExtractMethod,
  pageCount?: number,
  ocrEngine: OcrEngine = "none"
): DocumentCorpus {
  const parts = pages
    .map((p, i) => {
      const trimmed = p.trim();
      if (!trimmed) return "";
      return `--- Page ${i + 1} ---\n${trimmed}`;
    })
    .filter(Boolean);
  const text = parts.join("\n\n").trim();
  return {
    text,
    method,
    charCount: text.length,
    pageCount,
    ocrEngine,
    hints: extractHints(text),
  };
}

async function ocrWithTesseract(buffer: Buffer): Promise<string> {
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker("eng");
  try {
    const {
      data: { text },
    } = await worker.recognize(buffer);
    return text || "";
  } finally {
    await worker.terminate();
  }
}

async function ocrWithVlm(imageBase64: string): Promise<string | null> {
  try {
    const { ollamaChatVision, hasExactVisionModel } = await import("../llm/ollama");
    if (!(await hasExactVisionModel())) return null;
    const text = await ollamaChatVision({
      prompt:
        "Transcribe ALL text from this resume/document image exactly. Preserve reading order, section headers, bullets, emails, phones, and URLs. Output plain text only — no commentary.",
      imagesBase64: [imageBase64],
    });
    return text.trim() || null;
  } catch (err) {
    console.warn("VLM OCR failed, will try tesseract:", err);
    return null;
  }
}

async function ocrImageBuffer(buffer: Buffer): Promise<{ text: string; engine: OcrEngine }> {
  const b64 = buffer.toString("base64");
  const vlm = await ocrWithVlm(b64);
  if (vlm && vlm.length >= 40) return { text: vlm, engine: "vlm" };

  const tess = await ocrWithTesseract(buffer);
  return { text: tess, engine: "tesseract" };
}

async function extractPdfText(buffer: Buffer): Promise<{ pages: string[]; totalPages: number }> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const result = await extractText(pdf, { mergePages: false });
  const pages = Array.isArray(result.text) ? result.text : [String(result.text)];
  return { pages, totalPages: result.totalPages };
}

async function renderPdfPagesToPngBase64(
  buffer: Buffer,
  maxPages = 6
): Promise<{ images: string[]; totalPages: number }> {
  const { getDocumentProxy, renderPageAsImage } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const totalPages = pdf.numPages;
  const limit = Math.min(totalPages, maxPages);
  const images: string[] = [];

  for (let page = 1; page <= limit; page++) {
    const dataUrl = await renderPageAsImage(pdf, page, {
      canvasImport: () => import("@napi-rs/canvas"),
      scale: 2,
      toDataURL: true,
    });
    // data:image/png;base64,....
    const b64 = String(dataUrl).replace(/^data:image\/\w+;base64,/, "");
    images.push(b64);
  }
  return { images, totalPages };
}

async function ocrScannedPdf(
  buffer: Buffer
): Promise<{ pages: string[]; totalPages: number; engine: OcrEngine }> {
  try {
    const { images, totalPages } = await renderPdfPagesToPngBase64(buffer);
    const pages: string[] = [];
    let engine: OcrEngine = "none";

    for (const img of images) {
      const vlm = await ocrWithVlm(img);
      if (vlm && vlm.length >= 20) {
        pages.push(vlm);
        engine = "vlm";
        continue;
      }
      const tess = await ocrWithTesseract(Buffer.from(img, "base64"));
      pages.push(tess);
      if (engine === "none") engine = "tesseract";
      else if (engine === "vlm") engine = "vlm"; // keep vlm if any page used it
    }

    return { pages, totalPages, engine: engine === "none" ? "tesseract" : engine };
  } catch (err) {
    console.warn("PDF page render/OCR failed:", err);
    throw new Error(
      "Could not OCR this scanned PDF. Install @napi-rs/canvas, pull qwen3-vl:8b, or upload a PNG/JPG."
    );
  }
}

/**
 * Hybrid document extraction: PDF text first; VLM OCR (Tesseract fallback) for images / scans.
 */
export async function extractDocument(
  buffer: Buffer,
  mimeType: string
): Promise<DocumentCorpus> {
  if (mimeType === "application/pdf") {
    const { pages, totalPages } = await extractPdfText(buffer);
    const joinedLen = pages.join("").replace(/\s+/g, " ").trim().length;

    if (joinedLen >= TEXT_THRESHOLD) {
      return packageCorpus(pages, "pdf-text", totalPages, "none");
    }

    // Text-poor / scanned PDF → render + OCR
    try {
      const ocr = await ocrScannedPdf(buffer);
      const merged =
        joinedLen > 0
          ? pages.map((p, i) => [p, ocr.pages[i] || ""].filter(Boolean).join("\n"))
          : ocr.pages;
      const method: ExtractMethod = joinedLen > 0 ? "mixed" : "ocr";
      return packageCorpus(merged, method, ocr.totalPages, ocr.engine);
    } catch (err) {
      if (joinedLen > 0) {
        const corpus = packageCorpus(pages, "mixed", totalPages, "none");
        return {
          ...corpus,
          text:
            corpus.text +
            "\n\n[Note: PDF had little extractable text; OCR render failed. Prefer a text PDF or PNG/JPG.]",
        };
      }
      throw err;
    }
  }

  if (mimeType.startsWith("image/")) {
    const { text, engine } = await ocrImageBuffer(buffer);
    if (!text.trim()) {
      throw new Error(
        "OCR found no text in this image. Try a clearer scan or a PDF with selectable text."
      );
    }
    return packageCorpus([text], "ocr", 1, engine);
  }

  throw new Error(`Unsupported MIME type for extraction: ${mimeType}`);
}

/** Pure helper for tests — decide method from text length. */
export function methodFromTextLength(charCount: number, isImage: boolean): ExtractMethod {
  if (isImage) return "ocr";
  if (charCount < TEXT_THRESHOLD) return "mixed";
  return "pdf-text";
}
