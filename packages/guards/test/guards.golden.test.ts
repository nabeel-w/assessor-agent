import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { ChunkId, GuardName, type ProposalDraft } from "@aa/core";
import { guardFeedback, runGuards } from "#src/guards.ts";
import { type FixtureChunk, fixtureEvidence } from "./support/evidence.ts";

/**
 * Golden cases (synthetic evidence only): every guard has passing and failing cases, and each
 * case lists exactly which guards fail, with their messages, and the spans the proposal rests on.
 */

interface GoldenCase {
  readonly name: string;
  readonly draft: ProposalDraft;
  readonly failed: Readonly<Partial<Record<GuardName, string>>>;
  readonly spans: readonly { readonly chunk: string; readonly quote: string }[];
}

const FIXTURES = join(import.meta.dir, "fixtures");
const chunks: Record<string, FixtureChunk> = await Bun.file(join(FIXTURES, "evidence.json")).json();
const cases: GoldenCase[] = await Bun.file(join(FIXTURES, "cases.json")).json();
const { evidence, ids } = fixtureEvidence(chunks);
const absentId = ChunkId.generate();

/** The draft with each chunk alias replaced by that chunk's id (an unknown alias by no chunk's). */
const withIds = (draft: ProposalDraft): ProposalDraft => ({
  ...draft,
  citations: draft.citations.map((c) => ({
    ...c,
    chunkId: c.chunkId === "unknown-chunk" ? absentId : (ids.get(c.chunkId) ?? c.chunkId),
  })),
});

/** The guards' report on a golden case's draft. */
async function reportOn(golden: GoldenCase) {
  const report = await runGuards(withIds(golden.draft), evidence);
  if (!report.ok) throw new Error(report.error.code);
  return report.value;
}

describe("guards against their golden cases", () => {
  test.each(cases.map((c) => [c.name, c] as const))("%s", async (_name, golden) => {
    const report = await reportOn(golden);
    expect(report.results).toEqual(
      GuardName.options.map((guard) => {
        const message = golden.failed[guard];
        return message === undefined ? { guard, passed: true } : { guard, passed: false, message };
      }),
    );
    expect(report.passed).toBe(Object.keys(golden.failed).length === 0);
    expect(report.spans.map((s) => ({ chunkId: s.chunkId as string, quote: s.quote }))).toEqual(
      golden.spans.map((s) => ({ chunkId: ids.get(s.chunk) as string, quote: s.quote })),
    );
  });

  test("every guard has a passing and a failing golden case", () => {
    for (const guard of GuardName.options) {
      expect(cases.some((c) => c.failed[guard] !== undefined)).toBe(true);
      expect(cases.some((c) => c.failed[guard] === undefined)).toBe(true);
    }
  });
});

describe("guardFeedback", () => {
  test("words each failed guard on its own line, in guard order; nothing for a pass", async () => {
    const twoFailures = cases.find((c) => Object.keys(c.failed).length === 2) as GoldenCase;
    expect(guardFeedback(await reportOn(cases[0] as GoldenCase))).toBe("");
    const lines = guardFeedback(await reportOn(twoFailures)).split("\n");
    expect(lines).toEqual(
      GuardName.options.flatMap((guard) => {
        const message = twoFailures.failed[guard];
        return message === undefined ? [] : [`${guard}: ${message}`];
      }),
    );
  });
});
