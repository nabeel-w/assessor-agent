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

/** The worker's only contact with the outside: bytes in on stdin, bytes out on stdout. */
export interface WorkerIo {
  readonly stdin: ReadableStream<Uint8Array>;
  readonly writeStdout: (bytes: Uint8Array) => Promise<unknown>;
}

/**
 * The body of `aa __parse`: reads one request from stdin, runs the parser registered for its
 * media type, and writes one response to stdout. It opens no file and writes nothing else; any
 * failure, a throwing parser included, becomes a closed failure code.
 */
export async function runParseWorker(registry: ParserRegistry, io: WorkerIo): Promise<void> {
  let response: WorkerResponse;
  try {
    response = await handleRequest(registry, io.stdin);
  } catch {
    response = failureResponse("parse_failed");
  }
  await io.writeStdout(encodeResponse(response));
}

async function handleRequest(
  registry: ParserRegistry,
  stdin: ReadableStream<Uint8Array>,
): Promise<WorkerResponse> {
  const raw = await readCapped(stdin, MAX_REQUEST_BYTES);
  const job = raw.ok ? decodeRequest(raw.bytes) : undefined;
  if (job === undefined) return failureResponse("bad_request");
  const parser = registry.get(job.mediaType);
  if (parser === undefined) return failureResponse("unsupported_media_type");

  const result = await runParser(parser, job.bytes);
  if (!result.ok) {
    return failureResponse(
      result.error.code === "SECURITY_LIMIT_EXCEEDED" ? "limit_exceeded" : "parse_failed",
    );
  }
  const output = ParseOutput.safeParse(result.value);
  return output.success ? successResponse(output.data) : failureResponse("parse_failed");
}

async function runParser(parser: ParserPort, bytes: Uint8Array): Promise<Result<ParseOutput>> {
  try {
    return await parser.parse(bytes);
  } catch {
    return err(SANDBOX_ERRORS.parse_failed);
  }
}
