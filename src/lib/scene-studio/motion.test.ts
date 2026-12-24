import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { bakePhysics } from "./physics-bake.ts";
import { physicsInputHash } from "./physics-plan.ts";
import { createFrameSampler } from "./frame-state.ts";
import { createMotion, findFirstMove, HOP_HEIGHT_FRACTION, HOP_PERIOD, motionBodyOf, NO_MOTION } from "./motion.ts";
import type { MotionBody, MotionPose } from "./motion.ts";
import { createSimPlayback, decodeSim } from "./sim-file.ts";
import { BUILDER_TYPES } from "./registry.ts";
import { validateScene } from "./validate.ts";
import type { Scene, Vec3 } from "./types.ts";

const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const FPS = 30;
const timing = { fps: FPS, duration: 6 };
const unitBox: MotionBody = { height: 1, bottom: -0.5 }; // a 1 m box with its origin in the middle
const still = (): Vec3 => [0, 0, 0];
const volume = (p: MotionPose) => p.scale[0] * p.scale[1] * p.scale[2];

function sceneOf(objects: object[], animations: object[] = [], settings: object = {}): Scene {
  const r = validateScene(JSON.parse(JSON.stringify({ version: "1.1", settings: { fps: FPS, duration: 4, ...settings }, objects, animations })), { knownTypes: BUILDER_TYPES });
  assert.ok(r.ok && r.scene, JSON.stringify(r.issues));
  return r.scene;
}

// ---- bounce ------------------------------------------------------------------------------------------------------------

test("bounce hops up and down in place, over and over, with the period and height the docs promise", () => {
  const bounce = createMotion("bounce", unitBox, still, timing);
  const apex = bounce(HOP_PERIOD / 2);
  near(apex.offset[1], HOP_HEIGHT_FRACTION * 1); // 30% of its own height
  assert.deepEqual([apex.offset[0], apex.offset[2]], [0, 0]);
  near(apex.scale[1], 1); // no squash or stretch at the top of the hop
  // the same pose one period later, and one hop earlier than the start
  for (const t of [0.05, 0.2, 0.31, 0.6]) {
    const a = bounce(t);
    const b = bounce(t + 3 * HOP_PERIOD);
    near(a.offset[1], b.offset[1], 1e-9);
    near(a.scale[1], b.scale[1], 1e-9);
  }
  near(bounce(-0.1).offset[1], bounce(HOP_PERIOD - 0.1).offset[1]); // negative time repeats too
});

test("bounce flattens on landing, stretches on the way, keeps its volume and never sinks through the ground", () => {
  const bounce = createMotion("bounce", unitBox, still, timing);
  const landing = bounce(0);
  near(landing.scale[1], 0.75);
  near(volume(landing), 1);
  assert.ok(landing.scale[0] > 1 && landing.scale[0] === landing.scale[2]);
  let tallest = 0;
  for (let i = 0; i <= 2000; i++) {
    const p = bounce((i / 2000) * 2 * HOP_PERIOD);
    near(volume(p), 1, 1e-9);
    // the lowest point of the box (its centre + bottom × scale + shift) never goes under where it started
    const lowest = p.offset[1] + unitBox.bottom * p.scale[1];
    assert.ok(lowest >= unitBox.bottom - 1e-9, `at ${i}: ${lowest}`);
    tallest = Math.max(tallest, p.scale[1]);
  }
  near(tallest, 1.15, 1e-3);
  // at the landing the bottom is exactly planted
  near(landing.offset[1] + unitBox.bottom * landing.scale[1], unitBox.bottom);
});

test("bounce changes smoothly: no pose jumps from one thousandth of a second to the next", () => {
  const bounce = createMotion("bounce", unitBox, still, timing);
  let previous = bounce(0);
  for (let i = 1; i <= 3000; i++) {
    const p = bounce(i / 1000);
    assert.ok(Math.abs(p.scale[1] - previous.scale[1]) < 0.02, `scale jumped at ${i / 1000}`);
    assert.ok(Math.abs(p.offset[1] - previous.offset[1]) < 0.02, `position jumped at ${i / 1000}`);
    previous = p;
  }
});

