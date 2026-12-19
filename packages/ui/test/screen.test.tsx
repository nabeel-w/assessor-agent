import { afterEach, describe, expect, test } from "bun:test";
import {
  aaError,
  type ControlDetails,
  ControlDetailsId,
  type Decision,
  err,
  ok,
  type Result,
} from "@aa/core";
import { type Instance, render } from "ink";
import { ReviewScreen } from "#src/review/ReviewScreen.tsx";
import { showReviewScreen } from "#src/review/show.tsx";
import type { DecisionRequest, DetailsRequest, ReviewItem } from "#src/review/types.ts";
import { decisionFor, ismIdOf, itemFor, queueOf } from "./support.ts";
import { type FakeTerminal, fakeTerminal, KEYS } from "./terminal.ts";

let app: Instance | undefined;
afterEach(() => {
  app?.unmount();
  app = undefined;
});

interface Shown {
  readonly terminal: FakeTerminal;
  readonly requests: DecisionRequest[];
  readonly details: DetailsRequest[];
}

/** The details the screen asked to record, as the CLI would store them. */
const storedDetails = (request: DetailsRequest): ControlDetails => ({
  ...request,
  id: ControlDetailsId.generate(),
  assessor: "Synthetic Assessor",
  at: "2026-12-19T01:00:00Z",
});

/** Draws the screen on a fake terminal, each frame written whole (Ink's debug mode). */
async function shown(
  items: readonly ReviewItem[],
  options: {
    color?: boolean;
    rows?: number;
    answer?: (r: DecisionRequest) => Result<Decision>;
  } = {},
): Promise<Shown> {
  const terminal = fakeTerminal(120, options.rows ?? 30);
  const requests: DecisionRequest[] = [];
  const answer =
    options.answer ??
    ((request: DecisionRequest) => {
      const item = items.find((i) => i.control.ismId === request.ismId) ?? itemFor(1);
      return ok(decisionFor(item, request.outcome ?? "Effective"));
    });
  const onDecide = async (request: DecisionRequest) => {
    requests.push(request);
    return answer(request);
  };
  const details: DetailsRequest[] = [];
  const onDetails = async (request: DetailsRequest) => {
    details.push(request);
    return ok(storedDetails(request));
  };
  const props = { title: "ENG-1", items, color: options.color ?? false, onDecide, onDetails };
  app = render(<ReviewScreen {...props} />, {
    stdin: terminal.stdin,
    stdout: terminal.stdout,
    debug: true,
    interactive: true,
    patchConsole: false,
    exitOnCtrlC: false,
  });
  await Bun.sleep(20);
  return { terminal, requests, details };
}

