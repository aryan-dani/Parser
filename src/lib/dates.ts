/** Human-readable date helpers for resume/LinkedIn/GitHub fields. */

export function isBlankDegree(degree?: string): boolean {
  if (!degree?.trim()) return true;
  return /^(n\/?a|none|unknown|null|undefined|-)$/i.test(degree.trim());
}

export function formatDateDisplay(raw?: string): string | undefined {
  if (!raw?.trim()) return undefined;
  const s = raw.trim();

  // Already human-ish
  if (/^(present|current|now)$/i.test(s)) return "Present";
  if (/^[A-Za-z]{3,9}\s+\d{4}$/.test(s)) return s;
  if (/^\d{4}$/.test(s)) return s;
  if (/^\d{4}\s*[-–—]\s*(\d{4}|present|current)$/i.test(s)) {
    return s.replace(/current/i, "Present");
  }

  // ISO timestamps
  const iso = s.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?(?:T.*)?$/);
  if (iso) {
    const year = iso[1];
    const month = Number(iso[2]);
    const months = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ];
    if (month >= 1 && month <= 12) return `${months[month - 1]} ${year}`;
    return year;
  }

  // 2022-07 or 07/2022
  const ym = s.match(/^(\d{4})[\/\-](\d{1,2})$/) || s.match(/^(\d{1,2})[\/\-](\d{4})$/);
  if (ym) {
    const year = ym[0].includes(ym[1]) && ym[1].length === 4 ? ym[1] : ym[2];
    const monthNum = ym[1].length === 4 ? Number(ym[2]) : Number(ym[1]);
    const months = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ];
    if (monthNum >= 1 && monthNum <= 12) return `${months[monthNum - 1]} ${year}`;
  }

  return s.replace(/T\d{2}:\d{2}:\d{2}.*Z?$/, "").replace(/-/g, " ");
}

export function formatDateRange(start?: string, end?: string): string {
  const a = formatDateDisplay(start);
  const b = formatDateDisplay(end);
  if (a && b) return `${a} – ${b}`;
  if (a) return a;
  if (b) return b;
  return "";
}

/** Sort key: higher = more recent. Present/current sorts first. */
export function dateSortKey(start?: string, end?: string): number {
  const parse = (raw?: string): number => {
    if (!raw?.trim()) return 0;
    const s = raw.trim();
    if (/^(present|current|now)$/i.test(s)) return 999999;
    const iso = s.match(/^(\d{4})-(\d{2})/);
    if (iso) return Number(iso[1]) * 100 + Number(iso[2]);
    const year = s.match(/(20\d{2}|19\d{2})/);
    if (year) return Number(year[1]) * 100;
    return 0;
  };
  return Math.max(parse(end), parse(start));
}

export function cleanEducationEntry<T extends { degree: string; institution: string }>(
  e: T
): T | null {
  if (!e.institution?.trim()) return null;
  if (isBlankDegree(e.degree)) {
    return { ...e, degree: e.degree?.trim() && !isBlankDegree(e.degree) ? e.degree : "" };
  }
  return e;
}
