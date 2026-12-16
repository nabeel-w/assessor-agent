import { describe, expect, test } from "bun:test";
import { allowEndpoint } from "#src/allow-list.ts";
import { guardedFetch, MAX_RESPONSE_BYTES, newMeter } from "#src/transport.ts";
import { otherServer, setup, USER } from "./client-fixture.ts";
import { completion, status } from "./mock-server.ts";

const POLICY = { classification: "P", allowHosted: false, insecureLan: false } as const;

function guarded(baseUrl: string) {
  const allowed = allowEndpoint(POLICY, { provider: "llama-cpp", baseUrl }, {});
  if (!allowed.ok) throw new Error("synthetic endpoint refused");
  const meter = newMeter();
  return { fetch: guardedFetch(allowed.value, null, meter), meter };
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

  test("refuses a body that is not text", async () => {
    const { server } = setup();
    const { fetch, meter } = guarded(server.baseUrl);
    const body = new Uint8Array([1, 2, 3]);
    await expect(fetch(`${server.baseUrl}/x`, { method: "POST", body })).rejects.toThrow();
    expect(meter.refusal?.code).toBe("INTERNAL_UNEXPECTED");
    expect(server.requests).toHaveLength(0);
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
});
