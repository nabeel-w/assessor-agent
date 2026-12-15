import type { Repo } from "#src/repo.ts";

/** True for a plain JSON object (not null, not an array). */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Parses a JSON file in the repo; undefined if it is missing or not valid JSON. */
export function readJson(repo: Repo, path: string): unknown {
  const text = repo.readText(path);
  if (text === undefined) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
