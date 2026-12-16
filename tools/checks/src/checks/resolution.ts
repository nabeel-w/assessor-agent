import { isRecord, readJson } from "#src/json.ts";
import { listManifests } from "#src/manifests.ts";
import { BUILD_DIRS, type Repo, walkFiles } from "#src/repo.ts";
import { PRODUCT_ROOTS } from "#src/sources.ts";
import type { Violation } from "#src/types.ts";

/**
 * Module resolution config can map a bare name to any file (`"#audit": "@aa/store/audit"` in
 * package.json `imports`, `paths` in a tsconfig), so no import check sees what really loads.
 * Every workspace keeps the one `imports` entry, no other package.json and no tsconfig, jsconfig
 * or bunfig lives under packages/ or apps/ (Bun reads `imports` from the nearest package.json),
 * and the root tsconfig files set no path mapping.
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
    ...nestedConfigViolations(repo),
    ...rootConfigs.flatMap((path) => rootConfigViolations(repo, path)),
  ];
}
