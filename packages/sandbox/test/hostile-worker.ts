/**
 * Stand-in parse workers for the sandbox tests, started as `bun hostile-worker.ts <mode>`.
 * "honest" runs the real worker loop with a test parser; every other mode misbehaves in one way
 * a compromised or broken parser child could. All data is synthetic.
 */
import { closeSync } from "node:fs";
import { MiB, ok, type ParserPort } from "@aa/core";
import { encodeFrame, framePrefix } from "#src/framing.ts";
import { encodeResponse, successResponse } from "#src/protocol.ts";
import { createParserRegistry } from "#src/registry.ts";
import { watchStrayRejections } from "#src/stray-rejections.ts";
import { runParseWorker } from "#src/worker.ts";

const encoder = new TextEncoder();
const write = (bytes: Uint8Array) => Bun.write(Bun.stdout, bytes);
const writeJsonFrame = (value: unknown) =>
  write(encodeFrame(encoder.encode(JSON.stringify(value))));
const textResponse = (text: string) =>
  Buffer.concat(encodeResponse(successResponse({ mediaType: "text/plain", segments: [{ text }] })));
const hang = () => setInterval(() => undefined, 1_000);
const [, , modeName = "", kind = "", heartbeatPath = ""] = process.argv;

/**
 * A grandchild that outlives a plain kill of the worker: it holds the worker's stdout open, may
 * hold memory, and writes a rising count to `heartbeatPath` every 50 ms for 20 s, so a test can
 * tell whether it is still running.
 */
const heartbeat = () => {
  const hold = kind === "alloc" ? new Uint8Array(128 * MiB).fill(7) : undefined;
  (globalThis as { hold?: unknown }).hold = hold;
  let beats = 0;
  setInterval(() => {
    beats += 1;
    return Bun.write(heartbeatPath, String(beats));
  }, 50);
  setTimeout(() => process.exit(0), 20_000);
};

const echoParser: ParserPort = {
  mediaType: "text/plain",
  parse: async (bytes) =>
    ok({ mediaType: "text/plain", segments: [{ text: new TextDecoder().decode(bytes) }] }),
};

/**
 * The echo parser, but leaving a rejected promise nobody handles behind: while it still runs
 * (it rejects, then waits before resolving), in the very tick it resolves (it rejects, then
 * returns with no await in between, so the rejection is reported only after it settled), or
 * once it has resolved (on a later timer).
 */
const stray = () => Promise.reject(new Error("synthetic stray rejection"));
const strayDuring: ParserPort = {
  ...echoParser,
  parse: async (bytes) => {
    stray();
    await Bun.sleep(20);
    return echoParser.parse(bytes);
  },
};
const straySameTick: ParserPort = {
  ...echoParser,
  parse: (bytes) => {
    stray();
    return echoParser.parse(bytes);
  },
};
const strayAfter: ParserPort = {
  ...echoParser,
  parse: async (bytes) => {
    setTimeout(stray, 50);
    return echoParser.parse(bytes);
  },
};

/** The real worker loop, wired as `aa __parse` wires it, around one parser. */
const worker = (parser: ParserPort) => () =>
  runParseWorker(createParserRegistry([parser]), {
    stdin: Bun.stdin.stream(),
    writeStdout: write,
    strayRejectionSeen: watchStrayRejections(),
  });

const modes: Record<string, () => unknown> = {
  honest: worker(echoParser),
  "stray-during": worker(strayDuring),
  "stray-same-tick": worker(straySameTick),
  "stray-after": worker(strayAfter),
  env: () => write(textResponse(JSON.stringify(Object.keys(process.env).sort()))),
  hang,
  heartbeat,
  grandchild: () => {
    Bun.spawn([process.execPath, import.meta.path, "heartbeat", kind, heartbeatPath], {
      stdin: "ignore",
      stdout: "inherit",
      stderr: "ignore",
    });
    hang();
  },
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
  // Allocates until the OS refuses, then keeps what it got and hangs.
  "alloc-forever": () => {
    const hold: Uint8Array[] = [];
    (globalThis as { hold?: unknown }).hold = hold;
    for (let i = 0; i < 1_024; i += 1) hold.push(new Uint8Array(64 * MiB).fill(i + 1));
    hang();
  },
  // Closes its stdout at once, then keeps running.
  "close-stdout": () => {
    closeSync(1);
    hang();
  },
  crash: () => process.exit(70),
  // Writes the canary given as `kind` to stderr, then dies of an uncaught error carrying it,
  // which Bun prints (message and stack) to stderr as well (#119).
  "stderr-canary": () => {
    process.stderr.write(`${kind}\n`);
    throw new Error(kind);
  },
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

const mode = modes[modeName];
if (mode === undefined) process.exit(64);
await mode();
