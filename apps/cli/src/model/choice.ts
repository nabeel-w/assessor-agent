import {
  type AaError,
  ApiKey,
  type ApiKeySource,
  aaError,
  err,
  ModelEndpoint,
  type ModelProvider,
  map,
  ok,
  type Result,
} from "@aa/core";
import { providerProfile } from "@aa/llm";
import type { Prompter } from "#src/prompt/prompter.ts";

/** The options that choose one role's model (`aa model set`, and `aa init` for chat). */
export interface ModelChoiceOptions {
  readonly model?: string | undefined;
  readonly baseUrl?: string | undefined;
  /** `--key-env <VAR>`: the environment variable read for the key at run time. */
  readonly keyEnv?: string | undefined;
}

/** One role's endpoint, and a key typed at the terminal for the OS keychain, if one was. */
export interface ModelChoice {
  readonly endpoint: ModelEndpoint;
  /** Stored only once the whole configuration passed its checks; never written anywhere else. */
  readonly typedKey: ApiKey | null;
}

const needs = (option: string): AaError =>
  aaError("USER_INVALID_ARGUMENT", `${option} is required when there is no terminal to ask on`);
const BAD_CHOICE = aaError(
  "USER_INVALID_ARGUMENT",
  "The model choice is invalid: check the base URL (http(s), no user name, query or fragment), the model name and the key variable (A-Z, 0-9 and _, not AA_)",
);

/** The given value, else the answer at the terminal, else `missing`. */
const given = (
  value: string | undefined,
  prompter: Prompter,
  message: string,
  missing: AaError,
): Promise<Result<string>> => {
  if (value !== undefined) return Promise.resolve(ok(value));
  return prompter.interactive ? prompter.text({ message }) : Promise.resolve(err(missing));
};

/** The base URL: given, the registry's, or (`openai-compatible`) asked. */
function baseUrlOf(
  provider: ModelProvider,
  options: ModelChoiceOptions,
  prompter: Prompter,
): Promise<Result<string>> {
  const base = providerProfile(provider).base;
  const fallback = base.kind === "user" ? undefined : base.url;
  return given(options.baseUrl ?? fallback, prompter, "Base URL", needs("--base-url"));
}

interface KeyAnswer {
  readonly source: ApiKeySource;
  readonly typedKey: ApiKey | null;
}

type KeyWay = "env" | "keychain" | "none";

/**
 * Where the key is found. `--key-env` names the variable. A local server needs none. Otherwise,
 * at a terminal, the assessor picks the provider's usual variable (or names one), or types the
 * key for the OS keychain (masked, never echoed); with no terminal, the provider's usual variable,
 * or none for `openai-compatible`. The key itself is never an option, so it is not in shell history.
 */
async function keyOf(
  provider: ModelProvider,
  options: ModelChoiceOptions,
  prompter: Prompter,
): Promise<Result<KeyAnswer>> {
  const env = (variable: string) =>
    ({ source: { from: "env", variable }, typedKey: null }) as KeyAnswer;
  if (options.keyEnv !== undefined) return ok(env(options.keyEnv));
  const profile = providerProfile(provider);
  const none: KeyAnswer = { source: { from: "none" }, typedKey: null };
  if (profile.base.kind === "default") return ok(none);
  const usual = profile.keyVariable;
  if (!prompter.interactive) return ok(usual === null ? none : env(usual));
  const choices: { value: KeyWay; label: string }[] = [
    { value: "env", label: `an environment variable${usual === null ? "" : ` (${usual})`}` },
    { value: "keychain", label: "the OS keychain (type the key now)" },
  ];
  if (usual === null) choices.push({ value: "none", label: "no key" });
  const way = await prompter.select({ message: "Where is the API key?", choices });
  if (!way.ok) return way;
  if (way.value === "none") return ok(none);
  if (way.value === "env") {
    const variable = await given(usual ?? undefined, prompter, "Variable name", needs("--key-env"));
    return map(variable, env);
  }
  const typed = await prompter.password({ message: "API key (stored in the OS keychain)" });
  if (!typed.ok) return typed;
  return map(ApiKey.from(typed.value.trim()), (key) => ({
    source: { from: "keychain" },
    typedKey: key,
  }));
}

/**
 * One role's endpoint for `provider`, from the options and, at a terminal, the questions they
 * leave open: base URL (the registry's unless `openai-compatible`), model name, key source. The
 * caller checks the whole configuration (`checkConfig`) before anything is stored.
 */
export async function askModelChoice(
  provider: ModelProvider,
  options: ModelChoiceOptions,
  prompter: Prompter,
): Promise<Result<ModelChoice>> {
  const baseUrl = await baseUrlOf(provider, options, prompter);
  if (!baseUrl.ok) return baseUrl;
  const model = await given(options.model, prompter, "Model name", needs("--model"));
  if (!model.ok) return model;
  const key = await keyOf(provider, options, prompter);
  if (!key.ok) return key;
  const endpoint = ModelEndpoint.safeParse({
    provider,
    baseUrl: baseUrl.value.trim(),
    model: model.value.trim(),
    apiKey: key.value.source,
  });
  return endpoint.success
    ? ok({ endpoint: endpoint.data, typedKey: key.value.typedKey })
    : err(BAD_CHOICE);
}
