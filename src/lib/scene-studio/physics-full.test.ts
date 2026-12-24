import test from "node:test";
import assert from "node:assert/strict";
import { bakePhysics } from "./physics-bake.ts";
import { planPhysics } from "./physics-plan.ts";
import { catalogueShape, physicsShapeFor } from "./physics-shapes.ts";
import { createFrameSampler } from "./frame-state.ts";
import { BUILDER_TYPES } from "./registry.ts";
import { createSimPlayback } from "./sim-file.ts";
import { validateScene } from "./validate.ts";
import type { Scene } from "./types.ts";

function scene(doc: object): Scene {
  const r = validateScene(JSON.parse(JSON.stringify({ version: "1.1", settings: { width: 1280, height: 720, fps: 30, duration: 4 }, ...doc })), { knownTypes: BUILDER_TYPES });
  assert.ok(r.ok && r.scene, JSON.stringify(r.issues));
  return r.scene;
}
const floor = { id: "floor", type: "box", size: [60, 1, 60], position: [0, -0.5, 0], physics: { body: "static", material: "concrete" } };
const ball = { id: "ball", type: "sphere", size: [0.6, 0.6, 0.6], position: [0, 6, 0], physics: { body: "dynamic", material: "rubber" } };

test("every solid built-in and catalogue model has a physics shape", () => {
  const unit = { size: undefined, scale: [1, 1, 1] as [number, number, number], params: {} };
  for (const type of ["tree", "bush", "car", "streetlamp", "pipe", "text", "billboard"]) {
    assert.ok(physicsShapeFor({ ...unit, type }, "static").ok, type);
  }
  const measured = catalogueShape("library/nature_batch2_0001_birchtree_1", 0, [1, 1, 1]);
  assert.ok(measured && measured.shape.type === "box" && Math.abs(measured.shape.half[1] - 3.57 / 2) < 1e-9);
  const fitted = catalogueShape("library/nature_batch2_0001_birchtree_1", 7.14, [1, 1, 1]);
  assert.ok(fitted && fitted.shape.type === "box" && Math.abs(fitted.shape.half[1] - 3.57) < 1e-9);
});

test("once anything falls, everything solid collides: catalogue, car, tree, character, scatter", () => {
  const s = scene({
    look: { preset: "realistic", dimension: "3d" },
    objects: [
      floor, ball,
      { id: "birch", type: "asset", asset: "library/nature_batch2_0001_birchtree_1", position: [4, 0, 0] },
      { id: "car", type: "car", position: [-5, 0, 0] },
      { id: "oak", type: "tree", position: [8, 0, -4], params: { height: 7 } },
      { id: "boy", type: "character", position: [2, 0, 3], params: { height: 1.4, age: "child" } },
      { id: "woods", type: "scatter", position: [0, 0, -10], params: { kit: "pine", count: 8, innerRadius: 6, outerRadius: 30, seed: 3 } },
    ],
    animations: [{ target: "car", property: "position", keyframes: [{ time: 0, value: [-5, 0, 0] }, { time: 4, value: [5, 0, 0] }] }],
  });
  const plan = planPhysics(s);
  const byId = new Map(plan.bodies.map((b) => [b.id, b]));
  assert.equal(byId.get("birch")?.kind, "static");
  assert.equal(byId.get("birch")?.auto, true);
  assert.equal(byId.get("car")?.kind, "kinematic");
  assert.equal(byId.get("car")?.material, "steel");
  assert.equal(byId.get("oak")?.material, "wood");
  assert.equal(byId.get("boy")?.material, "human");
  const scatter = plan.bodies.filter((b) => b.id.startsWith("woods#"));
  assert.ok(scatter.length >= 4 && scatter.every((b) => b.kind === "static" && b.position && b.quaternion), `scatter bodies: ${scatter.length}`);
});

test("a scene with nothing dynamic is untouched by auto-colliders", () => {
  const s = scene({ objects: [{ id: "car", type: "car" }, { id: "oak", type: "tree" }] });
  assert.deepEqual(planPhysics(s).bodies, []);
});

test("a falling ball lands on a catalogue model instead of passing through it", () => {
  const s = scene({
    objects: [
      floor,
      { ...ball, position: [4, 8, 0] },
      { id: "birch", type: "asset", asset: "library/nature_batch2_0001_birchtree_1", position: [4, 0, 0] },
    ],
  });
  const out = bakePhysics(s);
  assert.ok(out.ok, out.ok ? "" : out.reason);
  if (!out.ok) return;
  const playback = createSimPlayback(out.data);
  const end = playback.sample("ball", 3.9);
  assert.ok(end && end.position[1] > 3.2, `ball should rest on the birch crown box, got ${end?.position[1]}`);
});

