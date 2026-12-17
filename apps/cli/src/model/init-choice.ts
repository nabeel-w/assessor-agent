import {
  type Classification,
  type ModelEndpointUrl,
  ModelProvider,
  ok,
  type Result,
} from "@aa/core";
import { providerProfile } from "@aa/llm";
import { askModelChoice, type ModelChoiceOptions } from "#src/model/choice.ts";
import { baselineConfig } from "#src/model/config.ts";
import { type PreparedConfig, prepareConfig } from "#src/model/record.ts";
import type { Prompter } from "#src/prompt/prompter.ts";

/** `aa init`'s model options: `--provider` and `--allow-hosted` with the shared choice options. */
export interface InitModelOptions extends ModelChoiceOptions {
  readonly provider?: ModelProvider | undefined;
  readonly allowHosted?: boolean | undefined;
}

/** What the init wizard already knows when it asks about the model. */
export interface InitModelContext {
  readonly classification: Classification;
  readonly endpoint: ModelEndpointUrl;
  readonly insecureLan: boolean;
  readonly prompter: Prompter;
  readonly warn: (line: string) => void;
}

const isLocal = (provider: ModelProvider) => providerProfile(provider).base.kind === "default";
const LOCAL = "local";

/**
 * The provider `aa init` sets up for chat: `--provider`, else, at a terminal on an NC engagement
 * only, local (the default) or one of the hosted providers; else none (the local server).
 */
async function askProvider(
  options: InitModelOptions,
  context: InitModelContext,
): Promise<Result<ModelProvider | null>> {
  if (options.provider !== undefined) return ok(options.provider);
  if (!context.prompter.interactive || context.classification !== "NC") return ok(null);
  const hosted = ModelProvider.options.filter((provider) => !isLocal(provider));
  const picked = await context.prompter.select({
    message: "Chat model",
    choices: [
      { value: LOCAL, label: "the local model server (default)" },
      ...hosted.map((provider) => ({ value: provider, label: `${provider} (hosted, NC only)` })),
    ],
    initialValue: LOCAL,
  });
  if (!picked.ok) return picked;
  return ok(picked.value === LOCAL ? null : ModelProvider.parse(picked.value));
}

/**
 * The chat model `aa init` records (Amendment A1, A1-T4): null keeps the local server the wizard
 * asked for, with no entry; a chosen provider is checked like `aa model set` (a hosted one needs
 * `--allow-hosted` and an NC engagement, else exit 2), with embeddings left on the local server.
 * A local provider's base URL is the wizard's endpoint unless `--base-url` gives another.
 */
export async function askInitModel(
  options: InitModelOptions,
  context: InitModelContext,
): Promise<Result<PreparedConfig | null>> {
  const provider = await askProvider(options, context);
  if (!provider.ok) return provider;
  if (provider.value === null) return ok(null);
  const baseUrl = options.baseUrl ?? (isLocal(provider.value) ? context.endpoint : undefined);
  const choice = await askModelChoice(provider.value, { ...options, baseUrl }, context.prompter);
  if (!choice.ok) return choice;
  return prepareConfig(
    baselineConfig(context.endpoint),
    "chat",
    choice.value,
    options.allowHosted === true,
    context,
    context.warn,
  );
}
