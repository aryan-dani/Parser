export type ExtractMethod = "pdf-text" | "ocr" | "mixed";
export type OcrEngine = "vlm" | "tesseract" | "none";

export interface DocumentCorpus {
  text: string;
  method: ExtractMethod;
  charCount: number;
  pageCount?: number;
  ocrEngine?: OcrEngine;
  hints: {
    emails: string[];
    phones: string[];
    urls: string[];
    probableName?: string;
  };
  /** Set when PDF text path yields layout items (for contact coords). */
  hasPdfLayout?: boolean;
}

/** Minimum extracted chars before we trust PDF text (else OCR). */
export const TEXT_THRESHOLD = 200;
