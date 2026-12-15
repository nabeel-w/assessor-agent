import { posix } from "node:path";
import { aaPackageOf, allowedImports, WORKSPACE_GRAPH } from "#src/graph.ts";
import { extractImports } from "#src/imports.ts";
import { dependencyEntries, readManifest } from "#src/manifests.ts";
import type { Repo } from "#src/repo.ts";
import { listSourceFiles, listWorkspaces, type SourceFile } from "#src/sources.ts";
import type { CheckReport, Violation } from "#src/types.ts";

/**
 * Relative imports that leave their package but are accepted, each with its reason.
 * Keep this list empty or near it: every entry is a reviewed exception to Amendment A1.
 */
const RELATIVE_ESCAPE_EXCEPTIONS: readonly { file: string; specifier: string; reason: string }[] = [
  {
    file: "apps/cli/src/version.ts",
    specifier: "../../../package.json",
    reason: "reads only the product version from the root package.json (from P0-T1)",
  },
];

const isException = (file: string, specifier: string) =>
  RELATIVE_ESCAPE_EXCEPTIONS.some((e) => e.file === file && e.specifier === specifier);

function importViolations(file: SourceFile, allowed: ReadonlySet<string>): Violation[] {
  const violations: Violation[] = [];
  for (const ref of extractImports(file.text)) {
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
    if (ref.specifier.startsWith(".") && !isException(file.path, ref.specifier)) {
      const target = posix.join(posix.dirname(file.path), ref.specifier);
      if (target !== file.workspace && !target.startsWith(`${file.workspace}/`)) {
        violations.push({
          file: file.path,
          line: ref.line,
          rule: "deps/relative-escape",
          message: `"${ref.specifier}" leaves ${file.workspace}; import other packages as @aa/<name>`,
        });
      }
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

/** check:deps — the workspace dependency graph, in imports and in package.json files. */
export function checkDeps(repo: Repo): CheckReport {
  const violations: Violation[] = [];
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
  for (const file of listSourceFiles(repo, ["src", "test"])) {
    const allowed = allowedImports(file.workspace);
    if (allowed !== undefined) violations.push(...importViolations(file, allowed));
  }
  return {
    violations,
    summary: `${Object.keys(WORKSPACE_GRAPH).length} workspaces in the graph`,
  };
}
