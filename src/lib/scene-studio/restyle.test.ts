import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { PAPER_PRESETS } from "./constants.ts";
import { drawMedia } from "./compose2d.ts";
import type { Drawable } from "./compose2d.ts";
import { arrangePackage } from "./media-package.ts";
import { parseMediaScript } from "./media-script.ts";
import { RESTYLE_NAMES } from "./media-types.ts";
import type { RestyleName, SceneRestyle } from "./media-types.ts";
import { buildAiInstructions, buildCompactAiInstructions } from "./prompt.ts";
import { restylePixels, smoothPass } from "./restyle-cpu.ts";
import { MAX_SMOOTH_RADIUS, pickRestyle, planRestyle, restyleKey, restyleStamp, restyleUniforms } from "./restyle-plan.ts";
import type { RestyleUniforms } from "./restyle-plan.ts";
import { requestedLook, storyLook, withStoryLook } from "./restyle-words.ts";
import * as shaders from "./restyle-shader.ts";
import { drawAt, planSequence } from "./sequence-plan.ts";
import { validateScene } from "./validate.ts";

type Styled = SceneRestyle & { style: Exclude<RestyleName, "none"> };
const STYLES = RESTYLE_NAMES.filter((n): n is Exclude<RestyleName, "none"> => n !== "none");
const SIZE = { width: 1280, height: 720 };

/** An RGBA picture from a function of the pixel. */
function picture(w: number, h: number, at: (x: number, y: number) => [number, number, number]): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b] = at(x, y);
      out.set([r, g, b, 255], (y * w + x) * 4);
    }
  }
  return out;
}
const pixelAt = (data: Uint8ClampedArray, w: number, x: number, y: number): number[] => [...data.slice((y * w + x) * 4, (y * w + x) * 4 + 3)];
const uniformsFor = (r: Styled, w: number, h: number): RestyleUniforms => restyleUniforms(planRestyle(r, { width: w, height: h }), { width: w, height: h }, 0, 1);
/** The same numbers with the random parts (paper grain, wobble) switched off, so pixels can be checked exactly. */
const steady = (u: RestyleUniforms): RestyleUniforms => ({ ...u, grain: 0, wobble: [0, 0] });

test("every style has a plan, and tunes change it", () => {
  for (const style of STYLES) {
    const plan = planRestyle({ style }, SIZE);
    assert.ok(plan.smoothRadius >= 0 && plan.smoothRadius <= MAX_SMOOTH_RADIUS, style);
    assert.ok(plan.edge.high > plan.edge.low, `${style}: edge range`);
    assert.ok(plan.edge.stepPx >= 1, style);
  }
  assert.equal(planRestyle({ style: "cartoon", lines: 0 }, SIZE).edge.amount, 0);
  assert.ok(planRestyle({ style: "cartoon", lines: 1 }, SIZE).edge.low < planRestyle({ style: "cartoon", lines: 0.2 }, SIZE).edge.low, "more lines means a lower threshold");
  assert.equal(planRestyle({ style: "cartoon", detail: 1 }, SIZE).smoothRadius, 0);
  assert.ok(planRestyle({ style: "cartoon", detail: 0 }, SIZE).smoothRadius > planRestyle({ style: "cartoon", detail: 0.8 }, SIZE).smoothRadius);
  assert.equal(planRestyle({ style: "pencil" }, SIZE).paperColour, "#f2e8cf");
  assert.equal(planRestyle({ style: "pencil", paper: "kraft" }, SIZE).paperColour, "#c8a97e");
  assert.equal(planRestyle({ style: "cartoon" }, SIZE).paperGrain, 0);
  assert.equal(planRestyle({ style: "cartoon", wobble: 0.5 }, SIZE).wobble.onTwos, true);
  // the same picture at twice the size has lines twice as thick (never under one pixel)
  assert.ok(planRestyle({ style: "ink" }, { width: 2560, height: 1440 }).edge.stepPx > planRestyle({ style: "ink" }, SIZE).edge.stepPx);
});

