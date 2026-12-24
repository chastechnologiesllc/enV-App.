import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { buildAiInstructions, EXAMPLE_1D, EXAMPLE_PENCIL } from "./prompt.ts";
import { BUILDER_TYPES, GENERATORS, checkAgainstRegistry, getGenerator } from "./registry.ts";
import { GENERATOR_NAMES, LIMITS, LOOK_DIMENSIONS, LOOK_PRESETS, LOOK_PRESET_DEFAULTS, MOTION_PRESETS, PAPER_PRESETS, PHYSICS_BODIES, SCENE_FORMAT_VERSION, SIM_FILE_PATTERN, VISEMES } from "./constants.ts";
import { VISEMES as LIP_SYNC_VISEMES } from "./lip-sync.ts";
import { planObjects } from "./object-plan.ts";
import { validateScene } from "./validate.ts";
import type { Scene, SceneIssue } from "./types.ts";

const root = new URL("../../../apps/shared/scene-studio/", import.meta.url);
const readJson = (rel: string) => JSON.parse(readFileSync(new URL(rel, root), "utf8"));
const VECTOR_FILE = new URL("v1-1-vectors.json", root);
const HASH = "ab".repeat(32);

const ok = (input: object) => {
  const r = validateScene(JSON.parse(JSON.stringify(input)), { knownTypes: BUILDER_TYPES });
  assert.ok(r.ok && r.scene, JSON.stringify(r.issues));
  return r as { ok: true; scene: Scene; issues: SceneIssue[] };
};
const bad = (input: object) => {
  const r = validateScene(JSON.parse(JSON.stringify(input)), { knownTypes: BUILDER_TYPES });
  assert.equal(r.ok, false, "expected the scene to be refused");
  return r.issues;
};
const codes = (issues: readonly SceneIssue[], severity?: string) => issues.filter((i) => !severity || i.severity === severity).map((i) => `${i.code}@${i.path}`);

// ---- version handling -------------------------------------------------------------------------

test("1.0 scenes are read without any warning and get the realistic look; 1.1 is the current version", () => {
  assert.equal(SCENE_FORMAT_VERSION, "1.1");
  const old = ok({ version: "1.0" });
  assert.deepEqual(old.issues, []);
  assert.equal(old.scene.version, "1.0"); // the scene keeps the version it was written with
  assert.deepEqual(old.scene.look, { preset: "realistic", dimension: "3d", lineWeight: 2, paper: "none", wobble: 0, onTwos: false });
  assert.equal(old.scene.sim, undefined);
  assert.deepEqual(ok({ version: "1.1" }).issues, []);
  assert.deepEqual(codes(ok({ version: "1.2" }).issues), ["newer-minor-version@$.version"]);
  assert.equal(validateScene({ version: "2.0" }).ok, false);
});

test("every scene shipped before 1.1 still loads without a single issue", () => {
  for (const f of ["01-minimal", "02-walk-and-talk", "03-two-speakers-camera", "04-night-flood-cinematic", "05-2d-motion-title"]) {
    const r = validateScene(readJson(`scenes/valid/${f}.json`), { knownTypes: BUILDER_TYPES });
    assert.ok(r.ok && r.scene, f);
    assert.deepEqual(codes(r.issues, "warning").filter((c) => c.startsWith("newer-minor")), [], f);
    assert.equal(r.scene.look.preset, "realistic", f);
  }
});

// ---- look ---------------------------------------------------------------------------------------

test("each look preset fills in its own defaults", () => {
  for (const preset of LOOK_PRESETS) {
    const d = LOOK_PRESET_DEFAULTS[preset];
    const { look, } = ok({ version: "1.1", look: { preset } }).scene;
    assert.deepEqual(look, { preset, dimension: d.dimension, lineWeight: d.lineWeight, paper: d.paper, wobble: d.wobble, onTwos: d.onTwos });
    assert.ok(d.allowed.includes(d.dimension), `${preset}'s own dimension must be one it can be drawn in`);
  }
  assert.deepEqual(ok({ version: "1.1", look: {} }).scene.look.preset, "realistic");
});

test("a look can override any default", () => {
  const { look } = ok({ version: "1.1", look: { preset: "ink", dimension: "3d", lineWeight: 7, paper: "kraft", wobble: 0, onTwos: false } }).scene;
  assert.deepEqual(look, { preset: "ink", dimension: "3d", lineWeight: 7, paper: "kraft", wobble: 0, onTwos: false });
});

