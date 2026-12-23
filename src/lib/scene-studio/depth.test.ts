import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { drawMedia } from "./compose2d.ts";
import type { Drawable } from "./compose2d.ts";
import { DEPTH_MODEL } from "./depth-model.ts";
import { DepthStore, cameraAt, depthInputSize, depthRange, depthRequests, depthViewKey, pickDepth, softenDepth, toDepthMap, toDepthTensor, warpPixels, withoutDepth } from "./depth-plan.ts";
import type { DepthMap } from "./depth-plan.ts";
import { requestedDepth, storyDepth, withStoryDepth } from "./depth-request.ts";
import { depthClause, wholeStoryDepth } from "./depth-words.ts";
import { arrangePackage } from "./media-package.ts";
import { parseMediaScript } from "./media-script.ts";
import { DEPTH_MOVES } from "./media-types.ts";
import type { SceneDepth } from "./media-types.ts";
import { buildAiInstructions, buildCompactAiInstructions } from "./prompt.ts";
import { requestedLook } from "./restyle-words.ts";
import { drawAt, planSequence } from "./sequence-plan.ts";
import { validateScene } from "./validate.ts";

const SIZE = { width: 1280, height: 720 };
const MOVES = DEPTH_MOVES.filter((m) => m !== "none");

// ---- the camera ----------------------------------------------------------------------------------------------------

test("the camera never looks past the edge of the picture, whatever the move, strength or shape", () => {
  for (const move of MOVES) {
    for (const amount of [0, 0.5, 1]) {
      for (const aspect of [0.3, 0.5625, 1, 1.7778, 4]) {
        for (let step = 0; step <= 40; step++) {
          const c = cameraAt({ move, amount }, step / 40, aspect);
          for (const d of [-0.5, 0, 0.5]) {
            for (const edge of [-0.5, 0.5]) {
              const u = edge / c.over / (1 + c.zoom * d) + 0.5 - c.x * d;
              const v = edge / c.over / (1 + c.zoom * d) + 0.5 - c.y * d;
              assert.ok(u > -1e-9 && u < 1 + 1e-9 && v > -1e-9 && v < 1 + 1e-9, `${move} ${amount} ${aspect} ${step}: ${u}, ${v}`);
            }
          }
        }
      }
    }
  }
});

test("orbit comes back to where it began, sway and rise cross over, push keeps growing, and none stands still", () => {
  const orbit = (p: number) => cameraAt({ move: "orbit" }, p, 1.5);
  assert.ok(Math.abs(orbit(0).x - orbit(1).x) < 1e-12 && Math.abs(orbit(0).y - orbit(1).y) < 1e-12);
  assert.equal(cameraAt({ move: "sway" }, 0, 1).x, -cameraAt({ move: "sway" }, 1, 1).x);
  assert.equal(cameraAt({ move: "rise" }, 0, 1).y, -cameraAt({ move: "rise" }, 1, 1).y);
  assert.ok(cameraAt({ move: "push" }, 0.25, 1).zoom < cameraAt({ move: "push" }, 0.75, 1).zoom);
  assert.ok(cameraAt({ move: "sway", amount: 1 }, 1, 1).x > cameraAt({ move: "sway", amount: 0 }, 1, 1).x);
  assert.deepEqual(cameraAt({ move: "none" }, 0.5, 1), { x: 0, y: 0, zoom: 0, over: 1 });
  assert.equal(cameraAt({ move: "sway" }, Number.NaN, 0).x, cameraAt({ move: "sway" }, 0, 1).x);
});

test("the beat's own move wins over the file's and the story's, and none switches it off", () => {
  const push: SceneDepth = { move: "push" };
  const sway: SceneDepth = { move: "sway" };
  assert.equal(pickDepth(push, sway, undefined), push);
  assert.equal(pickDepth(undefined, sway, push), sway);
  assert.equal(pickDepth({ move: "none" }, sway, push), undefined);
  assert.equal(pickDepth(undefined, undefined, undefined), undefined);
});

