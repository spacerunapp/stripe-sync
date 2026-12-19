import { createHash, timingSafeEqual } from "node:crypto";
import { type Context, Hono } from "hono";
import type { Logger } from "pino";
import type { SyncRunner } from "./sync-run";

export type WebhookProcessor = {
  processWebhook(body: Uint8Array, signature: string): Promise<unknown>;
};

type AppDeps = {
  webhooks: WebhookProcessor;
  runSync: SyncRunner;
  apiKey: string;
  syncWaitMs: number;
  logger: Logger;
};

// Shorter than the cron cadence, so a daily run that completed minutes ago still counts as done.
const dailySkipWindowMs = 20 * 60 * 60 * 1000;

const digest = (value: string) => createHash("sha256").update(value).digest();

function isAuthorized(header: string | undefined, apiKey: string): boolean {
  if (!header) return false;
  return timingSafeEqual(digest(header.replace(/^Bearer /, "")), digest(apiKey));
}

function sleep(ms: number) {
  return new Promise<null>((resolve) => setTimeout(() => resolve(null), ms));
}

export function createApp({ webhooks, runSync, apiKey, syncWaitMs, logger }: AppDeps) {
  const app = new Hono();
  let isSyncing = false;

  app.get("/health", (c) => c.json({ ok: true }));

  app.post("/webhooks", async (c) => {
    const signature = c.req.header("stripe-signature");
    if (!signature) return c.json({ error: "Missing stripe-signature header" }, 400);

    try {
      await webhooks.processWebhook(new Uint8Array(await c.req.arrayBuffer()), signature);
      return c.json({ received: true });
    } catch (error) {
      const failure = error as Error & { type?: string };
      if (failure.type === "StripeSignatureVerificationError") {
        return c.json({ error: "Invalid signature" }, 400);
      }
      logger.error({ err: failure }, "webhook processing failed");
      return c.json({ error: "Webhook processing failed" }, 500);
    }
  });

  const handleSync = (skipIfSyncedWithinMs?: number) => async (c: Context) => {
    if (!isAuthorized(c.req.header("authorization"), apiKey)) {
      return c.json({ error: "Unauthorized" }, 401);
    }
    if (isSyncing) return c.json({ error: "Sync already running" }, 409);

    isSyncing = true;
    const settled = runSync(skipIfSyncedWithinMs)
      .then(
        (outcome) => ({ outcome }),
        (error: unknown) => ({ error }),
      )
      .finally(() => {
        isSyncing = false;
      });
    settled.then((result) => {
      if ("error" in result) logger.error({ err: result.error }, "sync failed");
      else logger.info(result.outcome, "sync finished");
    });

    // Answer with the real outcome when the run is short enough, so the caller records failures.
    const early = await Promise.race([settled, sleep(syncWaitMs)]);
    if (!early) return c.json({ started: true }, 202);
    if ("error" in early) return c.json({ error: "Sync failed" }, 500);

    const { synced, failures } = early.outcome;
    if (failures.length > 0) {
      return c.json({ synced, failedObjects: failures.map((failure) => failure.object) }, 500);
    }
    return c.json({ synced });
  };

  app.post("/sync/daily", handleSync(dailySkipWindowMs));
  app.post("/sync", handleSync());

  return app;
}
