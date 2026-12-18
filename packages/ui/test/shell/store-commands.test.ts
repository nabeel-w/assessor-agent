import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { prepare, SHORTCUTS, slashMatches, submitted } from "#src/shell/commands.ts";
import { entryLines, viewLines, widthOf, wrapText } from "#src/shell/layout.ts";
import { createShellStore, MAX_ENTRIES } from "#src/shell/store.ts";
import type { ActionSpec } from "#src/shell/types.ts";

const SEARCH: ActionSpec = {
  id: "search",
  title: "Search the evidence",
  group: "Evidence",
  slash: "search",
  restField: "query",
  fields: [
    { kind: "text", name: "query", label: "Query", required: true },
    { kind: "toggle", name: "json", label: "JSON" },
  ],
};
const SEAL: ActionSpec = {
  id: "seal",
  title: "Seal the engagement",
  group: "Outputs",
  slash: "seal",
  fields: [],
};
const SETTINGS: ActionSpec = {
  id: "settings",
  title: "Settings",
  group: "App",
  slash: "settings",
  fields: [],
};
const ACTIONS = [SEARCH, SEAL, SETTINGS];

describe("slash commands", () => {
  test("plain text is a question; // escapes a leading slash", () => {
    expect(submitted("Is MFA on?", ACTIONS)).toEqual({ kind: "ask", text: "Is MFA on?" });
    expect(submitted("//etc/passwd?", ACTIONS)).toEqual({ kind: "ask", text: "/etc/passwd?" });
    expect(submitted("   ", ACTIONS)).toEqual({ kind: "nothing" });
  });

  test("/name with its words runs at once; without them its form opens", () => {
    expect(submitted("/search mfa policy", ACTIONS)).toEqual({
      kind: "run",
      action: SEARCH,
      values: { query: "mfa policy" },
    });
    expect(submitted("/search", ACTIONS)).toEqual({ kind: "form", action: SEARCH, values: {} });
    expect(submitted("/SEAL", ACTIONS)).toEqual({ kind: "run", action: SEAL, values: {} });
  });

  test("an unknown name is reported, not asked", () => {
    expect(submitted("/nope", ACTIONS)).toEqual({ kind: "unknown", name: "nope" });
  });

  test("the slash list puts prefix matches first and closes at the first space", () => {
    expect(slashMatches("/se", ACTIONS).map((a) => a.id)).toEqual(["search", "seal", "settings"]);
    expect(slashMatches("/sl", ACTIONS)[0]?.id).toBe("seal");
    expect(slashMatches("/search x", ACTIONS)).toEqual([]);
    expect(slashMatches("/", ACTIONS)).toHaveLength(3);
  });

  test("an action with no fields always runs", () => {
    expect(prepare(SEAL, "").kind).toBe("run");
  });

  test("the shortcuts point at the model picker, settings and review", () => {
    expect(SHORTCUTS).toEqual({ o: "models", s: "settings", r: "review" });
  });
});

describe("the store", () => {
  test("numbers entries, keeps the newest MAX_ENTRIES and clears them", () => {
    const store = createShellStore();
    for (let i = 0; i < MAX_ENTRIES + 3; i++)
      store.append({ kind: "notice", text: `n${i}`, tone: "info" });
    const { entries } = store.get();
    expect(entries).toHaveLength(MAX_ENTRIES);
    expect(entries[0]?.id).toBe(4);
    store.clear();
    expect(store.get().entries).toEqual([]);
  });

  test("shows one dialog at a time and answers them in order", async () => {
    const store = createShellStore();
    const first = store.ask({ kind: "confirm", title: "A", message: "a?" });
    const second = store.ask({ kind: "confirm", title: "B", message: "b?" });
    const shown = store.get().dialog;
    expect(shown?.title).toBe("A");
    store.answer(999, { ok: true, value: true });
    expect(store.get().dialog?.title).toBe("A");
    store.answer(shown?.id ?? 0, { ok: true, value: true });
    expect(await first).toEqual({ ok: true, value: true });
    expect(store.get().dialog?.title).toBe("B");
    store.cancelDialogs();
    expect(await second).toEqual({ ok: false });
    expect(store.get().dialog).toBeNull();
  });

  test("tells subscribers of each change until they unsubscribe", () => {
    const store = createShellStore();
    let calls = 0;
    const stop = store.subscribe(() => calls++);
    store.set({ placeholder: "x" });
    stop();
    store.set({ placeholder: "y" });
    expect(calls).toBe(1);
  });
});

describe("the conversation's layout", () => {
  test("no wrapped line is wider than the room, and no word is lost", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 120 }), fc.integer({ min: 1, max: 40 }), (text, width) => {
        const lines = wrapText(text, width);
        for (const line of lines) expect(widthOf(line)).toBeLessThanOrEqual(width);
        const squash = (s: string) => s.replace(/\s+/g, "");
        expect(squash(lines.join(""))).toBe(squash(text));
      }),
    );
  });

  test("an answer shows its numbered sources and who answered", () => {
    const lines = entryLines(
      {
        id: 1,
        kind: "answer",
        text: "Yes.",
        citations: [{ file: "mfa.pdf", quote: "MFA is enforced" }],
        by: "qwen · 2 spans",
      },
      60,
    ).map((line) => line.map((s) => s.text).join(""));
    expect(lines).toEqual([
      "◆ Yes.",
      "  Sources",
      "  [1] mfa.pdf",
      "      “MFA is enforced”",
      "  qwen · 2 spans",
      "",
    ]);
  });

  test("the view follows the newest lines and stops scrolling at the top", () => {
    const lines = Array.from({ length: 10 }, (_, i) => [{ text: `${i}` }]);
    expect(viewLines(lines, 3, 0).lines.map((l) => l[0]?.text)).toEqual(["7", "8", "9"]);
    const top = viewLines(lines, 3, 99);
    expect(top.scroll).toBe(7);
    expect(top.above).toBe(0);
  });
});
