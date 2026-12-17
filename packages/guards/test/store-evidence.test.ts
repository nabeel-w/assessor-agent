import { describe, expect, test } from "bun:test";
import { aaError, ChunkId, err, type ProposalDraft } from "@aa/core";
import { CHUNKS_TABLE, EVIDENCE_FILES_TABLE, openStore, tableRecord } from "@aa/store";
import {
  chunkRecord,
  errorCode,
  evidenceRecord,
  newSession,
  tempDataRoot,
  unwrap,
} from "@aa/store/testing";
import { storeEvidence } from "#src/evidence.ts";
import { runGuards } from "#src/guards.ts";

/** The guards read cited chunks from an engagement's encrypted store (synthetic evidence only). */

const TEXT = "Security patches for internet-facing applications are applied within two weeks.";

const draftCiting = (chunkId: string): ProposalDraft => ({
  outcome: "Effective",
  evidenceQuality: "Excellent",
  rationale: "Patches are applied within two weeks.",
  citations: [{ chunkId, quote: "applied within two weeks" }],
});

describe("storeEvidence", () => {
  test("verifies a citation against the stored chunk, and caps it by its file's kind", async () => {
    const store = unwrap(await openStore(await tempDataRoot(), await newSession()));
    const file = evidenceRecord("policies/patching.docx");
    const chunk = chunkRecord(file.id, TEXT);
    unwrap(
      await store.insertAll([
        tableRecord(EVIDENCE_FILES_TABLE, file),
        tableRecord(CHUNKS_TABLE, chunk),
      ]),
    );
    const unknownKind = unwrap(await runGuards(draftCiting(chunk.id), storeEvidence(store)));
    expect(unknownKind.passed).toBe(true);
    const start = TEXT.indexOf("applied within two weeks");
    expect(unknownKind.spans).toEqual([
      { chunkId: chunk.id, start, end: start + 24, quote: "applied within two weeks" },
    ]);
    const policy = storeEvidence(store, new Map([[file.id, "policy"]]));
    const capped = unwrap(await runGuards(draftCiting(chunk.id), policy));
    expect(capped.results.filter((r) => !r.passed).map((r) => r.guard)).toEqual([
      "evidence-quality",
    ]);
    const absent = unwrap(await runGuards(draftCiting(ChunkId.generate()), policy));
    expect(absent.results.filter((r) => !r.passed).map((r) => r.guard)).toEqual([
      "citation-exists",
      "evidence-quality",
      "unsupported-effective",
    ]);
    unwrap(await store.close());
  });

  test("a store that cannot be read is an error, not a guard verdict", async () => {
    const failing = {
      chunk: async () => err(aaError("INTERNAL_IO", "The engagement database could not be read")),
      kindOf: () => undefined,
    };
    expect(errorCode(await runGuards(draftCiting(ChunkId.generate()), failing))).toBe(
      "INTERNAL_IO",
    );
  });

  test("an id that is not a chunk id is never looked up", async () => {
    let lookups = 0;
    const counting = {
      chunk: async () => {
        lookups += 1;
        return err(aaError("INTERNAL_IO", "unexpected lookup"));
      },
      kindOf: () => undefined,
    };
    const report = unwrap(await runGuards(draftCiting("S1"), counting));
    expect(lookups).toBe(0);
    expect(report.results[0]).toMatchObject({ guard: "citation-exists", passed: false });
  });
});
