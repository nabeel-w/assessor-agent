import { type BannedPattern, nodeModule, scanBanned, valueUse } from "#src/banned.ts";
import type { Repo } from "#src/repo.ts";
import type { CheckReport } from "#src/types.ts";

/** The only workspace allowed to talk to the network (BUILD-SPEC P1, boundary 2). */
const NETWORK_WORKSPACE = "packages/llm";

const outsideLlm = (pattern: Omit<BannedPattern, "exempt">): BannedPattern => ({
  ...pattern,
  exempt: [NETWORK_WORKSPACE],
});

/**
 * Bun APIs that open connections. `sql`/`SQL` are here because Bun's SQL client also speaks
 * Postgres and MySQL; check:location separately keeps it inside packages/store.
 */
const NETWORK_BUN_APIS = [
  "connect",
  "listen",
  "serve",
  "udpSocket",
  "fetch",
  "dns",
  "sql",
  "SQL",
  "s3",
  "S3Client",
  "redis",
  "RedisClient",
];

/**
 * Network bans apply to every code file of every workspace except packages/llm, tests
 * included, so CI never reaches the network.
 */
export const NETWORK_PATTERNS: readonly BannedPattern[] = [
  outsideLlm({
    rule: "network/fetch",
    message: "fetch is only allowed in packages/llm",
    token: new RegExp(
      String.raw`(?<!\btypeof\s+)(?<!\b(?:function\s+[A-Za-z_$][\w$]*|\bconst\s+[A-Za-z_$][\w$]*\s*=)?\s*\(\s*\{\s*)(?:${valueUse("fetch")})|\b(?:globalThis|window|self)\s*\??\.\s*fetch\b`,
      "g",
    ),
  }),
  outsideLlm({
    rule: "network/socket-api",
    message: "WebSocket, XMLHttpRequest and EventSource are only allowed in packages/llm",
    token: /\b(?:WebSocket|XMLHttpRequest|EventSource)\b/g,
  }),
  outsideLlm({
    rule: "network/bun-api",
    message: `Bun's network APIs (${NETWORK_BUN_APIS.join(", ")}) are only allowed in packages/llm`,
    bunApi: NETWORK_BUN_APIS,
  }),
  outsideLlm({
    rule: "network/module",
    message:
      "net, http, https, tls, dgram, http2, dns and undici are only allowed in packages/llm (type-only imports included)",
    ref: nodeModule("net", "http", "https", "tls", "dgram", "http2", "dns", "undici"),
  }),
];

/** check:network — no network access outside packages/llm (BUILD-SPEC P1). */
export function checkNetwork(repo: Repo): CheckReport {
  return { violations: scanBanned(repo, NETWORK_PATTERNS) };
}
