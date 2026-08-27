import { PDFDocument, rgb, PDFName, PDFArray, PDFDict, PDFRef, PDFRawStream, PDFStream } from "pdf-lib";
import zlib from "zlib";
import type { TextCoord } from "../applicant/types";

export interface RedactOptions {
  /** Original PDF bytes */
  pdfBuffer: Buffer;
  /** Bounding boxes of PII fields to redact */
  redactCoords: TextCoord[];
  /** Padding around each redaction box (PDF points). Default: 2 */
  padding?: number;
  /** Fill color. Default: white */
  fillColor?: { r: number; g: number; b: number };
}

export interface RedactResult {
  /** Sanitized PDF as Buffer */
  buffer: Buffer;
  /** Number of text regions redacted */
  redactedCount: number;
  /** Number of hyperlink annotations removed */
  linksRemoved: number;
}

function safeNumber(item: any): number {
  if (typeof item === "number") return item;
  if (!item) return 0;
  if (typeof item.asNumber === "function") return item.asNumber();
  if (typeof item.numberValue === "function") return item.numberValue();
  if (typeof item.value === "number") return item.value;
  const parsed = Number(item.toString());
  return isNaN(parsed) ? 0 : parsed;
}

function escapeRegExp(string: string): string {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function redactPdf(opts: RedactOptions): Promise<RedactResult> {
  const { pdfBuffer, redactCoords, padding = 2, fillColor = { r: 1, g: 1, b: 1 } } = opts;
  
  if (!pdfBuffer || pdfBuffer.length === 0) {
    return { buffer: pdfBuffer, redactedCount: 0, linksRemoved: 0 };
  }

  const pdfDoc = await PDFDocument.load(pdfBuffer);

  // 1. Remove document-level catalog actions and tracking metadata
  pdfDoc.catalog.delete(PDFName.of('OpenAction'));
  pdfDoc.catalog.delete(PDFName.of('AA'));
  pdfDoc.catalog.delete(PDFName.of('Metadata'));
  pdfDoc.catalog.delete(PDFName.of('PieceInfo'));

  // Clear Trailer Info Dictionary (removes embedded metadata like Naukri /Tracking_Info, /Producer, etc.)
  if (pdfDoc.context.trailerInfo?.Info) {
    const infoDict = pdfDoc.context.lookup(pdfDoc.context.trailerInfo.Info);
    if (infoDict instanceof PDFDict) {
      infoDict.keys().forEach((key) => {
        infoDict.delete(key);
      });
    }
  }

  let linksRemoved = 0;
  
  // Group coordinates by 0-indexed page number
  const coordsByPage = new Map<number, TextCoord[]>();
  const stringsToScrub = new Set<string>();

  for (const coord of redactCoords || []) {
    const pageIndex = coord.page - 1;
    if (!coordsByPage.has(pageIndex)) {
      coordsByPage.set(pageIndex, []);
    }
    coordsByPage.get(pageIndex)!.push(coord);
    if (coord.text && coord.text.trim().length > 1) {
      stringsToScrub.add(coord.text.trim());
    }
  }

  const rgbColor = rgb(fillColor.r, fillColor.g, fillColor.b);
  const totalPages = pdfDoc.getPageCount();

  for (let pageIndex = 0; pageIndex < totalPages; pageIndex++) {
    const page = pdfDoc.getPage(pageIndex);
    const coords = coordsByPage.get(pageIndex) || [];
    
    // ──────────────────────────────────────────────────────────────────
    // 2. Process and REMOVE all hyperlink annotations on this page
    // ──────────────────────────────────────────────────────────────────
    const annotsRef = page.node.get(PDFName.of('Annots'));
    if (annotsRef) {
      try {
        const annotsArray = pdfDoc.context.lookup(annotsRef);
        if (annotsArray instanceof PDFArray) {
          for (let j = 0; j < annotsArray.size(); j++) {
            const itemRef = annotsArray.get(j);
            const item = pdfDoc.context.lookup(itemRef);
            
            if (item instanceof PDFDict) {
              const subtype = item.get(PDFName.of('Subtype'));
              const isLink = subtype?.toString() === '/Link';
              
              if (isLink) {
                linksRemoved++;
                
                // Extract URI string to also scrub from content stream
                const action = item.get(PDFName.of('A'));
                if (action) {
                  const actDict = action instanceof PDFDict ? action : pdfDoc.context.lookup(action);
                  if (actDict instanceof PDFDict) {
                    const uri = actDict.get(PDFName.of('URI'))?.toString() || "";
                    const cleanUri = uri.replace(/^\(|\)$/g, "").trim();
                    if (cleanUri.length > 3) {
                      stringsToScrub.add(cleanUri);
                    }
                  }
                }

                // Inspect link's Rect to auto-redact its visual area
                const rect = item.get(PDFName.of('Rect'));
                if (rect instanceof PDFArray && rect.size() >= 4) {
                  const llx = safeNumber(rect.get(0));
                  const lly = safeNumber(rect.get(1));
                  const urx = safeNumber(rect.get(2));
                  const ury = safeNumber(rect.get(3));
                  
                  const width = Math.abs(urx - llx);
                  const height = Math.abs(ury - lly);

                  if (width > 0 && height > 0) {
                    coords.push({
                      page: pageIndex + 1,
                      text: "link_annotation",
                      type: "annotation_derived",
                      x: Math.min(llx, urx),
                      y: Math.min(lly, ury),
                      width,
                      height,
                    });
                  }
                }

                // Strip the annotation dict properties
                item.delete(PDFName.of('A'));
                item.delete(PDFName.of('Subtype'));
                item.delete(PDFName.of('Dest'));
                item.delete(PDFName.of('PA'));
                item.set(PDFName.of('Rect'), pdfDoc.context.obj([0, 0, 0, 0]));
              }
            }
          }
        }
      } catch {
        // Best-effort
      }
    }

    // ALWAYS delete page-level interactive and metadata entries
    page.node.delete(PDFName.of('Annots'));
    page.node.delete(PDFName.of('AA'));
    page.node.delete(PDFName.of('OpenAction'));
    page.node.delete(PDFName.of('PieceInfo'));

    // ──────────────────────────────────────────────────────────────────
    // 3. Draw white rectangles over all redaction coordinates
    // ──────────────────────────────────────────────────────────────────
    for (const coord of coords) {
      if (isNaN(coord.x) || isNaN(coord.y) || isNaN(coord.width) || isNaN(coord.height)) continue;
      page.drawRectangle({
        x: Math.max(0, coord.x - padding),
        y: Math.max(0, coord.y - padding),
        width: coord.width + 2 * padding,
        height: coord.height + 2 * padding,
        color: rgbColor,
      });
    }
  }

  // ──────────────────────────────────────────────────────────────────
  // 4. Comprehensive Indirect Objects Scrubbing:
  //    Scrub URLs, emails, and PII from ALL PDFDict & PDFStream objects
  // ──────────────────────────────────────────────────────────────────
  const genericEmailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi;
  const genericUrlRegex = /https?:\/\/[^\s()<>\x00-\x1f]*/gi;
  const genericDomainRegex = /\b[\w.-]+\.[a-z]{2,}\b/gi;

  for (const [ref, obj] of pdfDoc.context.enumerateIndirectObjects()) {
    // A. Clean indirect dictionaries (e.g. metadata dicts, action dicts, etc.)
    if (obj instanceof PDFDict) {
      for (const key of obj.keys()) {
        const val = obj.get(key);
        const valStr = val?.toString() || '';
        if (genericUrlRegex.test(valStr) || valStr.includes('naukri') || valStr.includes('rdxfootmark')) {
          genericUrlRegex.lastIndex = 0;
          obj.delete(key);
        }
      }
    }

    // B. Clean indirect streams (content streams, XObjects, metadata streams)
    if (obj instanceof PDFRawStream || obj instanceof PDFStream) {
      try {
        const rawBuf = Buffer.from((obj as any).contents);
        let decompressed: Buffer;
        try {
          decompressed = zlib.unzipSync(rawBuf);
        } catch {
          try {
            decompressed = zlib.inflateRawSync(rawBuf);
          } catch {
            decompressed = rawBuf;
          }
        }

        let textStr = decompressed.toString('latin1');
        let modified = false;

        // Scrub known PII strings
        for (const targetStr of stringsToScrub) {
          if (!targetStr) continue;
          const escaped = escapeRegExp(targetStr);
          const regex = new RegExp(escaped, 'gi');
          if (regex.test(textStr)) {
            textStr = textStr.replace(regex, (match) => " ".repeat(match.length));
            modified = true;
          }
          const hex = Buffer.from(targetStr, 'utf8').toString('hex');
          if (hex) {
            const hexRegex = new RegExp(`<${hex}>`, 'gi');
            if (hexRegex.test(textStr)) {
              const spaceHex = '20'.repeat(targetStr.length);
              textStr = textStr.replace(hexRegex, `<${spaceHex}>`);
              modified = true;
            }
          }
        }

        // Generic patterns
        genericEmailRegex.lastIndex = 0;
        if (genericEmailRegex.test(textStr)) {
          genericEmailRegex.lastIndex = 0;
          textStr = textStr.replace(genericEmailRegex, (m) => " ".repeat(m.length));
          modified = true;
        }

        genericUrlRegex.lastIndex = 0;
        if (genericUrlRegex.test(textStr)) {
          genericUrlRegex.lastIndex = 0;
          textStr = textStr.replace(genericUrlRegex, (m) => " ".repeat(m.length));
          modified = true;
        }

        genericDomainRegex.lastIndex = 0;
        if (genericDomainRegex.test(textStr)) {
          genericDomainRegex.lastIndex = 0;
          textStr = textStr.replace(genericDomainRegex, (m) => " ".repeat(m.length));
          modified = true;
        }

        if (modified) {
          const newCompressed = zlib.deflateSync(Buffer.from(textStr, 'latin1'));
          (obj as any).dict?.set?.(PDFName.of('Filter'), PDFName.of('FlateDecode'));
          (obj as any).contents = new Uint8Array(newCompressed);
        }
      } catch {
        // Best effort
      }
    }
  }

  const modifiedPdfBytes = await pdfDoc.save();
  return {
    buffer: Buffer.from(modifiedPdfBytes),
    redactedCount: redactCoords ? redactCoords.length : 0,
    linksRemoved,
  };
}
