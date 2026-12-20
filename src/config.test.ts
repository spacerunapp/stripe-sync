import { describe, expect, test } from "bun:test";
import { loadConfig } from "./config";

const base = {
  DATABASE_URL: "postgres://x",
  STRIPE_SECRET_KEY: "sk_test_x",
  STRIPE_WEBHOOK_SECRET: "whsec_x",
  API_KEY: "key",
};

describe("loadConfig", () => {
  test("applies defaults", () => {
    const config = loadConfig(base);
    expect(config).toMatchObject({
      port: 8445,
      schemaName: "stripe",
      stripeApiVersion: "2025-02-24",
      syncWaitMs: 45_000,
    });
    expect(config.stripeAccountId).toBeUndefined();
  });

  test("names the missing variable", () => {
    expect(() => loadConfig({ ...base, API_KEY: "" })).toThrow("Missing env: API_KEY");
  });

  test("accepts a codename-suffixed api version", () => {
    expect(loadConfig({ ...base, STRIPE_API_VERSION: "2025-02-24.acacia" }).stripeApiVersion).toBe(
      "2025-02-24.acacia",
    );
  });

  test("rejects a malformed api version", () => {
    expect(() => loadConfig({ ...base, STRIPE_API_VERSION: "2025-02-24.Acacia!" })).toThrow(
      "YYYY-MM-DD",
    );
  });

  test("rejects a schema name that is unsafe to quote", () => {
    expect(() => loadConfig({ ...base, SCHEMA: 'stripe"; drop table x; --' })).toThrow("SCHEMA");
  });

  test("rejects a non-numeric wait", () => {
    expect(() => loadConfig({ ...base, SYNC_WAIT_MS: "soon" })).toThrow("SYNC_WAIT_MS");
  });
});