test("a low setting uses a smaller window and leaves out hatching and dots, and says so", () => {
  const pencil = planRestyle({ style: "pencil" }, SIZE, "low");
  assert.equal(pencil.hatch.strength, 0);
  assert.ok(pencil.smoothRadius <= 1);
  assert.equal(pencil.notes.length, 1);
  const comic = planRestyle({ style: "comic" }, SIZE, "low");
  assert.equal(comic.halftone.strength, 0);
  assert.equal(comic.notes.length, 1);
  assert.equal(planRestyle({ style: "pencil" }, SIZE, "medium").notes.length, 0);
});

test("the beat wins over the file, the file over the sequence, and none switches a default off", () => {
  const seq: SceneRestyle = { style: "pencil" };
  const file: SceneRestyle = { style: "ink" };
  const beat: SceneRestyle = { style: "comic" };
  assert.equal(pickRestyle(beat, file, seq)?.style, "comic");
  assert.equal(pickRestyle(undefined, file, seq)?.style, "ink");
  assert.equal(pickRestyle(undefined, undefined, seq)?.style, "pencil");
  assert.equal(pickRestyle({ style: "none" }, file, seq), undefined);
  assert.equal(pickRestyle(undefined, undefined, undefined), undefined);
});

test("redraw keys and stamps: tunes make another copy; a still picture is drawn once, a shaky one on twos", () => {
  assert.notEqual(restyleKey("a.jpg", { style: "pencil" }), restyleKey("a.jpg", { style: "pencil", lines: 0.2 }));
  assert.notEqual(restyleKey("a.jpg", { style: "pencil" }), restyleKey("b.jpg", { style: "pencil" }));
  assert.notEqual(restyleKey("a.jpg", { style: "pencil" }), "a.jpg");
  const still = planRestyle({ style: "cartoon" }, SIZE);
  assert.equal(restyleStamp(still, 1, 0, 7), restyleStamp(still, 1, 99, 7));
  assert.notEqual(restyleStamp(still, 1, 0, 7), restyleStamp(still, 2, 0, 7), "another picture or clip frame");
  const shaky = planRestyle({ style: "pencil" }, SIZE);
  assert.equal(restyleStamp(shaky, 1, 0, 7), restyleStamp(shaky, 1, 1, 7), "held for two frames");
  assert.notEqual(restyleStamp(shaky, 1, 1, 7), restyleStamp(shaky, 1, 2, 7), "then drawn again");
});

test("smoothing takes out noise in flat areas and keeps a hard edge hard", () => {
  const w = 40;
  const h = 24;
  // two flat halves with a checkered ripple on top
  const noisy = picture(w, h, (x, y) => {
    const v = (x < w / 2 ? 60 : 200) + ((x + y) % 2 === 0 ? 12 : -12);
    return [v, v, v];
  });
  const out = smoothPass(noisy, w, h, 2);
  const value = (x: number, y: number) => out[(y * w + x) * 3] * 255;
  assert.ok(Math.abs(value(8, 12) - 60) < 4 && Math.abs(value(32, 12) - 200) < 4, `${value(8, 12)} ${value(32, 12)}`);
  assert.ok(value(19, 12) < 90 && value(20, 12) > 170, `edge ${value(19, 12)} ${value(20, 12)}`);
  const copy = smoothPass(noisy, w, h, 0);
  assert.equal(Math.round(copy[0] * 255), noisy[0]);
});

test("line: a flat picture becomes plain paper, a boundary becomes a dark line", () => {
  const w = 48;
  const h = 48;
  const flat = picture(w, h, () => [130, 90, 70]);
  const u = steady(uniformsFor({ style: "line", paper: "none" }, w, h));
  const blank = restylePixels(flat, w, h, u);
  assert.deepEqual(pixelAt(blank, w, 24, 24), [255, 255, 255]);
  const half = picture(w, h, (x) => (x < w / 2 ? [30, 30, 30] : [230, 230, 230]));
  const drawn = restylePixels(half, w, h, u);
  // the stroke lies along the dark side of the boundary
  const across = [21, 22, 23, 24].map((x) => pixelAt(drawn, w, x, 24)[0]);
  assert.ok(Math.min(...across) < 80, `line at the boundary ${across}`);
  assert.deepEqual(pixelAt(drawn, w, 6, 24), [255, 255, 255]);
  assert.deepEqual(pixelAt(drawn, w, 42, 24), [255, 255, 255]);
});

