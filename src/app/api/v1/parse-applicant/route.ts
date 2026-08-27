import { NextResponse } from "next/server";
import { parseResumeFile } from "@/lib/parse-resume";
import { indexApplicantDocument } from "@/lib/semantic-search";
import type { ApplicantMetadata } from "@/lib/applicant/types";
import { OllamaError, warmVisionModelOnce } from "@/lib/llm/ollama";

export const runtime = "nodejs";
export const maxDuration = 300;

const ALLOWED = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/gif",
]);

function sniffMime(filename: string, declared: string): string {
  const lower = filename.toLowerCase();
  if (declared && ALLOWED.has(declared)) return declared === "image/jpg" ? "image/jpeg" : declared;
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".gif")) return "image/gif";
  return declared;
}

function parseMetadata(raw: FormDataEntryValue | null): ApplicantMetadata | undefined {
  if (!raw || typeof raw !== "string" || !raw.trim()) return undefined;
  try {
    return JSON.parse(raw) as ApplicantMetadata;
  } catch {
    return undefined;
  }
}

export async function POST(req: Request) {
  warmVisionModelOnce();

  try {
    const url = new URL(req.url);
    const shouldIndex =
      url.searchParams.get("index") === "true" ||
      req.headers.get("x-index") === "true";
    const shouldRedact =
      url.searchParams.get("redact") === "true" ||
      req.headers.get("x-redact") === "true";

    const form = await req.formData();
    const file = form.get("file");

    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: "Missing file upload (field name: file)" }, { status: 400 });
    }

    if (file.size > 20 * 1024 * 1024) {
      return NextResponse.json({ error: "File too large (max 20MB)" }, { status: 400 });
    }

    const mimeType = sniffMime(file.name, file.type || "");
    if (!ALLOWED.has(mimeType) && mimeType !== "image/jpeg") {
      return NextResponse.json(
        { error: "Unsupported file type. Upload PDF, PNG, JPG, WEBP, or GIF." },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const metadata = parseMetadata(form.get("metadata"));

    const { applicant, parseMeta, redactedPdf } = await parseResumeFile({
      buffer,
      filename: file.name,
      mimeType,
      metadata,
      redact: shouldRedact,
    });

    const body: {
      applicant: typeof applicant;
      parseMeta: typeof parseMeta;
      candidate_id?: string;
      indexError?: string;
      redactedPdfBase64?: string;
    } = { applicant, parseMeta };
    
    if (redactedPdf) {
      body.redactedPdfBase64 = redactedPdf.toString("base64");
    }

    if (shouldIndex) {
      try {
        const indexed = await indexApplicantDocument({
          applicant,
          parseMeta,
          environment: "development",
        });
        if (indexed.success && indexed.candidate_id) {
          body.candidate_id = indexed.candidate_id;
        } else {
          body.indexError = indexed.message || "Failed to index into Semantic Search";
        }
      } catch (indexErr) {
        body.indexError =
          indexErr instanceof Error ? indexErr.message : "Failed to reach Semantic Search";
      }
    }

    return NextResponse.json(body);
  } catch (error) {
    console.error("parse-applicant error:", error);
    const message = error instanceof Error ? error.message : "Failed to parse resume";
    if (error instanceof OllamaError || /Ollama/i.test(message)) {
      return NextResponse.json({ error: message }, { status: 503 });
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
