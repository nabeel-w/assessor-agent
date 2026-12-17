import { afterEach, describe, expect, test } from "bun:test";
import { PROPOSE_PROMPT } from "@aa/agent";
import {
  type Classification,
  type EvalLabels,
  EXIT_CODE,
  exitCodeFor,
  type MatrixEntry,
  ModelEndpoint,
  type ModelProvider,
  ok,
} from "@aa/core";
import type { EndpointPolicy } from "@aa/llm";
import { type MockModelServer, mockModelServer, routeHostedTo } from "@aa/llm/testing";
import { errorCode, unwrap } from "@aa/store/testing";
import { readLabels } from "#src/labels.ts";
import { withPackEngagement } from "#src/matrix/engagement.ts";
import { runEntry } from "#src/matrix/entry.ts";
import { checkEntry, entryModels } from "#src/matrix/models.ts";

import { runMatrix } from "#src/matrix/run.ts";
import { LABELS_DIR } from "../support/pack/fixtures.ts";
import { always, citingFirstSpan, entry, matrixOf, scriptedModel, shownIn } from "./support.ts";

/**
 * A1-T5 (SR-11): egress of the model matrix with hosted providers, offline. Every request the
 * runner makes goes through `fetch`, which `routeHostedTo` replaces for the test: it records the
 * URL asked for and answers from a mock server on 127.0.0.1, so nothing reaches a real host. Owner
 * decision on #110: only Gemini is ever called live (by the evaluation workflow); every hosted
 * provider, Gemini included, is covered here with scripted replies and synthetic keys.
 */

const labels = unwrap(await readLabels(LABELS_DIR));
const labelledPaths = new Set(labels.files.map((file) => file.path));

/** Each hosted provider at its endpoint, with a synthetic key of its own in its own variable. */
const HOSTED: readonly { provider: ModelProvider; baseUrl: string }[] = [
  { provider: "openai", baseUrl: "https://api.openai.com/v1/" },
  { provider: "anthropic", baseUrl: "https://api.anthropic.com/v1/" },
  { provider: "gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai/" },
  { provider: "openrouter", baseUrl: "https://openrouter.ai/api/v1/" },
  { provider: "openai-compatible", baseUrl: "https://api.groq.com/openai/v1/" },
];

const variableOf = (provider: ModelProvider) =>
  `SYNTHETIC_${provider.replaceAll("-", "_").toUpperCase()}_KEY`;
const keyOf = (provider: ModelProvider) => `sk-synthetic-${provider}-0123456789`;
const ENV = Object.fromEntries(
  HOSTED.map(({ provider }) => [variableOf(provider), keyOf(provider)]),
);

const hostedEntry = (provider: ModelProvider, baseUrl: string): MatrixEntry =>
  entry(
    provider,
    ModelEndpoint.parse({
      provider,
      baseUrl,
      model: `synthetic-${provider}-model`,
      apiKey: { from: "env", variable: variableOf(provider) },
    }),
    { tier: "hosted" },
  );

const ENTRIES = HOSTED.map(({ provider, baseUrl }) => hostedEntry(provider, baseUrl));
const CLASSIFIED: readonly Classification[] = ["OS", "P", "S", "TS"];

let server: MockModelServer;
afterEach(() => server?.stop());