// ---- the model's numbers -------------------------------------------------------------------------------------------

test("the model is given a small picture of the same shape, with sides it can take", () => {
  assert.deepEqual(depthInputSize(4000, 3000, 392, 14), { width: 392, height: 294 });
  assert.deepEqual(depthInputSize(3000, 4000, 392, 14), { width: 294, height: 392 });
  const panorama = depthInputSize(20000, 500, 392, 14);
  assert.deepEqual(panorama, { width: 392, height: 14 });
  assert.equal(DEPTH_MODEL.longSide % DEPTH_MODEL.multiple, 0);
  assert.equal(DEPTH_MODEL.lowLongSide % DEPTH_MODEL.multiple, 0);
  assert.match(DEPTH_MODEL.sha256, /^[0-9a-f]{64}$/);
  const tensor = toDepthTensor(new Uint8Array([255, 0, 51, 255, 0, 255, 102, 255]), 2, 1, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5]);
  assert.deepEqual([...tensor].map((v) => Math.round(v * 100) / 100), [1, -1, -1, 1, -0.6, -0.2]);
});

test("the raw depth is scaled by its middle 96 percent, so a few odd pixels do not flatten the rest", () => {
  const values = new Float32Array(1000).map((_, i) => i % 100);
  values[0] = -5000;
  values[1] = 5000;
  values[2] = Number.NaN;
  const range = depthRange(values);
  assert.ok(range.lo > -20 && range.lo < 10 && range.hi > 90 && range.hi < 120, JSON.stringify(range));
  const map = toDepthMap([range.lo, range.hi, (range.lo + range.hi) / 2, -5000, 5000, Number.NaN], range);
  assert.deepEqual([...map], [0, 255, 128, 0, 255, 128]);
  assert.deepEqual(depthRange([3, 3, 3]), { lo: 0, hi: 1 });
});

test("near things are widened a little and hard steps are softened", () => {
  const map = new Uint8Array(11 * 11);
  map[5 * 11 + 5] = 250;
  const soft = softenDepth(map, 11, 11);
  assert.ok(soft[5 * 11 + 5] > 60);
  assert.ok(soft[5 * 11 + 8] > 0 && soft[5 * 11 + 8] < soft[5 * 11 + 5]);
  assert.equal(soft[0], 0);
  assert.equal(softenDepth(new Uint8Array(12).fill(9), 4, 3).every((v) => v === 9), true);
});

// ---- what gets estimated -------------------------------------------------------------------------------------------

const beat = (kind: "image" | "video" | "card", file: string, start: number, end: number, inAt = 0, depth: SceneDepth | undefined = { move: "orbit" }) => ({ kind, media: { file }, depth, start, end, in: inAt });

test("each photo is estimated once, and clips every half second or so of what is shown", () => {
  const off = { ...beat("image", "off.jpg", 9, 12), depth: undefined };
  const requests = depthRequests([beat("image", "a.jpg", 0, 3), beat("image", "a.jpg", 3, 6), beat("video", "c.mp4", 6, 8, 1), beat("video", "c.mp4", 8, 9, 2.5), off, beat("card", "x", 12, 13)], 48);
  assert.deepEqual(requests.map((r) => r.file), ["a.jpg", "c.mp4"]);
  assert.deepEqual(requests[0].times, [0]);
  // 1..3 and 2.5..3.5 are one stretch
  assert.deepEqual(requests[1].times, [1, 1.5, 2, 2.5, 3, 3.5]);
});

test("a long clip is sampled more thinly, within the budget", () => {
  const [clip] = depthRequests([beat("video", "long.mp4", 0, 600)], 24);
  assert.ok(clip.times.length <= 25, String(clip.times.length));
  assert.equal(clip.times[0], 0);
  assert.equal(clip.times[clip.times.length - 1], 600);
});