test("a character stands on its feet (origin at the base): squashing never lifts or sinks them", () => {
  const body = motionBodyOf({ type: "character", size: undefined, scale: [1, 1, 1], params: { height: 1.8 } });
  assert.deepEqual(body, { height: 1.8, bottom: 0 });
  const landing = createMotion("bounce", body, still, timing)(0);
  near(landing.offset[1], 0); // nothing to keep planted: the feet are at the origin
  near(landing.scale[1], 0.75);
});

test("motionBodyOf: the extent follows what is drawn, with the scale applied", () => {
  const unit = { size: undefined, scale: [1, 1, 1] as Vec3, params: {} };
  assert.deepEqual(motionBodyOf({ ...unit, type: "sphere", size: [0.5, 0.5, 0.5] }), { height: 0.5, bottom: -0.25 });
  assert.deepEqual(motionBodyOf({ ...unit, type: "box", size: [1, 2, 1], scale: [1, 3, 1] }), { height: 6, bottom: -3 });
  assert.deepEqual(motionBodyOf({ ...unit, type: "crate", size: [1, 1, 1] }), { height: 1, bottom: 0 }); // a crate's origin is at its base
  assert.deepEqual(motionBodyOf({ ...unit, type: "tree", params: { height: 8 } }), { height: 8, bottom: 0 });
  assert.deepEqual(motionBodyOf({ ...unit, type: "bush", size: [2, 1, 2] }), { height: 1, bottom: 0 }); // a bush stands on its origin too
});

// ---- squash and stretch -------------------------------------------------------------------------------------------------

/** A ball that falls at 8 m/s until it stops dead at t = 1. */
const hitsGround = (t: number): Vec3 => [0, t < 1 ? 8 - 8 * t : 0, 0];

test("squash flattens when the movement changes suddenly, then recovers; before the hit and long after it nothing happens", () => {
  const squash = createMotion("squash", unitBox, hitsGround, timing);
  assert.deepEqual(squash(0.5), NO_MOTION);
  assert.deepEqual(squash(0.9), NO_MOTION);
  const at = squash(1 + 1 / FPS / 2);
  assert.ok(at.scale[1] < 0.8 && at.scale[1] > 0.6, `${at.scale[1]}`); // 8 m/s of change: well squashed
  near(volume(at), 1);
  const later = squash(1.15);
  assert.ok(later.scale[1] > at.scale[1] && later.scale[1] < 1);
  assert.deepEqual(squash(1.3), NO_MOTION);
  assert.deepEqual(squash(3), NO_MOTION);
});

test("squash ignores gentle changes (gravity, slow starts and stops) and squashes more for a harder hit", () => {
  const gravity = (t: number): Vec3 => [0, -4.9 * t * t, 0];
  const squashGravity = createMotion("squash", unitBox, gravity, timing);
  for (let f = 0; f < 90; f++) assert.deepEqual(squashGravity(f / FPS), NO_MOTION);
  const hardness = (speed: number) => {
    const p = createMotion("squash", unitBox, (t) => [0, t < 1 ? speed * (1 - t) : 0, 0], timing)(1);
    return p.scale[1];
  };
  assert.ok(hardness(2) > hardness(6) && hardness(6) > hardness(12));
  near(hardness(100), 0.7, 1e-9); // never flatter than 30%
});

test("squash never reads a pose from the future: it works for any frame, in any order", () => {
  const squash = createMotion("squash", unitBox, hitsGround, timing);
  const forward = [0, 20, 31, 32, 35, 40].map((f) => squash(f / FPS));
  const squash2 = createMotion("squash", unitBox, hitsGround, timing);
  const backward = [40, 35, 32, 31, 20, 0].map((f) => squash2(f / FPS)).reverse();
  assert.deepEqual(forward, backward);
});

