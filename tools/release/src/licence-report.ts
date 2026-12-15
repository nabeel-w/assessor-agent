import type { PackageRecord } from "#src/inventory.ts";
import { byCodeUnit } from "#src/order.ts";
import type { Product } from "#src/sbom.ts";

export const LICENCE_REPORT_FILE = "LICENCES.md";

const NOT_INSTALLED = "(not installed on this host)";

/** Packages that break the licence gate: installed here with a licence not on the allow-list. */
export function disallowed(packages: readonly PackageRecord[]): PackageRecord[] {
  return packages.filter((pkg) => pkg.installed && !pkg.allowed);
}

const label = (pkg: PackageRecord) => (pkg.installed ? (pkg.licence ?? "(none)") : NOT_INSTALLED);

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
    const verdict = pkg.installed ? (pkg.allowed ? "yes" : "**no**") : "not checked";
    const use = pkg.shipped ? "shipped" : "dev only";
    return `| ${cell(pkg.name)} | ${cell(pkg.version)} | ${cell(label(pkg))} | ${use} | ${verdict} |`;
  });
  return ["| Package | Version | Licence | Use | Allowed |", "|---|---|---|---|---|", ...rows];
}

/**
 * The licence report shipped with a release: totals by licence, then every package. Uses the
 * licence data and allow-list of the tools/checks licence gate, so the two never disagree.
 */
export function formatLicenceReport(product: Product, packages: readonly PackageRecord[]): string {
  const shipped = packages.filter((pkg) => pkg.shipped).length;
  return [
    `# Licence report: ${product.name} ${product.version}`,
    "",
    `${packages.length} third-party packages from bun.lock: ${shipped} shipped in the binary's`,
    `run-time closure, ${packages.length - shipped} used only to build and test it. Licences are`,
    "read from each installed package.json and checked against the allow-list of the repo's",
    "licence gate (tools/checks). Platform-specific packages for other hosts are listed but not",
    "checked here.",
    "",
    "## Totals",
    "",
    ...countsTable(packages),
    "",
    "## Packages",
    "",
    ...packageTable(packages),
    "",
  ].join("\n");
}
