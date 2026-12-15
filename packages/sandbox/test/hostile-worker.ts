/**
 * Stand-in parse workers for the sandbox tests, started as `bun hostile-worker.ts <mode>`.
 * "honest" runs the real worker loop with a test parser; every other mode misbehaves in one way
 * a compromised or broken parser child could. All data is synthetic.
 */
import { ok, type ParserPort } from "@aa/core";
import { encodeFrame, framePrefix } from "#src/framing.ts";
import { encodeResponse, successResponse } from "#src/protocol.ts";
import { createParserRegistry } from "#src/registry.ts";
import { runParseWorker } from "#src/worker.ts";

const MiB = 1024 * 1024;
const encoder = new TextEncoder();
const write = (bytes: Uint8Array) => Bun.write(Bun.stdout, bytes);
const writeJsonFrame = (value: unknown) =>
  write(encodeFrame(encoder.encode(JSON.stringify(value))));
const textResponse = (text: string) =>
  encodeResponse(successResponse({ mediaType: "text/plain", segments: [{ text }] }));
const hang = () => setInterval(() => undefined, 1_000);

const echoParser: ParserPort = {
  mediaType: "text/plain",
  parse: async (bytes) =>
    ok({ mediaType: "text/plain", segments: [{ text: new TextDecoder().decode(bytes) }] }),
};

const modes: Record<string, () => unknown> = {
  honest: () =>
    runParseWorker(createParserRegistry([echoParser]), {
      stdin: Bun.stdin.stream(),
      writeStdout: write,
    }),
  env: () => write(textResponse(JSON.stringify(Object.keys(process.env).sort()))),
  hang,
  busy: () => {
    for (;;) {
      // Spins without yielding, so only a kill from outside can stop it.
    }
  },
  flood: async () => {
    const chunk = new Uint8Array(MiB).fill(0x41);
    const writer = Bun.stdout.writer();
    for (;;) {
      writer.write(chunk);
      await writer.flush();
    }
  },
  alloc: () => {
    const hold: Uint8Array[] = [];
    for (let i = 0; i < 16; i += 1) hold.push(new Uint8Array(64 * MiB).fill(i + 1));
    (globalThis as { hold?: unknown }).hold = hold;
    hang();
  },
  crash: () => process.exit(70),
  throw: () => {
    throw new Error("synthetic crash");
  },
  "exit-early": () => process.exit(0),
  "valid-then-fail": async () => {
    await write(textResponse("ok"));
    process.exit(3);
  },
  "valid-then-hang": async () => {
    await write(textResponse("ok"));
    hang();
  },
  garbage: () => write(encoder.encode("this is not a frame\n")),
  "not-utf8": () => write(encodeFrame(new Uint8Array([0xff, 0xfe, 0xfd]))),
  "not-json": () => write(encodeFrame(encoder.encode("{not json"))),
  "bad-schema": () =>
    writeJsonFrame({ v: 1, ok: true, output: { mediaType: "text/plain", segments: "nope" } }),
  "extra-field": () =>
    writeJsonFrame({
      v: 1,
      ok: true,
      output: { mediaType: "text/plain", segments: [] },
      path: "/synthetic/evidence.txt",
    }),
  "free-text-failure": () => writeJsonFrame({ v: 1, ok: false, failure: "synthetic secret text" }),
  "wrong-version": () => writeJsonFrame({ v: 2, ok: false, failure: "parse_failed" }),
  "short-frame": () => write(new Uint8Array([...framePrefix(1_000), 1, 2, 3])),
  "huge-claim": () => write(new Uint8Array([0xff, 0xff, 0xff, 0xff, 1, 2, 3])),
  trailing: () => write(new Uint8Array([...textResponse("ok"), 0x00])),
  "two-frames": () => write(new Uint8Array([...textResponse("a"), ...textResponse("b")])),
};

const mode = modes[process.argv[2] ?? ""];
if (mode === undefined) process.exit(64);
await mode();
