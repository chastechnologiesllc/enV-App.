import test from "node:test";
import assert from "node:assert/strict";
import { colourFrom, escapeControlCharacters, fixSvgQuotes, looseToStrictJson, numberFromText, parseSceneLenient, safeId } from "./repair-scene.ts";
import { parseScene } from "./validate.ts";

const repairText = (r: ReturnType<typeof parseSceneLenient>) => r.repairs.map((x) => `${x.path}: ${x.message}`).join("\n");

test("numbers written with a unit or as text", () => {
  assert.equal(numberFromText("5"), 5);
  assert.equal(numberFromText(" 6s "), 6);
  assert.equal(numberFromText("90°"), 90);
  assert.equal(numberFromText("1.5 m"), 1.5);
  assert.equal(numberFromText("250ms"), 0.25);
  assert.equal(numberFromText("50%"), 0.5);
  assert.equal(numberFromText("-3.5e2"), -350);
  assert.equal(numberFromText("six"), undefined);
  assert.equal(numberFromText("5 parsecs"), undefined);
  assert.equal(numberFromText(""), undefined);
});

test("colours written as names, plain hex, 0x, objects or lists", () => {
  assert.equal(colourFrom("navy"), "#000080");
  assert.equal(colourFrom("Sky Blue"), "#87ceeb");
  assert.equal(colourFrom("ff8800"), "#ff8800");
  assert.equal(colourFrom("0xFF8800"), "#ff8800");
  assert.equal(colourFrom("rgb(255, 0, 0)"), "#ff0000");
  assert.equal(colourFrom({ r: 255, g: 128, b: 0 }), "#ff8000");
  assert.equal(colourFrom({ r: 1, g: 0, b: 0 }), "#ff0000");
  assert.equal(colourFrom([0, 0, 1]), "#0000ff");
  assert.equal(colourFrom("not a colour"), undefined);
});

test("ids: made safe, never empty, never starting with a digit", () => {
  assert.equal(safeId("Hero Boy"), "Hero_Boy");
  assert.equal(safeId("3rd tree"), "n_3rd_tree");
  assert.equal(safeId("  !!  "), "item");
  assert.equal(safeId("a".repeat(100)).length, 64);
});

test("a clean scene is returned exactly as the strict reader returns it, with no repairs", () => {
  const text = JSON.stringify({ version: "1.1", objects: [{ id: "a", type: "box", position: [0, 1, 0] }] });
  const strict = parseScene(text);
  const lenient = parseSceneLenient(text);
  assert.equal(lenient.ok, true);
  assert.deepEqual(lenient.repairs, []);
  assert.deepEqual(lenient.scene, strict.scene);
  assert.deepEqual(lenient.issues, strict.issues);
  assert.equal(lenient.repairedJson, undefined);
});

test("a type the app does not have may be a library asset and is left alone", () => {
  const r = parseSceneLenient(JSON.stringify({ version: "1.1", objects: [{ id: "a", type: "elephant" }] }));
  assert.equal(r.ok, true);
  assert.deepEqual(r.repairs, []);
  assert.equal(r.scene!.objects[0].type, "elephant");
});

test("words for a person or a cube become the built-in types, and every change is reported", () => {
  const r = parseSceneLenient(JSON.stringify({ version: "1.1", objects: [{ id: "a", type: "Person" }, { id: "b", type: "cube" }] }));
  assert.equal(r.ok, true, repairText(r));
  assert.deepEqual(r.scene!.objects.map((o) => o.type), ["character", "box"]);
  assert.equal(r.repairs.length, 2);
  assert.ok(r.issues.filter((i) => i.code === "repaired").length === 2);
  assert.ok(r.issues.every((i) => i.severity === "warning"));
});

