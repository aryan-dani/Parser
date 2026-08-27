"""
PyMuPDF Redaction Sidecar
─────────────────────────
A lightweight FastAPI service that accepts a PDF + a list of PII strings
and returns a forensically clean, redacted PDF.

Why a sidecar?
  PyMuPDF is a Python-only library (C bindings to MuPDF). Our main app is
  Node.js/Next.js, so we call this over HTTP instead of shelling out to a
  script on every request.

How redaction works (3 phases):
  1. SEARCH  — page.search_for(pii_string) locates every occurrence as Rects
  2. REDACT  — page.add_redact_annot(rect) + page.apply_redactions() permanently
               removes the underlying text, images, and vector art from the
               content stream. This is NOT a cosmetic overlay — the bytes are gone.
  3. SCRUB   — doc.scrub() strips metadata, JS actions, XMP, embedded files,
               and any remaining tracking data (e.g. Naukri footmarks).
"""

from __future__ import annotations

import io
import json
import logging
import re
import time
from typing import Any

import pymupdf  # PyMuPDF (successor import to deprecated `fitz`)
from fastapi import FastAPI, File, Form, UploadFile
from fastapi.responses import Response

# ─── Logging ────────────────────────────────────────────────────────────────

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
)
logger = logging.getLogger("pymupdf-sidecar")

# ─── FastAPI App ────────────────────────────────────────────────────────────

app = FastAPI(
    title="PyMuPDF Redaction Sidecar",
    version="1.0.0",
    description="Accepts a PDF + PII strings, returns a forensically clean redacted PDF.",
)


# ─── Health Check ───────────────────────────────────────────────────────────


@app.get("/health")
async def health() -> dict[str, Any]:
    """Readiness probe. Returns PyMuPDF version to confirm the lib loaded."""
    return {
        "status": "ok",
        "pymupdf_version": pymupdf.version[0],
        "mupdf_version": pymupdf.version[1],
    }


# ─── Redaction Endpoint ────────────────────────────────────────────────────


# Padding (in PDF points) added around each search hit so the white box
# comfortably covers the text even with font ascender/descender overshoot.
RECT_PADDING = 2.0

# Common regex patterns for fallback scrubbing of PII that might appear
# in slightly different forms than the exact strings we're given.
EMAIL_RE = re.compile(r"[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}")
PHONE_RE = re.compile(
    r"(?:\+?\d{1,3}[\s\-.]?)?"        # optional country code
    r"(?:\(?\d{2,5}\)?[\s\-.]?)?"      # optional area code
    r"\d{4,5}[\s\-.]?\d{4,5}"          # main number
)


def _collect_pii_strings(applicant_pii: list[str]) -> list[str]:
    """
    Deduplicate and filter PII strings.
    Short strings (≤2 chars) are skipped — they'd match too aggressively
    inside normal words and cause collateral redaction damage.
    """
    seen: set[str] = set()
    result: list[str] = []
    for s in applicant_pii:
        s = s.strip()
        if len(s) <= 2:
            continue
        key = s.lower()
        if key not in seen:
            seen.add(key)
            result.append(s)
    return result


