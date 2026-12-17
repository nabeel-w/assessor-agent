import type { LlmPort } from "#src/index.ts";

/**
 * A model client that throws on every call (principle P5: deterministic work runs with the model
 * client stubbed to throw). `calls` counts the attempts, so a test can also show none was made.
 */
export function throwingLlm(): LlmPort & { readonly calls: () => number } {
  let calls = 0;
  const refuse = (): never => {
    calls += 1;
    throw new Error("the model client is stubbed to throw");
  };
  return {
    chat: refuse,
    stream: refuse,
    embed: refuse,
    calls: () => calls,
  };
}
