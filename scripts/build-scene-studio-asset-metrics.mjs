#!/usr/bin/env node
/**
 * Measures every library model from its own glTF file and writes apps/shared/scene-studio/asset-metrics.json:
 * for each asset id, its size in metres as [width, height, depth] at the model's own scale, and the height of its lowest point.
 *
 * Only the JSON part of each .glb is read (a few kilobytes even for a 16 MB file). Sizes come from the POSITION accessors'
 * min/max boxes, moved through the node transforms, so no mesh data is decoded. A skinned mesh is measured in its bind pose and
 * without its node's own transform (glTF ignores that transform for a skinned mesh).
 *
 *   node scripts/build-scene-studio-asset-metrics.mjs            write the file
 *   node scripts/build-scene-studio-asset-metrics.mjs --check    fail when the file is out of date
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const convertedDir = path.join(root, "training/data/env-assets/converted");
const indexFile = path.join(root, "apps/shared/scene-studio/asset-library-index.json");
const outFile = path.join(root, "apps/shared/scene-studio/asset-metrics.json");

const I = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
/** Column-major 4x4 multiply a·b. */
function mul(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
function fromTRS(t = [0, 0, 0], q = [0, 0, 0, 1], s = [1, 1, 1]) {
  const [x, y, z, w] = q;
  const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
  return [
    (1 - 2 * (yy + zz)) * s[0], 2 * (xy + wz) * s[0], 2 * (xz - wy) * s[0], 0,
    2 * (xy - wz) * s[1], (1 - 2 * (xx + zz)) * s[1], 2 * (yz + wx) * s[1], 0,
    2 * (xz + wy) * s[2], 2 * (yz - wx) * s[2], (1 - 2 * (xx + yy)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ];
}
const apply = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];

function readJson(file) {
  const fd = fs.openSync(file, "r");
  try {
    const head = Buffer.alloc(20);
    fs.readSync(fd, head, 0, 20, 0);
    if (head.readUInt32LE(0) !== 0x46546c67) throw new Error("not a glb");
    const len = head.readUInt32LE(12);
    const body = Buffer.alloc(len);
    fs.readSync(fd, body, 0, len, 20);
    return JSON.parse(body.toString("utf8"));
  } finally {
    fs.closeSync(fd);
  }
}

export function measure(gltf) {
  const nodes = gltf.nodes ?? [];
  const scene = gltf.scenes?.[gltf.scene ?? 0];
  const roots = scene?.nodes ?? nodes.map((_, i) => i).filter((i) => !nodes.some((n) => (n.children ?? []).includes(i)));
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const visit = (i, parent) => {
    const n = nodes[i];
    const local = n.matrix ?? fromTRS(n.translation, n.rotation, n.scale);
    const world = mul(parent, local);
    if (n.mesh !== undefined) {
      const m = n.skin !== undefined ? parent : world;
      for (const prim of gltf.meshes[n.mesh].primitives ?? []) {
        const acc = gltf.accessors[prim.attributes.POSITION];
        if (!acc?.min || !acc?.max) continue;
        for (let k = 0; k < 8; k++) {
          const p = apply(m, [k & 1 ? acc.max[0] : acc.min[0], k & 2 ? acc.max[1] : acc.min[1], k & 4 ? acc.max[2] : acc.min[2]]);
          for (let a = 0; a < 3; a++) { min[a] = Math.min(min[a], p[a]); max[a] = Math.max(max[a], p[a]); }
        }
      }
    }
    for (const c of n.children ?? []) visit(c, world);
  };
  for (const r of roots) visit(r, I());
  if (!Number.isFinite(min[0])) return null;
  const r2 = (v) => Math.round(v * 100) / 100;
  return { size: [r2(max[0] - min[0]), r2(max[1] - min[1]), r2(max[2] - min[2])], base: r2(min[1]) };
}

const index = JSON.parse(fs.readFileSync(indexFile, "utf8"));
const out = { version: 1, generatedFrom: index.generatedFrom, unit: "metres, at each model's own scale", assets: {} };
let missing = 0;
for (const a of index.lookup) {
  if (a.kind !== "model") continue;
  const file = path.join(convertedDir, a.id.slice("library/".length) + ".glb");
  if (!fs.existsSync(file)) { missing++; continue; }
  try {
    const m = measure(readJson(file));
    if (m) out.assets[a.id] = { size: m.size, base: m.base };
  } catch (error) {
    console.error(`${a.id}: ${error.message}`);
  }
}
const text = JSON.stringify(out) + "\n";
if (process.argv.includes("--check")) {
  const current = fs.existsSync(outFile) ? fs.readFileSync(outFile, "utf8") : "";
  if (current !== text) { console.error("asset-metrics.json is out of date: run node scripts/build-scene-studio-asset-metrics.mjs"); process.exit(1); }
  console.log(`asset-metrics.json is current (${Object.keys(out.assets).length} models).`);
} else {
  fs.writeFileSync(outFile, text);
  console.log(`Wrote ${Object.keys(out.assets).length} models${missing ? `, ${missing} files missing` : ""} to ${path.relative(root, outFile)} (${text.length} bytes).`);
}
