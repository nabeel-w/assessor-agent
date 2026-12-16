import { describe, expect, test } from "bun:test";
import { readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { unwrap, verified } from "@aa/audit/testing";
import { type BlobId, err, type IngestProblem, MAX_INGEST_ATTEMPTS } from "@aa/core";
import { MAX_INPUT_BYTES, SANDBOX_ERRORS } from "@aa/sandbox";
import { INGEST_ATTEMPTS_TABLE } from "@aa/store";
import { evidenceParser } from "#src/index.ts";
import {
  evidenceFolder,
  ingest,
  ingestEngagement,
  recording,
  storedFiles,
  storeWith,
  textParser,
} from "./support/engagement.ts";

const BOMB = "Synthetic file that hits the memory limit every time";

describe("ingestEvidence: a parse that fails for the machine's sake every run", () => {
  test(`is left for the next run ${MAX_INGEST_ATTEMPTS - 1} times, then stored as failed`, async () => {
    const engagement = await ingestEngagement();
    const root = await evidenceFolder({ "bomb.txt": BOMB, "ok.txt": "Synthetic" });
    const text = textParser();
    const parse = evidenceParser(async (job) => {
      const content = new TextDecoder().decode(job.bytes);
      return content.startsWith(BOMB) ? err(SANDBOX_ERRORS.memory_limit) : text.parse(job);
    }, MAX_INPUT_BYTES);
    const notStored: IngestProblem = {
      path: "evidence/bomb.txt",
      status: "not_stored",
      reason: "memory_limit",
    };
    for (let run = 1; run < MAX_INGEST_ATTEMPTS; run += 1) {
      const report = unwrap(await ingest(engagement, root, { parse }));
      expect(report.problems).toEqual([notStored]);
      expect(unwrap(await engagement.store.list(INGEST_ATTEMPTS_TABLE))).toHaveLength(run);
    }
    const last = unwrap(await ingest(engagement, root, { parse }));
    expect(last).toMatchObject({ stored: 1, unchanged: 1 });
    expect(last.problems).toEqual([
      { path: "evidence/bomb.txt", status: "failed", reason: "memory_limit" },
    ]);
    expect((await storedFiles(engagement)).get("evidence/bomb.txt")).toMatchObject({
      parseStatus: "failed",
      parseFailure: "memory_limit",
    });
    // Settled: the next run leaves it as it is, without parsing it again.
    expect(unwrap(await ingest(engagement, root, { parse }))).toMatchObject({ unchanged: 2 });

    // A changed file is another file: it starts again.
    await writeFile(join(root, "bomb.txt"), `${BOMB}, changed`);
    const changed = unwrap(await ingest(engagement, root, { parse }));
    expect(changed.problems).toEqual([notStored]);
    expect(unwrap(await engagement.store.list(INGEST_ATTEMPTS_TABLE))).toHaveLength(
      MAX_INGEST_ATTEMPTS,
    );
    expect(await verified(engagement)).toMatchObject({ status: "intact" });
  });
});

describe("ingestEvidence: stopped while a file is read or copied", () => {
  test("starts no parse, discards the copy and leaves the file for the next run", async () => {
    const { engagement, events } = recording(await ingestEngagement());
    const root = await evidenceFolder({ "a.txt": "Synthetic first file" });
    const stop = new AbortController();
    const store = storeWith(
      engagement.store,
      "writeEvidence",
      async (blobId: BlobId, source: AsyncIterable<Uint8Array>) => {
        const written = await engagement.store.writeEvidence(blobId, source);
        stop.abort();
        return written;
      },
    );
    const text = textParser();
    const first = unwrap(
      await ingest({ ...engagement, store }, root, { parse: text.parse, signal: stop.signal }),
    );
    expect(first).toMatchObject({ complete: false, stored: 0, problems: [] });
    expect(text.calls).toEqual([]);
    expect(await readdir(engagement.store.paths.evidence)).toEqual([]);
    expect(events.map(({ event }) => event.action)).toEqual(["evidence.discarded"]);

    const second = unwrap(await ingest(engagement, root));
    expect(second).toMatchObject({ complete: true, stored: 1 });
  });
});
