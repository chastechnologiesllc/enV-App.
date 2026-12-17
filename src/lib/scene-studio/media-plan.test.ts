import assert from "node:assert/strict";
import test from "node:test";
import { mediaPlacement } from "./compose2d.ts";
import { naturalCompare, resolveMediaRef, sceneUsesMedia } from "./media-refs.ts";
import { drawAt, duckEnvelope, effectiveMedia, mixClipInto, planSequence, withMusic, withSequence } from "./sequence-plan.ts";
import { parseScene } from "./validate.ts";
import type { SceneMedia } from "./media-types.ts";

const media: SceneMedia[] = [
  { id: "p1", file: "IMG_2.jpg", kind: "image" },
  { id: "p2", file: "IMG_10.jpg", kind: "image" },
  { id: "p3", file: "first day.png", kind: "image" },
  { id: "v1", file: "clip.mp4", kind: "video" },
  { id: "m1", file: "song.mp3", kind: "music" },
  { id: "r1", file: "voice-note.m4a", kind: "voice" },
];

const ref = (text: string): string => {
  const r = resolveMediaRef(text, media);
  return r.ok ? r.media.id : "!" + r.reason;
};

test("a reference finds the right file by id, name, order words or part of a name", () => {
  assert.equal(ref("p2"), "p2");
  assert.equal(ref("IMG_10.jpg"), "p2");
  assert.equal(ref("img_10"), "p2");
  assert.equal(ref("photo 3"), "p3");
  assert.equal(ref("the third picture"), "p3");
  assert.equal(ref("last photo"), "p3");
  assert.equal(ref("video"), "v1", "the only clip");
  assert.equal(ref("music"), "m1");
  assert.equal(ref("voice 1"), "r1");
  assert.equal(ref("first day"), "p3");
  assert.equal(ref("1st photo"), "p1");
});

test("a reference that cannot be settled says why and suggests what was meant", () => {
  const none = resolveMediaRef("photo 9", media);
  assert.equal(none.ok, false);
  if (!none.ok) {
    assert.match(none.reason, /beyond the 3 image files/);
    assert.ok(none.suggestions.length > 0);
  }
  const many = resolveMediaRef("photo", media);
  assert.equal(many.ok, false, "three photos, none named");
  const nothing = resolveMediaRef("sound 1", media.filter((m) => m.kind === "image"));
  assert.equal(nothing.ok, false);
  const typo = resolveMediaRef("IMG_11.jpg", media);
  assert.equal(typo.ok, false);
  if (!typo.ok) assert.ok(typo.suggestions.includes("p2"), typo.suggestions.join(","));
});

test("names sort the way a person counts", () => {
  const names = ["IMG_10.jpg", "img_2.jpg", "IMG_1.jpg", "b/IMG_1.jpg", "a/IMG_9.jpg", "a/IMG_10.jpg"];
  assert.deepEqual([...names].sort(naturalCompare), ["IMG_1.jpg", "img_2.jpg", "IMG_10.jpg", "a/IMG_9.jpg", "a/IMG_10.jpg", "b/IMG_1.jpg"].sort(naturalCompare));
  assert.ok(naturalCompare("IMG_2.jpg", "IMG_10.jpg") < 0);
  assert.ok(naturalCompare("IMG_10.jpg", "IMG_2.jpg") > 0);
  assert.equal(naturalCompare("a.jpg", "a.jpg"), 0);
});

test("uploads the scene did not list join its media list, in counting order, with ids that do not clash", () => {
  const list = effectiveMedia([{ id: "p1", file: "keep.jpg", kind: "image" }], ["IMG_10.jpg", "IMG_2.jpg", "keep.jpg", "notes.txt", "song.mp3"]);
  assert.deepEqual(list.map((m) => [m.id, m.file]), [["p1", "keep.jpg"], ["p2", "IMG_2.jpg"], ["p3", "IMG_10.jpg"], ["m1", "song.mp3"]]);
});

const sceneOf = (sequence: unknown, extra: Record<string, unknown> = {}) => {
  const r = parseScene(JSON.stringify({ version: "1.1", settings: { width: 720, height: 1280, duration: 1 }, sequence, ...extra }));
  assert.ok(r.scene, JSON.stringify(r.issues));
  return r.scene;
};

const files = ["a.jpg", "b.jpg", "c.jpg", "clip.mp4", "song.mp3", "ding.wav"];

test("beats follow each other and the plan is exactly as long as the beats say", () => {
  const scene = sceneOf({ photoSeconds: 3, transitionTime: 0.5, beats: [{ media: "photo 1" }, { media: "photo 2" }, { media: "photo 3", duration: 5 }] });
  const plan = planSequence({ sequence: scene.sequence, media: scene.media, sceneDuration: 1, files });
  assert.equal(plan.beats.length, 3);
  assert.equal(plan.beats[0].start, 0);
  assert.ok(plan.beats[1].start > 2 && plan.beats[1].start <= 3, "the second beat arrives while the first is ending");
  assert.ok(plan.beats[2].end - plan.beats[2].start >= 5 - 1e-6);
  assert.equal(plan.duration, plan.beats[2].end);
  assert.equal(plan.beats.at(-1)?.last, true);
  assert.equal(plan.issues.filter((i) => i.severity === "error").length, 0);
});

