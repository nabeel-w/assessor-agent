/**
 * Run as its own process by offline.test.ts: refuses the network, probes every refused API, tries
 * to put each one back by assignment and by `Object.defineProperty`, and prints, as JSON, what
 * happened.
 */
import { REFUSED_BUN_NETWORK_APIS, REFUSED_NETWORK_GLOBALS, refuseNetwork } from "#src/index.ts";
import { probeNetwork } from "./network-probe.ts";

const replacement = () => undefined;

/** True if `name` on `target` no longer holds the refusal after one way of putting an API back. */
function restore(target: object, name: string, put: () => unknown): boolean {
  const before = Reflect.get(target, name);
  try {
    put();
  } catch {
    // A non-configurable, read-only property makes defineProperty throw; that is the refusal holding.
  }
  return Reflect.get(target, name) !== before;
}

/** Both ways of putting `name` back on `target`, as `[assigned, defined]`. */
const restoreBothWays = (target: object, name: string): [boolean, boolean] => [
  restore(target, name, () => Reflect.set(target, name, replacement)),
  restore(target, name, () => Object.defineProperty(target, name, { value: replacement })),
];

refuseNetwork();
const attempts = [
  ...REFUSED_NETWORK_GLOBALS.map((name) => restoreBothWays(globalThis, name)),
  ...REFUSED_BUN_NETWORK_APIS.map((name) => restoreBothWays(Bun, name)),
];
const restored = attempts.some(([assigned, defined]) => assigned || defined);
process.stdout.write(JSON.stringify({ ...probeNetwork(), attempts: attempts.length, restored }));
