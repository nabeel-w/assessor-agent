import { existsSync, readdirSync } from "node:fs";

export type Libc = "glibc" | "musl" | "unknown" | "not_applicable";

export interface LibcProbe {
  platform: NodeJS.Platform;
  glibcRuntime: string | undefined;
  muslLoaderFound: boolean;
}

/** Pure classification of the C library from what the probe saw. */
export function classifyLibc({ platform, glibcRuntime, muslLoaderFound }: LibcProbe): Libc {
  if (platform !== "linux") return "not_applicable";
  if (muslLoaderFound) return "musl";
  if (glibcRuntime !== undefined && glibcRuntime !== "") return "glibc";
  return "unknown";
}

function hasMuslLoader(): boolean {
  if (existsSync("/etc/alpine-release")) return true;
  try {
    return readdirSync("/lib").some((name) => name.startsWith("ld-musl-"));
  } catch {
    return false;
  }
}

function glibcRuntimeVersion(): string | undefined {
  const report: { header?: { glibcVersionRuntime?: unknown } } | undefined =
    process.report?.getReport();
  const version = report?.header?.glibcVersionRuntime;
  return typeof version === "string" ? version : undefined;
}

/** Detects glibc or musl without native code: musl loader files first, then the process report. */
export function detectLibc(platform: NodeJS.Platform): Libc {
  if (platform !== "linux") return "not_applicable";
  return classifyLibc({
    platform,
    muslLoaderFound: hasMuslLoader(),
    glibcRuntime: glibcRuntimeVersion(),
  });
}
