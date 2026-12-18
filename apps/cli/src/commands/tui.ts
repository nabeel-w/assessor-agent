import { aaError } from "@aa/core";
import type { Command } from "@commander-js/extra-typings";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
import { idleMinutes } from "#src/engagement/idle.ts";
import { ENGAGEMENT_HELP } from "#src/options.ts";
import { reportError } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";
import { shouldUseColor } from "#src/terminal.ts";

const NEEDS_TERMINAL = aaError(
  "USER_INVALID_ARGUMENT",
  "aa tui is interactive and needs a terminal for input and output; run the aa commands one by one instead",
);

/**
 * `aa tui [--engagement <id>]` (P12): the interactive app. One engagement stays open behind the
 * idle lock while the assessor asks questions, chooses models and runs every command from one
 * screen. It needs a terminal; it locks the engagement when it closes.
 */
export function registerTui(program: Command, deps: CommandDeps): void {
  program
    .command("tui", { isDefault: deps.appTerminal.interactive })
    .description(
      "open the interactive app: chat with the evidence, choose models, run every command",
    )
    .option("--engagement <id>", `${ENGAGEMENT_HELP}: unlock it first, instead of the picker`)
    .option("--data-dir <path>", DATA_DIR_HELP)
    .action(async (options) => {
      if (!deps.appTerminal.interactive) return reportError(NEEDS_TERMINAL, {});
      const minutes = idleMinutes(deps.env);
      if (!minutes.ok) return reportError(minutes.error, {});
      const { runTui } = await import("#src/tui/run.ts");
      await runTui(deps, {
        dataRoot: dataRootFrom(options.dataDir, deps.env),
        engagement: options.engagement,
        idleMinutes: minutes.value,
        color: shouldUseColor(deps.env, true),
      });
    });
}
