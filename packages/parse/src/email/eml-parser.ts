import { err, ok } from "@aa/core";
import PostalMime, { type Address, type Email } from "postal-mime";
import { htmlToText } from "#src/email/html-text.ts";
import { formatMailbox, messageSegments } from "#src/email/message-text.ts";
import { PARSE_ERRORS } from "#src/errors.ts";
import { claimedMediaType } from "#src/media-types.ts";
import type { ContainerParser } from "#src/tree/context.ts";

/** postal-mime's own caps, thrown with these codes, are limits like ours. */
const LIMIT_CODES = new Set([
  "EMAXNESTINGDEPTH",
  "EMAXHEADERSIZE",
  "EMAXPARTCOUNT",
  "EMAXFORWARDEDADDRESSES",
]);

const isLimitError = (cause: unknown) =>
  typeof cause === "object" &&
  cause !== null &&
  LIMIT_CODES.has(String((cause as { code?: unknown }).code));

const formatAddress = (address: Address): string =>
  address.group === undefined
    ? formatMailbox(address.name, address.address)
    : `${address.name}: ${address.group.map(formatAddress).join(", ")};`;

const formatAddresses = (addresses: Address | readonly Address[] | undefined) =>
  addresses === undefined ? undefined : [addresses].flat().map(formatAddress).join(", ");

const toBytes = (content: ArrayBuffer | Uint8Array | string) =>
  typeof content === "string" ? new TextEncoder().encode(content) : new Uint8Array(content);

/**
 * The `.eml` container (postal-mime): the headers and body as text, where an HTML-only body is
 * converted by string rules, never rendered; each attachment, forwarded messages included, as
 * a file inside. Attachment bytes count toward the tree's uncompressed total.
 */
export const parseEml: ContainerParser = async (bytes, ctx) => {
  let email: Email;
  try {
    email = await PostalMime.parse(bytes, {
      attachmentEncoding: "arraybuffer",
      forceRfc822Attachments: true,
      maxPartCount: ctx.budget.limits.maxEntries,
    });
  } catch (cause) {
    return err(isLimitError(cause) ? PARSE_ERRORS.limit : PARSE_ERRORS.unreadable);
  }
  const segments = messageSegments({
    from: formatAddresses(email.from),
    to: formatAddresses(email.to),
    cc: formatAddresses(email.cc),
    date: email.date,
    subject: email.subject,
    body: email.text ?? (email.html === undefined ? "" : await htmlToText(email.html)),
  });
  for (const [i, attachment] of email.attachments.entries()) {
    const content = toBytes(attachment.content);
    if (!ctx.budget.takeBytes(content.byteLength)) return err(PARSE_ERRORS.limit);
    const added = await ctx.addChild({
      name: attachment.filename ?? `attachment-${i + 1}`,
      bytes: content,
      declaredMediaType: claimedMediaType(attachment.filename, attachment.mimeType),
    });
    if (!added.ok) return added;
  }
  return ok(segments);
};