test("stretch grows tall while moving fast up or down, stays put when still, and keeps its volume", () => {
  const rising = (t: number): Vec3 => [0, 6 * t, 0];
  const stretch = createMotion("stretch", unitBox, rising, timing);
  const p = stretch(1);
  near(p.scale[1], 1.15, 1e-9); // 0.3 × 6 / (6 + 6)
  near(volume(p), 1);
  assert.deepEqual(createMotion("stretch", unitBox, still, timing)(1), NO_MOTION);
  // sideways movement does not stretch it
  assert.deepEqual(createMotion("stretch", unitBox, (t): Vec3 => [10 * t, 0, 0], timing)(1), NO_MOTION);
  // faster is taller but never past 30%
  const fast = createMotion("stretch", unitBox, (t): Vec3 => [0, 1000 * t, 0], timing)(1);
  assert.ok(fast.scale[1] > p.scale[1] && fast.scale[1] < 1.3);
  // falling stretches the same way as rising
  near(createMotion("stretch", unitBox, (t): Vec3 => [0, -6 * t, 0], timing)(1).scale[1], p.scale[1]);
});

// ---- anticipate --------------------------------------------------------------------------------------------------------

/** Stands still until t = 1, then walks +x at 2 m/s. */
const walksAt1 = (t: number): Vec3 => [Math.max(0, t - 1) * 2, 0, 0];

test("anticipate finds the first move: when, which way and how far", () => {
  const move = findFirstMove(walksAt1, timing);
  assert.ok(move);
  near(move.start, 1, 1 / FPS);
  assert.deepEqual(move.direction, [1, 0, 0]);
  near(move.travel, 2, 0.1);
  assert.equal(findFirstMove(still, timing), null);
  assert.equal(findFirstMove((t) => [t * 2, 0, 0], timing), null, "moving from the first moment: no time to wind up");
  assert.equal(findFirstMove((t): Vec3 => [Math.max(0, t - 1) * 0.02, 0, 0], timing), null, "a tiny move gets no wind-up");
});

test("anticipate pulls back and crouches before the move, then launches; nothing before the wind-up or after the launch", () => {
  const anticipate = createMotion("anticipate", unitBox, walksAt1, timing);
  const start = findFirstMove(walksAt1, timing)!.start;
  assert.deepEqual(anticipate(start - 0.31), NO_MOTION);
  assert.deepEqual(anticipate(start + 0.2), NO_MOTION);
  assert.deepEqual(anticipate(0), NO_MOTION);
  const top = anticipate(start);
  near(top.offset[0], -0.3, 1e-9); // 15% of the 2 m move
  assert.ok(top.scale[1] < 1);
  near(volume(top), 1);
  // on the way in it moves steadily back: opposite to where it is going
  let last = 0;
  for (let t = start - 0.3; t <= start; t += 0.02) {
    const x = anticipate(t).offset[0];
    assert.ok(x <= last + 1e-9, `${t}: ${x}`);
    last = x;
  }
  // and it catches the move up again quickly
  assert.ok(anticipate(start + 0.06).offset[0] > top.offset[0]);
});

test("anticipate before a jump up is a crouch: it dips, then goes", () => {
  const jumpsAt1 = (t: number): Vec3 => [0, Math.max(0, t - 1) * 4, 0];
  const anticipate = createMotion("anticipate", unitBox, jumpsAt1, timing);
  const start = findFirstMove(jumpsAt1, timing)!.start;
  const dip = anticipate(start);
  assert.ok(dip.offset[1] < 0, `${dip.offset[1]}`);
  near(dip.offset[0], 0);
});

test("a big move pulls back by at most half a metre, and the wind-up is shortened when there is little time before it", () => {
  const far = (t: number): Vec3 => [Math.max(0, t - 2) * 50, 0, 0];
  near(createMotion("anticipate", unitBox, far, timing)(findFirstMove(far, timing)!.start).offset[0], -0.5);
  const early = (t: number): Vec3 => [Math.max(0, t - 0.1) * 2, 0, 0]; // moves at 0.1 s: only 0.1 s of wind-up
  const start = findFirstMove(early, timing)!.start;
  const motion = createMotion("anticipate", unitBox, early, timing);
  assert.deepEqual(motion(start - 0.11), NO_MOTION);
  assert.ok(motion(start - 0.01).offset[0] < 0);
});

// ---- through the frame sampler ---------------------------------------------------------------------------------------