test("ink is solid, then pen strokes, then paper; cartoon steps the light into bands; pencil is darker where the picture is", () => {
  const w = 64;
  const h = 16;
  const ramp = picture(w, h, (x) => {
    const v = Math.round((x / (w - 1)) * 255);
    return [v, v, v];
  });
  const ink = restylePixels(ramp, w, h, steady(uniformsFor({ style: "ink", paper: "none", lines: 0, detail: 1 }, w, h)));
  const column = (d: Uint8ClampedArray, x: number) => Array.from({ length: h }, (_, y) => pixelAt(d, w, x, y)[0]);
  const xs = (from: number, to: number, d: Uint8ClampedArray) => Array.from({ length: to - from }, (_, i) => column(d, from + i)).flat();
  assert.ok(xs(0, 10, ink).every((v) => v === 8), "the darkest part is solid ink");
  assert.ok(xs(34, 64, ink).every((v) => v === 255), "the light part is bare paper");
  const half = xs(15, 24, ink);
  assert.ok(half.some((v) => v < 60) && half.some((v) => v > 200), "the half-dark is shaded with strokes");
  // without hatching (a low setting) it is plain black and white
  const low = restylePixels(ramp, w, h, steady(restyleUniforms(planRestyle({ style: "ink", paper: "none", lines: 0, detail: 1 }, { width: w, height: h }, "low"), { width: w, height: h }, 0, 1)));
  const lowRow = column(low, 0).concat(Array.from({ length: w }, (_, x) => pixelAt(low, w, x, 8)[0]));
  assert.ok(lowRow.filter((v) => v === 8 || v === 255).length / lowRow.length > 0.85, `two tones: ${lowRow}`);

  const cartoon = restylePixels(ramp, w, h, steady(uniformsFor({ style: "cartoon", lines: 0, detail: 1 }, w, h)));
  const row = Array.from({ length: w }, (_, x) => pixelAt(cartoon, w, x, 8)[0]);
  const times = new Map<number, number>();
  for (const v of row) times.set(v, (times.get(v) ?? 0) + 1);
  const steps = [...times.values()].filter((n) => n >= 5);
  assert.ok(steps.length >= 3 && steps.length <= 6, `a few flat steps: ${row}`);
  assert.ok(steps.reduce((a, b) => a + b, 0) / w > 0.6, `most of the ramp sits on a step: ${row}`);

  const pencil = restylePixels(ramp, w, h, steady(uniformsFor({ style: "pencil", paper: "none", lines: 0, detail: 1 }, w, h)));
  const mean = (from: number, to: number) => {
    let sum = 0;
    for (let y = 0; y < h; y++) for (let x = from; x < to; x++) sum += pixelAt(pencil, w, x, y)[0];
    return sum / ((to - from) * h);
  };
  assert.ok(mean(0, 16) < mean(24, 40) && mean(24, 40) < mean(48, 64), `${mean(0, 16)} ${mean(24, 40)} ${mean(48, 64)}`);
});

test("gentle shading is left without rings or lines", () => {
  const w = 96;
  const h = 96;
  const ball = picture(w, h, (x, y) => {
    const v = Math.round(200 - Math.hypot(x - 48, y - 48) * 1.1);
    return [v, v, v];
  });
  for (const style of ["cartoon", "anime", "line"] as const) {
    const out = restylePixels(ball, w, h, steady(uniformsFor({ style, paper: "none" }, w, h)));
    let worst = 0;
    for (let y = 8; y < h - 8; y++) for (let x = 8; x < w - 9; x++) worst = Math.max(worst, Math.abs(out[(y * w + x) * 4] - out[(y * w + x + 1) * 4]));
    assert.ok(worst <= 14, `${style}: a step of ${worst} between neighbours`);
  }
});

