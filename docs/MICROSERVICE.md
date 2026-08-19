# Resume Parser Microservice Guide

This document explains how ProHireX (or any ATS) can call the **Parser** service to turn a resume file into a ProHireX-compatible MongoDB `applicants` document, then persist it and hand off embedding to **Semantic Search**.

---

## Architecture

```text
┌────────────────── Parser (Next.js) ──────────────────┐
│  POST /api/v1/parse-applicant                         │
│    → extract (PDF/OCR) → Ollama structure → map      │
│    → ProHireX applicant JSON (no embeddings)          │
└──────────────────────────┬───────────────────────────┘
                           │
                           ▼
┌──────────────── ProHireX Backend ────────────────────┐
│  Persist to Mongo applicants + S3 resume URL          │
│  Inject vendorId, recruiterId, resumeId, etc.         │
└──────────────────────────┬───────────────────────────┘
                           │
                           ▼
┌────────────── Semantic Search (FastAPI) ─────────────┐
│  POST /api/v1/candidates/from-parsed                  │
│    → resume_embedding + section embeddings            │
└───────────────────────────────────────────────────────┘
```

| Service | Responsibility |
|---------|----------------|
| **Parser** | File → structured applicant JSON, contact coords (PDF text), hashes |
| **ProHireX** | Auth, S3 upload, Mongo insert/update, business metadata |
| **Semantic Search** | OpenAI embeddings, Atlas vector search, section reranking |

---

## HTTP contract

### `POST /api/v1/parse-applicant`

**Content-Type:** `multipart/form-data`

| Field | Required | Description |
|-------|----------|-------------|
| `file` | Yes | PDF or image (PNG/JPG/WEBP/GIF), max **20MB** |
| `metadata` | No | JSON string with ProHireX fields to merge (see below) |

**Optional indexing (local dev):**

- Query `?index=true` or header `x-index: true` → also POST to Semantic Search

**Success (200):**

```json
{
  "applicant": { "... ProHireX applicant document ..." },
  "parseMeta": {
    "filename": "resume.pdf",
    "mimeType": "application/pdf",
    "model": "qwen2.5:7b-instruct",
    "parsedAt": "2026-08-15T14:11:32.355Z",
    "method": "pdf-text",
    "charCount": 4200,
    "pageCount": 2,
    "ocrEngine": "none"
  },
  "candidate_id": "optional when index=true",
  "indexError": "optional error string"
}
```

**Errors:**

| Status | Cause |
|--------|-------|
| 400 | Missing file, unsupported type |
| 413 | File > 20MB |
| 503 | Ollama unreachable or model missing |
| 500 | Parse failure |

**Timeouts:** Route `maxDuration` is **300s** (multi-page OCR can be slow).

### Legacy UI endpoint

`POST /api/parse` — returns `{ resume, links, parseMeta }` for the confirm/enrich UI. Microservice integrators should use **`/api/v1/parse-applicant`**.

---

## Field ownership catalog

### Parser produces

| Field | Type | Notes |
|-------|------|-------|
| `name`, `summary` | string | From LLM + regex hints |
| `email`, `phone` | string | Top-level duplicate of contact |
| `contact` | object | Nested email, phoneNumber, links, `*Coords`, `coordinates[]` |
| `contact.emailCoords` etc. | object \| null | PDF text path only; null for OCR/images |
| `skills` | string[] | Flat deduplicated list |
| `technicalSkills` | object | Bucketed copy of skills |
| `jobTitle` | string[] | From experience titles + headline |
| `workExperience[]` | array | `start_date`, `end_date`, `isCurrent`, `technologiesUsed`, … |
| `education`, `certifications`, `projects`, `languages` | arrays | Structured sections |
| `resumeContent` | string | **Full** extracted text |
| `originalFileName`, `fileHash`, `resumeTextHash` | string | SHA-256 of bytes / text |
| `totalworkExperience`, `currentCompany` | derived | Date-based estimate |
| `profileCompletionStatus` | object | ATS checklist (percentage, missingFields) |
| `sourceType` | string | Default `"parser"`; override via metadata |
| `isEmbeddingStale` | boolean | Always `true` from Parser |
| `section_embeddings_status` | string | Always `"none"` from Parser |

### ProHireX caller injects (via `metadata` JSON)

| Field | Example |
|-------|---------|
| `vendorId`, `vendorDirectorId`, `recruiterId` | Mongo ObjectId strings |
| `profileOwner` | `"recruiter"` |
| `resumeId` | `"LZ317440"` |
| `resume` | S3 HTTPS URL after upload |
| `sourceType` | `"IMPORTED"` |
| `batchId`, `liveImported`, `profileCurrentStatus`, … | Business flags |

