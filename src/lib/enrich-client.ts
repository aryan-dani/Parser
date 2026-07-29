import type { EnrichResponse, EnrichSource, ParsedResume, ResumeLinks } from "./types";

export type EnrichStepEvent = {
  type: "step";
  source: string;
  status: "running" | "done" | "error" | "skip";
  detail?: string;
};

export type EnrichStreamEvent =
  | EnrichStepEvent
  | ({ type: "result" } & EnrichResponse)
  | { type: "error"; error: string };

export async function enrichViaSse(
  body: {
    resume: ParsedResume;
    links: ResumeLinks;
    sources?: EnrichSource[];
    previous?: {
      linkedin?: unknown;
      github?: unknown;
      portfolio?: unknown;
    };
  },
  onEvent?: (event: EnrichStreamEvent) => void
): Promise<EnrichResponse> {
  const res = await fetch("/api/enrich", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const ct = res.headers.get("content-type") || "";
    if (ct.includes("application/json")) {
      const data = await res.json();
      throw new Error(data.error || "Enrichment failed");
    }
    throw new Error(`Enrichment failed (${res.status})`);
  }

  const reader = res.body?.getReader();
  if (!reader) throw new Error("No response stream from enrich API");

  const decoder = new TextDecoder();
  let buffer = "";
  let result: EnrichResponse | null = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const chunks = buffer.split("\n\n");
    buffer = chunks.pop() || "";

    for (const chunk of chunks) {
      const line = chunk
        .split("\n")
        .map((l) => l.trim())
        .find((l) => l.startsWith("data:"));
      if (!line) continue;
      const json = line.replace(/^data:\s*/, "");
      let event: EnrichStreamEvent;
      try {
        event = JSON.parse(json) as EnrichStreamEvent;
      } catch {
        continue;
      }
      onEvent?.(event);
      if (event.type === "result") {
        const { type: _t, ...rest } = event;
        result = rest as EnrichResponse;
      }
      if (event.type === "error") {
        throw new Error(event.error);
      }
    }
  }

  if (!result) throw new Error("Enrichment stream ended without a result");
  return result;
}
