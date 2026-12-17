import { ModelRole, map, ok, TIER_DEFAULTS } from "@aa/core";
import { type Command, Option } from "@commander-js/extra-typings";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
import { withEngagement } from "#src/engagement/session.ts";
import { askModelChoice } from "#src/model/choice.ts";
import { activeConfig, configReport, engagementPolicy } from "#src/model/config.ts";
import {
  allowHostedOption,
  baseUrlOption,
  keyEnvOption,
  modelOption,
  providerOption,
} from "#src/model/options.ts";
import { prepareConfig, recordConfig } from "#src/model/record.ts";
import {
  renderModelConfigText,
  renderModelTestText,
  renderTierDefaultsText,
} from "#src/model/render.ts";
import { testChatModel } from "#src/model/test-call.ts";
import { ENGAGEMENT_HELP, JSON_HELP } from "#src/options.ts";
import { writeResult } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";

/**
 * `aa model set | list | test` (Appendix B, Amendment A1): choose, show or try the chat and
 * embeddings models of an engagement. Each unlocks the engagement for the one command;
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
    .addOption(
      new Option("--role <role>", "which model to set").choices(ModelRole.options).default("chat"),
    )
    .addOption(modelOption())
    .addOption(baseUrlOption())
    .addOption(keyEnvOption())
    .addOption(allowHostedOption())
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", JSON_HELP)
    .action(async (options) => {
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const result = await withEngagement(dataRoot, options.engagement, deps, async (opened) => {
        const choice = await askModelChoice(options.provider, options, deps.prompter);
        if (!choice.ok) return choice;
        const prepared = prepareConfig(
          activeConfig(opened.log).config,
          options.role,
          choice.value,
          options.allowHosted === true,
          engagementPolicy(opened),
          deps.warn,
        );
        if (!prepared.ok) return prepared;
        const recorded = await recordConfig(prepared.value, opened.log, deps.keyStore);
        return map(recorded, () => configReport(opened));
      });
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
    .description("send one tiny synthetic prompt to the chat model; report latency and model id")
    .requiredOption("--engagement <id>", ENGAGEMENT_HELP)
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", JSON_HELP)
    .action(async (options) => {
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const result = await withEngagement(dataRoot, options.engagement, deps, (opened) =>
        testChatModel(opened, deps),
      );
      writeResult(result, options, renderModelTestText);
    });

  model
    .command("defaults")
    .description("show the recommended model and prompt per hardware tier, and why")
    .option("--json", JSON_HELP)
    .action((options) => {
      writeResult(ok(TIER_DEFAULTS), options, renderTierDefaultsText);
    });
}