test("2D character and animal layers fall, bounce and land on the floor and each other", () => {
  const s = scene({
    look: { preset: "flat", dimension: "2d" },
    layers: [
      { id: "ground", type: "rect", position: [640, 680], size: [1280, 80], color: "#6f9f52" },
      { id: "rex", type: "animal", animal: "dog", pose: "walk", position: [500, 200], size: [300, 240], physics: { body: "dynamic", velocity: [120, 0], bounce: 0.2 } },
      { id: "boy", type: "character", position: [820, 120], size: [10, 540], character: { sex: "male", age: 10, heightCm: 140, look: "anime" }, physics: { body: "dynamic", bounce: 0.1 } },
    ],
  });
  const sampler = createFrameSampler(s);
  const start = sampler(0).layers.find((l) => l.id === "rex");
  const mid = sampler(45).layers.find((l) => l.id === "rex");
  const end = sampler(119).layers.find((l) => l.id === "rex");
  const boyEnd = sampler(119).layers.find((l) => l.id === "boy");
  assert.ok(start && mid && end && boyEnd);
  assert.ok(mid.position[1] > start.position[1], "dog falls");
  assert.ok(end.position[1] > 560 && end.position[1] <= 720, `dog lands near the ground, got ${end.position[1]}`);
  assert.ok(boyEnd.position[1] > 500 && boyEnd.position[1] <= 720, `boy lands, got ${boyEnd.position[1]}`);
  // deterministic: sampling the same frame again gives the same place
  assert.deepEqual(sampler(119).layers.find((l) => l.id === "rex")?.position, end.position);
});

test("layer physics validates and defaults sensibly", () => {
  const s = scene({ layers: [{ id: "rex", type: "animal", animal: "dog", physics: { body: "dynamic" } }] });
  assert.deepEqual(s.layers[0].physics, { body: "dynamic", velocity: [0, 0], gravity: 2400, bounce: 0.35, friction: 0.6 });
});

test("character kit faces front, back and sideways, and walks and runs", async () => {
  const { characterSvg } = await import("./character-kit/index.ts");
  const person = { sex: "male" as const, age: 10, heightCm: 140 };
  const front = characterSvg({ person, look: "anime" });
  const back = characterSvg({ person, look: "anime", facing: "back" });
  const left = characterSvg({ person, look: "anime", facing: "left" });
  const right = characterSvg({ person, look: "anime", facing: "right" });
  const walkA = characterSvg({ person, look: "anime", action: "walk", time: 0.2 });
  const walkB = characterSvg({ person, look: "anime", action: "walk", time: 0.7 });
  const run = characterSvg({ person, look: "anime", action: "run", time: 0.2 });
  assert.notEqual(back, front);
  assert.ok(back.length < front.length, "back view hides the face");
  assert.notEqual(left, right);
  assert.notEqual(walkA, walkB, "walk cycle moves");
  assert.notEqual(run, walkA);
});

test("a physics-driven boy turns sideways and runs in his direction of travel", () => {
  const s = scene({
    look: { preset: "flat", dimension: "2d" },
    layers: [
      { id: "ground", type: "rect", position: [640, 680], size: [1280, 80], color: "#6f9f52" },
      { id: "boy", type: "character", position: [300, 620], size: [10, 540], character: { sex: "male", age: 10, heightCm: 140, look: "anime" }, physics: { body: "dynamic", velocity: [520, 0], bounce: 0.1 } },
    ],
  });
  const sampler = createFrameSampler(s);
  const running = sampler(5).layers.find((l) => l.id === "boy");
  assert.equal(running?.character?.facing, "right");
  assert.equal(running?.character?.action, "run");
  const slowed = sampler(20).layers.find((l) => l.id === "boy");
  assert.equal(slowed?.character?.facing, "right");
  assert.equal(slowed?.character?.action, "walk", "friction slows the run to a walk");
});

test("facing and walk/run validate on character layers", () => {
  const s = scene({ layers: [{ id: "boy", type: "character", character: { sex: "male", age: 10, action: "walk", facing: "left" } }] });
  assert.equal(s.layers[0].character?.action, "walk");
  assert.equal(s.layers[0].character?.facing, "left");
});