test("an object with `motion` is moved and scaled by the preset on top of its own position; one without is untouched", () => {
  const s = sceneOf([
    { id: "ball", type: "sphere", size: [1, 1, 1], position: [2, 1, 0], motion: "bounce" },
    { id: "plain", type: "sphere", size: [1, 1, 1], position: [2, 1, 0] },
  ]);
  const sample = createFrameSampler(s);
  const hop = sample(Math.round((FPS * HOP_PERIOD) / 2)); // 0.35 s: top of the hop (0.3 × 0.5 m high)
  const ball = hop.objects[0];
  const plain = hop.objects[1];
  assert.deepEqual(plain.position, [2, 1, 0]);
  assert.deepEqual(plain.scale, [1, 1, 1]);
  near(ball.position[1], 1 + HOP_HEIGHT_FRACTION * 1, 0.02);
  assert.equal(ball.position[0], 2);
  // order does not matter, and asking twice gives the same answer
  const a = createFrameSampler(s);
  const b = createFrameSampler(s);
  const frames = [3, 50, 7, 90, 7];
  assert.deepEqual(frames.map((f) => a(f)), frames.map((f) => b(f)));
  assert.deepEqual([...frames].reverse().map((f) => a(f)).reverse(), frames.map((f) => b(f)));
});

test("motion composes with the object's own animation", () => {
  const s = sceneOf(
    [{ id: "walker", type: "box", size: [1, 1, 1], position: [0, 0.5, 0], motion: "anticipate" }],
    [{ target: "walker", property: "position", easing: "linear", keyframes: [{ time: 0, value: [0, 0.5, 0] }, { time: 1.5, value: [0, 0.5, 0] }, { time: 3.5, value: [4, 0.5, 0] }] }],
    { duration: 4 },
  );
  const sample = createFrameSampler(s);
  const at = (t: number) => sample(Math.round(t * FPS)).objects[0].position;
  assert.deepEqual(at(0), [0, 0.5, 0]);
  assert.ok(at(1.5)[0] < -0.2, `pulled back before the move: ${at(1.5)[0]}`);
  near(at(3.6)[0], 4, 1e-9); // and arrives exactly where the animation says
});

test("squash reacts to baked physics: a dropped ball flattens at the bounce and not in the air", () => {
  const objects = [
    { id: "floor", type: "box", size: [20, 1, 20], position: [0, -0.5, 0], physics: { body: "static", material: "concrete" } },
    { id: "ball", type: "sphere", size: [0.5, 0.5, 0.5], position: [0, 3, 0], physics: { body: "dynamic", material: "rubber" }, motion: "squash" },
  ];
  const s = sceneOf(objects);
  const baked = bakePhysics(s);
  assert.ok(baked.ok);
  const decoded = decodeSim(baked.bytes);
  assert.ok(decoded.ok);
  const sample = createFrameSampler(s, { sim: createSimPlayback(decoded.data) });
  const scaleY = Array.from({ length: 90 }, (_v, f) => sample(f).objects[1].scale[1]);
  assert.ok(scaleY.slice(0, 15).every((v) => v === 1), "in the air nothing is squashed");
  assert.ok(Math.min(...scaleY) < 0.85, `the bounce flattens it: ${Math.min(...scaleY)}`);
  assert.ok(scaleY.every((v) => v >= 0.7 - 1e-9), "never flatter than 30%");
});

test("a visual preset never changes the physics: the baked file is identical with and without it", () => {
  const floor = { id: "floor", type: "box", size: [20, 1, 20], position: [0, -0.5, 0], physics: { body: "static", material: "concrete" } };
  const ball = { id: "ball", type: "sphere", size: [0.5, 0.5, 0.5], position: [0, 3, 0], physics: { body: "dynamic", material: "rubber" } };
  const platform = { id: "lift", type: "box", size: [2, 0.2, 2], position: [3, 0, 0], physics: { body: "kinematic", material: "wood" } };
  const lift = [{ target: "lift", property: "position", easing: "linear", keyframes: [{ time: 0, value: [3, 0, 0] }, { time: 3, value: [3, 2, 0] }] }];
  const plain = sceneOf([floor, ball, platform], lift);
  const decorated = sceneOf([floor, { ...ball, motion: "bounce" }, { ...platform, motion: "bounce" }], lift);
  const a = bakePhysics(plain);
  const b = bakePhysics(decorated);
  assert.ok(a.ok && b.ok);
  assert.deepEqual(a.bytes, b.bytes);
  assert.equal(physicsInputHash(plain), physicsInputHash(decorated));
});

