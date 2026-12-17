import type { IsmVersion } from "@aa/core";

const parts = (version: IsmVersion): number[] => version.split(".").map(Number);

/** Orders ISM releases by date; `2026.12` sorts before `2026.12.10`, which sorts before `2027.03`. */
export function compareIsmVersions(a: IsmVersion, b: IsmVersion): number {
  const [left, right] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const diff = (left[i] ?? -1) - (right[i] ?? -1);
    if (diff !== 0) return diff;
  }
  return 0;
}
