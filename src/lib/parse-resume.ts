import { extractDocument } from "@/lib/document/extract";
import { extractPdfTextItems } from "@/lib/document/pdf-coords";
import type { PdfTextItem } from "@/lib/document/pdf-coords";
import { parseResumeFromCorpus } from "@/lib/llm/extract";
import { mapToApplicantDocument } from "@/lib/applicant/mapper";
import type { ApplicantDocument, ApplicantMetadata } from "@/lib/applicant/types";
import type { ParseMeta, ParsedResume } from "@/lib/types";
import { redactWithPyMuPDF } from "@/lib/document/pymupdf-client";

export type ParseFileResult = {
  resume: ParsedResume;
  applicant: ApplicantDocument;
  parseMeta: ParseMeta;
  pdfTextItems?: PdfTextItem[];
  redactedPdf?: Buffer;
};

export async function parseResumeFile(opts: {
  buffer: Buffer;
  filename: string;
  mimeType: string;
  metadata?: ApplicantMetadata;
  redact?: boolean;
}): Promise<ParseFileResult> {
  const { buffer, filename, mimeType, metadata, redact } = opts;
  const corpus = await extractDocument(buffer, mimeType);
  const { resume, model } = await parseResumeFromCorpus(corpus);

  let pdfTextItems: PdfTextItem[] | undefined;
  if (mimeType === "application/pdf" && corpus.method === "pdf-text") {
    try {
      pdfTextItems = await extractPdfTextItems(buffer);
    } catch (err) {
      console.warn("PDF coord extraction failed:", err);
    }
  }

  const parsedAt = new Date().toISOString();
  const parseMeta: ParseMeta = {
    filename,
    mimeType,
    model,
    parsedAt,
    method: corpus.method,
    charCount: corpus.charCount,
    pageCount: corpus.pageCount,
    ocrEngine: corpus.ocrEngine ?? "none",
    textPreview: corpus.text.slice(0, 3000),
  };

  const applicant = mapToApplicantDocument({
    resume,
    corpus,
    fileBuffer: buffer,
    filename,
    mimeType,
    model,
    pdfTextItems,
    metadata,
  });

  // ── Redaction via PyMuPDF sidecar ──────────────────────────────────────
  // Instead of the old coordinate-based approach (white rectangles + stream
  // scrubbing), we now collect PII as plain strings and send them to the
  // PyMuPDF sidecar, which uses page.search_for() + page.apply_redactions()
  // to permanently remove the underlying text from the PDF content streams.
  let redactedPdf: Buffer | undefined;
  if (redact && mimeType === "application/pdf") {
    const piiStrings: string[] = [];

    // Collect all PII values from the parsed applicant contact info
    const { contact } = applicant;
    if (contact.email) piiStrings.push(contact.email);
    if (contact.phoneNumber) {
      piiStrings.push(contact.phoneNumber);
      // Strip formatting to catch numbers split by spaces or newlines
      const digitsOnly = contact.phoneNumber.replace(/\D/g, "");
      if (digitsOnly.length >= 7) piiStrings.push(digitsOnly);
      // Split by common separators to catch chunks spanning line breaks
      const chunks = contact.phoneNumber.split(/[\s\-.]+/);
      for (const chunk of chunks) {
        if (chunk.length >= 4) piiStrings.push(chunk);
      }
    }
    // Redact LinkedIn and all its URL variations/slug
    if (contact.linkedin) {
      piiStrings.push(contact.linkedin);
      const withoutProto = contact.linkedin.replace(/^https?:\/\//i, "");
      piiStrings.push(withoutProto);
      const withoutWww = withoutProto.replace(/^www\./i, "");
      piiStrings.push(withoutWww);
      const match = contact.linkedin.match(/linkedin\.com\/in\/([^/]+)/i);
      if (match && match[1]) {
        piiStrings.push(match[1]);
      }
    }
    
    // Redact GitHub and all its URL variations/slug
    if (contact.github) {
      piiStrings.push(contact.github);
      const withoutProto = contact.github.replace(/^https?:\/\//i, "");
      piiStrings.push(withoutProto);
      const withoutWww = withoutProto.replace(/^www\./i, "");
      piiStrings.push(withoutWww);
      const match = contact.github.match(/github\.com\/([^/]+)/i);
      if (match && match[1]) {
        piiStrings.push(match[1]);
      }
    }

    // Redact portfolio variations
    if (contact.portfolio) {
      piiStrings.push(contact.portfolio);
      const withoutProto = contact.portfolio.replace(/^https?:\/\//i, "");
      piiStrings.push(withoutProto);
      const withoutWww = withoutProto.replace(/^www\./i, "");
      piiStrings.push(withoutWww);
    }

    // Redact the applicant's name, but KEEP THE FIRST NAME VISIBLE
    if (applicant.name) {
      const cleanName = applicant.name.replace(/^(mr|ms|mrs|dr)\.?\s+/i, "");
      const nameParts = cleanName.split(/\s+/).filter((p) => p.length >= 2);
      if (nameParts.length > 1) {
        const lastNameParts = nameParts.slice(1);
        piiStrings.push(lastNameParts.join(" "));
        piiStrings.push(...lastNameParts);
      }
    }

    console.log("PII Strings sent for redaction:", piiStrings);

    try {
      redactedPdf = await redactWithPyMuPDF(buffer, piiStrings);
    } catch (err) {
      console.warn("PyMuPDF redaction failed:", err);
    }
  }

  return { resume, applicant, parseMeta, pdfTextItems, redactedPdf };
}

