import { StripeSync, runMigrations } from "@stripe/sync-engine";
import type { Logger } from "pino";
import type { SyncConfig } from "./config";

export async function createEngine(config: SyncConfig, logger: Logger): Promise<StripeSync> {
  // The OpenAPI spec resolver only accepts YYYY-MM-DD; the Stripe client needs the full name (e.g. 2025-02-24.acacia).
  const specVersion = config.stripeApiVersion.split(".")[0] as string;
  await runMigrations({
    databaseUrl: config.databaseUrl,
    schemaName: config.schemaName,
    stripeApiVersion: specVersion,
    openApiCacheDir: config.openApiCacheDir,
    logger,
  });

  return StripeSync.create({
    poolConfig: { connectionString: config.databaseUrl, max: 10 },
    schemaName: config.schemaName,
    stripeSecretKey: config.stripeSecretKey,
    stripeWebhookSecret: config.stripeWebhookSecret,
    stripeApiVersion: config.stripeApiVersion,
    autoExpandLists: true,
    backfillRelatedEntities: false,
    logger,
    ...(config.stripeAccountId ? { stripeAccountId: config.stripeAccountId } : {}),
  });
}
