import { describe, expect, test } from "bun:test";
import { pressKey } from "#src/review/keys.ts";
import {
  decided,
  initialState,
  type KeyPress,
  type ReviewState,
  refused,
  resized,
  type Step,
  selectedItem,
} from "#src/review/state.ts";
import { decisionFor, itemFor, queueOf } from "./support.ts";

const key = (input: string, extra: Partial<KeyPress> = {}): KeyPress => ({ input, ...extra });
const ENTER = key("", { enter: true });
const ESC = key("", { escape: true });

/** Presses each key in turn, from `state`; returns the last step. */
function press(state: ReviewState, ...keys: (KeyPress | string)[]): Step {
  let step: Step = { state };
  for (const k of keys) step = pressKey(step.state, typeof k === "string" ? key(k) : k);
  return step;
}

const ids = (state: ReviewState) => state.visible.map((i) => state.items[i]?.control.ismId);

describe("moving through the list", () => {
  const start = initialState(queueOf(1500), 20);

  test("arrows, j/k, pages, Home/End and g/G move the cursor and the window", () => {
    expect(press(start, key("", { down: true })).state.cursor).toBe(1);
    expect(press(start, "j", "j", "k").state.cursor).toBe(1);
    expect(press(start, key("", { up: true })).state.cursor).toBe(0);
    const paged = press(start, key("", { pageDown: true })).state;
    expect(paged.cursor).toBe(19);
    expect(paged.top).toBe(0);
    expect(press(paged, key("", { pageDown: true })).state.top).toBe(19);
    const last = press(start, "G").state;
    expect([last.cursor, last.top]).toEqual([1499, 1480]);
    expect(press(last, key("", { end: true })).state.cursor).toBe(1499);
    expect(press(last, "g").state.cursor).toBe(0);
    expect(press(last, key("", { home: true }), key("", { pageUp: true })).state.cursor).toBe(0);
  });

  test("a resize keeps the cursor on screen", () => {
    const low = press(start, "G").state;
    const small = resized(low, 5);
    expect([small.cursor, small.top, small.height]).toEqual([1499, 1495, 5]);
    expect(resized(start, 0).height).toBe(1);
  });

  test("q quits, ? shows help and any key returns", () => {
    expect(press(start, "q").intent).toEqual({ kind: "quit" });
    const help = press(start, "?").state;
    expect(help.mode.kind).toBe("help");
    expect(press(help, "x").state.mode.kind).toBe("browse");
    expect(press(start, "z").state).toBe(start);
  });

  test("[ and ] scroll the evidence within its lines; moving resets it", () => {
    const scrolled = press(start, "]", "]", "]", "]").state;
    expect(scrolled.evidenceTop).toBe(2);
    expect(press(scrolled, "[").state.evidenceTop).toBe(1);
    expect(press(scrolled, "j").state.evidenceTop).toBe(0);
  });
});

describe("filters", () => {
  const items = [itemFor(1), itemFor(2, "needs-assessor"), itemFor(3), itemFor(4, "none")];
  const start = initialState(items, 10);

  test("f cycles the status filter and keeps the selected control when it still passes", () => {
    const on3 = press(start, "j", "j").state;
    const undecided = press(on3, "f").state;
    expect(undecided.filter.status).toBe("undecided");
    expect(selectedItem(undecided)?.control.ismId).toBe("ISM-0003");
    const needs = press(undecided, "f").state;
    expect(ids(needs)).toEqual(["ISM-0002", "ISM-0004"]);
    expect(needs.cursor).toBeLessThan(needs.visible.length);
  });

  test("o cycles the outcome filter; an empty list selects nothing", () => {
    const effective = press(start, "o").state;
    expect(effective.filter.outcome).toBe("Effective");
    expect(ids(effective)).toEqual(["ISM-0001", "ISM-0002", "ISM-0003"]);
    const ineffective = press(effective, "o").state;
    expect(ids(ineffective)).toEqual([]);
    expect(selectedItem(ineffective)).toBeUndefined();
    expect(press(ineffective, "a", "j").state.cursor).toBe(0);
  });
});

