# ClaimLens — Multi-Source Research & Fact-Checking Workspace

ClaimLens is a local-first research and verification workspace that ingests multiple sources, extracts atomic factual claims, maps every claim to exact character-offset citation spans, and flags quantitative and polarity contradictions across documents. It ships with a deterministic verification engine that runs out of the box with zero API keys and supports optional LLM adapters when deeper semantic extraction is needed.

![ClaimLens Workspace](docs/screenshot.png)

> Three multi-source sample dossiers—covering *AI Data Center Energy & Grid Impact (2025–2026)*, *Solid-State EV Battery Commercialization Timeline*, and *Remote & Hybrid Work Productivity Meta-Analyses*—are pre-loaded on first launch with verbatim citation spans and cross-source contradictions.

---

## Core Capabilities

- **Multi-Source Ingestion (Text & URL):** Import articles, research papers, industry reports, raw notes, or fetched web URLs into a structured research dossier with author, publisher, publication date, and source-type metadata.
- **Deterministic + Pluggable LLM Claim Extraction:** Extracts atomic factual assertions, categories, and normalized numeric figures using a deterministic local NLP/heuristic pipeline by default, with a clean adapter boundary for optional Gemini or OpenAI extraction.
- **Inline Citation Span Highlighting:** Anchors every supporting, contradicting, or neutral citation to exact `[startOffset, endOffset]` character offsets in the source document so clicking a claim highlights the verbatim passage in place.
- **Automated Contradiction Detection:** Identifies both **numerical divergence** (conflicting metrics, dates, or percentages normalized by unit) and **polarity conflicts** (opposing stances or negated assertions on the same topic), assigning severity (`high`, `medium`, `low`) and side-by-side evidence.
- **Source Reliability Weighting:** Scores each source (`0–100`) and weights corroborating vs. conflicting citations when computing claim confidence (`0–100`) and verification status (`verified`, `contested`, `unverified`).
- **Markdown & JSON Report Export:** Exports a complete dossier—including executive summary, claim-by-claim audit table, contradiction ledger, and source bibliography—as formatted Markdown or structured JSON.

---

## Architecture

```mermaid
flowchart LR
    subgraph Client["Client (React 19 + Vite + Tailwind CSS)"]
        UI["Workspace UI & Source Inspector"]
        HL["Character-Offset Span Highlighter"]
        EXP["Markdown / JSON Exporter"]
    end

    subgraph Server["API Server (Express + TypeScript)"]
        API["REST API (/api/*)"]
        STORE["JSON Dossier Persistence"]
    end

    subgraph Engine["Verification Engine"]
        EXT["Claim Extractor"]
        CIT["Citation Matcher"]
        CON["Contradiction Detector"]
        LLM["Optional LLM Adapter (Gemini / OpenAI)"]
    end

    UI <-->|"HTTP / JSON (Vite /api proxy)"| API
    HL --- UI
    EXP --- UI
    API <--> STORE
    API --> EXT
    EXT --> CIT
    CIT --> CON
    EXT -.->|"Optional when API key set"| LLM
    CON --> API
```

---

## Engineering Tradeoffs & Design Decisions

### 1. Deterministic Local-First Engine with Optional LLM Adapter
Relying solely on third-party LLM APIs makes a research tool brittle, non-deterministic, and unusable offline or in CI. ClaimLens implements a deterministic heuristic/NLP verification pipeline (`src/engine/`) as the primary execution path: tests run fast, results are reproducible, and reviewers can clone and run the workspace without provisioning credentials. When `GEMINI_API_KEY` or `OPENAI_API_KEY` is configured, the engine can delegate extraction through an optional adapter behind the same typed interface, falling back cleanly to the local engine on error or quota exhaustion.

### 2. Exact Character-Offset Citation Spans
Many fact-checking tools store citations as plain quoted strings and rely on fuzzy substring search in the frontend—which breaks on repeated phrases, punctuation normalization, or whitespace differences. ClaimLens stores `[startOffset, endOffset]` byte/character indices directly on each `CitationSpan` against the canonical source text. This guarantees unambiguous inline highlighting, deterministic scroll-to-evidence, and verifiable provenance when exporting audit reports.

