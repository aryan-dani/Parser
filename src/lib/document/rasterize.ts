import { PDFDocument } from "pdf-lib";
import { definePDFJSModule, renderPageAsImage, getDocumentProxy } from "unpdf";

let pdfJsDefined = false;

export interface RasterizeOptions {
  pdfBuffer: Buffer;
  scale?: number;
}

export async function rasterizePdf(opts: RasterizeOptions): Promise<Buffer> {
  const { pdfBuffer, scale = 2.0 } = opts;
  
  if (!pdfJsDefined) {
    const pdfjs = await import("pdfjs-dist");
    await definePDFJSModule(() => Promise.resolve(pdfjs));
    pdfJsDefined = true;
  }
  
  const uint8Array = new Uint8Array(pdfBuffer);
  
  // Create a proxy to get the number of pages
  const proxy = await getDocumentProxy(uint8Array);
  const numPages = proxy.numPages;

  // Create a new empty PDF
  const newPdf = await PDFDocument.create();

  for (let i = 1; i <= numPages; i++) {
    try {
      // Render the page as a PNG image buffer
      const imageBuffer = await renderPageAsImage(uint8Array, i, {
        canvasImport: () => import("@napi-rs/canvas"),
        scale,
      });

      // Embed the PNG into the new PDF
      // Note: renderPageAsImage returns ArrayBuffer, embedPng can take ArrayBuffer or Uint8Array
      const pdfImage = await newPdf.embedPng(imageBuffer);
      const dims = pdfImage.scale(1 / scale); // scale back down to original PDF dimensions

      // Add a page matching the original dimensions
      const page = newPdf.addPage([dims.width, dims.height]);
      
      // Draw the image onto the page
      page.drawImage(pdfImage, {
        x: 0,
        y: 0,
        width: dims.width,
        height: dims.height,
      });
    } catch (err) {
      console.error(`Failed to rasterize page ${i}:`, err);
      // If rasterization fails, we must throw to avoid leaking PII via fallback.
      throw new Error(`Failed to rasterize page ${i} for redaction: ${err}`);
    }
  }

  // Save the new image-only PDF
  const newPdfBytes = await newPdf.save();
  return Buffer.from(newPdfBytes);
}
