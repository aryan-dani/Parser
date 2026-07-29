# Resume Parser

Full-stack resume scanner: **local hybrid extraction** (PDF text / vision OCR) + **Ollama** for structured JSON, then you confirm fields and we enrich **LinkedIn** (Tavily), **GitHub** (official API), and **portfolio**.

## Stack

| Step | Service | Cost |
|------|---------|------|
| Extract PDF text | `unpdf` (local) | Free |
| OCR images / scanned PDFs | Ollama **Qwen3-VL** (primary) → `tesseract.js` fallback | Free / local |
| Structure to JSON | Ollama (`qwen2.5:7b-instruct`) with all-required schema | Free / local |
| LinkedIn URL | Tavily extract → search fallback → Ollama parse | Free tier |
| GitHub URL | GitHub REST API | Free (optional token) |
| Portfolio URL | Tavily extract/crawl → Ollama parse | Free tier |

## Setup

1. Install [Ollama](https://ollama.com) and pull models:

```bash
ollama pull qwen2.5:7b-instruct
ollama pull qwen3-vl:8b
```

`qwen3-vl:8b` is optional but strongly recommended for image resumes and scanned PDFs. Without it, OCR falls back to Tesseract.

2. Copy env file and fill keys:

```bash
cp .env.example .env.local
```

3. Get keys:
   - **TAVILY_API_KEY** — [Tavily](https://tavily.com)
   - **GITHUB_TOKEN** (optional) — [GitHub tokens](https://github.com/settings/tokens) for higher rate limits
   - Ollama runs locally — no Gemini / cloud LLM key needed

4. Install and run:

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Flow

1. **Upload** — PDF or image (PNG/JPG/WEBP/GIF)
2. **Confirm** — edit extracted fields; see extraction method, OCR engine, and a preview of the raw extracted text
3. **Results dossier** — field comparison (Resume | LinkedIn | GitHub | Portfolio), source badges, export JSON, per-source retry with live progress

## How parsing works (accuracy)

1. **PDF with selectable text** → `unpdf` extracts pages
2. **Image or scanned PDF** → render pages → **Qwen3-VL** transcription (Tesseract fallback)
3. **Hints** — regex finds emails, phones, bare URLs (`github.com/...`, `www...`), and a probable name from the header
4. **Ollama structured JSON** — schema forces **every** field required so small models cannot skip `name` / `links`
5. **Repair pass** — if name or links are still empty, a second targeted header extract fills them

## Enrichment details

- **LinkedIn:** Tavily extract → search (slug-validated) → Ollama structured parse; unverified profiles stay under Sources only
- **GitHub:** profile, orgs, weighted languages, READMEs, activity; unverified accounts are not merged into primary fields
- **Portfolio:** only merges experience when a portfolio URL is present on the resume links

## API

### `POST /api/parse`

`multipart/form-data` with field `file`.

Returns `{ resume, links, parseMeta }` where `parseMeta` includes `method`, `ocrEngine`, `charCount`, `textPreview`, and `model`.

### `POST /api/enrich`

JSON body `{ resume, links, sources?: ["linkedin"|"github"|"portfolio"], previous? }`.

Streams **SSE** events:
- `{ type: "step", source, status }` — progress
- `{ type: "result", linkedin, github, portfolio, merged, errors? }` — final payload

## Notes

- Keep Ollama running (`ollama serve`) while parsing/enriching.
- First vision OCR call can take 30–90s while `qwen3-vl:8b` loads into memory.
- LinkedIn often blocks direct scrapes; Tavily may return partial public snippets.
- GitHub enrichment works for public users without a token (stricter rate limits).
- Session state for the UI lives in `sessionStorage` (no database in v1).

## Tests

```bash
npm test
```
