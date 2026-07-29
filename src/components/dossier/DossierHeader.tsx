import type { GitHubProfile, LinkedInProfile, MergedProfile, PortfolioProfile } from "@/lib/types";
import { SourceBadge } from "@/components/SourceBadge";

function initials(name?: string) {
  if (!name) return "?";
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

export function DossierHeader({
  merged,
  linkedin,
  github,
  portfolio,
  filename,
  model,
  method,
  actions,
}: {
  merged: MergedProfile;
  linkedin?: LinkedInProfile | null;
  github?: GitHubProfile | null;
  portfolio?: PortfolioProfile | null;
  filename?: string;
  model?: string;
  method?: string;
  actions: React.ReactNode;
}) {
  const name = merged.name?.value;
  const headline = merged.headline?.value;
  const avatar = github?.verified ? github.avatarUrl : undefined;

  return (
    <header className="surface fade-up rounded-2xl p-6 sm:p-8">
      <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex gap-4">
          {avatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={avatar}
              alt=""
              className="h-16 w-16 shrink-0 rounded-2xl object-cover ring-2 ring-[var(--line)]"
            />
          ) : (
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent-soft)] font-display text-xl font-semibold text-[var(--accent-ink)]">
              {initials(name)}
            </div>
          )}
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-3xl tracking-tight sm:text-4xl">
                {name || "Candidate dossier"}
              </h1>
              {merged.name && <SourceBadge source={merged.name.source} />}
            </div>
            {headline && (
              <p className="mt-1.5 text-lg text-[var(--muted)]">
                {headline}
                {merged.headline && (
                  <span className="ml-2 inline-block align-middle">
                    <SourceBadge source={merged.headline.source} />
                  </span>
                )}
              </p>
            )}
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-[var(--muted)]">
              {merged.email?.value && <span>{merged.email.value}</span>}
              {merged.phone?.value && <span>{merged.phone.value}</span>}
              {merged.location?.value && <span>{merged.location.value}</span>}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {merged.links.linkedin && (
                <a
                  href={merged.links.linkedin}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-full bg-[#e8f1fb] px-3 py-1 text-xs font-bold text-[var(--linkedin)]"
                >
                  LinkedIn
                </a>
              )}
              {merged.links.github && (
                <a
                  href={merged.links.github}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-full bg-[#eef0f2] px-3 py-1 text-xs font-bold text-[var(--github)]"
                >
                  GitHub
                </a>
              )}
              {merged.links.portfolio && (
                <a
                  href={merged.links.portfolio}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-full bg-[#f5ebe0] px-3 py-1 text-xs font-bold text-[#7c4a1e]"
                >
                  Portfolio
                </a>
              )}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>
      </div>

      <div className="mt-6 flex flex-wrap gap-2 border-t border-[var(--line)] pt-4 text-xs">
        {filename && (
          <span className="rounded-md bg-[var(--surface-muted)] px-2.5 py-1 font-medium text-[var(--muted)]">
            {filename}
            {model ? ` · ${model}` : ""}
            {method ? ` · ${method}` : ""}
          </span>
        )}
        {linkedin?.verified && (
          <span className="rounded-md bg-[var(--success-soft)] px-2.5 py-1 font-medium text-[var(--success)]">
            LinkedIn verified · {linkedin.experience?.length || 0} roles
          </span>
        )}
        {linkedin && !linkedin.verified && (
          <span className="rounded-md bg-[var(--warn-soft)] px-2.5 py-1 font-medium text-[var(--warn)]">
            LinkedIn not verified
          </span>
        )}
        {github?.verified && (
          <span className="rounded-md bg-[var(--success-soft)] px-2.5 py-1 font-medium text-[var(--success)]">
            GitHub verified · {github.publicRepos} repos
          </span>
        )}
        {github && !github.verified && (
          <span className="rounded-md bg-[var(--warn-soft)] px-2.5 py-1 font-medium text-[var(--warn)]">
            GitHub not verified
          </span>
        )}
        {portfolio && (
          <span className="rounded-md bg-[var(--surface-muted)] px-2.5 py-1 font-medium text-[var(--muted)]">
            Portfolio · {portfolio.projects?.length || 0} projects
          </span>
        )}
      </div>
    </header>
  );
}
