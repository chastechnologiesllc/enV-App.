import assert from "node:assert/strict";
import test from "node:test";
import { fitDecodeSize, neededKeys, pickEvictions } from "./media-budget.ts";
import { planSequence } from "./sequence-plan.ts";

const frame = { width: 1080, height: 1920 };

test("a camera photo is shrunk to about the frame, a small picture is left alone", () => {
  const big = fitDecodeSize(3024, 4032, frame);
  assert.ok(big.width * big.height < (3024 * 4032) / 2, "much smaller than the camera's");
  assert.ok(big.width >= 1080 && big.height >= 1920 - 1, "still fills the frame");
  assert.deepEqual(fitDecodeSize(300, 200, frame), { width: 300, height: 200 });
  const wide = fitDecodeSize(8000, 2000, frame);
  assert.ok(wide.height >= 1920 * 0.9 || wide.width <= 1080 * 1.3 + 1);
  assert.deepEqual(fitDecodeSize(Number.NaN, 0, frame), { width: 1, height: 1 });
});

test("only the photos alive now and about to start are asked for", () => {
  const files = Array.from({ length: 40 }, (_, i) => `IMG_${i + 1}.jpg`);
  const plan = planSequence({ sequence: { beats: files.map((f) => ({ media: f })), plane: "back", fit: "auto", motion: "auto", transition: "fade", transitionTime: 0.5, photoSeconds: 3, captions: { position: "bottom", size: 0.05, color: "#fff", box: true }, musicVolume: 0.3, duck: true, startAt: 0, tail: 0.5 }, media: undefined, sceneDuration: 1, files });
  const mid = neededKeys(plan, 60, frame, 4);
  assert.ok(mid.now.length >= 1 && mid.now.length <= 2, `now ${mid.now.join()}`);
  assert.ok(mid.soon.length >= 1 && mid.soon.length <= 3);
  assert.ok(mid.soon.every((k) => !mid.now.includes(k)));
  assert.deepEqual(neededKeys(plan, 1e6, frame, 4), { now: [], soon: [] });
});

test("eviction frees the least recently needed and never what is showing", () => {
  const held = [{ key: "a", megapixels: 20, lastNeeded: 1 }, { key: "b", megapixels: 20, lastNeeded: 5 }, { key: "c", megapixels: 20, lastNeeded: 3 }];
  assert.deepEqual(pickEvictions(held, new Set(["a"]), 48), ["c"]);
  assert.deepEqual(pickEvictions(held, new Set(), 100), []);
  assert.deepEqual(pickEvictions(held, new Set(["a", "b", "c"]), 10), []);
});
