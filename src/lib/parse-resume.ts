import { extractDocument } from "@/lib/document/extract";
import { extractPdfTextItems } from "@/lib/document/pdf-coords";
import type { PdfTextItem } from "@/lib/document/pdf-coords";
import { parseResumeFromCorpus } from "@/lib/llm/extract";
import { mapToApplicantDocument } from "@/lib/applicant/mapper";
import type { ApplicantDocument, ApplicantMetadata } from "@/lib/applicant/types";
import type { ParseMeta, ParsedResume } from "@/lib/types";

export type ParseFileResult = {
  resume: ParsedResume;
  applicant: ApplicantDocument;
  parseMeta: ParseMeta;
  pdfTextItems?: PdfTextItem[];
};

export async function parseResumeFile(opts: {
  buffer: Buffer;
  filename: string;
  mimeType: string;
  metadata?: ApplicantMetadata;
}): Promise<ParseFileResult> {
  const { buffer, filename, mimeType, metadata } = opts;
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

  return { resume, applicant, parseMeta, pdfTextItems };
}