### 3. Separating Numeric Divergence from Polarity Negation
Factual contradictions fail in two distinct ways that require different matching logic:
- **Numerical conflicts** (e.g., *"4.4% of US electricity"* vs. *"11.7% of US electricity"*) require parsing quantities, normalizing units (`%`, `GW`, `TWh`, `Wh/kg`, years), and comparing relative divergence on shared entity/topic anchors.
- **Polarity conflicts** (e.g., *"fully remote teams see a 10% productivity drop"* vs. *"remote workers exhibit higher output"*) require detecting opposing stance markers and negation cues rather than numeric distance.

Keeping these as separate detection passes avoids conflating minor rounding differences with outright factual reversals and makes contradiction severity transparent and debuggable.

### 4. Reliability-Weighted Claim Status
Treating all sources equally allows low-credibility notes or unvetted commentary to outweigh peer-reviewed papers or primary regulatory filings. Each `SourceDocument` carries a `reliabilityScore` that weights its citations when aggregating claim confidence and resolving `verified` vs. `contested` status, while still surfacing dissenting sources in the contradiction view so the analyst makes the final call.

### 5. Single-Package TypeScript Monorepo & JSON Persistence
Client, server, verification engine, and shared domain contracts (`src/shared/types.ts`) live in one TypeScript package. End-to-end types stay in lockstep without workspace-linking overhead, and local JSON persistence keeps setup to a single `npm install` while remaining straightforward to swap for SQLite or Postgres behind the server storage module.

---

## Quick Start

### Prerequisites
- **Node.js 20+** and **npm**

### Install & Run

```bash
# 1. Install dependencies
npm install

# 2. Start the Express API (:3001) and Vite frontend concurrently
npm run dev
```

You can also run the backend (`npm run dev:server`) and frontend (`npm run dev:client`) independently. Open the Vite dev URL printed in your terminal (typically `http://localhost:5173`). API requests to `/api/*` are proxied automatically to `http://localhost:3001`.

### Testing & Verification

```bash
# Run unit and integration tests (Vitest)
npm test

# Typecheck client, server, and shared contracts
npm run typecheck

# Production build (Vite client bundle -> dist/client + server typecheck)
npm run build
```

---

## Deploy to Cloudflare Workers

ClaimLens supports one-command deployment to **Cloudflare Workers** in **Per-Visitor Sandbox** mode (configured via `wrangler.jsonc` with Static Assets from `dist/client`), while keeping the local Express server mode completely intact:

```bash
# 1. Authenticate with Cloudflare
npx wrangler login

# 2. Build the client bundle and deploy the Worker + Static Assets
npm run deploy:cf
```

In Cloudflare Workers mode, `GET /api/health` reports `storageMode: "sandbox"`:
- Each visitor gets a private, isolated `localStorage` workspace auto-seeded with the 3 sample dossiers, plus a **Reset demo** button in the sidebar to restore defaults at any time.
- The Cloudflare Worker (`src/worker/index.ts`) runs live verification (`/api/analyze`), SSRF-guarded URL ingestion (`/api/ingest-url`), and Markdown/JSON report export (`/api/export`) on the edge, reusing the exact same TypeScript verification engine (`src/engine/`).
- To enable optional LLM-assisted extraction on the edge, bind a provider secret:

```bash
npx wrangler secret put GEMINI_API_KEY
# or
npx wrangler secret put OPENAI_API_KEY
```

---

## Environment Variables

ClaimLens runs with **zero environment variables required**. Set any of the following in `.env` or your shell to customize runtime behavior:

