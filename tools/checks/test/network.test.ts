import { describe, expect, test } from "bun:test";
import { checkNetwork } from "#src/checks/network.ts";
import { memoryRepo } from "#src/repo.ts";
import { cleanFiles, repoWith, rulesOf } from "./support.ts";

const planted = (code: string) =>
  checkNetwork(repoWith({ "packages/ingest/src/planted.ts": code }));

describe("check:network", () => {
  test("passes on a clean repo", () => {
    expect(checkNetwork(memoryRepo(cleanFiles())).violations).toEqual([]);
  });

  test.each([
    ["fetch(url);", "network/fetch"],
    ["await globalThis.fetch(url);", "network/fetch"],
    ["const ws = new WebSocket(url);", "network/socket-api"],
    ["const x = new XMLHttpRequest();", "network/socket-api"],
    ["const e = new EventSource(url);", "network/socket-api"],
    ["Bun.connect({ hostname, port });", "network/bun-socket"],
    ["Bun.listen({ port });", "network/bun-socket"],
    ["Bun.serve({ fetch: handler });", "network/bun-socket"],
    ["await Bun.udpSocket({});", "network/bun-socket"],
    ['import net from "net";', "network/module"],
    ['import { request } from "node:http";', "network/module"],
    ['import * as https from "node:https";', "network/module"],
    ['import tls from "tls";', "network/module"],
    ['import { createSocket } from "node:dgram";', "network/module"],
    ['const h2 = await import("node:http2");', "network/module"],
    ['const net = require("node:net");', "network/module"],
  ])("fails on %s", (code, rule) => {
    const report = planted(`export const before = 1;\n${code}\n`);
    expect(rulesOf(report)).toEqual([rule]);
    expect(report.violations[0]?.line).toBe(2);
    expect(report.violations[0]?.file).toBe("packages/ingest/src/planted.ts");
  });

  test("allows network access in packages/llm", () => {
    const report = checkNetwork(
      repoWith({ "packages/llm/src/client.ts": 'import "node:https";\nawait fetch(url);\n' }),
    );
    expect(report.violations).toEqual([]);
  });

  test("ignores banned words in comments, strings and test files, and method calls named fetch", () => {
    const report = checkNetwork(
      repoWith({
        "packages/ingest/src/ok.ts": [
          "// fetch(url) and new WebSocket(url) are banned here",
          "/* import net from 'node:net'; */",
          'const message = "do not call fetch( or Bun.serve";',
          "const cached = cache.fetch(key);",
        ].join("\n"),
        "packages/ingest/test/ok.test.ts": "await fetch(mockUrl);\n",
      }),
    );
    expect(report.violations).toEqual([]);
  });

  test("checks apps too", () => {
    const report = checkNetwork(repoWith({ "apps/cli/src/bad.ts": "fetch(update);\n" }));
    expect(rulesOf(report)).toEqual(["network/fetch"]);
  });
});
