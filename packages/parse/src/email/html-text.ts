import PostalMime from "postal-mime";

/** Holds characters base64 never uses, so no body line can be read as the boundary. */
const BOUNDARY = "--aa_html_to_text--";

/**
 * Plain text from HTML, by string rules only: nothing is rendered, fetched or run. It reuses the
 * converter postal-mime applies when a message has a plain body for some parts and only HTML for
 * others: the HTML goes in as the base64 body of one part, beside an empty plain-text part, so
 * postal-mime renders the HTML part as text, and no character of the HTML can be read as a MIME
 * header or boundary.
 */
export async function htmlToText(html: string): Promise<string> {
  const message = [
    `Content-Type: multipart/mixed; boundary="${BOUNDARY}"`,
    "",
    `--${BOUNDARY}`,
    "Content-Type: text/html; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(html, "utf8").toString("base64"),
    `--${BOUNDARY}`,
    "Content-Type: text/plain; charset=utf-8",
    "",
    "",
    `--${BOUNDARY}--`,
    "",
  ].join("\r\n");
  return ((await PostalMime.parse(message)).text ?? "").trim();
}