test("every art preset accepts every scene dimension without replacing the user's choice", () => {
  for (const preset of LOOK_PRESETS) {
    for (const dimension of LOOK_DIMENSIONS) {
      const result = ok({ version: "1.1", look: { preset, dimension } });
      assert.equal(result.scene.look.preset, preset);
      assert.equal(result.scene.look.dimension, dimension);
      assert.deepEqual(result.issues, [], `${preset}/${dimension}`);
    }
  }
});

test("bad look values are refused with the path and an option list", () => {
  const issues = bad({ version: "1.1", look: { preset: "neon", dimension: "4d", lineWeight: 99, paper: "gold", wobble: 2, onTwos: "yes", extra: 1 } });
  assert.deepEqual(codes(issues, "error").sort(), ["bad-choice@$.look.dimension", "bad-choice@$.look.paper", "bad-choice@$.look.preset", "out-of-range@$.look.lineWeight", "out-of-range@$.look.wobble", "wrong-type@$.look.onTwos"].sort());
  assert.match(issues.find((i) => i.path === "$.look.preset")!.fix, /"realistic", "cartoon", "pencil", "ink", "flat", "line"/);
  assert.ok(codes(issues, "warning").includes("unknown-field@$.look.extra"));
  assert.deepEqual(codes(bad({ version: "1.1", look: "pencil" })), ["wrong-type@$.look"]);
});

// ---- generator, motion and physics objects -------------------------------------------------------

test("generator, motion and physics are read with their defaults", () => {
  const { scene } = ok({
    version: "1.1",
    objects: [
      { id: "plot", type: "generator", generator: "numberLine", params: { from: -5, to: 5, marks: [-2, 3], labels: ["a", "b"] } },
      { id: "ball", type: "sphere", motion: "squash", physics: { material: "WOOD" } },
      { id: "wall", type: "box", physics: { body: "static", velocity: [1, 2, 3] } },
      { id: "plain", type: "box" },
    ],
  });
  const [plot, ball, wall, plain] = scene.objects;
  assert.equal(plot.generator, "numberLine");
  assert.deepEqual(plot.params.marks, [-2, 3]);
  assert.deepEqual(plot.params.labels, ["a", "b"]);
  assert.equal(ball.motion, "squash");
  assert.deepEqual(ball.physics, { body: "dynamic", material: "wood", velocity: [0, 0, 0] }); // lower-cased, defaults filled
  assert.deepEqual(wall.physics, { body: "static", material: "default", velocity: [1, 2, 3] });
  assert.equal(plain.generator, undefined);
  assert.equal(plain.motion, undefined);
  assert.equal(plain.physics, undefined);
});

test("bad generator, motion and physics values are refused with plain fixes", () => {
  const issues = bad({
    version: "1.1",
    objects: [
      { id: "a", type: "generator", generator: "bad name!" },
      { id: "b", type: "box", motion: "spin" },
      { id: "c", type: "box", physics: { body: "fluid", material: "9lives", velocity: [1, 2] } },
      { id: "d", type: "box", physics: "yes" },
      { id: "e", type: "box", physics: { mass: 5 } },
    ],
  });
  assert.deepEqual(codes(issues, "error").sort(), ["bad-choice@$.objects[1].motion", "bad-choice@$.objects[2].physics.body", "bad-generator-name@$.objects[0].generator", "bad-name@$.objects[2].physics.material", "bad-vector@$.objects[2].physics.velocity", "wrong-type@$.objects[3].physics"].sort());
  assert.ok(codes(issues, "warning").includes("unknown-field@$.objects[4].physics.mass"));
  assert.match(issues.find((i) => i.path.endsWith(".motion"))!.fix, /"bounce", "squash", "stretch", "anticipate"/);
});

test("parameter lists must be short and flat", () => {
  assert.deepEqual(codes(bad({ version: "1.1", objects: [{ id: "a", type: "box", params: { x: [[1]] } }] })), ["wrong-type@$.objects[0].params.x"]);
  assert.deepEqual(codes(bad({ version: "1.1", objects: [{ id: "a", type: "box", params: { x: [true] } }] })), ["wrong-type@$.objects[0].params.x"]);
  assert.deepEqual(codes(bad({ version: "1.1", objects: [{ id: "a", type: "box", params: { x: new Array(LIMITS.maxParamListItems + 1).fill(1) } }] })), ["wrong-type@$.objects[0].params.x"]);
  assert.deepEqual(codes(bad({ version: "1.1", objects: [{ id: "a", type: "box", params: { x: ["y".repeat(LIMITS.maxParamListItemLength + 1)] } }] })), ["wrong-type@$.objects[0].params.x"]);
  assert.deepEqual(ok({ version: "1.1", objects: [{ id: "a", type: "box", params: { x: new Array(LIMITS.maxParamListItems).fill(1), y: [] } }] }).issues.filter((i) => i.severity === "error"), []);
});

