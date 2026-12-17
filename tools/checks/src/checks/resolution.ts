import { posix } from "node:path";
import { RESTRICTED_ENTRIES } from "#src/graph.ts";
import { duplicateKeys, isRecord, readJson } from "#src/json.ts";
import { listManifests, type Manifest } from "#src/manifests.ts";
import { BUILD_DIRS, type Repo, walkFiles } from "#src/repo.ts";
import { PRODUCT_ROOTS } from "#src/sources.ts";
import { hasBuildOutput, hasNodeModules, leaves, realTargets, withSlashes } from "#src/targets.ts";
import type { Violation } from "#src/types.ts";

/**
 * Module resolution config can map a bare name to any file (`"#audit": "@aa/store/audit"` in
 * package.json `imports`, `paths` in a tsconfig), so no import check sees what really loads.
 * Every workspace keeps the one `imports` entry, its `exports` map only literal keys to its own
 * source (or test support), no other package.json and no tsconfig, jsconfig or bunfig lives
 * under packages/ or apps/ (Bun reads `imports` from the nearest package.json), and the root
 * tsconfig files set no path mapping.
 *
 * The manifests must also read the same to this check as to Bun: no package.json has a key twice
 * in one object (Bun keeps the first, `JSON.parse` the last), no workspace names an entry by
 * `main`, `module` or `browser`, and every packages/* manifest has an `exports` object, since
 * without one Bun lets any file of the package be imported by its path. apps/* and tools/* may
 * leave `exports` out: no product workspace may import an app or a tool (WORKSPACE_GRAPH), and
 * `deps/graph` reports any import that tries.
 */
const RULE = "deps/resolution-config";

/** The `imports` field every workspace package.json has, exactly. */
const WORKSPACE_IMPORTS: Readonly<Record<string, string>> = { "#src/*": "./src/*" };

/** Config files Bun or TypeScript read for module resolution or loading. */
const RESOLUTION_CONFIG = /^(?:[tj]sconfig[^/]*\.json|bunfig\.toml)$/;

/** A root tsconfig or jsconfig: `tsconfig.json`, `tsconfig.base.json` and so on. */
const ROOT_CONFIG = /^[tj]sconfig[^/]*\.json$/;

/** compilerOptions that map a specifier to another file. */
const MAPPING_OPTIONS = ["paths", "baseUrl", "rootDirs"] as const;

/** `extends` may only name another root config by a `./` path. */
const ROOT_EXTENDS = /^\.\/[tj]sconfig[^/]*\.json$/;

const violation = (file: string, message: string): Violation => ({
  file,
  line: 0,
  rule: RULE,
  message,
});

const sameImports = (value: unknown) =>
  isRecord(value) &&
  Object.keys(value).length === Object.keys(WORKSPACE_IMPORTS).length &&
  Object.entries(WORKSPACE_IMPORTS).every(([key, target]) => value[key] === target);

function importsViolations(repo: Repo): Violation[] {
  return listManifests(repo)
    .filter((manifest) => manifest.path !== "package.json")
    .filter((manifest) => !sameImports(manifest.data?.imports))
    .map((manifest) =>
      violation(
        manifest.path,
        `"imports" must be exactly ${JSON.stringify(WORKSPACE_IMPORTS)}; import other packages as @aa/<name>`,
      ),
    );
}

/**
 * A literal `exports` key: `.` or `./<path>`, with no `*` pattern, no `%` (Bun decodes it in a
 * target) and no trailing `/` (a folder mapping).
 */
const LITERAL_EXPORT_KEY = /^\.(?:\/[^*%]*[^*%/])?$/;

/** Fields that name a package entry outside `exports`; Bun falls back to them without one. */
const ENTRY_FIELDS = ["main", "module", "browser"] as const;

/** The workspaces whose manifest must have `exports`: those other workspaces may import. */
const EXPORTING_ROOT = "packages/";

/** The test-support key, whose target lies under `./test/`; every other target is under `./src/`. */
const TESTING_KEY = "./testing";

/**
 * A repo path compared as a case-insensitive file system with Windows' trailing dots and spaces
 * dropped would see it, without a code extension (Bun tries them in its place).
 */
const fileKey = (path: string) =>
  path
    .split("/")
    .map((segment) => segment.toLowerCase().replace(/[. ]+$/, ""))
    .join("/")
    .replace(/\.(?:[cm]?[jt]sx?|json)$/, "");

/** The files a restricted entry loads that this export also loads, if it is not that entry. */
function restrictedTargetOf(repo: Repo, workspace: string, key: string, path: string) {
  const loads = [path, ...realTargets(repo, path)].map(fileKey);
  return RESTRICTED_ENTRIES.find(
    (entry) =>
      !(workspace === entry.owner && key === entry.key) &&
      loads.includes(fileKey(posix.join(entry.owner, entry.target))),
  );
}

