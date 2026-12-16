/**
 * Run as its own process by offline.test.ts: refuses the network, probes every refused API, tries
 * to put the first one back, and prints, as JSON, what happened.
 */
import { REFUSED_NETWORK_GLOBALS, refuseNetwork } from "#src/index.ts";
import { probeNetwork } from "./network-probe.ts";

refuseNetwork();
const [first] = REFUSED_NETWORK_GLOBALS;
const before = Reflect.get(globalThis, first);
const restored =
  Reflect.set(globalThis, first, () => undefined) || Reflect.get(globalThis, first) !== before;
process.stdout.write(JSON.stringify({ ...probeNetwork(), restored }));