test("brown skin of every depth stays brown in the colour looks", () => {
  const w = 32;
  const h = 32;
  for (const skin of [[58, 36, 28], [104, 66, 48], [168, 116, 88], [226, 184, 158]] as Array<[number, number, number]>) {
    for (const style of ["cartoon", "anime", "flat", "comic"] as const) {
      const out = restylePixels(picture(w, h, () => skin), w, h, steady(uniformsFor({ style, lines: 0 }, w, h)));
      const [r, g, b] = pixelAt(out, w, 17, 17);
      assert.ok(r > g && g >= b - 6, `${style} ${skin}: ${r},${g},${b}`);
      assert.ok(Math.abs(r - skin[0]) < 48, `${style} ${skin}: ${r},${g},${b} is not much lighter or darker`);
    }
  }
});

test("burned-in captions are kept as they were, a plain black and white edge is not", () => {
  const w = 96;
  const h = 96;
  // white letter strokes with dark outlines on a mid ground, against one straight edge
  const letters = picture(w, h, (x, y) => (y < 30 || y >= 66 ? [120, 120, 120] : x % 8 < 4 ? [250, 250, 250] : [15, 15, 15]));
  const edge = picture(w, h, (x) => (x < w / 2 ? [15, 15, 15] : [250, 250, 250]));
  // the reach of the caption finder as on a full-height picture
  const u = { ...steady(uniformsFor({ style: "line", paper: "kraft" }, w, h)), scale: 1 };
  const kept = restylePixels(letters, w, h, u);
  for (const x of [41, 45, 49, 53]) assert.ok(Math.abs(kept[(48 * w + x) * 4] - letters[(48 * w + x) * 4]) < 30, `letters at ${x}: ${pixelAt(kept, w, x, 48)}`);
  const drawn = restylePixels(edge, w, h, u);
  assert.notDeepEqual(pixelAt(drawn, w, 49, 48), [250, 250, 250], "the light side is paper, not the photo");
});

test("a subtitle without an outline, over a mid ground, stays readable", () => {
  const w = 96;
  const h = 96;
  // thin white strokes straight on a sand colour, as in a subtitle that has only a soft shadow
  const letters = picture(w, h, (x, y) => (y >= 30 && y < 66 && x >= 20 && x < 76 && x % 10 < 4 ? [246, 244, 240] : [176, 140, 108]));
  const u = { ...steady(uniformsFor({ style: "line", paper: "kraft" }, w, h)), scale: 1 };
  const out = restylePixels(letters, w, h, u);
  assert.ok(out[(48 * w + 41) * 4] > 225, `the stroke stays white: ${pixelAt(out, w, 41, 48)}`);
  // the ground right beside a stroke is darkened, the same ground away from the lettering is not
  assert.ok(out[(48 * w + 44) * 4] < out[(8 * w + 44) * 4] - 40, `ring ${pixelAt(out, w, 44, 48)} against ${pixelAt(out, w, 44, 8)}`);
});

test("comic prints dots in the shadows and none in the light", () => {
  const w = 60;
  const h = 60;
  const u = steady(uniformsFor({ style: "comic", lines: 0 }, w, h));
  const dark = restylePixels(picture(w, h, () => [70, 70, 70]), w, h, u);
  const light = restylePixels(picture(w, h, () => [220, 220, 220]), w, h, u);
  const count = (d: Uint8ClampedArray) => new Set(Array.from({ length: w * h }, (_, i) => d[i * 4])).size;
  assert.ok(count(dark) > 1, "the shadow has dots");
  assert.equal(count(light), 1, "the light is plain");
});

test("the same picture and frame always redraw the same", () => {
  const w = 32;
  const h = 32;
  const src = picture(w, h, (x, y) => [x * 8, y * 8, (x + y) * 4]);
  const u = uniformsFor({ style: "pencil" }, w, h);
  assert.deepEqual(restylePixels(src, w, h, u), restylePixels(src, w, h, u));
});

