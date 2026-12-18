import { aaError, err, type IsmId, ok, type Result } from "@aa/core";
import type { FieldSpec, FieldValues } from "@aa/ui";
import { InvalidArgumentError } from "@commander-js/extra-typings";
import { addIsmId } from "#src/options.ts";
import { textOf } from "#src/tui/action.ts";

/**
 * A form field read with the CLI's own option parser, so `aa rfi add --due` and the form's Due
 * field take and refuse the same values. Empty is undefined.
 */
export function parsedField<T>(
  values: FieldValues,
  name: string,
  label: string,
  parse: (value: string) => T,
): Result<T | undefined> {
  const value = textOf(values, name);
  if (value === "") return ok(undefined);
  try {
    return ok(parse(value));
  } catch (error) {
    if (!(error instanceof InvalidArgumentError)) throw error;
    return err(aaError("USER_INVALID_ARGUMENT", `${label}: ${error.message}`));
  }
}

/** A field that must have a value. */
export function requiredField<T>(
  values: FieldValues,
  name: string,
  label: string,
  parse: (value: string) => T,
): Result<T> {
  const parsed = parsedField(values, name, label, parse);
  if (!parsed.ok) return parsed;
  return parsed.value === undefined
    ? err(aaError("USER_INVALID_ARGUMENT", `${label}: give a value`))
    : ok(parsed.value);
}

/** ISM ids typed into one field, separated by commas or spaces: `--control` given once for each. */
export const parseControls = (value: string): IsmId[] =>
  value
    .split(/[\s,]+/)
    .filter((word) => word !== "")
    .reduce<IsmId[] | undefined>((ids, word) => addIsmId(word, ids), undefined) ?? [];

/** The text field every form that takes controls has. */
export const controlsField = (label: string, hint: string): FieldSpec => ({
  kind: "text",
  name: "controls",
  label,
  placeholder: "ISM-1234, ISM-1690",
  hint,
});

/** The field of a file the CLI writes: its extension picks the format. */
export const outField = (label: string, hint: string, required = false): FieldSpec => ({
  kind: "text",
  name: "out",
  label,
  hint,
  required,
});
