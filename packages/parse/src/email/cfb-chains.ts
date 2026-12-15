import { cfbHeaderFits } from "#src/email/cfb-header.ts";
import {
  type DirectoryEntry,
  directoryTree,
  ENTRY_TYPE,
  MAX_DIRECTORY_ENTRIES,
} from "#src/email/cfb-tree.ts";

/**
 * Whether a compound file's streams each own their sectors and its directory entries each have
 * one parent, read the way msgreader reads them (`Reader.js`), so the check and the reader agree
 * on every chain and link: `ok`; `shared` if two chains (streams, the directory, the mini stream
 * or the mini FAT) use one sector, a chain loops, or the directory tree reaches an entry twice;
 * `excess` if the directory holds more entries than its cap; `broken` if the header does not fit
 * the file (`cfbHeaderFits`), a chain leaves the file or is shorter than its stream, or a link
 * names no entry.
 */
export type CfbChains = "ok" | "shared" | "excess" | "broken";

const ENTRY_BYTES = 128;
const MINI_SECTOR_BYTES = 64;
/** msgreader's own cutoff between mini and regular streams; it does not read the header's. */
const MINI_CUTOFF = 0x1000;
const HEADER_DIFAT_SLOTS = 109;
const END_OF_CHAIN = -2;
const FREE = -1;

class Broken extends Error {}
class Shared extends Error {}
class Excess extends Error {}