test("the usual slips of a small model are repaired: vectors, units, colours, names, ids, keyframes", () => {
  const messy = {
    settings: { width: "1280", height: 720, duration: "6s", fps: 30, background: "navy" },
    camera: { pos: { x: 0, y: 2, z: 8 }, lookAt: [0, 1], fov: "50°" },
    lights: [{ type: "Sun", color: "yellow", intensity: "2", position: { x: 3, y: 5, z: 2 } }],
    objects: [
      { name: "Hero Boy", type: "human", location: [0, 0, 0], scale: "1.2", height: 1.5, colour: "#aa5500" },
      { id: "tree 1", type: "Tree", position: "2, 0, -3" },
      { id: "tree 1", type: "tree", position: [4, 0, -3], rotation: { x: 0, y: 45, z: 0 } },
      { id: "ball", type: "ball", position: [0, 1, 0], visible: "true", opacity: 1.5 },
    ],
    animations: [
      { target: "Hero Boy", property: "pos", keyframes: [[0, [0, 0, 0]], [2, [1, 0, 0]]] },
      { target: "ball", property: "position", keyframes: [{ time: 3, value: [0, 1, 0] }, { time: "1s", value: [1, 1, 0] }] },
    ],
  };
  const strict = parseScene(JSON.stringify(messy));
  assert.equal(strict.ok, false, "the strict reader refuses it");
  const r = parseSceneLenient(JSON.stringify(messy));
  assert.equal(r.ok, true, JSON.stringify(r.issues.filter((i) => i.severity === "error")));
  const s = r.scene!;
  assert.equal(s.settings.width, 1280);
  assert.equal(s.settings.duration, 6);
  assert.equal(s.settings.background, "#000080");
  assert.deepEqual(s.camera.position, [0, 2, 8]);
  assert.deepEqual(s.camera.lookAt, [0, 1, 0]);
  assert.equal(s.camera.fov, 50);
  assert.equal(s.lights[0].type, "sun");
  assert.equal(s.lights[0].color, "#ffff00");
  assert.deepEqual(s.lights[0].position, [3, 5, 2]);
  assert.deepEqual(s.objects.map((o) => o.id), ["Hero_Boy", "tree_1", "tree_1_2", "ball"]);
  assert.deepEqual(s.objects.map((o) => o.type), ["character", "tree", "tree", "sphere"]);
  assert.deepEqual(s.objects[0].scale, [1.2, 1.2, 1.2]);
  assert.equal(s.objects[0].color, "#aa5500");
  assert.deepEqual(s.objects[0].params, { height: 1.5 }, "a setting written beside the object moves into params");
  assert.deepEqual(s.objects[1].position, [2, 0, -3]);
  assert.deepEqual(s.objects[2].rotation, [0, 45, 0]);
  assert.equal(s.objects[3].visible, true);
  assert.equal(s.objects[3].opacity, 1);
  assert.deepEqual(s.animations.map((a) => [a.target, a.property]), [["Hero_Boy", "position"], ["ball", "position"]], "references follow a renamed id");
  assert.deepEqual(s.animations[0].keyframes.map((k) => k.time), [0, 2]);
  assert.deepEqual(s.animations[1].keyframes.map((k) => k.time), [1, 3], "put in time order");
  assert.ok(r.repairs.length >= 20);
  assert.equal(r.issues.filter((i) => i.code === "repaired").length, r.repairs.length, "every change is shown to the person");
  assert.ok(r.repairedJson && JSON.parse(r.repairedJson).settings.width === 1280);
});

test("repairs make the same choices every time", () => {
  const messy = JSON.stringify({ objects: [{ id: "a b", type: "box", pos: { x: 1, y: 2, z: 3 } }, { id: "a-b", type: "box" }, { id: "a b", type: "box" }] });
  assert.deepEqual(parseSceneLenient(messy), parseSceneLenient(messy));
});

test("something that cannot be understood stays an error with the strict message", () => {
  const r = parseSceneLenient(JSON.stringify({ version: "1.1", objects: [{ id: "a", type: "box", position: "somewhere over there" }] }));
  assert.equal(r.ok, false);
  assert.ok(r.issues.some((i) => i.severity === "error" && i.code === "bad-vector"));
});

