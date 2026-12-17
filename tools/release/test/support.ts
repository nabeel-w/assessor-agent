import { memoryRepo, type Repo } from "@aa/tools-checks/repo";

/** A synthetic SRI hash: `sha512-` and the base64 of 64 copies of one byte. */
export const sri = (byte: number) => `sha512-${Buffer.alloc(64, byte).toString("base64")}`;

const PACKAGES: Record<string, unknown[]> = {
  "@aa/core": ["@aa/core@workspace:packages/core"],
  alpha: [
    "alpha@1.0.0",
    "",
    {
      dependencies: { beta: "^2.0.0", dup: "1.0.0" },
      peerDependencies: { gamma: "*", maybe: "*" },
      optionalPeers: ["maybe"],
    },
    sri(1),
  ],
  "alpha/beta": ["beta@2.0.0", "", {}, sri(2)],
  "alpha/dup": ["dup@1.0.0", "", {}, sri(3)],
  beta: ["beta@1.0.0", "", {}, sri(4)],
  gamma: ["gamma@1.0.0", "", {}, sri(5)],
  maybe: ["maybe@1.0.0", "", {}, sri(6)],
  lint: ["lint@3.0.0", "", { dependencies: { beta: "^1.0.0", dup: "1.0.0" } }, sri(7)],
  "lint/dup": ["dup@1.0.0", "", {}, sri(3)],
  "@scope/lint-native": ["@scope/lint-native@3.0.0", "", { os: "darwin", cpu: "arm64" }, sri(8)],
  "@aa/core/zed": ["zed@1.0.0", "", {}, sri(9)],
  ocr: ["ocr@2.0.0", "", {}, ""],
  toolonly: ["toolonly@1.0.0", "", {}, sri(10)],
};

const WORKSPACES = {
  "": {
    name: "fixture",
    dependencies: { alpha: "1.0.0" },
    optionalDependencies: { ocr: "2.0.0" },
    devDependencies: { lint: "3.0.0" },
  },
  "packages/core": { name: "@aa/core", dependencies: { "@aa/other": "workspace:*", zed: "1.0.0" } },
  "tools/build": { name: "@aa/tools-build", dependencies: { toolonly: "1.0.0" } },
};

/** Installed package.json per hoisted path, with each package's licence field. */
const INSTALLED: Record<string, unknown> = {
  alpha: "MIT",
  "alpha/node_modules/beta": "Apache-2.0",
  "alpha/node_modules/dup": "MIT",
  beta: "ISC",
  gamma: "(MIT OR GPL-3.0-only)",
  maybe: "MIT",
  lint: "MIT",
  "lint/node_modules/dup": "MIT",
  "@aa/core/node_modules/zed": "GPL-3.0-only",
  ocr: "Apache-2.0",
  toolonly: undefined,
};

/** Licence and notice files some installed packages carry, and files that are neither. */
const PACKAGE_FILES: Record<string, string> = {
  "node_modules/alpha/LICENSE": "MIT License\nCopyright (c) 2026 Alpha Authors\n",
  "node_modules/alpha/NOTICE": "Alpha notice\n",
  "node_modules/alpha/LICENSE.d/extra.txt": "a folder named like a licence is not copied\n",
  "node_modules/alpha/README.md": "not a licence\n",
  "node_modules/ocr/license.md": "Apache License 2.0 (synthetic)\n",
  "node_modules/lint/LICENSE": "dev only, never shipped\n",
};

/** The text of a bun.lock in Bun's format (JSONC with trailing commas). */
export function lockText(): string {
  const body = JSON.stringify({ lockfileVersion: 1, workspaces: WORKSPACES, packages: PACKAGES });
  return body.replace(/\}$/, ",}");
}

/**
 * A synthetic repo: the bun.lock above and the installed manifests of every package, except the
 * one hoisted at `without`, if given.
 */
export function fixtureRepo(options: { without?: string } = {}): Repo {
  const files: Record<string, string> = { "bun.lock": lockText(), ...PACKAGE_FILES };
  for (const [path, license] of Object.entries(INSTALLED)) {
    if (path === options.without) continue;
    const name = path.split("/node_modules/").at(-1);
    files[`node_modules/${path}/package.json`] = JSON.stringify({ name, license });
  }
  return memoryRepo(files);
}
