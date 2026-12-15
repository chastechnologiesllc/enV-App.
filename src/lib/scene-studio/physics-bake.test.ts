import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bakePhysics, bakePhysicsAsync } from "./physics-bake.ts";
import { physicsInputHash, planPhysics } from "./physics-plan.ts";
import { physicsShapeFor } from "./physics-shapes.ts";
import { createFrameSampler } from "./frame-state.ts";
import { BUILDER_TYPES, checkAgainstRegistry } from "./registry.ts";
import { createSimPlayback, decodeSim } from "./sim-file.ts";
import { sha256Hex } from "./sha256.ts";
import { validateScene } from "./validate.ts";
import type { Scene } from "./types.ts";

const root = new URL("../../../apps/shared/scene-studio/", import.meta.url);

/** A scene from a few objects (everything else defaulted by the validator). */
function scene(objects: object[], animations: object[] = [], settings: object = {}): Scene {
  const r = validateScene(JSON.parse(JSON.stringify({ version: "1.1", settings: { fps: 30, duration: 4, ...settings }, objects, animations })), { knownTypes: BUILDER_TYPES });
  assert.ok(r.ok && r.scene, JSON.stringify(r.issues));
  return r.scene;
}
const floor = { id: "floor", type: "box", size: [40, 1, 40], position: [0, -0.5, 0], physics: { body: "static", material: "concrete" } };
const crate = (extra: object = {}) => ({ id: "crate", type: "crate", position: [0, 3, 0], physics: { body: "dynamic", material: "wood" }, ...extra });
const bake = (s: Scene) => {
  const out = bakePhysics(s);
  assert.ok(out.ok, out.ok ? "" : out.reason);
  return out as Extract<ReturnType<typeof bakePhysics>, { ok: true }>;
};
const codesOf = (s: Scene) => planPhysics(s).issues.map((i) => i.code);

// ---- what counts as a solid ---------------------------------------------------------------------------------------------

test("shapes follow what the renderer draws, with the scale applied and the right centre", () => {
  const unit = { size: undefined, scale: [1, 1, 1] as [number, number, number], params: {} };
  assert.deepEqual(physicsShapeFor({ ...unit, type: "box", size: [2, 1, 4] }, "dynamic"), { ok: true, shape: { type: "box", half: [1, 0.5, 2] }, offset: [0, 0, 0] });
  // a crate's origin is at its base, so its solid's centre is half a height above it (and scales with the object)
  assert.deepEqual(physicsShapeFor({ ...unit, type: "crate", size: [1, 1, 1], scale: [2, 2, 2] }, "dynamic"), { ok: true, shape: { type: "box", half: [1, 1, 1] }, offset: [0, 1, 0] });
  const sphere = physicsShapeFor({ ...unit, type: "sphere", size: [0.5, 0.5, 0.5] }, "dynamic");
  assert.ok(sphere.ok && sphere.shape.type === "sphere" && sphere.shape.radius === 0.25 && !sphere.approximation);
  const rock = physicsShapeFor({ ...unit, type: "rock" }, "dynamic");
  assert.ok(rock.ok && rock.shape.type === "sphere" && Math.abs(rock.offset[1] - 0.24) < 1e-12 && rock.approximation);
  const house = physicsShapeFor({ ...unit, type: "house", params: { floors: 2 } }, "static");
  assert.ok(house.ok && house.shape.type === "box" && house.shape.half[1] === 3 && house.offset[1] === 3);
});

test("a static plane and a road are slabs behind their surface; a moving road is refused", () => {
  const unit = { size: undefined, scale: [1, 1, 1] as [number, number, number], params: {} };
  const plane = physicsShapeFor({ ...unit, type: "plane", size: [10, 10, 1] }, "static");
  assert.ok(plane.ok && plane.shape.type === "box" && plane.shape.half[2] === 1 && plane.offset[2] === -1);
  const road = physicsShapeFor({ ...unit, type: "road", params: { width: 8, length: 100 } }, "static");
  assert.ok(road.ok && road.shape.type === "box" && road.shape.half[0] === 4 && road.shape.half[2] === 50 && road.offset[1] === -1);
  assert.equal(physicsShapeFor({ ...unit, type: "road" }, "dynamic").ok, false);
  const car = physicsShapeFor({ ...unit, type: "car" }, "dynamic");
  assert.ok(!car.ok && /cannot take part in physics yet/.test(car.reason));
});

