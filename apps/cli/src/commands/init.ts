import { Classification } from "@aa/core";
import { type Command, Option } from "@commander-js/extra-typings";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
import { createEngagement } from "#src/engagement/create.ts";
import { renderInitText } from "#src/engagement/render.ts";
import { askInitAnswers, DEFAULT_ENDPOINT } from "#src/engagement/wizard.ts";
import { JSON_HELP, parseIsmVersion } from "#src/options.ts";
import { reportError, writeResult } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";

/**
 * `aa init [--name] [--class] [--ism] [--endpoint] [--no-recovery] [--data-dir] [--json]`: the
 * setup wizard (FR-1). Options answer its questions ahead; at a terminal it asks the rest. The
 * passphrase is asked twice, or read from `AA_PASSPHRASE_FILE`. Needs no model.
 */
export function registerInit(program: Command, deps: CommandDeps): void {
  program
    .command("init")
    .description("create an engagement: name, classification, ISM release, endpoint, passphrase")
    .option("--name <name>", "engagement name (stored encrypted)")
    .addOption(
      new Option("--class <classification>", "system classification").choices(
        Classification.options,
      ),
    )
    .option("--ism <version>", "ISM release to pin (default: newest bundled)", parseIsmVersion)
    .option("--endpoint <url>", `local model server base URL (default: ${DEFAULT_ENDPOINT})`)
    .option("--no-recovery", "make no recovery key (not recommended)")
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", JSON_HELP)
    .action(async (options) => {
      const answers = await askInitAnswers(options, deps);
      if (!answers.ok) {
        reportError(answers.error, options);
        return;
      }
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      writeResult(await createEngagement(dataRoot, answers.value, deps), options, renderInitText);
    });
}
