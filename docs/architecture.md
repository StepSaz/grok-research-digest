# Architecture

`grok-research-digest` is a TypeScript (Node 22) pipeline that turns public research signals into a **human-reviewed draft**. It never auto-publishes.

## Components

| Path | Responsibility |
| --- | --- |
| `src/providers/grok.ts` | xAI client (`https://api.x.ai/v1`), structured JSON chat, retry/backoff, live search shaping, mock provider |
| `src/sources/rss.ts` | Lightweight RSS/Atom fetch + parse with date-window filtering |
| `src/sources/hn.ts` | Hacker News Algolia fetch with date-window + points filtering |
| `src/pipeline/*` | Gather → Select → Draft → Review → Fix orchestration and types |
| `src/validate/validator.ts` | Deterministic URL / length / date-window checks |
| `src/output/*` | Markdown writer + optional Telegram draft helper |
| `src/cli.ts` | CLI entrypoint |
| `netlify/functions/digest-background.mts` | Optional webhook / cron runner |

## Data flow

1. **Gather** combines RSS items, HN hits, and Grok live search results.
2. Items are **canonicalized and deduplicated** by URL.
3. **Select** asks Grok for top themes with citations restricted to the pool.
4. **Draft** writes Markdown grounded only in those sources.
5. **Review** returns structured pass/fail issues (clarity, unsupported claims, missing links, tone).
6. **Validate** deterministically checks every URL against the source pool, link count, length, and date window.
7. **Fix** rewrites the draft when review or validation fails (bounded passes).
8. **Output** writes Markdown (and optionally sends a private Telegram draft).

## Live search notes

The provider exposes a classic `search_parameters` shape (mode, sources, dates, max results, citations) for configuration and tests. For live calls it maps that shape onto xAI Responses tools (`web_search`, `x_search`) while still attaching `search_parameters` for inspection / migration.

Chat steps use `/chat/completions` with `response_format: { type: "json_object" }` for structured outputs.

## Mock mode

`--mock` swaps in `MockGrokProvider` and fixture items from `src/fixtures/mock-sources.ts`. This lets contributors run the full end-to-end path without an API key.

## Trust boundaries

- No secrets are committed; `.env.example` uses placeholders only.
- Telegram delivery is opt-in and documented as draft-only.
- Fabricated URLs fail validation even if a model emits them.
