# grok-research-digest

Open-source, multi-step **AI research and content draft pipeline** powered natively by the **xAI Grok API** (`https://api.x.ai/v1`). It gathers signals from RSS/Atom feeds, Hacker News, and Grok live search (web + X), then selects themes, drafts a digest, runs structured review, fact-checks URLs against the source pool, and optionally delivers a **draft-only** Markdown file (or private Telegram review message). Nothing is auto-published.

## Why this exists

Creators and researchers often need a repeatable way to turn noisy feeds into a **verifiable** brief. This project keeps humans in the loop: every URL in the draft must exist in the gathered source pool, review is structured, and delivery is draft-only.

## Features

- **Native xAI Grok client** — OpenAI-compatible Chat Completions + Responses tooling for live web/X search
- **Gather** — RSS/Atom, Hacker News Algolia, and Grok live search into one deduplicated pool
- **Select → Draft → Review → Validate → Fix** — multi-step pipeline with JSON configs and env overrides
- **Deterministic URL fact-check** — blocks invented / hallucinated links
- **`--mock` mode** — run the full pipeline offline with fixtures (no API key)
- **Optional Telegram draft helper** — private review chat only; never channel auto-publish
- **Optional Netlify Background Function** — webhook (Bearer secret) or scheduled cron

## Pipeline

```mermaid
flowchart LR
  A[Gather<br/>RSS/HN + Grok Live Search] --> B[Select Topics]
  B --> C[Draft]
  C --> D[Structured Review]
  D --> E[Fact-Check & Validate]
  E --> F[Fix]
  F --> G[Markdown / Optional Telegram Draft]
```

## Quickstart

### 1. Install

```bash
npm install
cp .env.example .env
```

### 2. Configure environment

See [`.env.example`](.env.example):

| Variable | Required | Purpose |
| --- | --- | --- |
| `XAI_API_KEY` | for live runs | xAI API key |
| `XAI_BASE_URL` | no | Default `https://api.x.ai/v1` |
| `TELEGRAM_BOT_TOKEN` | no | Optional private draft delivery |
| `TELEGRAM_CHAT_ID` | no | Private review chat id (never a public channel publish flow) |
| `DIGEST_OUTPUT_DIR` | no | Markdown output directory (default `./output`) |

### 3. Run offline (no API key)

```bash
npx grok-research-digest --topic "AI agents" --since 7d --mock
# or during development:
npm run dev -- --topic "AI agents" --since 7d --mock
```

### 4. Run live

```bash
export XAI_API_KEY=your_xai_api_key_here
npx grok-research-digest --topic "AI agents" --since 7d
```

### CLI options

```text
--topic <text>       Research topic
--since <window>     e.g. 7d, 24h, or an ISO date
--out <dir>          Output directory
--config <path>      Pipeline JSON override
--sources <path>     Sources JSON override
--format markdown|json
--mock               Offline fixture mode
--telegram           Send draft to private Telegram review chat
```

## Configuration

- [`src/config/pipeline.json`](src/config/pipeline.json) — per-step models (`grok-3-mini` / `grok-3`), temperatures, limits, review/fix passes
- [`src/config/sources.json`](src/config/sources.json) — example RSS/Atom feeds and HN queries (HN, Simon Willison, OpenAI / Anthropic / xAI blogs)

Env overrides include `GROK_MODEL_SELECT`, `GROK_MODEL_DRAFT`, `GROK_MODEL_REVIEW`, `GROK_MODEL_FIX`, `GROK_MODEL_SEARCH`, `DIGEST_MAX_TOPICS`, `DIGEST_MAX_ITEMS`.

## Scripts

```bash
npm run typecheck
npm test
npm run build
npm run lint
```

## Optional Netlify deploy

1. Connect this repo to Netlify.
2. Build command: `npm run build` (see `netlify.toml`).
3. Set `XAI_API_KEY` and `DIGEST_WEBHOOK_SECRET` in Netlify env vars.
4. Invoke `/.netlify/functions/digest-background` with `Authorization: Bearer <DIGEST_WEBHOOK_SECRET>`. Optional cron uses the separate `digest-scheduled` function.

Details: [`docs/deploy-netlify.md`](docs/deploy-netlify.md).

## Architecture

See [`docs/architecture.md`](docs/architecture.md) and a sample artifact in [`examples/sample-digest.md`](examples/sample-digest.md).

## Safety / human-in-the-loop

- Output is **draft-only**.
- Telegram helper sends to a **private review chat** only when explicitly enabled.
- The URL validator rejects any link not present in the gathered source pool.
- This repository contains **no personal emails, Telegram IDs, channel names, API keys, or private domains**.

## License

MIT © 2026 StepSaz — see [`LICENSE`](LICENSE).
