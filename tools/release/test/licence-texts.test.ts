import { describe, expect, test } from "bun:test";
import { EMBEDDED_DATA, type EmbeddedData } from "@aa/tools-checks/embedded-data";
import { readInventory } from "#src/inventory.ts";
import { formatLicenceReport, LICENCE_TEXTS, licenceTextsToShip } from "#src/licence-report.ts";
import { packageNotices } from "#src/third-party.ts";
import { fixtureRepo } from "./support.ts";

const PRODUCT = { name: "assessor-agent", version: "1.2.3" };
const packages = (repo = fixtureRepo()) => readInventory(repo)?.packages ?? [];

const embedded = (licence: string): EmbeddedData => ({
  package: "ocr-data",
  version: "1.0.0",
  file: "eng.gz",
  importedBy: "packages/assets/src/embedded.ts",
  sha256: "0",
  licence,
  source: "synthetic",
});

describe("licenceTextsToShip", () => {
  test("ships Apache-2.0 for shipped packages under it, with no embedded data", () => {
    // beta@2.0.0 and ocr@2.0.0 are shipped Apache-2.0; MIT has no text in LICENCE_TEXTS.
    expect(licenceTextsToShip(packages(), [])).toEqual(["Apache-2.0"]);
  });

  test("ships nothing when no shipped package or embedded data needs a text", () => {
    const shippedMit = packages().map((pkg) => ({ ...pkg, licence: "MIT" }));
    expect(licenceTextsToShip(shippedMit, [])).toEqual([]);
    const devOnly = packages().map((pkg) => ({ ...pkg, shipped: false }));
    expect(licenceTextsToShip(devOnly, [])).toEqual([]);
  });

  test("finds a licence inside an expression, and adds every embedded data licence", () => {
    const dual = packages().map((pkg) => ({ ...pkg, licence: "(MIT OR Apache-2.0)" }));
    expect(licenceTextsToShip(dual, [])).toEqual(["Apache-2.0"]);
    const none = packages().map((pkg) => ({ ...pkg, shipped: false }));
    expect(licenceTextsToShip(none, [embedded("Apache-2.0")])).toEqual(["Apache-2.0"]);
    expect(licenceTextsToShip(none, [embedded("CC-BY-4.0")])).toEqual(["CC-BY-4.0"]);
  });

  test("the real release has a text for every licence it ships", () => {
    for (const spdx of licenceTextsToShip([], EMBEDDED_DATA)) {
      expect(LICENCE_TEXTS.has(spdx)).toBe(true);
    }
  });
});

describe("packageNotices", () => {
  const repo = fixtureRepo();
  const notices = packageNotices(repo, packages(repo));
  const byName = (name: string, version: string) =>
    notices.find((entry) => entry.pkg.name === name && entry.pkg.version === version);

  test("lists shipped packages only", () => {
    expect(notices.map((n) => `${n.pkg.name}@${n.pkg.version}`)).toEqual([
      "alpha@1.0.0",
      "beta@2.0.0",
      "dup@1.0.0",
      "gamma@1.0.0",
      "ocr@2.0.0",
      "zed@1.0.0",
    ]);
  });

  test("copies licence and notice files, in any case and with a suffix, never folders", () => {
    expect(byName("alpha", "1.0.0")?.files).toEqual([
      { source: "node_modules/alpha/LICENSE", target: "third-party/alpha@1.0.0/LICENSE" },
      { source: "node_modules/alpha/NOTICE", target: "third-party/alpha@1.0.0/NOTICE" },
    ]);
    expect(byName("ocr", "2.0.0")?.files.map((f) => f.target)).toEqual([
      "third-party/ocr@2.0.0/license.md",
    ]);
    expect(byName("beta", "2.0.0")?.files).toEqual([]);
  });

  test("the report lists every shipped package's files, or why it has none", () => {
    const without = fixtureRepo({ without: "alpha" });
    const report = formatLicenceReport(
      PRODUCT,
      "1.4.4",
      packages(without),
      [],
      packageNotices(without, packages(without)),
    );
    expect(report).toContain(
      "| alpha | 1.0.0 | (missing: run bun install --frozen-lockfile) | (not installed on this host) |",
    );
    expect(report).toContain("| beta | 2.0.0 | Apache-2.0 | (none in the package) |");
  });
});
