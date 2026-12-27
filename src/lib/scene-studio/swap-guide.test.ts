import assert from "node:assert/strict";
import { test } from "node:test";
import { GuideStore, autoLevels, fromCut, guidePicture, headCuts, matchFaces, withoutTwins } from "./swap-guide.ts";

/** A face whose points all sit in a small box round (x, y), with the two cheek points `width` apart. */
function face(x: number, y: number, width = 0.1): Float32Array {
  const points = new Float32Array(468 * 2);
  for (let i = 0; i < 468; i++) {
    const angle = (i / 468) * Math.PI * 2;
    points[i * 2] = x + Math.cos(angle) * width * 0.4;
    points[i * 2 + 1] = y + Math.sin(angle) * width * 0.4;
  }
  points[234 * 2] = x - width / 2;
  points[454 * 2] = x + width / 2;
  points[234 * 2 + 1] = points[454 * 2 + 1] = y;
  return points;
}

test("one head reported twice is one face, and it is the one that follows on from before", () => {
  const right = face(0.3, 0.4);
  const ghost = face(0.33, 0.44);
  assert.deepEqual(withoutTwins([ghost, right], [face(0.3, 0.4)]), [right]);
  assert.deepEqual(withoutTwins([ghost, right], []), [ghost]);
  // two people side by side both stay
  const other = face(0.45, 0.4);
  assert.equal(withoutTwins([right, other], []).length, 2);
});

test("a video's double and one-off detections are not drawn", () => {
  const store = new GuideStore();
  store.add("clip", 0, [face(0.3, 0.4)], null);
  store.add("clip", 0.1, [face(0.3, 0.4), face(0.33, 0.45)], null);
  store.add("clip", 0.2, [face(0.3, 0.4), face(0.8, 0.8)], null);
  store.add("clip", 0.3, [face(0.3, 0.4)], null);
  store.finish("clip");
  for (const t of [0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3]) assert.equal(store.at("clip", t)?.faces.length, 1, `at ${t}`);
});

test("a single photo keeps its faces, without the twin", () => {
  const store = new GuideStore();
  store.add("photo", 0, [face(0.3, 0.4), face(0.31, 0.41), face(0.7, 0.4)], null);
  store.finish("photo");
  assert.equal(store.at("photo", 0)?.faces.length, 2);
});

test("faces are matched to the nearest one, never across the picture", () => {
  assert.deepEqual(matchFaces([face(0.2, 0.5), face(0.7, 0.5)], [face(0.71, 0.5), face(0.21, 0.5)]), [1, 0]);
  assert.deepEqual(matchFaces([face(0.2, 0.5)], [face(0.8, 0.5)]), [-1]);
});

test("a dim picture is opened up and a full one is left nearly alone", () => {
  const grey = (from: number, to: number) => {
    const data = new Uint8ClampedArray(64 * 64 * 4);
    for (let i = 0; i < data.length; i += 4) data[i] = data[i + 1] = data[i + 2] = from + (((i / 4) % 64) / 63) * (to - from);
    return data;
  };
  const dim = autoLevels([grey(20, 130)]);
  assert.ok(dim.hi <= 0.7 && dim.lo > 0.07, JSON.stringify(dim));
  const full = autoLevels([grey(0, 255)]);
  assert.ok(full.lo < 0.1 && full.hi > 0.9, JSON.stringify(full));
});

test("without a person mask the whole picture counts, and a face is marked inside its outline", () => {
  const guide = { faces: [face(0.5, 0.5, 0.4)], mask: null, maskWidth: 0, maskHeight: 0, levels: { lo: 0, hi: 1, gamma: 1 }, stamp: "x" };
  const out = guidePicture(guide, 40, 40);
  assert.equal(out[0], 255);
  assert.equal(out[1], 0);
});

/** A mask of `heads`: each a narrow column on top of a wider pair of shoulders. */
function people(heads: Array<[number, number]>, width = 192, height = 108): Uint8Array {
  const mask = new Uint8Array(width * height);
  for (const [cx, top] of heads) {
    for (let y = top; y < height; y++) {
      const half = y < top + 18 ? 7 : 18;
      for (let x = Math.max(0, cx - half); x < Math.min(width, cx + half); x++) mask[y * width + x] = 255;
    }
  }
  return mask;
}

test("each head without a face gets a closer cut, also when people stand shoulder to shoulder", () => {
  const mask = people([[40, 50], [70, 40], [150, 55]]);
  const cuts = headCuts(mask, 192, 108, [], 5);
  assert.equal(cuts.length, 3);
  // highest first, each cut holding its head
  for (const [i, [cx, top]] of ([[70, 40], [40, 50], [150, 55]] as const).entries()) {
    const cut = cuts[i];
    assert.ok(cut.x * 192 < cx && (cut.x + cut.width) * 192 > cx && cut.y * 108 < top && (cut.y + cut.height) * 108 > top + 14, JSON.stringify(cut));
    assert.ok(cut.x >= 0 && cut.y >= 0 && cut.x + cut.width <= 1.0001 && cut.y + cut.height <= 1.0001);
  }
  // a head whose face is already known is not looked at again, and the limit holds
  assert.equal(headCuts(mask, 192, 108, [face(70 / 192, 52 / 108)], 5).length, 2);
  assert.equal(headCuts(mask, 192, 108, [], 1).length, 1);
  assert.deepEqual(headCuts(new Uint8Array(192 * 108), 192, 108, [], 5), []);
  // a cable hanging above a head and a lamp floating over everyone are not heads
  for (let y = 5; y < 40; y++) mask[y * 192 + 70] = 255;
  for (let y = 5; y < 9; y++) for (let x = 110; x < 130; x++) mask[y * 192 + x] = 255;
  assert.deepEqual(headCuts(mask, 192, 108, [], 5), cuts);
});

test("points found on a cut land in the right place on the whole picture", () => {
  const back = fromCut(Float32Array.of(0, 0, 0.5, 1), { x: 0.25, y: 0.5, width: 0.5, height: 0.25 });
  assert.deepEqual(Array.from(back), [0.25, 0.5, 0.5, 0.75]);
});

test("a face missed for a moment in quick movement is carried across, one that has left is not", () => {
  const store = new GuideStore();
  const other = face(0.8, 0.4);
  store.add("clip", 0, [face(0.30, 0.4), other], null);
  store.add("clip", 0.067, [face(0.32, 0.4), other], null);
  store.add("clip", 0.133, [other], null);
  store.add("clip", 0.2, [face(0.36, 0.4), other], null);
  store.add("clip", 0.267, [face(0.38, 0.4), other], null);
  store.add("clip", 0.333, [other], null);
  store.add("clip", 0.4, [other], null);
  store.finish("clip");
  assert.equal(store.at("clip", 0.133)?.faces.length, 2, "filled in");
  assert.equal(store.at("clip", 0.4)?.faces.length, 1, "gone for good");
});

test("a hole in the person mask for one moment is closed, a person who moved is not smeared", () => {
  const store = new GuideStore();
  const at = (from: number) => new Uint8Array(10).map((_, i) => (i >= from && i < from + 3 ? 255 : 0));
  store.add("still", 0, [], at(2));
  store.add("still", 0.067, [], new Uint8Array(10));
  store.add("still", 0.133, [], at(2));
  store.finish("still");
  assert.deepEqual(store.at("still", 0.067)?.mask, at(2));
  store.add("moving", 0, [], at(0));
  store.add("moving", 0.067, [], at(3));
  store.add("moving", 0.133, [], at(6));
  store.finish("moving");
  assert.deepEqual(store.at("moving", 0.067)?.mask, at(3));
});
