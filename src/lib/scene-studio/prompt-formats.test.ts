import test from "node:test";
import assert from "node:assert/strict";
import { analyseScene, EXAMPLE_SCENES } from "./studio-session.ts";
import { buildAiInstructions, buildCompactAiInstructions, COMPACT_1D, COMPACT_25D, COMPACT_2D, COMPACT_3D, EXAMPLE_SVG } from "./prompt.ts";
import { BUILDERS } from "./registry.ts";
import { parseSceneLenient } from "./repair-scene.ts";
import { frameStateAt } from "./frame-state.ts";
import { parseScene } from "./validate.ts";

const none = { uploads: new Set<string>() };

test("every worked example in the instructions is a scene the app accepts, with no errors and no warnings", () => {
  for (const [name, example] of Object.entries({ EXAMPLE_SVG, COMPACT_1D, COMPACT_2D, COMPACT_25D, COMPACT_3D })) {
    const a = analyseScene(JSON.stringify(example), none);
    assert.ok(a.ok, `${name}: ${JSON.stringify(a.issues)}`);
    assert.deepEqual(a.issues.filter((i) => i.severity === "error"), [], name);
    assert.deepEqual(a.issues.map((i) => `${i.code} ${i.path}`), [], `${name} has warnings`);
  }
});

test("the SVG example is offered on the screen as a ready-made example", () => {
  assert.ok("svg" in EXAMPLE_SCENES);
  const a = analyseScene(EXAMPLE_SCENES.svg, none);
  assert.ok(a.ok);
  assert.ok(!a.has3d);
});

test("the SVG example really is 2.5D: the near layer slides further than the far one, the sky and title stay put", () => {
  const r = parseScene(JSON.stringify(EXAMPLE_SVG));
  assert.ok(r.ok && r.scene);
  const scene = r.scene!;
  const at = (t: number) => Object.fromEntries(frameStateAt(scene, Math.round(t * scene.settings.fps)).layers.map((l) => [l.id, l.position[0]]));
  const start = at(0);
  const end = at(5.9);
  const moved = (id: string) => end[id] - start[id];
  assert.equal(moved("sky"), 0);
  assert.equal(moved("title"), 0);
  assert.ok(moved("boy") < moved("hills") && moved("hills") < 0, `boy ${moved("boy")} hills ${moved("hills")}`);
});

test("the full instructions explain which format goes with which dimension and how to write SVG", () => {
  const text = buildAiInstructions();
  assert.match(text, /WHICH FORMAT FOR WHICH DIMENSION/);
  for (const dim of ["1D (", "2D (", "2.5D (", "3D (", "4D ("]) assert.ok(text.includes(dim), dim);
  assert.match(text, /SVG DRAWINGS/);
  assert.match(text, /SINGLE quotes/);
  assert.match(text, /"depth"/);
  assert.match(text, /EXAMPLE \(2D drawing with SVG and depth\)/);
  assert.match(text, /Layer types: "solid", "rect", "ellipse", "text", "image", "svg"/);
  // it does not promise formats the app cannot read
  assert.match(text, /Lottie, USD, OBJ, STL, MIDI and subtitle files are not accepted/);
});

test("the short instructions fit a small model and carry a working example for each kind", () => {
  const text = buildCompactAiInstructions();
  assert.ok(text.length < 14_000, `short instructions are ${text.length} characters`);
  assert.ok(buildAiInstructions().length > text.length * 2, "and they are much shorter than the full text");
  for (const heading of ["RULES", "STEP 1", "1D EXAMPLE", "2D EXAMPLE", "2.5D EXAMPLE", "3D EXAMPLE", "SVG RULES", "ANIMATION", "3D RULES", "OBJECT TYPES"]) assert.ok(text.includes(heading), heading);
  // every code block is valid JSON and a scene the app accepts untouched
  const blocks = [...text.matchAll(/```json\n([\s\S]*?)\n```/g)].map((m) => m[1]);
  assert.equal(blocks.length, 6, "the story, the four kinds and the photo-and-video sequence");
  for (const block of blocks) {
    const r = parseScene(block);
    assert.ok(r.ok, `${block.slice(0, 60)}: ${JSON.stringify(r.issues)}`);
  }
  // every object type it lists exists (the lines under OBJECT TYPES are `- "name": ...`)
  const listed = text.slice(text.indexOf("OBJECT TYPES")).split("\n").map((l) => /^- "([a-zA-Z]+)": /.exec(l)?.[1]).filter((n): n is string => n !== undefined);
  const known = new Set(BUILDERS.map((b) => b.type));
  assert.ok(listed.length > 20);
  for (const n of listed) assert.ok(known.has(n), n);
  assert.match(text, /"type": "character"/);
});

test("the short instructions are built from the same limits the app enforces", () => {
  assert.match(buildCompactAiInstructions(), /At most \d+ objects, \d+ layers, \d+ seconds/);
});

test("a small model that copies the 3D example with typical slips still gets a scene, with every change listed", () => {
  // the typical slips: position as {x,y,z}, a unit on a number, a colour name, an id with a space
  const slipped = JSON.stringify({
    ...COMPACT_3D,
    camera: { position: { x: 0, y: 1.5, z: 6 }, lookAt: [0, 1], fov: "40°" },
    objects: COMPACT_3D.objects.map((o) => (o.id === "boy" ? { ...o, id: "the boy", position: { x: 0, y: 0, z: 0 }, params: { ...o.params, shirt: "orange" } } : o)),
    animations: [{ target: "the boy", property: "pos", keyframes: [[0, [-2, 0, 0]], [6, [2, 0, 0]]] }],
  });
  assert.equal(parseScene(slipped).ok, false);
  const r = parseSceneLenient(slipped);
  assert.ok(r.ok, JSON.stringify(r.issues.filter((i) => i.severity === "error")));
  assert.equal(r.scene!.objects.find((o) => o.type === "character")!.id, "the_boy");
  assert.equal(r.scene!.animations[0].target, "the_boy");
  assert.ok(r.repairs.length >= 5);
});
