import { describe, expect, test } from "bun:test";
import { readInventory } from "#src/inventory.ts";
import { disallowed, formatLicenceReport } from "#src/licence-report.ts";
import { buildSbom, formatSbom, integrityHash, npmPurl } from "#src/sbom.ts";
import { fixtureRepo, sri } from "./support.ts";

const PRODUCT = { name: "assessor-agent", version: "1.2.3" };
const TIMESTAMP = "2026-12-15T00:00:00Z";
const golden = (name: string) => Bun.file(`${import.meta.dir}/fixtures/${name}`).text();
const packages = () => readInventory(fixtureRepo()) ?? [];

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
    expect(formatSbom(buildSbom(PRODUCT, TIMESTAMP, packages()))).toBe(
      await golden("sbom.cdx.json"),
    );
  });

  test("is deterministic", () => {
    const first = formatSbom(buildSbom(PRODUCT, TIMESTAMP, packages()));
    expect(formatSbom(buildSbom(PRODUCT, TIMESTAMP, packages()))).toBe(first);
  });
});

describe("licence report", () => {
  test("matches the golden report", async () => {
    expect(formatLicenceReport(PRODUCT, packages())).toBe(await golden("LICENCES.md"));
  });

  test("flags installed packages whose licence is not allowed", () => {
    expect(disallowed(packages()).map((p) => p.name)).toEqual(["toolonly", "zed"]);
  });
});
