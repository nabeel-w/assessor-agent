import { describe, expect, test } from "bun:test";
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { AuditLog } from "@aa/audit";
import { errorCode, unwrap, verified } from "@aa/audit/testing";
import { aaError, err } from "@aa/core";
import type { EngagementStore } from "@aa/store";
import {
  evidenceFolder,
  ingest,
  ingestEngagement,
  recording,
  storedFiles,
} from "./support/engagement.ts";

const FILES = { "a.txt": "Synthetic first file", "b.txt": "Synthetic second file" };
const BROKEN = aaError("INTERNAL_IO", "synthetic failure");

/** The store with one method replaced. */
const storeWith = (store: EngagementStore, name: keyof EngagementStore, value: unknown) =>
  new Proxy(store, { get: (target, key) => (key === name ? value : Reflect.get(target, key)) });

describe("ingestEvidence: a failure of the store or the log stops the run", () => {
  test("a refused audit entry leaves no copy and no row for that file", async () => {
    const engagement = await ingestEngagement();
    let appends = 0;
    const log: AuditLog = {
      created: engagement.log.created,
      append: (actor, event) =>
        ++appends === 2 ? Promise.resolve(err(BROKEN)) : engagement.log.append(actor, event),
    };
    const result = await ingest({ ...engagement, log }, await evidenceFolder(FILES));
    expect(errorCode(result)).toBe("INTERNAL_IO");
    const files = await storedFiles(engagement);
    expect([...files.keys()]).toEqual(["evidence/a.txt"]);
    const copies = await readdir(engagement.store.paths.evidence);
    expect(copies).toEqual([`${files.get("evidence/a.txt")?.blobId}.enc`]);
  });

  test("a failed commit removes the copy and records it as discarded", async () => {
    const { engagement, events } = recording(await ingestEngagement());
    const store = storeWith(engagement.store, "insertAll", async () => err(BROKEN));
    const result = await ingest({ ...engagement, store }, await evidenceFolder(FILES));
    expect(errorCode(result)).toBe("INTERNAL_IO");
    expect(await readdir(engagement.store.paths.evidence)).toEqual([]);
    const [ingested, discarded, ...rest] = events;
    expect(rest).toEqual([]);
    if (ingested?.event.action !== "evidence.ingested")
      throw new Error("expected evidence.ingested");
    const { blobId } = ingested.event.payload;
    expect(discarded).toEqual({
      actor: "system",
      event: { action: "evidence.discarded", payload: { blobId } },
    });
    expect(await verified(engagement)).toMatchObject({ status: "intact", entries: 3 });
  });

  test("a failed commit whose discard the log refuses stops with the log's error", async () => {
    const engagement = await ingestEngagement();
    const refused = aaError("INTERNAL_UNEXPECTED", "synthetic log failure");
    const log: AuditLog = {
      created: engagement.log.created,
      append: (actor, event) =>
        event.action === "evidence.discarded"
          ? Promise.resolve(err(refused))
          : engagement.log.append(actor, event),
    };
    const store = storeWith(engagement.store, "insertAll", async () => err(BROKEN));
    const result = await ingest({ ...engagement, log, store }, await evidenceFolder(FILES));
    expect(errorCode(result)).toBe("INTERNAL_UNEXPECTED");
    expect(await readdir(engagement.store.paths.evidence)).toEqual([]);
  });

  test("a store that cannot write a copy stops the run before anything is audited", async () => {
    const { engagement, events } = recording(await ingestEngagement());
    const store = storeWith(engagement.store, "writeEvidence", async () => err(BROKEN));
    expect(errorCode(await ingest({ ...engagement, store }, await evidenceFolder(FILES)))).toBe(
      "INTERNAL_IO",
    );
    expect(events).toEqual([]);
  });
});

/** Every file under `folder`, as bytes. */
async function* filesUnder(folder: string): AsyncGenerator<[string, Buffer]> {
  for (const name of await readdir(folder)) {
    const path = join(folder, name);
    if ((await stat(path)).isDirectory()) yield* filesUnder(path);
    else yield [path, await readFile(path)];
  }
}

describe("ingestEvidence: encrypted at rest", () => {
  test("no file of the engagement holds the evidence text, its name or its supplier in clear", async () => {
    const engagement = await ingestEngagement();
    const canaries = {
      text: "CANARYTEXT7f3a",
      name: "CANARYNAME91bd",
      supplier: "CANARYSUPPLIER4c2e",
    };
    const root = await evidenceFolder({
      [`${canaries.name}.txt`]: `Synthetic evidence ${canaries.text}\n`,
      "fail.txt": "FAIL:parse_failed",
    });
    unwrap(await ingest(engagement, root, { suppliedBy: canaries.supplier }));
    expect((await storedFiles(engagement)).size).toBe(2);
    // The scan sees the originals' text, so it would see a copy of it.
    const originals = [];
    for await (const [, bytes] of filesUnder(root)) originals.push(bytes.toString("utf8"));
    expect(originals.join("")).toContain(canaries.text);
    let scanned = 0;
    for await (const [path, bytes] of filesUnder(engagement.store.paths.root)) {
      scanned += 1;
      for (const canary of Object.values(canaries)) {
        for (const encoding of ["utf8", "utf16le"] as const) {
          expect({ path, found: bytes.includes(Buffer.from(canary, encoding)) }).toEqual({
            path,
            found: false,
          });
        }
      }
    }
    expect(scanned).toBeGreaterThanOrEqual(4);
  });
});
