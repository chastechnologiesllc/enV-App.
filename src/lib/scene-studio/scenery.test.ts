import test from "node:test";
import assert from "node:assert/strict";
import { KIT_NAMES } from "./scenery-names.ts";
import { MAX_KIT_BYTES, getKit, isKitName, kitForNoun, pickKitModel, treeKitFor } from "./scenery-assets.ts";
import { planScatter } from "./scatter-plan.ts";
import type { ScatterSpec } from "./scatter-plan.ts";
import { FLAT_RADIUS, FULL_RADIUS, GROUND_SURFACES, TEXTURE_MEAN, fbm, groundMesh, groundPatch, groundTexture, terrainHeight, valueNoise } from "./ground-surface.ts";
import { planEnvironment, recipeFor } from "./scene-environment.ts";
import { SCENE_STUDIO_ASSETS } from "./asset-catalog.ts";

// ---- the models each kit draws from ----------------------------------------------------------------------------------------------------

test("every scenery kit has models, all from the coloured set, all light enough for a phone", () => {
  const byId = new Map(SCENE_STUDIO_ASSETS.map((a) => [a.id, a]));
  for (const name of KIT_NAMES) {
    const kit = getKit(name);
    assert.ok(kit.models.length >= 1, `${name} has no models`);
    assert.ok(kit.height[0] > 0 && kit.height[1] >= kit.height[0], `${name} heights`);
    const seen = new Set<string>();
    for (const m of kit.models) {
      const asset = byId.get(m.id);
      assert.ok(asset, `${m.id} is not in the asset catalogue`);
      assert.ok((asset.bytes ?? 0) > 0 && (asset.bytes ?? 0) <= MAX_KIT_BYTES, `${m.id} is ${asset.bytes} bytes`);
      // 0151..0300 of the 150-model pack is the plain grey copy of 0001..0150 and must never be used for scenery
      const number = /nature_batch2_(\d{4})_/.exec(m.id)?.[1];
      if (number !== undefined) assert.ok(Number(number) <= 150 || Number(number) > 300, `${m.id} is a grey copy`);
      assert.ok(!seen.has(`${m.name}`), `${name} lists ${m.name} twice`);
      seen.add(m.name);
    }
  }
});

test("the same kit is the same list every time, and a model is picked the same way every time", () => {
  assert.equal(getKit("oak"), getKit("oak"));
  const kit = getKit("pine");
  const a = pickKitModel(kit, 3, 0.37);
  const b = pickKitModel(kit, 3, 0.37);
  assert.deepEqual(a, b);
  assert.ok(a && a.height >= kit.height[0] && a.height <= kit.height[1]);
  assert.notEqual(pickKitModel(kit, 0, 0)?.model.id, pickKitModel(kit, 1, 0)?.model.id, "the next copy of a tree is a different tree");
  assert.equal(pickKitModel({ ...kit, models: [] }, 0, 0.5), undefined);
});

test("tree words, nouns and places choose the right kit", () => {
  assert.equal(treeKitFor("pine"), "pine");
  assert.equal(treeKitFor("palm"), "palm");
  assert.equal(treeKitFor("banana"), undefined);
  assert.equal(kitForNoun("tree", undefined, undefined), "oak");
  assert.equal(kitForNoun("tree", "birch", undefined), "birch");
  assert.equal(kitForNoun("tree", undefined, "snow"), "snowtree");
  assert.equal(kitForNoun("tree", undefined, "desert"), "deadtree");
  assert.equal(kitForNoun("rock", undefined, "snow"), "snowrock");
  assert.equal(kitForNoun("girl", undefined, undefined), undefined);
  assert.ok(isKitName("cactus") && !isKitName("spaceship") && !isKitName(7));
});

// ---- where things go -------------------------------------------------------------------------------------------------------------------

const spec = (over: Partial<ScatterSpec> = {}): ScatterSpec => ({ kit: getKit("oak"), count: 30, innerRadius: 10, outerRadius: 60, arc: 360, seed: 7, sizeScale: 1, nearBias: 0.2, ...over });

test("scattering is the same for the same seed, different for another, and stays inside the ring", () => {
  const a = planScatter(spec());
  assert.deepEqual(a, planScatter(spec()));
  assert.notDeepEqual(a, planScatter(spec({ seed: 8 })));
  assert.ok(a.length >= 20, `only ${a.length} placed`);
  for (const p of a) {
    const r = Math.hypot(p.x, p.z);
    assert.ok(r >= 9.99 && r <= 60.01, `distance ${r}`);
    assert.ok(Number.isFinite(p.yaw) && p.height > 0 && p.model >= 0 && p.model < getKit("oak").models.length);
  }
});

