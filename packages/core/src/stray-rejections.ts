import type { AaError } from "#src/errors.ts";
import { err, type Result } from "#src/result.ts";

/**
 * Promise rejections nobody handles, for the parse child, charged to the work running when each
 * is reported. Bun, like Node, reports one only once the microtask queue drains, so a rejection
 * left behind by work that settles in this macrotask, even in the same tick, has been reported
 * before the next macrotask starts (`nextMacrotask`).
 *
 * - While a `failOnStrayRejection` scope is open (from its start until one macrotask after its
 *   work settled), a reported rejection fails that scope's work alone. Scopes that overlap are
 *   each charged, so no attribution is ever guessed.
 * - One reported while no scope is open is seen by `watchStrayRejections`, which the parse worker
 *   reads one macrotask after the whole parse settled and then fails the whole job.
 * - A rejection created on a later timer is charged to whatever runs when it is reported, or to
 *   nothing once the worker has answered.
 *
 * Uncaught exceptions keep Bun's default and still end the process.
 */
interface Scope {
  stray: boolean;
}

const open = new Set<Scope>();
let watching = false;
let listening = false;
let seenOutsideScopes = false;

function onRejection(): void {
  if (open.size === 0) seenOutsideScopes = true;
  for (const scope of open) scope.stray = true;
}

/** Listens only while the worker watches or a scope is open, so no other process changes. */
function syncListener(): void {
  const wanted = watching || open.size > 0;
  if (wanted === listening) return;
  if (wanted) process.on("unhandledRejection", onRejection);
  else process.off("unhandledRejection", onRejection);
  listening = wanted;
}

/** Resolves in the next macrotask, after every rejection left unhandled so far has been reported. */
export const nextMacrotask = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/**
 * For the parse child only: from now on a rejection nobody handles no longer ends the process.
 * Returns whether one has been reported outside every `failOnStrayRejection` scope so far.
 */
export function watchStrayRejections(): () => boolean {
  watching = true;
  syncListener();
  return () => seenOutsideScopes;
}

/**
 * Runs `work` and fails it with `error` if it throws, or if a rejection nobody handles is reported
 * before one macrotask after it settled. For a third-party reader that can leave a rejection behind (PDF.js
 * does on some damaged files), so the file it was reading fails, not the whole parse.
 */
export async function failOnStrayRejection<T>(
  work: () => Promise<Result<T>>,
  error: AaError,
): Promise<Result<T>> {
  const scope: Scope = { stray: false };
  open.add(scope);
  syncListener();
  try {
    const result = await work().catch(() => err(error));
    await nextMacrotask();
    return scope.stray ? err(error) : result;
  } finally {
    open.delete(scope);
    syncListener();
  }
}
