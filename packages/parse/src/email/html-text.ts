import PostalMime from "postal-mime";

/** Holds characters base64 never uses, so no body line can be read as the boundary. */
const BOUNDARY = "--aa_html_to_text--";

/** Link targets that are no address to cite: a whole file in base64, or a script. */
const SCRIPT_OR_DATA_SCHEME = /^(?:data|javascript|vbscript):/i;

/**
 * Such a target as postal-mime writes it, ` (target) `, after a space or at the start of a line:
 * a last net under `dropScriptLinks`. Its target never holds space, and a `(data:` inside a real
 * address is not at a word's start, so the address stays whole.
 */
const SCRIPT_OR_DATA_TARGET = /(?<=^|\s)\((?:data|javascript|vbscript):\S*\) ?/gim;

/** An `href` attribute, double-quoted, single-quoted or bare, after a space or a slash. */
const HREF = /([\s/])href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;

/** The named character references that make a URL's controls or its colon. */
const NAMED_REFERENCES: Readonly<Record<string, string>> = { tab: "\t", newline: "\n", colon: ":" };

/** `value` with numeric references (`&#x09;`, `&#58`) and those named ones decoded. */
function decodeReferences(value: string): string {
  return value.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));?/gi, (whole, hex, decimal, name) => {
    if (name !== undefined) return NAMED_REFERENCES[name.toLowerCase()] ?? whole;
    const code = Number.parseInt(hex ?? decimal, hex === undefined ? 10 : 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

/**
 * True if a link target has a `data:`, `javascript:` or `vbscript:` scheme as a browser reads
 * it: character references decoded, leading and trailing controls and spaces stripped, and tabs
 * and line breaks anywhere removed (WHATWG URL parsing), so `da&#x09;ta:` is `data:`.
 */
function isScriptOrData(target: string): boolean {
  const url = decodeReferences(target)
    .replace(/^[\p{Cc} ]+|[\p{Cc} ]+$/gu, "")
    .replace(/[\t\n\r]/g, "");
  return SCRIPT_OR_DATA_SCHEME.test(url);
}

/** `html` with every `href` whose target is `data:`, `javascript:` or `vbscript:` removed. */
const dropScriptLinks = (html: string) =>
  html.replace(HREF, (whole, before: string, double, single, bare) =>
    isScriptOrData(double ?? single ?? bare ?? "") ? before : whole,
  );

/**
 * `html` without any `tag` element and what it holds, by string search only. Both searches only
 * move forward, so many unclosed openers cost one pass, not one pass each; an opener with no
 * closer drops the rest of the text.
 */
function dropElements(html: string, tag: string): string {
  const open = new RegExp(`<${tag}\\b`, "gi");
  const close = new RegExp(`</${tag}\\s*>`, "gi");
  let kept = "";
  let at = 0;
  for (let start = open.exec(html); start !== null; start = open.exec(html)) {
    kept += `${html.slice(at, start.index)} `;
    close.lastIndex = open.lastIndex;
    const end = close.exec(html);
    at = end === null ? html.length : end.index + end[0].length;
    open.lastIndex = at;
  }
  return kept + html.slice(at);
}

/**
 * Plain text from HTML, by string rules only: nothing is rendered, fetched or run. It reuses the
 * converter postal-mime applies when a message has a plain body for some parts and only HTML for
 * others: the HTML goes in as the base64 body of one part, beside an empty plain-text part, so
 * postal-mime renders the HTML part as text, and no character of the HTML can be read as a MIME
 * header or boundary. `<template>` elements, which are never shown, are dropped first, then
 * `data:`, `javascript:` and `vbscript:` link targets, as a browser would read their scheme. `<noscript>` text stays, because
 * mail clients run no scripts and so show it, and so does text hidden by CSS (`display:none`),
 * for the prompt-injection screen to judge.
 */
export async function htmlToText(html: string): Promise<string> {
  const message = [
    `Content-Type: multipart/mixed; boundary="${BOUNDARY}"`,
    "",
    `--${BOUNDARY}`,
    "Content-Type: text/html; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(dropScriptLinks(dropElements(html, "template")), "utf8").toString("base64"),
    `--${BOUNDARY}`,
    "Content-Type: text/plain; charset=utf-8",
    "",
    "",
    `--${BOUNDARY}--`,
    "",
  ].join("\r\n");
  const text = (await PostalMime.parse(message)).text ?? "";
  return text.replace(SCRIPT_OR_DATA_TARGET, "").trim();
}
