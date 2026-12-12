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
| `DIGEST_WEBHOOK_SECRET` | for HTTP webhooks | Compared to `Authorization: Bearer …` |
| `DIGEST_OUTPUT_DIR` | no | Where Markdown is written in the function runtime |
| `DIGEST_TOPIC` | no | Default topic for scheduled runs |
| `DIGEST_SINCE` | no | Default window (e.g. `7d`) |
| `DIGEST_MOCK` | no | Set to `1` to force mock mode |
| `DIGEST_TELEGRAM` | no | Set to `1` to send a private draft via Telegram |
| `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID` | only if Telegram enabled | Private review chat only |

## Build settings

`netlify.toml` already sets:

- Build command: `npm run build`
- Functions directory: `netlify/functions`
- Publish directory: `examples` (static sample only)

## Webhook invoke

```bash
curl -X POST "https://<your-site>.netlify.app/.netlify/functions/digest-background" \
  -H "Authorization: Bearer <DIGEST_WEBHOOK_SECRET>" \
  -H "Content-Type: application/json" \
  -d '{"topic":"AI agents","since":"7d"}'
```

A successful call returns HTTP `202` with draft metadata. Content is **not** published anywhere automatically.

## Scheduled cron

Uncomment or add a schedule for `digest-background` in `netlify.toml` / the Netlify UI, for example weekly. Scheduled invocations skip the Bearer check (Netlify scheduler path) but still produce draft-only output.

## Local function tip

Use the CLI/`--mock` path for day-to-day development. Treat the Netlify function as a thin wrapper around `runPipeline`.
