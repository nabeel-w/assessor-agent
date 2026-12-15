import { z } from "zod";

/** Top-level `aa` commands (BUILD-SPEC Appendix B and Amendment A1), plus the sandbox child entry. */
export const CliCommand = z.enum([
  "init",
  "unlock",
  "lock",
  "ingest",
  "controls",
  "search",
  "gaps",
  "map",
  "review",
  "ask",
  "rfi",
  "memory",
  "export",
  "seal",
  "audit",
  "doctor",
  "destroy",
  "model",
  "__parse",
]);
export type CliCommand = z.infer<typeof CliCommand>;

/** Model servers and hosted providers (Package decisions; Amendment A1). */
export const ModelProvider = z.enum([
  "llama-cpp",
  "ollama",
  "vllm",
  "openai",
  "anthropic",
  "gemini",
  "openrouter",
  "openai-compatible",
]);
export type ModelProvider = z.infer<typeof ModelProvider>;

/** `process.platform` and `process.arch` values of the six release targets. */
export const Platform = z.enum(["linux", "darwin", "win32"]);
export type Platform = z.infer<typeof Platform>;
export const Arch = z.enum(["x64", "arm64"]);
export type Arch = z.infer<typeof Arch>;
