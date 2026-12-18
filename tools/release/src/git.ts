import { REPO_ROOT } from "@aa/tools-build/run";
import { ReleaseError } from "#src/context.ts";

/** Runs git in the repo and returns its output, or undefined when it fails. */
function git(args: readonly string[]): string | undefined {
  const result = Bun.spawnSync(["git", ...args], { cwd: REPO_ROOT, stderr: "ignore" });
  return result.exitCode === 0 ? new TextDecoder().decode(result.stdout) : undefined;
}

/** What the release check reads from git, beyond the working tree. */
export const revision = {
  /** A file's text at a ref, or undefined if the ref has no such file. */
  show: (ref: string, path: string): string | undefined => git(["show", `${ref}:${path}`]),
  /** The files under `dir` that HEAD adds compared with `ref`. */
  added: (ref: string, dir: string): string[] => {
    const out = git(["diff", "--name-only", "--diff-filter=A", ref, "HEAD", "--", dir]);
    if (out === undefined)
      throw new ReleaseError(`cannot compare HEAD with ${ref}; fetch it first`);
    return out.split("\n").filter((line) => line !== "");
  },
  /** True when the tag exists in the local clone (fetch the tags first). */
  tagExists: (tag: string): boolean =>
    git(["rev-parse", "-q", "--verify", `refs/tags/${tag}`]) !== undefined,
};
