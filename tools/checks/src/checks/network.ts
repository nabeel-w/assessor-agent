import { type BannedPattern, nodeModule, scanBanned } from "#src/banned.ts";
import type { Repo } from "#src/repo.ts";
import type { CheckReport } from "#src/types.ts";

/** The only workspace allowed to talk to the network (BUILD-SPEC P1, boundary 2). */
const NETWORK_WORKSPACE = "packages/llm";

const outsideLlm = (pattern: Omit<BannedPattern, "exempt">): BannedPattern => ({
  ...pattern,
  exempt: [NETWORK_WORKSPACE],
});

export const NETWORK_PATTERNS: readonly BannedPattern[] = [
  outsideLlm({
    rule: "network/fetch",
    message: "fetch is only allowed in packages/llm",
    token: /(?<![\w$.])fetch\s*\(|\b(?:globalThis|window|self)\s*\.\s*fetch\b/g,
  }),
  outsideLlm({
    rule: "network/socket-api",
    message: "WebSocket, XMLHttpRequest and EventSource are only allowed in packages/llm",
    token: /\b(?:WebSocket|XMLHttpRequest|EventSource)\b/g,
  }),
  outsideLlm({
    rule: "network/bun-socket",
    message:
      "Bun.connect, Bun.listen, Bun.serve and Bun.udpSocket are only allowed in packages/llm",
    token: /\bBun\s*\.\s*(?:connect|listen|serve|udpSocket)\b/g,
  }),
  outsideLlm({
    rule: "network/module",
    message: "net, http, https, tls, dgram and http2 are only allowed in packages/llm",
    ref: nodeModule("net", "http", "https", "tls", "dgram", "http2"),
  }),
];

/** check:network — no network access outside packages/llm (BUILD-SPEC P1). */
export function checkNetwork(repo: Repo): CheckReport {
  return { violations: scanBanned(repo, NETWORK_PATTERNS) };
}
