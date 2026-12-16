import { NETWORK_REFUSED, REFUSED_BUN_NETWORK_APIS, REFUSED_NETWORK_GLOBALS } from "#src/index.ts";

/**
 * How each network API answers a call: `refused` when it throws `refuseNetwork`'s refusal, `other`
 * when it throws anything else. Each is called as a constructor with an argument that is not an
 * address, so an API that was not refused throws before it can open anything (or is not one).
 */
function outcome(target: object, name: string): "refused" | "other" | "ran" {
  try {
    const api = Reflect.get(target, name) as (...args: unknown[]) => unknown;
    Reflect.construct(api, ["not an address"]);
    return "ran";
  } catch (error) {
    return error instanceof Error && error.message === NETWORK_REFUSED ? "refused" : "other";
  }
}

/** The outcome of every API `refuseNetwork` takes away, in this process. */
export const probeNetwork = () => ({
  globals: REFUSED_NETWORK_GLOBALS.map((name) => outcome(globalThis, name)),
  bun: REFUSED_BUN_NETWORK_APIS.map((name) => outcome(Bun, name)),
});
