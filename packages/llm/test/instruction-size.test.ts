import { describe, expect, test } from "bun:test";
import { AnswerDraft, ProposalDraft } from "@aa/core";
import { jsonOnlyInstruction } from "#src/structured.ts";
import { jsonSchemaOf } from "#src/wire.ts";

/**
 * #120: the JSON-only instruction carries the whole output schema on every request and again on
 * the repair turn, so its size is measured on the agent's real output schemas. Measured on 19
 * December 2026: ProposalDraft 722 characters, AnswerDraft 564 (about 200 and 150 tokens). The
 * bounds leave room for a field or two; a schema that outgrows them should be looked at.
 */
describe("the JSON-only instruction on the agent's output schemas", () => {
  test.each([
    ["ProposalDraft", ProposalDraft, 1200],
    ["AnswerDraft", AnswerDraft, 1000],
  ] as const)("%s stays under %i characters", (_name, schema, bound) => {
    const instruction = jsonOnlyInstruction(jsonSchemaOf(schema));
    expect(instruction).not.toContain("$schema");
    expect(instruction.length).toBeLessThan(bound);
  });
});
