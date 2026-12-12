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
| `DIGEST_WEBHOOK_SECRET` | for the public background function | Required on every HTTP request, including GET. Compared to `Authorization: Bearer …` |
| `DIGEST_SCHEDULE_ENABLED` | for cron | Set to `1` only after `digest-scheduled` has a Netlify schedule. Scheduled functions are not publicly invokable by URL. |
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

Use `digest-scheduled`, not the public background endpoint. Netlify scheduled functions cannot be invoked by URL once a schedule is configured.

1. Uncomment the `digest-scheduled` schedule in `netlify.toml`.
2. Set `DIGEST_SCHEDULE_ENABLED=1`.
3. The handler also requires a scheduler `next_run` payload.

The public `digest-background` function always requires the Bearer secret. Request method and caller-supplied headers are not accepted as scheduler proof.

## Local function tip

Use the CLI/`--mock` path for day-to-day development. Treat the Netlify function as a thin wrapper around `runPipeline`.