describe("hosted providers on the NC evaluation engagement", () => {
  test("each entry's traffic goes only to its own provider's host, over https, with its own key", async () => {
    server = mockModelServer();
    always(
      server,
      scriptedModel(({ evidence }) => citingFirstSpan(evidence)),
    );
    const route = routeHostedTo(server);
    const matrix = matrixOf(true, ...ENTRIES);
    unwrap(await runMatrix({ matrix, controls: ["ISM-0041"], env: ENV }));

    // Every request the server saw came through the route: none went anywhere unrecorded.
    expect(route.asked.length).toBeGreaterThanOrEqual(ENTRIES.length);
    expect(server.requests).toHaveLength(route.asked.length);
    const keyByOrigin = new Map(
      HOSTED.map(({ provider, baseUrl }) => [new URL(baseUrl).origin, keyOf(provider)]),
    );
    route.asked.forEach((asked, at) => {
      const url = new URL(asked);
      expect(url.protocol).toBe("https:");
      expect(keyByOrigin.has(url.origin)).toBe(true);
      expect(HOSTED.some(({ baseUrl }) => asked === `${baseUrl}chat/completions`)).toBe(true);
      const sent = server.requests[at];
      expect(sent?.headers.authorization).toBe(`Bearer ${keyByOrigin.get(url.origin)}`);
      const body = JSON.stringify(sent?.body);
      for (const { provider } of HOSTED) expect(body).not.toContain(keyOf(provider));
      for (const span of shownIn(sent?.body).evidence) {
        expect(labelledPaths.has(span.file)).toBe(true);
      }
    });
    const contacted = new Set(route.asked.map((asked) => new URL(asked).origin));
    expect(contacted).toEqual(new Set(keyByOrigin.keys()));
  }, 60_000);

  test("the run and its report record the provider, the model id and the prompt version", async () => {
    server = mockModelServer();
    always(
      server,
      scriptedModel(({ evidence }) => citingFirstSpan(evidence)),
    );
    routeHostedTo(server);
    const [openai, anthropic] = ENTRIES as [MatrixEntry, MatrixEntry];
    const matrix = matrixOf(true, openai, anthropic);
    const output = unwrap(await runMatrix({ matrix, controls: ["ISM-0041"], env: ENV }));
    output.runs.forEach((run, at) => {
      const { chat } = matrix.entries[at] as MatrixEntry;
      const made = {
        provider: chat.provider,
        model: chat.model,
        promptVersions: { propose: PROPOSE_PROMPT.version },
      };
      expect(run.run).toMatchObject(made);
      expect(output.result.entries[at]?.report.run).toMatchObject(made);
      expect(output.result.entries[at]?.tier).toBe("hosted");
    });
  }, 60_000);
});

describe("hosted providers on a classified engagement", () => {
  test.each(CLASSIFIED)("a %s engagement refuses every hosted entry at setup, exit 2", (level) => {
    const policy: EndpointPolicy = { classification: level, allowHosted: true, insecureLan: false };
    for (const hosted of ENTRIES) {
      const refused = checkEntry(hosted, policy, ENV);
      expect(errorCode(refused)).toBe("SECURITY_HOSTED_PROVIDER_REFUSED");
      if (!refused.ok) expect(exitCodeFor(refused.error.code)).toBe(EXIT_CODE.security);
    }
  });

  test("an OS engagement sends nothing to any hosted provider, refused before every call", async () => {
    server = mockModelServer();
    const route = routeHostedTo(server);
    // The labels' schema pins the pack to NC, so the same pack is relabelled OS by a cast: the
    // engagement is then created as OS and the policy is read from it, as `runMatrix` does.
    const classification: Classification = "OS";
    const os = { ...labels, pack: { ...labels.pack, classification } } as unknown as EvalLabels;
    const policy: EndpointPolicy = {
      classification: os.pack.classification,
      allowHosted: true,
      insecureLan: false,
    };
    const refusals = await withPackEngagement(os, "https://api.openai.com/v1/", async (pack) => {
      const codes: string[] = [];
      for (const hosted of ENTRIES) {
        const deps = { policy, env: ENV, dryRun: false, log: pack.log };
        const models = unwrap(await entryModels(hosted, deps));
        const run = await runEntry(pack, os, models, {
          label: hosted.label,
          prompt: PROPOSE_PROMPT,
          startedAt: "2026-12-17T00:00:00Z",
          controls: os.controls.slice(0, 1),
          scope: undefined,
        });
        codes.push(run.ok ? "sent" : run.error.code);
      }
      return ok(codes);
    });
    expect(unwrap(refusals)).toEqual(ENTRIES.map(() => "SECURITY_HOSTED_PROVIDER_REFUSED"));
    expect(route.asked).toEqual([]);
    expect(server.requests).toHaveLength(0);
  }, 60_000);
});
