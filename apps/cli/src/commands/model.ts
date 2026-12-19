import { ModelRole, ok, TIER_DEFAULTS } from "@aa/core";
import { type Command, Option } from "@commander-js/extra-typings";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
import { withEngagement } from "#src/engagement/session.ts";
import { configReport } from "#src/model/config.ts";
import { forgetModelKey } from "#src/model/forget-key.ts";
import {
  allowHostedOption,
  baseUrlOption,
  keyEnvOption,
  modelOption,
  providerOption,
} from "#src/model/options.ts";
import {
  renderForgetKeyText,
  renderModelConfigText,
  renderModelTestText,
  renderTierDefaultsText,
} from "#src/model/render.ts";
import { setModel } from "#src/model/set.ts";
import { runModelTest } from "#src/model/test-call.ts";
import { ENGAGEMENT_HELP, JSON_HELP } from "#src/options.ts";
import { writeResult } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";

const roleOption = (help: string) =>
  new Option("--role <role>", help).choices(ModelRole.options).default("chat");

/**
 * `aa model set | list | test | forget-key` (Appendix B, Amendment A1): choose, show or try the
 * chat and embeddings models of an engagement, or remove a role's keychain API key (#128). Each
 * unlocks the engagement for the one command;
 * `aa model defaults` needs none and shows each hardware tier's recommendation (P5-T6). The
 * configuration is kept only in the sealed audit log (`model.configured`), never in
 * `engagement.toml`; keys only in the OS keychain or a variable named at run time.
 */
export function registerModel(program: Command, deps: CommandDeps): void {
  const model = program
    .command("model")
    .description("choose, list or test the chat and embeddings models");

  model
    .command("set")
    .description("choose the model for one role; hosted providers need --allow-hosted (NC only)")
    .requiredOption("--engagement <id>", ENGAGEMENT_HELP)
    .addOption(providerOption("model server or hosted provider").makeOptionMandatory())
    .addOption(roleOption("which model to set"))
    .addOption(modelOption())
    .addOption(baseUrlOption())
    .addOption(keyEnvOption())
    .addOption(allowHostedOption())
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", JSON_HELP)
    .action(async (options) => {
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const request = {
        role: options.role,
        provider: options.provider,
        options,
        allowHosted: options.allowHosted === true,
      };
      const result = await withEngagement(dataRoot, options.engagement, deps, (opened) =>
        setModel(opened, deps, request),
      );
      writeResult(result, options, renderModelConfigText);
    });

  model
    .command("list")
    .description("show the chat and embeddings models in force (never a key)")
    .requiredOption("--engagement <id>", ENGAGEMENT_HELP)
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", JSON_HELP)
    .action(async (options) => {
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const result = await withEngagement(dataRoot, options.engagement, deps, (opened) =>
        Promise.resolve(ok(configReport(opened))),
      );
      writeResult(result, options, renderModelConfigText);
    });

  model
    .command("test")
    .description("send one tiny synthetic call to a model; report latency and model id")
    .requiredOption("--engagement <id>", ENGAGEMENT_HELP)
    .addOption(roleOption("which model to test"))
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", JSON_HELP)
    .action(async (options) => {
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const result = await withEngagement(dataRoot, options.engagement, deps, (opened) =>
        runModelTest(opened, options.role, deps),
      );
      writeResult(result, options, renderModelTestText);
    });

  model
    .command("forget-key")
    .description("remove the API key the OS keychain holds for a role's provider (audited)")
    .requiredOption("--engagement <id>", ENGAGEMENT_HELP)
    .addOption(roleOption("whose key to remove"))
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", JSON_HELP)
    .action(async (options) => {
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const result = await withEngagement(dataRoot, options.engagement, deps, (opened) =>
        forgetModelKey(opened, options.role, deps),
      );
      writeResult(result, options, renderForgetKeyText);
    });

  model
    .command("defaults")
    .description("show the recommended model and prompt per hardware tier, and why")
    .option("--json", JSON_HELP)
    .action((options) => {
      writeResult(ok(TIER_DEFAULTS), options, renderTierDefaultsText);
    });
}
