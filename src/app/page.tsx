"use client";

import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import type { ParseResponse } from "@/lib/types";
import { clearSession, saveSession, sessionFromParse } from "@/lib/session";
import { indexParsedResume } from "@/lib/semantic-search";
import { StepIndicator } from "@/components/StepIndicator";

const ACCEPT = ".pdf,.png,.jpg,.jpeg,.webp,.gif,application/pdf,image/*";
const MAX_BYTES = 20 * 1024 * 1024;

export default function UploadPage() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const onFile = useCallback((f: File | null) => {
    setError(null);
    if (!f) {
      setFile(null);
      return;
    }
    const ok =
      f.type === "application/pdf" ||
      f.type.startsWith("image/") ||
      /\.(pdf|png|jpe?g|webp|gif)$/i.test(f.name);
    if (!ok) {
      setError("Please upload a PDF or image (PNG, JPG, WEBP, GIF).");
      setFile(null);
      return;
    }
    if (f.size > MAX_BYTES) {
      setError("File too large (max 20MB).");
      setFile(null);
      return;
    }
    setFile(f);
  }, []);

  const parse = async () => {
    if (!file) return;
    setLoading(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/parse", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Parse failed");
      const parsed = data as ParseResponse;
      clearSession();
      const session = sessionFromParse(parsed);

      // Index into Semantic Search (non-blocking for UX if it fails)
      try {
        const indexed = await indexParsedResume({
          resume: parsed.resume,
          parseMeta: parsed.parseMeta,
          environment: "development",
        });
        if (indexed.success && indexed.candidate_id) {
          session.candidateId = indexed.candidate_id;
        } else {
          session.indexError =
            indexed.message || "Failed to index into Semantic Search";
        }
      } catch (indexErr) {
        session.indexError =
          indexErr instanceof Error
            ? indexErr.message
            : "Failed to reach Semantic Search";
      }

      saveSession(session);
      router.push("/confirm");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Parse failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl">
      <StepIndicator current={1} />
      <section className="mb-10 max-w-2xl fade-up">
        <p className="mb-3 text-xs font-bold uppercase tracking-[0.16em] text-[var(--accent)]">
          Step 1 · Scan
        </p>
        <h1 className="font-display text-4xl leading-[1.1] tracking-tight text-[var(--ink)] sm:text-5xl">
          Turn any resume into a verified profile
        </h1>
        <p className="mt-4 text-lg leading-relaxed text-[var(--muted)]">
          Upload a PDF or image. We extract text locally (PDF / OCR), structure it with Ollama, then
          enrich LinkedIn, GitHub, and portfolio — with identity checks so the wrong profile never
          gets mixed in.
        </p>
      </section>

      <div
        className={`surface fade-up fade-up-delay-1 relative overflow-hidden rounded-[2rem] p-8 sm:p-10 transition ${
          dragOver ? "ring-2 ring-[var(--accent)]" : ""
        }`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          onFile(e.dataTransfer.files?.[0] ?? null);
        }}
      >
        <div
          className="pointer-events-none absolute inset-0 opacity-50"
          style={{
            backgroundImage:
              "radial-gradient(500px 240px at 80% 0%, color-mix(in srgb, var(--accent) 14%, transparent), transparent 70%)",
          }}
        />

        <div className="relative flex flex-col items-center text-center">
          <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-ink)]">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" aria-hidden>
              <path
                d="M12 16V4m0 0l-4 4m4-4l4 4M4 16.5V18a2 2 0 002 2h12a2 2 0 002-2v-1.5"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <h2 className="font-display text-2xl sm:text-3xl">Drop resume here</h2>
          <p className="mt-2 max-w-md text-[var(--muted)]">
            PDF or a clear photo/scan. Max 20MB.
          </p>

          <input
            ref={inputRef}
            type="file"
            accept={ACCEPT}
            className="hidden"
            onChange={(e) => onFile(e.target.files?.[0] ?? null)}
          />

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <button type="button" className="btn btn-ghost" onClick={() => inputRef.current?.click()}>
              Choose file
            </button>
            <button
              type="button"
              className="btn btn-primary min-w-40"
              disabled={!file || loading}
              onClick={parse}
            >
              {loading ? "Parsing…" : "Parse resume"}
            </button>
          </div>

          {file && (
            <p className="mt-5 rounded-full border border-[var(--line)] bg-white/90 px-4 py-2 text-sm text-[var(--ink)]">
              {file.name} · {(file.size / 1024).toFixed(0)} KB
            </p>
          )}
          {error && (
            <p className="mt-4 max-w-lg text-sm text-[var(--danger)]" role="alert">
              {error}
            </p>
          )}
        </div>
      </div>

      <ol className="mt-10 grid gap-4 sm:grid-cols-3 fade-up fade-up-delay-2">
        {[
          ["01", "Parse", "Local PDF/OCR + Ollama turn the file into structured fields."],
          ["02", "Confirm", "You review and edit before enrichment runs."],
          ["03", "Enrich", "Verified LinkedIn + GitHub merge into one dossier."],
        ].map(([n, title, desc]) => (
          <li
            key={n}
            className="rounded-2xl border border-[var(--line)] bg-white/60 p-5 transition hover:bg-white/90"
          >
            <div className="text-xs font-bold tracking-wider text-[var(--accent)]">{n}</div>
            <div className="mt-2 font-semibold">{title}</div>
            <p className="mt-1.5 text-sm leading-relaxed text-[var(--muted)]">{desc}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
