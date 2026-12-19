import { describe, expect, test } from "bun:test";
import { dirname } from "node:path";
import {
  commandOutput,
  parseProcStatusRss,
  parsePsRss,
  parseTasklistRss,
  platformRssProbe,
  windowsSystem32,
} from "#src/rss.ts";

describe("RSS parsing", () => {
  test("reads /proc status, ps and tasklist output in KiB", () => {
    expect(parseProcStatusRss("Name:\tbun\nVmRSS:\t   20480 kB\nVmData: 1 kB\n")).toBe(20_971_520);
    expect(parseProcStatusRss("Name:\tbun\n")).toBeUndefined();
    expect(parsePsRss("  4096\n")).toBe(4_194_304);
    expect(parsePsRss("")).toBeUndefined();
    const row = '"aa.exe","4242","Console","1","45,678 K"\r\n';
    expect(parseTasklistRss(row, 4242)).toBe(45_678 * 1024);
    expect(parseTasklistRss('"aa.exe","4242","Console","1","45.678 K"', 4242)).toBe(45_678 * 1024);
    expect(parseTasklistRss(row, 99)).toBeUndefined();
    expect(parseTasklistRss("INFO: No tasks are running which match the criteria.", 4242)).toBe(
      undefined,
    );
  });

  test("the host probe reads this process and nothing for a dead process", async () => {
    const probe = platformRssProbe();
    expect(await probe(process.pid)).toBeGreaterThan(1024 * 1024);
    const child = Bun.spawn([process.execPath, "-e", ""]);
    await child.exited;
    expect(await probe(child.pid)).toBeUndefined();
    expect(await platformRssProbe("aix")(process.pid)).toBeUndefined();
  });

  test("a system tool that does not answer by its deadline is killed and gives nothing", async () => {
    const started = performance.now();
    const hung = [process.execPath, "-e", "console.log(1); setTimeout(() => {}, 20000)"];
    expect(await commandOutput(hung, dirname(process.execPath), 200)).toBeUndefined();
    expect(performance.now() - started).toBeLessThan(5_000);
    const quick = [process.execPath, "-e", "console.log(42)"];
    expect(await commandOutput(quick, dirname(process.execPath))).toBe("42\n");
  });

  test("finds tasklist under SystemRoot, never on PATH", () => {
    expect(windowsSystem32({ SystemRoot: "D:\\WinNT" })).toBe("D:\\WinNT\\System32");
    expect(windowsSystem32({})).toBe("C:\\Windows\\System32");
    expect(windowsSystem32({ SystemRoot: "" })).toBe("C:\\Windows\\System32");
  });
});
