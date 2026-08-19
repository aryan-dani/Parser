import type { TechnicalSkillsBuckets } from "./types";

export const TECHNICAL_SKILL_BUCKETS = [
  "Frontend Development",
  "Backend Development",
  "Programming & CS Fundamentals",
  "Tools & Platforms",
  "DevOps & Cloud",
  "Databases",
  "Testing",
  "Mobile Development",
  "Others",
] as const;

const BUCKET_KEYWORDS: Record<(typeof TECHNICAL_SKILL_BUCKETS)[number], RegExp[]> = {
  "Frontend Development": [
    /\breact\b/i,
    /\bvue\b/i,
    /\bangular\b/i,
    /\bsvelte\b/i,
    /\bnext\.?js\b/i,
    /\bnuxt\b/i,
    /\bhtml\b/i,
    /\bcss\b/i,
    /\btailwind\b/i,
    /\bbootstrap\b/i,
    /\btypescript\b/i,
    /\bjavascript\b/i,
    /\bwebpack\b/i,
    /\bvite\b/i,
    /\bredux\b/i,
  ],
  "Backend Development": [
    /\bnode\.?js\b/i,
    /\bexpress\b/i,
    /\bnestjs\b/i,
    /\bdjango\b/i,
    /\bflask\b/i,
    /\bfastapi\b/i,
    /\bspring\b/i,
    /\brails\b/i,
    /\bphp\b/i,
    /\blaravel\b/i,
    /\bgraphql\b/i,
    /\brest\s*api\b/i,
    /\bmicroservices\b/i,
    /\bgRPC\b/i,
  ],
  "Programming & CS Fundamentals": [
    /\bpython\b/i,
    /\bjava\b/i,
    /\bc\+\+\b/i,
    /\bc#\b/i,
    /\bgo\b/i,
    /\brust\b/i,
    /\bruby\b/i,
    /\bscala\b/i,
    /\bkotlin\b/i,
    /\bswift\b/i,
    /\bdata structures\b/i,
    /\balgorithms\b/i,
    /\boop\b/i,
  ],
  "Tools & Platforms": [
    /\bgit\b/i,
    /\bgithub\b/i,
    /\bgitlab\b/i,
    /\bjira\b/i,
    /\bfigma\b/i,
    /\bpostman\b/i,
    /\bvs\s*code\b/i,
    /\bintellij\b/i,
    /\bslack\b/i,
    /\bconfluence\b/i,
  ],
  "DevOps & Cloud": [
    /\baws\b/i,
    /\bazure\b/i,
    /\bgcp\b/i,
    /\bkubernetes\b/i,
    /\bk8s\b/i,
    /\bdocker\b/i,
    /\bterraform\b/i,
    /\bansible\b/i,
    /\bci\/?cd\b/i,
    /\bjenkins\b/i,
    /\bcloud\s*architecture\b/i,
    /\bdevops\b/i,
    /\bhelm\b/i,
    /\bargo\s*cd\b/i,
  ],
  Databases: [
    /\bmongodb\b/i,
    /\bpostgres\b/i,
    /\bmysql\b/i,
    /\bsql\b/i,
    /\bredis\b/i,
    /\belasticsearch\b/i,
    /\bdynamodb\b/i,
    /\bcassandra\b/i,
    /\bsqlite\b/i,
    /\boracle\b/i,
  ],
  Testing: [
    /\bjest\b/i,
    /\bcypress\b/i,
    /\bselenium\b/i,
    /\bplaywright\b/i,
    /\bunit\s*test/i,
    /\bintegration\s*test/i,
    /\bpytest\b/i,
    /\bmocha\b/i,
    /\bvitest\b/i,
    /\bqa\b/i,
  ],
  "Mobile Development": [
    /\breact\s*native\b/i,
    /\bflutter\b/i,
    /\bandroid\b/i,
    /\bios\b/i,
    /\bswiftui\b/i,
    /\bxamarin\b/i,
    /\bionic\b/i,
  ],
  Others: [],
};

export function emptyTechnicalSkills(): TechnicalSkillsBuckets {
  return {
    "Frontend Development": [],
    "Backend Development": [],
    "Programming & CS Fundamentals": [],
    "Tools & Platforms": [],
    "DevOps & Cloud": [],
    Databases: [],
    Testing: [],
    "Mobile Development": [],
    Others: [],
  };
}

export function classifyTechnicalSkills(skills: string[]): TechnicalSkillsBuckets {
  const buckets = emptyTechnicalSkills();
  const seen = new Set<string>();

  for (const raw of skills) {
    const skill = raw?.trim();
    if (!skill) continue;
    const key = skill.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    let matched = false;
    for (const bucket of TECHNICAL_SKILL_BUCKETS) {
      if (bucket === "Others") continue;
      const patterns = BUCKET_KEYWORDS[bucket];
      if (patterns.some((re) => re.test(skill))) {
        buckets[bucket].push(skill);
        matched = true;
        break;
      }
    }
    if (!matched) {
      buckets.Others.push(skill);
    }
  }

  return buckets;
}