test("a clip's depth is blended between the moments that were estimated", () => {
  const store = new DepthStore();
  store.add("c.mp4", 1, new Uint8Array([200, 200]), 2, 1);
  store.add("c.mp4", 0, new Uint8Array([0, 100]), 2, 1);
  assert.deepEqual([...store.at("c.mp4", 0.5)!.map], [100, 150]);
  assert.deepEqual([...store.at("c.mp4", -3)!.map], [0, 100]);
  assert.deepEqual([...store.at("c.mp4", 9)!.map], [200, 200]);
  assert.notEqual(store.at("c.mp4", 0.25)!.stamp, store.at("c.mp4", 0.75)!.stamp);
  assert.equal(store.at("other.mp4", 0), undefined);
  assert.ok(store.has("c.mp4") && !store.has("other.mp4"));
});

test("a picture without depth goes back to the ordinary zoom it gave up", () => {
  const beats = [
    { depth: { move: "orbit" } as SceneDepth, media: { file: "a.jpg" }, motion: "none", stillForDepth: true },
    { depth: { move: "push" } as SceneDepth, media: { file: "b.jpg" }, motion: "none" },
  ];
  const out = withoutDepth(beats, () => false);
  assert.deepEqual(out.map((b) => [b.depth, b.motion]), [[undefined, "zoomIn"], [undefined, "none"]]);
  assert.equal(withoutDepth(beats, () => true)[0], beats[0]);
});

// ---- the parallax --------------------------------------------------------------------------------------------------

/** A picture with a white column in the middle, and a depth map that makes that column near. */
function column(near: number, far: number): { src: Uint8ClampedArray; depth: DepthMap } {
  const src = new Uint8ClampedArray(100 * 4 * 4);
  const map = new Uint8Array(100 * 4);
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 100; x++) {
      const inside = x >= 40 && x < 60;
      src.set(inside ? [255, 255, 255, 255] : [0, 0, 0, 255], (y * 100 + x) * 4);
      map[y * 100 + x] = inside ? near : far;
    }
  }
  return { src, depth: { map, width: 100, height: 4, stamp: "t" } };
}
const middleOfWhite = (row: Uint8ClampedArray): number => {
  let sum = 0;
  let weight = 0;
  for (let x = 0; x < 100; x++) {
    sum += x * row[x * 4];
    weight += row[x * 4];
  }
  return sum / weight;
};

test("near things move with the camera, things at the middle depth stay put", () => {
  const out = new Uint8ClampedArray(100 * 4 * 4);
  const still = column(128, 128);
  warpPixels(still.src, 100, 4, still.depth, { x: 0.1, y: 0, zoom: 0, over: 1 }, out, 100, 4);
  assert.ok(Math.abs(middleOfWhite(out.slice(0, 400)) - 49.5) < 0.5);
  const near = column(255, 128);
  warpPixels(near.src, 100, 4, near.depth, { x: 0.1, y: 0, zoom: 0, over: 1 }, out, 100, 4);
  // half of a 10 percent shift between the nearest and the farthest
  assert.ok(middleOfWhite(out.slice(0, 400)) > 52, String(middleOfWhite(out.slice(0, 400))));
  warpPixels(near.src, 100, 4, near.depth, { x: -0.1, y: 0, zoom: 0, over: 1 }, out, 100, 4);
  assert.ok(middleOfWhite(out.slice(0, 400)) < 47);
});

test("a near thing moves as one piece, covers what is behind it, and leaves a seam of background", () => {
  const out = new Uint8ClampedArray(100 * 4 * 4);
  const shot = column(255, 0);
  const soft = { ...shot.depth, map: softenDepth(shot.depth.map, 100, 4) };
  // 20 percent between nearest and farthest: the near column (40..59) goes right by 10, the far background left by 10
  warpPixels(shot.src, 100, 4, soft, { x: 0.2, y: 0, zoom: 0, over: 1 }, out, 100, 4);
  const white = [...Array(100).keys()].filter((x) => out[x * 4] > 127);
  assert.equal(white[white.length - 1] - white[0] + 1, white.length, `one piece: ${white.join(",")}`);
  assert.ok(Math.abs(white[0] - 50) <= 2 && Math.abs(white[white.length - 1] - 69) <= 1, `${white[0]}..${white[white.length - 1]}`);
});

