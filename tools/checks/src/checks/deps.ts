import { resolutionViolations } from "#src/checks/resolution.ts";
import { sealWriterViolations } from "#src/checks/sealed.ts";
import {
  aaPackageOf,
  allowedImports,
  RESTRICTED_ENTRIES,
  specifierOf,
  WORKSPACE_GRAPH,
} from "#src/graph.ts";
import { extractImports } from "#src/imports.ts";
import { lexOptionsFor } from "#src/lexer.ts";
import { dependencyEntries, readManifest } from "#src/manifests.ts";
import type { Repo } from "#src/repo.ts";
import { areaOf, listSourceFiles, listWorkspaces, type SourceFile } from "#src/sources.ts";
import {
  hasBuildOutput,
  hasNodeModules,
  leaves,
  localTarget,
  realTargets,
  withSlashes,
} from "#src/targets.ts";
import type { CheckReport, Violation } from "#src/types.ts";

/** `/x`, `file:` URLs and Windows drive paths (`C:/x`, after backslashes become `/`). */
const ABSOLUTE = /^(?:\/|file:|[A-Za-z]:\/)/;

/** A package's test-support entry, for example `@aa/controls/testing`; test code only. */
const TEST_SUPPORT = /^@aa\/[^/]+\/testing(?:\/|$)/;

/** A subpath import (`#name`) other than `#src/<path>`, the only one Amendment A1 allows. */
const OTHER_SUBPATH = /^#(?!src\/)/;

const restrictedEntryOf = (specifier: string) =>
  RESTRICTED_ENTRIES.find((restricted) => {
    const entry = specifierOf(restricted);
    return specifier === entry || specifier.startsWith(`${entry}/`);
  });

const nodeModulesViolation = (file: SourceFile, line: number, specifier: string): Violation => ({
  file: file.path,
  line,
  rule: "deps/node-modules",
  message: `"${specifier}" reaches into node_modules; import other packages as @aa/<name>`,
});

/**
 * A relative or `#src/` import whose target leaves the workspace, as written or once symlinks
 * are followed on disk (a workspace's own node_modules links to every other workspace), or that
 * reaches into a `dist` folder, which the checks skip as build output.
 */
function escapeViolation(
  repo: Repo,
  file: SourceFile,
  line: number,
  specifier: string,
): Violation | undefined {
  const target = localTarget(file.path, file.workspace, withSlashes(specifier));
  if (target === undefined) return undefined;
  const reals = realTargets(repo, target);
  if (reals.some(hasNodeModules)) return nodeModulesViolation(file, line, specifier);
  if (hasBuildOutput(target) || reals.some(hasBuildOutput)) {
    return {
      file: file.path,
      line,
      rule: "deps/build-output",
      message: `"${specifier}" reaches into a dist folder, which no check scans; import source files`,
    };
  }
  const realWorkspace = repo.realPath(file.workspace) ?? file.workspace;
  if (!leaves(target, file.workspace) && !reals.some((real) => leaves(real, realWorkspace))) {
    return undefined;
  }
  return {
    file: file.path,
    line,
    rule: "deps/relative-escape",
    message: `"${specifier}" leaves ${file.workspace}; import other packages as @aa/<name>`,
  };
}

/**
 * A relative or `#src/` import in product code whose target is test code (a test/ folder, or a
 * fixtures/ folder outside src/), as written or once symlinks are followed: the binary would
 * ship code that no product rule checked.
 */
function testCodeViolation(
  repo: Repo,
  file: SourceFile,
  line: number,
  specifier: string,
): Violation | undefined {
  if (file.area !== "src") return undefined;
  const target = localTarget(file.path, file.workspace, withSlashes(specifier));
  if (target === undefined) return undefined;
  const inWorkspace = [target, ...realTargets(repo, target)].filter(
    (path) => !leaves(path, file.workspace),
  );
  if (!inWorkspace.some((path) => areaOf(file.workspace, path) === "test")) return undefined;
  return {
    file: file.path,
    line,
    rule: "deps/test-code",
    message: `"${specifier}" reaches test code from product code; move what it needs into src/`,
  };
}

