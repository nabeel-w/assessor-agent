import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { REPO_ROOT } from "@aa/tools-build/run";
import { EMBEDDED_DATA } from "@aa/tools-checks/embedded-data";
import { readInventory } from "#src/inventory.ts";
import {
  disallowed,
  embeddedLicences,
  formatLicenceReport,
  LICENCE_TEXTS,
} from "#src/licence-report.ts";
import { buildSbom, formatSbom, integrityHash, npmPurl, runtimePurl } from "#src/sbom.ts";
import { packageNotices } from "#src/third-party.ts";
import { fixtureRepo, sri } from "./support.ts";

const PRODUCT = { name: "assessor-agent", version: "1.2.3" };
const TIMESTAMP = "2026-12-15T00:00:00Z";
const RUNTIME = "1.4.4";
const golden = (name: string) => Bun.file(`${import.meta.dir}/fixtures/${name}`).text();
const EMPTY = { packages: [], direct: [] };
const inventory = (repo = fixtureRepo()) => readInventory(repo) ?? EMPTY;
const packages = (repo = fixtureRepo()) => inventory(repo).packages;

describe("npmPurl", () => {
  test("percent-encodes the scope's @", () => {
    expect(npmPurl("@scope/name", "1.0.0")).toBe("pkg:npm/%40scope/name@1.0.0");
    expect(npmPurl("zod", "4.6.7")).toBe("pkg:npm/zod@4.6.7");
  });
});

describe("integrityHash", () => {
  test("decodes SRI base64 to hex", () => {
    expect(integrityHash(sri(255))).toEqual({ alg: "SHA-512", content: "ff".repeat(64) });
    expect(integrityHash("sha1-AAAAAAAAAAAAAAAAAAAAAAAAAAA= sha512-x")).toEqual({
      alg: "SHA-1",
      content: "00".repeat(20),
    });
  });

  test.each(["", "md5-AAAA", "sha512-", "sha512-not base64"])("ignores %j", (text) => {
    expect(integrityHash(text)).toBeUndefined();
  });
});

describe("buildSbom", () => {
  test("matches the golden CycloneDX file", async () => {
    expect(formatSbom(buildSbom(PRODUCT, RUNTIME, TIMESTAMP, inventory()))).toBe(
      await golden("sbom.cdx.json"),
    );
  });

  test("lists the Bun runtime as a required component the product depends on", () => {
    const sbom = buildSbom(PRODUCT, RUNTIME, TIMESTAMP, inventory());
    const ref = runtimePurl(RUNTIME);
    expect(ref).toBe("pkg:github/oven-sh/bun@bun-v1.4.4");
    expect(sbom.components).toContainEqual(
      expect.objectContaining({ "bom-ref": ref, scope: "required", version: RUNTIME }),
    );
    expect(sbom.dependencies).toContainEqual({
      ref: "assessor-agent@1.2.3",
      dependsOn: [ref, "pkg:npm/alpha@1.0.0", "pkg:npm/ocr@2.0.0", "pkg:npm/zed@1.0.0"],
    });
  });

  test("every dependency reference names a component", () => {
    interface Bom {
      metadata: { component: { "bom-ref": string } };
      components: { "bom-ref": string }[];
      dependencies: { ref: string; dependsOn: string[] }[];
    }
    const bom: Bom = JSON.parse(formatSbom(buildSbom(PRODUCT, RUNTIME, TIMESTAMP, inventory())));
    const refs = new Set([bom.metadata.component, ...bom.components].map((c) => c["bom-ref"]));
    expect(bom.dependencies.map((d) => d.ref)).toEqual([...refs]);
    for (const dep of bom.dependencies) {
      for (const ref of dep.dependsOn) expect(refs.has(ref)).toBe(true);
    }
  });

  test("is deterministic", () => {
    const first = formatSbom(buildSbom(PRODUCT, RUNTIME, TIMESTAMP, inventory()));
    expect(formatSbom(buildSbom(PRODUCT, RUNTIME, TIMESTAMP, inventory()))).toBe(first);
  });
});

describe("licence report", () => {
  test("matches the golden report", async () => {
    const repo = fixtureRepo();
    const notices = packageNotices(repo, packages(repo));
    expect(formatLicenceReport(PRODUCT, RUNTIME, packages(repo), [], notices)).toBe(
      await golden("LICENCES.md"),
    );
  });

  test("lists embedded data under its own licence, with the text shipped beside it", () => {
    const record = {
      package: "ocr-data",
      version: "1.0.0",
      file: "eng.gz",
      importedBy: "packages/assets/src/embedded.ts",
      sha256: "0",
      licence: "Apache-2.0",
      source: "synthetic",
    };
    const report = formatLicenceReport(PRODUCT, RUNTIME, packages(), [record]);
    expect(report).toContain(
      "| ocr-data | 1.0.0 | eng.gz | Apache-2.0 | LICENCE-Apache-2.0.txt |\n",
    );
    expect(embeddedLicences([record, { ...record, file: "osd.gz" }])).toEqual(["Apache-2.0"]);
  });

  test("ships the canonical Apache-2.0 text, and a text for every embedded data licence", async () => {
    for (const spdx of embeddedLicences(EMBEDDED_DATA)) {
      expect(LICENCE_TEXTS.has(spdx)).toBe(true);
    }
    const apache = await Bun.file(join(REPO_ROOT, LICENCE_TEXTS.get("Apache-2.0") ?? "")).bytes();
    // SHA-256 of https://www.apache.org/licenses/LICENSE-2.0.txt
    expect(new Bun.CryptoHasher("sha256").update(apache).digest("hex")).toBe(
      "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30",
    );
  });

  test("flags installed packages whose licence is not allowed", () => {
    expect(disallowed(packages()).map((p) => p.name)).toEqual(["toolonly", "zed"]);
  });

  test("fails a missing package that is not platform-specific, as the gate does", () => {
    const repo = fixtureRepo({ without: "alpha" });
    const alpha = packages(repo).find((p) => p.name === "alpha");
    expect(alpha?.verdict).toBe("not-installed");
    expect(disallowed(packages(repo)).map((p) => p.name)).toEqual(["alpha", "toolonly", "zed"]);
    expect(formatLicenceReport(PRODUCT, RUNTIME, packages(repo))).toContain(
      "| alpha | 1.0.0 | (missing: run bun install --frozen-lockfile) | shipped | **no** |",
    );
  });
});
