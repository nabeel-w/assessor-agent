import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { formKey, formPaste, formState, formValues } from "#src/shell/form.ts";
import { fuzzyFilter, fuzzyMatch } from "#src/shell/fuzzy.ts";
import { resizedSelect, selected, selectKey, selectState } from "#src/shell/select.ts";
import type { FieldSpec } from "#src/shell/types.ts";

const TITLES = [
  "Requests: add a request",
  "Rules: show the settings",
  "Search the evidence",
  "Search memory",
];
const same = (text: string) => text;

describe("fuzzy matching", () => {
  test("every query character must appear in order, case aside", () => {
    expect(fuzzyMatch("SRCH", "Search the evidence")).not.toBeNull();
    expect(fuzzyMatch("hcraes", "Search")).toBeNull();
  });

  test("word starts rank first and shorter texts win ties", () => {
    expect(fuzzyFilter(TITLES, "ra", same)[0]).toBe("Requests: add a request");
    expect(fuzzyFilter(TITLES, "search", same).slice(0, 2)).toEqual([
      "Search memory",
      "Search the evidence",
    ]);
  });

  test("an empty query keeps every item in its own order", () => {
    expect(fuzzyFilter(TITLES, "  ", same)).toEqual(TITLES);
  });

  test("a match's positions point at the query's characters, in order", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 30 }), fc.string({ maxLength: 6 }), (text, query) => {
        const match = fuzzyMatch(query, text);
        if (match === null) return;
        const picked = match.positions.map((i) => text[i]?.toLowerCase()).join("");
        expect(picked).toBe(query.trim().toLowerCase().replaceAll(" ", ""));
        expect([...match.positions].sort((a, b) => a - b)).toEqual([...match.positions]);
      }),
    );
  });
});

describe("a filterable list", () => {
  test("starts on the initial item and moves with Up, Down and the page keys", () => {
    const list = selectState(TITLES, 2, (t) => t.startsWith("Search the"));
    expect(selected(list)).toBe("Search the evidence");
    const down = selectKey(list, { input: "", down: true }, same);
    expect(down.kind === "state" && selected(down.state)).toBe("Search memory");
    const up = selectKey(list, { input: "p", ctrl: true }, same);
    expect(up.kind === "state" && selected(up.state)).toBe("Rules: show the settings");
  });

  test("typing narrows it, Enter picks and Esc cancels", () => {
    const list = selectState(TITLES, 5);
    const typed = selectKey(list, { input: "mem" }, same);
    if (typed.kind !== "state") throw new Error("expected a state");
    expect(typed.state.visible).toEqual(["Search memory"]);
    expect(selectKey(typed.state, { input: "", enter: true }, same)).toEqual({
      kind: "pick",
      item: "Search memory",
    });
    expect(selectKey(list, { input: "", escape: true }, same).kind).toBe("cancel");
  });

  test("Enter with nothing left picks nothing", () => {
    const typed = selectKey(selectState(TITLES, 5), { input: "zzz" }, same);
    if (typed.kind !== "state") throw new Error("expected a state");
    expect(selectKey(typed.state, { input: "", enter: true }, same).kind).toBe("state");
  });

  test("the cursor stays in the window whatever keys and sizes come", () => {
    const key = fc.constantFrom(
      { input: "", up: true },
      { input: "", down: true },
      { input: "", pageUp: true },
      { input: "", pageDown: true },
      { input: "s" },
      { input: "", backspace: true },
    );
    fc.assert(
      fc.property(
        fc.array(key, { maxLength: 30 }),
        fc.integer({ min: 1, max: 6 }),
        (keys, height) => {
          let list = selectState(TITLES, height);
          for (const k of keys) {
            const step = selectKey(list, k, same);
            if (step.kind === "state") list = resizedSelect(step.state, height);
          }
          if (list.visible.length > 0) {
            expect(list.cursor).toBeGreaterThanOrEqual(list.top);
            expect(list.cursor).toBeLessThan(list.top + list.height);
            expect(list.cursor).toBeLessThan(list.visible.length);
          }
        },
      ),
    );
  });
});

const FIELDS: readonly FieldSpec[] = [
  { kind: "text", name: "path", label: "Path", required: true },
  {
    kind: "select",
    name: "class",
    label: "Class",
    choices: [
      { value: "NC", label: "NC" },
      { value: "OS", label: "OS" },
    ],
  },
  { kind: "toggle", name: "dry", label: "Dry run" },
];

describe("a form", () => {
  test("opens on the first empty required field, with defaults filled", () => {
    const form = formState(FIELDS);
    expect(form.focus).toBe(0);
    expect(formValues(form)).toEqual({ path: "", class: "NC", dry: false });
  });

  test("refuses to submit while a required field is empty, and says which", () => {
    const step = formKey(formState(FIELDS), { input: "", enter: true });
    expect(step.kind === "state" && step.state.error).toBe("Path is required");
  });

  test("Tab moves on, arrows change a choice, Space flips a toggle, Enter submits", () => {
    let form = formPaste(formState(FIELDS), "  ./evidence  ");
    for (const key of [
      { input: "", tab: true },
      { input: "", right: true },
      { input: "", tab: true },
      { input: " " },
    ]) {
      const step = formKey(form, key);
      if (step.kind !== "state") throw new Error("expected a state");
      form = step.state;
    }
    expect(formKey(form, { input: "", enter: true })).toEqual({
      kind: "submit",
      values: { path: "./evidence", class: "OS", dry: true },
    });
  });

  test("Shift-Tab goes back round to the last field; Esc cancels", () => {
    const step = formKey(formState(FIELDS, { path: "x" }), { input: "", tab: true, shift: true });
    expect(step.kind === "state" && step.state.focus).toBe(2);
    expect(formKey(formState(FIELDS), { input: "", escape: true }).kind).toBe("cancel");
  });

  test("words given after a slash command fill their field", () => {
    expect(formValues(formState(FIELDS, { path: "a.pdf" })).path).toBe("a.pdf");
  });
});
