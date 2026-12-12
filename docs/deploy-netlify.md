# Deploy on Netlify (optional)

This project can run on a laptop via the CLI. Netlify is optional for scheduled or webhook-triggered draft generation.

## Prerequisites

- A Netlify site connected to this repository
- Node 22 build image
- Environment variables configured in the Netlify UI

## Environment variables

| Name | Required | Notes |
| --- | --- | --- |
| `XAI_API_KEY` | for live digests | Omit or set `DIGEST_MOCK=1` for fixture runs |
| `DIGEST_WEBHOOK_SECRET` | for the public background function | Required on every HTTP request. Compared to `Authorization: Bearer …` |
| `DIGEST_SCHEDULE_ENABLED` | for cron | Set to `1` only after `digest-scheduled` has a Netlify schedule |
| `DIGEST_OUTPUT_DIR` | no | Defaults to `/tmp/grok-research-digest` in serverless runtimes (ephemeral) |
| `DIGEST_TOPIC` | no | Default topic for scheduled runs |
| `DIGEST_SINCE` | no | Default window (e.g. `7d`) |
| `DIGEST_MOCK` | no | Set to `1` to force mock mode |
| `DIGEST_TELEGRAM` | no | Set to `1` to send a private draft via Telegram **only if fact-check passed** |
| `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID` | only if Telegram enabled | Private review chat only; channels and groups are rejected |

## Build settings

`netlify.toml` already sets:

- Build command: `npm run build`
- Functions directory: `netlify/functions`
- Publish directory: `examples` (static sample only)
- `included_files = ["src/config/*.json"]` so default configs are available to functions

Default pipeline/source configs are also imported statically in TypeScript, so Lambda bundles do not depend on fragile runtime `readFile` paths.

## Background function behavior (`digest-background`)

`digest-background` is a Netlify **Background Function**. That means:

1. Auth is checked inside the function (`Authorization: Bearer <DIGEST_WEBHOOK_SECRET>`).
2. Netlify acknowledges the HTTP request with **`202 Accepted` immediately**.
3. The caller does **not** receive synchronous JSON metadata from the background handler return value in production.
4. Inspect Netlify function logs and ephemeral `/tmp/grok-research-digest` output for results.

```bash
curl -i -X POST "https://<your-site>.netlify.app/.netlify/functions/digest-background" \
  -H "Authorization: Bearer <DIGEST_WEBHOOK_SECRET>" \
  -H "Content-Type: application/json" \
  -d '{"topic":"AI agents","since":"7d"}'
```

Expect an immediate `202`. Content is **never** auto-published.

## Output filesystem

Serverless runtimes are read-only except for `/tmp`. The pipeline defaults `DIGEST_OUTPUT_DIR` to `/tmp/grok-research-digest` when `NETLIFY` / Lambda markers are present. Treat those files as ephemeral.

## Scheduled cron

Use `digest-scheduled`, not the public background endpoint. Netlify scheduled functions cannot be invoked by URL once a schedule is configured.

1. Uncomment the `digest-scheduled` schedule in `netlify.toml`.
2. Set `DIGEST_SCHEDULE_ENABLED=1`.
3. The handler also requires a scheduler `next_run` payload.

## Local tip

Use the CLI/`--mock` path for day-to-day development. Treat Netlify functions as thin wrappers around `runPipeline`.
