import { createHash } from "crypto";

export function sha256Hex(input: string | Buffer): string {
  return createHash("sha256").update(input).digest("hex");
}

export function fileHashFromBuffer(buffer: Buffer): string {
  return sha256Hex(buffer);
}

export function resumeTextHashFromContent(content: string): string {
  return sha256Hex(content.trim());
}
