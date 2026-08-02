import type { OllamaChatOptions } from "./types";

const DEFAULT_BASE = "http://127.0.0.1:11434";
const DEFAULT_MODEL = "qwen2.5:7b-instruct";
const DEFAULT_VISION = "qwen3-vl:8b";
const DEFAULT_KEEP_ALIVE = "30m";
const HEALTH_CACHE_TTL_MS = 60_000;

type HealthCache = {
  at: number;
  ok: boolean;
  models: string[];
};

let healthCache: HealthCache | null = null;
let visionWarmPromise: Promise<void> | null = null;

export function getOllamaConfig() {
  return {
    baseUrl: (process.env.OLLAMA_BASE_URL || DEFAULT_BASE).replace(/\/$/, ""),
    model: process.env.OLLAMA_MODEL || DEFAULT_MODEL,
    visionModel: process.env.OLLAMA_VISION_MODEL || DEFAULT_VISION,
    keepAlive: process.env.OLLAMA_KEEP_ALIVE || DEFAULT_KEEP_ALIVE,
  };
}

export function getOllamaModelName(): string {
  return getOllamaConfig().model;
}

export function getOllamaVisionModelName(): string {
  return getOllamaConfig().visionModel;
}

export class OllamaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OllamaError";
  }
}

export async function checkOllamaHealth(force = false): Promise<{ ok: boolean; models: string[] }> {
  const now = Date.now();
  if (!force && healthCache && now - healthCache.at < HEALTH_CACHE_TTL_MS) {
    return { ok: healthCache.ok, models: healthCache.models };
  }

  const { baseUrl } = getOllamaConfig();
  try {
    const res = await fetch(`${baseUrl}/api/tags`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) {
      healthCache = { at: now, ok: false, models: [] };
      return { ok: false, models: [] };
    }
    const data = (await res.json()) as { models?: { name: string }[] };
    const models = (data.models || []).map((m) => m.name);
    healthCache = { at: now, ok: true, models };
    return { ok: true, models };
  } catch {
    healthCache = { at: now, ok: false, models: [] };
    return { ok: false, models: [] };
  }
}

/** True if the configured vision model (or a matching tag prefix) is installed. */
export async function hasVisionModel(): Promise<boolean> {
  const { visionModel } = getOllamaConfig();
  const { ok, models } = await checkOllamaHealth();
  if (!ok) return false;
  const want = visionModel.toLowerCase();
  return models.some((m) => {
    const name = m.toLowerCase();
    return name === want || name.startsWith(`${want}:`) || name.startsWith(want.split(":")[0]);
  });
}

function modelInstalled(models: string[], want: string): boolean {
  const w = want.toLowerCase();
  return models.some((m) => {
    const name = m.toLowerCase();
    return (
      name === w ||
      name.startsWith(`${w}:`) ||
      name === w.replace(/:latest$/, "") ||
      (w.includes(":") && name.startsWith(w.split(":")[0] + ":") && name.includes(w.split(":")[1]))
    );
  });
}

export async function hasExactVisionModel(): Promise<boolean> {
  const { visionModel } = getOllamaConfig();
  const { ok, models } = await checkOllamaHealth();
  if (!ok) return false;
  return modelInstalled(models, visionModel);
}

/**
 * Non-blocking warm-up so the first real parse does not pay full VL cold start alone.
 * Safe to call multiple times — only one in-flight warm request.
 */
