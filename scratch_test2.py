import sys
import os

# Add pymupdf-sidecar to sys.path so we can import it
sys.path.insert(0, os.path.abspath('pymupdf-sidecar'))

from fastapi.testclient import TestClient
from main import app

client = TestClient(app)

pdf_path = 'D:/Himali/Provaantech/Resumes/OneDrive_37_8-6-2026/Naukri_NikhilUndale[10y_0m].pdf'

try:
    with open(pdf_path, 'rb') as f:
        response = client.post(
            '/redact',
            files={'file': ('f.pdf', f, 'application/pdf')},
            data={'pii': '["Nikhil"]'}
        )
    print("STATUS:", response.status_code)
    if response.status_code != 200:
        print("ERROR:", response.json())
except Exception as e:
    import traceback
    traceback.print_exc()
