import { describe, expect, test } from "bun:test";
import { createSyncRunner } from "./sync-run";

function buildRunner(rows: Record<string, unknown>[]) {
  const queries: { text: string; params: unknown[] | undefined }[] = [];
  const database = {
    query: async (text: string, params?: unknown[]) => {
      queries.push({ text, params });
      return { rows: text.includes("now()") ? [{ started_at: "2026-01-01T00:00:00Z" }] : rows };
    },
  };
  const fullSync = async () => ({
    results: {},
    totals: {},
    totalSynced: 7,
    skipped: [],
    errors: [],
  });
  return { runner: createSyncRunner({ fullSync } as never, database, "stripe"), queries };
}

describe("createSyncRunner", () => {
  test("reports the synced count with no failures", async () => {
    const { runner } = buildRunner([]);
    expect(await runner()).toEqual({ synced: 7, failures: [] });
  });

  test("reports objects the library marked as errored during this run", async () => {
    const { runner, queries } = buildRunner([{ object: "invoices", error_message: "boom" }]);
    expect((await runner()).failures).toEqual([{ object: "invoices", message: "boom" }]);
    expect(queries[1]?.params).toEqual(["2026-01-01T00:00:00Z"]);
  });
});
