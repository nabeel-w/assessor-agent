import { describe, expect, test } from "bun:test";
import { MiB } from "@aa/core";
import { SANDBOX_ERRORS, type SandboxFailure } from "#src/errors.ts";
import { DEFAULT_SANDBOX_LIMITS } from "#src/limits.ts";
import { usesProcessGroup } from "#src/process-group.ts";
import { platformRssProbe, type RssProbe } from "#src/rss.ts";
import { isParseWorkerEnv, parseInSandbox } from "#src/runner.ts";
import { hostileCommand, runHostile, SAMPLE } from "./run-hostile.ts";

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
    const names: string[] = result.ok ? JSON.parse(result.value.segments[0]?.text ?? "[]") : [];
    expect(names).toContain("AA_PARSE");
    // Windows itself gives every process its system variables: none of them is the parent's.
    const allowed = process.platform === "win32" ? WINDOWS_SYSTEM_ENV : new Set<string>();
    const extra = names.filter((name) => name !== "AA_PARSE" && !allowed.has(name.toUpperCase()));
    expect(extra).toEqual([]);
    expect(isParseWorkerEnv({ AA_PARSE: "1" })).toBe(true);
    expect(isParseWorkerEnv({})).toBe(false);
  });
});

/** The variables Windows adds to a process started with an environment of its own, in capitals. */
const WINDOWS_SYSTEM_ENV: ReadonlySet<string> = new Set([
  "HOMEDRIVE",
  "HOMEPATH",
  "LOGONSERVER",
  "PATH",
  "SYSTEMDRIVE",
  "SYSTEMROOT",
  "TEMP",
  "TMP",
  "USERDOMAIN",
  "USERNAME",
  "USERPROFILE",
  "WINDIR",
]);

describe("parseInSandbox: a rejection nobody handles in the worker", () => {
  test("one left behind while the parse runs fails the parse", async () => {
    await expectFailure(runHostile("stray-during"), "parse_failed");
  });

  test("one left behind in the tick the parse settles fails the parse", async () => {
    await expectFailure(runHostile("stray-same-tick"), "parse_failed");
  });

  test("one left behind after the parse settled neither ends the worker nor changes the result", async () => {
    const result = await runHostile("stray-after");
    expect(result.ok && result.value.segments[0]?.text).toBe(new TextDecoder().decode(SAMPLE));
  });
});

describe("parseInSandbox: limits", () => {
  test("defaults follow the spec in decimal MB: 60 s, 512 MB RSS, 200 MB input", () => {
    expect(DEFAULT_SANDBOX_LIMITS).toMatchObject({
      timeoutMs: 60_000,
      maxRssBytes: 512_000_000,
      maxInputBytes: 200_000_000,
    });
    expect(DEFAULT_SANDBOX_LIMITS.osMemoryLimitBytes).toBeGreaterThan(
      2 * DEFAULT_SANDBOX_LIMITS.maxRssBytes,
    );
    expect(DEFAULT_SANDBOX_LIMITS.dataLimitBytes).toBeGreaterThan(
      DEFAULT_SANDBOX_LIMITS.osMemoryLimitBytes,
    );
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

  test("kills a worker that closes stdout early and keeps running at the timeout", async () => {
    const started = performance.now();
    await expectFailure(runHostile("close-stdout", { timeoutMs: 300 }), "timeout");
    expect(performance.now() - started).toBeLessThan(5_000);
  });

  test("kills a worker that sent a reply but never exits", async () => {
    await expectFailure(runHostile("valid-then-hang", { timeoutMs: 300 }), "timeout");
  });

  test("kills a worker that floods stdout at the output cap", async () => {
    await expectFailure(runHostile("flood", { maxOutputBytes: 8 * MiB }), "output_limit");
  });

  test("kills a worker whose memory passes the default 512 MB", async () => {
    await expectFailure(runHostile("alloc", { timeoutMs: 30_000 }), "memory_limit");
  }, 40_000);

  test("kills at a lower memory limit when one is set", async () => {
    await expectFailure(
      runHostile("alloc", { timeoutMs: 30_000, maxRssBytes: 128 * MiB }),
      "memory_limit",
    );
  }, 40_000);
});

describe("parseInSandbox: cancelled by a signal to the parent", () => {
  // SIGTERM stands in for Ctrl-C: both are forwarded the same way, and the test runner leaves
  // SIGTERM alone. The listener plays the app's own handler, which keeps the parent running.
  test.if(usesProcessGroup())("is reported as cancelled, not crashed", async () => {
    const keepRunning = () => undefined;
    process.on("SIGTERM", keepRunning);
    try {
      const parse = runHostile("hang", { timeoutMs: 10_000 });
      await Bun.sleep(300);
      process.kill(process.pid, "SIGTERM");
      await expectFailure(parse, "cancelled");
    } finally {
      process.off("SIGTERM", keepRunning);
    }
  });
});

describe("parseInSandbox: the memory watchdog fails closed", () => {
  const job = { mediaType: "text/plain", bytes: SAMPLE } as const;

  test("refuses without spawning when the probe cannot read memory on this platform", async () => {
    // A command that cannot start would fail as spawn_failed: this one is never tried.
    const command = ["/nonexistent/aa-parse-worker", "__parse"] as const;
    const failing: RssProbe = async () => undefined;
    const throwing: RssProbe = async () => {
      throw new Error("probe failed");
    };
    for (const rssProbe of [failing, throwing, platformRssProbe("aix")]) {
      const result = await parseInSandbox(job, { command, rssProbe });
      expect(result).toEqual({ ok: false, error: SANDBOX_ERRORS.watchdog_unavailable });
    }
  });

  test("kills a live worker when the probe stops reading its memory", async () => {
    const started = performance.now();
    const probe = platformRssProbe();
    // Reads this process, so the check before spawning passes, but never the child.
    const childBlind: RssProbe = async (pid) => (pid === process.pid ? probe(pid) : undefined);
    const result = await parseInSandbox(job, {
      command: hostileCommand("alloc"),
      limits: { timeoutMs: 30_000 },
      rssProbe: childBlind,
      rssSampleMs: 20,
    });
    expect(result).toEqual({ ok: false, error: SANDBOX_ERRORS.watchdog_unavailable });
    expect(performance.now() - started).toBeLessThan(10_000);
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