### Semantic Search produces (never from Parser)

| Field | Notes |
|-------|-------|
| `resume_embedding` | 768-dim OpenAI vector |
| `last_embedded_at` | UTC timestamp |
| `isEmbeddingStale` | Set to `false` after embed |
| `section_embeddings_status` | `none` / `partial` / `complete` |
| Section docs in `resume_sections` collection | 1536-dim per-section vectors |

---

## Integration sequence (ProHireX)

```mermaid
sequenceDiagram
  participant R as Recruiter
  participant P as ProHireX API
  participant Par as Parser
  participant S3 as S3
  participant SS as Semantic Search
  participant M as MongoDB

  R->>P: Upload resume
  P->>S3: Store PDF
  P->>Par: POST parse-applicant file + metadata
  Par-->>P: applicant JSON
  P->>M: insert applicants doc merge metadata resume URL
  P->>SS: POST from-parsed applicant header x-environment
  SS->>M: set resume_embedding section status
  P-->>R: candidate_id
```

1. Upload PDF to S3 (ProHireX).
2. Call Parser with file + metadata (vendor/recruiter IDs).
3. Merge response: set `applicant.resume` to S3 URL, ensure IDs present.
4. `insertOne` into Mongo `applicants` (or upsert on `fileHash`).
5. Async: `POST /api/v1/candidates/from-parsed` with full `applicant` body.
6. Do **not** block the user on step 5; embeddings can run in a queue.

### Idempotency

Upsert on `fileHash` (and optionally `email`) before insert:

```javascript
const existing = await applicants.findOne({ fileHash: applicant.fileHash });
if (existing) {
  await applicants.updateOne({ _id: existing._id }, { $set: { ...applicant, updatedAt: new Date() } });
} else {
  await applicants.insertOne(applicant);
}
```

---

## Semantic Search indexing

```http
POST /api/v1/candidates/from-parsed
Content-Type: application/json
x-environment: development
```

**Preferred body (full applicant from Parser):**

```json
{
  "applicant": { "... entire applicant document ..." },
  "raw_text": "optional override; defaults to applicant.resumeContent",
  "parseMeta": { "filename": "resume.pdf" }
}
```

**Legacy body (thin resume — backward compatible):**

```json
{
  "resume": { "name": "...", "skills": [], "experience": [], "links": {} },
  "raw_text": "full text"
}
```

Response: `{ "success": true, "candidate_id": "<mongo ObjectId>" }`

---

## Example request (curl)

```bash
curl -X POST "http://localhost:3000/api/v1/parse-applicant" \
  -F "file=@resume.pdf" \
  -F 'metadata={"vendorId":"6a7046ca5fc21c95d294ad45","recruiterId":"6a70473d5fc21c95d294adbc","sourceType":"IMPORTED","profileOwner":"recruiter"}'
```

---

## Deployment

### Prerequisites

- **Node.js 20+**
- **Ollama** with models:
  - `ollama pull qwen2.5:7b-instruct`
  - `ollama pull qwen3-vl:8b` (recommended for scanned PDFs)
- Env: see [`.env.example`](../.env.example)

### Production start

```bash
npm ci
npm run build
npm run start
# listens on :3000
```

### Docker Compose (sketch)

Use [`docker-compose.parser.yml`](../docker-compose.parser.yml):

```bash
docker compose -f docker-compose.parser.yml up
```

Runs Parser + Ollama sidecar. Set `OLLAMA_BASE_URL=http://ollama:11434` inside the parser container.

### Auth recommendation

Parser has **no auth** in v1. For networked deploys, put it behind your API gateway or require:

```http
x-parser-key: <shared secret>
```

(Implement verification in a Next.js middleware when you deploy.)

### GPU / latency

- First vision OCR after cold start: **30–90s**
- Set `OLLAMA_KEEP_ALIVE=30m`
- Scanned PDFs capped at `OCR_MAX_PAGES=3`

---

## What Parser will never do

- Generate `resume_embedding` (OpenAI — Semantic Search only)
- Write to MongoDB Atlas (unless `index=true` in local dev)
- Upload files to S3
- Compute commission / pricing fields
- Authenticate ProHireX users

---

## Contact coordinates (redaction overlays)

When `parseMeta.method` is `pdf-text`, `contact.coordinates` may include bounding boxes for email, phone, and last name — use these in the PDF viewer for PII redaction overlays. For OCR/image uploads, coords are `null`.

---

## Related docs

- [Parser README](../README.md) — local dev, Ollama, UI walkthrough
- [SemanticSearch README](../../SemanticSearch/README.md) — search API, embeddings
