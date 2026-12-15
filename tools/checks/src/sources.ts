import { posix } from "node:path";
import { type Repo, walkFiles } from "#src/repo.ts";

/** Top-level folders that hold product workspaces (`packages/<name>`, `apps/<name>`). */
export const PRODUCT_ROOTS = ["packages", "apps"] as const;

/** Every top-level folder that holds workspaces, product or dev-only. */
export const WORKSPACE_ROOTS = [...PRODUCT_ROOTS, "tools"] as const;

/** `src` holds product code; `test` holds its tests. */
export type SourceArea = "src" | "test";

export interface SourceFile {
  readonly path: string;
  /** Workspace folder, for example `packages/core` or `apps/cli`. */
  readonly workspace: string;
  readonly area: SourceArea;
  readonly text: string;
}

const CODE_FILE = /\.(?:[cm]?[jt]sx?)$/;

/** Workspace folders under packages/ and apps/, for example `packages/core`. */
export function listWorkspaces(repo: Repo): string[] {
  return PRODUCT_ROOTS.flatMap((root) =>
    [...repo.listDir(root)]
      .sort()
      .map((name) => `${root}/${name}`)
      .filter((dir) => repo.isDir(dir)),
  );
}

/** JavaScript and TypeScript files in the given areas of every product workspace. */
export function listSourceFiles(repo: Repo, areas: readonly SourceArea[]): SourceFile[] {
  return listWorkspaces(repo).flatMap((workspace) =>
    areas.flatMap((area) =>
      walkFiles(repo, posix.join(workspace, area))
        .filter((path) => CODE_FILE.test(path))
        .map((path) => ({ path, workspace, area, text: repo.readText(path) ?? "" })),
    ),
  );
}
