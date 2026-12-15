import { MEDIA } from "#src/media-types.ts";
import { buildMsg } from "./msg-builder.ts";
import { buildZip } from "./zip-builder.ts";

const encode = (text: string) => new TextEncoder().encode(text);

export const SAMPLE_TEXT = "Synthetic policy v2\nPasswords rotate every 90 days.\n";
/** What the text parser makes of `SAMPLE_TEXT`: one paragraph over its two lines. */
export const SAMPLE_TEXT_SEGMENT = { text: SAMPLE_TEXT.trimEnd(), lineStart: 1, lineEnd: 2 };

export const sampleEml = (attachment?: { name: string; type: string; bytes: Uint8Array }) =>
  encode(
    [
      "From: Synthetic Sender <sender@example.test>",
      "To: Assessor <assessor@example.test>, team@example.test",
      "Subject: =?UTF-8?B?U3ludGhldGljIGV2aWRlbmNl?=",
      "Date: Tue, 15 Dec 2026 09:00:00 +1000",
      "MIME-Version: 1.0",
      'Content-Type: multipart/mixed; boundary="b1"',
      "",
      "--b1",
      "Content-Type: text/plain; charset=utf-8",
      "",
      "Synthetic body line.",
      ...(attachment === undefined
        ? []
        : [
            "--b1",
            `Content-Type: ${attachment.type}`,
            `Content-Disposition: attachment; filename="${attachment.name}"`,
            "Content-Transfer-Encoding: base64",
            "",
            Buffer.from(attachment.bytes).toString("base64"),
          ]),
      "--b1--",
      "",
    ].join("\r\n"),
  );

export const sampleMsg = () =>
  buildMsg({
    subject: "Synthetic msg subject",
    body: "Synthetic msg body",
    senderName: "Synthetic Sender",
    senderEmail: "sender@example.test",
    attachments: [{ name: "note.txt", data: encode(SAMPLE_TEXT) }],
  });

const ooxml = (main: string) =>
  buildZip([
    { name: "[Content_Types].xml", data: "<Types/>" },
    { name: main, data: "<document/>" },
  ]);

/** One synthetic file per type the sniffer knows, with the extension that type uses. */
export const SAMPLES: readonly { mediaType: string; extension: string; bytes: Uint8Array }[] = [
  { mediaType: MEDIA.text, extension: "txt", bytes: encode(SAMPLE_TEXT) },
  { mediaType: MEDIA.eml, extension: "eml", bytes: sampleEml() },
  { mediaType: MEDIA.msg, extension: "msg", bytes: sampleMsg() },
  { mediaType: MEDIA.zip, extension: "zip", bytes: buildZip([{ name: "a.txt", data: "a" }]) },
  { mediaType: MEDIA.docx, extension: "docx", bytes: ooxml("word/document.xml") },
  { mediaType: MEDIA.xlsx, extension: "xlsx", bytes: ooxml("xl/workbook.xml") },
  { mediaType: MEDIA.pptx, extension: "pptx", bytes: ooxml("ppt/presentation.xml") },
  { mediaType: MEDIA.pdf, extension: "pdf", bytes: encode("%PDF-1.7\n%synthetic\n") },
  {
    mediaType: MEDIA.png,
    extension: "png",
    bytes: Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]),
  },
  { mediaType: MEDIA.jpeg, extension: "jpg", bytes: Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0]) },
  { mediaType: MEDIA.gif, extension: "gif", bytes: encode("GIF89a\x01\x00") },
  { mediaType: MEDIA.tiff, extension: "tif", bytes: Uint8Array.from([0x49, 0x49, 0x2a, 0, 8, 0]) },
];
