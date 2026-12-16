import { afterAll } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { AuditLog } from "@aa/audit";
import { auditedEngagement, unwrap } from "@aa/audit/testing";
import {
  type AuditActor,
  type AuditEvent,
  type Classification,
  type EvidenceFile,
  ok,
  type ParseOutput,
  type Result,
} from "@aa/core";
import { MAX_INPUT_BYTES, SANDBOX_ERRORS } from "@aa/sandbox";
import {
  CHUNKS_TABLE,
  ENGAGEMENT_TABLE,
  type EngagementStore,
  EVIDENCE_FILES_TABLE,
} from "@aa/store";
import { evidenceParser, type IngestInput, ingestEvidence } from "#src/index.ts";

/** Synthetic data only (guardrail 6). */

/** An audited engagement at `classification` with its own engagement row, ready to ingest into. */
export async function ingestEngagement(classification: Classification = "P") {
  const engagement = await auditedEngagement();
  unwrap(
    await engagement.store.insert(ENGAGEMENT_TABLE, {
      id: engagement.engagementId,
      name: "Synthetic Pty Ltd",
      classification,
      ismVersion: "2026.12",
      createdAt: "2026-12-15T01:02:03.456Z",
    }),
  );
  return engagement;
}

export type IngestEngagement = Awaited<ReturnType<typeof ingestEngagement>>;

/** A folder under the OS temp folder holding `files` (relative path → content), removed later. */
export async function evidenceFolder(
  files: Record<string, string | Uint8Array>,
  name = "evidence",
): Promise<string> {
  const parent = await mkdtemp(join(tmpdir(), "aa-ingest-test-"));
  afterAll(() => rm(parent, { recursive: true, force: true }));
  const root = join(parent, name);
  await mkdir(root);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return root;
}

const decoder = new TextDecoder();

/**
 * A stand-in for the sandbox: a file's text is its lines, one segment each. A file whose text
 * starts with `FAIL:<reason>` fails with that sandbox error, and one starting `OCR` is an image
 * that needs OCR. `calls` counts the files it was given. It takes files of up to `maxInputBytes`.
 */
export function textParser(maxInputBytes = MAX_INPUT_BYTES) {
  const calls: string[] = [];
  const parse = evidenceParser(async ({ bytes }): Promise<Result<ParseOutput>> => {
    const text = decoder.decode(bytes);
    calls.push(text);
    const failure = /^FAIL:(\w+)/.exec(text)?.[1];
    if (failure !== undefined) {
      return { ok: false, error: SANDBOX_ERRORS[failure as keyof typeof SANDBOX_ERRORS] };
    }
    if (text.startsWith("OCR"))
      return ok({ mediaType: "image/png", status: "needs_ocr", segments: [] });
    const segments = text
      .split("\n")
      .map((line, i) => ({ text: line, lineStart: i + 1, lineEnd: i + 1 }))
      .filter((segment) => segment.text !== "");
    return ok({ mediaType: "text/plain", segments });
  }, maxInputBytes);
  return { parse, calls };
}

/** Runs ingest into `engagement` with the stand-in parser unless another is given. */
export const ingest = (
  engagement: IngestEngagement,
  path: string,
  input: Partial<IngestInput> = {},
) =>
  ingestEvidence({
    store: engagement.store,
    log: engagement.log,
    path,
    parse: textParser().parse,
    ...input,
  });

/** The store with one method replaced. */
export const storeWith = (store: EngagementStore, name: keyof EngagementStore, value: unknown) =>
  new Proxy(store, { get: (target, key) => (key === name ? value : Reflect.get(target, key)) });

/** The stored evidence files, by stored path. */
export async function storedFiles(engagement: IngestEngagement) {
  const files = unwrap(await engagement.store.list(EVIDENCE_FILES_TABLE));
  return new Map(files.map((file) => [file.originalPath, file]));
}

/** The stored chunks of one file, in order of their text. */
export async function chunksOf(engagement: IngestEngagement, file: EvidenceFile) {
  const chunks = unwrap(await engagement.store.list(CHUNKS_TABLE));
  return chunks.filter((chunk) => chunk.fileId === file.id);
}

/** The decrypted bytes of a stored file's encrypted copy. */
export async function copyOf(engagement: IngestEngagement, file: EvidenceFile) {
  const pieces: Uint8Array[] = [];
  unwrap(await engagement.store.readEvidence(file, (piece) => void pieces.push(piece.slice())));
  return Buffer.concat(pieces);
}

/**
 * The engagement with its log wrapped to keep every event appended, as appended, so a test can
 * read what ingest recorded (`verified` checks the chain itself).
 */
export function recording(engagement: IngestEngagement) {
  const events: { actor: AuditActor; event: AuditEvent }[] = [];
  const log: AuditLog = {
    created: engagement.log.created,
    modelConfig: engagement.log.modelConfig,
    append: async (actor, event) => {
      const appended = await engagement.log.append(actor, event);
      if (appended.ok) events.push({ actor, event });
      return appended;
    },
  };
  return { engagement: { ...engagement, log }, events };
}
