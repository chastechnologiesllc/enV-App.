import assert from "node:assert/strict";
import test from "node:test";
import { analyseScene } from "./studio-session.ts";

const story = JSON.stringify({
  version: "1.1",
  settings: { width: 720, height: 1280, duration: 1 },
  sequence: { beats: [{ media: "photo 1", caption: "One" }, { media: "photo 2", caption: "Two", say: "Two of us." }, { media: "photo 9" }] },
});

test("analysing a photo story makes the scene as long as the story and keeps every added photo from being called unused", () => {
  const a = analyseScene(story, { uploads: new Set(["a.jpg", "b.jpg", "c.jpg"]) });
  assert.ok(a.sequence);
  assert.ok(a.scene && a.scene.settings.duration >= a.sequence.duration, "the scene is as long as the story");
  assert.ok(a.scene.dialogue.some((d) => d.text === "Two of us."), "what the narrator says joins the dialogue");
  assert.ok(a.spokenLines.length >= 1);
  // photo 9 does not exist: a warning that says so, not an error
  assert.ok(a.issues.some((i) => /photo 9/.test(i.message)), a.issues.map((i) => i.message).join(" | "));
  assert.equal(a.ok, true);
  // a.jpg and b.jpg are used by the story; c.jpg is not
  const unused = a.issues.filter((i) => i.code === "unused-upload").map((i) => i.path);
  assert.deepEqual(unused, ["c.jpg"]);
});

test("a scene with no sequence is analysed exactly as before", () => {
  const a = analyseScene(JSON.stringify({ version: "1.1", settings: { duration: 5 } }), { uploads: new Set() });
  assert.equal(a.sequence, undefined);
  assert.equal(a.scene?.settings.duration, 5);
});
