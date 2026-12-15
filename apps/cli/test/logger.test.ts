import { describe, expect, test } from "bun:test";
import { aaError, ChunkId, fixedClock, LOG_FAILED_LINE, type LogEvent } from "@aa/core";
import { createLogger, type LogFields } from "#src/logger.ts";
import { captureLogger } from "./log-capture.ts";

const parseLines = (lines: string[]): unknown[] => lines.map((line) => JSON.parse(line));

describe("createLogger", () => {
  test("writes one JSON object per line with time, level and event", () => {
    const { logger, lines } = captureLogger();
    logger.info("ingest.file_done", { count: 3, durationMs: 12.5 });
    logger.warn("doctor.check", { exitCode: 1 });
    expect(lines.every((line) => line.endsWith("\n") && !line.slice(0, -1).includes("\n"))).toBe(
      true,
    );
    expect(parseLines(lines)).toEqual([
      {
        at: "2026-12-15T00:00:00Z",
        level: "info",
        event: "ingest.file_done",
        count: 3,
        durationMs: 12.5,
      },
      { at: "2026-12-15T00:00:00Z", level: "warn", event: "doctor.check", exitCode: 1 },
    ]);
  });

  test("drops debug lines unless debug mode is on", () => {
    const normal = captureLogger();
    normal.logger.debug("doctor.check", { durationMs: 1 });
    expect(normal.lines).toEqual([]);
    const debug = captureLogger(true);
    debug.logger.debug("doctor.check", { durationMs: 1 });
    expect(debug.lines).toHaveLength(1);
  });

  test("passes allow-listed closed-set values", () => {
    const { logger, lines } = captureLogger();
    logger.error("cli.exit", {
      command: "ingest",
      code: "SECURITY_TAMPER_DETECTED",
      platform: "linux",
      arch: "arm64",
      provider: "llama-cpp",
      version: "1.2.3",
      exitCode: 2,
    });
    expect(parseLines(lines)[0]).toMatchObject({
      command: "ingest",
      code: "SECURITY_TAMPER_DETECTED",
      platform: "linux",
      arch: "arm64",
      provider: "llama-cpp",
      version: "1.2.3",
      exitCode: 2,
    });
  });

  test("drops unknown keys and counts them; redacts bad values of known keys", () => {
    const { logger, lines } = captureLogger();
    logger.info("doctor.run", { note: "hello", other: 1, count: -1, command: "rm -rf" });
    expect(parseLines(lines)[0]).toEqual({
      at: "2026-12-15T00:00:00Z",
      level: "info",
      event: "doctor.run",
      count: "[redacted]",
      command: "[redacted]",
      redactedKeys: 2,
    });
  });

  test("fields cannot overwrite the time, level or event", () => {
    const { logger, lines } = captureLogger();
    logger.info("doctor.run", { at: "never", level: "error", event: "forged", redactedKeys: 99 });
    expect(parseLines(lines)[0]).toEqual({
      at: "2026-12-15T00:00:00Z",
      level: "info",
      event: "doctor.run",
      redactedKeys: 4,
    });
  });

  test("reduces errors to name and code", () => {
    const { logger, lines } = captureLogger();
    const io = Object.assign(new Error("open failed"), { code: "ENOENT" });
    logger.error("cli.exit", { error: io });
    logger.error("cli.exit", { error: aaError("USER_NOT_FOUND", "No such engagement") });
    logger.error("cli.exit", { error: new TypeError("bad") });
    logger.error("cli.exit", { error: "a string is not an error" });
    expect(parseLines(lines).map((line) => (line as { error: unknown }).error)).toEqual([
      { name: "Error", code: "ENOENT" },
      { name: "AaError", code: "USER_NOT_FOUND" },
      { name: "TypeError" },
      "[redacted]",
    ]);
  });

  test("debug mode allows ids but not in normal mode", () => {
    const chunkId = ChunkId.generate();
    const normal = captureLogger();
    normal.logger.info("cli.exit", { chunkId });
    expect(normal.lines[0]).not.toContain(chunkId);
    const debug = captureLogger(true);
    debug.logger.info("cli.exit", { chunkId, rssBytes: 1024 });
    expect(parseLines(debug.lines)[0]).toMatchObject({ chunkId, rssBytes: 1024 });
  });

  test("defaults to process.stderr", () => {
    const original = process.stderr.write;
    const written: string[] = [];
    process.stderr.write = ((chunk: string) => written.push(chunk) > 0) as typeof original;
    try {
      createLogger().info("cli.exit");
    } finally {
      process.stderr.write = original;
    }
    expect(written).toHaveLength(1);
    expect(JSON.parse(written[0] ?? "")).toMatchObject({ level: "info", event: "cli.exit" });
  });

  test("writes an event outside the closed set as log.invalid_event", () => {
    const { logger, lines } = captureLogger();
    const fileName = "budget.xlsx";
    // @ts-expect-error an event name built from data fails typecheck
    logger.info(`ingest.${fileName}`);
    logger.info("q3_payroll_export.xlsx" as string as LogEvent);
    logger.info(42 as unknown as LogEvent);
    expect(parseLines(lines).map((line) => (line as { event: unknown }).event)).toEqual([
      "log.invalid_event",
      "log.invalid_event",
      "log.invalid_event",
    ]);
    expect(lines.join("")).not.toContain("budget");
  });
});

describe("createLogger never throws into its caller", () => {
  const CANARY = "CANARY-7f3a-EVIDENCE";
  const boom = (): never => {
    throw new Error(CANARY);
  };
  const throwingName = Object.defineProperty(new Error("x"), "name", { get: boom });
  const hostileFields: [string, LogFields][] = [
    [
      "a field getter that throws",
      Object.defineProperty({}, "count", { get: boom, enumerable: true }),
    ],
    ["a Proxy whose ownKeys trap throws", new Proxy({}, { ownKeys: boom })],
    [
      "an error whose getPrototypeOf trap throws",
      { error: new Proxy({}, { getPrototypeOf: boom }) },
    ],
    ["an Error whose name getter throws", { error: throwingName }],
    ["fields that are not an object", null as unknown as LogFields],
  ];

  test.each(hostileFields)("writes the fixed fallback line for %s", (_name, fields) => {
    const { logger, lines } = captureLogger();
    expect(() => logger.error("cli.crash", fields)).not.toThrow();
    expect(lines).toEqual([LOG_FAILED_LINE]);
    expect(JSON.parse(LOG_FAILED_LINE)).toEqual({ level: "error", event: "log.failed" });
  });

  test("writes the fallback line when the clock throws", () => {
    const lines: string[] = [];
    const logger = createLogger({ clock: { now: boom }, sink: { write: (l) => lines.push(l) } });
    expect(() => logger.info("cli.start")).not.toThrow();
    expect(lines).toEqual([LOG_FAILED_LINE]);
  });

  test("swallows an error from the sink", () => {
    const clock = fixedClock("2026-12-15T00:00:00Z");
    const logger = createLogger({ clock, sink: { write: boom } });
    expect(() => logger.error("cli.crash", { exitCode: 3 })).not.toThrow();
    const getterSink = Object.defineProperty({}, "write", { get: boom }) as { write: () => void };
    expect(() => createLogger({ clock, sink: getterSink }).info("cli.start")).not.toThrow();
  });
});
