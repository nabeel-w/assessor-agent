// TEMPORARY diagnostic for the Linux data limit (#85); removed before the PR is ready.
import { MiB } from "@aa/core";
import { OCR_GOLDEN } from "@aa/parse/testing";
import { parseInSandbox } from "@aa/sandbox";
import { readFixture, SOURCE } from "./parse-fixtures.ts";

const png = await readFixture(OCR_GOLDEN[0]?.file ?? "");
const text = new TextEncoder().encode("diag");
const PROGRAM = new URL("../src/program.ts", import.meta.url).pathname;
const probe = `await import(${JSON.stringify(PROGRAM)}); const s = require("node:fs").readFileSync("/proc/self/status", "utf8"); console.log(/VmData.*/.exec(s)?.[0], /VmHWM.*/.exec(s)?.[0]);`;

for (const mib of [1024 * 1024, 2048, 4096, 8192, 16384, 65536]) {
  const kib = mib * 1024;
  let t = performance.now();
  const load = Bun.spawnSync(["/bin/sh", "-c", `ulimit -d ${kib}; exec "$@"`, "x", process.execPath, "-e", probe], { env: { AA_PARSE: "1" }, cwd: "/tmp" });
  console.log(`limit ${mib} MiB: load program ${Math.round(performance.now() - t)} ms ${load.stdout.toString().trim()} ${load.stderr.toString().slice(0, 300)}`);
  for (const [name, mediaType, bytes] of [["text", "text/plain", text], ["png", "application/octet-stream", png]] as const) {
    t = performance.now();
    const r = await parseInSandbox({ mediaType, bytes }, { command: SOURCE, limits: { timeoutMs: 60_000, dataLimitBytes: mib * MiB } });
    console.log(`limit ${mib} MiB: ${name} ${Math.round(performance.now() - t)} ms ${r.ok ? "ok" : r.error.message}`);
  }
}
