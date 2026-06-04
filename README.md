# figma-md-converter

Reads a Figma file as the **single source of truth** for a design system and emits an **AI-optimized Markdown bundle** that is structured to prevent LLM hallucination of non-existent styles, tokens, components, or variants.

This is v1 **MVP slice**:
- ✅ Shared internal contract (`RawSnapshot`) — same normalizer for both ingesters
- ✅ Plugin ingestion (`POST /ingest`)
- ✅ REST ingestion (`POST /refresh`)
- ✅ Deterministic Markdown renderer (§6.2)
- ✅ W3C DTCG `tokens.json` + `components.json` sidecars
- ✅ Filesystem snapshot store with immutable `/versions/<hash>/`
- ✅ Last-known-good preserved on failure
- ⏭️ Deferred: webhooks, cron, CHANGELOG generation, multi-file aggregation

## Quick start

```bash
npm install
cp .env.example .env
# edit .env — set INGEST_SECRET at minimum

# smoke-test the renderer against a sample fixture (no Figma needed)
npm run render:fixture

# start the server
npm run dev
# → http://127.0.0.1:8787/latest/design-system.md
```

## Endpoints

| Method | Path                          | Auth         | Purpose                                  |
|--------|-------------------------------|--------------|------------------------------------------|
| GET    | `/health`                     | none         | Liveness + last refresh status           |
| GET    | `/latest/design-system.md`    | optional     | Single-file bundle                       |
| GET    | `/latest/manifest.json`       | optional     | Version, hash, generated_at              |
| GET    | `/latest/tokens.json`         | optional     | W3C DTCG sidecar                         |
| GET    | `/latest/components.json`     | optional     | Component schema sidecar                 |
| GET    | `/latest/report.json`         | optional     | Validation report                        |
| GET    | `/latest/split/<name>.md`     | optional     | Per-section split                        |
| GET    | `/versions/<hash>/...`        | optional     | Immutable historical snapshot            |
| POST   | `/ingest`                     | shared-secret| Plugin pushes a `RawSnapshot`            |
| POST   | `/refresh`                    | shared-secret| Trigger REST poll of `FIGMA_FILE_KEY`    |

`READ_ACCESS=token` in `.env` gates all GETs behind `Authorization: Bearer <READ_TOKEN>`.

## Plugin

```bash
npm run plugin:build
# load plugin/manifest.json in Figma → Plugins → Development → Import plugin from manifest
```

The plugin extracts variables, styles, and components in a single user action, then POSTs to the backend `INGEST_URL` (configured in the plugin UI) with the shared secret.

## Layout

```
src/
  core/             ← Pure functions: normalize, classify, validate, hash, render
  ingesters/        ← REST client + plugin payload reader (both → RawSnapshot)
  store/            ← Filesystem snapshot store
  routes/           ← Fastify route handlers
  pipeline.ts       ← RawSnapshot → snapshot on disk
  server.ts         ← Fastify entry
plugin/             ← Figma plugin (separate build via esbuild)
fixtures/           ← Sample RawSnapshot for smoke-testing without Figma
scripts/            ← CLI helpers
```

## Determinism

Same input → same `content_hash` → byte-identical output (excluding `generated_at`). The smoke test in `scripts/smoke-test.ts` runs the fixture twice and asserts equality.
