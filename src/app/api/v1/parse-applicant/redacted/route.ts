import { NextResponse } from "next/server";
import { parseResumeFile } from "@/lib/parse-resume";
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

export async function POST(req: Request) {
  warmVisionModelOnce();

  try {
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

    const { redactedPdf } = await parseResumeFile({
      buffer,
      filename: file.name,
      mimeType,
      redact: true,
    });

    if (!redactedPdf) {
      return NextResponse.json(
        { error: "Redaction not available (non-PDF or no coordinate data)" },
        { status: 400 }
      );
    }

    const pdfUint8 = new Uint8Array(redactedPdf);
    return new NextResponse(pdfUint8, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="redacted-${file.name}"`,
      },
    });
  } catch (error) {
    console.error("parse-applicant/redacted error:", error);
    const message = error instanceof Error ? error.message : "Failed to parse and redact resume";
    if (error instanceof OllamaError || /Ollama/i.test(message)) {
      return NextResponse.json({ error: message }, { status: 503 });
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
