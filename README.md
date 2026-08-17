# 🧬 BioCausal AI — causal discovery for rare-disease literature

> ⚠️ Research prototype for hypothesis generation and education. Not medical advice, not diagnostic, not validated for clinical use.

BioCausal AI compresses weeks of manual literature review into seconds. Speak or type a
disease / gene, and the app ingests live biomedical literature, extracts **directed causal
triples** (Gene → inhibits → Protein), renders an **interactive 2D/3D force-directed pathway
graph**, and runs **multi-hop graph reasoning** to surface drug-repurposing hypotheses — with
a verbatim quote and resolvable source URL behind every single edge.

## Pipeline

```
🎙 Deepgram Nova-2 (voice)  →  🔥 Firecrawl / PubMed E-utilities (ingestion)
   → 🪶 Featherless.ai (schema-validated causal triple extraction, default model Qwen3-8B, configurable via FEATHERLESS_MODEL)
   → 🕸 Graph synthesis + multi-hop traversal (drug repurposing)
   → 🐘 PostgreSQL provenance store  → Next.js dashboard
```

| Stage | Primary engine | Zero-key fallback |
| --- | --- | --- |
| Voice query | Deepgram `nova-2-medical` (`/api/transcribe`) | Browser Web Speech API |
| Literature ingestion | Firecrawl deep scrape (markdown) | PubMed E-utilities (esearch + efetch, no key required) |
| Causal extraction | Featherless.ai chat completions, JSON-schema validated with Zod | Deterministic biomedical extractor: entity dictionary, abbreviation resolution, active/passive relation patterns |
| Multi-hop reasoning | Featherless.ai hypothesis synthesis | Simple-path traversal with sign propagation (net suppressive / activating) |

Everything runs today with **no API keys at all** — each integration upgrades automatically
when its key is present (`DEEPGRAM_API_KEY`, `FIRECRAWL_API_KEY`, `FEATHERLESS_API_KEY`,
optional `FEATHERLESS_MODEL`, `NCBI_API_KEY`).

## Features

- **Live PubMed ingestion** with retry + rate-limit courtesy delays.
- **Structural JSON extraction** — every triple is `{source, source_type, relation, target,
  target_type, confidence, quote, source_url}` and is validated before it hits the database.
- **Interactive graph** — d3-force layout in SVG with 2D force mode and a rotating 3D orbit
  projection, node dragging, wheel zoom, neighbourhood isolation, type-coloured legend.
- **Drug repurposing hypotheses** — multi-hop simple-path search with geometric-mean edge
  confidence and inhibition-parity net-effect reasoning.
- **Provenance everywhere** — evidence tab with quotes/PMIDs, source tab with abstracts, and a
  raw Graph JSON export tab.
- **Persistent research runs** in PostgreSQL (`runs`, `documents`, `triples`, `hypotheses`),
  replayable from the sidebar.

## API

| Route | Description |
| --- | --- |
| `POST /api/analyze` | `{ query }` → runs the whole pipeline, persists it, returns the full run detail |
| `GET /api/runs` | recent runs |
| `GET /api/runs/:id` | full run detail (documents, triples, hypotheses, graph) |
| `POST /api/transcribe` | raw audio body → Deepgram transcript |
| `GET /api/status` | which integrations are live |
| `GET /api/health` | DB healthcheck |

## Development

```bash
npm install
npx drizzle-kit push   # create tables
npm run dev
```

Research prototype — not medical advice.
