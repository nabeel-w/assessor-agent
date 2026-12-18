import { aaError, err, ok, type Result } from "@aa/core";
import type { Command } from "@commander-js/extra-typings";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
import { destroyEngagement } from "#src/engagement/destroy.ts";
import { PUBLIC_KEY_HELP, parsePublicKey } from "#src/engagement/pin.ts";
import { renderDestroyText } from "#src/engagement/render.ts";
import { ENGAGEMENT_HELP, JSON_HELP } from "#src/options.ts";
import { reportError, writeResult } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";
import type { Prompter } from "#src/prompt/prompter.ts";

const NOT_CONFIRMED = aaError("USER_INVALID_ARGUMENT", "Not destroyed: the id typed did not match");
const NEEDS_YES = aaError(
  "USER_INVALID_ARGUMENT",
  "aa destroy cannot be undone: pass --yes when there is no terminal to confirm on",
);

/** `--yes`, or the engagement id typed back at the terminal. */
export async function confirmDestroy(
  engagementId: string,
  yes: boolean,
  prompter: Prompter,
): Promise<Result<void>> {
  if (yes) return ok(undefined);
  if (!prompter.interactive) return err(NEEDS_YES);
  const typed = await prompter.text({
    message: `This erases engagement ${engagementId} for good. Type its id to confirm`,
  });
  if (!typed.ok) return typed;
  return typed.value.trim() === engagementId ? ok(undefined) : err(NOT_CONFIRMED);
}

/**
 * `aa destroy --engagement <id> [--yes] [--recovery] [--public-key] [--data-dir] [--json]`
 * (SR-13): asks for the passphrase (or `--recovery` for the recovery code; the keychain alone is
 * not enough), keeps a signed destruction record outside the engagement folder, erases the
 * wrapped keys, then the files. Without `--yes`, the id must be typed back at the terminal first.
 * A re-run that finishes an erase an earlier run left (no secret needed then) checks the kept
 * record against the key pinned in the OS keychain, or, where none is pinned, `--public-key`.
 */
export function registerDestroy(program: Command, deps: CommandDeps): void {
  program
    .command("destroy")
    .description("erase an engagement's keys and files on this device; keep a signed record")
    .requiredOption("--engagement <id>", ENGAGEMENT_HELP)
    .option("--yes", "do not ask to confirm (needed when there is no terminal)")
    .option("--recovery", "unlock with the recovery code instead of the passphrase")
    .option(
      "--public-key <base64>",
      `${PUBLIC_KEY_HELP}; needed to finish an interrupted destroy where no OS keychain pins it`,
    )
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", JSON_HELP)
    .action(async (options) => {
      const publicKey = parsePublicKey(options.publicKey);
      if (!publicKey.ok) {
        reportError(publicKey.error, options);
        return;
      }
      const confirmed = await confirmDestroy(
        options.engagement,
        options.yes === true,
        deps.prompter,
      );
      if (!confirmed.ok) {
        reportError(confirmed.error, options);
        return;
      }
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const destroyed = await destroyEngagement(
        dataRoot,
        options.engagement,
        { recovery: options.recovery === true, publicKey: publicKey.value },
        deps,
      );
      writeResult(destroyed, options, renderDestroyText);
    });
}
