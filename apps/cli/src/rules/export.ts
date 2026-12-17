import { writeFile } from "node:fs/promises";
import { extname } from "node:path";
import { aaError, err, ok, type Result, type RulesExportFormat, type RulesTask } from "@aa/core";
import { type RuleOutput, toMarkdown, toXlsx } from "@aa/rules";
import { InvalidArgumentError } from "@commander-js/extra-typings";
import type { OpenEngagement } from "#src/engagement/session.ts";

/**
 * `--out <file>` of the rules commands: the Markdown or XLSX view of their output, written in
 * clear only where the assessor points it (BUILD-SPEC, Runtime rules), never over a file that is
 * there, readable by its owner only, and audited by format and count, never by path.
 */

/** Where an export goes, and the view its extension asks for. */
export interface ExportTarget {
  readonly path: string;
  readonly format: RulesExportFormat;
}

const FORMATS: Readonly<Record<string, RulesExportFormat>> = {
  ".md": "markdown",
  ".markdown": "markdown",
  ".xlsx": "xlsx",
};

/** Help text of every `--out <file>` option of the rules commands. */
export const OUT_HELP =
  "write the output's view to this new file: .md for Markdown, .xlsx for Excel";

/** Parses `--out <file>`: its format from its extension. */
export function parseOut(path: string): ExportTarget {
  const format = FORMATS[extname(path).toLowerCase()];
  if (format === undefined) throw new InvalidArgumentError("expected a .md or .xlsx file name");
  return { path, format };
}

const EXISTS = aaError("USER_CONFLICT", "--out: the file is already there; name a new file");
const writeFailed = (cause: unknown) =>
  aaError("INTERNAL_IO", "--out: the file could not be written", cause);

async function viewBytes(
  outputs: readonly RuleOutput[],
  format: RulesExportFormat,
): Promise<Result<string | Uint8Array>> {
  return format === "markdown" ? ok(toMarkdown(outputs)) : toXlsx(outputs);
}

/** Writes `outputs` to `target` and records `rules.exported`. */
export async function exportOutputs(
  opened: OpenEngagement,
  task: RulesTask,
  outputs: readonly RuleOutput[],
  target: ExportTarget,
): Promise<Result<RulesExportFormat>> {
  const bytes = await viewBytes(outputs, target.format);
  if (!bytes.ok) return bytes;
  try {
    await writeFile(target.path, bytes.value, { flag: "wx", mode: 0o600 });
  } catch (cause) {
    const exists = (cause as { code?: unknown } | null)?.code === "EEXIST";
    return err(exists ? EXISTS : writeFailed(cause));
  }
  const audited = await opened.log.append("assessor", {
    action: "rules.exported",
    payload: { task, format: target.format, outputs: outputs.length },
  });
  return audited.ok ? ok(target.format) : audited;
}