test("keyframe pairs, out-of-order times and string times", () => {
  const r = parseSceneLenient(JSON.stringify({ version: "1.1", objects: [{ id: "a", type: "box" }], animations: [{ target: "a", property: "position", keyframes: [["2s", [1, 0, 0]], [0, [0, 0, 0]]] }] }));
  assert.equal(r.ok, true, repairText(r));
  assert.deepEqual(r.scene!.animations[0].keyframes.map((k) => k.time), [0, 2]);
});

test("a scene in a wrapper, with the objects under another name, or as a bare list", () => {
  const wrapped = parseSceneLenient(`Here is the scene:\n${JSON.stringify({ scene: { version: "1.1", entities: [{ id: "a", type: "box" }] } })}`);
  assert.equal(wrapped.ok, true, repairText(wrapped));
  assert.equal(wrapped.scene!.objects.length, 1);
  const bare = parseSceneLenient(JSON.stringify([{ id: "a", type: "box" }, { id: "b", type: "sphere" }]));
  assert.equal(bare.ok, true, repairText(bare));
  assert.equal(bare.scene!.objects.length, 2);
});

test("JSON text: double quotes inside an svg string, raw line breaks, single quotes, unquoted names, Python words", () => {
  const svgQuotes = `{"version":"1.1","layers":[{"id":"pic","type":"svg","svg":"<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="red"/></svg>"}]}`;
  assert.equal(parseScene(svgQuotes).ok, false);
  const a = parseSceneLenient(svgQuotes);
  assert.equal(a.ok, true, repairText(a));
  assert.match(a.scene!.layers[0].svg!, /viewBox='0 0 100 100'/);

  const lines = `{"version":"1.1","layers":[{"id":"pic","type":"svg","svg":"<svg viewBox='0 0 10 10'>\n  <rect width='5' height='5'/>\n</svg>"}]}`;
  assert.equal(parseScene(lines).ok, false);
  assert.equal(parseSceneLenient(lines).ok, true);

  const python = `{'version': '1.1', objects: [{'id': 'a', 'type': 'box', visible: True, note: None}]}`;
  assert.equal(parseScene(python).ok, false);
  const p = parseSceneLenient(python);
  assert.equal(p.ok, true, repairText(p));
  assert.equal(p.scene!.objects[0].visible, true);

  // text that is not a scene at all stays an error
  assert.equal(parseSceneLenient("hello").ok, false);
  assert.equal(parseSceneLenient("").ok, false);
});

test("text helpers on their own", () => {
  assert.equal(escapeControlCharacters('{"a":"x\ny"}'), '{"a":"x y"}');
  assert.equal(escapeControlCharacters('{\n"a": 1\n}'), '{\n"a": 1\n}', "line breaks outside strings are kept");
  assert.equal(fixSvgQuotes('{"svg":"<svg a="1"></svg>"}'), `{"svg":"<svg a='1'></svg>"}`);
  assert.equal(looseToStrictJson(`{a: 'it''s'}`.replace("''", "\\'")), `{"a": "it's"}`);
  assert.equal(looseToStrictJson(`{"k": "keep 'this' and True"}`), `{"k": "keep 'this' and True"}`);
});

test("a repaired svg layer that lacks its <svg> wrapper or closing tag", () => {
  const noRoot = parseSceneLenient(JSON.stringify({ version: "1.1", layers: [{ id: "pic", type: "svg", svg: `<circle cx="50" cy="50" r="40" fill="red"/>` }] }));
  assert.equal(noRoot.ok, true, repairText(noRoot));
  assert.match(noRoot.scene!.layers[0].svg!, /^<svg viewBox="0 0 100 100">/);
  const open = parseSceneLenient(JSON.stringify({ version: "1.1", layers: [{ id: "pic", type: "svg", svg: `<svg viewBox="0 0 10 10"><rect width="5" height="5"/>` }] }));
  assert.equal(open.ok, true, repairText(open));
});
