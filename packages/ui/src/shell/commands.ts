import { fuzzyFilter } from "#src/shell/fuzzy.ts";
import type { ActionSpec, FieldValues } from "#src/shell/types.ts";

/**
 * Slash commands and shortcuts (P12): `/name rest` runs the action named `name`, the rest filling
 * its `restField`; an action whose required fields are still empty opens its form instead.
 */

/** The text of an action that the palette and the slash list match against. */
export const actionText = (action: ActionSpec): string =>
  [
    action.slash === undefined ? "" : `/${action.slash}`,
    action.title,
    action.group,
    action.keywords,
  ]
    .filter((part) => part !== undefined && part !== "")
    .join(" ");

/** The slash commands that match what is typed after `/` (before any space), best first. */
export function slashMatches(text: string, actions: readonly ActionSpec[]): ActionSpec[] {
  if (!text.startsWith("/") || /\s/.test(text)) return [];
  const typed = text.slice(1).toLowerCase();
  const slashed = actions.filter((action) => action.slash !== undefined);
  const prefix = slashed.filter((action) => action.slash?.startsWith(typed));
  const rest = fuzzyFilter(
    slashed.filter((action) => !prefix.includes(action)),
    typed,
    (action) => `${action.slash} ${action.title}`,
  );
  return typed === "" ? slashed : [...prefix, ...rest];
}

/** What a submitted line asks for. */
export type Submitted =
  | { readonly kind: "ask"; readonly text: string }
  | { readonly kind: "run"; readonly action: ActionSpec; readonly values: FieldValues }
  | { readonly kind: "form"; readonly action: ActionSpec; readonly values: FieldValues }
  | { readonly kind: "unknown"; readonly name: string }
  | { readonly kind: "nothing" };

/** Whether every required text field has a value. */
const complete = (action: ActionSpec, values: FieldValues): boolean =>
  action.fields.every(
    (field) =>
      field.kind !== "text" ||
      field.required !== true ||
      (typeof values[field.name] === "string" && values[field.name] !== ""),
  );

/**
 * What to do for `action` asked with `rest` (the words after a slash command, or none from the
 * palette): run it when nothing is missing, else open its form with what was given. An action
 * with fields and no words given opens its form, so its options can be set.
 */
export function prepare(action: ActionSpec, rest: string): Submitted {
  const values: Record<string, string> = {};
  if (rest !== "" && action.restField !== undefined) values[action.restField] = rest;
  if (action.fields.length === 0) return { kind: "run", action, values };
  if (rest !== "" && complete(action, values)) return { kind: "run", action, values };
  return { kind: "form", action, values };
}

/** A line typed in the input box: a question, a slash command, or nothing. */
export function submitted(line: string, actions: readonly ActionSpec[]): Submitted {
  const text = line.trim();
  if (text === "") return { kind: "nothing" };
  if (!text.startsWith("/") || text.startsWith("//")) {
    return { kind: "ask", text: text.startsWith("//") ? text.slice(1) : text };
  }
  const space = text.search(/\s/);
  const name = (space === -1 ? text.slice(1) : text.slice(1, space)).toLowerCase();
  const rest = space === -1 ? "" : text.slice(space).trim();
  const action = actions.find((a) => a.slash === name);
  return action === undefined ? { kind: "unknown", name } : prepare(action, rest);
}

/** The action a global shortcut runs, by the action ids the CLI gives them. */
export const SHORTCUTS: Readonly<Record<string, string>> = {
  o: "models",
  s: "settings",
  r: "review",
};