test("a camera that does not move gives the picture back exactly", () => {
  const { src, depth } = column(255, 0);
  const out = new Uint8ClampedArray(src.length);
  warpPixels(src, 100, 4, depth, { x: 0, y: 0, zoom: 0, over: 1 }, out, 100, 4);
  assert.deepEqual(out, src);
});

// ---- the words -----------------------------------------------------------------------------------------------------

test("short phrases name a move, and ordinary captions are left alone", () => {
  const yes: Array<[string, string]> = [
    ["2.5d", "orbit"],
    ["2.5 d effect", "orbit"],
    ["in 2.5d", "orbit"],
    ["3d photo", "orbit"],
    ["parallax with a slow push in", "push"],
    ["2.5d: rise", "rise"],
    ["2.5d side to side", "sway"],
    ["push in 2.5d", "push"],
    ["depth: sway", "sway"],
    ["depth: 2.5d", "orbit"],
    ["depth effect off", "none"],
    ["no 2.5d", "none"],
  ];
  for (const [text, move] of yes) assert.equal(depthClause(text), move, text);
  for (const text of ["depth", "sway", "orbit", "push in", "the depth of the sea", "our 2.5d house", "3d"]) assert.equal(depthClause(text), undefined, text);
});

test("a line can ask for every picture at once", () => {
  for (const line of ["All photos in 2.5d", "Make everything 2.5D", "Photos: parallax", "add 2.5d to all the photos", "Depth: orbit", "them in 2.5d"]) assert.equal(wholeStoryDepth(line), "orbit", line);
  assert.equal(wholeStoryDepth("All videos as parallax with a push in"), "push");
  for (const line of ["Photo 1: 2.5d", "All photos as cartoons", "everything we love"]) assert.equal(wholeStoryDepth(line), undefined, line);
});

test("the script reader puts the move on the story or on one beat", () => {
  assert.deepEqual(parseMediaScript("Depth: push in").sequence.depth, { move: "push" });
  assert.deepEqual(parseMediaScript("All photos in 2.5d").sequence.depth, { move: "orbit" });
  assert.deepEqual(parseMediaScript("Photo 2: 2.5d push in").beats[0], { media: "photo 2", depth: { move: "push" } });
  const both = parseMediaScript('Photo 1: "Home", 2.5d, pencil style').beats[0];
  assert.deepEqual([both.caption, both.depth, both.restyle], ["Home", { move: "orbit" }, { style: "pencil" }]);
  assert.equal(parseMediaScript("Photo 3: The depth").beats[0].depth, undefined);
});

test("ordinary words ask for 2.5D, and passing mentions and refusals do not", () => {
  const yes: Array<[string, string]> = [
    ["make my photos 2.5d", "orbit"],
    ["I want my pictures to have a parallax effect", "orbit"],
    ["turn these photos into 2.5d with a slow push in", "push"],
    ["2.5D please", "orbit"],
    ["animate my photos with 2.5d, side to side", "sway"],
    ["Make them 2.5d cartoons. No music.", "orbit"],
  ];
  for (const [text, move] of yes) assert.equal(requestedDepth(text), move, text);
  assert.equal(requestedDepth("no parallax"), "none");
  for (const text of ["don't use 2.5d", "a long talk I gave last year about how parallax lets sailors judge distance", 'Photo 1: "my first 2.5d game"', "make my photos 3d", "I love my photos"]) assert.equal(requestedDepth(text), undefined, text);
  assert.deepEqual(requestedLook("make them 2.5d cartoons"), { look: "cartoon" });
});

// ---- the scene -----------------------------------------------------------------------------------------------------

