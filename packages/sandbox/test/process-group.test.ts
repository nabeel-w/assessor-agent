import { describe, expect, test } from "bun:test";
import { trackProcessGroup, usesProcessGroup } from "#src/process-group.ts";

describe("process groups", () => {
  test("Windows has none; Linux and macOS do", () => {
    expect(usesProcessGroup("win32")).toBe(false);
    expect(usesProcessGroup("linux")).toBe(true);
    expect(usesProcessGroup("darwin")).toBe(true);
  });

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
