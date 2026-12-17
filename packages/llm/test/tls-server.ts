import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface TlsServer {
  /** `https://127.0.0.1:<port>/v1`, served with a self-signed certificate. */
  readonly baseUrl: string;
  /** Requests that reached the handler (a refused handshake never does). */
  readonly requests: () => number;
  stop(): void;
}

/**
 * A loopback https server with a throwaway self-signed certificate, made by `openssl` in a
 * temporary folder (test code only; no real network). Any request that gets through answers 200.
 */
export function selfSignedServer(): TlsServer {
  const dir = mkdtempSync(join(tmpdir(), "aa-llm-tls-"));
  const key = join(dir, "key.pem");
  const cert = join(dir, "cert.pem");
  const made = Bun.spawnSync(
    ["openssl", "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1"]
      .concat(["-nodes", "-keyout", key, "-out", cert, "-days", "1", "-subj", "/CN=127.0.0.1"])
      .concat(["-addext", "subjectAltName=IP:127.0.0.1"]),
    { stdout: "ignore", stderr: "pipe" },
  );
  if (!made.success) throw new Error(`openssl failed: ${made.stderr.toString()}`);
  let count = 0;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    tls: { key: Bun.file(key), cert: Bun.file(cert) },
    fetch() {
      count += 1;
      return Response.json({ choices: [] });
    },
  });
  return {
    baseUrl: `https://127.0.0.1:${server.port ?? 0}/v1`,
    requests: () => count,
    stop() {
      server.stop(true);
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
