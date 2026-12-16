/**
 * A TOML writer for the few plain shapes `engagement.toml` holds: tables of strings, safe
 * integers and booleans, nested to any depth. Bun parses TOML (`Bun.TOML`) but cannot write it.
 * An unsupported value is a programmer error (TypeError), since the manifest schema allows none.
 */

export type TomlValue = string | number | boolean | TomlTable | undefined;
export interface TomlTable {
  readonly [key: string]: TomlValue;
}

const BARE_KEY = /^[A-Za-z0-9_-]+$/;

/**
 * A string as a TOML basic string. JSON's escapes are a subset of TOML's for well-formed text,
 * but JSON leaves DEL (U+007F) raw, and TOML requires it escaped, so it is escaped here too.
 */
function scalar(value: string | number | boolean): string {
  if (typeof value === "string") {
    if (!value.isWellFormed()) throw new TypeError("TOML text must be well-formed Unicode");
    return JSON.stringify(value).replaceAll("\u007f", "\\u007F");
  }
  if (typeof value === "number" && !Number.isSafeInteger(value)) {
    throw new TypeError("Only safe integers are written to TOML");
  }
  return String(value);
}

function key(name: string): string {
  if (!BARE_KEY.test(name)) throw new TypeError("TOML keys must be bare keys");
  return name;
}

/** The table's text: its own keys first, then each subtable under a dotted `[header]`. */
export function encodeToml(table: TomlTable): string {
  const lines: string[] = [];
  const emit = (current: TomlTable, path: readonly string[]) => {
    const subtables: [string, TomlTable][] = [];
    for (const [name, value] of Object.entries(current)) {
      if (value === undefined) continue;
      if (typeof value === "object") subtables.push([key(name), value]);
      else lines.push(`${key(name)} = ${scalar(value)}`);
    }
    for (const [name, value] of subtables) {
      const header = [...path, name];
      lines.push("", `[${header.join(".")}]`);
      emit(value, header);
    }
  };
  emit(table, []);
  return `${lines.join("\n")}\n`;
}
