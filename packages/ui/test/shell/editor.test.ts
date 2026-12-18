import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import {
  browse,
  cleanInput,
  type EditorState,
  EMPTY_EDITOR,
  EMPTY_HISTORY,
  editKey,
  editorOf,
  insert,
  MAX_HISTORY,
  remember,
} from "#src/shell/editor.ts";

const typed = (text: string): EditorState => insert(EMPTY_EDITOR, text);

describe("the input box editor", () => {
  test("types at the cursor and moves it", () => {
    const state = editKey(editKey(typed("helo"), { input: "", left: true }), { input: "l" });
    expect(state).toEqual({ text: "hello", cursor: 4 });
  });

  test("Backspace and Delete remove one character either side", () => {
    const start = { text: "abc", cursor: 1 };
    expect(editKey(start, { input: "", backspace: true })).toEqual({ text: "bc", cursor: 0 });
    expect(editKey(start, { input: "", delete: true })).toEqual({ text: "ac", cursor: 1 });
  });

  test("Ctrl-A, Ctrl-E, Home and End jump to the ends", () => {
    const middle = { text: "map the controls", cursor: 5 };
    expect(editKey(middle, { input: "a", ctrl: true }).cursor).toBe(0);
    expect(editKey(middle, { input: "e", ctrl: true }).cursor).toBe(16);
    expect(editKey(middle, { input: "", home: true }).cursor).toBe(0);
    expect(editKey(middle, { input: "", end: true }).cursor).toBe(16);
  });

  test("Ctrl-W and Alt-Backspace delete the word before the cursor", () => {
    const state = editorOf("search the policy");
    expect(editKey(state, { input: "w", ctrl: true })).toEqual({ text: "search the ", cursor: 11 });
    expect(editKey(state, { input: "", meta: true, backspace: true }).text).toBe("search the ");
  });

  test("Ctrl-U deletes to the start and Ctrl-K to the end", () => {
    const state = { text: "one two", cursor: 4 };
    expect(editKey(state, { input: "u", ctrl: true })).toEqual({ text: "two", cursor: 0 });
    expect(editKey(state, { input: "k", ctrl: true })).toEqual({ text: "one ", cursor: 4 });
  });

  test("Alt-B and Alt-F move a word at a time", () => {
    const state = editorOf("ask about mfa");
    const back = editKey(state, { input: "b", meta: true });
    expect(back.cursor).toBe(10);
    expect(editKey({ ...back, cursor: 0 }, { input: "f", meta: true }).cursor).toBe(3);
  });

  test("a surrogate pair is never split by a cursor move or a delete", () => {
    const state = editorOf("a😀");
    expect(editKey(state, { input: "", left: true }).cursor).toBe(1);
    expect(editKey(state, { input: "", backspace: true }).text).toBe("a");
  });

  test("pasted line breaks become spaces and control characters are dropped", () => {
    expect(cleanInput("one\r\ntwo\tthree\u0007\u009b")).toBe("one two three");
    expect(typed("line one\nline two").text).toBe("line one line two");
  });

  test("an unused key leaves the state as it was", () => {
    const state = editorOf("x");
    expect(editKey(state, { input: "z", meta: true })).toBe(state);
    expect(editKey(state, { input: "q", ctrl: true })).toBe(state);
  });

  test("any key sequence keeps the cursor inside the text and the text within its limit", () => {
    const key = fc.oneof(
      fc.string({ maxLength: 4 }).map((input) => ({ input })),
      fc.constantFrom(
        { input: "", left: true },
        { input: "", right: true },
        { input: "", home: true },
        { input: "", end: true },
        { input: "", backspace: true },
        { input: "", delete: true },
        { input: "w", ctrl: true },
        { input: "u", ctrl: true },
        { input: "k", ctrl: true },
        { input: "b", meta: true },
        { input: "f", meta: true },
      ),
    );
    fc.assert(
      fc.property(fc.array(key, { maxLength: 40 }), (keys) => {
        const end = keys.reduce((state, k) => editKey(state, k, 20), EMPTY_EDITOR);
        expect(end.cursor).toBeGreaterThanOrEqual(0);
        expect(end.cursor).toBeLessThanOrEqual(end.text.length);
        expect(end.text.length).toBeLessThanOrEqual(20);
        expect(end.text).toBe(cleanInput(end.text));
      }),
    );
  });
});

describe("the question history", () => {
  test("keeps lines once, newest last, and never a blank one", () => {
    const history = ["a", "a", "  ", "b"].reduce(remember, EMPTY_HISTORY);
    expect(history.lines).toEqual(["a", "b"]);
  });

  test("Up walks back and Down returns to the draft", () => {
    const history = ["first", "second"].reduce(remember, EMPTY_HISTORY);
    const up = browse(history, "draft", -1);
    expect(up?.text).toBe("second");
    const upAgain = up === null ? null : browse(up.history, up.text, -1);
    expect(upAgain?.text).toBe("first");
    expect(upAgain === null ? null : browse(upAgain.history, "first", -1)).toBeNull();
    const down = upAgain === null ? null : browse(upAgain.history, "first", 1);
    const back = down === null ? null : browse(down.history, down.text, 1);
    expect(back?.text).toBe("draft");
  });

  test("remembers at most MAX_HISTORY lines", () => {
    const lines = Array.from({ length: MAX_HISTORY + 5 }, (_, i) => `q${i}`);
    const history = lines.reduce(remember, EMPTY_HISTORY);
    expect(history.lines.length).toBe(MAX_HISTORY);
    expect(history.lines[0]).toBe("q5");
  });
});