/** Every generator is drawn now, so to test what happens for a planned one, one is marked as planned for the length of `fn`. */
const asPlanned = <T,>(name: string, fn: () => T): T => {
  const g = getGenerator(name) as { ready: boolean };
  const was = g.ready;
  g.ready = false;
  try {
    return fn();
  } finally {
    g.ready = was;
  }
};

test("the registry explains generators that are missing, unknown, planned or on the wrong type", () => {
  const warn = (objects: object[]) => checkAgainstRegistry(ok({ version: "1.1", objects }).scene, { statusOf: () => "unknown" }).map((i) => `${i.code}@${i.path}`);
  assert.deepEqual(warn([{ id: "a", type: "generator" }]), ["missing-generator@$.objects[0].generator"]);
  assert.deepEqual(warn([{ id: "a", type: "generator", generator: "teleporter" }]), ["unknown-generator@$.objects[0].generator"]);
  assert.deepEqual(asPlanned("floorPlan", () => warn([{ id: "a", type: "generator", generator: "floorPlan", params: { rooms: [1] } }])), ["generator-not-ready@$.objects[0].generator"]);
  assert.deepEqual(warn([{ id: "a", type: "box", generator: "numberLine" }]), ["generator-ignored@$.objects[0].generator"]);
  // a drawn generator raises no warning, and its settings are judged against its own list, not the "generator" builder's empty one
  assert.deepEqual(warn([{ id: "a", type: "generator", generator: "numberLine", params: { from: 0, marks: [1] } }]), []);
  assert.deepEqual(warn([{ id: "a", type: "generator", generator: "numberLine", params: { sparkle: 1, from: 5000 } }]), ["unknown-param@$.objects[0].params.sparkle", "param-adjusted@$.objects[0].params.from"]);
});

