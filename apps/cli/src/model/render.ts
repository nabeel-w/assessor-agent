import {
  type ApiKeySource,
  type ModelConfigReport,
  type ModelEndpoint,
  ModelRole,
  type ModelTestReport,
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
    lines.push("  not set yet: the local server aa init named; choose one with aa model set\n");
  }
  return lines.join("");
}

/** `aa model list` and `aa model set`. */
export const renderModelConfigText = (report: ModelConfigReport): string =>
  `Model configuration of engagement ${report.engagementId} (classification ${report.classification}):\n${renderModelLines(report)}`;

/** `aa model test`. */
export const renderModelTestText = (report: ModelTestReport): string =>
  `${report.provider} at ${report.host} answered in ${report.latencyMs} ms; model ${report.serverModel ?? `${report.model} (the server named none)`}.\n`;
