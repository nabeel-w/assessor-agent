import { describe, expect, test } from "bun:test";
import type { RssProbe } from "#src/rss.ts";
import { MAX_FAILED_RSS_SAMPLES, type RssWatch, watchRss } from "#src/watchdog.ts";

const never = () => {
  throw new Error("must not be called");
};

/** Starts a watch with test defaults and resolves with the first callback that fires. */
function watch(overrides: Partial<RssWatch> & { probe: RssProbe }) {
  const fired = Promise.withResolvers<"exceeded" | "unavailable">();
  const calls: string[] = [];
  const stop = watchRss({
    pid: 1,
    maxRssBytes: 1_000,
    intervalMs: 1,
    isAlive: () => true,
    onExceeded: () => {
      calls.push("exceeded");
      fired.resolve("exceeded");
    },
    onUnavailable: () => {
      calls.push("unavailable");
      fired.resolve("unavailable");
    },
    ...overrides,
  });
  return { fired: fired.promise, calls, stop };
}

describe("watchRss", () => {
  test("calls onExceeded once when a sample is over the limit", async () => {
    const samples = [10, 20, undefined, 2_000, 3_000];
    const w = watch({ probe: async () => samples.shift() });
    expect(await w.fired).toBe("exceeded");
    await Bun.sleep(20);
    expect(w.calls).toEqual(["exceeded"]);
    expect(samples).toEqual([3_000]);
  });

  test("fails closed: a probe that keeps failing on a live process calls onUnavailable", async () => {
    let samples = 0;
    const w = watch({
      probe: async () => {
        samples += 1;
        return undefined;
      },
    });
    expect(await w.fired).toBe("unavailable");
    await Bun.sleep(20);
    expect(w.calls).toEqual(["unavailable"]);
    expect(samples).toBe(MAX_FAILED_RSS_SAMPLES);
  });

  test("a throwing probe counts as a failed sample", async () => {
    const w = watch({
      probe: async () => {
        throw new Error("probe failed");
      },
    });
    expect(await w.fired).toBe("unavailable");
  });

  test("a probe that never answers is a failed sample at its deadline", async () => {
    let samples = 0;
    const started = performance.now();
    const w = watch({
      sampleDeadlineMs: 10,
      probe: () => {
        samples += 1;
        return new Promise<undefined>(() => undefined);
      },
    });
    expect(await w.fired).toBe("unavailable");
    expect(samples).toBe(MAX_FAILED_RSS_SAMPLES);
    expect(performance.now() - started).toBeLessThan(2_000);
  });

  test("only failures in a row count; a good sample resets the count", async () => {
    const failures = Array<undefined>(MAX_FAILED_RSS_SAMPLES - 1).fill(undefined);
    const samples: (number | undefined)[] = [...failures, 10, ...failures, 2_000];
    const w = watch({ probe: async () => samples.shift() });
    expect(await w.fired).toBe("exceeded");
  });

  test("failed samples of a process that has exited never count", async () => {
    let samples = 0;
    const w = watch({
      isAlive: () => false,
      onUnavailable: never,
      probe: async () => {
        samples += 1;
        return undefined;
      },
    });
    await Bun.sleep(50);
    w.stop();
    expect(samples).toBeGreaterThan(MAX_FAILED_RSS_SAMPLES);
    expect(w.calls).toEqual([]);
  });

  test("stops sampling when stopped", async () => {
    let samples = 0;
    const w = watch({
      onUnavailable: never,
      probe: async () => {
        samples += 1;
        return 10;
      },
    });
    await Bun.sleep(20);
    w.stop();
    const seen = samples;
    await Bun.sleep(20);
    expect(seen).toBeGreaterThan(0);
    expect(samples).toBe(seen);
  });
});