// ---- the plan and its warnings --------------------------------------------------------------------------------------------

test("a clean scene has no physics warnings, and lists its bodies in scene order", () => {
  const s = scene([floor, crate()]);
  const plan = planPhysics(s);
  assert.deepEqual(plan.issues, []);
  assert.deepEqual(plan.bodies.map((b) => [b.id, b.kind]), [["floor", "static"], ["crate", "dynamic"]]);
});

test("things that cannot be honoured are said in plain words, never silently dropped", () => {
  const s = scene(
    [
      floor,
      { id: "person", type: "character", physics: { body: "dynamic", material: "human" } },
      { id: "can", type: "cylinder", position: [1, 2, 0], physics: { body: "dynamic", material: "unobtainium" } },
      { id: "child", type: "box", parent: "can", physics: { body: "dynamic", material: "wood" } },
      { id: "lake", type: "water", physics: { body: "static", material: "default" } },
      { id: "bob", type: "sphere", position: [0, 5, 0], physics: { body: "dynamic", material: "wood" } },
      { id: "wall", type: "box", position: [5, 1, 0], physics: { body: "static", material: "brick" } },
    ],
    [
      { target: "bob", property: "position", keyframes: [{ time: 0, value: [0, 5, 0] }, { time: 1, value: [0, 1, 0] }] },
      { target: "wall", property: "scale", keyframes: [{ time: 0, value: [1, 1, 1] }, { time: 1, value: [2, 1, 1] }] },
    ],
  );
  // a person is simulated as one box that follows their height, build and body adjustments, and is said to be approximated (not a ragdoll)
  assert.deepEqual(codesOf(s).sort(), ["physics-animation-conflict", "physics-animation-conflict", "physics-approximated", "physics-approximated", "physics-unknown-material", "physics-unsupported", "physics-with-parent"]);
  // the unsupported ones are not bodies
  assert.deepEqual(planPhysics(s).bodies.map((b) => b.id), ["floor", "person", "can", "bob", "wall"]);
});

test("falling bodies with nothing solid under them get a warning", () => {
  assert.deepEqual(codesOf(scene([crate()])), ["physics-no-ground"]);
  assert.deepEqual(codesOf(scene([crate(), { id: "w", type: "water", size: [10, 1, 10] }])), ["physics-no-ground"]);
});

// ---- baking ---------------------------------------------------------------------------------------------------------------

test("a crate dropped on a floor comes to rest with its base on the floor, and the file says so", () => {
  const out = bake(scene([floor, crate({ position: [0, 3, 0], rotation: [0, 30, 0] })]));
  assert.equal(out.stats.frames, 120);
  assert.equal(out.stats.bodies, 1);
  const play = createSimPlayback(out.data);
  const end = play.sample("crate", 3.9)!;
  assert.ok(Math.abs(end.position[1]) < 0.01, `origin height ${end.position[1]}`);
  assert.ok(Math.abs(end.position[0]) < 0.02 && Math.abs(end.position[2]) < 0.02);
  // the 30° twist about Y is kept, because only a box landing flat would not turn
  const yaw = 2 * Math.asin(end.quaternion[1]) * (180 / Math.PI);
  assert.ok(Math.abs(yaw - 30) < 0.5, `yaw ${yaw}`);
  assert.equal(out.scene.sim?.file, "physics.sim");
  assert.equal(out.scene.sim?.sha256, sha256Hex(out.bytes));
});

test("the file is the same bytes every time, and describes itself", () => {
  const s = scene([floor, crate({ position: [0.3, 3, 0.1], rotation: [10, 20, 30] }), { id: "ball", type: "sphere", size: [0.4, 0.4, 0.4], position: [1, 2, 0], physics: { body: "dynamic", material: "rubber", velocity: [-1, 0, 0.5] } }]);
  const a = bake(s);
  const b = bake(s);
  assert.deepEqual(a.bytes, b.bytes);
  assert.equal(a.reference.sha256, b.reference.sha256);
  const read = decodeSim(a.bytes);
  assert.ok(read.ok);
  if (read.ok) {
    assert.equal(read.data.inputHash, physicsInputHash(s));
    assert.deepEqual(read.data.tracks.map((t) => t.id), ["crate", "ball"]);
  }
});

