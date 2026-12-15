import { describe, expect, test } from "bun:test";
import { SANDBOX_ERRORS, type SandboxFailure } from "#src/errors.ts";
import { DEFAULT_SANDBOX_LIMITS } from "#src/limits.ts";
import { isParseWorkerEnv, parseInSandbox } from "#src/runner.ts";
import { runHostile, SAMPLE } from "./run-hostile.ts";

const MiB = 1024 * 1024;

async function expectFailure(promise: ReturnType<typeof runHostile>, reason: SandboxFailure) {
  const result = await promise;
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error).toBe(SANDBOX_ERRORS[reason]);
}

describe("parseInSandbox: an honest worker", () => {
  test("returns the parsed text sent over stdin", async () => {
    const result = await runHostile("honest");
    expect(result).toEqual({
      ok: true,
      value: {
        mediaType: "text/plain",
        segments: [{ text: "synthetic evidence line one\nline two\n" }],
      },
    });
  });

  test("passes an empty file and a file just under the limit", async () => {
    expect((await runHostile("honest", {}, new Uint8Array(0))).ok).toBe(true);
    const big = new Uint8Array(4 * MiB).fill(0x61);
    const result = await runHostile("honest", { maxInputBytes: big.byteLength }, big);
    expect(result.ok && result.value.segments[0]?.text.length).toBe(big.byteLength);
  });

  test("gives the child no environment but AA_PARSE=1", async () => {
    const result = await runHostile("env");
    expect(result.ok && JSON.parse(result.value.segments[0]?.text ?? "")).toEqual(["AA_PARSE"]);
    expect(isParseWorkerEnv({ AA_PARSE: "1" })).toBe(true);
    expect(isParseWorkerEnv({})).toBe(false);
  });
});

describe("parseInSandbox: limits", () => {
  test("defaults follow the spec: 60 s, 512 MiB RSS, 200 MiB input", () => {
    expect(DEFAULT_SANDBOX_LIMITS).toMatchObject({
      timeoutMs: 60_000,
      maxRssBytes: 512 * MiB,
      maxInputBytes: 200 * MiB,
    });
  });

  test("refuses oversized input before spawning anything", async () => {
    const result = await parseInSandbox(
      { mediaType: "text/plain", bytes: new Uint8Array(2_048) },
      { command: ["/nonexistent/aa-parse-worker"], limits: { maxInputBytes: 1_024 } },
    );
    expect(result).toEqual({ ok: false, error: SANDBOX_ERRORS.input_too_large });
  });

  test("kills a worker that hangs at the timeout", async () => {
    const started = performance.now();
    await expectFailure(runHostile("hang", { timeoutMs: 300 }), "timeout");
    expect(performance.now() - started).toBeLessThan(5_000);
  });

  test("kills a worker stuck in a busy loop at the timeout", async () => {
    await expectFailure(runHostile("busy", { timeoutMs: 300 }), "timeout");
  });

  test("kills a worker that sent a reply but never exits", async () => {
    await expectFailure(runHostile("valid-then-hang", { timeoutMs: 300 }), "timeout");
  });

  test("kills a worker that floods stdout at the output cap", async () => {
    await expectFailure(runHostile("flood", { maxOutputBytes: 8 * MiB }), "output_limit");
  });

  test("kills a worker whose memory passes the default 512 MiB", async () => {
    await expectFailure(runHostile("alloc", { timeoutMs: 30_000 }), "memory_limit");
  }, 40_000);

  test("kills at a lower memory limit when one is set", async () => {
    await expectFailure(
      runHostile("alloc", { timeoutMs: 30_000, maxRssBytes: 128 * MiB }),
      "memory_limit",
    );
  }, 40_000);
});

describe("parseInSandbox: crashes and malformed replies", () => {
  const cases: [string, SandboxFailure][] = [
    ["crash", "crashed"],
    ["throw", "crashed"],
    ["valid-then-fail", "crashed"],
    ["exit-early", "malformed_output"],
    ["garbage", "malformed_output"],
    ["not-utf8", "malformed_output"],
    ["not-json", "malformed_output"],
    ["bad-schema", "malformed_output"],
    ["extra-field", "malformed_output"],
    ["free-text-failure", "malformed_output"],
    ["wrong-version", "malformed_output"],
    ["short-frame", "malformed_output"],
    ["huge-claim", "malformed_output"],
    ["trailing", "malformed_output"],
    ["two-frames", "malformed_output"],
  ];
  for (const [mode, reason] of cases) {
    test(`${mode} is reported as ${reason}`, async () => {
      await expectFailure(runHostile(mode), reason);
    });
  }

  test("a worker that exits without reading a large input does not hurt the parent", async () => {
    const big = new Uint8Array(16 * MiB);
    await expectFailure(runHostile("exit-early", {}, big), "malformed_output");
  });

  test("a command that cannot start is a failure, not a throw", async () => {
    const result = await parseInSandbox(
      { mediaType: "text/plain", bytes: SAMPLE },
      { command: ["/nonexistent/aa-parse-worker", "__parse"] },
    );
    expect(result).toEqual({ ok: false, error: SANDBOX_ERRORS.spawn_failed });
  });

  test("errors carry fixed text only", () => {
    for (const error of Object.values(SANDBOX_ERRORS)) {
      expect(JSON.stringify(error)).not.toContain("synthetic");
    }
  });
});
