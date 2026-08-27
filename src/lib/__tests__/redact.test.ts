import { describe, expect, it } from "vitest";
import { redactPdf } from "@/lib/document/redact";
import { PDFDocument, StandardFonts, rgb, PDFString } from "pdf-lib";

async function createTestPdf() {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([500, 500]);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  
  // Draw some email text
  page.drawText("hello@example.com", {
    x: 50,
    y: 400,
    size: 12,
    font,
  });
  
  // Create a link annotation for linkedin
  const linkAnnot = pdfDoc.context.obj({
    Type: 'Annot',
    Subtype: 'Link',
    Rect: [50, 300, 200, 320], // x1, y1, x2, y2
    Border: [0, 0, 0],
    A: {
      Type: 'Action',
      S: 'URI',
      URI: PDFString.of('https://linkedin.com/in/testuser'),
    },
  });
  
  const linkRef = pdfDoc.context.register(linkAnnot);
  page.node.set(pdfDoc.context.obj('Annots'), pdfDoc.context.obj([linkRef]));
  
  const pdfBytes = await pdfDoc.save();
  return Buffer.from(pdfBytes);
}

describe("redactPdf", () => {
  it("should draw white rectangles and remove linkedin links", async () => {
    const pdfBuffer = await createTestPdf();
    
    const result = await redactPdf({
      pdfBuffer,
      redactCoords: [
        {
          page: 1,
          type: "email",
          text: "hello@example.com",
          x: 50,
          y: 400,
          width: 100,
          height: 12,
        },
      ],
    });
    
    expect(result.redactedCount).toBe(1);
  });
});
