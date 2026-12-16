import { join } from "node:path";
import { aaError, EvalLabels, err, ok, type Result } from "@aa/core";

/**
 * The labels of the evaluation pack live in one folder, one file per section of `EvalLabels`,
 * so that no file passes the 500-line limit and each section can be reviewed on its own.
 */
export const LABEL_FILES = {
  pack: "pack.json",
  files: "files.json",
  findings: "findings.json",
  controls: "controls.json",
  screening: "screening.json",
} as const satisfies Record<keyof EvalLabels, string>;

/**
 * JSON with one record to a line: arrays put each item on its own line, objects each key, so a
 * diff of the labels shows which records changed.
 */
function recordLines(value: unknown, indent: string): string {
  const inner = `${indent}  `;
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    return `[\n${value.map((item) => `${inner}${JSON.stringify(item)}`).join(",\n")}\n${indent}]`;
  }
  if (value !== null && typeof value === "object") {
    const keys = Object.entries(value).map(
      ([key, item]) => `${inner}${JSON.stringify(key)}: ${recordLines(item, inner)}`,
    );
    return `{\n${keys.join(",\n")}\n${indent}}`;
  }
  return JSON.stringify(value);
}

/** The text of each label file, by file name, as they are committed. */
export function labelFileTexts(labels: EvalLabels): Record<string, string> {
  return Object.fromEntries(
    Object.entries(LABEL_FILES).map(([section, file]) => [
      file,
      `${recordLines(labels[section as keyof EvalLabels], "")}\n`,
    ]),
  );
}

/** Reads the label files in `dir` and checks them against `EvalLabels`. */
export async function readLabels(dir: string): Promise<Result<EvalLabels>> {
  const sections: Record<string, unknown> = {};
  for (const [section, file] of Object.entries(LABEL_FILES)) {
    const handle = Bun.file(join(dir, file));
    if (!(await handle.exists())) {
      return err(aaError("USER_NOT_FOUND", "An evaluation label file is missing"));
    }
    try {
      sections[section] = JSON.parse(await handle.text());
    } catch (cause) {
      return err(aaError("USER_INVALID_ARGUMENT", "An evaluation label file is not JSON", cause));
    }
  }
  const parsed = EvalLabels.safeParse(sections);
  return parsed.success
    ? ok(parsed.data)
    : err(
        aaError(
          "USER_INVALID_ARGUMENT",
          "The evaluation labels do not match their schema",
          parsed.error,
        ),
      );
}
