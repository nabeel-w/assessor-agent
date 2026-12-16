import { burn } from "@kenjiuno/msgreader/lib/Burner";
import { TypeEnum } from "@kenjiuno/msgreader/lib/Reader";

/** A synthetic Outlook message: the parts the parser reads. */
export interface MsgSpec {
  readonly subject: string;
  readonly body?: string;
  readonly senderName?: string;
  readonly senderEmail?: string;
  readonly attachments?: readonly { readonly name: string; readonly data: Uint8Array }[];
}

/** One storage or stream of a compound file, with what it holds. */
export interface Node {
  readonly name: string;
  readonly type: TypeEnum;
  readonly data?: Uint8Array;
  readonly children?: readonly Node[];
}

export const unicode = (tag: string, text: string): Node => ({
  name: `__substg1.0_${tag}001F`,
  type: TypeEnum.DOCUMENT,
  data: new Uint8Array(Buffer.from(text, "utf16le")),
});

/** Flattens the tree into the entry list `burn` takes, children by index. */
function flatten(root: Node) {
  const entries: Parameters<typeof burn>[0] = [];
  const visit = (node: Node): number => {
    const index = entries.length;
    const data = node.data;
    entries.push({
      name: node.name,
      type: node.type,
      length: data?.byteLength ?? 0,
      ...(data === undefined ? {} : { binaryProvider: () => data }),
    });
    const children = (node.children ?? []).map(visit);
    if (children.length > 0) (entries[index] as { children?: number[] }).children = children;
    return index;
  };
  visit(root);
  return entries;
}

/** Writes a compound file with `root` as its root storage, with msgreader's own CFB writer. */
export const burnTree = (root: Node): Uint8Array => burn(flatten(root));

/** Builds a `.msg` (a compound file) in memory with msgreader's own CFB writer. */
export function buildMsg(spec: MsgSpec): Uint8Array {
  const fields: [string, string | undefined][] = [
    ["0037", spec.subject],
    ["1000", spec.body],
    ["0C1A", spec.senderName],
    ["0C1F", spec.senderEmail],
  ];
  const attachments = (spec.attachments ?? []).map(
    (attachment, i): Node => ({
      name: `__attach_version1.0_#${i.toString(16).toUpperCase().padStart(8, "0")}`,
      type: TypeEnum.DIRECTORY,
      children: [
        unicode("3707", attachment.name),
        { name: "__substg1.0_37010102", type: TypeEnum.DOCUMENT, data: attachment.data },
      ],
    }),
  );
  return burnTree({
    name: "Root Entry",
    type: TypeEnum.ROOT,
    children: [
      ...fields.flatMap(([tag, text]) => (text === undefined ? [] : [unicode(tag, text)])),
      ...attachments,
    ],
  });
}

/**
 * The byte offset of every directory entry of a compound file named `name`, found through the
 * header and FAT the way a reader finds them (512-byte sectors, as `burn` writes them).
 */
export function directoryEntries(bytes: Uint8Array, name: string): number[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const fatSector = (index: number) => view.getUint32(0x4c + 4 * index, true);
  const next = (sector: number) =>
    view.getInt32(512 + fatSector(Math.floor(sector / 128)) * 512 + (sector % 128) * 4, true);
  const found: number[] = [];
  for (let sector = view.getInt32(0x30, true); sector >= 0; sector = next(sector)) {
    for (let i = 0; i < 4; i++) {
      const at = 512 + sector * 512 + i * 128;
      const length = view.getUint16(at + 64, true);
      const entryName = Buffer.from(bytes.subarray(at, at + Math.max(0, length - 2))).toString(
        "utf16le",
      );
      if (entryName === name) found.push(at);
    }
  }
  return found;
}

/**
 * A `.msg` whose attachments' data streams all point at the first one's sectors: every attachment
 * reads as the first, so a small file holds many copies of one large stream.
 */
export function sharedChainMsg(copies: number, size: number): Uint8Array {
  const data = new Uint8Array(size).fill(0x41);
  const attachments = Array.from({ length: copies }, (_, i) => ({ name: `a${i}.bin`, data }));
  const bytes = buildMsg({ subject: "shared", attachments });
  const view = new DataView(bytes.buffer);
  const [first, ...rest] = directoryEntries(bytes, "__substg1.0_37010102");
  for (const at of rest)
    view.setUint32(at + 0x74, view.getUint32((first as number) + 0x74, true), true);
  return bytes;
}

/**
 * A `.msg` whose header claims 2^31 FAT sectors behind a DIFAT chain of one sector that names
 * itself as the next: a reader that trusts the header's counts walks that loop until it runs out
 * of memory.
 */
export function difatLoopMsg(): Uint8Array {
  const msg = buildMsg({ subject: "s", body: "b" });
  const loop = msg.byteLength / 512 - 1; // the sector appended below
  const bytes = new Uint8Array(msg.byteLength + 512);
  bytes.set(msg);
  const view = new DataView(bytes.buffer);
  view.setInt32(msg.byteLength + 127 * 4, loop, true); // every slot names sector 0; next: itself
  view.setUint32(0x2c, 0x7fffffff, true);
  view.setUint32(0x44, loop, true);
  view.setUint32(0x48, 0x7fffffff, true);
  return bytes;
}
