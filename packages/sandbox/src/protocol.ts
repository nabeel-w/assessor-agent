import { MediaType, ParseOutput } from "@aa/core";
import { z } from "zod";
import { decodeFrames, encodeFrame, framePrefix } from "#src/framing.ts";
import { MAX_INPUT_BYTES } from "#src/limits.ts";

/**
 * The parse sandbox protocol, version 1.
 * Parent to child (stdin): a frame holding the JSON request header, then a frame holding the
 * file's bytes. Child to parent (stdout): one frame holding the JSON response. No file path ever
 * crosses, and no free text comes back except the parsed segments: a failure is a closed code.
 */

const PROTOCOL_VERSION = 1;

/** Room for the request header and both length prefixes on top of the file itself. */
const MAX_HEADER_BYTES = 64 * 1024;
export const MAX_REQUEST_BYTES = MAX_INPUT_BYTES + MAX_HEADER_BYTES;

export const ParseRequestHeader = z.strictObject({
  v: z.literal(PROTOCOL_VERSION),
  mediaType: MediaType,
  sizeBytes: z.int().nonnegative().max(MAX_INPUT_BYTES),
});
export type ParseRequestHeader = z.infer<typeof ParseRequestHeader>;

/** Why the child could not return text. Fixed codes, so nothing from the file can come back. */
export const WorkerFailure = z.enum([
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

/** The child's stdin for one job, as a Blob so the file's bytes are not copied into one buffer. */
export function encodeRequest(job: ParseJob): Blob {
  const header: ParseRequestHeader = {
    v: PROTOCOL_VERSION,
    mediaType: job.mediaType,
    sizeBytes: job.bytes.byteLength,
  };
  const headerBytes = encoder.encode(JSON.stringify(header));
  return new Blob([
    framePrefix(headerBytes.byteLength),
    headerBytes,
    framePrefix(job.bytes.byteLength),
    job.bytes,
  ]);
}

/** Decodes the child's whole stdin; undefined if anything about it is off. */
export function decodeRequest(buffer: Uint8Array): ParseJob | undefined {
  const frames = decodeFrames(buffer, 2);
  if (frames === undefined) return undefined;
  const [headerBytes, bytes] = frames as [Uint8Array, Uint8Array];
  const header = decodeJson(headerBytes, ParseRequestHeader);
  if (header === undefined || header.sizeBytes !== bytes.byteLength) return undefined;
  return { mediaType: header.mediaType, bytes };
}

export function encodeResponse(response: WorkerResponse): Uint8Array {
  return encodeFrame(encoder.encode(JSON.stringify(response)));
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