test("a resting body stops being recorded, so the file stays small", () => {
  const out = bake(scene([floor, crate()], [], { duration: 10 }));
  assert.ok(out.stats.recordedFrames < out.stats.frames * 0.5, `${out.stats.recordedFrames} of ${out.stats.frames} frames recorded`);
  const run = out.data.tracks[0].runs;
  assert.equal(run[0].start, 0);
  const play = createSimPlayback(out.data);
  assert.deepEqual(play.sample("crate", 9)!.position, play.sample("crate", 9.9)!.position);
});

test("a body with a starting velocity moves the way a projectile does", () => {
  const out = bake(scene([floor, { id: "ball", type: "sphere", size: [0.2, 0.2, 0.2], position: [0, 0.1, 0], physics: { body: "dynamic", material: "default", velocity: [6, 8, 0] } }], [], { fps: 60, duration: 3 }));
  const play = createSimPlayback(out.data);
  // lands again after 2·8/g seconds, 6 × that far away
  const t = (2 * 8) / 9.80665;
  const at = play.sample("ball", t)!.position;
  assert.ok(Math.abs(at[0] - 6 * t) < 0.15, `x ${at[0]} vs ${6 * t}`);
  assert.ok(at[1] < 0.35, `y ${at[1]}`);
});

test("a kinematic pusher that the scene animates shoves a crate along", () => {
  const s = scene(
    [floor, crate({ position: [0, 0, 0] }), { id: "pusher", type: "box", size: [0.4, 1, 2], position: [-3, 0.5, 0], physics: { body: "kinematic", material: "iron" } }],
    [{ target: "pusher", property: "position", easing: "linear", keyframes: [{ time: 0, value: [-3, 0.5, 0] }, { time: 3, value: [3, 0.5, 0] }] }],
  );
  const play = createSimPlayback(bake(s).data);
  const crateX = play.sample("crate", 3.9)!.position[0];
  assert.ok(crateX > 2, `the crate should have been pushed across, it is at ${crateX}`);
  assert.equal(play.has("pusher"), false, "a kinematic body is moved by the scene's own animation, so it is not in the file");
});

test("a wooden box floats in water at 70% under, and rides a raised water level", () => {
  const water = { id: "pool", type: "water", size: [30, 1, 30], position: [0, 1, 0], params: { waveHeight: 0 } };
  const out = bake(scene([{ ...floor, position: [0, -3.5, 0] }, water, { id: "block", type: "box", position: [0, 2, 0], physics: { body: "dynamic", material: "wood" } }], [], { duration: 12 }));
  const end = createSimPlayback(out.data).sample("block", 11.9)!.position;
  // 1 m tall box, 70% under the surface at y = 1: the bottom is at 0.3, the centre at 0.8
  assert.ok(Math.abs(end[1] - 0.8) < 0.03, `the box centre is at ${end[1]}`);
  // the same box when the pool's level is animated to rise by 2 m
  const rising = bake(scene([{ ...floor, position: [0, -3.5, 0] }, water, { id: "block", type: "box", position: [0, 0.8, 0], physics: { body: "dynamic", material: "wood" } }], [{ target: "pool", property: "position", easing: "linear", keyframes: [{ time: 0, value: [0, 1, 0] }, { time: 8, value: [0, 3, 0] }] }], { duration: 10 }));
  const up = createSimPlayback(rising.data).sample("block", 9.9)!.position;
  assert.ok(Math.abs(up[1] - 2.8) < 0.1, `it should rise with the water to about 2.8, it is at ${up[1]}`);
});

test("nothing to simulate says so instead of writing an empty file", () => {
  const out = bakePhysics(scene([floor]));
  assert.equal(out.ok, false);
  assert.match(out.ok ? "" : out.reason, /nothing to simulate/);
});

// ---- is the saved file still current? ------------------------------------------------------------------------------------

