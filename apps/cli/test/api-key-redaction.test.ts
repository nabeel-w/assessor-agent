import { afterEach, describe, expect, spyOn, test } from "bun:test";
import {
  type ApiKey,
  ApiKeySource,
  DEBUG_LOG_FIELDS,
  LogLevel,
  memoryKeyStore,
  ProviderConfig,
} from "@aa/core";
import { resolveApiKey } from "@aa/llm";
import { writeResult } from "#src/output.ts";
import { captureLogger } from "./log-capture.ts";

/** A synthetic hosted-provider key (Amendment A1); it must never reach a log or `--json` output. */
const PLANTED = "sk-test-PLANTED-a1t1-cli-0000";
const MARKER = "PLANTED";

const env = { OPENAI_API_KEY: PLANTED };
const source = ApiKeySource.parse({ from: "env", variable: "OPENAI_API_KEY" });

const config = ProviderConfig.parse({
  chat: {
    provider: "openai",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4.1-mini",
    apiKey: source,
  },
  embeddings: {
    provider: "llama-cpp",
    baseUrl: "http://127.0.0.1:8080/v1",
    model: "bge-m3",
    apiKey: { from: "none" },
  },
  allowHosted: true,
});

async function plantedKey(): Promise<ApiKey> {
  const result = await resolveApiKey(config.chat, { keyStore: memoryKeyStore(), env });
  if (!result.ok || result.value === null) throw new Error("planted key not resolved");
  return result.value;
}

/** Every shape a resolved key can take next to the config in a log call or a result. */
const shapes = (key: ApiKey): unknown[] => [
  key,
  { key },
  [key],
  { config, key },
  { ...config, chat: { ...config.chat, apiKey: key } },
  `${key}`,
];

describe("a planted API key", () => {
  const stdout: string[] = [];
  afterEach(() => {
    stdout.length = 0;
  });

  test.each([false, true])("never reaches a log line (debug: %p)", async (debug) => {
    const key = await plantedKey();
    const { logger, lines } = captureLogger(debug);
    for (const level of LogLevel.options) {
      for (const value of shapes(key)) {
        for (const field of [...Object.keys(DEBUG_LOG_FIELDS), "apiKey", "config", "key"]) {
          logger[level]("cli.start", { [field]: value });
        }
      }
    }
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join("")).not.toContain(MARKER);
  });

  test("never reaches --json output, and the config prints without any key", async () => {
    const key = await plantedKey();
    const write = spyOn(process.stdout, "write").mockImplementation(
      (chunk: unknown) => stdout.push(String(chunk)) > 0,
    );
    try {
      for (const value of shapes(key)) writeResult({ ok: true, value }, { json: true }, () => "");
      writeResult({ ok: true, value: config }, { json: true }, () => "");
    } finally {
      write.mockRestore();
    }
    const printed = stdout.join("");
    expect(printed).toContain("[redacted]");
    expect(printed).toContain('"variable": "OPENAI_API_KEY"');
    expect(printed).not.toContain(MARKER);
  });

  test("never reaches an error printed by the CLI", async () => {
    const bad = await resolveApiKey(config.chat, {
      keyStore: memoryKeyStore(),
      env: { OPENAI_API_KEY: `${PLANTED}\r\nX: y` },
    });
    const write = spyOn(process.stdout, "write").mockImplementation(
      (chunk: unknown) => stdout.push(String(chunk)) > 0,
    );
    // Assigning undefined does not clear an exit code, so restore 0 rather than undefined.
    const saved = process.exitCode ?? 0;
    try {
      writeResult(bad, { json: true }, () => "");
    } finally {
      write.mockRestore();
      process.exitCode = saved;
    }
    expect(stdout.join("")).toContain("USER_INVALID_ARGUMENT");
    expect(stdout.join("")).not.toContain(MARKER);
  });
});
