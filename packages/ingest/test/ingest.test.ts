import { describe, expect, test } from "bun:test";
import { readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { errorCode, unwrap, verified } from "@aa/audit/testing";
import { BlobId, err, ok, TRANSIENT_PARSE_FAILURES } from "@aa/core";
import { sha256Of } from "@aa/crypto";
import { MAX_INPUT_BYTES, SANDBOX_ERRORS } from "@aa/sandbox";
import { EVIDENCE_FILES_TABLE } from "@aa/store";
import { evidenceParser } from "#src/index.ts";
import {
  chunksOf,
  copyOf,
  evidenceFolder,
  ingest,
  ingestEngagement,
  recording,
  storedFiles,
  textParser,
} from "./support/engagement.ts";

const FILES = {
  "policy.txt": "Synthetic patching policy\nPatch within two weeks\n",
  "sub/notes.md": "# Synthetic notes\nMFA is enforced for all staff\n",
};

describe("ingestEvidence: a new folder", () => {
  test("stores each file encrypted, hashed, labelled, parsed and chunked, and audits it", async () => {
    const { engagement, events } = recording(await ingestEngagement());
    const root = await evidenceFolder(FILES);
    const progress: number[] = [];
    const report = unwrap(
      await ingest(engagement, root, {
        suppliedBy: "  Synthetic ISSO  ",
        onProgress: ({ done, total }) => progress.push(done, total),
      }),
    );
    expect(report).toEqual({
      engagementId: engagement.engagementId,
      label: "P",
      complete: true,
      found: 2,
      stored: 2,
      unchanged: 0,
      skipped: { symlink: 0, hidden: 0, special: 0 },
      chunks: 2,
      bytes: FILES["policy.txt"].length + FILES["sub/notes.md"].length,
      discarded: 0,
      problems: [],
    });
    expect(progress).toEqual([1, 2, 2, 2]);

    const files = await storedFiles(engagement);
    expect([...files.keys()].sort()).toEqual(["evidence/policy.txt", "evidence/sub/notes.md"]);
    const policy = files.get("evidence/policy.txt");
    if (policy === undefined) throw new Error("policy not stored");
    const content = new TextEncoder().encode(FILES["policy.txt"]);
    expect(policy).toMatchObject({
      sha256: sha256Of(content).toHex(),
      mediaType: "text/plain",
      sizeBytes: content.byteLength,
      parseStatus: "parsed",
      label: "P",
      suppliedBy: "Synthetic ISSO",
    });
    expect(new Uint8Array(await copyOf(engagement, policy))).toEqual(content);
    const [chunk, ...rest] = await chunksOf(engagement, policy);
    expect(rest).toEqual([]);
    expect(chunk).toMatchObject({
      text: "Synthetic patching policy\n\nPatch within two weeks",
      lineStart: 1,
      lineEnd: 2,
      tokens: 7,
    });

    expect(events.map(({ actor, event }) => [actor, event.action])).toEqual([
      ["assessor", "evidence.ingested"],
      ["assessor", "evidence.ingested"],
    ]);
    expect(events[0]?.event.payload).toMatchObject({
      id: policy.id,
      blobId: policy.blobId,
      originalPath: "evidence/policy.txt",
      chunks: 1,
      entries: 0,
    });
    expect(await verified(engagement)).toMatchObject({ status: "intact", entries: 3 });
  });

  test("ingests one file under its own name, at a label below the engagement's", async () => {
    const engagement = await ingestEngagement("S");
    const root = await evidenceFolder(FILES);
    const report = unwrap(await ingest(engagement, join(root, "policy.txt"), { label: "OS" }));
    expect(report).toMatchObject({ label: "OS", found: 1, stored: 1 });
    const files = await storedFiles(engagement);
    expect(files.get("policy.txt")?.label).toBe("OS");
  });
});

describe("ingestEvidence: running again", () => {
  test("skips unchanged files without parsing them, and takes changed and new ones", async () => {
    const engagement = await ingestEngagement();
    const root = await evidenceFolder(FILES);
    unwrap(await ingest(engagement, root));

    const again = textParser();
    const report = unwrap(await ingest(engagement, root, { parse: again.parse }));
    expect(report).toMatchObject({ found: 2, stored: 0, unchanged: 2, chunks: 0, problems: [] });
    expect(again.calls).toEqual([]);

    await writeFile(join(root, "policy.txt"), "Synthetic patching policy, revised\n");
    await writeFile(join(root, "new.txt"), "Synthetic new evidence\n");
    const changed = unwrap(await ingest(engagement, root, { parse: again.parse }));
    expect(changed).toMatchObject({ found: 3, stored: 2, unchanged: 1 });
    // Both versions of the changed file are kept: the first may already be cited.
    const files = unwrap(await engagement.store.list(EVIDENCE_FILES_TABLE));
    expect(files.filter((file) => file.originalPath === "evidence/policy.txt")).toHaveLength(2);
  });

  test("stops before the next file when asked, and the next run carries on", async () => {
    const engagement = await ingestEngagement();
    const root = await evidenceFolder(FILES);
    const stop = new AbortController();
    const first = unwrap(
      await ingest(engagement, root, { signal: stop.signal, onProgress: () => stop.abort() }),
    );
    expect(first).toMatchObject({ complete: false, found: 2, stored: 1 });

    const second = unwrap(await ingest(engagement, root));
    expect(second).toMatchObject({ complete: true, stored: 1, unchanged: 1 });
    expect((await storedFiles(engagement)).size).toBe(2);
  });

  test("a parse cut short by a stop leaves its file unrecorded for the next run", async () => {
    const { engagement, events } = recording(await ingestEngagement());
    const root = await evidenceFolder(FILES);
    const stop = new AbortController();
    // Ctrl-C kills the parse child in hand, so its parse fails as `crashed` once the run is stopped.
    const parse = evidenceParser(async (job) => {
      if (new TextDecoder().decode(job.bytes) !== FILES["sub/notes.md"])
        return textParser().parse(job);
      stop.abort();
      return err(SANDBOX_ERRORS.crashed);
    }, MAX_INPUT_BYTES);
    const first = unwrap(await ingest(engagement, root, { parse, signal: stop.signal }));
    expect(first).toMatchObject({ complete: false, found: 2, stored: 1, problems: [] });
    expect([...(await storedFiles(engagement)).keys()]).toEqual(["evidence/policy.txt"]);
    expect(await readdir(engagement.store.paths.evidence)).toHaveLength(1);
    expect(events.map(({ event }) => event.action)).toEqual([
      "evidence.ingested",
      "evidence.discarded",
    ]);

    const second = unwrap(await ingest(engagement, root));
    expect(second).toMatchObject({ complete: true, stored: 1, unchanged: 1, problems: [] });
    expect((await storedFiles(engagement)).get("evidence/sub/notes.md")?.parseStatus).toBe(
      "parsed",
    );
    expect(await verified(engagement)).toMatchObject({ status: "intact" });
  });

  test("removes and audits the copies an interrupted run left, finished or not", async () => {
    const { engagement, events } = recording(await ingestEngagement());
    const orphan = BlobId.generate();
    unwrap(
      await engagement.store.writeEvidence(
        orphan,
        (async function* () {
          yield new TextEncoder().encode("synthetic interrupted copy");
        })(),
      ),
    );
    const folder = engagement.store.paths.evidence;
    const partial = BlobId.generate();
    await writeFile(join(folder, `${partial}.enc.partial`), "synthetic partial");

    const report = unwrap(await ingest(engagement, await evidenceFolder(FILES)));
    expect(report).toMatchObject({ discarded: 2, stored: 2 });
    const discarded = events.slice(0, 2).map(({ actor, event }) => [actor, event]);
    expect(discarded).toContainEqual([
      "system",
      { action: "evidence.discarded", payload: { blobId: orphan } },
    ]);
    expect(discarded).toContainEqual([
      "system",
      { action: "evidence.discarded", payload: { blobId: partial } },
    ]);
    const left = (await readdir(folder)).sort();
    const kept = [...(await storedFiles(engagement)).values()].map((f) => `${f.blobId}.enc`);
    expect(left).toEqual(kept.sort());
  });
});

describe("ingestEvidence: files that give no text", () => {
  test("records failed and needs-OCR files, keeps their copies and reports them", async () => {
    const engagement = await ingestEngagement();
    const root = await evidenceFolder({
      "a-broken.txt": "FAIL:parse_failed",
      "b-scan.png": "OCR synthetic",
      "c-ok.txt": "Synthetic text",
    });
    const report = unwrap(await ingest(engagement, root));
    expect(report).toMatchObject({ stored: 3, chunks: 1 });
    expect(report.problems).toEqual([
      { path: "evidence/a-broken.txt", status: "failed", reason: "parse_failed" },
      { path: "evidence/b-scan.png", status: "needs_ocr" },
    ]);
    const files = await storedFiles(engagement);
    const failed = files.get("evidence/a-broken.txt");
    expect(failed).toMatchObject({ parseStatus: "failed", parseFailure: "parse_failed" });
    expect(files.get("evidence/b-scan.png")).toMatchObject({ parseStatus: "needs_ocr" });
    if (failed !== undefined) {
      expect(String(await copyOf(engagement, failed))).toBe("FAIL:parse_failed");
    }
    // The parser's verdict stands: the next run leaves the file as it is.
    expect(unwrap(await ingest(engagement, root))).toMatchObject({ stored: 0, unchanged: 3 });
  });

  test("leaves a file whose parse failed for the machine's sake to the next run", async () => {
    for (const failure of TRANSIENT_PARSE_FAILURES) {
      const { engagement, events } = recording(await ingestEngagement());
      const root = await evidenceFolder({ "scan.txt": "Synthetic scan", "ok.txt": "Synthetic" });
      let failing = true;
      const parse = evidenceParser(async (job) => {
        if (failing && new TextDecoder().decode(job.bytes) === "Synthetic scan") {
          return err(SANDBOX_ERRORS[failure]);
        }
        return textParser().parse(job);
      }, MAX_INPUT_BYTES);
      const first = unwrap(await ingest(engagement, root, { parse }));
      expect(first).toMatchObject({ complete: true, stored: 1 });
      expect(first.problems).toEqual([
        { path: "evidence/scan.txt", status: "not_stored", reason: failure },
      ]);
      expect([...(await storedFiles(engagement)).keys()]).toEqual(["evidence/ok.txt"]);
      expect(await readdir(engagement.store.paths.evidence)).toHaveLength(1);
      expect(events.map(({ event }) => event.action)).toEqual([
        "evidence.ingested",
        "evidence.discarded",
      ]);

      failing = false;
      const second = unwrap(await ingest(engagement, root, { parse }));
      expect(second).toMatchObject({ stored: 1, unchanged: 1, problems: [] });
      expect((await storedFiles(engagement)).get("evidence/scan.txt")?.parseStatus).toBe("parsed");
    }
  });

  test("streams a file over the parse limit into the store without parsing it", async () => {
    const engagement = await ingestEngagement();
    const big = "synthetic ".repeat(100);
    const root = await evidenceFolder({ "big.txt": big, "small.txt": "tiny" });
    const parser = textParser(100);
    const report = unwrap(await ingest(engagement, root, { parse: parser.parse }));
    expect(parser.calls).toEqual(["tiny"]);
    expect(report.problems).toEqual([
      { path: "evidence/big.txt", status: "failed", reason: "input_too_large" },
    ]);
    const stored = (await storedFiles(engagement)).get("evidence/big.txt");
    if (stored === undefined) throw new Error("big file not stored");
    expect(stored.sha256).toBe(sha256Of(new TextEncoder().encode(big)).toHex());
    expect(String(await copyOf(engagement, stored))).toBe(big);
    // And it is unchanged on the next run, hashed as a stream again.
    expect(unwrap(await ingest(engagement, root, { parse: parser.parse })).unchanged).toBe(2);
  });

  test("keeps the inventory of an archive and tags each inner file's chunks", async () => {
    const engagement = await ingestEngagement();
    const root = await evidenceFolder({ "pack.zip": "synthetic zip" });
    const report = unwrap(
      await ingest(engagement, root, {
        parse: evidenceParser(
          async () =>
            ok({
              mediaType: "application/zip",
              segments: [],
              entries: [
                {
                  path: ["inner.txt"],
                  status: "parsed",
                  mediaType: "text/plain",
                  sizeBytes: 20,
                  segments: [{ text: "Synthetic inner text", lineStart: 1, lineEnd: 1 }],
                },
                {
                  path: ["tool.exe"],
                  status: "unsupported",
                  mediaType: "application/octet-stream",
                  sizeBytes: 5,
                  segments: [],
                },
              ],
            }),
          MAX_INPUT_BYTES,
        ),
      }),
    );
    expect(report).toMatchObject({ stored: 1, chunks: 1 });
    const file = (await storedFiles(engagement)).get("evidence/pack.zip");
    if (file === undefined) throw new Error("archive not stored");
    expect(file.entries).toEqual([
      { path: ["inner.txt"], status: "parsed", mediaType: "text/plain", sizeBytes: 20 },
      {
        path: ["tool.exe"],
        status: "unsupported",
        mediaType: "application/octet-stream",
        sizeBytes: 5,
      },
    ]);
    const chunks = await chunksOf(engagement, file);
    expect(chunks.map((chunk) => [chunk.entryPath, chunk.text])).toEqual([
      [["inner.txt"], "Synthetic inner text"],
    ]);
  });
});

describe("ingestEvidence: refusals", () => {
  test("refuses a label above the engagement, a blank supplier or one with controls, and a missing path", async () => {
    const engagement = await ingestEngagement("OS");
    const root = await evidenceFolder(FILES);
    expect(errorCode(await ingest(engagement, root, { label: "P" }))).toBe("SECURITY_REFUSED");
    for (const suppliedBy of ["   ", "ISSO\u001b[2J", "a\nb", "ISSO\u202Eevil", "x\u2028y"]) {
      expect(errorCode(await ingest(engagement, root, { suppliedBy }))).toBe(
        "USER_INVALID_ARGUMENT",
      );
    }
    expect(errorCode(await ingest(engagement, join(root, "missing")))).toBe("USER_NOT_FOUND");
    expect((await storedFiles(engagement)).size).toBe(0);
    // A supplier's own script may need a zero-width non-joiner; that is not a control.
    const persian = unwrap(
      await ingest(engagement, root, { label: "OS", suppliedBy: "شرکت نمونه\u200Cها" }),
    );
    expect(persian.stored).toBe(2);
  });
});
