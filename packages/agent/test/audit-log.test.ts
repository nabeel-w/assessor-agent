import { expect, test } from "bun:test";
import { auditedEngagement, unwrap, verified } from "@aa/audit/testing";
import { assessControl } from "#src/index.ts";
import { fixtureLoop, GOOD, ISM, MADE_UP, toolCall } from "./support.ts";

test("every step goes into the engagement's real audit log, which still verifies", async () => {
  const engagement = await auditedEngagement();
  const turns = [{ tools: [toolCall("list_files")] }, { draft: MADE_UP }, { draft: GOOD }];
  const { loop } = fixtureLoop(turns, { log: engagement.log });
  const proposal = unwrap(await assessControl(loop, ISM));
  expect(proposal.status).toBe("proposed");
  // creation, gathered, one tool call, two verifications and the record
  const report = await verified(engagement);
  expect(report).toMatchObject({ status: "intact", entries: 6 });
});
