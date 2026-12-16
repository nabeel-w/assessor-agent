import { Classification, EXIT_CODE, err } from "@aa/core";
import { ingestEvidence, sandboxParser } from "@aa/ingest";
import { mediaTypeForName } from "@aa/parse";
import { type Command, Option } from "@commander-js/extra-typings";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
import { closeEngagement, openEngagement } from "#src/engagement/session.ts";
import { renderIngestText } from "#src/ingest/render.ts";
import { ENGAGEMENT_HELP, JSON_HELP } from "#src/options.ts";
import { reportError, writeResult } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";

/** The exit status of a process ended by SIGINT, as a shell reports it. */
const INTERRUPTED = 130;

/** Shows `done of total` on one line of an interactive stderr; nothing anywhere else. */
function progressLine(enabled: boolean) {
  return {
    show: (done: number, total: number) => {
      if (enabled) process.stderr.write(`\r  ingesting ${done} of ${total} files`);
    },
    clear: () => {
      if (enabled) process.stderr.write("\r\u001b[2K");
    },
  };
}

/**
 * `aa ingest <path> --engagement <id> [--label] [--from] [--include-hidden] [--recovery]
 * [--data-dir] [--json]` (FR-10 to FR-13): unlocks the engagement, takes a folder or file of
 * evidence into it (@aa/ingest: hashed, copied encrypted, parsed in the sandbox, chunked,
 * audited) and locks it again. Progress shows on stderr at a terminal, as counts only. Ctrl-C
 * stops after the file in hand and reports what was done; a second Ctrl-C ends at once. Either
 * way, running the same command again carries on. Exits 0 when every file was taken (files that
 * gave no text are listed), 1 when the run stopped early.
 */
export function registerIngest(program: Command, deps: CommandDeps): void {
  program
    .command("ingest")
    .description("take a folder or file of evidence into the engagement, encrypted and parsed")
    .argument("<path>", "the evidence folder or file (originals are only read, never changed)")
    .requiredOption("--engagement <id>", ENGAGEMENT_HELP)
    .addOption(
      new Option(
        "--label <classification>",
        "classification of this evidence (default: the engagement's)",
      ).choices(Classification.options),
    )
    .option("--from <supplier>", "who supplied the evidence, such as the client's ISSO")
    .option("--include-hidden", "also take files and folders whose names start with a dot")
    .option("--recovery", "unlock with the recovery code instead of the keychain or passphrase")
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", JSON_HELP)
    .action(async (path, options) => {
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const method = options.recovery === true ? "recovery" : "any";
      const opened = await openEngagement(dataRoot, options.engagement, method, deps);
      if (!opened.ok) {
        reportError(opened.error, options);
        return;
      }
      const stop = new AbortController();
      // Removing the listener inside it would end the process on this same signal (Bun), so
      // the listener stays and ends the process itself on the second Ctrl-C.
      const onInterrupt = () => {
        if (stop.signal.aborted) process.exit(INTERRUPTED);
        deps.warn("\naa: stopping after the file in hand (Ctrl-C again to end now)\n");
        stop.abort();
      };
      process.on("SIGINT", onInterrupt);
      const progress = progressLine(process.stderr.isTTY === true && options.json !== true);
      const ingested = await ingestEvidence({
        store: opened.value.store,
        log: opened.value.log,
        path,
        parse: sandboxParser({ command: deps.parseCommand }),
        claimMediaType: mediaTypeForName,
        label: options.label,
        suppliedBy: options.from,
        includeHidden: options.includeHidden,
        clock: deps.clock,
        signal: stop.signal,
        onProgress: ({ done, total }) => progress.show(done, total),
      });
      progress.clear();
      process.off("SIGINT", onInterrupt);
      const closed = await closeEngagement(opened.value, "exit");
      const report = ingested.ok && !closed.ok ? err(closed.error) : ingested;
      writeResult(report, options, renderIngestText);
      if (report.ok && !report.value.complete) process.exitCode = EXIT_CODE.user;
    });
}
