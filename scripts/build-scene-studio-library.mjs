#!/usr/bin/env node
/**
 * Build the small, committed Scene Studio library descriptors from the audited
 * enV-assets release. Raw models and textures stay in training/data, which is
 * intentionally ignored by Git.
 *
 * Usage:
 *   node scripts/build-scene-studio-library.mjs
 *   node scripts/build-scene-studio-library.mjs --check
 *   node scripts/build-scene-studio-library.mjs --source-dir /path/to/scene_studio_audited_library
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, relative, resolve, sep } from "node:path";

const root = resolve(new URL("..", import.meta.url).pathname);
const args = new Set(process.argv.slice(2));
const sourceArg = process.argv.find((arg) => arg.startsWith("--source-dir="));
const sourceDir = resolve(sourceArg ? sourceArg.slice("--source-dir=".length) : join(root, "training/data/env-assets/package/scene_studio_audited_library"));
const check = args.has("--check");

const output = {
  index: join(root, "apps/shared/scene-studio/asset-library-index.json"),
  relationsDir: join(root, "apps/shared/scene-studio/asset-relations"),
  provenance: join(root, "training/manifest/env-assets.jsonl"),
  inventory: join(root, "training/manifest/env-assets-inventory.json"),
};

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
const slug = (value) => value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
const wordsFor = (record, file) => {
  const stems = [record.id, record.assetDir, record.assetFile, file]
    .filter(Boolean)
    .flatMap((value) => String(value).split(/[\\/._-]+/g))
    .map(slug)
    .filter((value) => value.length > 1 && !/^\d+$/.test(value));
  return [...new Set([...stems, slug(record.group)])].sort();
};
const writeStable = (file, value) => {
  const text = `${JSON.stringify(value, null, 2)}\n`;
  if (check) {
    const current = existsSync(file) ? readFileSync(file, "utf8") : null;
    if (current !== text) throw new Error(`Generated file is stale: ${relative(root, file)}`);
    return;
  }
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, text);
};
const writeLines = (file, lines) => {
  const text = `${lines.join("\n")}\n`;
  if (check) {
    const current = existsSync(file) ? readFileSync(file, "utf8") : null;
    if (current !== text) throw new Error(`Generated file is stale: ${relative(root, file)}`);
    return;
  }
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, text);
};

if (!existsSync(sourceDir)) throw new Error(`Audited library is missing: ${sourceDir}`);
const master = readJson(join(sourceDir, "MASTER-MANIFEST.json"));
const batchRecords = new Map();
for (const name of readdirSync(sourceDir).filter((name) => /^batch\\d+$/.test(name)).sort()) {
  const manifestFile = join(sourceDir, name, "manifest.json");
  if (!existsSync(manifestFile)) continue;
  const manifest = readJson(manifestFile);
  for (const record of manifest.records ?? []) batchRecords.set(record.id, { ...record, batch: Number(name.slice(5)) });
}

// People are not library models: the character kit ("character" layers) replaced the
// people_human_* GLBs, so the people group is left out of every generated descriptor.
const records = [...master.records]
  .filter((record) => record.group !== "people" && !/^people_human_/.test(slug(record.id)))
  .sort((a, b) => a.id.localeCompare(b.id));
const index = records.map((record) => {
  const batch = batchRecords.get(record.id) ?? record;
  const sourceFile = batch.assetFile ?? batch.files?.find((file) => /\\.(?:glb|gltf|fbx|obj)$/i.test(file)) ?? null;
  const pack = slug(batch.pack ?? `batch-${batch.batch ?? record.batch ?? "unknown"}`);
  const id = `library/${slug(record.id)}`;
  return {
    id,
    group: record.group ?? "unknown",
    kind: record.kind ?? "unknown",
    words: wordsFor(record, sourceFile),
    pack: `env-assets-${pack}`,
    tier: "optional",
    bytes: record.bytes ?? "unknown",
    triangles: "unknown",
    heightM: "unknown",
    rigged: "unknown",
    clips: [],
    style: record.style ?? "unknown",
    tags: [record.group, record.kind, ...(record.sourcePool ? [slug(record.sourcePool)] : [])].filter(Boolean),
  };
});

const indexDoc = {
  version: 1,
  generatedFrom: "enV-assets assets-v1.0.0",
  generatedOn: master.createdOn,
  recordCount: index.length,
  lookup: index,
};
writeStable(output.index, indexDoc);

const evidenceById = new Map(records.map((record) => [`library/${slug(record.id)}`, record]));
const relations = new Map();
for (const item of index) {
  const group = item.group || "unknown";
  const evidence = evidenceById.get(item.id);
  if (!relations.has(group)) relations.set(group, []);
  relations.get(group).push({
    asset: item.id,
    reuse: [item.kind],
    connectsTo: {
      source: evidence?.source ?? "unknown",
      licence: evidence?.licence ?? "unknown",
      author: evidence?.author ?? "unknown",
      pack: item.pack,
      physics: "unknown",
      sockets: "unknown",
      bounds: "unknown",
      clips: item.clips,
    },
    evidence: "audited source record; fields not present in the release remain unknown",
  });
}
for (const [group, entries] of [...relations.entries()].sort(([a], [b]) => a.localeCompare(b))) {
  writeStable(join(output.relationsDir, `${slug(group)}.json`), { version: 1, group, records: entries });
}

const provenanceLines = records.map((record) => {
  const batch = batchRecords.get(record.id) ?? record;
  return JSON.stringify({
    asset: `library/${slug(record.id)}`,
    source: record.source ?? "unknown",
    author: record.author ?? "unknown",
    licence: record.licence ?? "unknown",
    pack: `env-assets-${slug(batch.pack ?? `batch-${batch.batch ?? record.batch ?? "unknown"}`)}`,
    sourceFiles: record.files ?? (record.assetFile ? [record.assetFile] : []),
    sha256: record.sha256 ?? "unknown",
    bytes: record.bytes ?? "unknown",
    status: "audited-source-record; runtime import pending format conversion and rights review",
  });
});
writeLines(output.provenance, provenanceLines);

const countBy = (values) => Object.fromEntries([...values.entries()].sort(([a], [b]) => a.localeCompare(b)));
const groupCounts = new Map();
const formatCounts = new Map();
const packCounts = new Map();
let totalBytes = 0;
for (const record of records) {
  const group = record.group ?? "unknown";
  groupCounts.set(group, (groupCounts.get(group) ?? 0) + 1);
  const batch = batchRecords.get(record.id) ?? record;
  const pack = `env-assets-${slug(batch.pack ?? `batch-${batch.batch ?? record.batch ?? "unknown"}`)}`;
  packCounts.set(pack, (packCounts.get(pack) ?? 0) + 1);
  if (typeof record.bytes === "number") totalBytes += record.bytes;
  const file = batch.assetFile ?? batch.files?.find((value) => /\\.[^.]+$/i.test(value));
  const ext = file?.split(".").pop()?.toLowerCase() ?? "unknown";
  formatCounts.set(ext, (formatCounts.get(ext) ?? 0) + 1);
}
const inventory = {
  version: 1,
  source: "chastechnologiesllc/enV-assets.",
  release: "assets-v1.0.0",
  sourceSha256: "f836ca0ec94a624f18c6b9cb33de5110347504be91b53d0f718156bb2be092f3",
  records: records.length,
  groups: countBy(groupCounts),
  formats: countBy(formatCounts),
  packs: countBy(packCounts),
  recordBytes: totalBytes,
  notes: [
    "All records in the audited release are CC0-1.0; the people group is excluded (character kit instead).",
    "The release contains model records in GLTF, FBX, and OBJ formats; conversion is required before runtime bundling.",
    "Triangles, real height, rigging, and clips remain unknown unless the existing GLB inspection/conversion path measures them.",
    "Raw files are copied under training/data/env-assets and excluded from Git; only these small descriptors are committed.",
  ],
};
writeStable(output.inventory, inventory);

const indexBytes = Buffer.byteLength(JSON.stringify(indexDoc));
console.log(`Scene Studio library descriptors ${check ? "checked" : "built"}: ${index.length} records, ${indexBytes} bytes compact index, ${relations.size} relation shard(s).`);
