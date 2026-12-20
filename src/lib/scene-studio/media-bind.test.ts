import assert from "node:assert/strict";
import test from "node:test";
import { bindDeclaredMedia } from "./media-bind.ts";
import type { SceneMedia } from "./media-types.ts";
import { analyseScene } from "./studio-session.ts";

const image = (id: string, file: string): SceneMedia => ({ id, file, kind: "image" });
const names = (list: readonly SceneMedia[] | undefined): string[] => (list ?? []).map((m) => m.file);

test("names that are already added are left alone", () => {
  const declared = [image("p1", "a.png"), image("p2", "b.png")];
  const r = bindDeclaredMedia(declared, ["a.png", "b.png", "c.png"]);
  assert.equal(r.media, declared);
  assert.deepEqual(r.issues, []);
});

test("a missing name is matched to the file whose name means the same", () => {
  const declared = [image("p1", "photo1.jpg"), image("p2", "School Bus.PNG")];
  const r = bindDeclaredMedia(declared, ["Photo-1.png", "photos/school bus.png", "other.png"]);
  assert.deepEqual(names(r.media), ["Photo-1.png", "photos/school bus.png"]);
  assert.equal(r.issues.length, 2);
  assert.equal(r.issues[0].code, "media-rebound");
  assert.match(r.issues[0].message, /"photo1\.jpg" was not added, so "Photo-1\.png" is used in its place/);
  assert.equal(declared[0].file, "photo1.jpg", "the scene's own list is not changed");
});

test("alike names are matched first, wherever the files are in the list", () => {
  const declared = [image("p1", "zack.png"), image("p2", "awesome.png"), image("p3", "nutshell.png"), image("p4", "toon.png")];
  const r = bindDeclaredMedia(declared, ["04 Toon.png", "01 Zack.png", "03 Nutshell.png", "02 Awesome.png"]);
  assert.deepEqual(names(r.media), ["01 Zack.png", "02 Awesome.png", "03 Nutshell.png", "04 Toon.png"]);
});

test("with no alike names the added files are taken in the order a person counts", () => {
  const declared = [image("p1", "first.jpg"), image("p2", "second.jpg"), image("p3", "third.jpg")];
  const r = bindDeclaredMedia(declared, ["IMG_10.png", "IMG_2.png", "IMG_1.png"]);
  assert.deepEqual(names(r.media), ["IMG_1.png", "IMG_2.png", "IMG_10.png"]);
  assert.match(r.issues[0].message, /the next photo you added that the scene does not name/);
});

test("a file the scene already uses is never taken for another name", () => {
  const declared = [image("p1", "a.png"), image("p2", "missing.png")];
  const r = bindDeclaredMedia(declared, ["a.png", "b.png"]);
  assert.deepEqual(names(r.media), ["a.png", "b.png"]);
});

test("when the numbers do not match nothing is guessed", () => {
  const declared = [image("p1", "x.jpg"), image("p2", "y.jpg")];
  const r = bindDeclaredMedia(declared, ["a.png", "b.png", "c.png"]);
  assert.equal(r.media, declared);
  assert.deepEqual(r.issues, []);
});

test("pictures are matched with pictures and clips with clips only", () => {
  const declared: SceneMedia[] = [image("p1", "x.jpg"), { id: "v1", file: "y.mp4", kind: "video" }];
  const r = bindDeclaredMedia(declared, ["a.png", "b.webm"]);
  assert.deepEqual(names(r.media), ["a.png", "b.webm"]);
  const r2 = bindDeclaredMedia(declared, ["only.mp4"]);
  assert.deepEqual(names(r2.media), ["x.jpg", "only.mp4"], "no picture was added, so the picture stays missing");
});

test("nothing is bound when no file was added yet", () => {
  const declared = [image("p1", "x.jpg")];
  assert.equal(bindDeclaredMedia(declared, []).media, declared);
  assert.equal(bindDeclaredMedia(undefined, ["a.png"]).media, undefined);
});

const SCENE = (media: unknown): string => JSON.stringify({
  version: "1.1",
  settings: { width: 720, height: 1280, fps: 30, duration: 6 },
  ...(media ? { media } : {}),
  sequence: { beats: [{ media: "p1", duration: 2 }, { media: "p2", duration: 2 }] },
});

test("a scene that names photos that were added under other names still shows the added photos", () => {
  const a = analyseScene(SCENE([{ id: "p1", file: "invented-1.jpg" }, { id: "p2", file: "invented-2.jpg" }]), { uploads: new Set(["01 Zack.png", "02 Awesome.png"]) });
  assert.equal(a.ok, true);
  assert.deepEqual(a.sequence?.beats.map((b) => b.media?.file), ["01 Zack.png", "02 Awesome.png"]);
  assert.deepEqual(a.scene?.media?.map((m) => m.file), ["01 Zack.png", "02 Awesome.png"]);
  assert.equal(a.issues.filter((i) => i.code === "media-rebound").length, 2);
  assert.equal(a.issues.filter((i) => i.code === "missing-upload" || i.code === "media-missing").length, 0, "no grey card is left");
});

test("a scene that names no photos uses the added photos by their order", () => {
  const a = analyseScene(SCENE(undefined), { uploads: new Set(["IMG_2.png", "IMG_10.png"]) });
  assert.deepEqual(a.sequence?.beats.map((b) => b.media?.file), ["IMG_2.png", "IMG_10.png"]);
});
