import assert from "node:assert/strict";
import { test } from "node:test";

import { footAt, GAITS } from "./character-kit/profile.ts";
import { motionAt } from "./character-kit/motion.ts";
import type { Beat } from "./character-kit/motion.ts";
import { createFrameSampler } from "./frame-state.ts";
import { travellingSpec } from "./kits/sprite.ts";
import { validateScene } from "./validate.ts";
import { actionForClip, performanceOf } from "./walkers.ts";

const sceneOf = (input: object) => {
  const result = validateScene({ version: "1.1", ...input });
  assert.ok(result.scene, JSON.stringify(result.issues));
  return result.scene;
};

test("a planted foot stays on one spot while the body walks or runs over it", () => {
  const leg = 560;
  for (const gait of ["walk", "run"] as const) {
    const cycle = GAITS[gait].stride * leg;
    const spots: number[] = [];
    for (let travel = 0; travel < cycle * GAITS[gait].stance - 1; travel += cycle / 100) {
      const foot = footAt(gait, travel / cycle, leg);
      assert.ok(foot.planted);
      spots.push(travel + foot.x);
    }
    assert.ok(Math.max(...spots) - Math.min(...spots) < 1e-6, `${gait} foot slid`);
  }
});

test("a drawn person who is moved walks that way, stops, and is left alone if never moved", () => {
  const scene = sceneOf({
    settings: { width: 1280, height: 720, duration: 6 },
    layers: [
      { id: "sam", type: "character", position: [900, 600], size: [10, 480], character: { sex: "male" } },
      { id: "ada", type: "character", position: [200, 600], size: [10, 480], character: {} },
    ],
    animations: [
      { target: "sam", property: "position", easing: "linear", keyframes: [{ time: 1, value: [900, 600] }, { time: 3, value: [500, 600] }] },
    ],
  });
  const sample = createFrameSampler(scene);
  const sam = (t: number) => sample(Math.round(t * 30)).layers.find((l) => l.id === "sam")!.character!;
  assert.equal(sam(2).action, "walk");
  assert.equal(sam(2).facing, "left");
  assert.equal(sam(2).gait?.strength, 1);
  assert.ok(Math.abs(sam(2.5).gait!.travelled - sam(1.5).gait!.travelled - 200) < 1);
  assert.equal(sam(5).action, "idle");
  assert.equal(sam(5).facing, undefined);
  assert.equal(sam(5).gait?.strength, 0);
  const ada = sample(60).layers.find((l) => l.id === "ada")!.character!;
  assert.equal(ada.gait, undefined);
  assert.equal(ada.facing, undefined);
});

test("a 3D person who is moved without a clip walks, and clip names are read loosely", () => {
  const scene = sceneOf({
    settings: { duration: 6 },
    objects: [{ id: "hero", type: "character", position: [-2, 0, 0], params: { height: 1.75 } }],
    animations: [
      { target: "hero", property: "position", easing: "linear", keyframes: [{ time: 1, value: [-2, 0, 0] }, { time: 4, value: [2, 0, 0] }] },
    ],
  });
  const performance = performanceOf(scene, scene.objects[0], 1.75);
  assert.ok(performance.travels);
  assert.deepEqual(performance.beats.map((b) => b.action), ["idle", "walk", "idle"]);
  assert.deepEqual(performance.at(2).heading, [1, 0]);
  assert.equal(performance.at(5.5).heading, undefined);
  assert.equal(actionForClip("Cheering"), "cheer");
  assert.equal(actionForClip("Sitting"), "sit");
  assert.equal(actionForClip("Dance"), "dance");
  assert.equal(actionForClip("Levitate"), "idle");
});

test("moved animals get legs that move, unless the scene chose a pose", () => {
  assert.equal(travellingSpec({ animal: "dog" }, false)?.pose, "walk");
  assert.equal(travellingSpec({ animal: "cat" }, false)?.pose, "walk");
  assert.equal(travellingSpec({ animal: "eagle" }, true)?.pose, "fly");
  assert.equal(travellingSpec({ animal: "dog", pose: "stand" }, false), undefined);
});

test("saved motion checkpoints give the same frame as replaying from the start", () => {
  const beats: Beat[] = [{ at: 0, action: "walk" }, { at: 4, action: "jump" }, { at: 9, action: "sit" }];
  const forces = { pushes: [{ at: 6, force: 3 }], wind: 0.2 };
  const later = motionAt(beats, 20, 5, undefined, forces);
  const earlier = motionAt(beats, 7.3, 5, undefined, forces);
  // another seed has no checkpoints yet, then come back to the first
  motionAt(beats, 3, 6, undefined, forces);
  assert.deepEqual(motionAt(beats, 20, 5, undefined, forces), later);
  assert.deepEqual(motionAt([...beats, { at: 99, action: "idle" }], 7.3, 5, undefined, forces), earlier);
});
