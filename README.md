# grok-research-digest

Open-source, multi-step **AI research and content draft pipeline** powered natively by the **xAI Grok API** (`https://api.x.ai/v1`). It gathers signals from RSS/Atom feeds, Hacker News, and Grok live search (web + X), then selects themes, drafts a digest, runs structured review, fact-checks URLs against the source pool, and optionally delivers a **draft-only** Markdown file (or private Telegram review message). Nothing is auto-published.

## Why this exists

Creators and researchers often need a repeatable way to turn noisy feeds into a **verifiable** brief. This project keeps humans in the loop: every URL in the draft must exist in the gathered source pool, review is structured, and delivery is draft-only.

## Features

- **Native xAI Grok client** — OpenAI-compatible Chat Completions + Responses `web_search` / `x_search` tools (no deprecated `search_parameters`)
- **Gather** — RSS/Atom, Hacker News Algolia, and Grok live search into one deduplicated pool (`Promise.allSettled`)
- **Select → Draft → Review → Validate → Fix** — multi-step pipeline with JSON configs and env overrides
- **Deterministic URL fact-check** — blocks invented / hallucinated links across the full draft corpus
- **`--mock` mode** — run the full pipeline offline with fixtures (no API key)
- **Optional Telegram draft helper** — private review chat only; blocked when fact-check fails
- **Optional Netlify Background Function** — Bearer-authenticated webhook (immediate `202`) or scheduled cron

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

See [`.env.example`](.env.example). The CLI loads `.env` from the current working directory automatically when present (without overriding variables already in the environment).

| Variable | Required | Purpose |
| --- | --- | --- |
| `XAI_API_KEY` | for live runs | xAI API key |
| `XAI_BASE_URL` | no | Default `https://api.x.ai/v1` |
| `TELEGRAM_BOT_TOKEN` | no | Optional private draft delivery |
| `TELEGRAM_CHAT_ID` | no | Private review chat id only (`getChat` type must be `private`; channels/groups are rejected) |
| `DIGEST_OUTPUT_DIR` | no | Markdown output directory (default `./output`; `/tmp/...` on serverless) |

### 3. Run offline (no API key)

```bash
npx grok-research-digest --topic "AI agents" --since 7d --mock
# or during development:
npm run dev -- --topic "AI agents" --since 7d --mock
```

### 4. Run live

```bash
# after editing .env, or:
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
--telegram           Send draft to private Telegram review chat (only if fact-check passed)
```

`--format json` prints JSON to stdout and writes Markdown only when `--out` or `DIGEST_OUTPUT_DIR` is set.

## Configuration

- [`src/config/pipeline.json`](src/config/pipeline.json) — per-step models (defaults: `grok-4-fast` / `grok-4`), temperatures, limits, `reviewPasses` / `maxFixPasses`
- [`src/config/sources.json`](src/config/sources.json) — example RSS/Atom feeds and HN queries

Env overrides include `GROK_MODEL_*`, `DIGEST_MAX_TOPICS`, `DIGEST_MAX_ITEMS`, `DIGEST_REVIEW_PASSES`, `DIGEST_MAX_FIX_PASSES`.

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
3. Set `XAI_API_KEY` and `DIGEST_WEBHOOK_SECRET`.
4. Invoke `/.netlify/functions/digest-background` with `Authorization: Bearer <DIGEST_WEBHOOK_SECRET>`.
5. Expect an immediate **`202 Accepted`** — background functions do not return synchronous result JSON to the caller.

Details: [`docs/deploy-netlify.md`](docs/deploy-netlify.md).

## Architecture

See [`docs/architecture.md`](docs/architecture.md) and a sample artifact in [`examples/sample-digest.md`](examples/sample-digest.md).

## Safety / human-in-the-loop

- Output is **draft-only**.
- Telegram helper verifies a **private** chat only (channels and groups are rejected) and never sends when fact-check fails.
- The URL validator rejects any link not present in the gathered source pool.
- This repository contains **no personal emails, Telegram IDs, channel names, API keys, or private domains**.

## License

MIT © 2026 StepSaz — see [`LICENSE`](LICENSE).
