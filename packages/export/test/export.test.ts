import { describe, expect, test } from "bun:test";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { readAuditTrail } from "@aa/audit";
import { errorCode, unwrap } from "@aa/audit/testing";
import { DecisionId, type ExportName } from "@aa/core";
import { openAuditSigningKey } from "@aa/crypto";
import { DECISIONS_TABLE } from "@aa/store";
import { scanForCanaries, tempDataRoot } from "@aa/store/testing";
import { readXlsx } from "hucre";
import {
  type ExportInput,
  exportEngagement,
  sealEngagement,
  writeStoredExports,
} from "#src/index.ts";
import { CANARY, clock, decidedEngagement, source } from "./matrix-support.ts";

type Engagement = Awaited<ReturnType<typeof decidedEngagement>>;

/** What the CLI passes from the rules; none by default, so the screen finds nothing. */
const NO_RULES: Pick<ExportInput, "documentsReviewed" | "justifications" | "screen"> = {
  documentsReviewed: [],
  justifications: [],
  screen: () => [],
};

const exportOf = (
  engagement: Engagement,
  partial: boolean,
  out?: string,
  rules: Partial<ExportInput> = {},
) =>
  exportEngagement({
    store: engagement.store,
    log: engagement.log,
    source,
    clock,
    partial,
    out,
    ...NO_RULES,
    ...rules,
  });

const lastEntry = async (engagement: Engagement) =>
  unwrap(await readAuditTrail(engagement.store, engagement.publicKey)).entries.at(-1);

const FILES: ExportName[] = [
  "controls-matrix.csv",
  "controls-matrix.xlsx",
  "report-draft.docx",
  "report-draft.md",
];

