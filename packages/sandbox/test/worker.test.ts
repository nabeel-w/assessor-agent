import { describe, expect, test } from "bun:test";
import { aaError, err, ok, type ParserPort } from "@aa/core";
import { encodeFrame } from "#src/framing.ts";
import {
  decodeResponse,
  encodeRequest,
  failureResponse,
  type WorkerFailure,
  type WorkerResponse,
} from "#src/protocol.ts";
import { createParserRegistry } from "#src/registry.ts";
import { runParseWorker } from "#src/worker.ts";

const parser = (parse: ParserPort["parse"]): ParserPort => ({ mediaType: "text/plain", parse });

async function runWorker(
  parsers: ParserPort[],
  stdin: Blob,
  strayRejectionSeen = () => false,
): Promise<WorkerResponse | undefined> {
  const written: Uint8Array[] = [];
  await runParseWorker(createParserRegistry(parsers), {
    stdin: stdin.stream(),
    writeStdout: async (bytes) => written.push(bytes),
    strayRejectionSeen,
  });
  return decodeResponse(Buffer.concat(written));
}

const job = (mediaType = "text/plain") =>
  new Blob([...encodeRequest({ mediaType, bytes: new TextEncoder().encode("synthetic") })]);

describe("runParseWorker", () => {
  test("answers with the parser's output", async () => {
    const echo = parser(async () => ok({ mediaType: "text/plain", segments: [{ text: "x" }] }));
    expect(await runWorker([echo], job())).toEqual({
      v: 1,
      ok: true,
      output: { mediaType: "text/plain", segments: [{ text: "x" }] },
    });
  });

  const failures: [string, ParserPort[], Blob, WorkerFailure][] = [
    ["unknown media type", [], job("application/x-unknown"), "unsupported_media_type"],
    ["garbage on stdin", [], new Blob(["not a frame"]), "bad_request"],
    ["an empty stdin", [], new Blob([]), "bad_request"],
    [
      "a header that is not JSON",
      [],
      new Blob([encodeFrame(new TextEncoder().encode("{")), encodeFrame(new Uint8Array())]),
      "bad_request",
    ],
    [
      "a throwing parser",
      [
        parser(() => {
          throw new Error("synthetic");
        }),
      ],
      job(),
      "parse_failed",
    ],
    [
      "a parser error",
      [parser(async () => err(aaError("INTERNAL_PARSE_FAILED", "synthetic")))],
      job(),
      "parse_failed",
    ],
    [
      "a parser limit",
      [parser(async () => err(aaError("SECURITY_LIMIT_EXCEEDED", "synthetic")))],
      job(),
      "limit_exceeded",
    ],
    [
      "output that fails the schema",
      [parser(async () => ok({ mediaType: "text/plain", segments: [{ text: 1 }] } as never))],
      job(),
      "parse_failed",
    ],
    [
      "a parser that returns no result",
      [parser(async () => undefined as never)],
      job(),
      "parse_failed",
    ],
  ];
  for (const [name, parsers, stdin, failure] of failures) {
    test(`${name} gives ${failure}`, async () => {
      expect(await runWorker(parsers, stdin)).toEqual(failureResponse(failure));
    });
  }

  test("a stray rejection seen by the time the parser settles fails the parse", async () => {
    let seen = false;
    const echo = parser(async () => {
      seen = true;
      return ok({ mediaType: "text/plain", segments: [{ text: "partial" }] });
    });
    expect(await runWorker([echo], job(), () => seen)).toEqual(failureResponse("parse_failed"));
  });

  test("a stray rejection seen only after the parser settled leaves the result alone", async () => {
    let settled = false;
    const echo = parser(async () => ok({ mediaType: "text/plain", segments: [{ text: "x" }] }));
    const seenAfterSettling = () => {
      const seen = settled;
      settled = true;
      return seen;
    };
    expect((await runWorker([echo], job(), seenAfterSettling))?.ok).toBe(true);
  });

  test("a registry refuses two parsers for one media type", () => {
    const p = parser(async () => ok({ mediaType: "text/plain", segments: [] }));
    expect(() => createParserRegistry([p, p])).toThrow();
  });
});
