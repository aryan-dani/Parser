FROM python:3.12-slim

# System deps for PyMuPDF's native MuPDF bindings
RUN apt-get update && \
    apt-get install -y --no-install-recommends \
      libmupdf-dev \
      libfreetype6 \
      libharfbuzz0b \
      libjpeg62-turbo \
      libopenjp2-7 && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY main.py .

EXPOSE 8100

# Run with uvicorn — single-worker is fine since each request is CPU-bound
# and short-lived (~50-200ms). Scale horizontally if needed.
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8100"]
