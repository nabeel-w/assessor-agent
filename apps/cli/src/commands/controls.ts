import type { AssetReader } from "@aa/assets";
import { listControls } from "@aa/controls";
import { Classification, IsmVersion } from "@aa/core";
import { type Command, InvalidArgumentError, Option } from "@commander-js/extra-typings";
import { renderControlsText } from "#src/controls/render.ts";
import { writeResult } from "#src/output.ts";

function parseIsmVersion(value: string): IsmVersion {
  const parsed = IsmVersion.safeParse(value);
  if (!parsed.success) throw new InvalidArgumentError("expected YYYY.MM or YYYY.MM.DD");
  return parsed.data;
}

/**
 * `aa controls list --class <C> [--ism <version>] [--json]`: controls in scope; needs no model.
 * `assets` is the bundled asset reader in the binary and a fixture reader in tests.
 */
export function registerControls(program: Command, assets: AssetReader): void {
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
      const result = listControls(assets, { classification: options.class, pinned: options.ism });
      writeResult(result, options, renderControlsText);
    });
}
