import { ModelRole } from "@aa/core";
import { type Environment, probeEndpoint } from "@aa/llm";
import type { DoctorCheck } from "#src/doctor/report.ts";
import type { OpenEngagement } from "#src/engagement/session.ts";
import { activeConfig, endpointPolicy, engagementPolicy } from "#src/model/config.ts";

type OpenedEngagement = Pick<OpenEngagement, "manifest" | "log">;

export const ENDPOINT_OFFLINE: DoctorCheck = {
  name: "endpoint",
  status: "skipped",
  detail: "skipped (--offline)",
};

export const ENDPOINT_NEEDS_ENGAGEMENT: DoctorCheck = {
  name: "endpoint",
  status: "skipped",
  detail: "give --engagement <id> to check its model endpoint",
};

/**
 * Probes each distinct base URL the engagement's chat and embeddings models use, through
 * `@aa/llm`'s allow-list and transport (no key, no evidence): reachable, and over https with a
 * certificate this machine trusts. The first failure fails the check.
 */
export async function checkEndpoint(
  engagement: OpenedEngagement,
  env: Environment,
): Promise<DoctorCheck> {
  const { config } = activeConfig(engagement.log);
  const policy = endpointPolicy(config, engagementPolicy(engagement));
  const endpoints = new Map(ModelRole.options.map((role) => [config[role].baseUrl, config[role]]));
  const answered: string[] = [];
  for (const endpoint of endpoints.values()) {
    const host = new URL(endpoint.baseUrl).host;
    const probed = await probeEndpoint(endpoint, { policy, env });
    if (!probed.ok) {
      return { name: "endpoint", status: "failed", detail: `${host}: ${probed.error.message}` };
    }
    const transport = probed.value.tls ? "TLS certificate valid" : "plain http";
    answered.push(`${host} answered (HTTP ${probed.value.status}, ${transport})`);
  }
  return { name: "endpoint", status: "ok", detail: answered.join("; ") };
}