test("the shaders declare every uniform the renderer sets and run on WebGL 1 (no version line)", () => {
  const passes = Object.entries(shaders)
    .filter(([name]) => name.endsWith("_SHADER") && name !== "RESTYLE_VERTEX_SHADER")
    .map(([name, text]) => [String(text), (shaders as Record<string, unknown>)[name.replace("_SHADER", "_UNIFORMS")] as readonly string[]] as const);
  assert.equal(passes.length, 14);
  for (const [text, uniforms] of passes) {
    for (const name of uniforms) assert.ok(`${shaders.RESTYLE_VERTEX_SHADER}${text}`.includes(name), name);
    assert.ok(!text.includes("#version"));
    assert.equal(text.split("{").length, text.split("}").length, "balanced braces");
  }
});

// ---- the scene format ----------------------------------------------------------------------------------------------

const media = [
  { id: "p1", file: "a.jpg", kind: "image", restyle: "ink" },
  { id: "v1", file: "clip.mp4", kind: "video" },
];
const scene = (sequence: object, entries: object[] = media) => validateScene({ version: "1.1", settings: { duration: 1 }, media: entries, sequence });

test("restyle is read as a name, another word for one, or a name with tunes", () => {
  const r = scene({ restyle: "Sketch", beats: [{ media: "p1", restyle: { style: "comic", lines: 0.7, detail: 0.2, wobble: 0, paper: "cream" } }, { media: "v1", restyle: "1d" }] });
  assert.ok(r.ok && r.scene, JSON.stringify(r.issues));
  assert.deepEqual(r.scene.sequence?.restyle, { style: "pencil" });
  assert.deepEqual(r.scene.sequence?.beats[0].restyle, { style: "comic", lines: 0.7, detail: 0.2, wobble: 0, paper: "cream" });
  assert.deepEqual(r.scene.sequence?.beats[1].restyle, { style: "line" });
  assert.deepEqual(r.scene.media?.[0].restyle, { style: "ink" });
  assert.equal(r.issues.filter((i) => i.path.includes("restyle")).length, 0);
});

test("a restyle that cannot be read is reported with the choices, and unknown tunes are ignored", () => {
  const bad = scene({ restyle: "claymation", beats: [{ media: "p1" }] });
  assert.ok(!bad.ok);
  assert.ok(bad.issues.some((i) => i.path === "$.sequence.restyle" && i.code === "bad-choice" && i.fix.includes('"pencil"')), JSON.stringify(bad.issues));
  assert.ok(scene({ beats: [{ media: "p1", restyle: 3 }] }).issues.some((i) => i.path === "$.sequence.beats[0].restyle" && i.code === "wrong-type"));
  assert.ok(scene({ beats: [{ media: "p1", restyle: { lines: 1 } }] }).issues.some((i) => i.code === "missing-field" && i.path.endsWith("restyle.style")));
  assert.ok(scene({ beats: [{ media: "p1", restyle: { style: "ink", lines: 3 } }] }).issues.some((i) => i.code === "out-of-range"));
  const extra = scene({ beats: [{ media: "p1", restyle: { style: "ink", glow: 1 } }] });
  assert.ok(extra.ok && extra.issues.some((i) => i.code === "unknown-field" && i.path.endsWith("restyle.glow")), JSON.stringify(extra.issues));
});

test("the timeline carries each beat's restyle to the picture it draws, and never to a title card", () => {
  const r = scene({ restyle: "pencil", photoSeconds: 2, transition: "cut", beats: [{ media: "p1" }, { media: "v1", duration: 2 }, { media: "v1", duration: 2, restyle: "none" }, { title: "The end" }] });
  assert.ok(r.ok && r.scene);
  const plan = planSequence({ sequence: r.scene.sequence, media: r.scene.media, sceneDuration: r.scene.settings.duration, files: ["a.jpg", "clip.mp4"] });
  assert.deepEqual(plan.beats.map((b) => b.restyle?.style), ["ink", "pencil", undefined, undefined]);
  const draw = drawAt(plan, plan.beats[0].start + 0.5, SIZE).draws[0];
  assert.equal(draw.restyle?.style, "ink");
  assert.equal(drawAt(plan, plan.beats[2].start + 0.5, SIZE).draws[0].restyle, undefined);
});

