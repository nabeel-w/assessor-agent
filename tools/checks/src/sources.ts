import { type Repo, walkFiles } from "#src/repo.ts";

/** Top-level folders that hold product workspaces (`packages/<name>`, `apps/<name>`). */
export const PRODUCT_ROOTS = ["packages", "apps"] as const;

/** Every top-level folder that holds workspaces, product or dev-only. */
export const WORKSPACE_ROOTS = [...PRODUCT_ROOTS, "tools"] as const;

/** `test` is any file under a `test/` folder of the workspace; everything else is product code. */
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

/**
 * Test code is the workspace's top-level test/ folder and any fixtures/ folder outside src/; all
 * else is product code. A fixtures/ folder under src/ ships with the product, so it is checked
 * as product code.
 */
export function areaOf(workspace: string, path: string): SourceArea {
  const dirs = path
    .slice(workspace.length + 1)
    .split("/")
    .slice(0, -1);
  return dirs[0] === "test" || (dirs[0] !== "src" && dirs.includes("fixtures")) ? "test" : "src";
}

/**
 * Every JavaScript and TypeScript file anywhere in every product workspace (src, test, lib,
 * scripts, the workspace root and so on). node_modules and dist are skipped; fixtures
 * outside src/ are scanned as test code.
 */
export function listSourceFiles(repo: Repo): SourceFile[] {
  return listWorkspaces(repo).flatMap((workspace) =>
    walkFiles(repo, workspace)
      .filter((path) => CODE_FILE.test(path))
      .map((path) => ({
        path,
        workspace,
        area: areaOf(workspace, path),
        text: repo.readText(path) ?? "",
      })),
  );
}
