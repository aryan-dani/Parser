# Resume Parser

Full-stack resume scanner that turns a PDF or image into structured candidate data, enriches it from LinkedIn / GitHub / portfolio, then hands the result to **[SemanticSearch](https://github.com/Provaantech/SemanticSearch)** for indexing and job matching.

| Piece | Role |
|-------|------|
| **This repo (Parser)** | Upload → OCR/extract → confirm → enrich → UI dossier |
| **SemanticSearch** | Embed resumes, Atlas vector search (job → people), resume → jobs ranking |

Parser alone can parse and enrich resumes. Semantic Search is required for **indexing into MongoDB** and **matching jobs**.

---

## Table of contents

1. [Architecture overview](#architecture-overview)
2. [Models & services](#models--services)
3. [How Parser links to Semantic Search](#how-parser-links-to-semantic-search)
4. [Prerequisites](#prerequisites)
5. [Clone both projects](#clone-both-projects)
6. [Set up Semantic Search](#set-up-semantic-search)
7. [Set up Parser](#set-up-parser)
8. [Run both together](#run-both-together)
9. [End-to-end walkthrough](#end-to-end-walkthrough)
10. [Parsing pipeline (detail)](#parsing-pipeline-detail)
11. [Environment variables](#environment-variables)
12. [API reference](#api-reference)
13. [Troubleshooting](#troubleshooting)
14. [Tests](#tests)

---

## Architecture overview

```text
┌──────────────────────────── Parser (Next.js :3000) ────────────────────────────┐
│  Upload PDF/image                                                                │
│       │                                                                          │
│       ▼                                                                          │
│  Local extract (unpdf) ──or── VLM OCR (Ollama qwen3-vl) / Tesseract             │
│       │                                                                          │
│       ▼                                                                          │
│  Structure JSON (Ollama qwen2.5) + regex hints                                   │
│       │                                                                          │
│       ├──► Browser: indexParsedResume ──POST──► Semantic Search                  │
│       │         /api/v1/candidates/from-parsed                                   │
│       ▼                                                                          │
│  Confirm fields → Enrich (Tavily + GitHub API + Ollama)                          │
│       │                                                                          │
│       └──► Browser: matchJobsForResume ──POST──► Semantic Search                 │
│                 /api/v1/jobs/match-resume                                        │
└──────────────────────────────────────────────────────────────────────────────────┘
                                      │
                                      ▼
┌────────────────────── Semantic Search (FastAPI :8010) ───────────────────────────┐
│  OpenAI text-embedding-3-small → MongoDB applicants + resume_embedding           │
│  Atlas vector search (job/query → candidates)                                    │
│  Cosine match vs jobpostings (candidate → jobs)                                  │
└──────────────────────────────────────────────────────────────────────────────────┘
```

**Folder layout expected by the Windows launcher** (`start-dev.ps1`):

```text
Provaantech/                    (or any parent folder)
├── Parser/                     ← this repo
│   ├── start-dev.ps1
│   ├── .env.local
│   └── ...
└── SemanticSearch/             ← sibling repo (exact folder name)
    ├── .env
    └── candidate-discovery-engine/backend/
        └── .venv/
```

The launcher looks for `../SemanticSearch` next to `Parser`. Clone them as siblings.

---

## Models & services

### Parser — local LLMs (Ollama)

All parse / structure / LinkedIn-portfolio structuring runs **locally** via [Ollama](https://ollama.com). No cloud LLM key is required for parsing.

| Purpose | Default model | Env override | Required? |
|---------|---------------|--------------|-----------|
| Structured resume JSON, header repair, LinkedIn/portfolio structuring | `qwen2.5:7b-instruct` | `OLLAMA_MODEL` | **Yes** |
| Vision OCR for images & scanned PDFs | `qwen3-vl:8b` | `OLLAMA_VISION_MODEL` | Strongly recommended |
| OCR fallback if VLM missing/fails | `tesseract.js` (in-process) | — | Bundled |
| PDF text extraction | `unpdf` (local) | — | Bundled |

Pull models once:

```bash
ollama pull qwen2.5:7b-instruct
ollama pull qwen3-vl:8b
```

Keep Ollama running while you use the app (`ollama serve`, or the Ollama desktop app).

| Knob | Default | Meaning |
|------|---------|---------|
| `OLLAMA_BASE_URL` | `http://127.0.0.1:11434` | Ollama HTTP API |
| `OLLAMA_KEEP_ALIVE` | `30m` | Keep models in VRAM between requests (avoids 30–90s cold reloads) |
| `OCR_SCALE` | `1.25` | PDF page render scale before OCR |
| `OCR_MAX_PAGES` | `3` | Max pages sent to the VLM |
| `OCR_MAX_EDGE` | `1280` | Longest image edge (px) after downscale to JPEG |

- Selectable-text PDFs with **≥200 characters** skip the VLM entirely (fast path).
- Scanned / image resumes: pages are downscaled, 1–2 pages can be batched into **one** vision call.
- First vision call after a cold start can take **30–90s** while `qwen3-vl:8b` loads; later parses are much faster with `OLLAMA_KEEP_ALIVE`.

**Hardware note:** `qwen3-vl:8b` needs a GPU with enough VRAM (or a patient CPU). If vision is too heavy, you can omit that model and rely on Tesseract (lower accuracy on dense resumes).

### Parser — external APIs (enrichment only)

| Service | Used for | Cost |
|---------|----------|------|
| [Tavily](https://tavily.com) (`TAVILY_API_KEY`) | LinkedIn + portfolio page extract/search | Free tier |
| [GitHub REST API](https://docs.github.com/en/rest) (`GITHUB_TOKEN` optional) | Profile, repos, languages, READMEs | Free; token raises rate limits |

### Semantic Search — cloud models

| Purpose | Default model | Env | Notes |
|---------|---------------|-----|-------|
| Resume / JD embeddings | OpenAI `text-embedding-3-small` | `OPENAI_EMBEDDING_MODEL` | Required to index & search |
| Optional chat helpers in Search | OpenAI `gpt-4o-mini` | `OPENAI_CHAT_MODEL` | Used by Search features, not by Parser OCR |

Semantic Search also needs **MongoDB Atlas** access (applicants + job postings + vector index). Postgres/Redis are optional for local Parser↔Search flows; Redis miss is tolerated.

---

## How Parser links to Semantic Search

Integration lives in [`src/lib/semantic-search.ts`](src/lib/semantic-search.ts). The **browser** calls Semantic Search using:

```env
NEXT_PUBLIC_SEMANTIC_SEARCH_URL=http://127.0.0.1:8010
```

(`NEXT_PUBLIC_` is required so the client bundle can see the URL.)

| When in the UI | Client helper | Search endpoint | What happens |
|----------------|---------------|-----------------|--------------|
| After successful parse (upload page) | `indexParsedResume` | `POST /api/v1/candidates/from-parsed` | Maps structured resume → Mongo `applicants`, builds embed text, stores `resume_embedding` via OpenAI |
| After enrich → Results page | `matchJobsForResume` | `POST /api/v1/jobs/match-resume` | Ranks `jobpostings` by cosine similarity; shows **Matching jobs** |

Both calls send header `x-environment: development` locally (use `production` only against the prod Atlas DB).

**Direction of search in Semantic Search:**

- **Job / query → candidates** — Search’s core product (`POST /api/v1/search/generic`, Swagger).
- **Candidate → jobs** — built for Parser Results (`/jobs/match-resume`).

If Search is down or the URL is wrong, parsing/enrichment still work; indexing and job matches fail with a visible error on Confirm / Results.

---

## Prerequisites

| Tool | Version / notes |
|------|-----------------|
| **Node.js** | 20+ recommended (tested with recent Node 22/24) |
| **npm** | Comes with Node |
| **Python** | 3.11+ for Semantic Search |
| **Ollama** | [ollama.com](https://ollama.com) + models above |
| **Git** | To clone both repos |
| **OpenAI API key** | For Semantic Search embeddings |
| **Tavily API key** | For LinkedIn / portfolio enrichment |
| **MongoDB Atlas** | Credentials/config as used by Semantic Search (`config` / env in that repo) |
| **Windows PowerShell** | For `start-dev.ps1` / `stop-dev.ps1` (macOS/Linux: run both apps manually) |

---

## Clone both projects

Clone as **siblings** under the same parent folder:

```bash
# Example parent
mkdir Provaantech && cd Provaantech

git clone https://github.com/aryan-dani/Parser.git
git clone https://github.com/Provaantech/SemanticSearch.git
```

You should have:

```text
Provaantech/Parser
Provaantech/SemanticSearch
```

If your forks differ, update the URLs; keep the folder names `Parser` and `SemanticSearch` if you want `start-dev.ps1` to work unchanged.

---

## Set up Semantic Search

Do this **before** relying on indexing or job matches.

```powershell
cd SemanticSearch
copy .env.example .env
# Edit .env — at minimum set OPENAI_API_KEY
# OPENAI_EMBEDDING_MODEL=text-embedding-3-small  (default)
# OPENAI_CHAT_MODEL=gpt-4o-mini                  (default)

cd candidate-discovery-engine\backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

Quick smoke test (any free port):

```powershell
# From candidate-discovery-engine\backend with venv active
# Prefer loading repo-root .env (uvicorn cwd is backend; Search loads parent .env via settings)
uvicorn app.main:app --reload --port 8010
```

- Health: http://127.0.0.1:8010/health  
- Swagger: http://127.0.0.1:8010/docs  

Confirm Atlas / Mongo connectivity works for your environment before expecting Parser indexing to succeed.

More detail: [SemanticSearch README](https://github.com/Provaantech/SemanticSearch).

---

## Set up Parser

```powershell
cd Parser
copy .env.example .env.local
```

Edit `.env.local`:

```env
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_MODEL=qwen2.5:7b-instruct
OLLAMA_VISION_MODEL=qwen3-vl:8b
OLLAMA_KEEP_ALIVE=30m

TAVILY_API_KEY=tvly-...
# GITHUB_TOKEN=ghp_...          # optional

# Must match whatever port Semantic Search actually uses
NEXT_PUBLIC_SEMANTIC_SEARCH_URL=http://127.0.0.1:8010
```

Then:

```powershell
npm install
```

Ensure Ollama is up and models are pulled (see [Models & services](#models--services)).

---

## Run both together

### Option A — Windows launcher (recommended)

From the **Parser** repo:

```powershell
cd Parser
.\start-dev.ps1
# optional: .\start-dev.ps1 -SearchPort 8010 -ParserPort 3000
```

What it does:

1. Expects sibling folder `../SemanticSearch` with `.venv` and `uvicorn` installed.
2. Frees the chosen ports if something is stuck listening.
3. Writes/updates `Parser/.env.local` → `NEXT_PUBLIC_SEMANTIC_SEARCH_URL=http://127.0.0.1:<SearchPort>`.
4. Opens two consoles: Semantic Search (default **:8010**) and Next.js Parser (**:3000**).

Stop:

```powershell
.\stop-dev.ps1
```

**Important:** After changing `NEXT_PUBLIC_*`, restart the Next.js process (the launcher does this on a fresh start). Stale client bundles keep the old Search URL.

### Option B — two terminals manually

**Terminal 1 — Semantic Search**

```powershell
cd SemanticSearch\candidate-discovery-engine\backend
.\.venv\Scripts\Activate.ps1
$env:PYTHONUTF8 = "1"
uvicorn app.main:app --reload --port 8010
```

**Terminal 2 — Parser**

```powershell
cd Parser
# .env.local must point at http://127.0.0.1:8010
npm run dev
```

Open http://localhost:3000.

### Parser only (no Search)

You can run `npm run dev` without Search. Parse + enrich still work; indexing and job matches will fail until Search is reachable.

---

## End-to-end walkthrough

1. **Start Ollama** and confirm `ollama list` shows `qwen2.5:7b-instruct` and (ideally) `qwen3-vl:8b`.
2. **Start both apps** (`.\start-dev.ps1` or Option B).
3. **Upload** a resume (PDF or PNG/JPG/WEBP/GIF) at http://localhost:3000.
4. Wait for parse. Confirm page should show extraction method / OCR engine and, if Search is up, **Indexed…** with a `candidate_id`.
5. **Confirm** fields → enrich LinkedIn / GitHub / portfolio (needs `TAVILY_API_KEY` for LinkedIn/portfolio).
6. **Results** dossier: side-by-side sources + **Matching jobs** from Mongo `jobpostings` (needs Search + embeddings).
7. Optionally open Search Swagger and try `POST /api/v1/search/generic` with a job-style query to find the indexed candidate (job → people).

---

## Parsing pipeline (detail)

1. **PDF with selectable text** → `unpdf` extracts pages. If total text ≥ **200** chars → skip VLM.
2. **Image or scanned PDF** → render at `OCR_SCALE` (default 1.25), cap at `OCR_MAX_PAGES` (3), downscale longest edge ≤ `OCR_MAX_EDGE` (1280), JPEG ~0.85 → **Qwen3-VL** transcription (1–2 pages in one batched call). On failure → **Tesseract**.
3. **Hints** — regex for emails, phones, bare URLs (`linkedin.com/in/...`, `github.com/...`, `www...`), probable name from header.
4. **Ollama structured JSON** (`qwen2.5:7b-instruct`) with a strict all-required schema so small models cannot omit `name` / `links`.
5. **Repair pass** — second text LLM call only if name/links are still empty **and** regex hints did not already provide probable name + URL/email.
6. UI confirms → enrichment → optional Search index/match as above.

Parse route `maxDuration` is **300s** so multi-page OCR is not killed while Ollama works.

---

## Environment variables

### Parser (`.env.local`)

| Variable | Default | Required | Description |
|----------|---------|----------|-------------|
| `OLLAMA_BASE_URL` | `http://127.0.0.1:11434` | Yes* | Ollama API |
| `OLLAMA_MODEL` | `qwen2.5:7b-instruct` | Yes* | Text / structure model |
| `OLLAMA_VISION_MODEL` | `qwen3-vl:8b` | Recommended | Vision OCR model |
| `OLLAMA_KEEP_ALIVE` | `30m` | No | Keep models loaded |
| `OCR_SCALE` | `1.25` | No | PDF render scale |
| `OCR_MAX_PAGES` | `3` | No | Max OCR pages |
| `OCR_MAX_EDGE` | `1280` | No | Max image edge (px) |
| `OCR_JPEG_QUALITY` | `0.85` | No | JPEG quality for VLM input |
| `TAVILY_API_KEY` | — | For LinkedIn/portfolio | Tavily |
| `GITHUB_TOKEN` | — | No | Higher GitHub rate limits |
| `NEXT_PUBLIC_SEMANTIC_SEARCH_URL` | `http://127.0.0.1:8010` | For index/jobs | Search base URL (no trailing slash) |

\*Required for parse to succeed; defaults work if Ollama is local with those model names pulled.

See [`.env.example`](.env.example).

### Semantic Search (repo-root `.env`)

| Variable | Typical local value | Required for Parser bridge |
|----------|---------------------|----------------------------|
| `OPENAI_API_KEY` | `sk-...` | **Yes** (embeddings) |
| `OPENAI_EMBEDDING_MODEL` | `text-embedding-3-small` | Yes |
| `OPENAI_CHAT_MODEL` | `gpt-4o-mini` | Optional for Parser flows |
| `DEBUG` / `ENVIRONMENT` | `true` / `development` | Recommended |
| Postgres / Redis / Azure | As in `.env.example` | Optional for basic index + match |

---

## API reference

### Microservice — `POST /api/v1/parse-applicant`

ProHireX integration endpoint. Returns a full MongoDB `applicants`-shaped document.

See **[docs/MICROSERVICE.md](docs/MICROSERVICE.md)** for the complete contract, field catalog, deployment, and Semantic Search wiring.

`multipart/form-data`:

- `file` (required) — PDF or image
- `metadata` (optional) — JSON string (`vendorId`, `recruiterId`, `sourceType`, …)

Query `?index=true` to also index into Semantic Search (local dev).

### Parser — `POST /api/parse`

`multipart/form-data` with field `file` (PDF or image, max 20MB).

Returns `{ resume, links, parseMeta }` where `parseMeta` includes `method`, `ocrEngine`, `charCount`, `pageCount`, `textPreview`, and `model`.

### Parser — `POST /api/enrich`

JSON body `{ resume, links, sources?: ["linkedin"|"github"|"portfolio"], previous? }`.

Streams **SSE**:

- `{ type: "step", source, status }` — progress  
- `{ type: "result", linkedin, github, portfolio, merged, errors? }` — final payload  

### Semantic Search (called by the UI)

#### `POST /api/v1/candidates/from-parsed`

Indexes a structured resume or full applicant document.

- Header: `x-environment: development`  
- Body (preferred): `{ applicant, raw_text?, parseMeta? }`  
- Body (legacy): `{ resume, raw_text?, parseMeta? }`  
- Response: `{ success, candidate_id, message, cache_hit? }`

#### `POST /api/v1/jobs/match-resume`

Ranks jobs for a candidate.

- Header: `x-environment: development`  
- Body: `{ candidate_id }` or `{ resume, raw_text? }` plus optional `top_k`, `min_score`  
- Response: `{ success, jobs[], total_jobs_compared?, ... }` with `match_score` 0–100  

#### `POST /api/v1/search/generic`

Job/query → candidates (use from Swagger or your own client).

---

## Troubleshooting

| Symptom | Likely cause | Fix |
|---------|--------------|-----|
| Parse 503 / “Ollama is not reachable” | Ollama not running | Start Ollama; check `OLLAMA_BASE_URL` |
| “model is missing” | Not pulled | `ollama pull qwen2.5:7b-instruct` / `qwen3-vl:8b` |
| Very slow first OCR, fast later | Cold VRAM load | Expected; set `OLLAMA_KEEP_ALIVE=30m` |
| Indexed banner missing / index error | Search down or wrong URL | Hit `/health`; align `NEXT_PUBLIC_SEMANTIC_SEARCH_URL`; **restart** `npm run dev` |
| Job matches empty / error | Search/Mongo/OpenAI | Check Swagger `match-resume`; verify `OPENAI_API_KEY` and Atlas |
| Port in use (3000 / 8010) | Stale Node/uvicorn | `.\stop-dev.ps1` or `.\start-dev.ps1` (clears ports) |
| `start-dev.ps1` can’t find Search | Wrong folder layout | Clone as sibling `../SemanticSearch` |
| LinkedIn thin / empty | Scraping limits | Need valid `TAVILY_API_KEY`; expect partial public snippets |
| Scanned PDF garbage text | No VLM / low res | Pull `qwen3-vl:8b`; optionally raise `OCR_SCALE` / `OCR_MAX_EDGE` |

Session state for the UI lives in `sessionStorage` (no Parser database in v1).

---

## Tests

```bash
npm test
```

---

## Related repos

- **Parser (this project):** https://github.com/aryan-dani/Parser  
- **Semantic Search:** https://github.com/Provaantech/SemanticSearch  

Questions about Atlas indexes, applicant schema, or Search-only APIs belong in the Semantic Search repo docs / Swagger at `/docs`.