const media = [
  { id: "p1", file: "a.jpg", kind: "image" },
  { id: "p2", file: "b.jpg", kind: "image", depth: "sway" },
  { id: "v1", file: "clip.mp4", kind: "video" },
];
const scene = (sequence: object) => validateScene({ version: "1.1", settings: { duration: 1 }, media, sequence });

test("depth is read as a move, another word for one, true, or a move with a strength", () => {
  const r = scene({ depth: true, beats: [{ media: "p1", depth: { move: "Zoom", amount: 0.8 } }, { media: "v1", depth: "side to side" }, { media: "p2", depth: false }] });
  assert.ok(r.ok && r.scene, JSON.stringify(r.issues));
  assert.deepEqual(r.scene.sequence?.depth, { move: "orbit" });
  assert.deepEqual(r.scene.sequence?.beats[0].depth, { move: "push", amount: 0.8 });
  assert.deepEqual(r.scene.sequence?.beats[1].depth, { move: "sway" });
  assert.deepEqual(r.scene.sequence?.beats[2].depth, { move: "none" });
  assert.deepEqual(r.scene.media?.[1].depth, { move: "sway" });
  assert.equal(r.issues.filter((i) => i.path.includes("depth")).length, 0);
});

test("a depth that cannot be read is reported with the choices", () => {
  const bad = scene({ depth: "spin", beats: [{ media: "p1" }] });
  assert.ok(!bad.ok);
  assert.ok(bad.issues.some((i) => i.path === "$.sequence.depth" && i.code === "bad-choice" && i.fix.includes('"orbit"')), JSON.stringify(bad.issues));
  assert.ok(scene({ beats: [{ media: "p1", depth: 3 }] }).issues.some((i) => i.path === "$.sequence.beats[0].depth" && i.code === "wrong-type"));
  assert.ok(scene({ beats: [{ media: "p1", depth: { amount: 1 } }] }).issues.some((i) => i.code === "missing-field" && i.path.endsWith("depth.move")));
  assert.ok(scene({ beats: [{ media: "p1", depth: { move: "push", amount: 2 } }] }).issues.some((i) => i.code === "out-of-range"));
});

test("the timeline carries the move to the draw, holds off the automatic drift, and keeps an asked-for one", () => {
  const r = scene({ depth: "orbit", photoSeconds: 2, transition: "cut", beats: [{ media: "p1" }, { media: "p2" }, { media: "p1", motion: "panLeft" }, { media: "v1", duration: 2, depth: "none" }, { title: "The end" }] });
  assert.ok(r.ok && r.scene);
  const plan = planSequence({ sequence: r.scene.sequence, media: r.scene.media, sceneDuration: r.scene.settings.duration, files: ["a.jpg", "b.jpg", "clip.mp4"] });
  assert.deepEqual(plan.beats.map((b) => b.depth?.move), ["orbit", "sway", "orbit", undefined, undefined]);
  assert.deepEqual(plan.beats.slice(0, 3).map((b) => b.motion), ["none", "none", "panLeft"]);
  const first = drawAt(plan, plan.beats[0].start + 1, SIZE).draws[0];
  assert.equal(first.depth?.move, "orbit");
  assert.ok(Math.abs(first.progress! - 0.5) < 1e-9);
  assert.equal(drawAt(plan, plan.beats[3].start + 0.5, SIZE).draws[0].depth, undefined);
});

test("without depth, a story is planned exactly as before", () => {
  const r = scene({ photoSeconds: 2, beats: [{ media: "p1" }, { media: "p1" }] });
  assert.ok(r.ok && r.scene);
  const plan = planSequence({ sequence: r.scene.sequence, media: r.scene.media, sceneDuration: 1, files: ["a.jpg"] });
  assert.ok(plan.beats.every((b) => !("depth" in b) && !("stillForDepth" in b) && b.motion !== "none"));
});

