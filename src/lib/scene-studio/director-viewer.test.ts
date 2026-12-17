/**
 * The Director's own scenes against the Viewer Check. The Director is meant to make scenes the check has nothing to flag, and to
 * have a reason for every tip it still leaves: the check is advice, so a tip may remain when the words gave the Director nothing
 * to work with (a description with no person, or in which nothing happens) or the person chose the camera or the length. This
 * file fails when a scene gets a tip the Director could have avoided. The numbers are printed by
 * `node --experimental-strip-types scripts/report-director-viewer.mjs 300`.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { directScene } from "./director.ts";
import { generateExamples } from "./director-data.ts";
import { HAND_WRITTEN } from "./director-eval.ts";
import { checkPrompt, tally } from "./director-viewer-support.ts";
import type { CheckedPrompt } from "./director-viewer-support.ts";

const RESTING = /^(idle|sit|stand)/i;
const GENERATED = generateExamples(150, { seed: 20261128, check: false });
const prompts = [...HAND_WRITTEN.map((e) => e.prompt), ...GENERATED.map((e) => e.prompt)];
const checked = new Map<string, CheckedPrompt>();
async function checkAll(): Promise<void> {
  if (checked.size > 0) return;
  for (const p of prompts) checked.set(p, await checkPrompt(p));
}

test("no Director scene, hand-written or generated, has anything for the Viewer Check to flag, and none has more than two tips", async () => {
  await checkAll();
  const t = tally([...checked.values()]);
  assert.equal(t.scenes, prompts.length, "every description makes a scene");
  assert.equal(t.scenesWithFlags, 0, JSON.stringify(t.worst.map((w) => [w.prompt, w.findings.map((f) => f.id)])));
  assert.ok(t.mostTips <= 2, `most tips on one scene: ${t.mostTips}`);
});

test("a scene with a person in it never starts empty; a scene of drawings starts with its first drawing already under way", async () => {
  await checkAll();
  for (const [prompt, r] of checked) {
    const scene = directScene(prompt).scene!;
    const startsEmpty = r.findings.some((f) => f.id === "empty-start");
    const hasPerson = scene.objects.some((o) => o.type === "character");
    const hasDrawing = scene.objects.some((o) => o.type === "generator" && (typeof o.params.start === "number" ? o.params.start : 0) <= 0.05);
    if (hasPerson || hasDrawing) assert.equal(startsEmpty, false, prompt);
  }
  const lesson = directScene("a maths lesson: graph of y = x^2 - 3 from -4 to 4").scene!;
  assert.ok(lesson.objects.filter((o) => o.type === "generator").every((o, i) => i > 0 || o.params.start === 0));
});

test("left on its own settings (no camera and no length asked for) a scene never has a quiet stretch; a lesson has no tips at all", async () => {
  await checkAll();
  for (const e of [...GENERATED, ...HAND_WRITTEN.map((h) => ({ prompt: h.prompt, brief: directScene(h.prompt).brief }))]) {
    const r = checked.get(e.prompt)!;
    const chose = e.brief.camera !== "auto" || e.brief.duration !== undefined;
    const scene = directScene(e.prompt).scene!;
    const lesson = scene.objects.some((o) => o.type === "generator") && !scene.objects.some((o) => o.type === "character");
    if (!chose) assert.equal(r.findings.some((f) => f.id === "plateau"), false, e.prompt);
    if (lesson && e.brief.duration === undefined) assert.deepEqual(r.findings.map((f) => f.id), [], e.prompt);
  }
});

test("the only slow starts are people who just stand or sit; the only empty starts are descriptions with no person and no drawing", async () => {
  await checkAll();
  for (const [prompt, r] of checked) {
    const scene = directScene(prompt).scene!;
    if (r.findings.some((f) => f.id === "slow-start")) {
      const people = scene.objects.filter((o) => o.type === "character");
      // A description with no person in which nothing is said to move ("a boat floats") may keep the tip too: the Director has nothing to
      // animate. (It used to pass by accident: the ground stood 6 cm under such an object and the physics dropped it onto the ground
      // in the first second. spatial-compose now puts the ground exactly under things, so nothing falls.)
      const nothingToMove = people.length === 0;
      assert.ok(nothingToMove || people.every((o) => o.clip === undefined || RESTING.test(o.clip)), `${prompt}: someone acts`);
      assert.equal(scene.animations.length, 0, `${prompt}: something is animated`);
    }
    if (r.findings.some((f) => f.id === "empty-start")) assert.ok(!scene.objects.some((o) => o.type === "character" || o.type === "generator"), prompt);
  }
});

test("a cut is added only to a long scene whose camera was left to the Director, is far from every other moment, and is explained", async () => {
  let withCuts = 0;
  for (const e of [...GENERATED, ...HAND_WRITTEN.map((h) => ({ prompt: h.prompt, brief: directScene(h.prompt).brief }))]) {
    const out = directScene(e.prompt);
    const scene = out.scene!;
    if (scene.shots.length === 0) continue;
    withCuts++;
    assert.equal(e.brief.camera, "auto", `${e.prompt}: the person chose a camera`);
    assert.ok(!scene.objects.some((o) => o.type === "generator" && o.generator !== "figure"), `${e.prompt}: cut into a page of drawings`);
    assert.ok(scene.shots.length <= 3 && scene.shots.length <= Math.floor(scene.settings.duration / 3), e.prompt);
    const others = [...scene.dialogue.map((l) => l.start), 0, scene.settings.duration];
    for (const shot of scene.shots) {
      assert.ok(shot.start >= 2.5 && shot.start <= scene.settings.duration - 2.5, `${e.prompt}: cut at ${shot.start}`);
      for (const t of others) assert.ok(Math.abs(shot.start - t) >= 0.8, `${e.prompt}: cut at ${shot.start} is close to ${t}`);
      assert.ok(shot.position.every(Number.isFinite) && shot.lookAt.every(Number.isFinite));
    }
    assert.ok(out.notes.some((n) => /cut to a closer angle/.test(n) && /single shot/.test(n)), `${e.prompt}: the cut is not explained`);
  }
  assert.ok(withCuts > 0, "some scene is long enough to get a cut");
  // asking for the camera keeps one shot, however long it is
  assert.equal(directScene("three red balls bounce on the ground, cartoon, 15 seconds, wide shot").scene!.shots.length, 0);
  assert.ok(directScene("three red balls bounce on the ground, cartoon, 15 seconds").scene!.shots.length >= 1);
});

test("the closer angle really is closer: nearer to what it looks at than the first camera, and aimed at the person who crosses the screen", () => {
  const scene = directScene("a man walks down a street, slowly, 14 seconds").scene!;
  assert.ok(scene.shots.length >= 1, "a long walk gets a cut");
  const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const base = dist(scene.camera.position, scene.camera.lookAt);
  for (const shot of scene.shots) assert.ok(dist(shot.position, shot.lookAt) < base, "closer");
  const walker = scene.animations.find((a) => a.property === "position");
  assert.ok(walker);
  const xs = walker!.keyframes.map((k) => (k.value as number[])[0]);
  for (const shot of scene.shots) assert.ok(shot.lookAt[0] >= Math.min(...xs) - 1e-6 && shot.lookAt[0] <= Math.max(...xs) + 1e-6, "aimed along the walk");
});
