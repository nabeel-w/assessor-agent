import { join } from "node:path";
import { DIST, outfile } from "#src/command.ts";
import type { BuildTarget } from "#src/targets.ts";

/**
 * A darwin-x64 binary cross-compiled by Bun keeps Bun's own Developer ID signature, which no
 * longer matches, and macOS Keychain then refuses `Bun.secrets` (errSecAuthFailed, -25293). An
 * ad-hoc re-sign fixes it (platform spike, #77 item 4, approved on 2026-12-16); darwin-arm64
 * binaries are already ad-hoc signed by the linker. Only dev builds, into dist/, are re-signed:
 * the release tool's builds stay byte-for-byte as compiled, so they reproduce on any host, and
 * release signing gives the shipped darwin binaries their Developer ID signature.
 */
export type AdhocSignStep = "sign" | "remind" | "none";

/** What a dev build of `target` into `outDir`, on `platform`, does about the re-sign. */
export function adhocSignStep(
  target: BuildTarget,
  outDir: string,
  platform: NodeJS.Platform = process.platform,
): AdhocSignStep {
  if (target !== "bun-darwin-x64" || outDir !== DIST) return "none";
  return platform === "darwin" ? "sign" : "remind";
}

/** The ad-hoc re-sign, as CI's macOS smoke test runs it too. */
export const adhocSignCommand = (binary: string): string[] => [
  "codesign",
  "--force",
  "--sign",
  "-",
  binary,
];

/**
 * Re-signs a dev build of darwin-x64 on macOS, or reminds the developer to on another host
 * (codesign is macOS-only). Returns false only if codesign fails. `root` is the repo root.
 */
export async function adhocSignDevBuild(
  target: BuildTarget,
  outDir: string,
  root: string,
): Promise<boolean> {
  const binary = outfile(target, outDir);
  const step = adhocSignStep(target, outDir);
  if (step === "remind") {
    process.stdout.write(
      `note: re-sign ${binary} on a Mac before it uses the keychain: ${adhocSignCommand(binary).join(" ")}\n`,
    );
  }
  if (step !== "sign") return true;
  const child = Bun.spawn(adhocSignCommand(join(root, binary)), {
    stdout: "inherit",
    stderr: "inherit",
  });
  const ok = (await child.exited) === 0;
  process.stdout.write(ok ? `ad-hoc signed ${binary}\n` : `codesign failed for ${binary}\n`);
  return ok;
}
