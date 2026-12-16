import { expect, test } from "bun:test";
import * as core from "#src/index.ts";

test("index re-exports the public API", () => {
  for (const name of [
    "ok",
    "err",
    "aaError",
    "exitCodeFor",
    "AaErrorCode",
    "EngagementId",
    "AuditEntryId",
    "systemClock",
    "fixedClock",
    "LOG_FIELDS",
    "LogEvent",
    "logFieldSchema",
    "CliCommand",
    "CrashReport",
    "SupportReport",
    "reduceError",
    "ProductVersion",
    "MediaType",
    "ParseOutput",
    "Argon2idParams",
    "ARGON2ID_PARAMS",
    "normaliseToken",
    "VECTOR_SHARD_CAPACITY",
    "AuditEvent",
    "AuditEntry",
    "AuditSeal",
    "AuditVerifyReport",
    "AuditPublicKey",
    "Base64Bytes",
    "redactSecrets",
    "isCompiledEntryPath",
    "EngagementManifest",
    "DestructionRecord",
    "InitReport",
    "UnlockReport",
    "LockReport",
    "DestroyReport",
    "UnlockMethod",
    "LockReason",
    "AuditSignature",
  ]) {
    expect(core).toHaveProperty(name);
  }
});
