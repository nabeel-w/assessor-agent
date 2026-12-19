import { describe, expect, test } from "bun:test";
import { MiB } from "@aa/core";
import { containInJob, usesJobObject } from "#src/job-object.ts";
import { dataLimitedCommand, LIMIT_REFUSED_EXIT, usesDataLimit } from "#src/os-limits.ts";

describe("the OS limit on Linux and macOS", () => {
  test("starts the worker through /bin/sh and env -i, under ulimit -d in KiB", () => {
    const argv = dataLimitedCommand(["/opt/aa/aa", "__parse"], 2 * MiB, { AA_PARSE: "1" });
    expect(argv.slice(0, 2)).toEqual(["/bin/sh", "-c"]);
    expect(argv[2]).toContain('ulimit -d "$1"');
    expect(argv[2]).toContain(`exit ${LIMIT_REFUSED_EXIT}`);
    expect(argv[2]).toContain('exec /usr/bin/env -i "$@"');
    expect(argv.slice(3)).toEqual(["aa-parse", "2048", "AA_PARSE=1", "/opt/aa/aa", "__parse"]);
  });

  test.if(process.platform === "linux")(
    "the worker runs with the limit set and only the environment it is given",
    async () => {
      const script = [
        "const limits = require('node:fs').readFileSync('/proc/self/limits', 'utf8');",
        "console.log(JSON.stringify({ env: process.env, data: /Max data size\\s+(\\d+)/.exec(limits)?.[1] }));",
      ].join("\n");
      const argv = dataLimitedCommand([process.execPath, "-e", script], 1024 * MiB, {
        AA_PARSE: "1",
      });
      const child = Bun.spawn(argv, { env: { AA_PARSE: "1" }, stdout: "pipe", stderr: "ignore" });
      const seen = JSON.parse(await new Response(child.stdout).text());
      expect(seen).toEqual({ env: { AA_PARSE: "1" }, data: String(1024 * MiB) });
      expect(await child.exited).toBe(0);
    },
  );
});

test("the data limit is set on Linux only, not on macOS or Windows", () => {
  expect(usesDataLimit("linux")).toBe(true);
  expect(usesDataLimit("darwin")).toBe(false);
  expect(usesDataLimit("win32")).toBe(false);
});

describe("the Job Object on Windows", () => {
  test("is used on Windows only", () => {
    expect(usesJobObject("win32")).toBe(true);
    expect(usesJobObject("linux")).toBe(false);
    expect(usesJobObject("darwin")).toBe(false);
  });

  test.if(usesJobObject())("closing the job kills the process in it", async () => {
    const child = Bun.spawn([process.execPath, "-e", "setTimeout(() => {}, 20000)"], {
      stdio: ["ignore", "ignore", "ignore"],
    });
    const job = containInJob(child.pid, 1024 * MiB);
    expect(job).toBeDefined();
    job?.close();
    job?.close();
    expect(await child.exited).toBe(1);
  });

  test.if(usesJobObject())("refuses a process that does not exist, leaving nothing open", () => {
    expect(containInJob(0, 1024 * MiB)).toBeUndefined();
  });
});