export function warmVisionModelOnce(): void {
  if (visionWarmPromise) return;
  visionWarmPromise = (async () => {
    try {
      if (!(await hasExactVisionModel())) return;
      const { baseUrl, visionModel, keepAlive } = getOllamaConfig();
      // Tiny generate to load weights into memory; ignore failures.
      await fetch(`${baseUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: visionModel,
          stream: false,
          keep_alive: keepAlive,
          messages: [{ role: "user", content: "ping" }],
          options: { temperature: 0, num_predict: 1 },
        }),
        signal: AbortSignal.timeout(60_000),
      });
    } catch {
      // ignore warm-up errors
    }
  })();
}

function friendlyOllamaError(err: unknown, model: string, baseUrl: string): OllamaError {
  const msg = err instanceof Error ? err.message : String(err);
  if (/ECONNREFUSED|fetch failed|NetworkError|AbortError|timeout/i.test(msg)) {
    return new OllamaError(
      `Ollama is not reachable at ${baseUrl}. Install Ollama, run it, then: ollama pull ${model}`
    );
  }
  if (/not found|pull|model/i.test(msg)) {
    return new OllamaError(`Ollama model "${model}" is missing. Run: ollama pull ${model}`);
  }
  return new OllamaError(msg);
}

function parseJsonContent(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fenced?.[1]) return JSON.parse(fenced[1].trim());
    throw new OllamaError("Ollama returned invalid JSON");
  }
}

/**
 * Chat completion with JSON schema format (Ollama structured outputs).
 */
export async function ollamaChatJson<T = unknown>(options: OllamaChatOptions): Promise<T> {
  const { baseUrl, model, keepAlive } = getOllamaConfig();

  let response: Response;
  try {
    response = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        stream: false,
        keep_alive: keepAlive,
        format: options.schema,
        options: {
          temperature: options.temperature ?? 0.1,
        },
        messages: [{ role: "user", content: options.prompt }],
      }),
      signal: AbortSignal.timeout(180_000),
    });
  } catch (err) {
    throw friendlyOllamaError(err, model, baseUrl);
  }

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    if (response.status === 404 || /model/i.test(body)) {
      throw new OllamaError(
        `Ollama model "${model}" is missing or unavailable. Run: ollama pull ${model}\n${body.slice(0, 200)}`
      );
    }
    throw new OllamaError(`Ollama error (${response.status}): ${body.slice(0, 300)}`);
  }

  const data = (await response.json()) as {
    message?: { content?: string };
    error?: string;
  };

  if (data.error) {
    throw friendlyOllamaError(new Error(data.error), model, baseUrl);
  }

  const text = data.message?.content?.trim();
  if (!text) {
    throw new OllamaError("Ollama returned an empty response");
  }

  return parseJsonContent(text) as T;
}

/**
 * Vision chat — transcribe / describe images via Ollama VLM.
 * Returns plain text content (not JSON).
 */
export async function ollamaChatVision(options: {
  prompt: string;
  imagesBase64: string[];
  temperature?: number;
  /** Skip /api/tags when caller already verified the vision model. */
  skipModelCheck?: boolean;
}): Promise<string> {
  const { baseUrl, visionModel, keepAlive } = getOllamaConfig();

  if (!options.skipModelCheck && !(await hasExactVisionModel())) {
    throw new OllamaError(
      `Vision model "${visionModel}" is not installed. Run: ollama pull ${visionModel}`
    );
  }

  let response: Response;
  try {
    response = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: visionModel,
        stream: false,
        keep_alive: keepAlive,
        options: {
          temperature: options.temperature ?? 0,
        },
        messages: [
          {
            role: "user",
            content: options.prompt,
            images: options.imagesBase64,
          },
        ],
      }),
      signal: AbortSignal.timeout(300_000),
    });
  } catch (err) {
    throw friendlyOllamaError(err, visionModel, baseUrl);
  }

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new OllamaError(
      `Ollama vision error (${response.status}): ${body.slice(0, 300)}. Ensure model is pulled: ollama pull ${visionModel}`
    );
  }

  const data = (await response.json()) as {
    message?: { content?: string };
    error?: string;
  };
  if (data.error) throw friendlyOllamaError(new Error(data.error), visionModel, baseUrl);

  const text = data.message?.content?.trim();
  if (!text) throw new OllamaError("Ollama vision returned an empty response");
  return text;
}
