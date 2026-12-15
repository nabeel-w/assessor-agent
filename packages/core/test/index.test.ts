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
    "MediaType",
    "ParseOutput",
    "Argon2idParams",
    "ARGON2ID_PARAMS",
  ]) {
    expect(core).toHaveProperty(name);
  }
});
