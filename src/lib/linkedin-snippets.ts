import type { ExperienceEntry } from "./types";

/**
 * Convert LinkedIn scrape snippet lines into provisional experience rows
 * when structured LLM experience is empty.
 */
export function experienceFromSnippets(snippets: string[]): ExperienceEntry[] {
  const out: ExperienceEntry[] = [];
  const seen = new Set<string>();

  for (const raw of snippets) {
    const line = raw.replace(/^[-*•\d.)\s]+/, "").trim();
    if (line.length < 12 || line.length > 220) continue;
    if (/sign in|join now|cookie|linkedin corporation/i.test(line)) continue;

    let title = "";
    let company = "";
    let description: string | undefined;

    const atMatch = line.match(
      /^(.+?)\s+(?:at|@|·|\||—|–|-)\s+(.+?)(?:\s*[|(—–-]\s*|\s+\(|$)/i
    );
    if (atMatch) {
      title = atMatch[1].trim();
      company = atMatch[2].replace(/\s+/g, " ").trim();
    } else {
      const pipe = line.split(/\s+[|·]\s+/);
      if (pipe.length >= 2) {
        title = pipe[0].trim();
        company = pipe[1].trim();
      } else {
        continue;
      }
    }

    title = title.replace(/\s+/g, " ").slice(0, 100);
    company = company.replace(/\s+/g, " ").slice(0, 100);
    if (!title || !company || title.length < 2 || company.length < 2) continue;
    if (/^(experience|education|skills|about)$/i.test(title)) continue;

    const key = `${company.toLowerCase()}::${title.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);

    // Leftover text after company as light description
    const rest = line.slice(line.toLowerCase().indexOf(company.toLowerCase()) + company.length).trim();
    if (rest.length > 8 && rest.length < 180) description = rest.replace(/^[\s|·—–-]+/, "");

    out.push({ company, title, description });
    if (out.length >= 10) break;
  }

  return out;
}
