import type { MergedProfile } from "@/lib/types";

export function dossierToMarkdown(merged: MergedProfile): string {
  const lines: string[] = [];
  lines.push(`# ${merged.name?.value || "Candidate"}`);
  if (merged.headline?.value) lines.push(`\n**${merged.headline.value}**\n`);
  const contact = [
    merged.email?.value,
    merged.phone?.value,
    merged.location?.value,
    merged.links.linkedin,
    merged.links.github,
    merged.links.portfolio,
  ].filter(Boolean);
  if (contact.length) lines.push(contact.join(" · "));
  if (merged.summary?.value) {
    lines.push("\n## About\n");
    lines.push(merged.summary.value);
  }
  if (merged.experience.length) {
    lines.push("\n## Experience\n");
    for (const e of merged.experience) {
      lines.push(`- **${e.title}** @ ${e.company}${e.description ? ` — ${e.description}` : ""}`);
    }
  }
  if (merged.education.length) {
    lines.push("\n## Education\n");
    for (const e of merged.education) {
      lines.push(`- ${e.degree || "Studies"} — ${e.institution}`);
    }
  }
  if (merged.skills.length) {
    lines.push("\n## Skills\n");
    lines.push(merged.skills.map((s) => s.skill).join(", "));
  }
  if (merged.projects.length) {
    lines.push("\n## Projects\n");
    for (const p of merged.projects) {
      lines.push(`- **${p.name}**${p.url ? ` (${p.url})` : ""}${p.description ? ` — ${p.description}` : ""}`);
    }
  }
  return lines.join("\n");
}