test("scenery keeps off what it is told to avoid, and out of the arc it is not allowed in", () => {
  const avoid = [{ x: 0, z: -20, r: 8 }];
  for (const p of planScatter(spec({ avoid, count: 80 }))) assert.ok(Math.hypot(p.x - 0, p.z + 20) >= 8, "a tree stands on a person's spot");
  const fan = planScatter(spec({ arc: 120, count: 60 }));
  for (const p of fan) assert.ok(p.z < 0 && Math.abs(Math.atan2(p.x, -p.z)) <= (60 * Math.PI) / 180 + 1e-6, "outside a 120 degree fan behind the stage");
  const strip = planScatter(spec({ zMin: -1, zMax: 11, count: 40 }));
  for (const p of strip) assert.ok(p.z >= -1 && p.z <= 11, `z ${p.z}`);
});

test("scattering nothing, too much, or garbage never throws and never places more than asked", () => {
  assert.deepEqual(planScatter(spec({ count: 0 })), []);
  assert.deepEqual(planScatter(spec({ kit: { ...getKit("oak"), models: [] } })), []);
  assert.ok(planScatter(spec({ count: 1e9 })).length <= 400);
  assert.doesNotThrow(() => planScatter(spec({ innerRadius: -5, outerRadius: -9, arc: 9999, nearBias: 40, seed: Number.NaN, sizeScale: Number.NaN })));
  assert.ok(planScatter(spec({ count: 50, innerRadius: 0, outerRadius: 3 })).length < 50, "a small area is called full instead of piling trees on each other");
  const trees = planScatter(spec({ count: 60 }));
  for (let i = 0; i < trees.length; i++) for (let j = i + 1; j < trees.length; j++) {
    const room = Math.max(trees[i].height, trees[j].height) * getKit("oak").spread;
    assert.ok(Math.hypot(trees[i].x - trees[j].x, trees[i].z - trees[j].z) > room * 0.1, "two trees are in the same spot");
  }
});

// ---- the ground ------------------------------------------------------------------------------------------------------------------------

test("noise is smooth, repeatable and in range", () => {
  for (let i = 0; i < 200; i++) {
    const v = valueNoise(i * 0.37, i * 0.11, 5);
    assert.ok(v >= 0 && v <= 1);
    assert.equal(v, valueNoise(i * 0.37, i * 0.11, 5));
    const f = fbm(i * 0.21, i * 0.4, 9, 4);
    assert.ok(f >= 0 && f <= 1.0001, `fbm ${f}`);
  }
  assert.ok(Math.abs(valueNoise(1.5, 1.5, 3) - valueNoise(1.5001, 1.5, 3)) < 0.01, "nearby points are nearly equal");
  const patch = groundPatch(10, 20, 3);
  assert.ok(patch >= 0.84 && patch <= 1.12);
});

test("ground pictures average TEXTURE_MEAN, tile without a seam, and are the same for the same seed", () => {
  const size = 64;
  for (const surface of GROUND_SURFACES) {
    const px = groundTexture(surface, size, 4);
    assert.equal(px.length, size * size * 4);
    assert.deepEqual(px, groundTexture(surface, size, 4));
    let sum = 0;
    for (let i = 0; i < px.length; i += 4) sum += ((px[i] as number) + (px[i + 1] as number) + (px[i + 2] as number)) / (3 * 255);
    const mean = sum / (size * size);
    if (surface === "flat") assert.ok(mean > 0.999, "flat is plain white");
    else assert.ok(Math.abs(mean - TEXTURE_MEAN) < 0.03, `${surface} averages ${mean.toFixed(3)}`);
    // the step across the wrap-around edge is no bigger than a typical step inside the picture
    let inner = 0;
    let wrap = 0;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size - 1; x++) inner += Math.abs((px[(y * size + x) * 4] as number) - (px[(y * size + x + 1) * 4] as number));
      wrap += Math.abs((px[(y * size + size - 1) * 4] as number) - (px[y * size * 4] as number));
    }
    assert.ok(wrap / size <= (inner / (size * (size - 1))) * 2.5 + 1, `${surface}: a seam at the edge`);
  }
});

test("hills leave the stage flat and rise gently beyond it", () => {
  assert.equal(terrainHeight(0, 0, 5, 3), 0);
  assert.equal(terrainHeight(FLAT_RADIUS - 0.5, 0, 5, 3), 0);
  assert.equal(terrainHeight(30, 30, 0, 3), 0, "no relief is dead flat");
  let max = 0;
  for (let a = 0; a < 360; a += 15) {
    const h = terrainHeight(Math.cos(a) * FULL_RADIUS * 1.5, Math.sin(a) * FULL_RADIUS * 1.5, 6, 3);
    assert.ok(Math.abs(h) <= 6 * 1.5, `height ${h}`);
    max = Math.max(max, Math.abs(h));
  }
  assert.ok(max > 0.3, "the land is not flat out there");
  assert.equal(terrainHeight(50, -40, 4, 9), terrainHeight(50, -40, 4, 9));
});

