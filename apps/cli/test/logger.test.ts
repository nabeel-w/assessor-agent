import { describe, expect, test } from "bun:test";
import { aaError, ChunkId } from "@aa/core";
import { createLogger } from "#src/logger.ts";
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
    normal.logger.debug("search.timing", { durationMs: 1 });
    expect(normal.lines).toEqual([]);
    const debug = captureLogger(true);
    debug.logger.debug("search.timing", { durationMs: 1 });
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
    logger.info("x.y", { note: "hello", other: 1, count: -1, command: "rm -rf" });
    expect(parseLines(lines)[0]).toEqual({
      at: "2026-12-15T00:00:00Z",
      level: "info",
      event: "x.y",
      count: "[redacted]",
      command: "[redacted]",
      redactedKeys: 2,
    });
  });

  test("fields cannot overwrite the time, level or event", () => {
    const { logger, lines } = captureLogger();
    logger.info("x.y", { at: "never", level: "error", event: "forged", redactedKeys: 99 });
    expect(parseLines(lines)[0]).toEqual({
      at: "2026-12-15T00:00:00Z",
      level: "info",
      event: "x.y",
      redactedKeys: 4,
    });
  });

  test("reduces errors to name and code", () => {
    const { logger, lines } = captureLogger();
    const io = Object.assign(new Error("open failed"), { code: "ENOENT" });
    logger.error("a.b", { error: io });
    logger.error("a.b", { error: aaError("USER_NOT_FOUND", "No such engagement") });
    logger.error("a.b", { error: new TypeError("bad") });
    logger.error("a.b", { error: "a string is not an error" });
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
    normal.logger.info("a.b", { chunkId });
    expect(normal.lines[0]).not.toContain(chunkId);
    const debug = captureLogger(true);
    debug.logger.info("a.b", { chunkId, rssBytes: 1024 });
    expect(parseLines(debug.lines)[0]).toMatchObject({ chunkId, rssBytes: 1024 });
  });

  test("defaults to process.stderr", () => {
    const original = process.stderr.write;
    const written: string[] = [];
    process.stderr.write = ((chunk: string) => written.push(chunk) > 0) as typeof original;
    try {
      createLogger().info("a.b");
    } finally {
      process.stderr.write = original;
    }
    expect(written).toHaveLength(1);
    expect(JSON.parse(written[0] ?? "")).toMatchObject({ level: "info", event: "a.b" });
  });
});
