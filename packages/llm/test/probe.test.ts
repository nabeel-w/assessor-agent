import { afterAll, describe, expect, test } from "bun:test";
import { type EndpointPolicy, probeEndpoint, probeFailure } from "#src/index.ts";
import { selfSignedServer } from "./tls-server.ts";

const POLICY: EndpointPolicy = { classification: "P", allowHosted: false, insecureLan: false };
const LOCAL = { provider: "openai-compatible" as const };

const seen: { path: string; auth: string | null }[] = [];
const plain = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    seen.push({ path: new URL(request.url).pathname, auth: request.headers.get("authorization") });
    return new Response("{}", { status: 401 });
  },
});
const plainUrl = `http://127.0.0.1:${plain.port ?? 0}/v1`;
afterAll(() => plain.stop(true));

describe("probeEndpoint", () => {
  test("asks GET models with no key and reports any HTTP answer as reachable", async () => {
    const probed = await probeEndpoint(
      { ...LOCAL, baseUrl: plainUrl },
      { policy: POLICY, env: {} },
    );
    expect(probed).toEqual({ ok: true, value: { tls: false, status: 401 } });
    expect(seen.at(-1)).toEqual({ path: "/v1/models", auth: null });
  });

  test("refuses a self-signed certificate before any request reaches the server", async () => {
    const server = selfSignedServer();
    try {
      const probed = await probeEndpoint(
        { ...LOCAL, baseUrl: server.baseUrl },
        { policy: POLICY, env: {} },
      );
      expect(probed.ok).toBe(false);
      if (!probed.ok) expect(probed.error.code).toBe("SECURITY_ENDPOINT_NOT_ALLOWED");
      expect(server.requests()).toBe(0);
    } finally {
      server.stop();
    }
  });

  test("checks the allow-list first: a hosted endpoint on a P engagement is refused", async () => {
    const probed = await probeEndpoint(
      { provider: "openai", baseUrl: "https://api.openai.com/v1" },
      { policy: POLICY, env: {} },
    );
    expect(probed.ok).toBe(false);
    if (!probed.ok) expect(probed.error.code).toStartWith("SECURITY_");
  });

  test("a closed port is unreachable", async () => {
    const closed = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
    const baseUrl = `http://127.0.0.1:${closed.port ?? 0}/v1`;
    closed.stop(true);
    const probed = await probeEndpoint({ ...LOCAL, baseUrl }, { policy: POLICY, env: {} });
    expect(probed.ok).toBe(false);
    if (!probed.ok) expect(probed.error.message).toBe("Could not connect to the model server");
  });
});

describe("probeFailure", () => {
  test("tells a certificate refusal from a timeout and from no connection", () => {
    expect(probeFailure({ code: "CERT_HAS_EXPIRED" }, false).code).toBe(
      "SECURITY_ENDPOINT_NOT_ALLOWED",
    );
    expect(probeFailure(new Error("x"), true).message).toContain("in time");
    expect(probeFailure(new Error("x"), false).message).toContain("connect");
  });
});