test("the input fingerprint changes with anything the simulation depends on, and with nothing else", () => {
  const base = scene([floor, crate()], [], { fps: 30, duration: 4 });
  const same = physicsInputHash(base);
  assert.equal(physicsInputHash(scene([floor, crate({ color: "#ff0000" })], [], { fps: 30, duration: 4 })), same, "colour does not matter");
  assert.equal(physicsInputHash({ ...base, camera: { ...base.camera, fov: 20 } }), same, "the camera does not matter");
  assert.notEqual(physicsInputHash(scene([floor, crate({ position: [0, 4, 0] })], [], { fps: 30, duration: 4 })), same);
  assert.notEqual(physicsInputHash(scene([floor, crate({ physics: { body: "dynamic", material: "iron" } })], [], { fps: 30, duration: 4 })), same);
  assert.notEqual(physicsInputHash(scene([floor, crate()], [], { fps: 30, duration: 5 })), same);
  assert.notEqual(physicsInputHash(scene([floor, crate({ size: [2, 2, 2] })], [], { fps: 30, duration: 4 })), same);
});

// ---- async ----------------------------------------------------------------------------------------------------------------

test("the async bake reports progress, gives the same bytes, and can be cancelled", async () => {
  const s = scene([floor, crate()]);
  const progress: number[] = [];
  const out = await bakePhysicsAsync(s, { chunk: 10, onProgress: (f) => progress.push(f) });
  assert.ok(out.ok);
  assert.deepEqual(out.ok && out.bytes, bake(s).bytes);
  assert.ok(progress.length >= 5 && progress.every((p, i) => i === 0 || p >= progress[i - 1]) && progress[progress.length - 1] === 1);
  let polls = 0;
  const stopped = await bakePhysicsAsync(s, { chunk: 5, shouldCancel: () => ++polls > 2 });
  assert.deepEqual(stopped, { ok: false, reason: "cancelled" });
});

// ---- the shipped example ------------------------------------------------------------------------------------------------

test("the physics example scene bakes cleanly, with no warnings", () => {
  const raw = JSON.parse(readFileSync(new URL("scenes/valid/07-physics-crate-drop.json", root), "utf8"));
  const r = validateScene(raw, { knownTypes: BUILDER_TYPES });
  assert.ok(r.ok && r.scene);
  const out = bake(r.scene);
  assert.deepEqual(out.issues, []);
  assert.deepEqual(out.data.tracks.map((t) => t.id), ["crate", "ball"]);
  const play = createSimPlayback(out.data);
  assert.ok(Math.abs(play.sample("crate", 4.9)!.position[1]) < 0.01, "the crate ends on the floor");
});

// ---- playback and checking ------------------------------------------------------------------------------------------------

test("the frame sampler takes a falling body's pose from the baked file, and leaves everything else alone", () => {
  const s = scene([floor, crate({ position: [0, 3, 0] }), { id: "tag", type: "box", position: [5, 1, 0] }]);
  const out = bake(s);
  const sim = createSimPlayback(out.data);
  const withSim = createFrameSampler(out.scene, { sim });
  const without = createFrameSampler(out.scene);
  const idx = (state: ReturnType<typeof withSim>, id: string) => state.objects.find((o) => o.id === id)!;
  assert.deepEqual(idx(without(60), "crate").position, [0, 3, 0], "no file: the object stays where its fields put it");
  const mid = idx(withSim(15), "crate").position; // half a second in
  assert.ok(mid[1] < 3 && mid[1] > 1.5, `falling: ${mid[1]}`);
  assert.ok(Math.abs(idx(withSim(110), "crate").position[1]) < 0.01, "at rest on the floor");
  assert.deepEqual(idx(withSim(60), "tag").position, [5, 1, 0]);
  assert.deepEqual(idx(withSim(60), "floor").position, [0, -0.5, 0]);
  // random access gives the same answer as sequential access
  assert.deepEqual(withSim(77), withSim(77));
});

test("the scene checker reports physics problems, and a physics file with nothing to play", () => {
  const withProblems = scene([floor, { id: "pot", type: "cylinder", position: [0, 2, 0], physics: { body: "dynamic", material: "iron" } }]);
  assert.deepEqual(checkAgainstRegistry(withProblems).map((i) => i.code), ["physics-approximated"]);
  const orphan = scene([floor, { id: "pot", type: "box" }]);
  const flagged = checkAgainstRegistry({ ...orphan, sim: { file: "physics.sim", sha256: "ab".repeat(32) } });
  assert.deepEqual(flagged.map((i) => i.code), ["sim-without-physics"]);
});
