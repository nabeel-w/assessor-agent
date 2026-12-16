import { z } from "zod";
import { ModelProvider } from "#src/constants.ts";
import { EngagementId } from "#src/ids.ts";
import { Classification } from "#src/schemas/ism.ts";
import { ModelName, ModelRole, ProviderConfig } from "#src/schemas/model-provider.ts";

/**
 * `--json` output of `aa model set | list | test` (Amendment A1, A1-T4). None holds an API key:
 * the config names only where the key is found, and an environment variable's name is shown
 * because any variable can be named.
 */

/** `aa model list --json` and `aa model set --json`: the configuration in force. */
export const ModelConfigReport = z.strictObject({
  engagementId: EngagementId,
  classification: Classification,
  /** False while no `aa model set` (or init choice) was made: the local server `aa init` named. */
  configured: z.boolean(),
  config: ProviderConfig,
  /** The roles whose endpoint is hosted (not loopback, private or link-local). */
  hosted: z.array(ModelRole),
});
export type ModelConfigReport = z.infer<typeof ModelConfigReport>;

/** `aa model test --json`: one tiny synthetic prompt to the chat model. */
export const ModelTestReport = z.strictObject({
  engagementId: EngagementId,
  provider: ModelProvider,
  host: z.string(),
  model: ModelName,
  /** The model id the server reported, or null when it named none. */
  serverModel: z.string().nullable(),
  latencyMs: z.int().nonnegative(),
});
export type ModelTestReport = z.infer<typeof ModelTestReport>;
