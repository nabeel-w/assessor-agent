import { expect, test } from "bun:test";
import type { ProviderConfig } from "@aa/core";
import { auditedEngagement, unwrap } from "./support.ts";

const endpoint = (model: string) => ({
  provider: "llama-cpp" as const,
  baseUrl: "http://127.0.0.1:8080/v1",
  model,
  apiKey: { from: "none" as const },
});
const config = (model: string): ProviderConfig => ({
  chat: endpoint(model),
  embeddings: endpoint("synthetic-embeddings"),
  allowHosted: false,
});

test("the model configuration is the newest model.configured entry, after a reopen too", async () => {
  const engagement = await auditedEngagement(2);
  expect(engagement.log.modelConfig).toBeNull();
  for (const model of ["synthetic-first", "synthetic-second"]) {
    const payload = { config: config(model) };
    unwrap(await engagement.log.append("assessor", { action: "model.configured", payload }));
    expect(engagement.log.modelConfig).toEqual(config(model));
  }
  unwrap(
    await engagement.log.append("system", {
      action: "engagement.locked",
      payload: { reason: "exit" },
    }),
  );
  const reopened = unwrap(await engagement.reopen());
  expect(reopened.modelConfig).toEqual(config("synthetic-second"));
});
