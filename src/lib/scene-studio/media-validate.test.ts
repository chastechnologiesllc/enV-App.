import assert from "node:assert/strict";
import test from "node:test";
import { LIMITS } from "./constants.ts";
import { parseScene } from "./validate.ts";

const parse = (extra: Record<string, unknown>) => parseScene(JSON.stringify({ version: "1.1", settings: { duration: 3 }, ...extra }));
const codes = (r: ReturnType<typeof parse>): string[] => r.issues.map((i) => `${i.severity}:${i.code}:${i.path}`);

test("a scene with media and a sequence is read, with the defaults filled in", () => {
  const r = parse({ media: [{ id: "p1", file: "a.jpg", kind: "image", focus: [0.3, 0.2] }, { id: "m1", file: "song.mp3", kind: "music", loop: true }], sequence: { beats: [{ media: "p1", caption: "Hi" }], music: "m1" } });
  assert.ok(r.scene, codes(r).join(" | "));
  assert.equal(r.issues.filter((i) => i.severity === "error").length, 0, codes(r).join(" | "));
  assert.equal(r.scene.media?.length, 2);
  const seq = r.scene.sequence;
  assert.ok(seq);
  assert.equal(seq.beats.length, 1);
  assert.equal(seq.plane, "back");
  assert.ok(seq.photoSeconds > 0 && seq.transitionTime >= 0);
});

test("numbers and words outside their range are reported against the exact place, not accepted silently", () => {
  const r = parse({ sequence: { photoSeconds: 9999, beats: [{ duration: -1, title: "x" }, { media: "p1", transition: "teleport", motion: "spin", volume: 9 }] } });
  const found = codes(r).join(" | ");
  assert.match(found, /sequence\.photoSeconds/, found);
  assert.match(found, /beats\[0\]\.duration/, found);
  assert.match(found, /beats\[1\]\.transition/, found);
  assert.match(found, /beats\[1\]\.motion/, found);
  assert.match(found, /beats\[1\]\.volume/, found);
});

test("two files may not share an id, and a file with no name or a folder-escaping name is refused", () => {
  const r = parse({ media: [{ id: "p1", file: "a.jpg", kind: "image" }, { id: "P1", file: "b.jpg", kind: "image" }, { id: "p3", file: "", kind: "image" }, { id: "p4", file: "../secret.jpg", kind: "image" }] });
  const found = codes(r).join(" | ");
  assert.ok(r.issues.some((i) => i.severity === "error"), found);
  assert.match(found, /media\[1\]/, found);
  assert.match(found, /media\[2\]/, found);
  assert.match(found, /media\[3\]/, found);
});

test("a scene without media or a sequence is read exactly as before", () => {
  const r = parse({});
  assert.ok(r.scene);
  assert.equal(r.scene.media, undefined);
  assert.equal(r.scene.sequence, undefined);
});

test("a story of any length up to the limit is accepted, and one beyond it is refused", () => {
  const beats = (n: number) => Array.from({ length: n }, (_, i) => ({ title: `T${i}`, duration: 0.2 }));
  const ok = parse({ sequence: { beats: beats(LIMITS.maxBeats) } });
  assert.equal(ok.issues.filter((i) => i.severity === "error").length, 0, codes(ok).slice(0, 3).join(" | "));
  const tooMany = parse({ sequence: { beats: beats(LIMITS.maxBeats + 1) } });
  assert.ok(tooMany.issues.some((i) => i.severity === "error" && /beats/.test(i.path)), codes(tooMany).slice(0, 3).join(" | "));
  assert.equal(parse({ settings: { duration: LIMITS.maxDurationSeconds } }).issues.filter((i) => i.severity === "error").length, 0);
  assert.ok(parse({ settings: { duration: LIMITS.maxDurationSeconds + 1 } }).issues.some((i) => i.severity === "error"));
});
