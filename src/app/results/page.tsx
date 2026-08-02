"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Collapsible } from "@/components/Collapsible";
import { FieldCompare } from "@/components/FieldCompare";
import { StepIndicator } from "@/components/StepIndicator";
import { ActivityPanel } from "@/components/dossier/ActivityPanel";
import { DossierHeader } from "@/components/dossier/DossierHeader";
import { ProjectGrid } from "@/components/dossier/ProjectGrid";
import { ProvenanceField } from "@/components/dossier/ProvenanceField";
import { SkillCloud } from "@/components/dossier/SkillCloud";
import { TimelineList } from "@/components/dossier/TimelineList";
import { dossierToMarkdown } from "@/lib/dossier-markdown";
import { enrichViaSse } from "@/lib/enrich-client";
import { formatDateRange } from "@/lib/dates";
import { mergeProfiles } from "@/lib/merge";
import { clearSession, loadSession, saveSession } from "@/lib/session";
import { matchJobsForResume } from "@/lib/semantic-search";
import type {
  EnrichResponse,
  EnrichSource,
  FieldSource,
  JobMatch,
  SessionPayload,
  SourcedField,
} from "@/lib/types";
import { JobMatchesPanel } from "@/components/JobMatchesPanel";

function Section({
  title,
  subtitle,
  children,
  action,
  className = "",
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`surface rounded-2xl p-6 sm:p-7 ${className}`}>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3 border-b border-[var(--line)] pb-4">
        <div>
          <h2 className="font-display text-[1.55rem] tracking-tight">{title}</h2>
          {subtitle && <p className="mt-1 text-sm text-[var(--muted)]">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function fieldVariants(
  field: SourcedField | undefined,
  treatLegacyAs: "variants" | "conflicts" = "conflicts"
) {
  if (!field) {
    return {
      variants: [] as { source: FieldSource; value: string }[],
      conflicts: [] as { source: FieldSource; value: string }[],
    };
  }
  const legacy = field.alternates || [];
  if (treatLegacyAs === "variants") {
    return {
      variants: [...(field.variants || []), ...legacy],
      conflicts: field.conflicts || [],
    };
  }
  return {
    variants: field.variants || [],
    conflicts: [...(field.conflicts || []), ...legacy],
  };
}

export default function ResultsPage() {
  const router = useRouter();
  const [session, setSession] = useState<SessionPayload | null>(null);
  const [retrying, setRetrying] = useState<EnrichSource | null>(null);
  const [copied, setCopied] = useState<"text" | "md" | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [tab, setTab] = useState<"profile" | "sources">("profile");
  const [jobsLoading, setJobsLoading] = useState(false);
  const [jobsCompared, setJobsCompared] = useState<number | undefined>(undefined);
  const jobsFetchStarted = useRef(false);

  useEffect(() => {
    const s = loadSession();
    if (!s?.enrichment) {
      router.replace(s ? "/confirm" : "/");
      return;
    }
    // Re-merge with latest logic for older sessions
    const remapped: EnrichResponse = {
      ...s.enrichment,
      merged: mergeProfiles(
        s.resume,
        s.links,
        s.enrichment.linkedin,
        s.enrichment.github,
        s.enrichment.portfolio
      ),
    };
    const next = { ...s, enrichment: remapped };
    saveSession(next);
    setSession(next);
  }, [router]);

  const fetchJobMatches = async (s: SessionPayload, force = false) => {
    if (!force && Array.isArray(s.matchedJobs)) {
      return;
    }
    setJobsLoading(true);
    try {
      const result = await matchJobsForResume({
        candidateId: s.candidateId,
        resume: s.resume,
        rawText: s.parseMeta?.textPreview,
        topK: 10,
        environment: "development",
      });
      const matchedJobs: JobMatch[] = result.jobs || [];
      const jobsMatchError = result.success
        ? undefined
        : result.message || "Could not match jobs";
      const next: SessionPayload = {
        ...s,
        matchedJobs,
        jobsMatchError,
      };
      saveSession(next);
      setSession(next);
      setJobsCompared(result.total_jobs_compared);
    } catch (err) {
      const jobsMatchError =
        err instanceof Error ? err.message : "Could not reach Semantic Search";
      const next: SessionPayload = { ...s, matchedJobs: [], jobsMatchError };
      saveSession(next);
      setSession(next);
    } finally {
      setJobsLoading(false);
    }
  };

  useEffect(() => {
    if (!session?.enrichment) return;
    if (jobsFetchStarted.current) return;
    jobsFetchStarted.current = true;
    void fetchJobMatches(session);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once when session first ready
  }, [session?.enrichment]);

  const enrichment = session?.enrichment;
  const merged = enrichment?.merged;

  const compareRows = useMemo(() => {
    if (!session || !merged) return [];
    const r = session.resume;
    const li = enrichment?.linkedin?.verified ? enrichment.linkedin : undefined;
    const gh = enrichment?.github?.verified ? enrichment.github : undefined;
    const pf = enrichment?.portfolio;
    return [
      {
        label: "Name",
        resume: r.name,
        linkedin: li?.name,
        github: gh?.name || gh?.login,
        portfolio: pf?.title,
        chosen: merged.name,
      },
      {
        label: "Headline",
        resume: r.headline,
        linkedin: li?.headline,
        portfolio: pf?.title,
        chosen: merged.headline,
      },
      {
        label: "Location",
        resume: r.location,
        linkedin: li?.location,
        github: gh?.location,
        chosen: merged.location,
      },
      {
        label: "About",
        resume: r.summary,
        linkedin: li?.about,
        github: gh?.bio,
        portfolio: pf?.about,
        chosen: merged.summary,
      },
    ];
  }, [session, merged, enrichment]);

  if (!session?.enrichment || !merged) {
    return (
      <div className="mx-auto max-w-3xl py-24 text-center text-[var(--muted)]" aria-busy>
        Loading dossier…
      </div>
    );
  }

  const { linkedin, github, portfolio, errors } = session.enrichment;
  const locationConflicts = fieldVariants(merged.location, "conflicts").conflicts;
  const nameConflicts = fieldVariants(merged.name, "conflicts").conflicts;
  const liExp = linkedin?.verified ? linkedin.experience || [] : [];
  const liEdu = linkedin?.verified ? linkedin.education || [] : [];

  const retry = async (sources: EnrichSource[]) => {
    setRetrying(sources[0] || null);
    setLocalError(null);
    try {
      const data = await enrichViaSse({
        resume: session.resume,
        links: session.links,
        sources,
        previous: {
          linkedin: session.enrichment?.linkedin ?? null,
          github: session.enrichment?.github ?? null,
          portfolio: session.enrichment?.portfolio ?? null,
        },
      });
      const next = { ...session, enrichment: data };
      saveSession(next);
      setSession(next);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : "Retry failed");
    } finally {
      setRetrying(null);
    }
  };

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(session.enrichment, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(merged.name?.value || "candidate").replace(/\s+/g, "-").toLowerCase()}-profile.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const copySummary = async () => {
    const lines = [
      merged.name?.value,
      merged.headline?.value,
      merged.location?.value,
      merged.email?.value,
      "",
      merged.summary?.value,
      "",
      `Skills: ${merged.skills.map((s) => s.skill).join(", ")}`,
      merged.links.linkedin ? `LinkedIn: ${merged.links.linkedin}` : "",
      merged.links.github ? `GitHub: ${merged.links.github}` : "",
      merged.links.portfolio ? `Portfolio: ${merged.links.portfolio}` : "",
    ].filter(Boolean);
    await navigator.clipboard.writeText(lines.join("\n"));
    setCopied("text");
    setTimeout(() => setCopied(null), 2000);
  };

  const copyMarkdown = async () => {
    await navigator.clipboard.writeText(dossierToMarkdown(merged));
    setCopied("md");
    setTimeout(() => setCopied(null), 2000);
  };

  const headerActions = (
    <>
      <button type="button" className="btn btn-ghost" onClick={copySummary}>
        {copied === "text" ? "Copied" : "Copy summary"}
      </button>
      <button type="button" className="btn btn-ghost" onClick={copyMarkdown}>
        {copied === "md" ? "Copied MD" : "Copy Markdown"}
      </button>
      <button type="button" className="btn btn-ghost" onClick={exportJson}>
        Export JSON
      </button>
      <Link href="/confirm" className="btn btn-ghost">
        Edit
      </Link>
      <button
        type="button"
        className="btn btn-primary"
        onClick={() => {
          clearSession();
          router.push("/");
        }}
      >
        New resume
      </button>
    </>
  );

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-16">
      <StepIndicator current={3} />

      <DossierHeader
        merged={merged}
        linkedin={linkedin}
        github={github}
        portfolio={portfolio}
        filename={session.parseMeta.filename}
        model={session.parseMeta.model}
        method={session.parseMeta.method}
        actions={headerActions}
      />

      <JobMatchesPanel
        jobs={session.matchedJobs || []}
        loading={jobsLoading}
        error={session.jobsMatchError}
        totalCompared={jobsCompared}
        onRetry={() => {
          void fetchJobMatches(session, true);
        }}
      />

      {(errors?.linkedin ||
        errors?.github ||
        errors?.portfolio ||
        localError ||
        (github && !github.verified && github.verifyReason) ||
        nameConflicts.length > 0 ||
        locationConflicts.length > 0) && (
        <div className="rounded-xl border border-[color-mix(in_srgb,var(--warn)_35%,var(--line))] bg-[var(--warn-soft)] px-4 py-3 text-sm text-[var(--warn)]">
          {errors?.linkedin && <p>LinkedIn: {errors.linkedin}</p>}
          {errors?.github && <p>GitHub: {errors.github}</p>}
          {errors?.portfolio && <p>Portfolio: {errors.portfolio}</p>}
          {github && !github.verified && github.verifyReason && !errors?.github && (
            <p>GitHub identity: {github.verifyReason}</p>
          )}
          {localError && <p>{localError}</p>}
          {nameConflicts.map((c) => (
            <p key={c.source + c.value}>
              Name mismatch on {c.source}: “{c.value}”
            </p>
          ))}
          {locationConflicts.map((c) => (
            <p key={c.source + c.value}>
              Location differs on {c.source}: “{c.value}”
            </p>
          ))}
        </div>
      )}

      <div className="flex gap-2 rounded-xl border border-[var(--line)] bg-white/60 p-1">
        {(
          [
            ["profile", "Merged dossier"],
            ["sources", "Source detail"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`flex-1 rounded-lg px-3 py-2.5 text-sm font-semibold transition ${
              tab === id
                ? "bg-[var(--accent)] text-white shadow-sm"
                : "text-[var(--muted)] hover:text-[var(--ink)]"
            }`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "profile" && (
        <div className="space-y-6 fade-up">
          <Section title="About" subtitle="Summary with source provenance">
            <ProvenanceField label="Summary" field={merged.summary} />
            {!merged.summary?.value && (
              <p className="text-sm text-[var(--muted)]">No summary across sources.</p>
            )}
            <div className="mt-6 grid gap-4 sm:grid-cols-3">
              <ProvenanceField label="Location" field={merged.location} />
              <ProvenanceField label="Email" field={merged.email} />
              <ProvenanceField label="Phone" field={merged.phone} />
            </div>
          </Section>

          <Section title="Career" subtitle="Experience and education timeline">
            <TimelineList experience={merged.experience} education={merged.education} />
          </Section>

          <Section
            title="Skills"
            subtitle={`${merged.skills.length} skills · multi-source first`}
          >
            <SkillCloud skills={merged.skills} />
          </Section>

          <Section title="Projects" subtitle="Resume, portfolio, and GitHub repositories">
            <ProjectGrid projects={merged.projects} />
          </Section>

          {github?.verified && (
            <Section title="GitHub pulse" subtitle={`@${github.login}`}>
              <ActivityPanel github={github} />
            </Section>
          )}
        </div>
      )}

      {tab === "sources" && (
        <div className="space-y-6 fade-up">
          <Section title="Field comparison" subtitle="How each source describes the candidate">
            <FieldCompare rows={compareRows} />
          </Section>

          <Section
            title="LinkedIn"
            action={
              <button
                type="button"
                className="btn btn-ghost"
                disabled={!!retrying || !session.links.linkedin}
                onClick={() => retry(["linkedin"])}
              >
                {retrying === "linkedin" ? "Retrying…" : "Retry"}
              </button>
            }
          >
            {!linkedin ? (
              <p className="text-sm text-[var(--muted)]">{errors?.linkedin || "No LinkedIn data."}</p>
            ) : (
              <div className="space-y-3 text-sm">
                {!linkedin.verified && (
                  <p className="rounded-lg border border-[color-mix(in_srgb,var(--warn)_35%,var(--line))] bg-[var(--warn-soft)] px-3 py-2 text-xs text-[var(--warn)]">
                    Identity not verified
                    {linkedin.verifyReason ? ` — ${linkedin.verifyReason}` : ""}. Shown for
                    reference only.
                  </p>
                )}
                <a
                  href={linkedin.url}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium underline-offset-2 hover:underline"
                >
                  {linkedin.url}
                </a>
                {linkedin.name && <p className="font-medium">{linkedin.name}</p>}
                {linkedin.headline && <p className="text-[var(--muted)]">{linkedin.headline}</p>}
                {linkedin.location && <p className="text-[var(--muted)]">{linkedin.location}</p>}
                {linkedin.skills?.length > 0 && (
                  <p className="text-[var(--muted)]">
                    Skills: {linkedin.skills.slice(0, 20).join(", ")}
                  </p>
                )}
                {linkedin.verified && (
                  <>
                    <div>
                      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
                        Experience ({liExp.length})
                      </p>
                      {liExp.length ? (
                        <ul className="space-y-2">
                          {liExp.map((e, i) => (
                            <li key={i} className="rounded-lg border border-[var(--line)] p-2.5">
                              <p className="font-medium">
                                {e.title} · {e.company}
                              </p>
                              <p className="text-xs text-[var(--muted)]">
                                {formatDateRange(e.startDate, e.endDate)}
                                {e.location ? ` · ${e.location}` : ""}
                              </p>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-[var(--muted)]">
                          No structured roles
                          {linkedin.experienceSnippets?.length
                            ? " — snippets available below."
                            : "."}
                        </p>
                      )}
                    </div>
                    <div>
                      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
                        Education ({liEdu.length})
                      </p>
                      {liEdu.length ? (
                        <ul className="space-y-2">
                          {liEdu.map((e, i) => (
                            <li key={i} className="rounded-lg border border-[var(--line)] p-2.5">
                              <p className="font-medium">
                                {e.degree?.trim() || "Studies"} · {e.institution}
                              </p>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-[var(--muted)]">No education extracted.</p>
                      )}
                    </div>
                  </>
                )}
                {linkedin.experienceSnippets?.length > 0 && !liExp.length && (
                  <Collapsible title="Experience snippets">
                    <ul className="space-y-1 text-xs text-[var(--muted)]">
                      {linkedin.experienceSnippets.map((s, i) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ul>
                  </Collapsible>
                )}
                {linkedin.rawSnippet && (
                  <Collapsible title="Raw scrape">
                    <pre className="max-h-48 overflow-auto whitespace-pre-wrap text-xs text-[var(--muted)]">
                      {linkedin.rawSnippet}
                    </pre>
                  </Collapsible>
                )}
              </div>
            )}
          </Section>

          <Section
            title="GitHub"
            action={
              <button
                type="button"
                className="btn btn-ghost"
                disabled={!!retrying || !session.links.github}
                onClick={() => retry(["github"])}
              >
                {retrying === "github" ? "Retrying…" : "Retry"}
              </button>
            }
          >
            {!github ? (
              <p className="text-sm text-[var(--muted)]">{errors?.github || "No GitHub data."}</p>
            ) : (
              <div className="space-y-3 text-sm">
                {!github.verified && (
                  <p className="rounded-lg border border-[color-mix(in_srgb,var(--warn)_35%,var(--line))] bg-[var(--warn-soft)] px-3 py-2 text-xs text-[var(--warn)]">
                    Identity not verified
                    {github.verifyReason ? ` — ${github.verifyReason}` : ""}.
                  </p>
                )}
                <a
                  href={github.url}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium underline-offset-2 hover:underline"
                >
                  @{github.login}
                </a>
                {github.bio && <p className="text-[var(--muted)]">{github.bio}</p>}
                {github.verified && <ActivityPanel github={github} />}
              </div>
            )}
          </Section>

          <Section
            title="Portfolio"
            action={
              <button
                type="button"
                className="btn btn-ghost"
                disabled={!!retrying || !session.links.portfolio}
                onClick={() => retry(["portfolio"])}
              >
                {retrying === "portfolio" ? "Retrying…" : "Retry"}
              </button>
            }
          >
            {!portfolio ? (
              <p className="text-sm text-[var(--muted)]">
                {errors?.portfolio || "No portfolio data."}
              </p>
            ) : (
              <div className="space-y-3 text-sm">
                <a
                  href={portfolio.url}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium underline-offset-2 hover:underline"
                >
                  {portfolio.url}
                </a>
                {portfolio.title && <p className="font-medium">{portfolio.title}</p>}
                {portfolio.about && <p className="text-[var(--muted)]">{portfolio.about}</p>}
                <p className="text-[var(--muted)]">
                  {portfolio.projects.length} projects · {portfolio.experience.length} roles ·{" "}
                  {portfolio.education?.length || 0} education
                </p>
                {portfolio.rawSnippet && (
                  <Collapsible title="Raw scrape">
                    <pre className="max-h-48 overflow-auto whitespace-pre-wrap text-xs text-[var(--muted)]">
                      {portfolio.rawSnippet}
                    </pre>
                  </Collapsible>
                )}
              </div>
            )}
          </Section>
        </div>
      )}
    </div>
  );
}