test("a missing photo is a warning and is skipped, not an error that stops the scene", () => {
  const scene = sceneOf({ beats: [{ media: "photo 1" }, { media: "photo 8" }, { media: "photo 2" }] });
  const plan = planSequence({ sequence: scene.sequence, media: scene.media, sceneDuration: 1, files });
  assert.ok(plan.issues.some((i) => /photo 8/.test(i.message)));
  assert.ok(!plan.issues.some((i) => i.severity === "error"));
  assert.ok(plan.beats.length >= 2);
});

test("a spoken line sets the length of its beat and joins the dialogue; music steps back while it is spoken", () => {
  const scene = sceneOf({ music: "song.mp3", beats: [{ media: "photo 1", say: "This is the first day of school and we were so happy." }, { media: "photo 2", duration: 2 }] });
  const plan = withMusic(planSequence({ sequence: scene.sequence, media: scene.media, sceneDuration: 1, files }), scene.sequence);
  assert.equal(plan.dialogue.length, 1);
  assert.ok(plan.beats[0].end - plan.beats[0].start >= 3, "long enough to say it");
  assert.equal(plan.duckRanges.length, 1);
  assert.ok(plan.audio.some((a) => a.role === "music" && a.file === "song.mp3"));
});

test("a clip keeps to its in and out points and carries its own sound", () => {
  const scene = sceneOf({ beats: [{ media: "video 1", in: 3, out: 9, volume: 0.5 }, { title: "The end", duration: 2 }] });
  const plan = planSequence({ sequence: scene.sequence, media: scene.media, sceneDuration: 1, files, info: new Map([["clip.mp4", { kind: "video" as const, bytes: 1, duration: 20, hasAudio: true }]]) });
  assert.ok(Math.abs(plan.beats[0].end - plan.beats[0].start - 6) < 0.01, String(plan.beats[0].end - plan.beats[0].start));
  const clip = plan.audio.find((a) => a.role === "clip");
  assert.ok(clip);
  assert.equal(clip.offset, 3);
  assert.equal(clip.volume, 0.5);
});

test("drawAt shows one beat in the middle, two while they cross, and nothing after the end", () => {
  const scene = sceneOf({ photoSeconds: 3, transitionTime: 1, transition: "fade", beats: [{ media: "photo 1" }, { media: "photo 2" }] });
  const plan = planSequence({ sequence: scene.sequence, media: scene.media, sceneDuration: 1, files });
  const frame = { width: 720, height: 1280 };
  const early = drawAt(plan, 0.5, frame);
  assert.equal(early.draws.length, 1);
  assert.equal(early.draws[0].key, "a.jpg");
  const cross = drawAt(plan, plan.beats[1].start + 0.4, frame);
  assert.equal(cross.draws.length, 2, "the old picture stays under the new one while it fades in");
  assert.ok(cross.draws[1].opacity > 0 && cross.draws[1].opacity < 1);
  assert.equal(drawAt(plan, plan.duration + 5, frame).draws.length, 0);
  assert.equal(drawAt(plan, -1, frame).draws.length, 0);
  assert.equal(drawAt(plan, Number.NaN, frame).draws.length, 0);
});

test("a caption is a text layer that appears with its beat", () => {
  const scene = sceneOf({ beats: [{ media: "photo 1", caption: "First day" }] });
  const plan = planSequence({ sequence: scene.sequence, media: scene.media, sceneDuration: 1, files });
  const frame = { width: 720, height: 1280 };
  const f = drawAt(plan, 1, frame);
  assert.ok(f.layers.some((l) => JSON.stringify(l).includes("First day")));
});

test("withSequence makes the scene as long as the story and adds the narration to its dialogue", () => {
  const scene = sceneOf({ photoSeconds: 4, beats: [{ media: "photo 1", say: "Hello there." }, { media: "photo 2" }, { media: "photo 3" }] });
  const out = withSequence(scene, files);
  assert.ok(out.plan);
  assert.ok(out.scene.settings.duration >= out.plan.duration);
  assert.ok(out.scene.dialogue.some((d) => d.text === "Hello there."));
  const plain = parseScene(JSON.stringify({ version: "1.1", settings: { duration: 7 } })).scene;
  assert.ok(plain);
  assert.equal(withSequence(plain, files).scene.settings.duration, 7);
});

test("music steps down under speech and comes back", () => {
  const duck = duckEnvelope([[2, 4]], 10);
  const at = (s: number): number => duck[Math.floor(s * 100)]; // one value per hundredth of a second
  assert.equal(at(0.5), 1);
  assert.ok(at(3) < 0.6, String(at(3)));
  assert.ok(at(9) > 0.99);
});

