import { TypeEnum } from "@kenjiuno/msgreader/lib/Reader";
import { burnTree, directoryEntries, type Node, unicode } from "./msg-builder.ts";

const CHILD = 0x4c;

const storage = (name: string, children: readonly Node[] = []): Node => ({
  name,
  type: TypeEnum.DIRECTORY,
  children,
});

const recipient = (i: number, data: Uint8Array): Node =>
  storage(`__recip_version1.0_#${i.toString(16).toUpperCase().padStart(8, "0")}`, [
    { name: "__substg1.0_3001001F", type: TypeEnum.DOCUMENT, data },
  ]);

/** Points the child link of every entry named in `from` at the child of the entry `to`. */
function shareChild(bytes: Uint8Array, from: readonly string[], to: string): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const [target] = directoryEntries(bytes, to);
  const child = view.getInt32((target as number) + CHILD, true);
  for (const name of from) {
    for (const at of directoryEntries(bytes, name)) view.setInt32(at + CHILD, child, true);
  }
  return bytes;
}

/**
 * A `.msg` with `copies` recipient storages that all point at the first one's subtree, which
 * holds one stream of `size` bytes: no sector is shared, but msgreader reads that stream through
 * every storage. With `embedded`, the storages sit inside an attached message, which msgreader
 * rebuilds by copying what each storage reaches.
 */
export function sharedSubtreeMsg(copies: number, size: number, embedded = false): Uint8Array {
  const big = new Uint8Array(size).fill(0x41);
  const recipients = Array.from({ length: copies }, (_, i) =>
    recipient(i, i === 0 ? big : new Uint8Array(Buffer.from("x", "utf16le"))),
  );
  const holder = embedded
    ? [
        storage("__attach_version1.0_#00000000", [
          unicode("3707", "inner.msg"),
          {
            name: "__substg1.0_37050003",
            type: TypeEnum.DOCUMENT,
            data: new Uint8Array([5, 0, 0, 0]),
          },
          storage("__substg1.0_3701000D", [unicode("0037", "inner"), ...recipients]),
        ]),
      ]
    : recipients;
  const bytes = burnTree({
    name: "Root Entry",
    type: TypeEnum.ROOT,
    children: [unicode("0037", "shared subtree"), ...holder],
  });
  const names = recipients.slice(1).map((node) => node.name);
  return shareChild(bytes, names, recipients[0]?.name as string);
}

/**
 * A `.msg` whose storages two to a level both point at the next level, `levels` deep: a few KB,
 * no shared sector, but msgreader builds the deepest level's hierarchy 2^levels times.
 */
export function doublingDirectoryMsg(levels: number): Uint8Array {
  let level: Node = storage(`S${levels}`);
  for (let i = levels - 1; i >= 0; i--) {
    level = storage(`S${i}`, [storage(`E${i}`, [level]), storage(`F${i}`, [storage(`G${i}`)])]);
  }
  const bytes = burnTree({
    name: "Root Entry",
    type: TypeEnum.ROOT,
    children: [unicode("0037", "doubling"), level],
  });
  for (let i = 0; i < levels; i++) shareChild(bytes, [`F${i}`], `E${i}`);
  return bytes;
}
