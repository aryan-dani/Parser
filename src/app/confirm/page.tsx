"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type {
  EducationEntry,
  ExperienceEntry,
  ExtractMethod,
  OcrEngine,
  ParsedResume,
  ParseMeta,
  ProjectEntry,
} from "@/lib/types";
import { loadSession, saveSession } from "@/lib/session";
import { normalizeLinks } from "@/lib/schema";
import { postProcessResume } from "@/lib/link-classify";
import { enrichViaSse } from "@/lib/enrich-client";
import { StepIndicator } from "@/components/StepIndicator";
import { EnrichProgress } from "@/components/EnrichProgress";
import { Collapsible } from "@/components/Collapsible";

function Field({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
}: {
  label: string;
  value?: string;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-[var(--muted)]">{label}</span>
      <input
        className="input"
        type={type}
        value={value || ""}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

function TextArea({
  label,
  value,
  onChange,
  rows = 3,
}: {
  label: string;
  value?: string;
  onChange: (v: string) => void;
  rows?: number;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-[var(--muted)]">{label}</span>
      <textarea
        className="input resize-y"
        rows={rows}
        value={value || ""}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

type StepStatus = "pending" | "running" | "done" | "error" | "skip";

function methodLabel(method?: ExtractMethod): string {
  if (method === "pdf-text") return "PDF text";
  if (method === "ocr") return "OCR";
  if (method === "mixed") return "Mixed (sparse PDF)";
  return "Unknown";
}

function ocrEngineLabel(engine?: OcrEngine): string | null {
  if (engine === "vlm") return "Vision OCR (Qwen-VL)";
  if (engine === "tesseract") return "Tesseract OCR";
  return null;
}

function buildWarnings(resume: ParsedResume): string[] {
  const w: string[] = [];
  if (!resume.email) w.push("No email found — add it if available.");
  if (!resume.name) w.push("No name found — confirm identity before enriching.");
  if (!(resume.experience || []).length) w.push("No experience entries — check the source document.");
  if (!(resume.skills || []).length) w.push("No skills extracted.");
  return w;
}

function extractionScore(resume: ParsedResume): { filled: number; total: number; pct: number } {
  const checks = [
    !!resume.name?.trim(),
    !!resume.email?.trim(),
    !!resume.phone?.trim(),
    !!resume.headline?.trim(),
    !!resume.summary?.trim(),
    !!resume.location?.trim(),
    (resume.skills || []).length > 0,
    (resume.experience || []).length > 0,
    (resume.education || []).length > 0,
    (resume.projects || []).length > 0,
    !!(resume.links.linkedin || resume.links.github || resume.links.portfolio),
  ];
  const filled = checks.filter(Boolean).length;
  const total = checks.length;
  return { filled, total, pct: Math.round((filled / total) * 100) };
}

export default function ConfirmPage() {
  const router = useRouter();
  const [resume, setResume] = useState<ParsedResume | null>(null);
  const [skillsText, setSkillsText] = useState("");
  const [otherLinksText, setOtherLinksText] = useState("");
  const [metaName, setMetaName] = useState("");
  const [parseMeta, setParseMeta] = useState<ParseMeta | null>(null);
  const [candidateId, setCandidateId] = useState<string | null>(null);
  const [indexError, setIndexError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [enrichSteps, setEnrichSteps] = useState<
    { id: string; label: string; status: StepStatus }[]
  >([]);

  useEffect(() => {
    const session = loadSession();
    if (!session) {
      router.replace("/");
      return;
    }
    setResume(postProcessResume(session.resume));
    setSkillsText((session.resume.skills || []).join(", "));
    setOtherLinksText((session.resume.links.other || []).join("\n"));
    setMetaName(session.parseMeta.filename);
    setParseMeta(session.parseMeta);
    setCandidateId(session.candidateId || null);
    setIndexError(session.indexError || null);
  }, [router]);

  const linksPreview = useMemo(() => {
    if (!resume) return null;
    return normalizeLinks({
      ...resume.links,
      other: otherLinksText
        .split(/\n|,/)
        .map((s) => s.trim())
        .filter(Boolean),
    });
  }, [resume, otherLinksText]);

  const warnings = useMemo(() => (resume ? buildWarnings(resume) : []), [resume]);
  const score = useMemo(() => (resume ? extractionScore(resume) : null), [resume]);

  if (!resume) {
    return (
      <div className="mx-auto max-w-3xl py-20 text-center text-[var(--muted)]" aria-busy>
        Loading session…
      </div>
    );
  }

  const update = (patch: Partial<ParsedResume>) => setResume({ ...resume, ...patch });

  const updateLink = (key: "linkedin" | "github" | "portfolio", value: string) => {
    setResume({
      ...resume,
      links: { ...resume.links, [key]: value || undefined },
    });
  };

  const updateEducation = (index: number, patch: Partial<EducationEntry>) => {
    const education = resume.education.map((e, i) => (i === index ? { ...e, ...patch } : e));
    update({ education });
  };

  const updateExperience = (index: number, patch: Partial<ExperienceEntry>) => {
    const experience = resume.experience.map((e, i) => (i === index ? { ...e, ...patch } : e));
    update({ experience });
  };

  const updateProject = (index: number, patch: Partial<ProjectEntry>) => {
    const projects = resume.projects.map((p, i) => (i === index ? { ...p, ...patch } : p));
    update({ projects });
  };

  const removeExperience = (index: number) => {
    update({ experience: resume.experience.filter((_, i) => i !== index) });
  };
  const removeEducation = (index: number) => {
    update({ education: resume.education.filter((_, i) => i !== index) });
  };
  const removeProject = (index: number) => {
    update({ projects: resume.projects.filter((_, i) => i !== index) });
  };

  const confirmAndEnrich = async () => {
    setLoading(true);
    setError(null);
    try {
      const skills = skillsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const links = normalizeLinks({
        linkedin: resume.links.linkedin,
        github: resume.links.github,
        portfolio: resume.links.portfolio,
        other: otherLinksText
          .split(/\n|,/)
          .map((s) => s.trim())
          .filter(Boolean),
      });
      const next: ParsedResume = postProcessResume({ ...resume, skills, links });

      const session = loadSession();
      if (!session) throw new Error("Session expired. Upload again.");
      saveSession({ ...session, resume: next, links });

      const steps: { id: string; label: string; status: StepStatus }[] = [
        {
          id: "linkedin",
          label: "LinkedIn",
          status: links.linkedin ? "pending" : "skip",
        },
        {
          id: "github",
          label: "GitHub",
          status: links.github ? "pending" : "skip",
        },
        {
          id: "portfolio",
          label: "Portfolio",
          status: links.portfolio ? "pending" : "skip",
        },
        { id: "merge", label: "Merge dossier", status: "pending" },
      ];
      setEnrichSteps(steps);

      const data = await enrichViaSse({ resume: next, links }, (event) => {
        if (event.type !== "step") return;
        setEnrichSteps((prev) =>
          prev.map((s) =>
            s.id === event.source
              ? {
                  ...s,
                  status:
                    event.status === "running"
                      ? "running"
                      : event.status === "done"
                        ? "done"
                        : event.status === "error"
                          ? "error"
                          : event.status === "skip"
                            ? "skip"
                            : s.status,
                }
              : s
          )
        );
      });

      saveSession({ ...session, resume: next, links, enrichment: data });
      await new Promise((r) => setTimeout(r, 300));
      router.push("/results");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Enrichment failed");
      setEnrichSteps([]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl">
      <StepIndicator current={2} />
      <section className="mb-8">
        <p className="mb-2 text-xs font-bold uppercase tracking-[0.14em] text-[var(--accent)]">
          Confirm extraction
        </p>
        <h1 className="font-display text-3xl tracking-tight sm:text-4xl">Check extracted details</h1>
        <p className="mt-3 text-[var(--muted)]">
          From <span className="font-medium text-[var(--ink)]">{metaName}</span>. Fix anything before
          we enrich LinkedIn, GitHub, and portfolio.
        </p>
        {candidateId && (
          <p className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
            Indexed in Semantic Search — candidate id:{" "}
            <code className="font-mono text-xs">{candidateId}</code>
            <span className="mt-1 block text-emerald-800/80">
              Job matches will appear on the Results step after you confirm &amp; enrich.
            </span>
          </p>
        )}
        {indexError && !candidateId && (
          <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Semantic Search index skipped: {indexError}. Parse still succeeded — start Search on
            :8001 and re-upload if you need indexing.
          </p>
        )}
        {parseMeta && (
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            <span className="rounded-md bg-[var(--accent-soft)] px-2.5 py-1 font-medium text-[var(--accent-ink)]">
              {methodLabel(parseMeta.method)}
              {parseMeta.charCount != null ? ` · ${parseMeta.charCount.toLocaleString()} chars` : ""}
            </span>
            {ocrEngineLabel(parseMeta.ocrEngine) && (
              <span className="rounded-md bg-violet-50 px-2.5 py-1 font-medium text-violet-800">
                {ocrEngineLabel(parseMeta.ocrEngine)}
              </span>
            )}
            <span className="rounded-md bg-stone-100 px-2.5 py-1 font-medium text-stone-700">
              {parseMeta.model}
            </span>
            {parseMeta.pageCount != null && (
              <span className="rounded-md bg-stone-100 px-2.5 py-1 font-medium text-stone-700">
                {parseMeta.pageCount} page{parseMeta.pageCount === 1 ? "" : "s"}
              </span>
            )}
          </div>
        )}
        {parseMeta?.textPreview && !loading && (
          <div className="mt-4">
            <Collapsible title="Extracted text (what the model read)">
              <pre className="max-h-64 overflow-auto whitespace-pre-wrap text-xs leading-relaxed text-[var(--muted)]">
                {parseMeta.textPreview}
                {parseMeta.charCount != null && parseMeta.charCount > 3000 ? "\n\n…" : ""}
              </pre>
            </Collapsible>
          </div>
        )}
        {score && !loading && (
          <div className="mt-4 rounded-xl border border-[var(--line)] bg-white/70 px-4 py-3">
            <div className="mb-1.5 flex items-center justify-between text-xs font-semibold">
              <span className="text-[var(--muted)]">Extraction coverage</span>
              <span className="text-[var(--accent-ink)]">
                {score.filled}/{score.total} fields · {score.pct}%
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-[var(--surface-muted)]">
              <div
                className="h-full rounded-full bg-[var(--accent)] transition-all"
                style={{ width: `${score.pct}%` }}
              />
            </div>
          </div>
        )}
      </section>

      {loading && enrichSteps.length > 0 && (
        <div className="mb-6">
          <EnrichProgress steps={enrichSteps} />
        </div>
      )}

      {(warnings.length > 0 || resume.notes) && !loading && (
        <div className="mb-6 space-y-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-[var(--warn)]">
          {resume.notes && (
            <p>
              <span className="font-semibold">Parser notes: </span>
              {resume.notes}
            </p>
          )}
          {warnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
        </div>
      )}

      <div
        className={`surface space-y-8 rounded-2xl p-6 sm:p-8 ${loading ? "pointer-events-none opacity-60" : ""}`}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" value={resume.name} onChange={(v) => update({ name: v })} />
          <Field label="Headline" value={resume.headline} onChange={(v) => update({ headline: v })} />
          <Field
            label="Email"
            type="email"
            value={resume.email}
            onChange={(v) => update({ email: v })}
          />
          <Field label="Phone" value={resume.phone} onChange={(v) => update({ phone: v })} />
          <Field
            label="Location"
            value={resume.location}
            onChange={(v) => update({ location: v })}
            placeholder="City, Country"
          />
        </div>

        <TextArea
          label="Summary"
          value={resume.summary}
          onChange={(v) => update({ summary: v })}
          rows={4}
        />

        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-[var(--muted)]">
            Skills (comma-separated)
          </span>
          <textarea
            className="input resize-y"
            rows={3}
            value={skillsText}
            onChange={(e) => setSkillsText(e.target.value)}
          />
        </label>

        <div>
          <h2 className="font-display text-xl">Links</h2>
          <p className="mb-4 text-sm text-[var(--muted)]">
            We enrich LinkedIn, GitHub, and personal portfolio URLs found here.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="LinkedIn"
              value={resume.links.linkedin}
              placeholder="https://www.linkedin.com/in/..."
              onChange={(v) => updateLink("linkedin", v)}
            />
            <Field
              label="GitHub"
              value={resume.links.github}
              placeholder="https://github.com/username"
              onChange={(v) => updateLink("github", v)}
            />
            <Field
              label="Portfolio"
              value={resume.links.portfolio}
              placeholder="https://yoursite.com"
              onChange={(v) => updateLink("portfolio", v)}
            />
          </div>
          <label className="mt-4 block">
            <span className="mb-1.5 block text-sm font-medium text-[var(--muted)]">
              Other links (one per line)
            </span>
            <textarea
              className="input resize-y"
              rows={3}
              value={otherLinksText}
              onChange={(e) => setOtherLinksText(e.target.value)}
            />
          </label>
          {linksPreview &&
            (linksPreview.linkedin || linksPreview.github || linksPreview.portfolio) && (
              <p className="mt-3 text-sm text-[var(--accent-ink)]">
                Will enrich:{" "}
                {[
                  linksPreview.linkedin && "LinkedIn",
                  linksPreview.github && "GitHub",
                  linksPreview.portfolio && "Portfolio",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            )}
        </div>

        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-xl">Experience</h2>
            <button
              type="button"
              className="btn btn-ghost !py-2 !text-sm"
              onClick={() =>
                update({
                  experience: [
                    ...resume.experience,
                    { company: "", title: "", highlights: [] },
                  ],
                })
              }
            >
              Add role
            </button>
          </div>
          <div className="space-y-4">
            {resume.experience.map((job, i) => (
              <div key={i} className="rounded-xl border border-[var(--line)] bg-white/70 p-4">
                <div className="mb-2 flex justify-end">
                  <button
                    type="button"
                    className="text-xs font-medium text-[var(--danger)]"
                    onClick={() => removeExperience(i)}
                  >
                    Remove
                  </button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field
                    label="Title"
                    value={job.title}
                    onChange={(v) => updateExperience(i, { title: v })}
                  />
                  <Field
                    label="Company"
                    value={job.company}
                    onChange={(v) => updateExperience(i, { company: v })}
                  />
                  <Field
                    label="Start"
                    value={job.startDate}
                    onChange={(v) => updateExperience(i, { startDate: v })}
                  />
                  <Field
                    label="End"
                    value={job.endDate}
                    onChange={(v) => updateExperience(i, { endDate: v })}
                  />
                </div>
                <div className="mt-3">
                  <TextArea
                    label="Description"
                    value={job.description}
                    onChange={(v) => updateExperience(i, { description: v })}
                  />
                </div>
              </div>
            ))}
            {!resume.experience.length && (
              <p className="text-sm text-[var(--muted)]">No experience extracted.</p>
            )}
          </div>
        </section>

        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-xl">Education</h2>
            <button
              type="button"
              className="btn btn-ghost !py-2 !text-sm"
              onClick={() =>
                update({
                  education: [...resume.education, { institution: "", degree: "" }],
                })
              }
            >
              Add school
            </button>
          </div>
          <div className="space-y-4">
            {resume.education.map((ed, i) => (
              <div key={i} className="rounded-xl border border-[var(--line)] bg-white/70 p-4">
                <div className="mb-2 flex justify-end">
                  <button
                    type="button"
                    className="text-xs font-medium text-[var(--danger)]"
                    onClick={() => removeEducation(i)}
                  >
                    Remove
                  </button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field
                    label="Institution"
                    value={ed.institution}
                    onChange={(v) => updateEducation(i, { institution: v })}
                  />
                  <Field
                    label="Degree"
                    value={ed.degree}
                    onChange={(v) => updateEducation(i, { degree: v })}
                  />
                  <Field
                    label="Field"
                    value={ed.field}
                    onChange={(v) => updateEducation(i, { field: v })}
                  />
                  <Field
                    label="Dates"
                    value={[ed.startDate, ed.endDate].filter(Boolean).join(" – ")}
                    onChange={(v) => {
                      const [startDate, endDate] = v.split(/–|-/).map((s) => s.trim());
                      updateEducation(i, { startDate, endDate });
                    }}
                  />
                </div>
              </div>
            ))}
            {!resume.education.length && (
              <p className="text-sm text-[var(--muted)]">No education extracted.</p>
            )}
          </div>
        </section>

        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-xl">Projects</h2>
            <button
              type="button"
              className="btn btn-ghost !py-2 !text-sm"
              onClick={() => update({ projects: [...resume.projects, { name: "" }] })}
            >
              Add project
            </button>
          </div>
          <div className="space-y-4">
            {resume.projects.map((p, i) => (
              <div key={i} className="rounded-xl border border-[var(--line)] bg-white/70 p-4">
                <div className="mb-2 flex justify-end">
                  <button
                    type="button"
                    className="text-xs font-medium text-[var(--danger)]"
                    onClick={() => removeProject(i)}
                  >
                    Remove
                  </button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field
                    label="Name"
                    value={p.name}
                    onChange={(v) => updateProject(i, { name: v })}
                  />
                  <Field label="URL" value={p.url} onChange={(v) => updateProject(i, { url: v })} />
                </div>
                <div className="mt-3">
                  <TextArea
                    label="Description"
                    value={p.description}
                    onChange={(v) => updateProject(i, { description: v })}
                  />
                </div>
              </div>
            ))}
            {!resume.projects.length && (
              <p className="text-sm text-[var(--muted)]">No projects extracted.</p>
            )}
          </div>
        </section>

        {error && (
          <p className="text-sm text-[var(--danger)]" role="alert">
            {error}
          </p>
        )}

        <div className="flex flex-wrap gap-3 border-t border-[var(--line)] pt-6">
          <button type="button" className="btn btn-ghost" onClick={() => router.push("/")}>
            Back
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={loading}
            onClick={confirmAndEnrich}
          >
            {loading ? "Enriching…" : "Confirm & enrich"}
          </button>
        </div>
      </div>
    </div>
  );
}
