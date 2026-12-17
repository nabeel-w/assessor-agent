import { readFile, stat } from "node:fs/promises";
import { extname } from "node:path";
import {
  aaError,
  err,
  MiB,
  ok,
  type Result,
  type RuleSettingName,
  RuleSettingValues,
} from "@aa/core";

/**
 * The files `aa rules set` reads a setting from: JSON, or TOML (whose top level is a table, so a
 * list is given as the one array in it, for example `[[documents]]`). Each is checked against the
 * setting's schema in `@aa/core` before the engagement is unlocked, and only ever stored sealed.
 */

/** Settings files are short lists and rule sets; anything larger is not one. */
const MAX_SETTINGS_FILE = MiB;

const unreadable = (option: string, cause?: unknown) =>
  aaError("USER_NOT_FOUND", `--${option}: the file could not be read`, cause);
const invalid = (option: string) =>
  aaError("USER_INVALID_ARGUMENT", `--${option}: the file is not a valid setting of that kind`);

/** `expectedDocuments` as its option: `expected-documents`. */
export const optionOf = (name: RuleSettingName): string =>
  name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

function parsed(text: string, path: string): unknown {
  const extension = extname(path).toLowerCase();
  if (extension === ".toml") return Bun.TOML.parse(text);
  if (extension === ".json") return JSON.parse(text);
  throw new TypeError("not a .json or .toml file");
}

/** A TOML table holding one array, for a setting that is a list: that array. */
function unwrapped(value: unknown): unknown {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return value;
  const entries = Object.values(value);
  return entries.length === 1 && Array.isArray(entries[0]) ? entries[0] : value;
}

/** The value of setting `name` in the file at `path`, checked against its schema. */
export async function readSetting(
  name: RuleSettingName,
  path: string,
): Promise<Result<RuleSettingValues[RuleSettingName]>> {
  const option = optionOf(name);
  let text: string;
  try {
    if ((await stat(path)).size > MAX_SETTINGS_FILE) return err(invalid(option));
    text = await readFile(path, "utf8");
  } catch (cause) {
    return err(unreadable(option, cause));
  }
  let value: unknown;
  try {
    value = parsed(text, path);
  } catch {
    return err(invalid(option));
  }
  const schema = RuleSettingValues.shape[name];
  const checked = schema.safeParse(value);
  const listed = checked.success ? checked : schema.safeParse(unwrapped(value));
  return listed.success && listed.data !== undefined ? ok(listed.data) : err(invalid(option));
}
