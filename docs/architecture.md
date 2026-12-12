# Architecture

`grok-research-digest` is a TypeScript (Node 22) pipeline that turns public research signals into a **human-reviewed draft**. It never auto-publishes.

## Components

| Path | Responsibility |
| --- | --- |
| `src/providers/grok.ts` | xAI client (`https://api.x.ai/v1`), structured JSON chat, retry/backoff, Responses `web_search`/`x_search` tools, mock provider |
| `src/sources/rss.ts` | RSS/Atom fetch + parse with date-window filtering and SSRF/redirect guards |
| `src/sources/hn.ts` | Hacker News Algolia fetch with date-window + points filtering |
| `src/pipeline/*` | Gather → Select → Draft → Review → Fix orchestration and types |
| `src/validate/validator.ts` | Deterministic URL / length / date-window checks over the full draft corpus |
| `src/output/*` | Markdown writer + optional private Telegram draft helper |
| `src/cli.ts` | CLI entrypoint (loads `.env` when present) |
| `netlify/functions/*` | Optional webhook / cron runners |

## Data flow

1. **Gather** combines RSS items, HN hits, and Grok live search with `Promise.allSettled` so one failing source does not abort the others.
2. Items are **canonicalized and deduplicated** by URL.
3. **Select** asks Grok for top themes with citations restricted to the pool.
4. **Draft** writes Markdown grounded only in those sources.
5. **Review** (configurable `reviewPasses`) returns structured pass/fail issues and receives the source pack evidence.
6. **Validate** deterministically checks every URL in the rendered draft corpus against the source pool.
7. **Fix** rewrites the draft when review or validation fails (bounded `maxFixPasses`).
8. **Output** writes Markdown under a safe local timestamped filename. Telegram delivery is blocked when `factCheck.passed` is false.

## Live search notes

Search uses the xAI Responses API with built-in tools (`web_search`, `x_search`) only. The removed `search_parameters` field is never sent. Verified URLs are preferentially taken from Responses `annotations` / `url_citation` objects. Undated sources are marked `dateUnknown` rather than stamped with the window end.

Chat steps use `/chat/completions` with `response_format: { type: "json_object" }`.

## Mock mode

`--mock` swaps in `MockGrokProvider` and fixture items from `src/fixtures/mock-sources.ts`.

## Trust boundaries

- No secrets are committed; `.env.example` uses placeholders only.
- Telegram delivery is opt-in, private-chat verified, and blocked on failed fact-check.
- Fabricated URLs fail validation even if a model emits them.
- Output filenames are generated locally and confined to `outDir`.
