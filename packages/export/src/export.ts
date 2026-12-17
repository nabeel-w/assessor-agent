import { rm } from "node:fs/promises";
import { join } from "node:path";
import type { AuditLog } from "@aa/audit";
import type { IsmSource } from "@aa/controls";
import {
  aaError,
  type ClockPort,
  type ExportName,
  type ExportReport,
  err,
  ok,
  type Result,
} from "@aa/core";
import type { EngagementStore } from "@aa/store";
import { loadDecidedControls } from "#src/decided.ts";
import { makeNewFolder, writeNewFile } from "#src/files.ts";
import { controlsMatrixCsv, controlsMatrixXlsx } from "#src/matrix.ts";

/**
 * `aa export` (P6-T1, FR-32; BUILD-SPEC, Runtime rules): builds the controls matrix from the
 * assessors' decisions and stores it encrypted in the engagement's `exports/`, recorded as
 * `export.stored`; with `--out`, then writes every stored export in clear into a new folder the
 * assessor names, recorded as `export.written`. Nothing a human did not decide is exported
 * (principle P4): with any control in scope still undecided, the export is refused unless
 * `partial` asks for the decided rows alone, and those rows never show the undecided controls.
 */

export interface ExportInput {
  readonly store: EngagementStore;
  readonly log: AuditLog;
  readonly source: IsmSource;
  readonly clock: ClockPort;
  /** Export the decided rows even though some controls in scope have no decision yet. */
  readonly partial: boolean;
  /** A new folder for the files in clear; its parent must exist. Without it, nothing leaves. */
  readonly out?: string | undefined;
}

const NOTHING_DECIDED = aaError(
  "USER_CONFLICT",
  "No control in scope has an assessor decision yet: review the proposals first (aa review)",
);
const undecided = (count: number) =>
  aaError(
    "USER_CONFLICT",
    `Controls in scope with no assessor decision: ${count}. Review them first (aa review), or pass --partial to export only the decided controls`,
  );

/** Builds the matrix and stores it encrypted; the report, before any `--out`. */
async function storeMatrix(input: ExportInput): Promise<Result<ExportReport>> {
  const { store } = input;
  const decided = await loadDecidedControls(store, input.source);
  if (!decided.ok) return decided;
  const { rows, label } = decided.value;
  const pending = decided.value.undecided.length;
  if (rows.length === 0) return err(NOTHING_DECIDED);
  if (pending > 0 && !input.partial) return err(undecided(pending));
  const xlsx = await controlsMatrixXlsx(decided.value, input.clock.now());
  if (!xlsx.ok) return xlsx;
  const files: [ExportName, Uint8Array][] = [
    ["controls-matrix.csv", controlsMatrixCsv(decided.value)],
    ["controls-matrix.xlsx", xlsx.value],
  ];
  for (const [name, bytes] of files) {
    const stored = await store.writeExport(name, bytes);
    if (!stored.ok) return stored;
  }
  const names = files.map(([name]) => name);
  const audited = await input.log.append("assessor", {
    action: "export.stored",
    payload: { files: names, rows: rows.length, undecided: pending, label },
  });
  if (!audited.ok) return audited;
  return ok({
    engagementId: store.engagementId,
    ismVersion: decided.value.ismVersion,
    label,
    rows: rows.length,
    undecided: pending,
    partial: pending > 0,
    files: names,
    written: false,
  });
}

/**
 * Writes every stored export, decrypted, into `out`, made new, and records `export.written`. If
 * anything fails, the folder is removed again, so no copy in clear is left unaudited.
 */
export async function writeStoredExports(
  store: EngagementStore,
  log: AuditLog,
  out: string,
): Promise<Result<ExportName[]>> {
  const stored = await store.readExports();
  if (!stored.ok) return stored;
  const made = await makeNewFolder(out);
  if (!made.ok) return made;
  const written = await (async (): Promise<Result<ExportName[]>> => {
    for (const { name, bytes } of stored.value) {
      const one = await writeNewFile(join(out, name), bytes);
      if (!one.ok) return one;
    }
    const files = stored.value.map(({ name }) => name);
    if (files.length === 0) return ok(files);
    const audited = await log.append("assessor", { action: "export.written", payload: { files } });
    return audited.ok ? ok(files) : audited;
  })();
  if (!written.ok) await rm(out, { recursive: true, force: true }).catch(() => undefined);
  return written;
}

/** `aa export [--partial] [--out <folder>]`: stores the matrix, then writes it out if asked. */
export async function exportEngagement(input: ExportInput): Promise<Result<ExportReport>> {
  const report = await storeMatrix(input);
  if (!report.ok || input.out === undefined) return report;
  const written = await writeStoredExports(input.store, input.log, input.out);
  return written.ok ? ok({ ...report.value, written: true }) : written;
}
