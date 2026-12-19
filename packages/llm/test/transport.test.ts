import { describe, expect, test } from "bun:test";
import { allowEndpoint } from "#src/allow-list.ts";
import { AUTH_STYLES, authHeaders } from "#src/provider-registry.ts";
import { guardedFetch, MAX_RESPONSE_BYTES, newMeter } from "#src/transport.ts";
import { otherServer, PLANTED_KEY, plantedKey, setup, USER } from "./client-fixture.ts";
import { completion, localEndpoint, status } from "./mock-server.ts";
import { selfSignedServer } from "./tls-server.ts";

const POLICY = { classification: "P", allowHosted: false, insecureLan: false } as const;

function guarded(baseUrl: string) {
  const allowed = allowEndpoint(POLICY, { provider: "llama-cpp", baseUrl }, {});
  if (!allowed.ok) throw new Error("synthetic endpoint refused");
  const meter = newMeter();
  return { fetch: guardedFetch(allowed.value, null, "bearer", meter), meter };
}

describe("guardedFetch", () => {
  test("refuses a request to any other host or port before it is sent", async () => {
    const { server } = setup();
    const other = otherServer();
    const { fetch, meter } = guarded(server.baseUrl);
    await expect(fetch(`${other.baseUrl}/chat/completions`, { method: "POST" })).rejects.toThrow();
    expect(meter.refusal?.code).toBe("SECURITY_ENDPOINT_NOT_ALLOWED");
    expect(other.requests).toHaveLength(0);
    expect(server.requests).toHaveLength(0);
  });

  test("forwards only accept and content-type, never other headers", async () => {
    const { server } = setup();
    server.script(completion("ok"));
    const { fetch } = guarded(server.baseUrl);
    const headers = {
      "content-type": "application/json",
      "x-stainless-os": "Linux",
      cookie: "a=b",
    };
    await fetch(`${server.baseUrl}/chat/completions`, { method: "POST", headers, body: "{}" });
    const sent = server.requests[0]?.headers ?? {};
    expect(sent["content-type"]).toBe("application/json");
    expect(sent["x-stainless-os"]).toBeUndefined();
    expect(sent.cookie).toBeUndefined();
  });

  test.each(AUTH_STYLES)(
    "sends the key only in the %s style's own headers (#114)",
    async (style) => {
      const { server } = setup();
      server.script(completion("ok"));
      const allowed = allowEndpoint(POLICY, { provider: "llama-cpp", baseUrl: server.baseUrl }, {});
      if (!allowed.ok) throw new Error("synthetic endpoint refused");
      const fetch = guardedFetch(allowed.value, plantedKey(), style, newMeter());
      await fetch(`${server.baseUrl}/chat/completions`, { method: "POST", body: "{}" });
      const sent = server.requests[0]?.headers ?? {};
      const carrying = Object.keys(sent).filter((name) => sent[name]?.includes(PLANTED_KEY));
      expect(carrying.sort()).toEqual(Object.keys(authHeaders(style, PLANTED_KEY)).sort());
    },
  );

  test("refuses a body that is not text", async () => {
    const { server } = setup();
    const { fetch, meter } = guarded(server.baseUrl);
    const body = new Uint8Array([1, 2, 3]);
    await expect(fetch(`${server.baseUrl}/x`, { method: "POST", body })).rejects.toThrow();
    expect(meter.refusal?.code).toBe("INTERNAL_UNEXPECTED");
    expect(server.requests).toHaveLength(0);
  });
});

describe("TLS", () => {
  test("certificates are checked even with NODE_TLS_REJECT_UNAUTHORIZED=0", async () => {
    const server = selfSignedServer();
    const saved = process.env.NODE_TLS_REJECT_UNAUTHORIZED;
    process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
    try {
      // The variable is in effect: a plain fetch now accepts the self-signed certificate.
      expect((await fetch(`${server.baseUrl}/models`)).status).toBe(200);
      const before = server.requests();
      const { fetch: guardedCall } = guarded(server.baseUrl);
      const url = `${server.baseUrl}/chat/completions`;
      await expect(guardedCall(url, { method: "POST", body: "{}" })).rejects.toThrow();
      const { client, outcomes } = setup({ endpoint: localEndpoint(server.baseUrl) });
      const reply = await client.chat({ messages: USER });
      expect(reply).toMatchObject({ ok: false, error: { code: "INTERNAL_MODEL_UNAVAILABLE" } });
      expect(outcomes()).toEqual(["connection_error"]);
      expect(server.requests()).toBe(before);
    } finally {
      if (saved === undefined) delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;
      else process.env.NODE_TLS_REJECT_UNAUTHORIZED = saved;
      server.stop();
    }
  });
});

describe("through the client", () => {
  test.each([301, 302, 307, 308])("a %d redirect is refused, never followed", async (code) => {
    const { server, client, outcomes } = setup();
    const other = otherServer();
    server.script(status(code, { location: `${other.baseUrl}/chat/completions` }));
    other.script(completion("redirected"));
    const reply = await client.chat({ messages: USER });
    expect(reply).toMatchObject({ ok: false, error: { code: "SECURITY_ENDPOINT_NOT_ALLOWED" } });
    expect(other.requests).toHaveLength(0);
    expect(server.requests).toHaveLength(1);
    expect(outcomes()).toEqual(["refused"]);
  });

  test("a refused endpoint is audited with no attempt and never contacted", async () => {
    const { server, client, audit } = setup({
      env: { HTTP_PROXY: "http://proxy.example.com:3128" },
    });
    const reply = await client.chat({ messages: USER });
    expect(reply).toMatchObject({ ok: false, error: { code: "SECURITY_ENDPOINT_NOT_ALLOWED" } });
    expect(server.requests).toHaveLength(0);
    expect(audit.events[0]?.payload).toMatchObject({
      attempts: 0,
      requestBytes: 0,
      outcome: "refused",
    });
  });

  test("a reply over the size limit is cut off and refused", async () => {
    const { server, client, outcomes } = setup();
    server.script(completion("x".repeat(MAX_RESPONSE_BYTES)));
    const reply = await client.chat({ messages: USER });
    expect(reply).toMatchObject({ ok: false, error: { code: "SECURITY_LIMIT_EXCEEDED" } });
    expect(outcomes()).toEqual(["refused"]);
  });

  test("the size limit is per reply: retries do not add up against it", async () => {
    const { server, client, audit } = setup();
    const large = Math.ceil(MAX_RESPONSE_BYTES * 0.6);
    server.script(
      () => new Response("x".repeat(large), { status: 503 }),
      completion("y".repeat(large)),
    );
    expect((await client.chat({ messages: USER })).ok).toBe(true);
    const payload = audit.events[0]?.payload as { responseBytes: number; attempts: number };
    expect(payload.attempts).toBe(2);
    expect(payload.responseBytes).toBeGreaterThan(MAX_RESPONSE_BYTES);
  });
});
