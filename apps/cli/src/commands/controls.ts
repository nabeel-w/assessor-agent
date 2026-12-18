import { diffReleases, listControls } from "@aa/controls";
import { aaError, Classification, err, normaliseIsmId, ScopeReason } from "@aa/core";
import { Argument, type Command, InvalidArgumentError, Option } from "@commander-js/extra-typings";
import { markScope, reportChanges, scopeList } from "#src/controls/engagement.ts";
import {
  renderControlsText,
  renderDiffText,
  renderPinnedDiffText,
  renderScopeText,
} from "#src/controls/render.ts";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
import { withEngagement } from "#src/engagement/session.ts";
import { ENGAGEMENT_HELP, JSON_HELP, parseIsmVersion } from "#src/options.ts";
import { writeResult } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";

export function parseIsmId(value: string) {
  const id = normaliseIsmId(value);
  if (id === undefined) throw new InvalidArgumentError("expected an ISM id such as ISM-1507");
  return id;
}

export function parseReason(value: string) {
  const reason = ScopeReason.safeParse(value);
  if (!reason.success) throw new InvalidArgumentError("expected one line of up to 2000 characters");
  return reason.data;
}

const NO_FROM = aaError(
  "USER_INVALID_ARGUMENT",
  "Give the older release with --from, or an engagement to report from its pin with --engagement",
);

/** `aa controls diff`: what changed between two releases, or from an engagement's pin (FR-3). */
function registerDiff(controls: Command, deps: CommandDeps): void {
  controls
    .command("diff")
    .description("show which controls changed between two bundled ISM releases")
    .addOption(
      new Option("--from <version>", "the older release")
        .argParser(parseIsmVersion)
        .conflicts("engagement"),
    )
    .option("--to <version>", "the newer release (default: newest bundled)", parseIsmVersion)
    .option("--engagement <id>", "report from this engagement's pinned release, and audit it")
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", JSON_HELP)
    .action(async (options) => {
      if (options.engagement === undefined) {
        const diff =
          options.from === undefined ? err(NO_FROM) : diffReleases(deps, options.from, options.to);
        writeResult(diff, options, renderDiffText);
        return;
      }
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const result = await withEngagement(dataRoot, options.engagement, deps, (opened) =>
        reportChanges(opened, deps, options.to),
      );
      writeResult(result, options, renderPinnedDiffText);
    });
}

/** `aa controls scope set|list`: the assessor's scope marks on the pinned release (FR-4). */
function registerScope(controls: Command, deps: CommandDeps): void {
  const scope = controls.command("scope").description("mark controls in or out of scope");
  scope
    .command("set")
    .description("mark a control of the engagement's baseline in or out of scope, with a reason")
    .addArgument(new Argument("<ism-id>", "control id, for example ISM-1507").argParser(parseIsmId))
    .addArgument(new Argument("<scope>", "in or out").choices(["in", "out"] as const))
    .requiredOption("--reason <text>", "why, as the CAF asks (kept encrypted)", parseReason)
    .requiredOption("--engagement <id>", ENGAGEMENT_HELP)
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", JSON_HELP)
    .action(async (ismId, inOrOut, options) => {
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const change = { ismId, inScope: inOrOut === "in", reason: options.reason };
      const result = await withEngagement(dataRoot, options.engagement, deps, (opened) =>
        markScope(opened, deps, change),
      );
      writeResult(result, options, renderScopeText);
    });
  scope
    .command("list")
    .description("list the controls marked in or out of scope, with their reasons")
    .requiredOption("--engagement <id>", ENGAGEMENT_HELP)
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", JSON_HELP)
    .action(async (options) => {
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const result = await withEngagement(dataRoot, options.engagement, deps, scopeList);
      writeResult(result, options, renderScopeText);
    });
}

/**
 * `aa controls list|diff|scope` (Appendix B). `list` and a two-release `diff` need no model and no
 * engagement; `deps` reads the bundled releases (fixtures in tests) and checks each file against
 * its pinned SHA-256 with the injected digest (FR-2).
 */
export function registerControls(program: Command, deps: CommandDeps): void {
  const controls = program.command("controls").description("ISM controls of the pinned release");
  controls
    .command("list")
    .description("list the controls in scope for a classification")
    .addOption(
      new Option("--class <classification>", "system classification")
        .choices(Classification.options)
        .makeOptionMandatory(),
    )
    .option("--ism <version>", "ISM release to use (default: newest bundled)", parseIsmVersion)
    .option("--json", "print the list (or the error) as JSON")
    .action((options) => {
      const result = listControls(deps, { classification: options.class, pinned: options.ism });
      writeResult(result, options, renderControlsText);
    });
  registerDiff(controls, deps);
  registerScope(controls, deps);
}