test("a generator that is not drawn yet is planned as a stand-in with a note, and the chatbot is only told about the ones that are drawn", () => {
  const scene = ok({ version: "1.1", objects: [{ id: "g", type: "generator", generator: "floorPlan" }, { id: "h", type: "generator" }, { id: "d", type: "generator", generator: "chart" }] }).scene;
  const [g, h, d] = asPlanned("floorPlan", () => planObjects(scene, { uploads: new Set() }));
  assert.ok(g.standIn && g.notes.some((n) => /not drawn yet/.test(n)));
  assert.ok(h.standIn && h.notes.some((n) => /no generator name/.test(n)));
  assert.ok(!d.standIn && d.type === "generator");
  const text = asPlanned("floorPlan", () => buildAiInstructions());
  assert.match(text, /- "generator": Content that built-in code draws/);
  assert.match(text, /GENERATORS \(for type "generator"/);
  assert.match(text, /- "chart" \(2d\): A bar, line, pie or scatter chart/);
  assert.ok(!text.includes('- "floorPlan"'), "the instructions must not offer generators that are not drawn");
  assert.match(buildAiInstructions(), /- "floorPlan" \(2d\):/, "and once it is drawn the instructions offer it");
  assert.ok(!planObjects(scene, { uploads: new Set() })[0].standIn, "a drawn floorPlan is not a stand-in");
});

test("the generator list in the registry is the one in the constants, with the plan's dimensions", () => {
  assert.deepEqual(GENERATORS.map((g) => g.name), [...GENERATOR_NAMES]);
  assert.equal(new Set(GENERATORS.map((g) => g.name)).size, GENERATORS.length);
  for (const g of GENERATORS) {
    assert.ok(g.dimensions.length > 0 && g.dimensions.every((d) => (LOOK_DIMENSIONS as readonly string[]).includes(d)), g.name);
    assert.ok(g.description.length > 10, g.name);
  }
  assert.deepEqual(getGenerator("numberLine")!.dimensions, ["1d", "2d"]);
  assert.deepEqual(getGenerator("molecule")!.dimensions, ["3d"]);
  assert.equal(getGenerator("nope"), undefined);
});

// ---- sim reference -----------------------------------------------------------------------------

test("a sim reference needs a plain .sim file name and a SHA-256, which is stored in lower case", () => {
  assert.deepEqual(ok({ version: "1.1", sim: { file: "scene.sim", sha256: HASH.toUpperCase() } }).scene.sim, { file: "scene.sim", sha256: HASH });
  for (const file of ["../scene.sim", "a/b.sim", "scene.txt", ".sim", "/abs.sim", "a\\b.sim", "x".repeat(101) + ".sim"]) assert.equal(SIM_FILE_PATTERN.test(file), false, file);
  assert.deepEqual(codes(bad({ version: "1.1", sim: { file: "../scene.sim", sha256: HASH } })), ["bad-sim-file@$.sim.file"]);
  assert.deepEqual(codes(bad({ version: "1.1", sim: { file: "scene.sim", sha256: "xyz" } })), ["bad-hash@$.sim.sha256"]);
  assert.deepEqual(codes(bad({ version: "1.1", sim: { file: "scene.sim" } })), ["missing-field@$.sim.sha256"]);
  assert.deepEqual(codes(bad({ version: "1.1", sim: {} })).sort(), ["missing-field@$.sim.file", "missing-field@$.sim.sha256"]);
  assert.deepEqual(codes(bad({ version: "1.1", sim: "scene.sim" })), ["wrong-type@$.sim"]);
});

// ---- speech timing -------------------------------------------------------------------------------

const line = (extra: object) => ({ version: "1.1", dialogue: [{ speaker: "a", text: "Hello there.", start: 0, ...extra }] });

test("dialogue lines may carry real word and mouth-shape timing", () => {
  const { scene } = ok(line({ words: [{ text: "Hello", start: 0, end: 0.4 }, { text: "there.", start: 0.5, end: 0.9 }], visemes: [{ viseme: "E", start: 0, end: 0.2 }, { viseme: "sil", start: 0.2, end: 0.5 }] }));
  assert.deepEqual(scene.dialogue[0].words, [{ text: "Hello", start: 0, end: 0.4 }, { text: "there.", start: 0.5, end: 0.9 }]);
  assert.deepEqual(scene.dialogue[0].visemes!.map((v) => v.viseme), ["E", "sil"]);
  assert.equal(ok(line({})).scene.dialogue[0].words, undefined);
  assert.deepEqual(ok(line({ words: [] })).scene.dialogue[0].words, []);
});

test("bad speech timing is refused: order, length, missing parts, unknown mouth shapes, limits", () => {
  const w = (start: number, end: number) => ({ text: "x", start, end });
  assert.deepEqual(codes(bad(line({ words: [w(1, 2), w(0.5, 1)] }))), ["timing-out-of-order@$.dialogue[0].words[1].start"]);
  assert.deepEqual(codes(bad(line({ words: [w(2, 1)] }))), ["bad-timing@$.dialogue[0].words[0].end"]);
  assert.deepEqual(codes(bad(line({ words: [{ text: "x", start: 0 }] }))), ["missing-field@$.dialogue[0].words[0].end"]);
  assert.deepEqual(codes(bad(line({ words: [{ start: 0, end: 1 }] }))), ["missing-field@$.dialogue[0].words[0].text"]);
  assert.deepEqual(codes(bad(line({ words: "Hello" }))), ["wrong-type@$.dialogue[0].words"]);
  assert.deepEqual(codes(bad(line({ visemes: [{ viseme: "zz", start: 0, end: 1 }] }))), ["bad-choice@$.dialogue[0].visemes[0].viseme"]);
  assert.deepEqual(codes(bad(line({ words: new Array(LIMITS.maxWordsPerLine + 1).fill(0).map((_, i) => w(i, i + 1)) }))), ["too-many@$.dialogue[0].words"]);
  assert.deepEqual(codes(bad(line({ visemes: new Array(LIMITS.maxVisemesPerLine + 1).fill({ viseme: "E", start: 0, end: 0 }) }))), ["too-many@$.dialogue[0].visemes"]);
  assert.deepEqual(codes(bad(line({ words: [w(0, LIMITS.maxDurationSeconds + 1)] }))), ["out-of-range@$.dialogue[0].words[0].end"]);
});

test("the mouth-shape names are one list, shared by the format and the lip-sync code", () => {
  assert.deepEqual([...LIP_SYNC_VISEMES], [...VISEMES]);
  assert.equal(VISEMES.length, 15);
});

// ---- the JSON Schema agrees with the constants ------------------------------------------------------

test("the JSON Schema and the TypeScript constants agree for version 1.1", () => {
  const s = readJson("scene-v1.schema.json");
  const p = s.properties;
  assert.equal(p.version.default, SCENE_FORMAT_VERSION);
  assert.deepEqual(p.look.properties.preset.enum, [...LOOK_PRESETS]);
  assert.deepEqual(p.look.properties.dimension.enum, [...LOOK_DIMENSIONS]);
  assert.deepEqual(p.look.properties.paper.enum, [...PAPER_PRESETS]);
  assert.equal(p.look.properties.wobble.maximum, 1);
  assert.deepEqual(p.sim.required, ["file", "sha256"]);
  assert.equal(new RegExp(p.sim.properties.file.pattern).source, SIM_FILE_PATTERN.source);
  const o = p.objects.items.properties;
  assert.deepEqual(o.motion.enum, [...MOTION_PRESETS]);
  assert.deepEqual(o.physics.properties.body.enum, [...PHYSICS_BODIES]);
  assert.equal(o.generator.maxLength, LIMITS.maxNameLength);
  assert.equal(o.physics.properties.material.maxLength, LIMITS.maxNameLength);
  assert.equal(o.params.additionalProperties.oneOf[1].maxItems, LIMITS.maxParamListItems);
  assert.equal(o.params.additionalProperties.oneOf[1].items.oneOf[1].maxLength, LIMITS.maxParamListItemLength);
  const d = p.dialogue.items.properties;
  assert.equal(d.words.maxItems, LIMITS.maxWordsPerLine);
  assert.equal(d.visemes.maxItems, LIMITS.maxVisemesPerLine);
  assert.deepEqual(d.visemes.items.properties.viseme.enum, [...VISEMES]);
  assert.equal(p.look.properties.lineWeight.minimum, 0.5);
  assert.equal(p.look.properties.lineWeight.maximum, 12);
});

test("every field the validator reads in 1.1 is described in the schema, and the other way round", () => {
  const p = readJson("scene-v1.schema.json").properties;
  for (const key of ["look", "sim"]) assert.ok(p[key], key);
  for (const key of ["generator", "motion", "physics"]) assert.ok(p.objects.items.properties[key], key);
  for (const key of ["words", "visemes"]) assert.ok(p.dialogue.items.properties[key], key);
  // a scene using every new field gives no "unknown field" warning, so the validator knows them all
  const all = ok({ version: "1.1", look: { preset: "ink" }, sim: { file: "a.sim", sha256: HASH }, objects: [{ id: "a", type: "box", generator: "title", motion: "bounce", physics: { body: "dynamic", material: "iron", velocity: [0, 1, 0] } }], dialogue: [{ speaker: "a", text: "Hi", start: 0, words: [{ text: "Hi", start: 0, end: 0.2 }], visemes: [{ viseme: "I", start: 0, end: 0.2 }] }] });
  assert.deepEqual(codes(all.issues).filter((c) => c.startsWith("unknown-field")), []);
});

// ---- the shipped 1.1 example scenes --------------------------------------------------------------------

test("the 1.1 example scenes load, and say what they are for", () => {
  const dir = readdirSync(new URL("scenes/valid/", root));
  for (const name of ["06-pencil-park-chase", "07-physics-crate-drop", "08-line-number-line", "09-baked-speech-timing"]) assert.ok(dir.includes(`${name}.json`), name);
  const load = (n: string) => {
    const r = validateScene(readJson(`scenes/valid/${n}.json`), { knownTypes: BUILDER_TYPES });
    assert.ok(r.ok && r.scene, n);
    assert.deepEqual(codes(r.issues, "error"), [], n);
    assert.deepEqual(codes(r.issues), [], n);
    return r.scene;
  };
  const pencil = load("06-pencil-park-chase");
  assert.deepEqual([pencil.look.preset, pencil.look.dimension, pencil.look.onTwos], ["pencil", "2d", true]);
  assert.equal(pencil.objects.find((o) => o.id === "dog")!.motion, "bounce");
  const crate = load("07-physics-crate-drop");
  assert.deepEqual(crate.objects.map((o) => o.physics?.body), ["static", "dynamic", "dynamic", "kinematic"]);
  assert.equal(crate.objects[1].physics!.material, "wood");
  const line1d = load("08-line-number-line");
  assert.equal(line1d.look.dimension, "1d");
  assert.deepEqual(line1d.objects[0].params.marks, [-2, 3]);
  assert.deepEqual(checkAgainstRegistry(line1d, { statusOf: () => "unknown" }).map((i) => i.code), []);
  const speech = load("09-baked-speech-timing");
  assert.equal(speech.dialogue[0].words!.length, 2);
  assert.equal(speech.dialogue[0].visemes!.length, 7);
});


test("the Director prompt expands dimensional guidance and its 1D example validates", () => {
  const instructions = buildAiInstructions();
  assert.ok(instructions.includes("1D: a line-based visual"));
  assert.ok(instructions.includes("2D: a flat picture plane"));
  assert.ok(instructions.includes("3D: a spatial world"));
  assert.ok(instructions.includes("Every art look is supported in 1D, 2D and 3D"));
  assert.ok(!instructions.includes("${DIMENSION_GUIDE"));
  assert.ok(!instructions.includes("${LOOK_PRESETS"));
  const oneD = ok(EXAMPLE_1D);
  assert.deepEqual([oneD.scene.look.preset, oneD.scene.look.dimension], ["ink", "1d"]);
});

// ---- shared vectors: what every platform's reader must produce -----------------------------------------

const CASES: { name: string; scene: object }[] = [
  { name: "a 1.0 scene with no look block", scene: { version: "1.0" } },
  ...LOOK_PRESETS.map((preset) => ({ name: `look preset ${preset} with nothing else`, scene: { version: "1.1", look: { preset } } })),
  { name: "flat art keeps an explicitly requested 3d scene", scene: { version: "1.1", look: { preset: "flat", dimension: "3d" } } },
  { name: "line art keeps an explicitly requested 2d scene", scene: { version: "1.1", look: { preset: "line", dimension: "2d" } } },
  { name: "pencil art can be used on a 1d graph", scene: { version: "1.1", look: { preset: "pencil", dimension: "1d" } } },
  { name: "ink with every look field set", scene: { version: "1.1", look: { preset: "ink", dimension: "3d", lineWeight: 7, paper: "kraft", wobble: 0, onTwos: false } } },
  { name: "generator, motion and physics objects", scene: { version: "1.1", objects: [{ id: "plot", type: "generator", generator: "numberLine", params: { from: -5, marks: [-2, "x"] } }, { id: "ball", type: "sphere", motion: "squash", physics: { material: "WOOD" } }, { id: "wall", type: "box", physics: { body: "static", velocity: [1, 2, 3] } }] } },
  { name: "a sim reference with an upper-case hash", scene: { version: "1.1", sim: { file: "scene.sim", sha256: HASH.toUpperCase() } } },
  { name: "dialogue with word and mouth timing", scene: line({ words: [{ text: "Hello", start: 0, end: 0.4 }, { text: "there.", start: 0.5, end: 0.9 }], visemes: [{ viseme: "E", start: 0, end: 0.2 }, { viseme: "sil", start: 0.2, end: 0.5 }] }) },
  { name: "a newer minor version only warns", scene: { version: "1.2" } },
  { name: "refused: bad look values", scene: { version: "1.1", look: { preset: "neon", lineWeight: 99 } } },
  { name: "refused: bad generator, motion and physics", scene: { version: "1.1", objects: [{ id: "a", type: "generator", generator: "bad name!" }, { id: "b", type: "box", motion: "spin" }, { id: "c", type: "box", physics: { body: "fluid", material: "9lives", velocity: [1, 2] } }] } },
  { name: "refused: bad sim reference", scene: { version: "1.1", sim: { file: "../scene.sim", sha256: "xyz" } } },
  { name: "refused: speech timing out of order", scene: line({ words: [{ text: "x", start: 1, end: 2 }, { text: "y", start: 0.5, end: 1 }] }) },
  { name: "refused: nested parameter list", scene: { version: "1.1", objects: [{ id: "a", type: "box", params: { x: [[1]] } }] } },
];

function describeResult(scene: object) {
  const r = validateScene(JSON.parse(JSON.stringify(scene)), { knownTypes: BUILDER_TYPES });
  const issues = r.issues.map((i) => `${i.severity}:${i.code}@${i.path}`);
  if (!r.ok || !r.scene) return { ok: false, issues };
  const s = r.scene;
  return {
    ok: true,
    issues,
    look: s.look,
    sim: s.sim ?? null,
    objects: s.objects.map((o) => ({ id: o.id, generator: o.generator ?? null, motion: o.motion ?? null, physics: o.physics ?? null, params: o.params })),
    dialogue: s.dialogue.map((d) => ({ words: d.words ?? null, visemes: d.visemes ?? null })),
  };
}

test("shared 1.1 vectors match this implementation (and can be regenerated deliberately)", () => {
  const fresh = JSON.parse(
    JSON.stringify({
      description: "Version 1.1 reading rules: artistic look presets are independent from spatial dimension; explicit dimensions are always preserved; new object fields, the sim reference, speech timing, and refused inputs. Kotlin and Swift readers must give the same result for every input. Regenerate with UPDATE_SCENE_STUDIO_VECTORS=1 only when a rule deliberately changes.",
      lookDefaults: LOOK_PRESET_DEFAULTS,
      cases: CASES.map((c) => ({ name: c.name, scene: c.scene, expect: describeResult(c.scene) })),
    }),
  );
  if (process.env.UPDATE_SCENE_STUDIO_VECTORS === "1") writeFileSync(VECTOR_FILE, `${JSON.stringify(fresh, null, 2)}\n`);
  assert.deepEqual(JSON.parse(readFileSync(VECTOR_FILE, "utf8")), fresh);
});

test("the vectors really contain accepted and refused scenes", () => {
  const stored = JSON.parse(readFileSync(VECTOR_FILE, "utf8"));
  assert.ok(stored.cases.filter((c: { expect: { ok: boolean } }) => c.expect.ok).length >= 10);
  assert.ok(stored.cases.filter((c: { expect: { ok: boolean } }) => !c.expect.ok).length >= 5);
  for (const c of stored.cases.filter((x: { expect: { ok: boolean } }) => !x.expect.ok)) assert.ok(c.expect.issues.some((i: string) => i.startsWith("error:")), c.name);
});

// ---- look and motion in the instructions ----------------------------------------------------------

test("the chatbot instructions teach every look and every motion, from the same constants the validator uses", () => {
  const text = buildAiInstructions();
  for (const preset of LOOK_PRESETS) assert.ok(text.includes(`- "${preset}": `), `look ${preset}`);
  for (const motion of MOTION_PRESETS) assert.ok(text.includes(`- "${motion}": `), `motion ${motion}`);
  for (const paper of PAPER_PRESETS) assert.ok(text.includes(`"${paper}"`), `paper ${paper}`);
  assert.match(text, /LOOK \(art treatment, separate from dimension/);
  assert.match(text, /MOTION \(a one-word animation principle/);
  assert.match(text, /EXAMPLE \(hand-drawn pencil look\)/);
  // the written defaults are the real ones
  for (const preset of LOOK_PRESETS) {
    const d = LOOK_PRESET_DEFAULTS[preset];
    assert.ok(text.includes(`lineWeight ${d.lineWeight}, paper "${d.paper}", wobble ${d.wobble}.`), `defaults of ${preset}`);
  }
});

test("the pencil example is a scene that validates cleanly and needs no stand-ins", () => {
  const r = ok(JSON.parse(JSON.stringify(EXAMPLE_PENCIL)));
  assert.deepEqual(r.issues, []);
  assert.equal(r.scene.look.preset, "pencil");
  assert.equal(r.scene.look.paper, "cream");
  assert.equal(r.scene.objects.find((o) => o.id === "ball")?.motion, "bounce");
  assert.ok(planObjects(r.scene, { uploads: new Set() }).every((p) => !p.standIn));
});

test("AI scene instructions distinguish asset ids from object ids and map asset fields by kind", () => {
  const guide = buildAiInstructions({ assetQuery: "human tree horse chair" });
  assert.match(guide, /"id" is your unique name for this instance/);
  assert.match(guide, /"asset" is the exact library\/file reference/);
  assert.match(guide, /"character" layers draw a person with the character kit/);
  assert.match(guide, /There are no human library models/);
  assert.doesNotMatch(guide, /verified full-body human GLBs/);
  assert.match(guide, /material\.texture/);
  assert.match(guide, /environment\.hdri/);
  assert.match(guide, /audio\[\]\.asset/);
  assert.match(guide, /Every "parent" must name an existing object "id"/);
  assert.match(guide, /Every animation "target" must name an existing object, layer, shot or "camera"/);
});
