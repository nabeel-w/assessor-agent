import {
  type ApiKeySource,
  type ModelConfigReport,
  type ModelEndpoint,
  type ModelKeyForgetReport,
  ModelRole,
  type ModelTestReport,
  type TierDefault,
} from "@aa/core";

/** Where the key is found, never the key: an environment variable's name is shown on purpose. */
const keyText = (source: ApiKeySource): string => {
  switch (source.from) {
    case "none":
      return "no key";
    case "keychain":
      return "key in the OS keychain";
    case "env":
      return `key from $${source.variable}`;
  }
};

const roleLine = (role: ModelRole, endpoint: ModelEndpoint, hosted: boolean): string =>
  `  ${role.padEnd(12)}${endpoint.provider} ${endpoint.model} at ${endpoint.baseUrl} (${keyText(endpoint.apiKey)})${hosted ? ", hosted" : ""}\n`;

/** The model lines of `aa model list`, `aa model set` and `aa doctor --engagement`. */
export function renderModelLines(report: ModelConfigReport): string {
  const lines = ModelRole.options.map((role) =>
    roleLine(role, report.config[role], report.hosted.includes(role)),
  );
  if (report.config.allowHosted) lines.push("  hosted providers allowed (--allow-hosted)\n");
  if (!report.configured) {
    lines.push(
      '  not set yet: the local server aa init named, asked for model "default", which only llama.cpp accepts; for Ollama or vLLM name the model with aa model set\n',
    );
  }
  return lines.join("");
}

/** `aa model list` and `aa model set`. */
export const renderModelConfigText = (report: ModelConfigReport): string =>
  `Model configuration of engagement ${report.engagementId} (classification ${report.classification}):\n${renderModelLines(report)}`;

/** `aa model test`. */
export const renderModelTestText = (report: ModelTestReport): string => {
  const vectors = report.dimensions === null ? "" : `, vectors of ${report.dimensions} numbers`;
  return `${report.role} model: ${report.provider} at ${report.host} answered in ${report.latencyMs} ms; model ${report.serverModel ?? `${report.model} (the server named none)`}${vectors}.\n`;
};

/** `aa model forget-key`. */
export const renderForgetKeyText = (report: ModelKeyForgetReport): string =>
  report.removed
    ? `Removed the ${report.provider} API key for ${report.host} from the OS keychain (${report.role} model). Set a key again with aa model set before the next call.\n`
    : `The OS keychain held no ${report.provider} API key for ${report.host} (${report.role} model); nothing was removed.\n`;

const defaultLine = (choice: TierDefault): string => {
  const setup =
    choice.mode === "rules-only"
      ? "rules only"
      : `${choice.model ?? "a model the evaluation passes"} with ${choice.prompt}`;
  return `  ${choice.tier.padEnd(12)}${setup} (${choice.status}): ${choice.basis}\n`;
};

/** `aa model defaults`: each hardware tier's recommended setup, chosen by the tuning loop. */
export const renderTierDefaultsText = (defaults: readonly TierDefault[]): string =>
  `Recommended setup per hardware tier, as the evaluation suite picked it:\n${defaults.map(defaultLine).join("")}`;
