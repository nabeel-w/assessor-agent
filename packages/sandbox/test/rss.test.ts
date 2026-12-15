import { describe, expect, test } from "bun:test";
import { parseProcStatusRss, parsePsRss, parseTasklistRss, platformRssProbe } from "#src/rss.ts";
import { watchRss } from "#src/watchdog.ts";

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
});

describe("watchRss", () => {
  test("calls onExceeded once when a sample is over the limit", async () => {
    const samples = [10, 20, undefined, 2_000, 3_000];
    let calls = 0;
    const exceeded = Promise.withResolvers<void>();
    watchRss({
      pid: 1,
      maxRssBytes: 1_000,
      intervalMs: 1,
      probe: async () => samples.shift(),
      onExceeded: () => {
        calls += 1;
        exceeded.resolve();
      },
    });
    await exceeded.promise;
    await Bun.sleep(20);
    expect(calls).toBe(1);
    expect(samples).toEqual([3_000]);
  });

  test("stops sampling when stopped and survives a throwing probe", async () => {
    let samples = 0;
    const stop = watchRss({
      pid: 1,
      maxRssBytes: 1_000,
      intervalMs: 1,
      probe: async () => {
        samples += 1;
        throw new Error("probe failed");
      },
      onExceeded: () => {
        throw new Error("must not be called");
      },
    });
    await Bun.sleep(20);
    stop();
    const seen = samples;
    await Bun.sleep(20);
    expect(seen).toBeGreaterThan(0);
    expect(samples).toBe(seen);
  });
});