test("the painter draws the redrawn copy, and the picture itself when there is no copy", () => {
  const drawn: unknown[] = [];
  const ctx = new Proxy({ drawImage: (source: unknown) => drawn.push(source) } as Record<string, unknown>, {
    get: (target, key: string) => target[key] ?? (() => undefined),
    set: () => true,
  });
  const plain = { width: 1280, height: 720, tag: "plain" } as unknown as Drawable;
  const redrawn = { width: 1280, height: 720, tag: "redrawn" } as unknown as Drawable;
  const restyle: SceneRestyle = { style: "pencil" };
  const draw = { beat: 0, kind: "image" as const, key: "a.jpg", plane: "back" as const, fit: "cover" as const, opacity: 1, zoom: 1, panX: 0, panY: 0, slideX: 0, slideY: 0, focus: [0.5, 0.5] as [number, number], restyle };
  const images = new Map<string, Drawable>([["a.jpg", plain], [restyleKey("a.jpg", restyle), redrawn]]);
  drawMedia(ctx as never, [draw], "back", SIZE, { images });
  assert.equal(drawn.pop(), redrawn);
  images.delete(restyleKey("a.jpg", restyle));
  drawMedia(ctx as never, [draw], "back", SIZE, { images });
  assert.equal(drawn.pop(), plain);
});

test("the JSON schema, the validator's names and the instructions agree", () => {
  const schema = JSON.parse(readFileSync(new URL("../../../apps/shared/scene-studio/scene-v1.schema.json", import.meta.url), "utf8"));
  assert.deepEqual(schema.$defs.restyleName.enum, [...RESTYLE_NAMES]);
  assert.deepEqual(schema.$defs.restyle.oneOf[1].properties.paper.enum, [...PAPER_PRESETS]);
  for (const node of [schema.properties.media.items.properties, schema.properties.sequence.properties, schema.properties.sequence.properties.beats.items.oneOf[0].properties]) assert.deepEqual(node.restyle, { $ref: "#/$defs/restyle" });
  for (const text of [buildAiInstructions(), buildCompactAiInstructions()]) {
    assert.ok(text.includes('"restyle"'));
    for (const name of STYLES) assert.ok(text.includes(`"${name}"`), name);
  }
});

test("a plain-words script can ask for a drawn look, and ordinary captions are left alone", () => {
  assert.deepEqual(parseMediaScript("Style: pencil").sequence.restyle, { style: "pencil" });
  assert.deepEqual(parseMediaScript("All photos as cartoons").sequence.restyle, { style: "cartoon" });
  assert.deepEqual(parseMediaScript("Video 1 comic style, muted").beats[0], { media: "video 1", restyle: { style: "comic" }, volume: 0 });
  assert.deepEqual(parseMediaScript('Photo 1: "First day", as a pencil drawing').beats[0].restyle, { style: "pencil" });
  for (const beat of parseMediaScript("Photos 3 to 5 as pencil drawings").beats) assert.deepEqual(beat.restyle, { style: "pencil" });
  assert.deepEqual(parseMediaScript("Photo 1: hi, as cartoons").beats[0], { media: "photo 1", caption: "hi", restyle: { style: "cartoon" } });
  for (const line of ["Photo 2: The last line", 'Photo 3: "Ink on my fingers"', "Photo 5: look at me"]) assert.equal(parseMediaScript(line).beats[0].restyle, undefined, line);
});

test("a look asked for in ordinary words is understood", () => {
  const asks: Array<[string, RestyleName]> = [
    ["make my photos pencil drawings", "pencil"],
    ["turn this video into a cartoon", "cartoon"],
    ["swap my video to animation", "cartoon"],
    ["create an anime version of these photos", "anime"],
    ["I want my pictures to look like comic books", "comic"],
    ["make an ink drawing from my photos", "ink"],
    ["change everything to line art", "line"],
    ["make it 2d", "flat"],
    ["in comic style", "comic"],
    ["as a sketch", "pencil"],
    ["No music, make them cartoons.", "cartoon"],
    ["swap to anime", "anime"],
    ["Swap to anime please bro", "anime"],
    ["change it into an anime character", "anime"],
    ["turn this to watercolour", "watercolour"],
    ["switch to oil painting", "oil"],
    ["convert all of them to pop art", "popart"],
    ["make it pixel art", "pixel"],
    ["use neon", "neon"],
    ["I want a chalkboard look", "chalk"],
    ["swap to cartoon", "cartoon"],
    ["anime", "anime"],
    ["restyle to sketch", "pencil"],
  ];
  for (const [text, look] of asks) assert.deepEqual(requestedLook(text), { look }, text);
});

