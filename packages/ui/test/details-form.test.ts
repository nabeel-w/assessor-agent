import { describe, expect, test } from "bun:test";
import { ControlDetailsId } from "@aa/core";
import { detailsPrompt } from "#src/review/details-form.ts";
import { pressKey } from "#src/review/keys.ts";
import {
  detailed,
  initialState,
  type KeyPress,
  type ReviewState,
  type Step,
} from "#src/review/state.ts";
import type { ReviewItem } from "#src/review/types.ts";
import { decisionFor, itemFor } from "./support.ts";

const key = (input: string, extra: Partial<KeyPress> = {}): KeyPress => ({ input, ...extra });
const ENTER = key("", { enter: true });
const ESC = key("", { escape: true });

function press(state: ReviewState, ...keys: (KeyPress | string)[]): Step {
  let step: Step = { state };
  for (const k of keys) step = pressKey(step.state, typeof k === "string" ? key(k) : k);
  return step;
}

/** Types `text` one character at a time, then Enter. */
const typed = (text: string): (KeyPress | string)[] => [...text, ENTER];

/** A control decided with `outcome`, so the form asks the steps that outcome needs. */
function decided(outcome: Parameters<typeof decisionFor>[1]): ReviewItem {
  const item = itemFor(1);
  return { ...item, decision: decisionFor(item, outcome) };
}

const formOf = (step: Step) => (step.state.mode.kind === "details" ? step.state.mode : undefined);

describe("the details form (#172, #173)", () => {
  test("d asks implementation, responsibility, provider and methods for an effective control", () => {
    const start = initialState([decided("Effective")], 20);
    const step = press(
      start,
      "d",
      ...typed("MFA on every VPN login"),
      "2",
      ENTER,
      ...typed("Synthetic Cloud"),
      "1",
      "3",
      "3",
      "2",
      ENTER,
    );
    expect(step.intent).toEqual({
      kind: "details",
      request: {
        ismId: "ISM-0001",
        implementation: "MFA on every VPN login",
        responsibility: "Provider",
        provider: "Synthetic Cloud",
        methods: ["Examine", "Interview"],
      },
    });
    expect(step.state.mode.kind).toBe("saving");
  });

  test("a control not implemented also asks the business decision, remediation and its date", () => {
    const start = initialState([decided("Not implemented")], 20);
    const atDate = press(
      start,
      "d",
      ENTER,
      "1",
      ENTER,
      ENTER,
      ...typed("Legacy app needs it"),
      ...typed("Replace the app"),
    );
    expect(formOf(atDate)?.step).toBe("remediationDue");
    const bad = press(atDate.state, ...typed("next year"));
    expect(bad.intent).toBeUndefined();
    expect(bad.state.message).toContain("YYYY-MM-DD");
    const backspaces = Array.from({ length: 9 }, () => key("", { backspace: true }));
    const done = press(bad.state, ...backspaces, ...typed("2027-06-30"));
    expect(done.intent).toEqual({
      kind: "details",
      request: {
        ismId: "ISM-0001",
        responsibility: "Organisation",
        methods: [],
        businessDecision: "Legacy app needs it",
        remediation: "Replace the app",
        remediationDue: "2027-06-30",
      },
    });
  });

  test("no visibility asks a remediation but no date; effective asks neither", () => {
    const blind = press(initialState([decided("No visibility")], 20), "d", ENTER, ENTER, ENTER);
    expect(formOf(blind)?.step).toBe("remediation");
    expect(press(blind.state, ENTER).intent?.kind).toBe("details");
    const fine = press(initialState([decided("Effective")], 20), "d", ENTER, ENTER, ENTER);
    expect(fine.intent?.kind).toBe("details");
  });

  test("starts from the current details; empty clears a field; the organisation names no provider", () => {
    const item: ReviewItem = {
      ...decided("Effective"),
      details: {
        id: ControlDetailsId.generate(),
        ismId: "ISM-0001",
        implementation: "Old words",
        responsibility: "Shared",
        provider: "Synthetic Cloud",
        methods: ["Test"],
        assessor: "Synthetic Assessor",
        at: "2026-12-19T01:00:00Z",
      },
    };
    const start = initialState([item], 20);
    const opened = press(start, "d");
    expect(formOf(opened)?.text).toBe("Old words");
    expect(detailsPrompt(formOf(opened) ?? never())).toEndWith("Old words_");
    const cleared = Array.from({ length: 9 }, () => key("", { backspace: true }));
    const step = press(opened.state, ...cleared, ENTER, "1", ENTER, ENTER);
    expect(step.intent).toEqual({
      kind: "details",
      request: { ismId: "ISM-0001", responsibility: "Organisation", methods: ["Test"] },
    });
  });

  test("Esc cancels at any step and nothing is asked to be recorded", () => {
    const start = initialState([decided("Effective")], 20);
    const step = press(start, "d", ...typed("Words"), ESC);
    expect(step.intent).toBeUndefined();
    expect(step.state.mode.kind).toBe("browse");
  });

  test("recorded details show on the control", () => {
    const start = initialState([decided("Effective")], 20);
    const details = {
      id: ControlDetailsId.generate(),
      ismId: "ISM-0001",
      methods: ["Examine" as const],
      assessor: "Synthetic Assessor",
      at: "2026-12-19T01:00:00Z",
    };
    const after = detailed(start, details);
    expect(after.items[0]?.details).toEqual(details);
    expect(after.message).toBe("ISM-0001: details recorded");
  });
});

function never(): never {
  throw new Error("the form is not open");
}
