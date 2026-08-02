import { z } from "zod";
import { fetchGitHubProfile } from "@/lib/github";
import { buildEnrichResponse } from "@/lib/merge";
import { postProcessResume } from "@/lib/link-classify";
import { extractPortfolio } from "@/lib/portfolio";
import { normalizeLinks, parsedResumeSchema, resumeLinksSchema } from "@/lib/schema";
import { extractLinkedIn } from "@/lib/tavily";
import type {
  EnrichResponse,
  EnrichSource,
  GitHubProfile,
  LinkedInProfile,
  PortfolioProfile,
} from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 180;

const bodySchema = z.object({
  resume: parsedResumeSchema,
  links: resumeLinksSchema.optional(),
  sources: z.array(z.enum(["linkedin", "github", "portfolio"])).optional(),
  previous: z
    .object({
      linkedin: z.any().nullable().optional(),
      github: z.any().nullable().optional(),
      portfolio: z.any().nullable().optional(),
    })
    .optional(),
});

type StepStatus = "running" | "done" | "error" | "skip";

function sseEncode(data: unknown): string {
  return `data: ${JSON.stringify(data)}\n\n`;
}

export async function POST(req: Request) {
  let parsedBody: z.infer<typeof bodySchema>;
  try {
    parsedBody = bodySchema.parse(await req.json());
  } catch (error) {
    if (error instanceof z.ZodError) {
      return Response.json(
        { error: "Invalid request body", details: error.issues },
        { status: 400 }
      );
    }
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { resume: rawResume, links: rawLinks, sources, previous } = parsedBody;
  const links = normalizeLinks(rawLinks ?? rawResume.links ?? { other: [] });
  const resume = postProcessResume({ ...rawResume, links });

  const want: EnrichSource[] =
    sources && sources.length
      ? sources
      : (["linkedin", "github", "portfolio"] as EnrichSource[]);

  const stream = new ReadableStream({
    async start(controller) {
      const enc = new TextEncoder();
      let closed = false;

      const close = () => {
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          /* already closed (client abort) */
        }
      };

      const send = (payload: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(enc.encode(sseEncode(payload)));
        } catch {
          // Client disconnected or stream already closed — stop further writes.
          closed = true;
        }
      };

      const emitStep = (source: string, status: StepStatus, detail?: string) => {
        send({ type: "step", source, status, detail });
      };

      try {
        const errors: { linkedin?: string; github?: string; portfolio?: string } = {};
        let linkedin: LinkedInProfile | null | undefined = undefined;
        let github: GitHubProfile | null | undefined = undefined;
        let portfolio: PortfolioProfile | null | undefined = undefined;

        const runLinkedIn = async () => {
          if (!want.includes("linkedin")) return;
          if (!links.linkedin) {
            if (!previous?.linkedin) linkedin = null;
            emitStep("linkedin", "skip");
            return;
          }
          emitStep("linkedin", "running");
          try {
            const profile = await extractLinkedIn(links.linkedin, resume);
            linkedin = profile;
            if (!profile.verified) {
              errors.linkedin =
                profile.verifyReason ||
                "LinkedIn scraped but not identity-verified — shown under Sources only, not merged into primary fields.";
              emitStep("linkedin", "done", errors.linkedin);
            } else {
              emitStep("linkedin", "done");
            }
          } catch (err: unknown) {
            errors.linkedin = err instanceof Error ? err.message : "LinkedIn enrichment failed";
            emitStep("linkedin", "error", errors.linkedin);
          }
        };

        const runGitHub = async () => {
          if (!want.includes("github")) return;
          if (!links.github) {
            if (!previous?.github) github = null;
            emitStep("github", "skip");
            return;
          }
          emitStep("github", "running");
          try {
            const profile = await fetchGitHubProfile(links.github, resume);
            github = profile;
            if (!profile.verified) {
              errors.github =
                profile.verifyReason ||
                "GitHub fetched but not identity-verified — shown under Sources only.";
              emitStep("github", "done", errors.github);
            } else {
              emitStep("github", "done");
            }
          } catch (err: unknown) {
            errors.github = err instanceof Error ? err.message : "GitHub enrichment failed";
            emitStep("github", "error", errors.github);
          }
        };

        const runPortfolio = async () => {
          if (!want.includes("portfolio")) return;
          if (!links.portfolio) {
            if (!previous?.portfolio) portfolio = null;
            emitStep("portfolio", "skip");
            return;
          }
          emitStep("portfolio", "running");
          try {
            portfolio = await extractPortfolio(links.portfolio);
            emitStep("portfolio", "done");
          } catch (err: unknown) {
            errors.portfolio =
              err instanceof Error ? err.message : "Portfolio enrichment failed";
            emitStep("portfolio", "error", errors.portfolio);
          }
        };

        await Promise.all([runLinkedIn(), runGitHub(), runPortfolio()]);

        if (closed) return;

        emitStep("merge", "running");
        const body: EnrichResponse = buildEnrichResponse(
          resume,
          links,
          linkedin,
          github,
          Object.keys(errors).length ? errors : undefined,
          previous
            ? {
                linkedin: previous.linkedin as LinkedInProfile | null | undefined,
                github: previous.github as GitHubProfile | null | undefined,
                portfolio: previous.portfolio as PortfolioProfile | null | undefined,
              }
            : undefined,
          portfolio
        );
        emitStep("merge", "done");
        send({ type: "result", ...body });
      } catch (error) {
        console.error("enrich error:", error);
        const message = error instanceof Error ? error.message : "Enrichment failed";
        send({ type: "error", error: message });
      } finally {
        close();
      }
    },
    cancel() {
      // Client aborted — start() finally will also try close; guarded there.
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
