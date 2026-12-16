import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { unwrap } from "@aa/audit/testing";
import { sandboxParser } from "#src/index.ts";
import { evidenceFolder, ingest, ingestEngagement, storedFiles } from "./support/engagement.ts";

const command: [string, ...string[]] = [
  process.execPath,
  join(import.meta.dir, "support", "text-worker.ts"),
];

describe("ingestEvidence through the real sandbox", () => {
  test("parses each file in its own child, and records one that runs out of time or output", async () => {
    const engagement = await ingestEngagement();
    const root = await evidenceFolder({
      "a.txt": "Synthetic sandboxed text",
      "b-slow.txt": "SLOW synthetic scan",
      "c-much.txt": "MUCH synthetic text",
    });
    const parse = sandboxParser({
      command,
      limits: { timeoutMs: 1_500, maxOutputBytes: 64 * 1024 },
    });
    const report = unwrap(await ingest(engagement, root, { parse }));
    expect(report).toMatchObject({ stored: 3, chunks: 1 });
    expect(report.problems).toEqual([
      { path: "evidence/b-slow.txt", status: "failed", reason: "timeout" },
      { path: "evidence/c-much.txt", status: "failed", reason: "output_limit" },
    ]);
    const files = await storedFiles(engagement);
    expect(files.get("evidence/a.txt")?.parseStatus).toBe("parsed");
  });
});
