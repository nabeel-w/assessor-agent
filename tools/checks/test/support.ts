import { APPROVED_MANIFEST } from "#src/approved.ts";
import { WORKSPACE_GRAPH } from "#src/graph.ts";
import { memoryRepo, type Repo } from "#src/repo.ts";
import type { CheckReport } from "#src/types.ts";

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

/** A minimal repo that passes every check: the approved root manifest and one file per workspace. */
export function cleanFiles(): Record<string, string> {
  const files: Record<string, string> = {
    "package.json": json({ name: "fixture", private: true, ...APPROVED_MANIFEST }),
    "bun.lock": json({ lockfileVersion: 1, packages: {} }),
  };
  for (const [workspace, deps] of Object.entries(WORKSPACE_GRAPH)) {
    const name = `@aa/${workspace.split("/")[1]}`;
    const dependencies = Object.fromEntries(deps.map((dep) => [dep, "workspace:*"]));
    files[`${workspace}/package.json`] = json({
      name,
      private: true,
      imports: { "#src/*": "./src/*" },
      dependencies,
      ...(workspace.startsWith("packages/") ? { exports: { ".": "./src/index.ts" } } : {}),
    });
    files[`${workspace}/src/index.ts`] = 'export const PACKAGE = "synthetic";\n';
  }
  return files;
}

/** The clean repo with some files added or replaced. */
export function repoWith(files: Readonly<Record<string, string>>): Repo {
  return memoryRepo({ ...cleanFiles(), ...files });
}

/** The rule ids a report found, sorted, for compact assertions. */
export function rulesOf(report: CheckReport): string[] {
  return report.violations.map((v) => v.rule).sort();
}