test("the painter draws the moved copy, and the picture itself when there is none", () => {
  const drawn: unknown[] = [];
  const ctx = new Proxy({ drawImage: (source: unknown) => drawn.push(source) } as Record<string, unknown>, {
    get: (target, key: string) => target[key] ?? (() => undefined),
    set: () => true,
  });
  const plain = { width: 1280, height: 720, tag: "plain" } as unknown as Drawable;
  const moved = { width: 1280, height: 720, tag: "moved" } as unknown as Drawable;
  const depth: SceneDepth = { move: "sway" };
  const draw = { beat: 2, kind: "image" as const, key: "a.jpg", plane: "back" as const, fit: "cover" as const, opacity: 1, zoom: 1, panX: 0, panY: 0, slideX: 0, slideY: 0, focus: [0.5, 0.5] as [number, number], depth, progress: 0.5 };
  const images = new Map<string, Drawable>([["a.jpg", plain], [depthViewKey("a.jpg", depth, 2), moved]]);
  drawMedia(ctx as never, [draw], "back", SIZE, { images });
  assert.equal(drawn.pop(), moved);
  images.delete(depthViewKey("a.jpg", depth, 2));
  drawMedia(ctx as never, [draw], "back", SIZE, { images });
  assert.equal(drawn.pop(), plain);
});

test("arranging files writes the move asked for, the menu's choice winning", () => {
  const files = [{ name: "a.jpg" }, { name: "b.jpg" }];
  const words = arrangePackage({ files, prompt: "make my photos 2.5d with a push in" });
  assert.deepEqual((words.scene.sequence as { depth?: unknown }).depth, { move: "push" });
  assert.ok(words.notes.some((n) => n.startsWith("2.5D camera:")));
  assert.deepEqual(words.problems, []);
  const menu = arrangePackage({ files, prompt: "make my photos 2.5d with a push in", depth: "rise" });
  assert.deepEqual((menu.scene.sequence as { depth?: unknown }).depth, { move: "rise" });
  const perBeat = arrangePackage({ files, prompt: "Photo 1: 2.5d\nPhoto 2: hello" });
  assert.equal((perBeat.scene.sequence as { depth?: unknown }).depth, undefined);
  assert.ok(perBeat.notes.some((n) => n.startsWith("2.5D camera:")));
  const plain = arrangePackage({ files, prompt: "no 2.5d" });
  assert.equal((plain.scene.sequence as { depth?: unknown }).depth, undefined);
  assert.ok(!plain.notes.some((n) => n.startsWith("2.5D camera:")));
  assert.ok(validateScene(words.scene).ok);
});

test("the + menu reads and writes the story's move, keeping its strength", () => {
  const text = JSON.stringify({ sequence: { depth: { move: "parallax", amount: 0.9 }, beats: [] } });
  assert.equal(storyDepth(text), "orbit");
  assert.deepEqual(JSON.parse(withStoryDepth(text, "push")!).sequence.depth, { move: "push", amount: 0.9 });
  assert.equal(JSON.parse(withStoryDepth(text, "")!).sequence.depth, undefined);
  assert.equal(storyDepth('{"sequence":{}}'), "");
  assert.equal(storyDepth('{"sequence":{"depth":true}}'), "orbit");
  assert.equal(storyDepth("make it 2.5d"), null);
  assert.equal(withStoryDepth('{"objects":[]}', "push"), null);
});

test("the JSON schema, the validator's names and the instructions agree on depth", () => {
  const schema = JSON.parse(readFileSync(new URL("../../../apps/shared/scene-studio/scene-v1.schema.json", import.meta.url), "utf8"));
  assert.deepEqual(schema.$defs.depthMove.enum, [...DEPTH_MOVES]);
  for (const node of [schema.properties.media.items.properties, schema.properties.sequence.properties, schema.properties.sequence.properties.beats.items.oneOf[0].properties]) assert.deepEqual(node.depth, { $ref: "#/$defs/depth" });
  for (const text of [buildAiInstructions(), buildCompactAiInstructions()]) {
    assert.ok(text.includes('"depth"'));
    for (const name of MOVES) assert.ok(text.includes(`"${name}"`), name);
  }
});
