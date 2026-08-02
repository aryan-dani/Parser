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
   - **NEXT_PUBLIC_SEMANTIC_SEARCH_URL** — Semantic Search base URL (default `http://127.0.0.1:8001`) so parsed resumes are indexed for search

4. Install and run:

```bash
npm install
npm run dev
```

Or start **Parser + Semantic Search together** from this repo (PowerShell):

```powershell
.\start-dev.ps1
# optional: .\start-dev.ps1 -SearchPort 8002 -ParserPort 3000
.\stop-dev.ps1   # when finished
```

This opens two console windows (Search API + Next.js). Requires the sibling `SemanticSearch` repo and its `.venv` already set up.

Open [http://localhost:3000](http://localhost:3000).

## Flow

1. **Upload** — PDF or image (PNG/JPG/WEBP/GIF); after parse, resumes are sent to Semantic Search `POST /api/v1/candidates/from-parsed`
2. **Confirm** — edit extracted fields; see extraction method, OCR engine, Semantic Search candidate id, and a preview of the raw extracted text. Job matches appear after the next step.
3. **Results dossier** — field comparison (Resume | LinkedIn | GitHub | Portfolio), **Matching jobs** ranked from MongoDB `jobpostings`, source badges, export JSON, per-source retry with live progress

## How parsing works (accuracy)

1. **PDF with selectable text** → `unpdf` extracts pages (≥200 chars skips VLM)
2. **Image or scanned PDF** → render at ~1.25× scale (max 3 pages), downscale longest edge ≤1280px as JPEG → **Qwen3-VL** transcription (1–2 pages batched in one call; Tesseract fallback)
3. **Hints** — regex finds emails, phones, bare URLs (`github.com/...`, `www...`), and a probable name from the header
4. **Ollama structured JSON** — schema forces **every** field required so small models cannot skip `name` / `links`
5. **Repair pass** — only if name or links are still empty *and* regex hints did not already supply name + URL/email

### Faster OCR defaults

Scanned/image resumes use smaller images and keep Ollama models warm (`OLLAMA_KEEP_ALIVE`, default `30m`). Override in `.env.local`:

| Variable | Default | Purpose |
|----------|---------|---------|
| `OCR_SCALE` | `1.25` | PDF page render scale |
| `OCR_MAX_PAGES` | `3` | Max pages sent to VLM |
| `OCR_MAX_EDGE` | `1280` | Longest edge after downscale (px) |
| `OLLAMA_KEEP_ALIVE` | `30m` | Keep VL + text models loaded |

Parse route `maxDuration` is **300s** so multi-page OCR is not killed mid-flight.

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
- First vision OCR call can take 30–90s while `qwen3-vl:8b` loads; later parses are much faster with `OLLAMA_KEEP_ALIVE`.
- LinkedIn often blocks direct scrapes; Tavily may return partial public snippets.
- GitHub enrichment works for public users without a token (stricter rate limits).
- Session state for the UI lives in `sessionStorage` (no database in v1).

## Tests

```bash
npm test
```
