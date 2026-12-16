import type { EmbeddedData } from "@aa/tools-checks/embedded-data";
import { licenceIds } from "@aa/tools-checks/spdx";
import type { PackageRecord } from "#src/inventory.ts";
import { byCodeUnit } from "#src/order.ts";
import type { Product } from "#src/sbom.ts";
import { noticeDir, type PackageNotices, THIRD_PARTY_DIR } from "#src/third-party.ts";

export const LICENCE_REPORT_FILE = "LICENCES.md";

/** Packages that break the licence gate: not allowed, or missing though not platform-specific. */
export function disallowed(packages: readonly PackageRecord[]): PackageRecord[] {
  return packages.filter((pkg) => pkg.verdict === "not-allowed" || pkg.verdict === "not-installed");
}

/** Licence column and Allowed column of the report, by gate verdict. */
function columns(pkg: PackageRecord): { licence: string; allowed: string } {
  switch (pkg.verdict) {
    case "other-platform":
      return { licence: "(not installed on this host)", allowed: "not checked" };
    case "not-installed":
      return { licence: "(missing: run bun install --frozen-lockfile)", allowed: "**no**" };
    default:
      return {
        licence: pkg.licence ?? "(none)",
        allowed: pkg.verdict === "allowed" ? "yes" : "**no**",
      };
  }
}

const label = (pkg: PackageRecord) => columns(pkg).licence;

/** Markdown table cells cannot hold a raw `|` or line break. */
const cell = (text: string) => text.replace(/\|/g, "\\|").replace(/\s+/g, " ");

function countsTable(packages: readonly PackageRecord[]): string[] {
  const counts = new Map<string, { shipped: number; dev: number }>();
  for (const pkg of packages) {
    const entry = counts.get(label(pkg)) ?? { shipped: 0, dev: 0 };
    if (pkg.shipped) entry.shipped++;
    else entry.dev++;
    counts.set(label(pkg), entry);
  }
  const rows = [...counts.entries()]
    .sort((a, b) => byCodeUnit(a[0], b[0]))
    .map(([licence, n]) => `| ${cell(licence)} | ${n.shipped} | ${n.dev} |`);
  return ["| Licence | Shipped | Dev only |", "|---|---|---|", ...rows];
}

function packageTable(packages: readonly PackageRecord[]): string[] {
  const rows = packages.map((pkg) => {
    const { licence, allowed } = columns(pkg);
    const use = pkg.shipped ? "shipped" : "dev only";
    return `| ${cell(pkg.name)} | ${cell(pkg.version)} | ${cell(licence)} | ${use} | ${allowed} |`;
  });
  return ["| Package | Version | Licence | Use | Allowed |", "|---|---|---|---|---|", ...rows];
}

/** The full licence texts the release can ship, by SPDX id: their path in the repo. */
export const LICENCE_TEXTS: ReadonlyMap<string, string> = new Map([
  ["Apache-2.0", "tools/release/licences/Apache-2.0.txt"],
]);

/** The file a licence's full text ships as, next to the report. */
export const licenceTextFile = (spdx: string): string => `LICENCE-${spdx}.txt`;

/** The licences of the embedded data, each once, sorted. */
export const embeddedLicences = (embedded: readonly EmbeddedData[]): string[] =>
  [...new Set(embedded.map((record) => record.licence))].sort(byCodeUnit);

/** Shipped packages that name `spdx` in their licence expression. */
const shippedUnder = (packages: readonly PackageRecord[], spdx: string): PackageRecord[] =>
  packages.filter((pkg) => pkg.shipped && licenceIds(pkg.licence ?? "").includes(spdx));

/**
 * The licences whose full text the release ships, sorted: every licence of the embedded data
 * (which must have a text) and every licence a shipped package names that has one in
 * LICENCE_TEXTS. Apache-2.0 requires its text in every copy; packages often ship only a notice.
 */
export function licenceTextsToShip(
  packages: readonly PackageRecord[],
  embedded: readonly EmbeddedData[],
): string[] {
  const fromPackages = [...LICENCE_TEXTS.keys()].filter(
    (spdx) => shippedUnder(packages, spdx).length > 0,
  );
  return [...new Set([...embeddedLicences(embedded), ...fromPackages])].sort(byCodeUnit);
}

