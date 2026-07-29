import type { GitHubProfile } from "@/lib/types";

function languageWeights(languages: Record<string, number>) {
  const entries = Object.entries(languages).sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((s, [, v]) => s + v, 0) || 1;
  return entries.slice(0, 8).map(([lang, value]) => ({
    lang,
    pct: Math.round((value / total) * 100),
  }));
}

export function ActivityPanel({ github }: { github: GitHubProfile }) {
  const langs = languageWeights(github.languages || {});
  const activity = github.activity;

  return (
    <div className="grid gap-6 sm:grid-cols-2">
      <div>
        <h3 className="mb-3 text-sm font-bold uppercase tracking-[0.12em] text-[var(--muted)]">
          Languages
        </h3>
        {langs.length === 0 ? (
          <p className="text-sm text-[var(--muted)]">No language data.</p>
        ) : (
          <ul className="space-y-2.5">
            {langs.map(({ lang, pct }) => (
              <li key={lang}>
                <div className="mb-1 flex justify-between text-xs font-medium">
                  <span>{lang}</span>
                  <span className="text-[var(--muted)]">{pct}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-[var(--surface-muted)]">
                  <div
                    className="h-full rounded-full bg-[var(--accent)]"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-4">
        <div>
          <h3 className="mb-2 text-sm font-bold uppercase tracking-[0.12em] text-[var(--muted)]">
            Profile
          </h3>
          <p className="text-sm text-[var(--muted)]">
            {github.publicRepos} repos · {github.followers} followers · {github.following}{" "}
            following
            {github.company ? ` · ${github.company}` : ""}
            {github.createdAt
              ? ` · since ${new Date(github.createdAt).getFullYear()}`
              : ""}
          </p>
          {github.orgs?.length > 0 && (
            <p className="mt-2 text-sm text-[var(--ink)]">
              Orgs: {github.orgs.map((o) => o.login).join(", ")}
            </p>
          )}
        </div>

        {activity && (
          <div>
            <h3 className="mb-2 text-sm font-bold uppercase tracking-[0.12em] text-[var(--muted)]">
              Recent public activity
            </h3>
            <p className="mb-2 text-sm text-[var(--muted)]">
              {activity.pushes} pushes · {activity.pullRequests} PRs · {activity.issues} issues
            </p>
            <ul className="space-y-1 text-xs text-[var(--muted)]">
              {activity.recent.slice(0, 6).map((ev, i) => (
                <li key={i}>
                  {ev.type}
                  {ev.repo ? ` · ${ev.repo}` : ""}
                  {ev.createdAt ? ` · ${new Date(ev.createdAt).toLocaleDateString()}` : ""}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
