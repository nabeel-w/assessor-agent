import { posix } from "node:path";
import { gunzipSync } from "node:zlib";
import { EMBEDDED_DATA, type EmbeddedData } from "#src/embedded-data.ts";
import { ALLOWED_LICENCES } from "#src/licences.ts";
import { installedManifestPath, LOCKFILE, readLockedPackages } from "#src/lockfile.ts";
import type { Repo } from "#src/repo.ts";
import { satisfies } from "#src/spdx.ts";
import type { CheckReport, Violation } from "#src/types.ts";

const sha256 = (bytes: Uint8Array): string =>
  new Bun.CryptoHasher("sha256").update(bytes).digest("hex");

function gunzipped(bytes: Uint8Array): Uint8Array | undefined {
  try {
    return gunzipSync(bytes);
  } catch {
    return undefined;
  }
}

function recordViolations(repo: Repo, record: EmbeddedData, installed: string): Violation[] {
  const id = `${record.package}@${record.version}`;
  const path = posix.join(posix.dirname(installed), record.file);
  const at = (rule: string, message: string): Violation[] => [
    { file: path, line: 0, rule, message },
  ];
  if (!satisfies(record.licence, ALLOWED_LICENCES)) {
    return at("embedded-data/licence", `${id} data licence "${record.licence}" is not allowed`);
  }
  const bytes = repo.readBytes(path);
  if (bytes === undefined) return at("embedded-data/missing", `${id} has no ${record.file}`);
  if (sha256(bytes) !== record.sha256) {
    return at("embedded-data/hash", `${id} ${record.file} does not match its recorded SHA-256`);
  }
  if (record.contentSha256 === undefined) return [];
  const content = gunzipped(bytes);
  if (content === undefined || sha256(content) !== record.contentSha256) {
    return at("embedded-data/hash", `${id} ${record.file} content does not match its SHA-256`);
  }
  return [];
}

/**
 * check:embedded-data — every recorded data file the binary embeds is installed at its pinned
 * version with the recorded SHA-256 and an allowed data licence. A record whose package is not in
 * bun.lock does not apply; one in bun.lock but not installed fails.
 */
export function checkEmbeddedData(
  repo: Repo,
  records: readonly EmbeddedData[] = EMBEDDED_DATA,
): CheckReport {
  const locked = readLockedPackages(repo) ?? [];
  const violations: Violation[] = [];
  let checked = 0;
  for (const record of records) {
    const pkg = locked.find((p) => p.name === record.package && p.version === record.version);
    if (pkg === undefined) continue;
    const installed = installedManifestPath(repo, pkg);
    if (installed === undefined) {
      const message = `${record.package}@${record.version} is in bun.lock but not installed`;
      violations.push({ file: LOCKFILE, line: 0, rule: "embedded-data/not-installed", message });
      continue;
    }
    checked++;
    violations.push(...recordViolations(repo, record, installed));
  }
  return { violations, summary: `${checked} embedded data file(s) checked` };
}
