import { binaryName, TARGETS, type Target } from "@aa/tools-build/targets";
import { LICENCE_REPORT_FILE } from "#src/licence-report.ts";
import { SBOM_FILE } from "#src/sbom.ts";

/**
 * The offline bundle (P7-T2) is the release folder itself: every target's binary in its own
 * folder, the SBOM, the licence report, the licence texts and notices, and the guides below,
 * all listed in one SHA256SUMS that minisign signs. A person installing copies their platform's
 * folder and SHA256SUMS side by side, which is the layout `aa doctor` checks.
 */

/** A guide in the repo's docs/ and the name it ships under at the top of the bundle. */
export interface BundleDoc {
  readonly source: string;
  readonly target: string;
}

/**
 * The guides every bundle carries. `PROVIDERS.md` covers pointing `aa` at a model server, the
 * refusals a user meets (proxy variables on a corporate machine among them) and the opt-in hosted
 * providers; MODEL-SETUP.md points to it (#128).
 */
export const BUNDLE_DOCS: readonly BundleDoc[] = [
  { source: "docs/offline-install.md", target: "INSTALL.md" },
  { source: "docs/model-setup.md", target: "MODEL-SETUP.md" },
  { source: "docs/providers.md", target: "PROVIDERS.md" },
  { source: "docs/pilot-support.md", target: "SUPPORT.md" },
];

/** Where a target's binary sits in the bundle: `<target>/aa` or `<target>/aa.exe`. */
export const binaryPath = (target: Target): string => `${target}/${binaryName(target)}`;

/** The files the build, `sbom` and `licences` steps must have written before `bundle` runs. */
export const requiredFiles = (targets: readonly Target[] = TARGETS): string[] => [
  ...targets.map(binaryPath),
  SBOM_FILE,
  LICENCE_REPORT_FILE,
];

/** The required files a release folder lacks, given every file it holds. */
export const missingFiles = (present: readonly string[], targets?: readonly Target[]): string[] =>
  requiredFiles(targets).filter((path) => !present.includes(path));
