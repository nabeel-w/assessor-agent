import { describe, expect, test } from "bun:test";
import { unwrap } from "@aa/store/testing";
import { excerptOf } from "#src/excerpt.ts";
import { parseQuery } from "#src/query.ts";
import { matchText } from "#src/spans.ts";

const TEXT =
  "Multi-factor authentication (MFA) is enforced. See ISM-1173 for MFA on privileged accounts.";
const query = (input: string) => unwrap(parseQuery(input));
const quoted = (text: string, spans: readonly { start: number; end: number }[]) =>
  spans.map((span) => text.slice(span.start, span.end));

describe("matchText", () => {
  test("finds every term and phrase, as spans of the original text", () => {
    const found = matchText(TEXT, query('MFA "multi factor" ism-1173'), "all");
    expect(found.hit).toBe(true);
    expect(quoted(TEXT, found.spans)).toEqual(["Multi-factor", "MFA", "ISM-1173", "MFA"]);
  });

  test("needs a phrase's tokens together and in order", () => {
    expect(matchText(TEXT, query('"factor multi"'), "all").hit).toBe(false);
    expect(matchText(TEXT, query('"authentication enforced"'), "all")).toEqual({
      spans: [],
      hit: false,
    });
  });

  test("with `all` needs every term and phrase; with `any` one", () => {
    expect(matchText(TEXT, query("mfa firewall"), "all").hit).toBe(false);
    const any = matchText(TEXT, query("mfa firewall"), "any");
    expect(any.hit).toBe(true);
    expect(quoted(TEXT, any.spans)).toEqual(["MFA", "MFA"]);
  });

  test("merges spans that overlap", () => {
    const found = matchText(
      TEXT,
      query('"multi factor authentication" "authentication mfa"'),
      "all",
    );
    expect(quoted(TEXT, found.spans)).toEqual(["Multi-factor authentication (MFA"]);
  });
});

/** Right-to-left override: reorders a terminal line. */
const RLO = String.fromCodePoint(0x202e);

describe("excerptOf", () => {
  test("shows the text around a span on one safe line, marked where it was cut", () => {
    const text = `${"lead ".repeat(40)}the \u001b[31mfirewall${RLO} rule\nis here ${"tail ".repeat(40)}`;
    const start = text.indexOf("firewall");
    const excerpt = excerptOf(text, { start, end: start + 8 });
    expect(excerpt.startsWith("…")).toBe(true);
    expect(excerpt.endsWith("…")).toBe(true);
    expect(excerpt).toContain("the [31mfirewall rule is here");
    expect(excerpt).not.toMatch(/[\p{Cc}\p{Cf}]/u);
  });

  test("shows a short text whole, from its start when there is no span", () => {
    expect(excerptOf("  Short\ttext ", undefined)).toBe("Short text");
  });
});