describe("aa export (P6-T1, FR-32, principle P4)", () => {
  test("refuses while a control in scope has only a proposal, and stores nothing", async () => {
    const engagement = await decidedEngagement();
    const refused = await exportOf(engagement, false);
    expect(errorCode(refused)).toBe("USER_CONFLICT");
    if (!refused.ok)
      expect(refused.error.message).toContain("in scope with no assessor decision: 1.");
    expect(unwrap(await engagement.store.readExports())).toEqual([]);
    expect((await lastEntry(engagement))?.action).toBe("engagement.created");
    unwrap(await engagement.store.close());
  });

  test("refuses when nothing is decided, even with --partial", async () => {
    const engagement = await decidedEngagement();
    for (const decision of engagement.decisions) {
      unwrap(engagement.store.remove(DECISIONS_TABLE, decision.id));
    }
    expect(errorCode(await exportOf(engagement, true))).toBe("USER_CONFLICT");
    unwrap(await engagement.store.close());
  });

  test("--partial stores the decided rows alone, never the undecided control", async () => {
    const engagement = await decidedEngagement();
    const report = unwrap(await exportOf(engagement, true));
    expect(report).toMatchObject({ rows: 3, undecided: 1, partial: true, label: "P" });
    expect(report).toMatchObject({ files: FILES, written: false, redactions: [] });
    const stored = unwrap(await engagement.store.readExports());
    expect(stored.map((each) => each.name)).toEqual(FILES);
    const xlsx = stored.find((each) => each.name === "controls-matrix.xlsx");
    const sheet = (await readXlsx(xlsx?.bytes ?? new Uint8Array())).sheets[0];
    const ids = sheet?.rows.map((row) => row[0]);
    expect(ids).toContain("ISM-9001");
    expect(ids).not.toContain("ISM-9003");
    const csv = new TextDecoder().decode(stored[0]?.bytes);
    expect(csv).not.toContain("ISM-9003");
    expect(await lastEntry(engagement)).toMatchObject({
      action: "export.stored",
      payload: { files: FILES, rows: 3, undecided: 1, label: "P" },
    });
    unwrap(await engagement.store.close());
  });

  test("with every control decided, exports without --partial", async () => {
    const engagement = await decidedEngagement({ decideAll: true });
    const report = unwrap(await exportOf(engagement, false));
    expect(report).toMatchObject({ rows: 4, undecided: 0, partial: false });
    unwrap(await engagement.store.close());
  });

  test("leaves no plaintext in the engagement folder (canary scan)", async () => {
    const engagement = await decidedEngagement();
    unwrap(await exportOf(engagement, true));
    unwrap(await exportOf(engagement, true));
    expect(await readdir(engagement.store.paths.exports)).toHaveLength(FILES.length);
    unwrap(await engagement.store.close());
    const { hits } = await scanForCanaries(engagement.store.paths.root, [CANARY, "ISM-9001"]);
    expect(hits).toEqual([]);
  });

  test("--out writes the stored exports in clear to a new folder, audited", async () => {
    const engagement = await decidedEngagement();
    const out = join(await tempDataRoot(), "deliverables");
    const report = unwrap(await exportOf(engagement, true, out));
    expect(report.written).toBe(true);
    expect((await readdir(out)).toSorted()).toEqual(FILES);
    const stored = unwrap(await engagement.store.readExports());
    for (const { name, bytes } of stored) {
      expect(Buffer.from(await Bun.file(join(out, name)).bytes()).equals(Buffer.from(bytes))).toBe(
        true,
      );
      if (process.platform !== "win32") {
        expect((await Bun.file(join(out, name)).stat()).mode & 0o777).toBe(0o600);
      }
    }
    expect(await lastEntry(engagement)).toMatchObject({
      action: "export.written",
      payload: { files: FILES },
    });
    unwrap(await engagement.store.close());
  });

  test("--out never writes over something there, and records no write", async () => {
    const engagement = await decidedEngagement();
    const out = await tempDataRoot();
    expect(errorCode(await exportOf(engagement, true, out))).toBe("USER_CONFLICT");
    expect((await lastEntry(engagement))?.action).toBe("export.stored");
    unwrap(await engagement.store.close());
  });

  test("writing out with nothing stored makes an empty folder and records nothing", async () => {
    const engagement = await decidedEngagement();
    const out = join(await tempDataRoot(), "empty");
    const { store, log } = engagement;
    expect(unwrap(await writeStoredExports(store, log, out))).toEqual([]);
    expect(await readdir(out)).toEqual([]);
    expect((await lastEntry(engagement))?.action).toBe("engagement.created");
    unwrap(await store.close());
  });

  test("a secret in a justification stops the export (exit 2) and stores nothing", async () => {
    const engagement = await decidedEngagement();
    const screen: ExportInput["screen"] = (text) =>
      text.includes("patches lag") ? [{ kind: "secret", what: "password" }] : [];
    const refused = await exportOf(engagement, true, undefined, { screen });
    expect(errorCode(refused)).toBe("SECURITY_REFUSED");
    if (!refused.ok) expect(refused.error.message).toContain(": ISM-9002.");
    expect(unwrap(await engagement.store.readExports())).toEqual([]);
    unwrap(await engagement.store.close());
  });

  test("personal information is listed once per control for the assessor to check", async () => {
    const engagement = await decidedEngagement();
    const screen: ExportInput["screen"] = (text) =>
      text.includes(CANARY)
        ? [
            { kind: "personal-information", what: "mobile number" },
            { kind: "personal-information", what: "mobile number" },
          ]
        : [];
    const report = unwrap(await exportOf(engagement, true, undefined, { screen }));
    const what = "mobile number";
    const kind = "personal-information";
    expect(report.redactions).toEqual([
      { ismId: "ISM-9001", field: "justification", kind, what },
      { ismId: "ISM-9001", field: "implementation", kind, what },
      { ismId: "ISM-9002", field: "justification", kind, what },
      { ismId: "ISM-9002", field: "remediation", kind, what },
      { ismId: "ISM-9007", field: "justification", kind, what },
    ]);
    expect(report.unjustified).toEqual([]);
    unwrap(await engagement.store.close());
  });

  test("a secret in a control's details stops the export too (#172, #173)", async () => {
    const engagement = await decidedEngagement();
    const screen: ExportInput["screen"] = (text) =>
      text.includes("production firewall's rules") ? [{ kind: "secret", what: "token" }] : [];
    const refused = await exportOf(engagement, true, undefined, { screen });
    expect(errorCode(refused)).toBe("SECURITY_REFUSED");
    if (!refused.ok) expect(refused.error.message).toContain(": ISM-9007.");
    expect(unwrap(await engagement.store.readExports())).toEqual([]);
    unwrap(await engagement.store.close());
  });

  test("a decision stored without a justification is exported and listed to justify (#173)", async () => {
    const engagement = await decidedEngagement();
    const [, edited] = engagement.decisions;
    if (edited === undefined) throw new Error("no edit");
    const { rationale: _rationale, ...unsaid } = edited;
    const older = { ...unsaid, id: DecisionId.generate(), at: "2026-12-17T01:40:00Z" };
    unwrap(await engagement.store.insert(DECISIONS_TABLE, older));
    const report = unwrap(await exportOf(engagement, true));
    expect(report.rows).toBe(3);
    expect(report.unjustified).toEqual(["ISM-9002"]);
    unwrap(await engagement.store.close());
  });

  test("the firm's house-style wording replaces the justification in matrix and report", async () => {
    const engagement = await decidedEngagement();
    const wording = "ISM-9002 is not implemented: Synthetic house-style reason.";
    const justifications: ExportInput["justifications"] = [
      { ismId: "ISM-9002", outcome: "Not implemented", wording, template: "firm", missing: [] },
      {
        ismId: "ISM-9007",
        outcome: "Not assessed",
        wording: "Wrong outcome for ISM-9007.",
        template: "firm",
        missing: [],
      },
    ];
    unwrap(await exportOf(engagement, true, undefined, { justifications }));
    const stored = unwrap(await engagement.store.readExports());
    const text = (name: ExportName) =>
      new TextDecoder().decode(stored.find((each) => each.name === name)?.bytes);
    for (const name of ["controls-matrix.csv", "report-draft.md"] as const) {
      expect(text(name)).toContain("Synthetic house-style reason.");
      expect(text(name)).not.toContain("patches lag the policy");
      expect(text(name)).not.toContain("Wrong outcome");
    }
    unwrap(await engagement.store.close());
  });

  test("a sealed pack holds the matrix decrypted", async () => {
    const engagement = await decidedEngagement();
    unwrap(await exportOf(engagement, true));
    const stored = unwrap(await engagement.store.readExports());
    const root = unwrap(engagement.session.rootKey());
    const signer = unwrap(
      await openAuditSigningKey(root, engagement.engagementId, engagement.signingKey),
    );
    const out = join(await tempDataRoot(), "pack");
    const { store, log } = engagement;
    unwrap(await sealEngagement({ store, log, signer, clock, out }));
    for (const { name, bytes } of stored) {
      const packed = await Bun.file(join(out, "exports", name)).bytes();
      expect(Buffer.from(packed).equals(Buffer.from(bytes))).toBe(true);
    }
    unwrap(await store.close());
  });
});
