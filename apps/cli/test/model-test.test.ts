import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { AuditVerifyReport, ModelConfigReport, ModelTestReport } from "@aa/core";
import { completion, type MockModelServer, mockModelServer } from "@aa/llm/testing";
import { renderDoctorText } from "#src/doctor/render.ts";
import { computeDoctorReport } from "#src/doctor/report.ts";
import {
  auditTrail,
  engagementFolders,
  jsonErrorCode,
  NAME,
  newWorld,
  type World,
} from "./engagement-support.ts";

let server: MockModelServer;
beforeEach(() => {
  server = mockModelServer();
});
afterEach(() => server.stop());

async function init(world: World, ...args: string[]) {
  return world.run(["init", "--name", NAME, "--json", ...args]);
}

async function engagementOf(world: World, ...args: string[]): Promise<string> {
  const created = await init(world, ...args);
  if (created.code !== 0) throw new Error(`aa init failed: ${created.stdout}${created.stderr}`);
  return JSON.parse(created.stdout).engagementId as string;
}

const listed = async (world: World, id: string) =>
  ModelConfigReport.parse(
    JSON.parse((await world.run(["model", "list", "--engagement", id, "--json"])).stdout),
  );

describe("aa model test (A1-T4)", () => {
  test("sends one tiny synthetic prompt and reports latency and the server's model id", async () => {
    const world = await newWorld();
    const id = await engagementOf(world, "--class", "P");
    const local = ["--provider", "llama-cpp", "--base-url", server.baseUrl, "--model", "synthetic"];
    expect((await world.run(["model", "set", "--engagement", id, ...local])).code).toBe(0);
    server.script(completion("OK", { model: "synthetic-served-model" }));
    const run = await world.run(["model", "test", "--engagement", id, "--json"]);
    expect(run.code).toBe(0);
    const report = ModelTestReport.parse(JSON.parse(run.stdout));
    expect(report).toMatchObject({
      engagementId: id,
      provider: "llama-cpp",
      model: "synthetic",
      serverModel: "synthetic-served-model",
    });
    expect(report.latencyMs).toBeGreaterThanOrEqual(0);
    expect(server.requests).toHaveLength(1);
    const sent = JSON.stringify(server.requests[0]?.body);
    expect(sent).toContain("Reply with the single word OK.");
    expect(sent).not.toContain(NAME);
    // The call is audited like any other: init's two entries, then set's and test's three each.
    const verified = await world.run(["audit", "verify", "--engagement", id, "--json"]);
    expect(AuditVerifyReport.parse(JSON.parse(verified.stdout))).toMatchObject({
      status: "intact",
      entries: 8,
    });
  });

  test("a hosted chat model with its key variable unset is refused before any request", async () => {
    const world = await newWorld();
    const id = await engagementOf(world, "--class", "NC");
    const openai = ["--provider", "openai", "--model", "gpt-4.1-mini", "--allow-hosted"];
    expect((await world.run(["model", "set", "--engagement", id, ...openai])).code).toBe(0);
    const run = await world.run(["model", "test", "--engagement", id, "--json"]);
    expect(run.code).toBe(1);
    expect(jsonErrorCode(run)).toBe("USER_NOT_FOUND");
  });
});

const hosted = ["--provider", "gemini", "--model", "gemini-2.5-flash", "--allow-hosted"];

describe("aa init chooses the chat model (A1-T4)", () => {
  test("an NC engagement can start with a hosted chat model and local embeddings", async () => {
    const world = await newWorld();
    const id = await engagementOf(world, "--class", "NC", ...hosted);
    const report = await listed(world, id);
    expect(report).toMatchObject({ configured: true, hosted: ["chat"] });
    expect(report.config.chat).toMatchObject({
      provider: "gemini",
      apiKey: { from: "env", variable: "GEMINI_API_KEY" },
    });
    expect(report.config.embeddings.baseUrl).toBe("http://127.0.0.1:8080/v1");
  });

  test.each(["OS", "P", "S", "TS"])(
    "a %s engagement with a hosted provider is refused with exit 2 and not created",
    async (classification) => {
      const world = await newWorld();
      const run = await init(world, "--class", classification, ...hosted);
      expect(run.code).toBe(2);
      expect(jsonErrorCode(run)).toBe("SECURITY_HOSTED_PROVIDER_REFUSED");
      expect(await engagementFolders(world.dataRoot)).toEqual([]);
    },
  );

  test("a local provider named at init uses the init endpoint", async () => {
    const world = await newWorld();
    const id = await engagementOf(world, "--class", "P", "--provider", "ollama", "--model", "m:1");
    const report = await listed(world, id);
    expect(report.config.chat).toMatchObject({
      provider: "ollama",
      baseUrl: "http://127.0.0.1:8080/v1",
      model: "m:1",
    });
    expect(report.config.allowHosted).toBe(false);
  });
});

describe("aa doctor --engagement (A1-T4)", () => {
  test("online, it probes the engagement's endpoint with GET models and no key (P6-T4)", async () => {
    const world = await newWorld();
    const id = await engagementOf(world, "--class", "P", "--endpoint", server.baseUrl);
    const run = await world.run(["doctor", "--engagement", id, "--json"]);
    const endpoint = JSON.parse(run.stdout).checks.find(
      (check: { name: string }) => check.name === "endpoint",
    );
    expect(endpoint).toEqual({
      name: "endpoint",
      status: "ok",
      detail: `127.0.0.1:${server.port} answered (HTTP 500, plain http)`,
    });
    expect(server.requests.map((r) => [r.method, r.path, r.headers.authorization])).toEqual([
      ["GET", "/v1/models", undefined],
    ]);
    const offline = await world.run(["doctor", "--engagement", id, "--offline", "--json"]);
    expect(JSON.parse(offline.stdout).checks.at(-1).status).toBe("skipped");
    expect(server.requests).toHaveLength(1);
    // The online probe is on the record (#161); the offline run probed nothing.
    const probes = (await auditTrail(world, id)).filter((e) => e.action === "endpoint.probed");
    expect(probes.map((e) => [e.actor, e.payload])).toEqual([
      ["assessor", { host: `127.0.0.1:${server.port}`, answered: true, status: 500, tls: false }],
    ]);
  });

  test("an unknown engagement is reported before any check runs", async () => {
    const world = await newWorld();
    const run = await world.run(["doctor", "--engagement", Bun.randomUUIDv7(), "--json"]);
    expect(jsonErrorCode(run)).toBe("USER_NOT_FOUND");
  });

  test("the report shows the active provider and the key's variable, never the key", async () => {
    const world = await newWorld();
    const id = await engagementOf(world, "--class", "NC", ...hosted);
    const model = await listed(world, id);
    const check = { name: "sandbox" as const, status: "ok" as const, detail: "ok" };
    const report = computeDoctorReport({
      version: "0.0.0",
      offline: true,
      platform: "linux",
      arch: "x64",
      libc: "glibc",
      bunVersion: Bun.version,
      env: {},
      homedir: "/home/synthetic",
      sandbox: check,
      ocr: { ...check, name: "ocr" },
      bundle: { ...check, name: "bundle" },
      keychain: { ...check, name: "keychain" },
      sqlite: { ...check, name: "sqlite" },
      permissions: { ...check, name: "permissions" },
      endpoint: { ...check, name: "endpoint" },
    });
    const text = renderDoctorText({ ...report, model }, false);
    expect(text).toContain(`model of engagement ${id}`);
    expect(text).toContain("gemini gemini-2.5-flash at https://generativelanguage.googleapis.com");
    expect(text).toContain("$GEMINI_API_KEY");
  });
});