function importViolations(repo: Repo, file: SourceFile, allowed: ReadonlySet<string>): Violation[] {
  const violations: Violation[] = [];
  for (const ref of extractImports(file.text, lexOptionsFor(file.path))) {
    if (ref.specifier === null) continue;
    const pkg = aaPackageOf(ref.specifier);
    if (pkg !== undefined && !allowed.has(pkg)) {
      violations.push({
        file: file.path,
        line: ref.line,
        rule: "deps/graph",
        message: `${file.workspace} may not import ${pkg}`,
      });
    }
    if (file.area === "src" && TEST_SUPPORT.test(withSlashes(ref.specifier))) {
      violations.push({
        file: file.path,
        line: ref.line,
        rule: "deps/test-support",
        message: `"${ref.specifier}" is test support; only test code may import it`,
      });
    }
    const specifier = withSlashes(ref.specifier);
    const restricted = restrictedEntryOf(specifier);
    if (file.area === "src" && restricted !== undefined && file.workspace !== restricted.only) {
      violations.push({
        file: file.path,
        line: ref.line,
        rule: "deps/restricted-entry",
        message: `"${ref.specifier}" is for ${restricted.only} only`,
      });
    }
    if (OTHER_SUBPATH.test(specifier)) {
      violations.push({
        file: file.path,
        line: ref.line,
        rule: "deps/subpath-import",
        message: `"${ref.specifier}" is not #src/<path>; import other packages as @aa/<name>`,
      });
    }
    if (ABSOLUTE.test(specifier)) {
      violations.push({
        file: file.path,
        line: ref.line,
        rule: "deps/absolute",
        message: `"${ref.specifier}" is an absolute path; import other packages as @aa/<name>`,
      });
    } else if (hasNodeModules(specifier)) {
      violations.push(nodeModulesViolation(file, ref.line, ref.specifier));
    } else {
      const escaped = escapeViolation(repo, file, ref.line, ref.specifier);
      if (escaped !== undefined) violations.push(escaped);
      const testCode = testCodeViolation(repo, file, ref.line, ref.specifier);
      if (testCode !== undefined) violations.push(testCode);
    }
  }
  return violations;
}

function manifestViolations(
  repo: Repo,
  workspace: string,
  allowed: ReadonlySet<string>,
): Violation[] {
  const path = `${workspace}/package.json`;
  const listed = new Set(
    dependencyEntries(readManifest(repo, path))
      .map((entry) => entry.name)
      .filter((name) => name.startsWith("@aa/")),
  );
  const missing = [...allowed].filter((name) => !listed.has(name));
  const extra = [...listed].filter((name) => !allowed.has(name));
  if (missing.length === 0 && extra.length === 0) return [];
  const parts = [
    missing.length > 0 ? `missing ${missing.join(", ")}` : "",
    extra.length > 0 ? `not allowed ${extra.join(", ")}` : "",
  ].filter(Boolean);
  return [
    {
      file: path,
      line: 0,
      rule: "deps/manifest",
      message: `@aa/* dependencies differ from the graph: ${parts.join("; ")}`,
    },
  ];
}

/**
 * check:deps — the workspace dependency graph, in imports and in package.json files, and no
 * resolution config that could load a module the imports do not name.
 */
export function checkDeps(repo: Repo): CheckReport {
  const violations: Violation[] = [...resolutionViolations(repo)];
  for (const workspace of listWorkspaces(repo)) {
    const allowed = allowedImports(workspace);
    if (allowed === undefined) {
      violations.push({
        file: `${workspace}/package.json`,
        line: 0,
        rule: "deps/unknown-workspace",
        message: `${workspace} is not in the dependency graph (tools/checks/src/graph.ts)`,
      });
      continue;
    }
    violations.push(...manifestViolations(repo, workspace, allowed));
  }
  for (const file of listSourceFiles(repo)) {
    const allowed = allowedImports(file.workspace);
    if (allowed !== undefined) violations.push(...importViolations(repo, file, allowed));
    violations.push(...sealWriterViolations(file));
  }
  return {
    violations,
    summary: `${Object.keys(WORKSPACE_GRAPH).length} workspaces in the graph`,
  };
}
