import { unwrap } from "@aa/audit/testing";
import { promptVersion } from "@aa/core";
import type { throwingLlm } from "@aa/core/testing";
import type { ModelStep } from "@aa/rules";

/** A model step that asks the stubbed client, as a P5 task's step would. */
export function modelStep(llm: ReturnType<typeof throwingLlm>): ModelStep<string> {
  return {
    step: "Gap proposals",
    engine: { kind: "model", model: "stub", promptVersion: unwrap(promptVersion("gaps@1")) },
    run: async () => {
      const reply = await llm.chat({ messages: [{ role: "user", content: "synthetic" }] });
      return reply.ok ? { ok: true, value: reply.value.content ?? "" } : reply;
    },
  };
}
