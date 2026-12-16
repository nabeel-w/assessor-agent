import {
  type EntryStatus,
  err,
  type MediaType,
  ok,
  type ParsedEntry,
  type ParsedSegment,
  type Result,
} from "@aa/core";
import { PARSE_ERRORS } from "#src/errors.ts";
import type { LeafContext, LeafParser } from "#src/leaf.ts";
import { MEDIA, OCR_MEDIA_TYPES, ZIP_FAMILY } from "#src/media-types.ts";
import { type ResolvedType, resolveMediaType } from "#src/sniff.ts";
import type { ExpansionBudget } from "#src/tree/budget.ts";
import type { ChildFile, ContainerContext, ContainerParser } from "#src/tree/context.ts";
import { isSafeEntryName } from "#src/tree/entry-name.ts";
import { foreignParts } from "#src/zip/ooxml-parts.ts";
import { verifyZipContainer } from "#src/zip/verify.ts";

/** Everything one parse of one file shares, from the top file down to the deepest entry. */
export interface Walk {
  readonly budget: ExpansionBudget;
  readonly containers: ReadonlyMap<MediaType, ContainerParser>;
  readonly leaves: ReadonlyMap<MediaType, LeafParser>;
  /** Handed to every leaf parser, the same for the whole tree. */
  readonly leafContext: LeafContext;
}

/** One file after parsing: its type, its status, its own text and every file inside it. */
export interface ParsedFile extends ResolvedType {
  readonly status: Extract<EntryStatus, "parsed" | "unsupported" | "needs_ocr">;
  readonly segments: ParsedSegment[];
  readonly entries: ParsedEntry[];
}

/** Runs a parser step; a throw is an unreadable file, never an escape. */
async function guarded<T>(step: () => Promise<Result<T>>): Promise<Result<T>> {
  try {
    return await step();
  } catch {
    return err(PARSE_ERRORS.unreadable);
  }
}

/** True if the walk can open or parse files of this type. */
export const canParse = (walk: Walk) => (mediaType: MediaType) =>
  walk.containers.has(mediaType) || walk.leaves.has(mediaType);

/**
 * Runs a leaf parser. A zip-based document first passes the zip checks against the budget, its
 * entries outside the package folders are recorded unread through `ctx`, and the leaf is given
 * only the canonical copy the checks rebuilt, never the bytes it came in.
 */
async function parseLeaf(
  leaf: LeafParser,
  bytes: Uint8Array,
  walk: Walk,
  ctx: ContainerContext,
): Promise<Result<ParsedSegment[]>> {
  let input = bytes;
  if (ZIP_FAMILY.has(leaf.mediaType)) {
    const verified = verifyZipContainer(bytes, walk.budget);
    if (!verified.ok) return verified;
    for (const name of foreignParts(leaf.mediaType, verified.value.entries)) {
      const recorded = ctx.recordUnread(name, "unsupported");
      if (!recorded.ok) return recorded;
    }
    input = verified.value.bytes;
  }
  const output = await leaf.parse(input, walk.leafContext);
  return output.ok ? ok(output.value.segments) : output;
}

/**
 * Parses one file whose type is already resolved, at `path` inside the top file. A file no
 * parser reads is `unsupported`, or `needs_ocr` for an image when no OCR leaf is registered
 * (no OCR pack). A container
 * deeper than the nesting limit is a broken limit: the whole parse ends rather than skip it. A
 * zip-based document (DOCX, XLSX, PPTX) reaches its leaf parser only after every entry in it has
 * passed the zip walker's own checks, at any depth, and then only as the canonical copy; one with
 * entries outside its package folders holds files like a container, so at the nesting limit it
 * is a broken limit too.
 */
export async function parseResolved(
  bytes: Uint8Array,
  resolved: ResolvedType,
  walk: Walk,
  path: readonly string[],
): Promise<Result<ParsedFile>> {
  const container = walk.containers.get(resolved.mediaType);
  const leaf = walk.leaves.get(resolved.mediaType);
  if (container === undefined && leaf === undefined) {
    const status = OCR_MEDIA_TYPES.has(resolved.mediaType) ? "needs_ocr" : "unsupported";
    return ok({ ...resolved, status, segments: [], entries: [] });
  }
  const atDepthLimit = path.length >= walk.budget.limits.maxNestingDepth;
  if (container !== undefined && atDepthLimit) return err(PARSE_ERRORS.limit);
  const entries: ParsedEntry[] = [];
  const ctx = containerContext(walk, path, entries);
  const segments = await guarded(async () => {
    if (container !== undefined) return container(bytes, ctx);
    return parseLeaf(leaf as LeafParser, bytes, walk, atDepthLimit ? depthLimited(ctx) : ctx);
  });
  if (!segments.ok) return segments;
  return ok({ ...resolved, status: "parsed", segments: segments.value, entries });
}

/** `ctx` for a document at the nesting limit, where recording a file inside breaks the limit. */
const depthLimited = (ctx: ContainerContext): ContainerContext => ({
  ...ctx,
  recordUnread: () => err(PARSE_ERRORS.limit),
});

/** The context a container at `path` works through; what it records goes into `entries`. */
function containerContext(
  walk: Walk,
  path: readonly string[],
  entries: ParsedEntry[],
): ContainerContext {
  let ordinal = 0;
  const childPath = (name: string | undefined): [string[], boolean] => {
    ordinal += 1;
    const safe = isSafeEntryName(name);
    return [[...path, safe ? name : `entry-${ordinal}`], safe];
  };

  const recordUnread: ContainerContext["recordUnread"] = (name, status) => {
    if (!walk.budget.takeEntry()) return err(PARSE_ERRORS.limit);
    const [entryPath, safe] = childPath(name);
    entries.push({
      path: entryPath,
      status: safe ? status : "refused",
      mediaType: MEDIA.unknown,
      segments: [],
    });
    return ok(undefined);
  };

  const addChild = async (child: ChildFile): Promise<Result<void>> => {
    if (!isSafeEntryName(child.name)) return recordUnread(child.name, "refused");
    if (child.bytes.byteLength > walk.budget.limits.maxFileBytes || !walk.budget.takeEntry()) {
      return err(PARSE_ERRORS.limit);
    }
    const [entryPath] = childPath(child.name);
    const resolved = resolveMediaType(child.bytes, child.declaredMediaType, canParse(walk));
    const parsed = await parseResolved(child.bytes, resolved, walk, entryPath);
    const base = { path: entryPath, ...resolved, sizeBytes: child.bytes.byteLength };
    if (!parsed.ok) {
      if (parsed.error.code === PARSE_ERRORS.limit.code) return parsed;
      entries.push({ ...base, status: "failed", segments: [] });
      return ok(undefined);
    }
    entries.push({ ...base, status: parsed.value.status, segments: parsed.value.segments });
    entries.push(...parsed.value.entries);
    return ok(undefined);
  };

  return { budget: walk.budget, addChild, recordUnread };
}
