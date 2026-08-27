import type { TextCoord } from "../applicant/types";

export interface PdfTextItem {
  page: number;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** pdf.js transform [a,b,c,d,e,f] → bounding box in PDF user space. */
export function transformToBox(transform: number[], width: number, height: number) {
  const tx = transform[4] ?? 0;
  const ty = transform[5] ?? 0;
  const fontHeight = Math.hypot(transform[2] ?? 0, transform[3] ?? height);
  return {
    x: Math.round(tx * 100) / 100,
    y: Math.round(ty * 100) / 100,
    width: Math.round(Math.abs(width) * 100) / 100,
    height: Math.round(Math.abs(fontHeight || height) * 100) / 100,
  };
}

export async function extractPdfTextItems(buffer: Buffer): Promise<PdfTextItem[]> {
  const { getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const items: PdfTextItem[] = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();
    for (const item of content.items) {
      if (!("str" in item) || typeof item.str !== "string" || !item.str.trim()) continue;
      const t = item.transform as number[];
      const box = transformToBox(t, item.width ?? 0, item.height ?? 12);
      items.push({
        page: pageNum,
        text: item.str,
        ...box,
      });
    }
  }

  return items;
}

function normalizePhoneDigits(s: string): string {
  return s.replace(/\D/g, "");
}

function itemsOnSameLine(a: PdfTextItem, b: PdfTextItem, tolerance = 4): boolean {
  return a.page === b.page && Math.abs(a.y - b.y) <= tolerance;
}

/** Merge adjacent text items on the same line into phrases. */
export function mergeLineItems(items: PdfTextItem[]): PdfTextItem[] {
  const sorted = [...items].sort((a, b) => {
    if (a.page !== b.page) return a.page - b.page;
    if (Math.abs(b.y - a.y) > 2) return b.y - a.y;
    return a.x - b.x;
  });

  const merged: PdfTextItem[] = [];
  for (const item of sorted) {
    const last = merged[merged.length - 1];
    if (last && itemsOnSameLine(last, item) && item.x - (last.x + last.width) < 8) {
      last.text += item.text;
      last.width = item.x + item.width - last.x;
      last.height = Math.max(last.height, item.height);
    } else {
      merged.push({ ...item });
    }
  }
  return merged;
}

function toCoord(item: PdfTextItem, type: TextCoord["type"]): TextCoord {
  return {
    page: item.page,
    text: item.text.trim(),
    type,
    x: item.x,
    y: item.y,
    width: item.width,
    height: item.height,
  };
}

export function matchContactCoords(opts: {
  items: PdfTextItem[];
  email?: string;
  phone?: string;
  name?: string;
  linkedin?: string;
  github?: string;
}): {
  emailCoords: TextCoord | null;
  phoneNumberCoords: TextCoord | null;
  nameCoords: TextCoord | null;
  lastNameCoords: TextCoord | null;
  linkedinCoords: TextCoord | null;
  githubCoords: TextCoord | null;
  coordinates: TextCoord[];
} {
  const merged = mergeLineItems(opts.items);
  const coordinates: TextCoord[] = [];

  let emailCoords: TextCoord | null = null;
  if (opts.email) {
    const target = opts.email.toLowerCase();
    for (const item of merged) {
      if (item.text.toLowerCase().includes(target)) {
        emailCoords = toCoord(item, "email");
        coordinates.push(emailCoords);
        break;
      }
    }
  }

  let phoneNumberCoords: TextCoord | null = null;
  if (opts.phone) {
    const digits = normalizePhoneDigits(opts.phone);
    for (const item of merged) {
      const itemDigits = normalizePhoneDigits(item.text);
      if (itemDigits.length >= 10 && (itemDigits.includes(digits.slice(-10)) || digits.includes(itemDigits.slice(-10)))) {
        phoneNumberCoords = toCoord(item, "phone");
        coordinates.push(phoneNumberCoords);
        break;
      }
    }
  }

  let nameCoords: TextCoord | null = null;
  let lastNameCoords: TextCoord | null = null;
  if (opts.name?.trim()) {
    const parts = opts.name.trim().split(/\s+/);
    const full = opts.name.trim().toUpperCase();
    const last = parts[parts.length - 1]?.toUpperCase();

    for (const item of merged) {
      const t = item.text.trim().toUpperCase();
      if (!nameCoords && t === full) {
        nameCoords = toCoord(item, "name");
        coordinates.push(nameCoords);
      }
      if (last && t === last) {
        lastNameCoords = toCoord(item, "lastName");
        if (!coordinates.some((c) => c.type === "lastName")) {
          coordinates.push(lastNameCoords);
        }
      }
    }
  }

  let linkedinCoords: TextCoord | null = null;
  if (opts.linkedin) {
    const match = opts.linkedin.match(/linkedin\.com\/in\/([^/]+)/i);
    if (match && match[1]) {
      const slug = match[1].toLowerCase();
      for (const item of merged) {
        if (item.text.toLowerCase().includes(slug)) {
          linkedinCoords = toCoord(item, "linkedin");
          coordinates.push(linkedinCoords);
          break;
        }
      }
    }
  }

  let githubCoords: TextCoord | null = null;
  if (opts.github) {
    const match = opts.github.match(/github\.com\/([^/]+)/i);
    if (match && match[1]) {
      const username = match[1].toLowerCase();
      for (const item of merged) {
        if (item.text.toLowerCase().includes(username)) {
          githubCoords = toCoord(item, "github");
          coordinates.push(githubCoords);
          break;
        }
      }
    }
  }

  return { emailCoords, phoneNumberCoords, nameCoords, lastNameCoords, linkedinCoords, githubCoords, coordinates };
}