test("the ground mesh is a valid, closed set of triangles whose middle is flat", () => {
  const segments = 24;
  const m = groundMesh({ width: 200, depth: 200, segments, relief: 5, seed: 11, origin: [0, 0], tileMetres: 5 });
  const verts = (segments + 1) * (segments + 1);
  assert.equal(m.positions.length, verts * 3);
  assert.equal(m.indices.length, segments * segments * 6);
  assert.equal(m.uvs.length, verts * 2);
  assert.equal(m.colors.length, verts * 4);
  assert.ok(m.positions.every(Number.isFinite) && m.normals.every(Number.isFinite) && m.colors.every(Number.isFinite));
  assert.ok(m.indices.every((i) => i < verts));
  const middle = Math.floor(verts / 2);
  assert.equal(m.positions[middle * 3 + 2], 0, "the stage is level");
  assert.ok(m.positions.some((_, i) => i % 3 === 2 && Math.abs(m.positions[i] as number) > 0.5), "and the far land is not");
  const flat = groundMesh({ width: 100, depth: 100, segments: 8, relief: 0, seed: 1, origin: [0, 0], tileMetres: 5 });
  for (let i = 2; i < flat.positions.length; i += 3) assert.equal(flat.positions[i], 0);
});

// ---- the places ------------------------------------------------------------------------------------------------------------------------

test("places and grounds choose a world, and the plan is made of real kits", () => {
  assert.equal(recipeFor("park", "grass"), "meadow");
  assert.equal(recipeFor("forest", "grass"), "forest");
  assert.equal(recipeFor("beach", "sand"), "beach");
  assert.equal(recipeFor(undefined, "snow"), "snow");
  assert.equal(recipeFor("space", "grass"), "none");
  assert.equal(recipeFor(undefined, "concrete"), "none");
  for (const place of ["park", "forest", "farm", "beach", "desert", "mountain", "arctic", "street"]) {
    const plan = planEnvironment({ place, ground: "grass", sky: "day", weather: [], stageRadius: 8, shoreFront: false, seed: 123, avoid: [] });
    assert.notEqual(plan.recipe, "none", place);
    assert.ok(plan.scatters.length >= 2 && plan.scatters.length <= 12, `${place}: ${plan.scatters.length} groups`);
    const ids = new Set<string>();
    let total = 0;
    for (const s of plan.scatters as any[]) {
      assert.ok(!ids.has(s.id), `${place}: duplicate ${s.id}`);
      ids.add(s.id);
      assert.ok(isKitName(s.params.kit), `${place}: ${s.params.kit}`);
      // trees, bushes and rocks stay out of the area the people use; only tufts of grass and flowers come close, and the avoid list keeps them off people's spots
      const cover = s.params.kit === "grass" || s.params.kit === "flowers";
      assert.ok(s.params.innerRadius >= (cover ? 2 : 8 * 0.85), `${place}: ${s.params.kit} starts at ${s.params.innerRadius} m`);
      total += s.params.count;
    }
    // the renderer draws 35 % of these on a low-quality (2 GB) phone
    assert.ok(Math.round(total * 0.35) <= 100, `${place}: ${total} models is too many for a 2 GB phone (${Math.round(total * 0.35)} on low quality)`);
    assert.ok(plan.note.length > 10);
  }
  assert.equal(planEnvironment({ place: "space", ground: "grass", sky: "night", weather: [], stageRadius: 8, shoreFront: false, seed: 1, avoid: [] }).scatters.length, 0);
});

test("a beach keeps scenery on the land, rain takes the clouds away, and the people's spots stay clear", () => {
  const beach = planEnvironment({ place: "beach", ground: "sand", sky: "day", weather: [], stageRadius: 8, shoreFront: true, seed: 5, avoid: [] });
  assert.equal(beach.relief, 0, "the shore is flat");
  for (const s of beach.scatters as any[]) assert.ok(s.params.zMin === -1 && s.params.zMax === 11 || s.id === "scenery-clouds", s.id);
  const sunny = planEnvironment({ place: "park", ground: "grass", sky: "day", weather: [], stageRadius: 8, shoreFront: false, seed: 5, avoid: [] });
  const rainy = planEnvironment({ place: "park", ground: "grass", sky: "day", weather: ["rain"], stageRadius: 8, shoreFront: false, seed: 5, avoid: [] });
  assert.ok(sunny.scatters.some((s) => s.id === "scenery-clouds") && !rainy.scatters.some((s) => s.id === "scenery-clouds"));
  const avoided = planEnvironment({ place: "park", ground: "grass", sky: "day", weather: [], stageRadius: 8, shoreFront: false, seed: 5, avoid: [3, -4, 1.5] });
  assert.deepEqual((avoided.scatters[0] as any).params.avoid, [3, -4, 1.5]);
  assert.deepEqual(planEnvironment({ place: "park", ground: "grass", sky: "day", weather: [], stageRadius: 8, shoreFront: false, seed: 5, avoid: [] }), sunny, "same words, same world");
});
