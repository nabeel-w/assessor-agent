import { err, ok, type Result } from "@aa/core";
import type { FieldsData } from "@kenjiuno/msgreader";
import { cfbChains } from "#src/email/cfb-chains.ts";
import { cfbHeaderFits } from "#src/email/cfb-header.ts";
import { htmlToText } from "#src/email/html-text.ts";
import { formatMailbox, messageSegments } from "#src/email/message-text.ts";
import { MsgReader } from "#src/email/msg-reader.ts";
import { PARSE_ERRORS } from "#src/errors.ts";
import { mediaTypeForName } from "#src/media-types.ts";
import type { ContainerParser } from "#src/tree/context.ts";

const recipients = (data: FieldsData, type: "to" | "cc") =>
  (data.recipients ?? [])
    .filter((recipient) => recipient.recipType === type)
    .map((recipient) => formatMailbox(recipient.name, recipient.email))
    .join(", ");

/** The plain body; failing that, the HTML body converted by string rules. */
async function bodyText(data: FieldsData): Promise<string> {
  if (data.body) return data.body;
  const html = data.bodyHtml ?? (data.html ? new TextDecoder().decode(data.html) : undefined);
  return html ? htmlToText(html) : "";
}

type Reader = InstanceType<typeof MsgReader>;

/**
 * The message, once its header fits the file, no two of its chains share a sector and no
 * directory entry has two parents: sharing, and a directory past its cap, is refused as a bomb
 * (a broken limit), before msgreader reads or rebuilds any stream.
 */
function readMessage(bytes: Uint8Array): Result<{ reader: Reader; data: FieldsData }> {
  if (!cfbHeaderFits(bytes)) return err(PARSE_ERRORS.unreadable);
  const chains = cfbChains(bytes);
  if (chains !== "ok")
    return err(chains === "broken" ? PARSE_ERRORS.unreadable : PARSE_ERRORS.limit);
  try {
    const reader = new MsgReader(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    const data = reader.getFileData();
    return data.error === undefined ? ok({ reader, data }) : err(PARSE_ERRORS.unreadable);
  } catch {
    return err(PARSE_ERRORS.unreadable);
  }
}

function readAttachment(reader: Reader, attachment: FieldsData) {
  try {
    return reader.getAttachment(attachment);
  } catch {
    return undefined;
  }
}

/**
 * The Outlook `.msg` container (@kenjiuno/msgreader): sender, recipients, date, subject and
 * body as text, and each attachment, embedded messages included, as a file inside. Attachment
 * bytes count toward the tree's uncompressed total; one that cannot be read is recorded as
 * failed.
 */
export const parseMsg: ContainerParser = async (bytes, ctx) => {
  const message = readMessage(bytes);
  if (!message.ok) return message;
  const { reader, data } = message.value;
  const segments = messageSegments({
    from: formatMailbox(data.senderName, data.senderEmail),
    to: recipients(data, "to"),
    cc: recipients(data, "cc"),
    date: data.messageDeliveryTime ?? data.clientSubmitTime,
    subject: data.subject,
    body: await bodyText(data),
  });
  for (const [i, attachment] of (data.attachments ?? []).entries()) {
    const file = readAttachment(reader, attachment);
    const name = file?.fileName || attachment.fileName || `attachment-${i + 1}`;
    if (file === undefined) {
      const recorded = ctx.recordUnread(name, "failed");
      if (!recorded.ok) return recorded;
      continue;
    }
    if (!ctx.budget.takeBytes(file.content.byteLength)) return err(PARSE_ERRORS.limit);
    const added = await ctx.addChild({
      name,
      bytes: file.content,
      declaredMediaType: mediaTypeForName(name),
    });
    if (!added.ok) return added;
  }
  return ok(segments);
};
