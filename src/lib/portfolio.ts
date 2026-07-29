import { parsePortfolioText } from "./llm/extract";
import type { PortfolioProfile } from "./types";

function getApiKey() {
  const key = process.env.TAVILY_API_KEY;
  if (!key) throw new Error("TAVILY_API_KEY is not set");
  return key;
}

async function extractUrl(url: string): Promise<string | null> {
  const response = await fetch("https://api.tavily.com/extract", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      api_key: getApiKey(),
      urls: [url],
      extract_depth: "advanced",
      format: "markdown",
      query: "about projects experience skills work portfolio",
      chunks_per_source: 5,
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Portfolio extract failed (${response.status}): ${body.slice(0, 200)}`);
  }

  const data = (await response.json()) as {
    results?: { raw_content?: string; url?: string }[];
    failed_results?: { error?: string }[];
  };

  if (!data.results?.length) {
    throw new Error(data.failed_results?.[0]?.error || "Could not extract portfolio page");
  }

  return data.results.map((r) => r.raw_content || "").join("\n\n").trim() || null;
}

async function crawlPortfolio(url: string): Promise<string> {
  try {
    const response = await fetch("https://api.tavily.com/crawl", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: getApiKey(),
        url,
        max_depth: 2,
        max_breadth: 10,
        limit: 15,
        extract_depth: "advanced",
        instructions:
          "Focus on about, projects, work, experience, skills, education, blog, and case-study pages. Skip login, cart, and legal pages.",
      }),
    });

    if (!response.ok) return "";
    const data = (await response.json()) as {
      results?: { raw_content?: string; url?: string }[];
    };
    return (data.results || [])
      .map((r) => `## ${r.url}\n${r.raw_content || ""}`)
      .join("\n\n")
      .slice(0, 40000);
  } catch {
    return "";
  }
}

export async function extractPortfolio(url: string): Promise<PortfolioProfile> {
  if (!url.startsWith("http")) {
    throw new Error("Portfolio URL must start with http(s)");
  }

  let content = "";
  try {
    content = (await extractUrl(url)) || "";
  } catch {
    content = "";
  }

  const crawled = await crawlPortfolio(url);
  if (crawled) {
    content = [content, crawled].filter(Boolean).join("\n\n---\n\n");
  }

  if (!content || content.length < 40) {
    throw new Error(
      "Could not extract portfolio content. The site may block crawlers or require JavaScript."
    );
  }

  const structured = await parsePortfolioText(content, url);
  return {
    url,
    ...structured,
    education: structured.education ?? [],
    rawSnippet: content.slice(0, 8000),
    source: "portfolio",
  };
}
