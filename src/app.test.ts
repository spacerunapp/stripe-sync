import { describe, expect, test } from "bun:test";
import pino from "pino";
import { type WebhookProcessor, createApp } from "./app";
import type { SyncOutcome, SyncRunner } from "./sync-run";

const logger = pino({ level: "silent" });
const apiKey = "engine-key";
const signed = { "stripe-signature": "t=1,v1=x" };

type Setup = {
  processWebhook?: WebhookProcessor["processWebhook"];
  runSync?: SyncRunner;
  syncWaitMs?: number;
};

function buildApp({ processWebhook, runSync, syncWaitMs = 50 }: Setup = {}) {
  const calls = { webhook: 0, sync: 0, skipWindow: undefined as number | undefined };
  const app = createApp({
    webhooks: {
      processWebhook: async (body, signature) => {
        calls.webhook += 1;
        return processWebhook?.(body, signature);
      },
    },
    runSync: async (skipWindow) => {
      calls.sync += 1;
      calls.skipWindow = skipWindow;
      return runSync ? runSync(skipWindow) : { synced: 3, failures: [] };
    },
    apiKey,
    syncWaitMs,
    logger,
  });
  return { app, calls };
}

const post = (path: string, init: RequestInit = {}) =>
  new Request(`http://test${path}`, { method: "POST", ...init });
const withKey = { headers: { authorization: apiKey } };

describe("webhooks", () => {
  test("rejects a request without a signature header", async () => {
    const { app, calls } = buildApp();
    const response = await app.fetch(post("/webhooks", { body: "{}" }));
    expect(response.status).toBe(400);
    expect(calls.webhook).toBe(0);
  });

  test("returns 400 when signature verification fails", async () => {
    const { app } = buildApp({
      processWebhook: async () => {
        throw Object.assign(new Error("bad"), { type: "StripeSignatureVerificationError" });
      },
    });
    const response = await app.fetch(post("/webhooks", { body: "{}", headers: signed }));
    expect(response.status).toBe(400);
  });

  test("returns 500 so Stripe retries when processing fails", async () => {
    const { app } = buildApp({
      processWebhook: async () => {
        throw new Error("db down");
      },
    });
    const response = await app.fetch(post("/webhooks", { body: "{}", headers: signed }));
    expect(response.status).toBe(500);
  });

  test("acknowledges a processed event", async () => {
    const { app, calls } = buildApp();
    const response = await app.fetch(post("/webhooks", { body: "{}", headers: signed }));
    expect(response.status).toBe(200);
    expect(calls.webhook).toBe(1);
  });

  test("does not expose the sync routes without the key", async () => {
    const { app, calls } = buildApp();
    expect((await app.fetch(post("/sync/daily"))).status).toBe(401);
    expect((await app.fetch(post("/sync", { headers: { authorization: "nope" } }))).status).toBe(
      401,
    );
    expect(calls.sync).toBe(0);
  });
});

describe("sync", () => {
  test("accepts the raw key the cron job sends", async () => {
    const { app } = buildApp();
    const response = await app.fetch(post("/sync/daily", withKey));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ synced: 3 });
  });

  test("accepts a bearer key", async () => {
    const { app } = buildApp();
    const response = await app.fetch(
      post("/sync", { headers: { authorization: `Bearer ${apiKey}` } }),
    );
    expect(response.status).toBe(200);
  });

  test("daily skips when a recent run completed, manual does not", async () => {
    const daily = buildApp();
    await daily.app.fetch(post("/sync/daily", withKey));
    expect(daily.calls.skipWindow).toBe(20 * 60 * 60 * 1000);

    const manual = buildApp();
    await manual.app.fetch(post("/sync", withKey));
    expect(manual.calls.skipWindow).toBeUndefined();
  });

  test("reports failed objects as 500 so the caller records the failure", async () => {
    const outcome: SyncOutcome = {
      synced: 1,
      failures: [{ object: "invoices", message: "rate limited" }],
    };
    const { app } = buildApp({ runSync: async () => outcome });
    const response = await app.fetch(post("/sync/daily", withKey));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ synced: 1, failedObjects: ["invoices"] });
  });

  test("returns 500 when the run throws", async () => {
    const { app } = buildApp({
      runSync: async () => {
        throw new Error("boom");
      },
    });
    expect((await app.fetch(post("/sync", withKey))).status).toBe(500);
  });

  test("answers 202 while a long run continues and rejects a second one", async () => {
    let release: (outcome: SyncOutcome) => void = () => {};
    const { app } = buildApp({
      syncWaitMs: 10,
      runSync: () =>
        new Promise<SyncOutcome>((resolve) => {
          release = resolve;
        }),
    });
    expect((await app.fetch(post("/sync", withKey))).status).toBe(202);
    expect((await app.fetch(post("/sync", withKey))).status).toBe(409);
    release({ synced: 0, failures: [] });
    await Bun.sleep(5);
    expect((await app.fetch(post("/sync", withKey))).status).toBe(202);
  });
});
