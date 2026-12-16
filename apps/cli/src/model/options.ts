import { ModelProvider } from "@aa/core";
import { Option } from "@commander-js/extra-typings";

/**
 * The options that choose a model, shared by `aa model set` and `aa init` (one definition each).
 * There is no option for the key itself, so it never lands in shell history: it is read from the
 * variable `--key-env` names at run time, or typed at the terminal for the OS keychain.
 */
export const providerOption = (help: string) =>
  new Option("--provider <id>", help).choices(ModelProvider.options);
export const modelOption = () =>
  new Option("--model <name>", "model name as the provider spells it");
export const baseUrlOption = () =>
  new Option(
    "--base-url <url>",
    "base URL (default: the provider's own; needed for openai-compatible)",
  );
export const keyEnvOption = () =>
  new Option("--key-env <var>", "environment variable that holds the API key, read at run time");
export const allowHostedOption = () =>
  new Option(
    "--allow-hosted",
    "allow a hosted provider (NC engagements only; printed as a warning and audited)",
  );