describe("decisions", () => {
  const items = [itemFor(1), itemFor(2, "none"), itemFor(3, "failed")];
  const start = initialState(items, 10);

  test("a asks to accept the selected proposal and waits", () => {
    const step = press(start, "a");
    expect(step.intent).toEqual({
      kind: "decide",
      request: { ismId: "ISM-0001", proposalId: items[0]?.proposal?.id, action: "accept" },
    });
    expect(step.state.mode.kind).toBe("saving");
    expect(press(step.state, "j").state).toBe(step.state);
  });

  test("nothing to accept, or to reject, says what to do instead", () => {
    expect(press(start, "j", "a").state.message).toContain("Press e");
    expect(press(start, "j", "a").intent).toBeUndefined();
    expect(press(start, "j", "r").state.message).toContain("Press e");
    expect(press(start, "j", "j", "a").state.message).toContain("Nothing to accept");
  });

  test("e picks an outcome by arrows or digit, then an optional reason", () => {
    const choosing = press(start, "e").state;
    expect(choosing.mode).toEqual({ kind: "outcome", action: "edit", choice: 0 });
    expect(press(choosing, key("", { up: true })).state.mode).toMatchObject({ choice: 6 });
    const typed = press(
      choosing,
      "2",
      ENTER,
      "S",
      "e",
      "e",
      " ",
      "x",
      key("", { backspace: true }),
      "n",
      "o",
      "t",
      "e",
    );
    expect(typed.state.mode).toMatchObject({
      kind: "reason",
      outcome: "Ineffective",
      text: "See note",
    });
    const saved = press(typed.state, ENTER);
    expect(saved.intent).toEqual({
      kind: "decide",
      request: {
        ismId: "ISM-0001",
        proposalId: items[0]?.proposal?.id,
        action: "edit",
        outcome: "Ineffective",
        reason: "See note",
      },
    });
    const bare = press(start, "j", "e", "j", ENTER, ENTER).intent;
    expect(bare).toEqual({
      kind: "decide",
      request: { ismId: "ISM-0002", proposalId: undefined, action: "edit", outcome: "Ineffective" },
    });
  });

  test("r needs a reason; Esc cancels at any step; controls typed become spaces", () => {
    const reasoning = press(start, "r", ENTER);
    expect(reasoning.state.mode).toMatchObject({
      kind: "reason",
      action: "reject",
      outcome: "Effective",
    });
    const empty = press(reasoning.state, " ", ENTER);
    expect(empty.intent).toBeUndefined();
    expect(empty.state.message).toContain("needs a reason");
    const done = press(empty.state, "\u001b[31mno\u0007", ENTER);
    expect(done.intent).toMatchObject({ request: { action: "reject", reason: "[31mno" } });
    expect(press(reasoning.state, ESC).state).toMatchObject({
      mode: { kind: "browse" },
      message: "Cancelled",
    });
    expect(press(start, "e", ESC).state.mode.kind).toBe("browse");
  });

  test("a recorded decision shows on its row and refilters; a refusal only says why", () => {
    const undecided = press(start, "f").state;
    const saving = press(undecided, "a").state;
    const decision = decisionFor(items[0] ?? itemFor(1));
    const after = decided(saving, decision);
    expect(after.mode.kind).toBe("browse");
    expect(after.message).toBe("ISM-0001: accepted, Effective");
    expect(after.items[0]?.decision).toBe(decision);
    expect(ids(after)).toEqual(["ISM-0002", "ISM-0003"]);
    expect(selectedItem(after)?.control.ismId).toBe("ISM-0002");
    const no = refused(saving, "The store said no");
    expect(no).toMatchObject({ mode: { kind: "browse" }, message: "The store said no" });
    expect(no.items).toBe(saving.items);
  });
});

describe("1,500 controls", () => {
  test("a key press costs the same at the end of the queue as at the start", () => {
    const items = queueOf(1500);
    let state = initialState(items, 40);
    const started = performance.now();
    for (let i = 0; i < 1500; i += 1) state = pressKey(state, key("j")).state;
    const perKey = (performance.now() - started) / 1500;
    expect(state.cursor).toBe(1499);
    expect(perKey).toBeLessThan(5);
    const filtered = performance.now();
    for (let i = 0; i < 20; i += 1) state = pressKey(state, key("f")).state;
    expect((performance.now() - filtered) / 20).toBeLessThan(20);
  });
});