describe("the review screen", () => {
  test("renders only a window of a 1,500-control queue, and a key press stays fast", async () => {
    const { terminal } = await shown(queueOf(1500));
    const first = terminal.lastFrame();
    expect(first).toContain("aa review ENG-1");
    expect(first).toContain("1/1500 of 1500");
    expect(first).toContain(ismIdOf(1));
    expect(first).toContain(ismIdOf(27));
    expect(first).not.toContain(ismIdOf(28));
    expect(first).not.toContain(ismIdOf(1500));
    const rows = first.split("\n").filter((line) => /^[> ]ISM-\d{4}/.test(line));
    expect(rows).toHaveLength(27);

    const started = performance.now();
    for (let i = 0; i < 30; i += 1) await terminal.type(KEYS.down);
    const perKey = (performance.now() - started) / 30;
    const moved = terminal.lastFrame();
    expect(moved).toContain(`>${ismIdOf(31)}`);
    expect(moved).not.toContain(ismIdOf(4));
    expect(moved).toContain(ismIdOf(5));
    // Generous for a loaded CI runner; locally a key press takes a few milliseconds.
    expect(perKey).toBeLessThan(150);
    await terminal.type("G");
    expect(terminal.lastFrame()).toContain(`>${ismIdOf(1500)}`);
  });

  test("shows the proposal and the cited span, marked without colour", async () => {
    const { terminal } = await shown([itemFor(1)]);
    const frame = terminal.lastFrame();
    expect(frame).toContain("Proposal (proposed): Effective, evidence Good");
    expect(frame).toContain("Why: The synthetic policy says so.");
    expect(frame).toContain("-- policies/access.md");
    expect(frame).toContain("[[Access is reviewed]] every quarter.");
    expect(frame).not.toContain("\u001b[7m");
  });

  test("with colour the span is inverted instead of bracketed", async () => {
    const { terminal } = await shown([itemFor(1)], { color: true });
    expect(terminal.lastFrame()).not.toContain("[[Access");
  });

  test("an accept goes to onDecide and the row shows the decision", async () => {
    const { terminal, requests } = await shown([itemFor(1), itemFor(2)]);
    await terminal.type("a");
    await Bun.sleep(20);
    expect(requests).toEqual([
      expect.objectContaining({ ismId: "ISM-0001", action: "accept" }) as DecisionRequest,
    ]);
    const frame = terminal.lastFrame();
    expect(frame).toContain("ISM-0001: accepted, Effective");
    expect(frame).toMatch(/>ISM-0001 +accepted/);
    expect(frame).toContain("Decision: accepted, Effective, by Synthetic Assessor");
  });

  test("d records details through onDetails and the pane shows them (#172)", async () => {
    const { terminal, details } = await shown([itemFor(1)]);
    await terminal.type("d");
    expect(terminal.lastFrame()).toContain(
      "Implementation (Enter next, empty clears, Esc cancels)",
    );
    for (const c of "MFA") await terminal.type(c);
    await terminal.type(KEYS.enter);
    await terminal.type("1");
    await terminal.type(KEYS.enter);
    await terminal.type("1");
    await terminal.type(KEYS.enter);
    await Bun.sleep(20);
    expect(details).toEqual([
      {
        ismId: "ISM-0001",
        implementation: "MFA",
        responsibility: "Organisation",
        methods: ["Examine"],
      },
    ]);
    const frame = terminal.lastFrame();
    expect(frame).toContain("ISM-0001: details recorded");
    expect(frame).toContain("Details: MFA; responsibility Organisation; methods Examine");
  });

  test("a reject asks for an outcome and a reason, typed at the key line", async () => {
    const { terminal, requests } = await shown([itemFor(1)]);
    await terminal.type("r");
    expect(terminal.lastFrame()).toContain("reject outcome: [1 Effective]");
    await terminal.type("4");
    await terminal.type(KEYS.enter);
    for (const c of "Stale") await terminal.type(c);
    expect(terminal.lastFrame()).toContain(
      "Justification (required; Enter saves, Esc cancels): Stale_",
    );
    await terminal.type(KEYS.enter);
    await Bun.sleep(20);
    expect(requests[0]).toMatchObject({
      action: "reject",
      outcome: "Not assessed",
      reason: "Stale",
    });
  });

  test("a refused decision is reported and nothing changes", async () => {
    const answer = () => err(aaError("USER_INVALID_ARGUMENT", "Synthetic refusal"));
    const { terminal } = await shown([itemFor(1)], { answer });
    await terminal.type("a");
    await Bun.sleep(20);
    const frame = terminal.lastFrame();
    expect(frame).toContain("Synthetic refusal");
    expect(frame).toMatch(/>ISM-0001 +proposed/);
  });

  test("filters by status from the keyboard", async () => {
    const items = [itemFor(1), itemFor(2, "none")];
    const { terminal } = await shown(items);
    await terminal.type("f");
    await terminal.type("f");
    const frame = terminal.lastFrame();
    expect(frame).toContain("filter: needs-assessor");
    expect(frame).toContain("1/1 of 2");
    expect(frame).toContain("Proposal: none.");
  });
});

const noDetails = async (request: DetailsRequest) => ok(storedDetails(request));

test("showReviewScreen returns when the assessor presses q", async () => {
  const terminal = fakeTerminal();
  const onDecide = async () => ok(decisionFor(itemFor(1)));
  const done = showReviewScreen(
    { title: "ENG-1", items: [itemFor(1)], color: false, onDecide, onDetails: noDetails },
    terminal,
  );
  await Bun.sleep(20);
  terminal.stdin.write("q");
  await done;
  expect(terminal.output()).toContain("ISM-0001");
});

test("each key reports activity, and the screen closes when the engagement locks", async () => {
  const terminal = fakeTerminal();
  const locked = new AbortController();
  let keys = 0;
  const done = showReviewScreen(
    {
      title: "ENG-1",
      items: [itemFor(1), itemFor(2)],
      color: false,
      onDecide: async () => ok(decisionFor(itemFor(1))),
      onDetails: noDetails,
      onActivity: () => {
        keys += 1;
      },
      locked: locked.signal,
    },
    terminal,
  );
  await Bun.sleep(20);
  terminal.stdin.write("j");
  await Bun.sleep(20);
  expect(keys).toBe(1);
  locked.abort();
  await done;
});
