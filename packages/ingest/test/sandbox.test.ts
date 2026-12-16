import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { unwrap } from "@aa/audit/testing";
import { MiB } from "@aa/core";
import { MAX_INPUT_BYTES } from "@aa/sandbox";
import { INGEST_OUTPUT_BYTES, sandboxParser } from "#src/index.ts";
import { evidenceFolder, ingest, ingestEngagement, storedFiles } from "./support/engagement.ts";

const command: [string, ...string[]] = [
  process.execPath,
  join(import.meta.dir, "support", "text-worker.ts"),
];

describe("ingestEvidence through the real sandbox", () => {
  test("parses each file in its own child; records one over its output, retries one out of time", async () => {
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
    expect(report).toMatchObject({ stored: 2, chunks: 1 });
    // A time limit may be the machine's load: that file is left for the next run to try again.
    expect(report.problems).toEqual([
      { path: "evidence/b-slow.txt", status: "not_stored", reason: "timeout" },
      { path: "evidence/c-much.txt", status: "failed", reason: "output_limit" },
    ]);
    const files = await storedFiles(engagement);
    expect(files.get("evidence/a.txt")?.parseStatus).toBe("parsed");
    expect(files.has("evidence/b-slow.txt")).toBe(false);
    expect(parse.maxInputBytes).toBe(MAX_INPUT_BYTES);
    const smaller = sandboxParser({ command, limits: { maxInputBytes: 1_000 } });
    expect(smaller.maxInputBytes).toBe(1_000);
  });

  test("by default refuses a file whose text is over ingest's 32 MiB output cap", async () => {
    const engagement = await ingestEngagement();
    const root = await evidenceFolder({ "huge.txt": "HUGE synthetic", "small.txt": "MUCH text" });
    const report = unwrap(await ingest(engagement, root, { parse: sandboxParser({ command }) }));
    expect(INGEST_OUTPUT_BYTES).toBe(32 * MiB);
    expect(report).toMatchObject({ stored: 2 });
    expect(report.problems).toEqual([
      { path: "evidence/huge.txt", status: "failed", reason: "output_limit" },
    ]);
  });
});
