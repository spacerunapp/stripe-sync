import { StripeSync, runMigrations } from "@stripe/sync-engine";
import type { Logger } from "pino";
import type { SyncConfig } from "./config";

export async function createEngine(config: SyncConfig, logger: Logger): Promise<StripeSync> {
  await runMigrations({
    databaseUrl: config.databaseUrl,
    schemaName: config.schemaName,
    stripeApiVersion: config.stripeApiVersion,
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
