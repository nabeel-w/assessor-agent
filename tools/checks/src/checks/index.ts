import { checkApprovedDeps } from "#src/checks/approved-deps.ts";
import { checkDeps } from "#src/checks/deps.ts";
import { checkEmbeddedData } from "#src/checks/embedded-data.ts";
import { checkFileSize } from "#src/checks/file-size.ts";
import { checkLicence } from "#src/checks/licence.ts";
import { checkLocation } from "#src/checks/location.ts";
import { checkNetwork } from "#src/checks/network.ts";
import type { Repo } from "#src/repo.ts";
import type { CheckReport } from "#src/types.ts";

/** Every repo check by the name used in `bun run check:<name>`. */
export const CHECKS: Readonly<Record<string, (repo: Repo) => CheckReport>> = {
  deps: checkDeps,
  network: checkNetwork,
  location: checkLocation,
  "approved-deps": checkApprovedDeps,
  licence: checkLicence,
  "file-size": checkFileSize,
  "embedded-data": checkEmbeddedData,
};
