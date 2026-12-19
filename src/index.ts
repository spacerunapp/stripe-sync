import pg from "pg";
import pino from "pino";
import { createApp } from "./app";
import { loadConfig } from "./config";
import { createEngine } from "./engine";
import { createSyncRunner } from "./sync-run";

const config = loadConfig(process.env);
const logger = pino({ level: config.logLevel });
const engine = await createEngine(config, logger);
const database = new pg.Pool({ connectionString: config.databaseUrl, max: 2 });

const app = createApp({
  webhooks: engine.webhook,
  runSync: createSyncRunner(engine, database, config.schemaName),
  apiKey: config.apiKey,
  syncWaitMs: config.syncWaitMs,
  logger,
});

const server = Bun.serve({
  port: config.port,
  fetch: app.fetch,
  maxRequestBodySize: 1024 * 1024,
  // Must outlast SYNC_WAIT_MS or Bun drops the connection while a sync is still being awaited.
  idleTimeout: Math.min(255, Math.ceil(config.syncWaitMs / 1000) + 15),
});
logger.info({ port: server.port, schema: config.schemaName }, "stripe-sync listening");

async function shutdown() {
  server.stop();
  await engine.close();
  await database.end();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
