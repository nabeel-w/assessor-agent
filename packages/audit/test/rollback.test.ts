import { expect, test } from "bun:test";
import { cp, rm } from "node:fs/promises";
import { join } from "node:path";
import { parseExpectedHead } from "@aa/core";
import { verifyAuditLog } from "#src/index.ts";
import { auditedEngagement, laterEvent, openAgain, unwrap, verified } from "./support.ts";

/**
 * Issue #100: an older database and its matching seal, put back together, pass every check of
 * `aa audit verify`; only a head recorded outside the data folder catches them.
 */
test("an older database and seal put back are caught against the newer recorded head", async () => {
  const audited = await auditedEngagement(3);
  unwrap(await audited.store.close());
  const folder = join(audited.dataRoot, "engagements", audited.engagementId);
  const older = `${folder}.older`;
  await cp(folder, older, { recursive: true });

  const again = await openAgain(audited);
  const log = unwrap(again.log);
  unwrap(await log.append("system", laterEvent(3)));
  unwrap(await log.append("system", laterEvent(4)));
  unwrap(await again.store.close());
  const newer = await verified(audited);
  expect(newer).toMatchObject({ status: "intact", signedEntries: 5 });
  const recorded = { entries: 5, head: newer.head ?? "" };

  await rm(folder, { recursive: true, force: true });
  await cp(older, folder, { recursive: true });
  const check = (expectedHead = recorded) =>
    verifyAuditLog(audited.dataRoot, audited.engagementId, {
      publicKey: audited.publicKey,
      expectedHead,
    });
  // Without the recorded head, the older state is indistinguishable from the real one.
  expect((await verified(audited)).status).toBe("intact");
  const report = unwrap(await check());
  expect(report.status).toBe("tampered");
  expect(report.problem).toEqual({ kind: "rolled_back", seq: 3 });
  // A head the log does reach, recorded when it held three entries, still passes.
  const reached = unwrap(await check({ entries: 3, head: report.head ?? "" }));
  expect(reached).toMatchObject({ status: "intact", problem: null });
  // Another history with as many entries is caught at the recorded place.
  const forked = unwrap(await check({ entries: 2, head: "0".repeat(64) }));
  expect(forked.problem).toEqual({ kind: "rolled_back", seq: 1 });
});

test("--expect-head takes <entries>:<hash> and nothing else", () => {
  const head = "a".repeat(64);
  expect(unwrap(parseExpectedHead(`12:${head}`))).toEqual({ entries: 12, head });
  for (const bad of [`0:${head}`, `12:${head.toUpperCase()}`, "12:abc", head, `-1:${head}`, ""]) {
    const parsed = parseExpectedHead(bad);
    expect(parsed.ok ? "" : parsed.error.code).toBe("USER_INVALID_ARGUMENT");
  }
});
