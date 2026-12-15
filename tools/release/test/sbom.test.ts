import { describe, expect, test } from "bun:test";
import { readInventory } from "#src/inventory.ts";
import { disallowed, formatLicenceReport } from "#src/licence-report.ts";
import { buildSbom, formatSbom, integrityHash, npmPurl, runtimePurl } from "#src/sbom.ts";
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
    expect(formatLicenceReport(PRODUCT, RUNTIME, packages())).toBe(await golden("LICENCES.md"));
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
