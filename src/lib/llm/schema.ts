import { z } from "zod";
import {
  linkedInParsedSchema,
  parsedResumeSchema,
  portfolioParsedSchema,
  resumeLinksSchema,
} from "../schema";

/** Strip Zod JSON Schema extras Ollama / local models may reject. */
function cleanSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const clone = structuredClone(schema) as Record<string, unknown>;
  delete clone.$schema;
  delete clone.$id;
  delete clone.additionalProperties;

  const walk = (node: unknown): void => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    const obj = node as Record<string, unknown>;
    delete obj.additionalProperties;
    delete obj.$schema;
    for (const value of Object.values(obj)) walk(value);
  };
  walk(clone);
  return clone;
}

/**
 * Force every object property into `required` so grammar-constrained
 * decoding cannot lazily omit optional fields (name, headline, links, …).
 */
export function forceAllRequired(schema: Record<string, unknown>): Record<string, unknown> {
  const walk = (node: unknown): void => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    const obj = node as Record<string, unknown>;
    if (obj.type === "object" && obj.properties && typeof obj.properties === "object") {
      const props = obj.properties as Record<string, unknown>;
      obj.required = Object.keys(props);
      for (const value of Object.values(props)) walk(value);
    }
    if (obj.items) walk(obj.items);
    if (obj.anyOf) walk(obj.anyOf);
    if (obj.oneOf) walk(obj.oneOf);
    if (obj.allOf) walk(obj.allOf);
    for (const [key, value] of Object.entries(obj)) {
      if (key === "properties" || key === "items" || key === "required") continue;
      walk(value);
    }
  };
  const clone = structuredClone(schema) as Record<string, unknown>;
  walk(clone);
  return clone;
}

function zodToOllamaFormat(schema: z.ZodType): Record<string, unknown> {
  return forceAllRequired(cleanSchema(z.toJSONSchema(schema) as Record<string, unknown>));
}

export const resumeFormatSchema = zodToOllamaFormat(parsedResumeSchema);
export const linkedInFormatSchema = zodToOllamaFormat(linkedInParsedSchema);
export const portfolioFormatSchema = zodToOllamaFormat(portfolioParsedSchema);

const headerRepairZod = z.object({
  name: z.string(),
  headline: z.string(),
  links: resumeLinksSchema,
});

export const headerRepairFormatSchema = zodToOllamaFormat(headerRepairZod);