function embeddedSection(embedded: readonly EmbeddedData[]): string[] {
  if (embedded.length === 0) return [];
  const rows = embedded.map(
    (r) =>
      `| ${cell(r.package)} | ${cell(r.version)} | ${cell(r.file)} | ${cell(r.licence)} | ${cell(licenceTextFile(r.licence))} |`,
  );
  return [
    "## Embedded data",
    "",
    "Data files compiled into the binary under a licence of their own, which can differ from the",
    "licence field of the package that ships them (recorded in tools/checks, embedded-data). The",
    "full text of each licence ships next to this report.",
    "",
    "| Package | Version | File | Data licence | Licence text |",
    "|---|---|---|---|---|",
    ...rows,
    "",
  ];
}

const idList = (ids: readonly string[]) => (ids.length === 0 ? "none" : ids.join(", "));

function textsSection(packages: readonly PackageRecord[], embedded: readonly EmbeddedData[]) {
  const rows = licenceTextsToShip(packages, embedded).map((spdx) => {
    const shipped = shippedUnder(packages, spdx).map((pkg) => `${pkg.name} ${pkg.version}`);
    const data = embedded.filter((r) => r.licence === spdx).map((r) => `${r.package} ${r.file}`);
    return `| ${cell(spdx)} | ${cell(licenceTextFile(spdx))} | ${cell(idList(shipped))} | ${cell(idList(data))} |`;
  });
  if (rows.length === 0) return [];
  return [
    "## Licence texts",
    "",
    "The full text of each of these licences ships next to this report.",
    "",
    "| Licence | Text | Shipped packages | Embedded data |",
    "|---|---|---|---|",
    ...rows,
    "",
  ];
}

function noticesSection(notices: readonly PackageNotices[]): string[] {
  if (notices.length === 0) return [];
  const rows = notices.map(({ pkg, files }) => {
    const copied = files.map((file) => file.target).join(", ");
    const shown =
      files.length > 0
        ? copied
        : pkg.manifest === undefined
          ? "(not installed on this host)"
          : "(none in the package)";
    return `| ${cell(pkg.name)} | ${cell(pkg.version)} | ${cell(label(pkg))} | ${cell(shown)} |`;
  });
  return [
    "## Notices",
    "",
    `Each shipped package's own licence and notice files, with its copyright lines, are copied`,
    `unchanged under ${THIRD_PARTY_DIR}/ (${noticeDir({ name: "<name>", version: "<version>" })}/).`,
    "",
    "| Package | Version | Licence | Files |",
    "|---|---|---|---|",
    ...rows,
    "",
  ];
}

/**
 * The licence report shipped with a release: totals by licence, then every package. Uses the
 * licence data and allow-list of the tools/checks licence gate, so the two never disagree.
 */
export function formatLicenceReport(
  product: Product,
  runtimeVersion: string,
  packages: readonly PackageRecord[],
  embedded: readonly EmbeddedData[] = [],
  notices: readonly PackageNotices[] = [],
): string {
  const shipped = packages.filter((pkg) => pkg.shipped).length;
  return [
    `# Licence report: ${product.name} ${product.version}`,
    "",
    `${packages.length} third-party packages from bun.lock: ${shipped} shipped in the binary's`,
    `run-time closure, ${packages.length - shipped} used only to build and test it. Licences are`,
    "read from each installed package.json and checked against the allow-list of the repo's",
    "licence gate (tools/checks). Platform-specific packages for other hosts are listed but not",
    "checked here; any other package that is not installed fails, as in the gate.",
    "",
    "## Runtime",
    "",
    `Every binary embeds the Bun runtime ${runtimeVersion}. It is not in bun.lock, so the gate`,
    "does not check it. Bun is MIT licensed and statically links JavaScriptCore and WebKit",
    "(LGPL-2) and other libraries listed in Bun's licence page.",
    "",
    "## Totals",
    "",
    ...countsTable(packages),
    "",
    "## Packages",
    "",
    ...packageTable(packages),
    "",
    ...embeddedSection(embedded),
    ...textsSection(packages, embedded),
    ...noticesSection(notices),
  ].join("\n");
}
