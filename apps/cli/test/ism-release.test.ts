import { describe, expect, test } from "bun:test";
import { bundledAssets } from "@aa/assets";
import {
  bundledVersions,
  controlsFor,
  ISM_PROP_NAMESPACE,
  type IsmSnapshot,
  loadSnapshot,
} from "@aa/controls";
import { Classification, IsmSnapshotManifest } from "@aa/core";
import { sha256Digest } from "@aa/crypto";

/**
 * ASD's ISM OSCAL release as bundled (#84): read from the embedded files with the real SHA-256,
 * and checked against the raw OSCAL, so the loader's reading of ASD's format is confirmed on the
 * real catalogue and profiles, not only on the synthetic fixtures.
 */
const VERSION = "2026.09.4";
const FOLDER = `ism/${VERSION}`;
const source = { assets: bundledAssets, digest: sha256Digest };

const text = (file: string): string => {
  const read = bundledAssets.read(`${FOLDER}/${file}`);
  if (!read.ok) throw new Error(read.error.message);
  return read.value;
};
const manifest = IsmSnapshotManifest.parse(JSON.parse(text("snapshot.json")));

function loaded(): IsmSnapshot {
  const result = loadSnapshot(source, VERSION);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

/** Every id a baseline profile selects, straight from its JSON. */
function profileIds(classification: Classification): string[] {
  const { profile } = JSON.parse(text(manifest.baselines[classification].file));
  return profile.imports.flatMap((imported: { "include-controls": { "with-ids": string[] }[] }) =>
    imported["include-controls"].flatMap((include) => include["with-ids"]),
  );
}

interface RawNode {
  id?: string;
  props?: { name: string; ns?: string }[];
  parts?: { name: string }[];
  controls?: RawNode[];
  groups?: RawNode[];
}

function* walk(
  groups: readonly RawNode[],
): Generator<{ kind: "group" | "control"; node: RawNode }> {
  for (const group of groups) {
    yield { kind: "group", node: group };
    for (const control of group.controls ?? []) yield { kind: "control", node: control };
    yield* walk(group.groups ?? []);
  }
}

describe("the bundled ISM release", () => {
  test("is ASD's release 2026.09.4, with its source, licence and attribution recorded", () => {
    expect(bundledVersions(bundledAssets)).toEqual({ ok: true, value: [VERSION] });
    expect(manifest).toMatchObject({
      version: VERSION,
      title: "Information security manual",
      source: "https://github.com/AustralianCyberSecurityCentre/ism-oscal/releases/tag/v2026.09.4",
      licence: "CC-BY-4.0",
    });
    expect(manifest.attribution).toContain("Commonwealth of Australia");
    expect(manifest.attribution).toContain("Creative Commons Attribution 4.0");
    const catalog = JSON.parse(text(manifest.catalog.file)).catalog;
    expect(catalog.metadata.version).toBe(VERSION);
  });

  test("every file matches its pinned SHA-256 and loads", () => {
    for (const pinned of [manifest.catalog, ...Object.values(manifest.baselines)]) {
      const bytes = bundledAssets.readBytes(`${FOLDER}/${pinned.file}`);
      expect(bytes.ok && sha256Digest.sha256(bytes.value)).toBe(pinned.sha256);
    }
    expect(loaded().controls).toHaveLength(1143);
  });

  test("golden per-classification counts, taken straight from the real profiles", () => {
    const snapshot = loaded();
    const counts = Object.fromEntries(
      Classification.options.map((c) => [c, controlsFor(snapshot, c).length]),
    );
    expect(counts).toEqual({ NC: 1017, OS: 1028, P: 1028, S: 1092, TS: 1101 });
    for (const classification of Classification.options) {
      const ids = profileIds(classification);
      const controls = ids.filter((id) => !id.startsWith("ism-principle-"));
      // Every profile also lists ASD's 49 cyber security principles, which are not controls.
      expect(ids.length - controls.length).toBe(49);
      expect(counts[classification]).toBe(controls.length);
    }
  });

  test("the OSCAL prop and part names and the prop namespace are the ones the loader reads", () => {
    const catalog = JSON.parse(text(manifest.catalog.file)).catalog;
    const ismProps = new Set<string>();
    const controlParts = new Set<string>();
    const groupParts = new Set<string>();
    for (const { kind, node } of walk(catalog.groups)) {
      for (const prop of node.props ?? []) {
        if (prop.ns !== undefined) {
          expect(prop.ns).toBe(ISM_PROP_NAMESPACE);
          ismProps.add(prop.name);
        }
      }
      for (const part of node.parts ?? []) {
        (kind === "control" ? controlParts : groupParts).add(part.name);
      }
    }
    expect([...ismProps].sort()).toEqual([
      "applicability",
      "essential-eight-applicability",
      "revision",
      "updated",
    ]);
    expect([...controlParts]).toEqual(["statement"]);
    expect([...groupParts]).toEqual(["overview"]);
  });

  test("a control reads as ASD publishes it, with its topic's overview as guidance", () => {
    const control = loaded().controls.find((c) => c.ismId === "ISM-1173");
    expect(control).toMatchObject({
      revision: 5,
      updated: "Sep-26",
      applicability: ["NC", "OS", "P", "S", "TS"],
      essentialEight: ["ML2", "ML3"],
      family: "Guidelines for system access",
      topic: "Multi-factor authentication",
    });
    expect(control?.statement).toStartWith("Multi-factor authentication is used");
    expect(control?.guidance).toStartWith("Multi-factor authentication uses two or more");
  });
});
