import { homedir } from "node:os";
import { posix, win32 } from "node:path";

export type Env = Readonly<Record<string, string | undefined>>;

export type DataRootSource = "AA_DATA_DIR" | "XDG_DATA_HOME" | "LOCALAPPDATA" | "default";

export interface DataRoot {
  path: string;
  source: DataRootSource;
}

export interface DataRootInput {
  platform: NodeJS.Platform;
  env: Env;
  homedir: string;
}

function nonEmpty(value: string | undefined): value is string {
  return value !== undefined && value.trim() !== "";
}

/**
 * Default data root from the BUILD-SPEC build rules. `AA_DATA_DIR` overrides every platform rule.
 * Linux and other Unix: `$XDG_DATA_HOME/assessor-agent`, falling back to `~/.local/share` when the
 * variable is unset or relative (as the XDG spec requires). macOS:
 * `~/Library/Application Support/Assessor Agent`. Windows: `%LOCALAPPDATA%\Assessor Agent`.
 * Pure: the path flavour follows `platform`, not the host, so every rule is testable anywhere.
 */
export function resolveDataRoot({ platform, env, homedir }: DataRootInput): DataRoot {
  const path = platform === "win32" ? win32 : posix;
  const override = env.AA_DATA_DIR;
  if (nonEmpty(override)) return { path: path.normalize(override), source: "AA_DATA_DIR" };

  if (platform === "win32") {
    const local = env.LOCALAPPDATA;
    if (nonEmpty(local))
      return { path: path.join(local, "Assessor Agent"), source: "LOCALAPPDATA" };
    return { path: path.join(homedir, "AppData", "Local", "Assessor Agent"), source: "default" };
  }
  if (platform === "darwin") {
    return {
      path: path.join(homedir, "Library", "Application Support", "Assessor Agent"),
      source: "default",
    };
  }
  const xdg = env.XDG_DATA_HOME;
  if (nonEmpty(xdg) && path.isAbsolute(xdg)) {
    return { path: path.join(xdg, "assessor-agent"), source: "XDG_DATA_HOME" };
  }
  return { path: path.join(homedir, ".local", "share", "assessor-agent"), source: "default" };
}

/** Help text of every command's `--data-dir` option. */
export const DATA_DIR_HELP = "data root (default: AA_DATA_DIR or the platform default)";

/** The data root a command uses: `--data-dir` when given, else `resolveDataRoot` for this host. */
export const dataRootFrom = (option: string | undefined, env: Env): string =>
  option ?? resolveDataRoot({ platform: process.platform, env, homedir: homedir() }).path;