def _redact_document(pdf_bytes: bytes, pii_strings: list[str]) -> tuple[bytes, dict[str, Any]]:
    """
    Core redaction pipeline.

    Returns:
        (redacted_pdf_bytes, stats_dict)
    """
    t0 = time.perf_counter()

    doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")
    total_hits = 0
    pages_affected = 0

    # ── Phase 1 + 2: Search & Redact ──────────────────────────────────────

    for page_num in range(len(doc)):
        page = doc[page_num]
        page_hit_count = 0

        # 1a. Search for each exact PII string the caller sent us
        for pii in pii_strings:
            hits = page.search_for(pii, quads=False)
            for rect in hits:
                # Expand the rect by padding so we don't leave half-pixels
                expanded = rect + (-RECT_PADDING, -RECT_PADDING, RECT_PADDING, RECT_PADDING)
                page.add_redact_annot(
                    expanded,
                    fill=(1, 1, 1),       # white fill
                    text="",              # no replacement text
                    cross_out=False,      # don't draw red X marks
                )
                page_hit_count += 1

        # 1b. Fallback: scan for emails and phone numbers the caller might
        #     not have sent (e.g. emails in headers, phone in footers).
        for pattern, label in [(EMAIL_RE, "email"), (PHONE_RE, "phone")]:
            text_instances = page.get_text("text")
            for match in pattern.finditer(text_instances):
                matched_text = match.group()
                # Note: We don't skip matched_text even if it's in pii_strings,
                # because the exact match might have failed if pii_strings had
                # extra formatting (e.g. "+91-1234567890" vs "1234567890" in PDF).
                # Adding overlapping redaction boxes is harmless.
                # PyMuPDF's search_for struggles with strings containing newlines.
                # If the regex matched across a line break (e.g. phone number in a narrow column),
                # we split the match and redact the chunks individually.
                for part in matched_text.split():
                    part = part.strip()
                    if len(part) >= 4:  # avoid redacting tiny generic numbers
                        hits = page.search_for(part, quads=False)
                        for rect in hits:
                            expanded = rect + (-RECT_PADDING, -RECT_PADDING, RECT_PADDING, RECT_PADDING)
                            page.add_redact_annot(expanded, fill=(1, 1, 1), text="", cross_out=False)
                            page_hit_count += 1

        # 1c. Remove all Link annotations (hyperlinks to Naukri, LinkedIn, etc.)
        link = page.first_link
        while link:
            if link.uri:
                # Redact the visual area of the link too
                if link.rect.is_valid and not link.rect.is_empty:
                    page.add_redact_annot(link.rect, fill=(1, 1, 1), text="", cross_out=False)
                    page_hit_count += 1
            link = link.next

        # 2. APPLY: bake all redaction annotations — this permanently removes
        #    underlying text, images, and drawings from the content stream.
        if page_hit_count > 0:
            page.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_REMOVE)
            pages_affected += 1

        # Also delete any remaining annotations (non-link ones too, for safety)
        while page.first_annot:
            page.delete_annot(page.first_annot)

        # Delete any remaining links
        while page.first_link:
            page.delete_link(page.first_link)

        total_hits += page_hit_count

    # ── Phase 3: Scrub ────────────────────────────────────────────────────

    # doc.scrub() removes:
    #   - XML metadata (XMP)
    #   - Embedded JavaScript and actions (OpenAction, AA)
    #   - Embedded files and attachments
    #   - Document info dict (Producer, Creator, etc.)
    try:
        doc.scrub(
            attached_files=True,
            clean_pages=True,
            embedded_files=True,
            hidden_text=True,
            javascript=True,
            metadata=True,
            redactions=True,
            redact_images=0,       # already handled by apply_redactions
            remove_links=True,
            reset_fields=True,
            reset_responses=True,
            thumbnails=True,
            xml_metadata=True,
        )
    except Exception as e:
        logger.warning(f"Failed to scrub PDF (possibly malformed xref): {e}")

    # Clear the info dict explicitly (belt-and-suspenders)
    doc.set_metadata({})

    # Garbage-collect unreferenced objects to shrink the file
    output = doc.tobytes(
        garbage=4,             # max garbage collection aggressiveness
        deflate=True,          # compress streams
        clean=True,            # sanitize content streams
    )
    doc.close()

    elapsed = time.perf_counter() - t0

    stats = {
        "total_hits": total_hits,
        "pages_affected": pages_affected,
        "total_pages": len(doc) if not doc.is_closed else 0,
        "input_size": len(pdf_bytes),
        "output_size": len(output),
        "elapsed_ms": round(elapsed * 1000, 1),
    }
    # Fix: doc is closed, get total_pages before close
    stats["total_pages"] = page_num + 1 if "page_num" in dir() else 0

    return output, stats


@app.post("/redact")
async def redact_pdf(
    file: UploadFile = File(..., description="The PDF file to redact"),
    pii: str = Form(..., description="JSON array of PII strings to redact"),
) -> Response:
    """
    Redact a PDF by permanently removing PII text, links, and metadata.

    **Parameters (multipart/form-data)**:
    - `file`: The PDF file bytes.
    - `pii`: A JSON-encoded array of strings to search for and redact.
             Example: `["john.doe@gmail.com", "+91-9876543210", "John Doe"]`

    **Returns**: The redacted PDF as `application/pdf` bytes.
    """
    # Parse the PII list
    try:
        pii_list = json.loads(pii)
        if not isinstance(pii_list, list):
            raise ValueError("pii must be a JSON array")
    except (json.JSONDecodeError, ValueError) as exc:
        return Response(
            content=json.dumps({"error": f"Invalid pii field: {exc}"}),
            status_code=400,
            media_type="application/json",
        )

    pii_strings = _collect_pii_strings([str(s) for s in pii_list])
    pdf_bytes = await file.read()

    if not pdf_bytes:
        return Response(
            content=json.dumps({"error": "Empty PDF file"}),
            status_code=400,
            media_type="application/json",
        )

    logger.info(
        "Redacting %d-byte PDF with %d PII strings: %s",
        len(pdf_bytes),
        len(pii_strings),
        [s[:20] + "..." if len(s) > 20 else s for s in pii_strings],
    )

    try:
        output, stats = _redact_document(pdf_bytes, pii_strings)
    except Exception:
        logger.exception("Redaction failed")
        return Response(
            content=json.dumps({"error": "Redaction failed — see sidecar logs"}),
            status_code=500,
            media_type="application/json",
        )

    logger.info(
        "Done: %d hits across %d pages, %dKB → %dKB in %.0fms",
        stats["total_hits"],
        stats["pages_affected"],
        stats["input_size"] // 1024,
        stats["output_size"] // 1024,
        stats["elapsed_ms"],
    )

    return Response(
        content=output,
        media_type="application/pdf",
        headers={
            "X-Redact-Hits": str(stats["total_hits"]),
            "X-Redact-Pages": str(stats["pages_affected"]),
            "X-Redact-Elapsed-Ms": str(stats["elapsed_ms"]),
        },
    )