test("mixing a clip adds its samples where it starts, scaled by its volume, and nowhere else", () => {
  const out = new Float32Array(1000);
  const samples = new Float32Array(100).fill(1);
  mixClipInto(out, 1000, samples, 1000, { file: "x", role: "sound", start: 0.2, offset: 0, volume: 0.5, loop: false, fadeIn: 0, fadeOut: 0 });
  assert.equal(out[100], 0);
  assert.ok(Math.abs(out[250] - 0.5) < 1e-6, String(out[250]));
  assert.equal(out[400], 0);
  const again = new Float32Array(10);
  mixClipInto(again, 10, new Float32Array(0), 10, { file: "x", role: "sound", start: 0, offset: 0, volume: 1, loop: false, fadeIn: 0, fadeOut: 0 });
  assert.deepEqual([...again], new Array(10).fill(0));
});

const draw = (over: Partial<Parameters<typeof mediaPlacement>[0]> = {}) => ({ fit: "auto" as const, zoom: 1, panX: 0, panY: 0, slideX: 0, slideY: 0, focus: [0.5, 0.5] as [number, number], ...over });

test("a picture the frame's shape fills the frame; any other shape is shown whole over a blurred copy", () => {
  const filled = mediaPlacement(draw(), 720, 1280, 1080, 1920);
  assert.equal(filled?.fit, "cover");
  assert.deepEqual([filled?.main.dx, filled?.main.dy, filled?.main.dw, filled?.main.dh], [0, 0, 720, 1280]);
  const wide = mediaPlacement(draw(), 720, 1280, 4000, 3000);
  assert.equal(wide?.fit, "blur");
  assert.ok(wide?.backdrop, "the bars are filled");
  assert.equal(wide?.main.dw, 720);
  assert.ok(wide && wide.main.dh < 1280 && wide.main.dy > 0, "whole picture, centred, bars above and below");
  assert.equal(wide?.main.sw, 4000, "none of the picture is cut off");
});

test("cover keeps the focus point in view and never leaves a gap, however it is zoomed and panned", () => {
  const p = mediaPlacement(draw({ fit: "cover", focus: [0.9, 0.1], zoom: 2, panX: -0.5, panY: 0.5 }), 720, 720, 4000, 3000);
  assert.ok(p);
  assert.equal(p.main.dx, 0);
  assert.equal(p.main.dy, 0);
  assert.equal(p.main.dw, 720);
  assert.equal(p.main.dh, 720);
  assert.ok(p.main.sx >= 0 && p.main.sx + p.main.sw <= 4000 + 1e-6);
  assert.ok(p.main.sy >= 0 && p.main.sy + p.main.sh <= 3000 + 1e-6);
  const face = mediaPlacement(draw({ fit: "cover", focus: [0.9, 0.5] }), 720, 720, 4000, 3000);
  assert.ok(face && face.main.sx + face.main.sw > 0.85 * 4000, "the window moved toward the face on the right");
});

test("a picture sliding in is cut to the frame and a picture wholly outside draws nothing", () => {
  const half = mediaPlacement(draw({ fit: "cover", slideX: 360 }), 720, 1280, 1080, 1920);
  assert.ok(half);
  assert.equal(half.main.dx, 360);
  assert.equal(half.main.dw, 360);
  assert.ok(Math.abs(half.main.sw - 540) < 1e-6, "the right half of the picture is not drawn yet");
  const gone = mediaPlacement(draw({ fit: "cover", slideX: 720 }), 720, 1280, 1080, 1920);
  assert.equal(gone?.main.dw, 0);
});

test("a picture or frame with no size, or a broken number, never throws", () => {
  assert.equal(mediaPlacement(draw(), 0, 100, 10, 10), null);
  assert.equal(mediaPlacement(draw(), 100, 100, 0, 10), null);
  assert.equal(mediaPlacement(draw(), 100, 100, Number.NaN, 10), null);
  const odd = mediaPlacement(draw({ zoom: Number.NaN, panX: Number.POSITIVE_INFINITY, focus: [Number.NaN, 7] }), 100, 100, 50, 80);
  assert.ok(odd);
  assert.ok(Number.isFinite(odd.main.dx) && Number.isFinite(odd.main.dw));
});

test("sceneUsesMedia: a scene that lists media or tells a sequence uses its clips as clips", () => {
  assert.equal(sceneUsesMedia(JSON.stringify({ version: "1.1", media: [{ id: "p1", kind: "image", file: "a.jpg" }] })), true);
  assert.equal(sceneUsesMedia(JSON.stringify({ version: "1.1", sequence: { beats: [] } })), true);
  assert.equal(sceneUsesMedia(JSON.stringify({ version: "1.1", media: [] })), false);
  assert.equal(sceneUsesMedia(JSON.stringify({ version: "1.1", objects: [] })), false);
  assert.equal(sceneUsesMedia("not json"), false);
  assert.equal(sceneUsesMedia("[1,2]"), false);
  assert.equal(sceneUsesMedia("null"), false);
});
