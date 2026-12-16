/**
 * Network refusal for processes that must never reach the network: the parse child (`aa __parse`)
 * and the OCR worker thread it starts. The repo's network check keeps our own code off the
 * network; this keeps third-party code there too (a parser or OCR upgrade that grows a download
 * path), by replacing the runtime's connection APIs with functions that throw. Called from a
 * module that the process loads before any other, because imports run before a module's body.
 *
 * Names are given as strings, so the network check, which bans the APIs as code, does not flag
 * the code that takes them away. `Bun.fetch` stays: the runtime makes it read-only. It and the
 * node modules (`net`, `http`, `tls`) are outside this refusal; the network check bans them in our
 * code, and no bundled reader uses them.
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
