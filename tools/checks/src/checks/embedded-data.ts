import { posix } from "node:path";
import { gunzipSync } from "node:zlib";
import { EMBEDDED_DATA, type EmbeddedData } from "#src/embedded-data.ts";
import { extractImports } from "#src/imports.ts";
import { lexOptionsFor } from "#src/lexer.ts";
import { ALLOWED_LICENCES } from "#src/licences.ts";
import { installedManifestPath, LOCKFILE, readLockedPackages } from "#src/lockfile.ts";
import type { Repo } from "#src/repo.ts";
import { listSourceFiles, type SourceFile } from "#src/sources.ts";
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

const fromPackage = (specifier: string | null, pkg: string): boolean =>
  specifier === pkg || specifier?.startsWith(`${pkg}/`) === true;

type ImportRef = ReturnType<typeof extractImports>[number];

/** Every import from the record's package, in each product source file that has one. */
function importersOf(files: readonly SourceFile[], record: EmbeddedData) {
  return files.flatMap((file) => {
    const refs = extractImports(file.text, lexOptionsFor(file.path)).filter((ref) =>
      fromPackage(ref.specifier, record.package),
    );
    return refs.length > 0 ? [{ path: file.path, refs }] : [];
  });
}

/**
 * Only the record's own source file may import its package: data that another product file
 * embeds from it (a second file of the package with `type: "file"`, say) would reach the binary
 * unchecked.
 */
function strayImporterViolations(
  record: EmbeddedData,
  importers: ReturnType<typeof importersOf>,
): Violation[] {
  return importers
    .filter((importer) => importer.path !== record.importedBy)
    .flatMap(({ path, refs }) =>
      refs.map((ref) => ({
        file: path,
        line: ref.line,
        rule: "embedded-data/importer",
        message: `${path} imports ${ref.specifier}; only ${record.importedBy} may import ${record.package}`,
      })),
    );
}

/**
 * The record's file is the one its source file embeds: that file imports `<package>/<file>`, and
 * nothing else from the package, so a switch to another file of the package cannot pass on the
 * recorded file's hash.
 */
function importViolations(record: EmbeddedData, refs: readonly ImportRef[]): Violation[] {
  const expected = `${record.package}/${record.file}`;
  const wrong = refs.find((ref) => ref.specifier !== expected);
  if (refs.length > 0 && wrong === undefined) return [];
  const message =
    wrong === undefined
      ? `${record.importedBy} does not import the recorded ${expected}`
      : `${record.importedBy} imports ${wrong.specifier}, not the recorded ${expected}`;
  return [
    { file: record.importedBy, line: wrong?.line ?? 0, rule: "embedded-data/import", message },
  ];
}

/**
 * check:embedded-data — every recorded data file the binary embeds is the one its source file
 * imports, locked in bun.lock and installed at its pinned version, with the recorded SHA-256 and
 * an allowed data licence; no other product file imports the record's package. A record applies
 * once any product file imports the package or bun.lock holds any version of it; it then fails
 * unless bun.lock holds its exact version, so a changed version can never skip the check.
 */
export function checkEmbeddedData(
  repo: Repo,
  records: readonly EmbeddedData[] = EMBEDDED_DATA,
): CheckReport {
  const locked = readLockedPackages(repo) ?? [];
  const products = listSourceFiles(repo).filter((file) => file.area === "src");
  const violations: Violation[] = [];
  let checked = 0;
  for (const record of records) {
    const importers = importersOf(products, record);
    const lockedAtAll = locked.some((p) => p.name === record.package);
    if (importers.length === 0 && !lockedAtAll) continue;
    const own = importers.find((importer) => importer.path === record.importedBy)?.refs ?? [];
    violations.push(
      ...importViolations(record, own),
      ...strayImporterViolations(record, importers),
    );
    const pkg = locked.find((p) => p.name === record.package && p.version === record.version);
    if (pkg === undefined) {
      const message = `${record.package}@${record.version} is not in bun.lock`;
      violations.push({ file: LOCKFILE, line: 0, rule: "embedded-data/not-locked", message });
      continue;
    }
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
