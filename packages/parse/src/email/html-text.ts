import PostalMime from "postal-mime";

/** Holds characters base64 never uses, so no body line can be read as the boundary. */
const BOUNDARY = "--aa_html_to_text--";

/**
 * The link targets postal-mime writes as ` (target) ` that are no address to cite: `data:` (a
 * whole file in base64), `javascript:` and `vbscript:`. postal-mime's target never holds space.
 */
const SCRIPT_OR_DATA_TARGET = / ?\((?:data|javascript|vbscript):\S*\)/gi;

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
 * header or boundary. `<template>` elements, which are never shown, are dropped first, and
 * `data:`, `javascript:` and `vbscript:` link targets after. `<noscript>` text stays, because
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
    Buffer.from(dropElements(html, "template"), "utf8").toString("base64"),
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
