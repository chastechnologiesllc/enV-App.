import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { NEUTRAL_TUNE, boneShapes, mergeTunes, shapeBody, tuneSkeleton } from "./body-tune.ts";
import type { BodyTune } from "./body-tune.ts";
import { buildGarment, landmarksOf, outfitBoxes } from "./body-garments.ts";
import { buildSkirt, envelopeAt } from "./body-skirt.ts";
import { readSkinnedMeshes } from "./glb-skin-reader.ts";
import { bindSkeletonFromGlb, prepareHumanoid } from "./humanoid-retarget.ts";

const url = new URL("../../../training/data/env-assets/converted/people_human_01.glb", import.meta.url);

function dress(tune: BodyTune) {
  const bytes = new Uint8Array(readFileSync(url));
  const skin = bindSkeletonFromGlb(bytes);
  assert.ok(skin.ok);
  const prepared = prepareHumanoid(skin.bind);
  assert.ok(prepared.ok);
  const rig = prepared.humanoid;
  const meshes = readSkinnedMeshes(bytes);
  const body = meshes.reduce((a, b) => (b.positions.length > a.positions.length ? b : a));
  const shapes = boneShapes(rig, tune);
  const sk = tuneSkeleton(rig, shapes, tune);
  const shaped = shapeBody(body, shapes, sk.delta);
  const lm = landmarksOf(rig, body);
  return { rig, body, sk, shaped, lm };
}

test("a gown never ends up narrower than the body, reaches the floor, and is made of valid triangles", { skip: !existsSync(url) }, () => {
  for (const tune of [NEUTRAL_TUNE, mergeTunes({ hips: 1.4, chest: 1.3, shoulderWidth: 1.25, legLength: 1.2 }), mergeTunes({ hips: 0.8, waist: 0.8 })]) {
    const { rig, sk, shaped } = dress(tune);
    const unit = 1;
    for (const kind of ["gown", "skirt"] as const) {
      const g = buildSkirt(rig, { worldPosition: sk.worldPosition, delta: sk.delta, skin: shaped.final }, kind, unit);
      assert.ok(g, `${kind} was not built`);
      assert.ok(g.positions.every(Number.isFinite) && g.normals.every(Number.isFinite));
      const verts = g.positions.length / 3;
      assert.ok(g.indices.every((i) => i < verts) && g.indices.length % 3 === 0);
      assert.equal(g.joints.length, verts * 4);
      assert.equal(g.weights.length, verts * 4);
      for (let i = 0; i < verts; i++) {
        const w = g.weights[i * 4] + g.weights[i * 4 + 1] + g.weights[i * 4 + 2] + g.weights[i * 4 + 3];
        assert.ok(Math.abs(w - 1) < 1e-4, `weights of vertex ${i} add up to ${w}`);
      }
      let lowest = Infinity;
      for (let i = 1; i < g.positions.length; i += 3) lowest = Math.min(lowest, g.positions[i] as number);
      let soleY = Infinity;
      for (let i = 1; i < shaped.final.length; i += 3) soleY = Math.min(soleY, shaped.final[i] as number);
      if (kind === "gown") assert.ok(lowest < soleY + 0.1, `the hem is ${(lowest - soleY).toFixed(3)} m above the floor`);
      else assert.ok(lowest > soleY + 0.3, "a skirt stops at the knee");
    }
  }
});

test("a gown is wider than the hips whatever the hips are, and never narrower for broader hips", { skip: !existsSync(url) }, () => {
  const widthOf = (tune: BodyTune): { gown: number; hips: number } => {
    const { rig, sk, shaped } = dress(tune);
    const g = buildSkirt(rig, { worldPosition: sk.worldPosition, delta: sk.delta, skin: shaped.final }, "gown", 1);
    assert.ok(g);
    const hipY = (sk.worldPosition[rig.map.hips] as readonly number[])[1] as number;
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < g.positions.length; i += 3) {
      if (Math.abs((g.positions[i + 1] as number) - (hipY - 0.1)) > 0.05) continue;
      lo = Math.min(lo, g.positions[i] as number);
      hi = Math.max(hi, g.positions[i] as number);
    }
    const body = envelopeAt(shaped.final, hipY - 0.1, 0.04);
    assert.ok(body);
    return { gown: hi - lo, hips: body.a * 2 };
  };
  const stock = widthOf(NEUTRAL_TUNE);
  assert.ok(stock.gown > stock.hips, `gown ${stock.gown.toFixed(3)} m, hips ${stock.hips.toFixed(3)} m`);
  const broad = widthOf(mergeTunes({ hips: 1.5 }));
  assert.ok(broad.hips > stock.hips * 1.2, "the hips really are broader");
  assert.ok(broad.gown > broad.hips, `broad hips: gown ${broad.gown.toFixed(3)} m, hips ${broad.hips.toFixed(3)} m`);
  assert.ok(broad.gown >= stock.gown * 0.95, `and the gown does not get narrower (the rings are 28-sided, so a slice reads a few per cent either way) (${broad.gown.toFixed(4)} vs ${stock.gown.toFixed(4)} m)`);
});

test("a sleeveless top reaches the armpit, and a bodice over a gown stops at the waist", { skip: !existsSync(url) }, () => {
  const { lm, body, shaped } = dress(NEUTRAL_TUNE);
  const tank = outfitBoxes("tank", "trousers", "barefoot", lm).top;
  const tshirt = outfitBoxes("tshirt", "trousers", "barefoot", lm).top;
  assert.ok(tank && tshirt);
  assert.ok(tank.xMax > lm.shoulderX, "cut outside the shoulder joint, or dark underwear shows beside the arm");
  assert.ok(tank.xMax < tshirt.xMax, "but narrower than a sleeve");
  const overGown = outfitBoxes("tank", "gown", "barefoot", lm).top;
  const overTrousers = outfitBoxes("tank", "trousers", "barefoot", lm).top;
  assert.ok(overGown && overTrousers);
  assert.ok(overGown.yMin > lm.hipY && overTrousers.yMin < lm.hipY, "the trousers' top covers the waist band; the gown's bodice stops above the hips");
  const shell = buildGarment(body, { positions: shaped.rest, normals: shaped.normals ?? new Float32Array(shaped.rest.length) }, tank);
  assert.ok(shell && shell.positions.length > 300, "the bodice has a body");
  assert.equal(outfitBoxes("none", "none", "barefoot", lm).top, undefined);
});
