import { posix } from "node:path";
import type { Repo } from "@aa/tools-checks/repo";
import type { PackageId, PackageRecord } from "#src/inventory.ts";
import { byCodeUnit } from "#src/order.ts";

/** The release folder that holds each shipped package's own licence and notice files. */
export const THIRD_PARTY_DIR = "third-party";

/**
 * Licence and notice file names as packages ship them: LICENSE, LICENCE, COPYING and NOTICE, in
 * any case, with or without a suffix (`LICENSE.md`, `LICENSE-MIT`, `NOTICE.txt`).
 */
const NOTICE_NAME = /^(?:licen[cs]e|copying|notice)(?:[.-][\w.-]*)?$/i;

/** One file copied unchanged from an installed package into the release. */
export interface NoticeFile {
  /** Its path in the repo (under node_modules). */
  readonly source: string;
  /** Its path in the release folder. */
  readonly target: string;
}

/** A shipped package and the licence and notice files it carries. */
export interface PackageNotices {
  readonly pkg: PackageRecord;
  /** Empty when the package ships none, or is not installed on this host. */
  readonly files: readonly NoticeFile[];
}

/** The release folder of one package version's files: `third-party/<name>@<version>`. */
export const noticeDir = (pkg: PackageId): string =>
  `${THIRD_PARTY_DIR}/${pkg.name}@${pkg.version}`;

/**
 * The licence and notice files of every shipped package, read from its installed folder. MIT,
 * BSD and ISC require their copyright line in every copy and Apache-2.0 requires its NOTICE file,
 * which only the package's own files hold, so the release ships them as they are.
 */
export function packageNotices(repo: Repo, packages: readonly PackageRecord[]): PackageNotices[] {
  return packages
    .filter((pkg) => pkg.shipped)
    .map((pkg) => {
      if (pkg.manifest === undefined) return { pkg, files: [] };
      const dir = posix.dirname(pkg.manifest);
      const names = repo
        .listDir(dir)
        .filter((name) => NOTICE_NAME.test(name) && !repo.isDir(posix.join(dir, name)))
        .sort(byCodeUnit);
      const files = names.map((name) => ({
        source: posix.join(dir, name),
        target: `${noticeDir(pkg)}/${name}`,
      }));
      return { pkg, files };
    });
}
