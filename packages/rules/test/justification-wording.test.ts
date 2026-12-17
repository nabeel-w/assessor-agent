import { describe, expect, test } from "bun:test";
import { HouseStyle, type JustificationInput } from "@aa/core";
import { unwrap } from "@aa/store/testing";
import { DEFAULT_HOUSE_STYLE, justificationWording } from "#src/rules/justification-wording.ts";
import { inputOf } from "./support.ts";

/** Synthetic wording only (guardrail 6). */

const run = async (justifications: JustificationInput) =>
  unwrap(await justificationWording.run({ ...inputOf(), justifications }));

describe("FR-47 justification wording", () => {
  test("words each control from the default template for its outcome", async () => {
    const output = await run({
      requests: [
        {
          ismId: "ISM-1490",
          outcome: "Not implemented",
          values: { reason: "it is planned for 2027" },
        },
        {
          ismId: "ISM-1175",
          outcome: "Alternate control",
          values: { alternate: "network design" },
        },
      ],
    });
    expect(output.rows).toEqual([
      {
        ismId: "ISM-1175",
        outcome: "Alternate control",
        wording:
          "ISM-1175 is not implemented as written; its intent is met by an alternate control: network design.",
        template: "default",
        missing: [],
      },
      {
        ismId: "ISM-1490",
        outcome: "Not implemented",
        wording: "ISM-1490 is not implemented: it is planned for 2027.",
        template: "default",
        missing: [],
      },
    ]);
    expect(output.findings).toEqual([]);
  });

  test("the firm's template replaces the default for its outcome only", async () => {
    const houseStyle = HouseStyle.parse({
      templates: {
        "Not applicable": "Not applicable. The system has no {technology}; see {control}.",
      },
    });
    const output = await run({
      houseStyle,
      requests: [
        {
          ismId: "ISM-1234",
          outcome: "Not applicable",
          values: { technology: "wireless network" },
        },
        { ismId: "ISM-0001", outcome: "Not assessed", values: { reason: "the site was closed" } },
      ],
    });
    expect(output.rows.map((row) => [row.wording, row.template])).toEqual([
      ["ISM-0001 was not assessed because the site was closed.", "default"],
      ["Not applicable. The system has no wireless network; see ISM-1234.", "firm"],
    ]);
  });

  test("a placeholder with no value stays as [name] and is a finding", async () => {
    const output = await run({
      houseStyle: { templates: { "Not implemented": "{control}: {reason} ({owner}, {reason})." } },
      requests: [{ ismId: "ISM-1647", outcome: "Not implemented", values: {} }],
    });
    expect(output.rows[0]).toMatchObject({
      wording: "ISM-1647: [reason] ([owner], [reason]).",
      missing: ["reason", "owner"],
    });
    expect(output.findings).toEqual([
      {
        ruleId: "FR-47",
        kind: "missing-value",
        subject: "ISM-1647",
        paths: [],
        quotes: [],
        detail:
          "The firm template for Not implemented needs a value for reason, owner; until given, the wording shows [reason], [owner].",
      },
    ]);
  });

  test("a value cannot be read as a placeholder or a pattern", async () => {
    const output = await run({
      requests: [
        { ismId: "ISM-0001", outcome: "Not assessed", values: { reason: "$& {control} $1" } },
      ],
    });
    expect(output.rows[0]?.wording).toBe("ISM-0001 was not assessed because $& {control} $1.");
  });

  test("the house style covers only the outcomes that need house wording", () => {
    expect(Object.keys(DEFAULT_HOUSE_STYLE).sort()).toEqual([
      "Alternate control",
      "Not applicable",
      "Not assessed",
      "Not implemented",
    ]);
    expect(HouseStyle.safeParse({ templates: { Effective: "{control} works." } }).success).toBe(
      false,
    );
  });

  test("with nothing to word there are no rows, and the engine is recorded", async () => {
    expect(unwrap(await justificationWording.run(inputOf())).skippedFor).toBe("justifications");
    const output = unwrap(
      await justificationWording.run({ ...inputOf(), justifications: { requests: [] } }),
    );
    expect(output.rows).toEqual([]);
    expect(output.engine).toEqual({ kind: "rules", ruleId: "FR-47", version: 1 });
  });
});
