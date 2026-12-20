export type SyncConfig = {
  port: number;
  databaseUrl: string;
  schemaName: string;
  stripeSecretKey: string;
  stripeWebhookSecret: string;
  stripeApiVersion: string;
  stripeAccountId: string | undefined;
  apiKey: string;
  syncWaitMs: number;
  openApiCacheDir: string;
  logLevel: string;
};

type Env = Record<string, string | undefined>;

function requireEnv(env: Env, name: string): string {
  const value = env[name];
  if (!value) throw new Error(`Missing env: ${name}`);
  return value;
}

function readInteger(env: Env, name: string, fallback: number): number {
  const raw = env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} must be a positive integer`);
  return value;
}

export function loadConfig(env: Env): SyncConfig {
  // The generated checkout_sessions columns (payment_status) depend on this version; the library default 2020-08-27 lacks them.
  const stripeApiVersion = env.STRIPE_API_VERSION || "2025-02-24";
  if (!/^\d{4}-\d{2}-\d{2}(\.[a-z]+)?$/.test(stripeApiVersion)) {
    throw new Error(`STRIPE_API_VERSION must be YYYY-MM-DD[.codename], got "${stripeApiVersion}"`);
  }

  // Interpolated into quoted SQL identifiers, so restrict it.
  const schemaName = env.SCHEMA || "stripe";
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(schemaName)) {
    throw new Error(`SCHEMA must match [a-z_][a-z0-9_]*, got "${schemaName}"`);
  }

  return {
    port: readInteger(env, "PORT", 8445),
    databaseUrl: requireEnv(env, "DATABASE_URL"),
    schemaName,
    stripeSecretKey: requireEnv(env, "STRIPE_SECRET_KEY"),
    stripeWebhookSecret: requireEnv(env, "STRIPE_WEBHOOK_SECRET"),
    stripeApiVersion,
    stripeAccountId: env.STRIPE_ACCOUNT_ID || undefined,
    apiKey: requireEnv(env, "API_KEY"),
    syncWaitMs: readInteger(env, "SYNC_WAIT_MS", 45_000),
    openApiCacheDir: env.OPENAPI_CACHE_DIR || "/data/openapi-cache",
    logLevel: env.LOG_LEVEL || "info",
  };
}
