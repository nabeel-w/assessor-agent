import { KiB, MediaType, ParseFailure, ParseOutput } from "@aa/core";
import { z } from "zod";
import { decodeFrames, FRAME_PREFIX_BYTES, framePrefix } from "#src/framing.ts";
import { MAX_INPUT_BYTES } from "#src/limits.ts";

/**
 * The parse sandbox protocol, version 1.
 * Parent to child (stdin): a frame holding the JSON request header, then a frame holding the
 * file's bytes. Child to parent (stdout): one frame holding the JSON response. No file path ever
 * crosses, and no free text comes back except the parsed segments: a failure is a closed code.
 */

const PROTOCOL_VERSION = 1;

/** Cap on the request header frame alone; a real header is under 100 bytes. */
const MAX_HEADER_BYTES = 4 * KiB;
/** The header, the file and both length prefixes. */
export const MAX_REQUEST_BYTES = MAX_INPUT_BYTES + MAX_HEADER_BYTES + 2 * FRAME_PREFIX_BYTES;

export const ParseRequestHeader = z.strictObject({
  v: z.literal(PROTOCOL_VERSION),
  mediaType: MediaType,
  sizeBytes: z.int().nonnegative().max(MAX_INPUT_BYTES),
});
export type ParseRequestHeader = z.infer<typeof ParseRequestHeader>;

/** Why the child could not return text. Fixed codes, so nothing from the file can come back. */
export const WorkerFailure = ParseFailure.extract([
  "bad_request",
  "unsupported_media_type",
  "parse_failed",
  "limit_exceeded",
]);
export type WorkerFailure = z.infer<typeof WorkerFailure>;

export const WorkerResponse = z.discriminatedUnion("ok", [
  z.strictObject({ v: z.literal(PROTOCOL_VERSION), ok: z.literal(true), output: ParseOutput }),
  z.strictObject({ v: z.literal(PROTOCOL_VERSION), ok: z.literal(false), failure: WorkerFailure }),
]);
export type WorkerResponse = z.infer<typeof WorkerResponse>;

export interface ParseJob {
  readonly mediaType: MediaType;
  readonly bytes: Uint8Array;
}

const encoder = new TextEncoder();

/** Parses one frame's bytes as strict UTF-8 JSON matching `schema`; never throws. */
function decodeJson<T>(bytes: Uint8Array, schema: z.ZodType<T>): T | undefined {
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    const parsed = schema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The child's stdin for one job, as the parts to write in order. The file's bytes are passed as
 * they are, never copied into a combined buffer.
 */
export function encodeRequest(job: ParseJob): readonly Uint8Array[] {
  const header: ParseRequestHeader = {
    v: PROTOCOL_VERSION,
    mediaType: job.mediaType,
    sizeBytes: job.bytes.byteLength,
  };
  const headerBytes = encoder.encode(JSON.stringify(header));
  return [
    framePrefix(headerBytes.byteLength),
    headerBytes,
    framePrefix(job.bytes.byteLength),
    job.bytes,
  ];
}

/** Decodes the child's whole stdin; undefined if anything about it is off. */
export function decodeRequest(buffer: Uint8Array): ParseJob | undefined {
  const frames = decodeFrames(buffer, 2);
  if (frames === undefined) return undefined;
  const [headerBytes, bytes] = frames as [Uint8Array, Uint8Array];
  if (headerBytes.byteLength > MAX_HEADER_BYTES) return undefined;
  const header = decodeJson(headerBytes, ParseRequestHeader);
  if (header === undefined || header.sizeBytes !== bytes.byteLength) return undefined;
  return { mediaType: header.mediaType, bytes };
}

/**
 * The child's stdout for one response, as the parts to write in order: the length prefix, then
 * the JSON. Like a request, the payload is never copied into a combined buffer, which on a large
 * parse would hold the whole reply twice.
 */
export function encodeResponse(response: WorkerResponse): readonly [Uint8Array, Uint8Array] {
  const payload = encoder.encode(JSON.stringify(response));
  return [framePrefix(payload.byteLength), payload];
}

export function failureResponse(failure: WorkerFailure): WorkerResponse {
  return { v: PROTOCOL_VERSION, ok: false, failure };
}

export function successResponse(output: ParseOutput): WorkerResponse {
  return { v: PROTOCOL_VERSION, ok: true, output };
}

/** Decodes the child's whole stdout: exactly one frame holding a valid response, or undefined. */
export function decodeResponse(buffer: Uint8Array): WorkerResponse | undefined {
  const frames = decodeFrames(buffer, 1);
  return frames === undefined ? undefined : decodeJson(frames[0] as Uint8Array, WorkerResponse);
}
