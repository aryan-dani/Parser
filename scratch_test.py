import urllib.request

url = 'http://localhost:8100/redact'
pdf_path = 'D:/Himali/Provaantech/Resumes/OneDrive_37_8-6-2026/Naukri_NikhilUndale[10y_0m].pdf'

boundary = '---BND'
body = (
    f'--{boundary}\r\n'
    f'Content-Disposition: form-data; name="file"; filename="f.pdf"\r\n'
    f'Content-Type: application/pdf\r\n\r\n'
).encode() + open(pdf_path, 'rb').read() + (
    f'\r\n--{boundary}\r\n'
    f'Content-Disposition: form-data; name="pii"\r\n\r\n'
    f'["Nikhil"]\r\n'
    f'--{boundary}--\r\n'
).encode()

req = urllib.request.Request(url, method='POST', data=body)
req.add_header('Content-Type', f'multipart/form-data; boundary={boundary}')

try:
    resp = urllib.request.urlopen(req)
    print('SUCCESS')
except Exception as e:
    print('ERROR:', e)
    if hasattr(e, 'read'):
        print(e.read().decode())
