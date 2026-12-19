import { describe, expect, test } from "bun:test";
import { isWorkerGroup, trackProcessGroup, usesProcessGroup } from "#src/process-group.ts";

describe("process groups", () => {
  test("Windows has none; Linux and macOS do", () => {
    expect(usesProcessGroup("win32")).toBe(false);
    expect(usesProcessGroup("linux")).toBe(true);
    expect(usesProcessGroup("darwin")).toBe(true);
  });

  test("never treats pid 0 or 1 as a worker's group, so a kill can never reach them", () => {
    for (const pid of [0, 1, -1, -42, 1.5, Number.NaN]) expect(isWorkerGroup(pid)).toBe(false);
    expect(isWorkerGroup(4242)).toBe(true);
    const hooks = process.listenerCount("SIGINT");
    for (const pid of [0, 1]) {
      const kill = trackProcessGroup(pid);
      expect(process.listenerCount("SIGINT")).toBe(hooks);
      kill();
    }
  });

  test.if(usesProcessGroup())(
    "a signal to the parent kills the group and marks the parse cancelled",
    async () => {
      const leader = Bun.spawn([process.execPath, "-e", "setTimeout(() => {}, 20000)"], {
        detached: true,
        stdio: ["ignore", "ignore", "ignore"],
      });
      const keepRunning = () => undefined;
      process.on("SIGTERM", keepRunning);
      try {
        const cancelled = Promise.withResolvers<void>();
        const kill = trackProcessGroup(leader.pid, cancelled.resolve);
        process.kill(process.pid, "SIGTERM");
        await cancelled.promise;
        expect(await leader.exited).not.toBe(0);
        expect(leader.signalCode).toBe("SIGKILL");
        kill();
      } finally {
        process.off("SIGTERM", keepRunning);
      }
    },
  );

  test.if(usesProcessGroup())(
    "kills the whole group and cleans up the parent's exit and signal hooks",
    async () => {
      const hooks = () =>
        ["exit", "SIGINT", "SIGTERM", "SIGHUP"].map((e) => process.listenerCount(e));
      const before = hooks();
      const leader = Bun.spawn([process.execPath, "-e", "setTimeout(() => {}, 20000)"], {
        detached: true,
        stdio: ["ignore", "ignore", "ignore"],
      });
      const kill = trackProcessGroup(leader.pid);
      expect(hooks()).toEqual(before.map((n) => n + 1));
      kill();
      expect(await leader.exited).not.toBe(0);
      expect(leader.signalCode).toBe("SIGKILL");
      expect(hooks()).toEqual(before);
      kill();
    },
  );
});
