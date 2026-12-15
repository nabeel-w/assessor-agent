import { err, ParseOutput, type ParserPort, type Result } from "@aa/core";
import { SANDBOX_ERRORS } from "#src/errors.ts";
import {
  decodeRequest,
  encodeResponse,
  failureResponse,
  MAX_REQUEST_BYTES,
  successResponse,
  type WorkerResponse,
} from "#src/protocol.ts";
import { readCapped } from "#src/read-capped.ts";
import type { ParserRegistry } from "#src/registry.ts";
import { nextMacrotask } from "#src/stray-rejections.ts";

/** The worker's only contact with the outside: bytes in on stdin, bytes out on stdout. */
export interface WorkerIo {
  readonly stdin: ReadableStream<Uint8Array>;
  readonly writeStdout: (bytes: Uint8Array) => Promise<unknown>;
  /**
   * Whether a promise rejection has gone unhandled in this process so far, outside any parser's
   * own `failOnStrayRejection` scope (`watchStrayRejections` in the child). Read once, one
   * macrotask after the parser settled, because a rejection is reported only once the microtask
   * queue drains: one seen by then was left behind while the parse ran, even in its last tick,
   * so its result may be partial and the parse fails. "After the parse" means a later
   * macrotask, such as a timer; such a rejection cannot change a result already decided and is
   * ignored.
   */
  readonly strayRejectionSeen: () => boolean;
}

/**
 * The body of `aa __parse`: reads one request from stdin, runs the parser registered for its
 * media type, and writes one response to stdout. It opens no file and writes nothing else; any
 * failure, a throwing parser or a rejection nobody handled during the parse included, becomes a
 * closed failure code.
 */
export async function runParseWorker(registry: ParserRegistry, io: WorkerIo): Promise<void> {
  let response: WorkerResponse;
  try {
    response = await handleRequest(registry, io);
  } catch {
    response = failureResponse("parse_failed");
  }
  for (const part of encodeResponse(response)) await io.writeStdout(part);
}

async function handleRequest(registry: ParserRegistry, io: WorkerIo): Promise<WorkerResponse> {
  const raw = await readCapped(io.stdin, MAX_REQUEST_BYTES);
  const job = raw.ok ? decodeRequest(raw.bytes) : undefined;
  if (job === undefined) return failureResponse("bad_request");
  const parser = registry.get(job.mediaType);
  if (parser === undefined) return failureResponse("unsupported_media_type");

  const result = await runParser(parser, job.bytes, io.strayRejectionSeen);
  // A large parse leaves much garbage behind. Collect it now, so validating and encoding the
  // output reuse that memory instead of growing the child toward the memory watchdog.
  Bun.gc(true);
  if (!result.ok) {
    return failureResponse(
      result.error.code === "SECURITY_LIMIT_EXCEEDED" ? "limit_exceeded" : "parse_failed",
    );
  }
  const output = ParseOutput.safeParse(result.value);
  return output.success ? successResponse(output.data) : failureResponse("parse_failed");
}

async function runParser(
  parser: ParserPort,
  bytes: Uint8Array,
  strayRejectionSeen: () => boolean,
): Promise<Result<ParseOutput>> {
  let result: Result<ParseOutput>;
  try {
    result = await parser.parse(bytes);
  } catch {
    result = err(SANDBOX_ERRORS.parse_failed);
  }
  await nextMacrotask();
  return strayRejectionSeen() ? err(SANDBOX_ERRORS.parse_failed) : result;
}
