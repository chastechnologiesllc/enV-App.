import test from "node:test";
import assert from "node:assert/strict";
import { attachUploadedMediaToScene } from "./input-context.ts";

const SCENE = JSON.stringify({
  version: "1.1",
  settings: { width: 1080, height: 1920, fps: 30, duration: 5 },
  look: { preset: "realistic", dimension: "2d" },
  layers: [],
});

test("uploaded photos and audio become native scene layers and audio tracks", () => {
  const result = attachUploadedMediaToScene(SCENE, ["references/photo.jpeg", "sound/bed.mp3"]);
  const scene = JSON.parse(result.text);
  assert.deepEqual(result.addedImages, ["references/photo.jpeg"]);
  assert.deepEqual(result.addedAudio, ["sound/bed.mp3"]);
  assert.equal(scene.layers.length, 1);
  assert.equal(scene.layers[0].type, "image");
  assert.equal(scene.layers[0].asset, "references/photo.jpeg");
  assert.equal(scene.layers[0].plane, "back");
  assert.equal(scene.audio.length, 1);
  assert.equal(scene.audio[0].asset, "sound/bed.mp3");
  assert.equal(scene.audio[0].volume, 1);
});

test("uploaded video is kept as a reference without pretending it is a native video layer", () => {
  const result = attachUploadedMediaToScene(SCENE, ["clip.mp4", "clip-frame.png"]);
  const scene = JSON.parse(result.text);
  assert.ok(scene.layers.some((layer: { asset: string }) => layer.asset === "clip-frame.png"));
  assert.ok(result.notes.some((note) => note.includes("not part of the current scene format")));
});

test("running media attachment twice does not duplicate existing scene inputs", () => {
  const first = attachUploadedMediaToScene(SCENE, ["photo.png", "sound.wav"]);
  const second = attachUploadedMediaToScene(first.text, ["photo.png", "sound.wav"]);
  const scene = JSON.parse(second.text);
  assert.deepEqual(second.addedImages, []);
  assert.deepEqual(second.addedAudio, []);
  assert.equal(scene.layers.length, 1);
  assert.equal(scene.audio.length, 1);
});

test("photos laid behind a scene that does not place them are announced, once per attach", () => {
  const result = attachUploadedMediaToScene(SCENE, ["a.png", "b.png"]);
  assert.ok(result.notes.some((note) => /2 photos were placed behind the scene as a grid/.test(note)));
  const again = attachUploadedMediaToScene(result.text, ["a.png", "b.png"]);
  assert.deepEqual(again.notes, [], "nothing new was added, so nothing is announced");
});
