import type { StripeSync } from "@stripe/sync-engine";

export type SyncFailure = { object: string; message: string | null };
export type SyncOutcome = { synced: number; failures: SyncFailure[] };
export type SyncRunner = (skipIfSyncedWithinMs?: number) => Promise<SyncOutcome>;

type Queryable = {
  query(text: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
};

const requestsPerSecond = 10;
const workerCount = 20;

// fullSync never reports per-object errors itself; the library records them on _sync_obj_runs.
export function createSyncRunner(
  engine: Pick<StripeSync, "fullSync">,
  database: Queryable,
  schemaName: string,
): SyncRunner {
  return async (skipIfSyncedWithinMs) => {
    const clock = await database.query("select now() as started_at");
    const startedAt = clock.rows[0]?.started_at;

    const result = await engine.fullSync(
      undefined,
      true,
      workerCount,
      requestsPerSecond,
      false,
      skipIfSyncedWithinMs,
    );

    const failed = await database.query(
      `select object, error_message from "${schemaName}"."_sync_obj_runs"
       where status = 'error' and updated_at >= $1 order by object`,
      [startedAt],
    );

    return {
      synced: result.totalSynced,
      failures: failed.rows.map((row) => ({
        object: String(row.object),
        message: row.error_message == null ? null : String(row.error_message),
      })),
    };
  };
}
