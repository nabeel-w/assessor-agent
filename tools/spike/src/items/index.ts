import { argon2BunItem, argon2NodeItem } from "#src/items/argon2.ts";
import { emlItem, msgItem } from "#src/items/email.ts";
import { inkItem } from "#src/items/ink.tsx";
import { runtimeItem } from "#src/items/runtime.ts";
import { secretsItem } from "#src/items/secrets.ts";
import { sqliteItem } from "#src/items/sqlite.ts";
import { tesseractItem } from "#src/items/tesseract.ts";
import type { SpikeItem } from "#src/result.ts";

/** Every verify item from BUILD-SPEC Package decisions that a runner can check, in run order. */
export const ITEMS: readonly SpikeItem[] = [
  runtimeItem,
  secretsItem,
  sqliteItem,
  argon2NodeItem,
  argon2BunItem,
  inkItem,
  emlItem,
  msgItem,
  tesseractItem,
];
