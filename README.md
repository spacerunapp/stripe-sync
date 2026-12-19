# stripe-sync

Mirrors Stripe data into Postgres with [`@stripe/sync-engine`](https://www.npmjs.com/package/@stripe/sync-engine) behind a small Bun + Hono service.

- `POST /webhooks`: Stripe-signed events.
- `POST /sync/daily`, `POST /sync`: reconciliation runs, `Authorization: <API_KEY>` (Bearer also accepted). 200 done, 202 still running, 500 failed with `failedObjects`, 409 already running.
- `GET /health`

```sh
cp .env.example .env
bun install
bun run dev
bun run lint && bun run typecheck && bun test
TEST_DATABASE_URL=postgres://... bun test   # adds the Postgres tests; drops schema stripe_sync_it
```

Set `STRIPE_API_VERSION` to the version the webhook endpoint is pinned to; the engine's default lacks `checkout_sessions.payment_status`.