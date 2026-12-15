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

interface Node {
  readonly name: string;
  readonly type: TypeEnum;
  readonly data?: Uint8Array;
  readonly children?: readonly Node[];
}

const unicode = (tag: string, text: string): Node => ({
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
  return burn(
    flatten({
      name: "Root Entry",
      type: TypeEnum.ROOT,
      children: [
        ...fields.flatMap(([tag, text]) => (text === undefined ? [] : [unicode(tag, text)])),
        ...attachments,
      ],
    }),
  );
}