/** What is wrong with one `exports` entry of `workspace`, if anything. */
function exportProblem(repo: Repo, workspace: string, key: string, target: unknown) {
  if (!LITERAL_EXPORT_KEY.test(key)) {
    return `key "${key}" must be "." or "./<path>", with no "*", "%" or trailing "/"`;
  }
  if (typeof target !== "string") return `"${key}" must map to one path, with no conditions`;
  const path = withSlashes(target);
  if (path.includes("%") || path.endsWith("/")) {
    return `"${key}" must name one file, with no "%" and no trailing "/"`;
  }
  const base = key === TESTING_KEY ? "./test/" : "./src/";
  if (!path.startsWith(base)) return `"${key}" must point under ${base}`;
  if (path.split("/").includes("..") || hasBuildOutput(path) || hasNodeModules(path)) {
    return `"${key}" may not have a "..", dist or node_modules segment`;
  }
  const realWorkspace = repo.realPath(workspace) ?? workspace;
  if (realTargets(repo, posix.join(workspace, path)).some((real) => leaves(real, realWorkspace))) {
    return `"${key}" leads out of ${workspace} through a symlink`;
  }
  const restricted = restrictedTargetOf(repo, workspace, key, posix.join(workspace, path));
  if (restricted === undefined) return undefined;
  const file = posix.join(restricted.owner, restricted.target);
  return `"${key}" loads ${file}, which only ${restricted.owner}'s "${restricted.key}" may export`;
}

function manifestExportProblems(repo: Repo, manifest: Manifest): string[] {
  const fields = ENTRY_FIELDS.filter((field) => manifest.data?.[field] !== undefined).map(
    (field) => `"${field}" is not allowed; name every entry in "exports"`,
  );
  const exports = manifest.data?.exports;
  if (exports === undefined) {
    if (!manifest.path.startsWith(EXPORTING_ROOT)) return fields;
    return [...fields, '"exports" is required, or Bun lets any file be imported by its path'];
  }
  if (!isRecord(exports)) return [...fields, '"exports" must be an object of "./<path>" keys'];
  const workspace = posix.dirname(manifest.path);
  return Object.entries(exports)
    .map(([key, target]) => exportProblem(repo, workspace, key, target))
    .filter((problem): problem is string => problem !== undefined)
    .concat(fields);
}

/**
 * Every workspace's manifest names its entries in `exports` alone (required under packages/),
 * its `exports` keys are literal, `./testing` points under `./test/` and every
 * other key under `./src/`, never into `dist` or out through `..`, and a restricted entry's file
 * is exported under its own key only, so `deps/restricted-entry` sees every import of it.
 */
function exportsViolations(repo: Repo): Violation[] {
  return listManifests(repo)
    .filter((manifest) => manifest.path !== "package.json")
    .flatMap((manifest) =>
      manifestExportProblems(repo, manifest).map((problem) => violation(manifest.path, problem)),
    );
}

/** A key that appears twice in one object of a package.json, root or workspace. */
function duplicateKeyViolations(repo: Repo): Violation[] {
  return listManifests(repo).flatMap(({ path }) =>
    duplicateKeys(repo.readText(path) ?? "").map((keys) =>
      violation(
        path,
        `key ${keys.map((key) => JSON.stringify(key)).join(" > ")} appears twice; Bun reads the first`,
      ),
    ),
  );
}

/** True for `<root>/<workspace>/package.json`, the one package.json a workspace may have. */
const isWorkspaceManifest = (path: string) => path.split("/").length === 3;

function nestedConfigViolations(repo: Repo): Violation[] {
  return PRODUCT_ROOTS.flatMap((root) => walkFiles(repo, root, BUILD_DIRS)).flatMap((path) => {
    const name = path.slice(path.lastIndexOf("/") + 1);
    if (RESOLUTION_CONFIG.test(name)) {
      return [
        violation(
          path,
          "no tsconfig, jsconfig or bunfig under packages/ or apps/; use the root one",
        ),
      ];
    }
    if (name === "package.json" && !isWorkspaceManifest(path)) {
      return [
        violation(path, "no package.json under packages/ or apps/ but each workspace's own one"),
      ];
    }
    return [];
  });
}

function rootConfigViolations(repo: Repo, path: string): Violation[] {
  const config = readJson(repo, path);
  if (!isRecord(config)) return [violation(path, "must be plain JSON (no comments) to be checked")];
  const found: Violation[] = [];
  const options = config.compilerOptions;
  for (const option of MAPPING_OPTIONS) {
    if (isRecord(options) && option in options) {
      found.push(violation(path, `compilerOptions.${option} is not allowed; it remaps imports`));
    }
  }
  const parents = config.extends;
  const list = Array.isArray(parents) ? parents : parents === undefined ? [] : [parents];
  if (!list.every((parent) => typeof parent === "string" && ROOT_EXTENDS.test(parent))) {
    found.push(violation(path, '"extends" may only name a root config as "./tsconfig*.json"'));
  }
  return found;
}

/** The deps/resolution-config violations of a repo. */
export function resolutionViolations(repo: Repo): Violation[] {
  const rootConfigs = [...repo.listDir("")]
    .sort()
    .filter((name) => ROOT_CONFIG.test(name) && !repo.isDir(name));
  return [
    ...importsViolations(repo),
    ...exportsViolations(repo),
    ...duplicateKeyViolations(repo),
    ...nestedConfigViolations(repo),
    ...rootConfigs.flatMap((path) => rootConfigViolations(repo, path)),
  ];
}
