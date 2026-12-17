import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { TERMINAL_UNSAFE_RUN, terminalText } from "#src/terminal-text.ts";

describe("terminalText", () => {
  test("keeps line breaks and makes each unsafe character a space, one for one", () => {
    expect(terminalText("a\u001b[31mb\nc\td\u202Ee\r\n")).toBe("a [31mb\nc d e \n");
    expect(terminalText("x\u{E0001}y")).toBe("x  y");
    expect(terminalText("\uD800z")).toBe(" z");
  });

  test("keeps the length, so cited offsets still hold, and leaves nothing unsafe but line breaks", () => {
    fc.assert(
      fc.property(fc.string({ unit: "binary" }), (text) => {
        const safe = terminalText(text);
        expect(safe.length).toBe(text.length);
        const left = safe.replaceAll("\n", "").replaceAll(" ", "");
        expect(left.replace(TERMINAL_UNSAFE_RUN, "")).toBe(left);
      }),
    );
  });
});
