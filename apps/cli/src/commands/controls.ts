import { bundledAssets } from "@aa/assets";
import { listControls } from "@aa/controls";
import { Classification, IsmVersion } from "@aa/core";
import { type Command, InvalidArgumentError, Option } from "@commander-js/extra-typings";
import { renderControlsText } from "#src/controls/render.ts";
import { reportError } from "#src/report-error.ts";

function parseIsmVersion(value: string): IsmVersion {
  const parsed = IsmVersion.safeParse(value);
  if (!parsed.success) throw new InvalidArgumentError("expected YYYY.MM or YYYY.MM.DD");
  return parsed.data;
}

/** `aa controls list --class <C> [--ism <version>] [--json]`: controls in scope; needs no model. */
export function registerControls(program: Command): void {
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
    .option("--json", "print the list as JSON")
    .action((options) => {
      const result = listControls(bundledAssets, {
        classification: options.class,
        pinned: options.ism,
      });
      if (!result.ok) return reportError(result.error);
      process.stdout.write(
        options.json === true
          ? `${JSON.stringify(result.value, null, 2)}\n`
          : renderControlsText(result.value),
      );
    });
}
