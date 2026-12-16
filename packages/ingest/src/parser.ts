import {
  type AaError,
  type MediaType,
  MiB,
  type ParseFailure,
  type ParseOutput,
  type Result,
} from "@aa/core";
import { type ParseJob, parseInSandbox, type SandboxOptions, sandboxFailureOf } from "@aa/sandbox";

/** Parses one file's bytes; in the product always `sandboxParser` (BUILD-SPEC, Parser isolation). */
export type EvidenceParser = (job: ParseJob) => Promise<Result<ParseOutput>>;

/** The media type a file name claims, or undefined (in the product, `mediaTypeForName`). */
export type MediaTypeClaim = (name: string) => MediaType | undefined;

/** What a file with no claim is sent as: no claim at all, so its bytes alone decide. */
export const NO_CLAIM: MediaType = "application/octet-stream";

/**
 * The most text one file may send back from the parse child. The sandbox's own cap is 256 MiB,
 * but the parent holds a reply several times over while it decodes, checks, chunks and seals it
 * (about 4 MB of memory for each MB of text, measured), on top of the 130 MB an unlock leaves
 * behind (Argon2id), so 32 MiB keeps one file's peak near 350 MB with its parse child, inside
 * ingest's 600 MB budget (principle P6; #86, #89). A file with more text fails with
 * `output_limit` and is recorded as failed; its encrypted copy is kept.
 */
export const INGEST_OUTPUT_BYTES = 32 * MiB;

/** The parser ingest uses: each file in its own sandbox child, with ingest's output cap. */
export function sandboxParser(options: SandboxOptions): EvidenceParser {
  const limits = { maxOutputBytes: INGEST_OUTPUT_BYTES, ...options.limits };
  return (job) => parseInSandbox(job, { ...options, limits });
}

/** The closed reason for a failed parse; an error the sandbox does not name is `unexpected`. */
export const failureOf = (error: AaError): ParseFailure => sandboxFailureOf(error) ?? "unexpected";