| Variable | Default | Required | Description |
| :--- | :--- | :---: | :--- |
| `PORT` | `3001` | No | Port for the Express API server. |
| `CLAIMLENS_STORE_PATH` | `data/dossiers.json` | No | File path for local JSON dossier persistence (auto-seeded on first launch). |
| `GEMINI_API_KEY` | *(unset)* | No | Enables the optional Google Gemini adapter for LLM-assisted claim extraction. |
| `OPENAI_API_KEY` | *(unset)* | No | Enables the optional OpenAI adapter for LLM-assisted claim extraction. |
| `NODE_ENV` | `development` | No | When set to `production`, Express serves the built client bundle from `dist/client`. |

---

## API Endpoints

### Local Express Server (`storageMode: "server"`)

All 11 endpoints are served under `/api` (proxied from the Vite dev server to `http://localhost:3001`).

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Service health check (`status`, `version`, `storageMode`, `llmConfigured`, `timestamp`). |
| `GET` | `/api/dossiers` | List all research dossiers with source, claim, and contradiction counts. |
| `POST` | `/api/dossiers` | Create a new research dossier (`title`, `topic`, optional `description` and `sources`). |
| `GET` | `/api/dossiers/:id` | Fetch a full dossier including sources, extracted claims, citation spans, and contradictions. |
| `PATCH` | `/api/dossiers/:id` | Update dossier metadata (`title`, `topic`, or `description`). |
| `DELETE` | `/api/dossiers/:id` | Delete a dossier by ID (`204 No Content`). |
| `POST` | `/api/dossiers/:id/sources` | Add a text/document source to a dossier with metadata and reliability score (`0–100`). |
| `POST` | `/api/dossiers/:id/sources/url` | Fetch and ingest a public `http://`/`https://` URL (SSRF-guarded, 10s timeout, HTML & metadata extraction). |
| `DELETE` | `/api/dossiers/:id/sources/:sourceId` | Remove a source document from a dossier and prune dependent citations and contradictions. |
| `POST` | `/api/dossiers/:id/analyze` | Run the verification engine (`mode`: `deterministic` \| `llm`, optional `minConfidence`) across all dossier sources. |
| `GET` | `/api/dossiers/:id/export?format=markdown\|json` | Download the dossier audit report as a Markdown or JSON attachment. |

### Cloudflare Worker Edge API (`storageMode: "sandbox"`)

When deployed to Cloudflare Workers (`src/worker/index.ts`), dossier CRUD lives in each visitor's `localStorage` and the Worker handles stateless edge endpoints (delegating non-API requests to `env.ASSETS`):

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Health check returning `storageMode: "sandbox"` and `llmConfigured` status. |
| `POST` | `/api/analyze` | Run the verification engine against a submitted dossier payload (`{ dossier, mode?, minConfidence? }`). |
| `POST` | `/api/ingest-url` | Fetch and extract a public `http://`/`https://` URL (SSRF-guarded, 10s timeout, 2 MB cap) into a `SourceDocument`. |
| `POST` | `/api/export` | Generate a downloadable Markdown or JSON report attachment from a submitted dossier payload. |

---

## Project Structure

```text
claimlens/
├── src/
│   ├── client/          # React 19 + Tailwind CSS v4 workspace UI, citation highlighter & dual-mode API client
│   ├── server/          # Express 5 REST API, SSRF-safe URL ingestor & local JSON store
│   ├── worker/          # Cloudflare Workers edge handler (Per-Visitor Sandbox API + Static Assets)
│   ├── engine/          # Claim extractor, citation matcher, contradiction detector & LLM adapter
│   └── shared/          # Shared TypeScript domain models & 3 sample research dossiers
├── .github/workflows/   # CI pipeline (Node 20: typecheck, test, build)
├── data/                # Auto-seeded local JSON store (dossiers.json, gitignored)
├── docs/                # Workspace screenshot for README
├── index.html           # Vite entry HTML
├── vite.config.ts       # Vite & Vitest configuration (/api proxy -> :3001)
├── wrangler.jsonc       # Cloudflare Workers & Static Assets deployment config
├── tsconfig.json        # Client & shared TypeScript config
├── tsconfig.server.json # Server & engine TypeScript config
├── package.json         # Scripts and dependencies
├── LICENSE              # MIT License
└── README.md
```

---

## License

Released under the [MIT License](LICENSE).
