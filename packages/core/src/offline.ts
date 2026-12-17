/**
 * Network refusal for processes that must never reach the network: the parse child (`aa __parse`)
 * and the OCR worker thread it starts. The repo's network check keeps our own code off the
 * network; this keeps third-party code there too (a parser or OCR upgrade that grows a download
 * path), by replacing the runtime's connection APIs with functions that throw. Called from a
 * module that the process loads before any other, because imports run before a module's body.
 *
 * Names are given as strings, so the network check, which bans the APIs as code, does not flag
 * the code that takes them away. What stays reachable, outside this refusal (low severity; PR #104
 * and #105 review notes):
 * - `Bun.fetch`, which the runtime makes read-only;
 * - the node modules `node:net`, `node:http`, `node:https` and `node:tls`;
 * - Bun's built-in `undici` (`require("undici").fetch`), the one a polyfill-style library might
 *   plausibly use;
 * - a `new Worker` from a Blob URL, which starts with fresh globals and a working `fetch`.
 * The network check bans all of them in our code, and no bundled module imports them (neither
 * binary's source map lists them).
 */

/** Globals that open connections. */
export const REFUSED_NETWORK_GLOBALS = [
  "fetch",
  "WebSocket",
  "XMLHttpRequest",
  "EventSource",
] as const;

/** Bun's own APIs that open or accept connections, as named on the `Bun` object. */
export const REFUSED_BUN_NETWORK_APIS = ["connect", "listen", "serve", "udpSocket"] as const;

/** The message every refused call throws with. */
export const NETWORK_REFUSED = "network access is refused in this process";

function refused(): never {
  throw new Error(NETWORK_REFUSED);
}

/**
 * Replaces `name` on `target` with the refusal, read-only and non-configurable, so later code can
 * put it back neither by assignment nor with `Object.defineProperty` (a polyfill's usual way in).
 */
function pin(target: object, name: string): void {
  Object.defineProperty(target, name, { value: refused, writable: false, configurable: false });
}

/** Takes the network away from this process (or worker thread), for good. */
export function refuseNetwork(): void {
  for (const name of REFUSED_NETWORK_GLOBALS) pin(globalThis, name);
  for (const name of REFUSED_BUN_NETWORK_APIS) pin(Bun, name);
}