// ---- vectors for Kotlin and Swift --------------------------------------------------------------------------------------

const VECTOR_FILE = new URL("../../../apps/shared/scene-studio/motion-vectors.json", import.meta.url);
const r9 = (n: number) => Math.round(n * 1e9) / 1e9;

/** The few movements the vectors use, described by data so a native test can build the same position function. */
type Model = { kind: "still" } | { kind: "dropStop"; speed: number; stopAt: number } | { kind: "rise"; speed: number } | { kind: "startAt"; at: number; velocity: Vec3 };
const modelFn = (m: Model): ((t: number) => Vec3) => {
  switch (m.kind) {
    case "still":
      return still;
    case "dropStop":
      return (t) => [0, t < m.stopAt ? m.speed * (m.stopAt - t) : 0, 0];
    case "rise":
      return (t) => [0, m.speed * t, 0];
    case "startAt":
      return (t) => [Math.max(0, t - m.at) * m.velocity[0], Math.max(0, t - m.at) * m.velocity[1], Math.max(0, t - m.at) * m.velocity[2]];
  }
};

function buildMotionVectors() {
  const cases: { preset: "bounce" | "squash" | "stretch" | "anticipate"; model: Model; body: MotionBody }[] = [
    { preset: "bounce", model: { kind: "still" }, body: { height: 1, bottom: -0.5 } },
    { preset: "bounce", model: { kind: "still" }, body: { height: 1.8, bottom: 0 } },
    { preset: "squash", model: { kind: "dropStop", speed: 8, stopAt: 1 }, body: { height: 1, bottom: -0.5 } },
    { preset: "stretch", model: { kind: "rise", speed: 6 }, body: { height: 2, bottom: 0 } },
    { preset: "anticipate", model: { kind: "startAt", at: 1, velocity: [2, 0, 0] }, body: { height: 1, bottom: -0.5 } },
    { preset: "anticipate", model: { kind: "startAt", at: 1, velocity: [0, 4, 0] }, body: { height: 1, bottom: -0.5 } },
  ];
  const times = [0, 0.1, 0.2, 0.35, 0.5, 0.69, 0.9, 1, 1.05, 1.1, 1.2, 1.5, 2.1, 3];
  return {
    description:
      "Motion preset vectors: for each preset, a movement described by data (the object's own position before the preset), the object's extent, and the shift and scale factor the preset adds at given times (fps 30, duration 6). Kotlin and Swift must reproduce every number within `tolerance`. Models: still; dropStop = height speed*(stopAt-t) until stopAt then 0; rise = height speed*t; startAt = still until `at`, then moves at `velocity`. Regenerate with UPDATE_SCENE_STUDIO_VECTORS=1 only when a rule deliberately changes.",
    tolerance: 1e-6,
    fps: FPS,
    duration: timing.duration,
    cases: cases.map((c) => {
      const motion = createMotion(c.preset, c.body, modelFn(c.model), timing);
      return { ...c, samples: times.map((t) => { const p = motion(t); return { time: t, offset: p.offset.map(r9), scale: p.scale.map(r9) }; }) };
    }),
  };
}

test("motion vectors match the stored file", () => {
  const fresh = buildMotionVectors();
  if (process.env.UPDATE_SCENE_STUDIO_VECTORS === "1") writeFileSync(VECTOR_FILE, `${JSON.stringify(fresh, null, 2)}\n`);
  const stored = JSON.parse(readFileSync(VECTOR_FILE, "utf8"));
  assert.deepEqual(stored, JSON.parse(JSON.stringify(fresh)), "the motion rules changed: regenerate with UPDATE_SCENE_STUDIO_VECTORS=1 if that is intended");
});
