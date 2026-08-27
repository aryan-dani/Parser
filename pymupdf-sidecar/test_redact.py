# Test script: send a PDF to the PyMuPDF sidecar for redaction
# Usage: python test_redact.py

import json
import sys
import os

def test_redact():
    """Send the sample Naukri PDF to the sidecar with PII strings and verify."""
    import urllib.request
    import urllib.error

    # Find the sample PDF
    project_root = os.path.join(os.path.dirname(__file__), "..")

    # Try known test PDFs
    for name in ["Naukri_MahendraReddy[8y_4m].pdf", "input.pdf"]:
        pdf_path = os.path.join(project_root, name)
        if os.path.exists(pdf_path):
            break
    else:
        # Fallback: grab any PDF in the project root
        for f in os.listdir(project_root):
            if f.endswith(".pdf"):
                pdf_path = os.path.join(project_root, f)
                break
        else:
            print("ERROR: No test PDF found")
            sys.exit(1)

    print(f"Using test PDF: {os.path.basename(pdf_path)}")
    
    with open(pdf_path, "rb") as f:
        pdf_bytes = f.read()
    print(f"PDF size: {len(pdf_bytes):,} bytes")

    # Extract name from filename for PII strings (e.g. "Naukri_MahendraReddy[8y_4m].pdf" -> "Mahendra Reddy")
    # Also use pymupdf to extract some text for more targeted PII detection
    import pymupdf
    doc = pymupdf.open(pdf_path)
    first_page_text = doc[0].get_text("text") if len(doc) > 0 else ""
    doc.close()

    # Use some real PII from the first page for testing
    pii_strings = [
        "Mahendra Reddy",
        "Mahendra",
        "Reddy",
    ]

    # Try to find email/phone from the first page text
    import re
    email_match = re.search(r"[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}", first_page_text)
    if email_match:
        pii_strings.append(email_match.group())
    phone_match = re.search(r"(?:\+?\d{1,3}[\s\-.]?)?(?:\(?\d{2,5}\)?[\s\-.]?)?\d{4,5}[\s\-.]?\d{4,5}", first_page_text)
    if phone_match:
        pii_strings.append(phone_match.group())
    
    # Build multipart/form-data manually
    boundary = "----TestBoundary123456"
    body = b""
    
    # Add file field
    body += f"--{boundary}\r\n".encode()
    body += b'Content-Disposition: form-data; name="file"; filename="test.pdf"\r\n'
    body += b"Content-Type: application/pdf\r\n\r\n"
    body += pdf_bytes
    body += b"\r\n"
    
    # Add pii field
    body += f"--{boundary}\r\n".encode()
    body += b'Content-Disposition: form-data; name="pii"\r\n\r\n'
    body += json.dumps(pii_strings).encode()
    body += b"\r\n"
    
    body += f"--{boundary}--\r\n".encode()
    
    # Send request
    url = "http://localhost:8100/redact"
    req = urllib.request.Request(
        url,
        data=body,
        headers={
            "Content-Type": f"multipart/form-data; boundary={boundary}",
        },
        method="POST",
    )
    
    print(f"\nSending to {url} with {len(pii_strings)} PII strings...")
    print(f"PII: {pii_strings}")
    
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            result_bytes = resp.read()
            hits = resp.headers.get("X-Redact-Hits", "?")
            pages = resp.headers.get("X-Redact-Pages", "?")
            elapsed = resp.headers.get("X-Redact-Elapsed-Ms", "?")
            
            print(f"\n✅ SUCCESS!")
            print(f"   Hits:    {hits}")
            print(f"   Pages:   {pages}")
            print(f"   Elapsed: {elapsed}ms")
            print(f"   Input:   {len(pdf_bytes):,} bytes")
            print(f"   Output:  {len(result_bytes):,} bytes")
            print(f"   Ratio:   {len(result_bytes)/len(pdf_bytes):.1%}")
            
            # Save the redacted PDF for manual inspection
            out_path = os.path.join(os.path.dirname(__file__), "..", "redacted-output.pdf")
            with open(out_path, "wb") as out:
                out.write(result_bytes)
            print(f"\n   Saved to: {os.path.basename(out_path)}")
            
            # Quick verification: check if PII text is gone from the output
            import pymupdf
            doc = pymupdf.open(stream=result_bytes, filetype="pdf")
            full_text = ""
            for page in doc:
                full_text += page.get_text("text")
            doc.close()
            
            print(f"\n   --- PII Check ---")
            any_found = False
            for pii in pii_strings:
                if pii.lower() in full_text.lower():
                    print(f"   ❌ STILL FOUND: '{pii}'")
                    any_found = True
                else:
                    print(f"   ✅ REMOVED:     '{pii}'")
            
            if not any_found:
                print(f"\n   🎉 All PII successfully removed from text layer!")
            else:
                print(f"\n   ⚠️  Some PII was not fully removed")
                    
    except urllib.error.HTTPError as e:
        print(f"\n❌ HTTP Error: {e.code}")
        print(f"   Body: {e.read().decode()}")
        sys.exit(1)
    except urllib.error.URLError as e:
        print(f"\n❌ Connection Error: {e.reason}")
        print("   Is the sidecar running? Start it with:")
        print("   cd pymupdf-sidecar && python -m uvicorn main:app --port 8100")
        sys.exit(1)

if __name__ == "__main__":
    test_redact()
