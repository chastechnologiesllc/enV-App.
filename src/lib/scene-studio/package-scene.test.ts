import assert from "node:assert/strict";
import test from "node:test";
import { isArrangerTextFile } from "./media-package.ts";
import { chooseSceneFile, documentTextFiles, readPackageScene, referenceBlock, withoutReferences } from "./package-scene.ts";

const SCENE = { version: "1.1", settings: { width: 720, height: 1280, fps: 30, duration: 8 }, layers: [], sequence: { beats: [{ media: "photo 1" }] } };
const sceneText = JSON.stringify(SCENE, null, 2);

const readScene = (name: string, body: string): string => {
  const r = readPackageScene(name, body);
  assert.equal(r.kind, "scene", `${name} should be read as a scene`);
  return r.kind === "scene" ? r.text : "";
};

test("a scene is found whatever its file is called", () => {
  for (const name of ["scene.json", "Scene Studio Ad.json", "my build.json", "build/final.json", "story.jsonc", "x.json5"]) {
    const text = readScene(name, sceneText);
    assert.equal(JSON.parse(text).settings.width, 720, name);
  }
});

test("a scene inside a text or Markdown file is found when it starts with JSON or sits in a code fence", () => {
  assert.equal(JSON.parse(readScene("prompt.txt", sceneText)).version, "1.1");
  assert.equal(JSON.parse(readScene("notes/scene.md", "Here you go:\n\n```json\n" + sceneText + "\n```\n")).settings.height, 1280);
  assert.equal(readPackageScene("readme.md", "# Notes\n\nNothing to see.").kind, "other");
  assert.equal(readPackageScene("script.txt", "photo 1: hello, 3 seconds").kind, "other");
});

test("a scene may be wrapped, commented or fenced, as when it is pasted", () => {
  assert.equal(JSON.parse(readScene("a.json", JSON.stringify({ scene: SCENE }))).version, "1.1");
  assert.equal(JSON.parse(readScene("b.json", "// made by an AI\n" + sceneText.replace(/^\{/, "{ /* hi */"))).version, "1.1");
  assert.equal(JSON.parse(readScene("c.json", "\uFEFF" + sceneText)).version, "1.1");
});

test("other JSON in the zip is not mistaken for the scene", () => {
  assert.equal(readPackageScene("captions.json", JSON.stringify({ captions: [{ text: "hello" }] })).kind, "other");
  assert.equal(readPackageScene("manifest.json", JSON.stringify({ name: "pack", files: ["a.png"], version: "pack-3" })).kind, "other");
  assert.equal(readPackageScene("settings.json", JSON.stringify({ settings: { theme: "dark" } })).kind, "other");
  assert.equal(readPackageScene("list.json", JSON.stringify([{ id: "a", type: "box" }])).kind, "other");
  assert.equal(readPackageScene("broken-data.json", "{ not json").kind, "other");
  assert.equal(readPackageScene("photo.png", "x").kind, "other");
  assert.equal(readPackageScene("doc.pdf", "x").kind, "other");
});

test("a whole scene without a version is still found by its parts, and a half scene is found when its name says scene", () => {
  const noVersion = JSON.stringify({ settings: { width: 720, height: 1280 }, objects: [], dialogue: [] });
  assert.equal(readPackageScene("thing.json", noVersion).kind, "scene");
  const half = JSON.stringify({ settings: { width: 720, height: 1280 }, objects: [] });
  assert.equal(readPackageScene("thing.json", half).kind, "other");
  assert.equal(readPackageScene("my scene.json", half).kind, "scene");
});

test("a file called scene.json that cannot be used says why instead of vanishing", () => {
  const syntax = readPackageScene("scene.json", '{ "version": "1.1", "settings": { ');
  assert.equal(syntax.kind, "broken");
  if (syntax.kind === "broken") assert.match(syntax.reason, /not valid JSON/);
  const notScene = readPackageScene("scene.json", JSON.stringify({ hello: "world" }));
  assert.equal(notScene.kind, "broken");
  if (notScene.kind === "broken") assert.match(notScene.reason, /does not contain a Scene Studio scene/);
  assert.equal(readPackageScene("Scene Studio Ad.json", "{ oops").kind, "broken", "named like a scene, so it was meant as one");
});

test("the scene to open is the one nearest the top, then scene.json, then one named scene, then the fullest", () => {
  const pick = (list: { name: string; size: number }[]): string => list[chooseSceneFile(list)]?.name ?? "";
  assert.equal(chooseSceneFile([]), -1);
  assert.equal(pick([{ name: "a.json", size: 10 }]), "a.json");
  assert.equal(pick([{ name: "big build.json", size: 900 }, { name: "scene.json", size: 10 }]), "scene.json");
  assert.equal(pick([{ name: "other.json", size: 900 }, { name: "Scene Studio Ad.json", size: 10 }]), "Scene Studio Ad.json");
  assert.equal(pick([{ name: "old/scene.json", size: 900 }, { name: "final.json", size: 10 }]), "final.json", "the top of the zip wins over a folder");
  assert.equal(pick([{ name: "b.json", size: 10 }, { name: "a.json", size: 90 }]), "a.json", "the fullest");
  assert.equal(pick([{ name: "IMG 10.json", size: 5 }, { name: "IMG 2.json", size: 5 }]), "IMG 2.json", "then the order a person counts");
});

test("reference blocks are made, found and removed, and documents are handed to the arranger as text", () => {
  const typed = "Make it fun." + referenceBlock("story.docx", "photo 1: first day\nphoto 2: the bus") + referenceBlock("notes.txt", "remember the logo") + referenceBlock("brief.pdf", "A brief.");
  assert.equal(withoutReferences(typed), "Make it fun.");
  assert.deepEqual(documentTextFiles(typed), [{ name: "story.docx.txt", text: "photo 1: first day\nphoto 2: the bus" }, { name: "brief.pdf.txt", text: "A brief." }]);
  assert.deepEqual(documentTextFiles("just words"), []);
});

test("the arranger's own files are told apart from notes that need copying into the text box", () => {
  const names = ["photo 1.png", "photo 2.png", "photo 1.txt", "script.txt", "ideas.txt", "captions.csv", "subs.srt", "plan.md", "beats.md"];
  const owned = (name: string, text: string): boolean => isArrangerTextFile({ name, text }, names);
  assert.equal(owned("photo 1.txt", "the first day"), true, "a note beside its picture");
  assert.equal(owned("script.txt", "anything"), true);
  assert.equal(owned("captions.csv", "file,caption"), true);
  assert.equal(owned("subs.srt", "1\n00:00:00,000 --> 00:00:02,000\nhi"), true);
  assert.equal(owned("beats.md", "photo 1: hello, 3 seconds"), true, "script-like text");
  assert.equal(owned("ideas.txt", "Make it funny and fast, like a trailer."), false, "free words are copied into the text box");
});
