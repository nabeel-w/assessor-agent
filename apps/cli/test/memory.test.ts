import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  AuditVerifyReport,
  MemoryDeleteReport,
  MemoryItemReport,
  MemoryListReport,
  MemorySearchReport,
} from "@aa/core";
import { embeddings, type MockModelServer, mockModelServer } from "@aa/llm/testing";
import { wordVector } from "@aa/search/testing";
import { scanForCanaries } from "@aa/store/testing";
import { jsonErrorCode, newWorld, scriptedPrompter, type World } from "./engagement-support.ts";

/** Synthetic notes only (guardrail 6); the canary must never reach the disk in clear. */
const CANARY = "Canaryp3t3clinote";
const NOTE = `Patching evidence is in the change tickets, not the policy. ${CANARY}`;

let server: MockModelServer;
beforeEach(() => {
  server = mockModelServer();
});
afterEach(() => server.stop());

async function memoryWorld() {
  const world = await newWorld();
  const { engagementId: id } = await world.init();
  const memory = (...args: string[]) => world.run(["memory", ...args, "--engagement", id]);
  const json = async (...args: string[]) => {
    const run = await memory(...args, "--json");
    expect(run.code).toBe(0);
    return JSON.parse(run.stdout) as unknown;
  };
  return { world, id, memory, json };
}

async function verify(world: World, id: string) {
  const run = await world.run(["audit", "verify", "--engagement", id, "--json"]);
  return AuditVerifyReport.parse(JSON.parse(run.stdout));
}

describe("aa memory", () => {
  test("adds, lists, searches, edits and deletes items, sealed and audited", async () => {
    const { world, id, memory, json } = await memoryWorld();
    const before = (await verify(world, id)).entries;
    const added = MemoryItemReport.parse(
      await json("add", "--text", NOTE, "--control", "ISM-1690", "--control", "ISM-1143"),
    );
    expect(added.item).toMatchObject({
      kind: "note",
      text: NOTE,
      ismIds: ["ISM-1690", "ISM-1143"],
    });
    const style = MemoryItemReport.parse(
      await json("add", "--kind", "style", "--text", "Write 'patched', not 'updated'."),
    );

    const listed = MemoryListReport.parse(await json("list"));
    expect(listed.items.map((item) => item.id)).toEqual([added.item.id, style.item.id]);
    const linked = MemoryListReport.parse(await json("list", "--control", "ISM-1690"));
    expect(linked.items.map((item) => item.id)).toEqual([added.item.id]);
    const text = await memory("list", "--kind", "style");
    expect(text.stdout).toContain(`1 item in the memory of engagement ${id}.`);
    expect(text.stdout).toContain(`${style.item.id}  style; no controls`);

    const found = MemorySearchReport.parse(await json("search", "change", "tickets"));
    expect(found).toMatchObject({ mode: "keyword", keywordOnly: "not_configured", embedded: 0 });
    expect(found.hits.map((hit) => hit.item.id)).toEqual([added.item.id]);
    const shown = await memory("search", '"change tickets"');
    expect(shown.stdout).toContain("1 hit in the memory of engagement");
    expect(shown.stdout).toContain("keyword search only, no embedding model configured");

    const edited = MemoryItemReport.parse(
      await json("edit", added.item.id, "--text", `The tickets hold it. ${CANARY}`),
    );
    expect(edited.item).toMatchObject({ revision: 2, ismIds: ["ISM-1690", "ISM-1143"] });
    const deleted = MemoryDeleteReport.parse(await json("delete", style.item.id));
    expect(deleted).toEqual({ engagementId: id, id: style.item.id, kind: "style" });
    expect(jsonErrorCode(await memory("delete", style.item.id, "--json"))).toBe("USER_NOT_FOUND");

    // Ten commands, each an unlock and a lock; two adds, two searches, an edit and a delete are
    // audited; lists are not, nor the delete of an item that is not there.
    const after = await verify(world, id);
    expect(after.status).toBe("intact");
    expect(after.entries - before).toBe(10 * 2 + 6);
    const scan = await scanForCanaries(world.dataRoot, [CANARY, CANARY.toLowerCase()]);
    expect(scan.hits).toEqual([]);
  }, 60_000);

  test("asks for the text at a terminal, and needs --text without one", async () => {
    const { world, id, memory } = await memoryWorld();
    const prompter = scriptedPrompter(["Asked at the terminal."]);
    const add = ["memory", "add", "--engagement", id, "--json"];
    const asked = await world.run(add, { prompter });
    expect(asked.code).toBe(0);
    expect(MemoryItemReport.parse(JSON.parse(asked.stdout)).item.text).toBe(
      "Asked at the terminal.",
    );
    expect(prompter.asked).toEqual(["Text of the memory item"]);
    const none = await memory("add", "--json");
    expect(none.code).toBe(1);
    expect(jsonErrorCode(none)).toBe("USER_INVALID_ARGUMENT");
    const nothing = await memory("edit", MemoryItemReport.parse(JSON.parse(asked.stdout)).item.id);
    expect(nothing.stderr).toContain("Give the new text with --text");
  }, 60_000);

  test("searches by meaning with the configured embeddings model", async () => {
    const { world, id, json } = await memoryWorld();
    const set = await world.run([
      "model",
      "set",
      "--engagement",
      id,
      "--role",
      "embeddings",
      ...["--provider", "llama-cpp", "--base-url", server.baseUrl, "--model", "synthetic-embed"],
    ]);
    expect(set.code).toBe(0);
    await json("add", "--text", NOTE);
    await json("add", "--text", "Backups are tested quarterly; ask for the restore log.");
    const answer = () =>
      embeddings((text) => Array.from(wordVector(text)), { model: "synthetic-embed-q8" });
    server.script(answer(), answer());
    const found = MemorySearchReport.parse(await json("search", "restore", "log", "--any"));
    expect(found).toMatchObject({ mode: "hybrid", embedded: 2, match: "any" });
    expect(found.hits[0]?.item.text).toContain("restore log");
    expect(server.requests).toHaveLength(2);
    expect((await verify(world, id)).status).toBe("intact");
    const scan = await scanForCanaries(world.dataRoot, [CANARY, CANARY.toLowerCase()]);
    expect(scan.hits).toEqual([]);
  }, 60_000);
});