/** One sector space (the file's sectors, or the mini stream's), with what is already claimed. */
class Sectors {
  readonly #claimed: Uint8Array;
  constructor(count: number) {
    this.#claimed = new Uint8Array(count);
  }
  /** Claims sector `at` for one chain: Shared if another chain has it, Broken if out of range. */
  claim(at: number): void {
    if (!Number.isInteger(at) || at < 0 || at >= this.#claimed.length) throw new Broken();
    if (this.#claimed[at] === 1) throw new Shared();
    this.#claimed[at] = 1;
  }
}

/** The compound file as msgreader sees it: its sector size, FAT and mini FAT sector lists. */
class Layout {
  readonly view: DataView;
  readonly sectorBytes: number;
  readonly perSector: number;
  readonly sectors: Sectors;
  readonly sectorCount: number;
  readonly fat: number[] = [];

  constructor(bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.sectorBytes = this.view.getUint8(30) === 12 ? 4096 : 512;
    this.perSector = this.sectorBytes / 4;
    this.sectorCount = Math.ceil((bytes.byteLength - this.sectorBytes) / this.sectorBytes);
    this.sectors = new Sectors(Math.max(0, this.sectorCount));
    this.readFat();
  }

  int(at: number): number {
    if (at < 0 || at + 4 > this.view.byteLength) throw new Broken();
    return this.view.getInt32(at, true);
  }

  /** The byte offset of slot `index` in sector `sector`, which must lie inside the file. */
  slot(sector: number, index: number): number {
    if (!Number.isInteger(sector) || sector < 0 || sector >= this.sectorCount) throw new Broken();
    return (sector + 1) * this.sectorBytes + 4 * index;
  }

  /** The FAT sector list: the header's slots, then the DIFAT chain (`xbatDataReader`). */
  readFat(): void {
    const total = this.int(0x2c);
    const inHeader = Math.min(total, HEADER_DIFAT_SLOTS);
    for (let i = 0; i < inHeader; i++) this.fat.push(this.int(0x4c + 4 * i));
    let remaining = total - inHeader;
    let next = this.int(0x44);
    for (let i = 0; i < this.int(0x48); i++) {
      const take = Math.min(remaining, this.perSector - 1);
      for (let j = 0; j < take; j++) {
        const sector = this.int(this.slot(next, j));
        if (sector === FREE || sector === END_OF_CHAIN) break;
        this.fat.push(sector);
      }
      remaining -= take;
      next = this.int(this.slot(next, this.perSector - 1));
      if (next === FREE || next === END_OF_CHAIN) break;
    }
  }

  /** The next sector after `sector` in the table whose sectors are `table` (`getNextBlockInner`). */
  next(sector: number, table: readonly number[]): number {
    const holder = table[Math.floor(sector / this.perSector)];
    if (holder === undefined) return END_OF_CHAIN;
    return this.int(this.slot(holder, sector % this.perSector));
  }

  /** Claims every sector of the chain from `start` to its end; returns how many it holds. */
  claimToEnd(start: number, table: readonly number[], space: Sectors): number {
    let count = 0;
    for (let at = start; at !== END_OF_CHAIN; at = this.next(at, table)) {
      space.claim(at);
      count += 1;
    }
    return count;
  }
}

/**
 * Every directory entry, from the directory chain (`propertyDataReader`), claiming its sectors;
 * `Excess` past `maxEntries`.
 */
function readEntries(layout: Layout, maxEntries: number): DirectoryEntry[] {
  const entries: DirectoryEntry[] = [];
  const perSector = layout.sectorBytes / ENTRY_BYTES;
  let sector = layout.int(0x30);
  while (sector !== END_OF_CHAIN) {
    layout.sectors.claim(sector);
    if (entries.length + perSector > maxEntries) throw new Excess();
    for (let i = 0; i < perSector; i++) {
      const at = layout.slot(sector, (i * ENTRY_BYTES) / 4);
      entries.push({
        type: layout.view.getUint8(at + 0x42),
        left: layout.int(at + 0x44),
        right: layout.int(at + 0x48),
        child: layout.int(at + 0x4c),
        start: layout.int(at + 0x74),
        size: layout.int(at + 0x78),
      });
    }
    sector = layout.next(sector, layout.fat);
  }
  return entries;
}

/** The mini FAT's sector list (`sbatDataReader`), each claimed: msgreader treats sector 0 as none. */
function readMiniFat(layout: Layout): number[] {
  const sectors: number[] = [];
  let at = layout.int(0x3c);
  for (let i = 0; i < layout.int(0x40) && at !== 0 && at !== END_OF_CHAIN; i++) {
    layout.sectors.claim(at);
    sectors.push(at);
    at = layout.next(at, layout.fat);
  }
  return sectors;
}

function checkChains(bytes: Uint8Array, maxEntries: number): void {
  const layout = new Layout(bytes);
  const entries = readEntries(layout, maxEntries);
  const root = entries[0];
  if (root?.type !== ENTRY_TYPE.root) throw new Broken();
  const tree = directoryTree(entries);
  if (tree === "shared") throw new Shared();
  if (tree === "broken") throw new Broken();
  const miniFat = readMiniFat(layout);
  const miniStream = layout.claimToEnd(root.start, layout.fat, layout.sectors);
  const mini = new Sectors((miniStream * layout.sectorBytes) / MINI_SECTOR_BYTES);
  for (const entry of entries) {
    if (entry.type !== ENTRY_TYPE.stream || entry.size === 0) continue;
    if (entry.size < 0) throw new Broken();
    if (entry.size < MINI_CUTOFF) {
      const count = layout.claimToEnd(entry.start, miniFat, mini);
      if (count * MINI_SECTOR_BYTES < entry.size) throw new Broken();
      continue;
    }
    let at = entry.start;
    for (let left = entry.size; left > 0; left -= layout.sectorBytes) {
      layout.sectors.claim(at);
      if (left > layout.sectorBytes) at = layout.next(at, layout.fat);
    }
  }
}

/**
 * Checks a compound file's layout before msgreader reads it: no two chains share a sector, and
 * the directory tree (`directoryTree`) reaches each entry through one link at most. msgreader
 * copies each stream it reads into a buffer of the stream's declared size, and rebuilds an
 * embedded message from every stream its storage reaches before the parse can count those bytes,
 * so many entries pointing at one 1 MiB chain, or many storages pointing at one subtree, would
 * make hundreds of MiB from a file of about 1 MB. Sharing sectors alone does not cover the
 * second: storages that share a subtree share no sector. With both checks, each stream is
 * reached once and owns its sectors, so one `getFileData` reads each byte of the file at most
 * once and rebuilding an attachment copies each of its streams once. Runs in time and memory
 * linear in the file: each step claims a new sector or visits a new entry. The header is checked
 * first (`cfbHeaderFits`), so the FAT list read from it is no longer than the file has sectors.
 * `maxEntries` caps the directory: `MAX_DIRECTORY_ENTRIES` unless a test sets a lower one.
 */
export function cfbChains(bytes: Uint8Array, maxEntries = MAX_DIRECTORY_ENTRIES): CfbChains {
  if (!cfbHeaderFits(bytes)) return "broken";
  try {
    checkChains(bytes, maxEntries);
    return "ok";
  } catch (cause) {
    if (cause instanceof Shared) return "shared";
    if (cause instanceof Excess) return "excess";
    if (cause instanceof Broken || cause instanceof RangeError) return "broken";
    throw cause;
  }
}
