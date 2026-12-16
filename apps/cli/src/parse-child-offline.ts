/**
 * Imported first by main.ts: in the parse child (`aa __parse`, started by the sandbox with
 * `AA_PARSE=1`), the network is taken away before any parser loads. Every other command keeps
 * it, because packages/llm needs it.
 */
import { refuseNetwork } from "@aa/core";
import { isParseWorkerEnv } from "@aa/sandbox";

if (isParseWorkerEnv(process.env)) refuseNetwork();