test("captions, beat lines, refusals and passing mentions are not read as a look", () => {
  const not = [
    "don't make my photos cartoons",
    "no cartoon effects",
    "animate my photos",
    "make an animation of my photos",
    "I drew cartoons at school",
    "The last line of our story",
    'Photo 1: "make them cartoons"',
    "Video 1 comic style",
    "Title: A pencil and a dream",
    "Ink on my fingers",
    "we lived in a flat",
    "make my photos 3 seconds each",
    "a story about my cartoon drawing class and the friends we made there",
    "don't swap to anime",
    "we painted the house",
    "our trip to the neon city",
    "I want ink on my fingers",
    "swap to the new house",
    "make anime night with my friends",
  ];
  for (const text of not) assert.deepEqual(requestedLook(text), {}, text);
});

test("3D is reported as not possible yet, and 2.5D is a camera move rather than a look", () => {
  assert.deepEqual(requestedLook("turn my photos into 3d"), { notYet: "3D" });
  assert.deepEqual(requestedLook("make my video 2.5d"), {});
  assert.deepEqual(requestedLook("2.5d cartoon"), { look: "cartoon" });
  assert.deepEqual(requestedLook("turn these into 3d animation"), { notYet: "3D" });
});

test("the arranger applies a look from the words or the menu, and the menu wins", () => {
  const files = [
    { name: "a.jpg", info: { kind: "image" as const, bytes: 10, width: 800, height: 600 } },
    { name: "b.jpg", info: { kind: "image" as const, bytes: 10, width: 800, height: 600 } },
  ];
  const look = (a: ReturnType<typeof arrangePackage>) => storyLook(a.sceneText);
  const worded = arrangePackage({ files, prompt: "make my photos pencil drawings" });
  assert.equal(look(worded), "pencil");
  assert.ok(worded.notes.some((n) => n.startsWith("Drawn look: pencil")));
  assert.ok(!worded.notes.some((n) => n.includes("not used as instructions")), "the wish was used");
  assert.equal(look(arrangePackage({ files, prompt: "make my photos pencil drawings", look: "comic" })), "comic");
  assert.equal(look(arrangePackage({ files, prompt: "Style: ink\nmake my photos cartoons" })), "ink", "the exact line beats the loose words");
  assert.equal(look(arrangePackage({ files })), "");
  const threeD = arrangePackage({ files, prompt: "turn my photos into 3d" });
  assert.equal(look(threeD), "");
  assert.ok(threeD.problems.some((n) => n.startsWith("3D is not possible")), "shown to the person, not only listed in the details");
  assert.equal(validateScene(JSON.parse(worded.sceneText)).ok, true);
});

test("the menu changes a story already written as JSON and keeps its tunes", () => {
  const story = JSON.stringify({ version: "1.1", sequence: { beats: [{ media: "a" }], restyle: { style: "pencil", paper: "kraft" } } });
  assert.equal(storyLook(story), "pencil");
  const comic = withStoryLook(story, "comic") as string;
  assert.deepEqual(JSON.parse(comic).sequence.restyle, { style: "comic", paper: "kraft" });
  assert.equal(JSON.parse(withStoryLook(story, "") as string).sequence.restyle, undefined);
  assert.equal(storyLook(JSON.stringify({ sequence: { beats: [], restyle: "sketch" } })), "pencil");
  assert.equal(storyLook(JSON.stringify({ scene: { sequence: { beats: [] } } })), "");
  for (const text of ["make them cartoons", JSON.stringify({ objects: [] }), "{ not json"]) {
    assert.equal(storyLook(text), null, text);
    assert.equal(withStoryLook(text, "ink"), null, text);
  }
});
