import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EvidenceKind } from "@aa/core";
import { LABEL_FILES, labelFileTexts, readLabels } from "#src/index.ts";
import { LABELS_DIR, PACK_DIR } from "./support/pack/fixtures.ts";
import { packLabels } from "./support/pack/labels.ts";
import { PACK_FILES } from "./support/pack/pack.ts";

const committedPaths = () =>
  [...new Bun.Glob("**/*").scanSync({ cwd: PACK_DIR })].map((p) => p.replaceAll("\\", "/")).sort();

describe("the committed evaluation pack", () => {
  test("holds exactly the files its builders make, and at least 300 of them", () => {
    const built = PACK_FILES.map((file) => file.label.path);
    expect(committedPaths()).toEqual([...built].sort());
    expect(built.length).toBeGreaterThanOrEqual(300);
  });

  test.each(PACK_FILES.map((file) => [file.label.path, file] as const))(
    "%s matches its builder",
    async (path, file) => {
      const committed = await Bun.file(join(PACK_DIR, path)).bytes();
      expect(Buffer.from(committed).equals(Buffer.from(await file.build()))).toBe(true);
    },
  );

  test("covers every kind of evidence the task names, in every parsed format", () => {
    const kinds = new Set(PACK_FILES.map((file) => file.label.kind));
    expect([...kinds].sort()).toEqual([...EvidenceKind.options].sort());
    const extensions = new Set(PACK_FILES.map((file) => file.label.path.split(".").pop()));
    for (const extension of [
      "docx",
      "pdf",
      "md",
      "txt",
      "csv",
      "xlsx",
      "eml",
      "png",
      "tif",
      "log",
      "zip",
    ]) {
      expect(extensions.has(extension)).toBe(true);
    }
  });
});

describe("the committed labels", () => {
  test("are the labels the builders make, file by file", async () => {
    for (const [name, text] of Object.entries(labelFileTexts(packLabels()))) {
      expect(await Bun.file(join(LABELS_DIR, name)).text()).toBe(text);
    }
  });

  test("read back through readLabels and pass the schema", async () => {
    const labels = await readLabels(LABELS_DIR);
    if (!labels.ok) throw new Error(labels.error.message);
    expect(labels.value).toEqual(packLabels());
    expect(labels.value.pack.synthetic).toBe(true);
    expect(labels.value.pack.classification).toBe("NC");
  });

  test("wait for the assessor adviser's sign-off", () => {
    expect(packLabels().pack.signOff).toEqual({ status: "pending-adviser" });
  });

  test("readLabels refuses a missing, unreadable or invalid label folder", async () => {
    const missing = await readLabels(join(LABELS_DIR, "absent"));
    expect(missing.ok ? "ok" : missing.error.code).toBe("USER_NOT_FOUND");
    const dir = await mkdtemp(join(tmpdir(), "aa-eval-labels-"));
    try {
      const texts = labelFileTexts(packLabels());
      for (const [name, text] of Object.entries(texts)) await Bun.write(join(dir, name), text);
      await Bun.write(join(dir, LABEL_FILES.controls), "[{");
      const broken = await readLabels(dir);
      expect(broken.ok ? "ok" : broken.error.code).toBe("USER_INVALID_ARGUMENT");
      await Bun.write(join(dir, LABEL_FILES.controls), texts[LABEL_FILES.controls] ?? "");
      await Bun.write(
        join(dir, LABEL_FILES.pack),
        JSON.stringify({ ...packLabels().pack, classification: "P" }),
      );
      const invalid = await readLabels(dir);
      expect(invalid.ok ? "ok" : invalid.error.code).toBe("USER_INVALID_ARGUMENT");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
