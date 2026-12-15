import MsgReaderModule from "@kenjiuno/msgreader";
import { burn } from "@kenjiuno/msgreader/lib/Burner";
import { TypeEnum } from "@kenjiuno/msgreader/lib/Reader";
import PostalMime from "postal-mime";
import { fromChecks, type SpikeItem } from "#src/result.ts";

/** Synthetic message: a Latin-1 quoted-printable body, a UTF-8 encoded-word subject, one attachment. */
const EML = [
  "From: Synthetic Sender <sender@example.test>",
  "To: assessor@example.test",
  "Subject: =?UTF-8?B?U3ludGhldGljIGV2aWRlbmNlIOKAkyBzcGlrZQ==?=",
  "MIME-Version: 1.0",
  'Content-Type: multipart/mixed; boundary="b1"',
  "",
  "--b1",
  "Content-Type: text/plain; charset=iso-8859-1",
  "Content-Transfer-Encoding: quoted-printable",
  "",
  "Caf=E9 policy v2",
  "--b1",
  'Content-Type: text/plain; name="note.txt"',
  'Content-Disposition: attachment; filename="note.txt"',
  "Content-Transfer-Encoding: base64",
  "",
  Buffer.from("attachment body").toString("base64"),
  "--b1--",
  "",
].join("\r\n");

export const emlItem: SpikeItem = {
  name: "eml-postal-mime",
  async run() {
    const email = await PostalMime.parse(EML);
    const attachment = email.attachments[0];
    const content = attachment ? Buffer.from(attachment.content as ArrayBuffer).toString() : "";
    return fromChecks(
      {
        "UTF-8 encoded-word subject": email.subject === "Synthetic evidence – spike",
        "iso-8859-1 quoted-printable body": email.text?.trim() === "Café policy v2",
        "attachment name": attachment?.filename === "note.txt",
        "attachment bytes": content === "attachment body",
      },
      "postal-mime parsed a synthetic multipart message",
    );
  },
};

/** MAPI string properties (PT_UNICODE) stored as `__substg1.0_<tag>001F` streams. */
const MSG_PROPERTIES = {
  "0037": "Synthetic msg subject",
  "1000": "Synthetic msg body",
  "0C1A": "Synthetic Sender",
} as const;

/** Builds a minimal .msg (a CFB file) in memory with the library's own CFB writer. */
function syntheticMsg(): DataView {
  const streams = Object.entries(MSG_PROPERTIES).map(([tag, text]) => {
    const bytes = new Uint8Array(Buffer.from(text, "utf16le"));
    return {
      name: `__substg1.0_${tag}001F`,
      type: TypeEnum.DOCUMENT,
      length: bytes.length,
      binaryProvider: () => bytes,
    };
  });
  const children = streams.map((_, i) => i + 1);
  const bytes = burn([
    { name: "Root Entry", type: TypeEnum.ROOT, length: 0, children },
    ...streams,
  ]);
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

export type MsgReaderClass = typeof MsgReaderModule;

/**
 * Workaround: msgreader is CommonJS with `exports.default`. Bun's runtime hands the default import
 * the class, but the bundler (`bun build`, ESM "node mode") hands it `module.exports`, so a plain
 * default import fails in a compiled binary. This accepts either shape.
 */
export function msgReaderClass(mod: MsgReaderClass | { default: MsgReaderClass }): MsgReaderClass {
  return typeof mod === "function" ? mod : mod.default;
}

export const msgItem: SpikeItem = {
  name: "msg-msgreader",
  async run() {
    const shape = typeof (MsgReaderModule as unknown) === "function" ? "class" : "module.exports";
    const MsgReader = msgReaderClass(MsgReaderModule);
    const data = new MsgReader(syntheticMsg()).getFileData();
    const outcome = fromChecks(
      {
        "no parse error": data.error === undefined,
        subject: data.subject === MSG_PROPERTIES["0037"],
        body: data.body === MSG_PROPERTIES["1000"],
        "sender name": data.senderName === MSG_PROPERTIES["0C1A"],
      },
      `msgreader parsed a synthetic CFB .msg; default import resolved to ${shape}`,
    );
    if (outcome.status === "pass" && shape !== "class") {
      return { status: "workaround", detail: `${outcome.detail}; needs msgReaderClass() interop` };
    }
    return outcome;
  },
};
