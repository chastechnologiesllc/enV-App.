import assert from "node:assert/strict";
import test from "node:test";
import { buildAiInstructions, buildCombinedAiInstructions, buildCompactAiInstructions, EXAMPLE_SEQUENCE } from "./prompt.ts";
import { validateScene } from "./validate.ts";
import { withSequence } from "./sequence-plan.ts";

const count = (text: string, part: string) => text.split(part).length - 1;

test("the photo-and-video example in the instructions passes the validator and plans cleanly", () => {
  const result = validateScene(JSON.parse(JSON.stringify(EXAMPLE_SEQUENCE)));
  assert.equal(result.ok, true, JSON.stringify(result.ok ? [] : result.issues));
  if (!result.ok || !result.scene) return;
  const planned = withSequence(result.scene, ["IMG_1.jpg", "IMG_2.jpg", "IMG_10.jpg", "clip.mp4", "song.mp3"]);
  assert.ok(planned.plan);
  assert.deepEqual(planned.plan.issues.filter((i) => i.severity === "error"), []);
  assert.equal(planned.plan.beats.length, 5);
  assert.ok(planned.scene.settings.duration >= planned.plan.duration);
});

test("both tiers of the instructions teach the sequence, and list the person's files by short id in the order a person counts them", () => {
  const uploads = ["IMG_10.jpg", "IMG_2.jpg", "IMG_1.jpg", "trip.mp4", "song.mp3"];
  for (const text of [buildAiInstructions({ uploads }), buildCompactAiInstructions({ uploads })]) {
    assert.match(text, /"sequence"/);
    assert.match(text, /photo 1/);
    assert.ok(text.indexOf("p1 = IMG_1.jpg") < text.indexOf("p2 = IMG_2.jpg") && text.indexOf("p2 = IMG_2.jpg") < text.indexOf("p3 = IMG_10.jpg"), "natural order");
    assert.match(text, /v1 = trip\.mp4/);
    assert.match(text, /m1 = song\.mp3/);
  }
  assert.match(buildAiInstructions(), /none added yet/);
  assert.ok(buildAiInstructions().length > buildCompactAiInstructions().length * 2, "the short tier is still much shorter");
});

test("a long list of files is cut off with a count, not pasted in full", () => {
  const uploads = Array.from({ length: 300 }, (_, i) => `shot_${i + 1}.png`);
  const text = buildCompactAiInstructions({ uploads });
  assert.match(text, /and 260 more/);
  assert.ok(!text.includes("shot_300.png"));
});

test("the combined file holds both parts once, in order, with one closing line", () => {
  const text = buildCombinedAiInstructions({ uploads: ["a.jpg"] });
  assert.equal(count(text, "PART 1: SHORT INSTRUCTIONS"), 1);
  assert.equal(count(text, "PART 2: FULL REFERENCE"), 1);
  assert.ok(text.indexOf("PART 1: SHORT") < text.indexOf("PART 2: FULL"));
  assert.equal(count(text, "Now wait for the person to describe the scene they want."), 1);
  assert.ok(text.trimEnd().endsWith("Now wait for the person to describe the scene they want."));
  assert.match(text, /THREE INDEPENDENT SPATIAL MODES/, "the full reference is in it");
  assert.match(text, /STEP 1 - PICK ONE KIND/, "the short route is in it");
  assert.equal(count(text, "PHOTOS AND VIDEOS THE PERSON ADDED"), 1);
  assert.equal(count(text, "PHOTOS, VIDEOS, MUSIC, SOUNDS AND VOICE RECORDINGS THE PERSON ADDED"), 1);
});
