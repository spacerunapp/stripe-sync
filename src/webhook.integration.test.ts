import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { StripeSync, runMigrations } from "@stripe/sync-engine";
import pg from "pg";
import pino from "pino";
import Stripe from "stripe";
import { createApp } from "./app";

const databaseUrl = process.env.TEST_DATABASE_URL;
const schema = "stripe_sync_it";
const secret = "whsec_integration";
const logger = pino({ level: "silent" });

describe.skipIf(!databaseUrl)("webhook ingress against Postgres", () => {
  const stripe = new Stripe("sk_test_unused");
  let pool: pg.Pool;
  let engine: StripeSync;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: databaseUrl });
    await pool.query(`drop schema if exists ${schema} cascade`);
    await runMigrations({
      databaseUrl: databaseUrl as string,
      schemaName: schema,
      stripeApiVersion: "2025-02-24",
      logger,
    });
    engine = await StripeSync.create({
      poolConfig: { connectionString: databaseUrl as string },
      schemaName: schema,
      stripeSecretKey: "sk_test_unused",
      stripeAccountId: "acct_integration",
      stripeWebhookSecret: secret,
      stripeApiVersion: "2025-02-24",
      logger,
    });
    app = createApp({
      webhooks: engine.webhook,
      runSync: async () => ({ synced: 0, failures: [] }),
      apiKey: "key",
      syncWaitMs: 50,
      logger,
    });
  });

  afterAll(async () => {
    await engine.close();
    await pool.end();
  });

  async function deliver(type: string, object: Record<string, unknown>, signingSecret = secret) {
    const now = Math.floor(Date.now() / 1000);
    const payload = JSON.stringify({
      id: `evt_${type.replace(/\W/g, "_")}`,
      object: "event",
      type,
      created: now,
      api_version: "2025-02-24",
      data: { object: { created: now, ...object } },
    });
    const header = await stripe.webhooks.generateTestHeaderStringAsync({
      payload,
      secret: signingSecret,
    });
    return app.fetch(
      new Request("http://test/webhooks", {
        method: "POST",
        body: payload,
        headers: { "stripe-signature": header },
      }),
    );
  }

  test("stores a paid checkout session with its payment status", async () => {
    const response = await deliver("checkout.session.completed", {
      id: "cs_it_1",
      object: "checkout.session",
      mode: "payment",
      payment_status: "paid",
      customer: "cus_it_1",
      payment_intent: "pi_it_1",
      metadata: {},
    });
    expect(response.status).toBe(200);

    const stored = await pool.query(
      `select payment_status from ${schema}.checkout_sessions where id = 'cs_it_1'`,
    );
    expect(stored.rows[0]?.payment_status).toBe("paid");
  });

  test("stores a subscription so the billing bridge can read it", async () => {
    const response = await deliver("customer.subscription.created", {
      id: "sub_it_1",
      object: "subscription",
      customer: "cus_it_1",
      status: "active",
      cancel_at_period_end: false,
      metadata: { user_id: "00000000-0000-0000-0000-000000000001" },
      items: { object: "list", data: [], has_more: false },
    });
    expect(response.status).toBe(200);

    const stored = await pool.query(
      `select to_jsonb(s) as row from ${schema}.subscriptions s where id = 'sub_it_1'`,
    );
    expect(stored.rows[0]?.row.metadata.user_id).toBe("00000000-0000-0000-0000-000000000001");
  });

  test("rejects an event signed with another secret and stores nothing", async () => {
    const response = await deliver(
      "customer.created",
      { id: "cus_forged", object: "customer" },
      "whsec_other",
    );
    expect(response.status).toBe(400);

    const stored = await pool.query(`select 1 from ${schema}.customers where id = 'cus_forged'`);
    expect(stored.rowCount).toBe(0);
  });

  test("skips an event type the engine does not mirror without failing the delivery", async () => {
    const response = await deliver("customer.source.created", { id: "src_it", object: "source" });
    expect(response.status).toBe(200);
  });
});
