import assert from "node:assert/strict";
import { test } from "node:test";
import { directScene } from "./direct.ts";
import { createFrameSampler } from "./frame-state.ts";
import { parseSceneLenient } from "./repair-scene.ts";
import type { Scene } from "./types.ts";
import { validateScene } from "./validate.ts";

const person = (id: string, steps: unknown[], extra: object = {}) => ({ id, type: "character", do: steps, ...extra });

function read(input: object): Scene {
  const result = validateScene({ version: "1.1", ...input });
  assert.equal(result.ok, true, JSON.stringify(result.issues));
  return result.scene as Scene;
}
const layer = (scene: Scene, id: string) => scene.layers.find((l) => l.id === id)!;
const track = (scene: Scene, target: string, property: string) => scene.animations.find((a) => a.target === target && a.property === property)!;

test('a scene without "do" comes through untouched', () => {
  const scene = { version: "1.1", layers: [{ id: "a", type: "character" }] };
  assert.equal(directScene(scene).scene, scene);
});

test("people take turns speaking and face each other while they do", () => {
  const scene = read({ layers: [person("ada", [{ say: "Hi Ben!" }, { say: "Come and see." }]), person("ben", [{ say: "Hello Ada." }, { say: "Coming." }], { character: { sex: "male" } })] });
  assert.deepEqual(scene.dialogue.map((d) => d.speaker), ["ada", "ben", "ada", "ben"]);
  for (let i = 1; i < scene.dialogue.length; i++) assert.ok(scene.dialogue[i].start > scene.dialogue[i - 1].start + 0.3);
  assert.equal(layer(scene, "ada").character!.turns!.at(-1)!.facing, "right");
  assert.equal(layer(scene, "ben").character!.turns!.at(-1)!.facing, "left");
  assert.equal(scene.voices.ada.voice, "female");
  assert.equal(scene.voices.ben.voice, "male");
});

test("someone busy for a long while does not hold up the talk", () => {
  const scene = read({
    layers: [
      person("ada", [{ say: "One." }, { say: "Two." }]),
      person("ben", [{ say: "Three." }]),
      { id: "rex", type: "animal", animal: "dog", do: [{ wait: 20 }, { say: "Woof!" }] },
    ],
  });
  assert.deepEqual(scene.dialogue.map((d) => d.speaker), ["ada", "ben", "ada", "rex"]);
  assert.ok(scene.dialogue[2].start < 6);
});

test("walking in starts outside the picture, and the scene is made long enough", () => {
  const scene = read({ settings: { width: 1280, height: 720, duration: 2 }, layers: [person("ada", [{ enter: "left" }, "wave", "cheer"])] });
  const keys = track(scene, "ada", "position").keyframes;
  assert.ok((keys[0].value as number[])[0] < 0);
  assert.deepEqual(keys.at(-1)!.value, [640, 648]);
  assert.ok(scene.settings.duration > 6);
  const beats = layer(scene, "ada").character!.timeline!.map((b) => b.action);
  assert.deepEqual(beats, ["idle", "walk", "wave", "cheer", "idle"]);
});

test("a walker stops beside someone and clear of anyone on the spot they aimed for", () => {
  const settings = { width: 1280, height: 720 };
  const scene = read({
    settings,
    layers: [person("ada", [{ walkTo: "ben" }], { position: [100, 650] }), { id: "ben", type: "character", position: [900, 650] }, person("cy", [{ walkTo: 900 }], { position: [200, 650] })],
  });
  const stop = (id: string) => (track(scene, id, "position").keyframes.at(-1)!.value as number[])[0];
  assert.ok(stop("ada") > 700 && stop("ada") < 830, `ada ${stop("ada")}`);
  assert.ok(Math.abs(stop("cy") - 900) > 60, `cy ${stop("cy")}`);
});

test("the drawn person walks the way they go, then turns back to the viewer", () => {
  const scene = read({ settings: { width: 1280, height: 720 }, layers: [person("ada", [{ walkTo: 200 }, { wait: 3 }], { position: [1100, 650] })] });
  const at = createFrameSampler(scene);
  const facing = (seconds: number) => at(Math.round(seconds * scene.settings.fps)).layers[0].character!.facing;
  assert.equal(facing(1), "left");
  assert.equal(facing(scene.settings.duration - 0.5), "front");
});

test("3D people get movement and clips", () => {
  const scene = read({ objects: [{ id: "guy", type: "character", position: [-3, 0, 0], do: [{ walkTo: 1 }, "wave", { say: "Good morning." }] }] });
  assert.deepEqual(track(scene, "guy", "clip").keyframes.map((k) => k.value), ["Idle", "Walk", "Wave", "Talk", "Idle"]);
  assert.deepEqual(track(scene, "guy", "position").keyframes.at(-1)!.value, [1, 0, 0]);
});

test("a do list wins over an animation of the same thing, and says so", () => {
  const result = validateScene({
    version: "1.1",
    layers: [person("ada", [{ walkTo: 100 }])],
    animations: [{ target: "ada", property: "position", keyframes: [{ time: 0, value: [0, 0] }, { time: 1, value: [5, 5] }] }],
  });
  assert.equal(result.ok, true);
  assert.ok(result.issues.some((i) => i.code === "do-overrides"));
  assert.equal(result.scene!.animations.length, 1);
});

test("loose writing is understood: word steps, other names and person layers", () => {
  const result = parseSceneLenient(JSON.stringify({ layers: [{ id: "tom", type: "man", actions: ["walk left", "say Hello there", "wave 2", "fly"] }, { id: "rex", type: "dog", do: "runTo 80%" }] }));
  assert.equal(result.ok, true, JSON.stringify(result.issues));
  const scene = result.scene!;
  assert.equal(layer(scene, "tom").character!.sex, "male");
  assert.equal(layer(scene, "rex").animal, "dog");
  assert.equal(scene.dialogue[0].text, "Hello there");
  assert.ok(result.issues.some((i) => i.code === "do-step" && i.message.includes("fly")));
});

test("a person layer that does not say where it is stands on the floor at a readable size", () => {
  const scene = read({ settings: { width: 1080, height: 1920 }, layers: [{ id: "a", type: "character" }] });
  assert.deepEqual(layer(scene, "a").position, [540, 1728]);
  assert.equal(layer(scene, "a").size[1], 960);
});

const lenient = (body: object | string) => {
  const result = parseSceneLenient(typeof body === "string" ? body : JSON.stringify(body));
  assert.equal(result.ok, true, JSON.stringify(result.issues));
  return result;
};
const wide = { width: 1280, height: 720 };

test("steps written as sentences, pairs or records are understood", () => {
  const sentences = lenient({ settings: wide, layers: [{ id: "a", type: "character", do: ["waves", "walks left", 'says "Hi"', "jumping", "sits down"] }] });
  assert.equal(sentences.scene!.dialogue[0].text, "Hi");
  assert.deepEqual(layer(sentences.scene!, "a").character!.timeline!.map((b) => b.action).filter((a) => a !== "idle"), ["wave", "walk", "talk", "jump", "sit"]);
  assert.equal(sentences.issues.filter((i) => i.code === "do-step").length, 0);
  const records = lenient({ settings: wide, layers: [{ id: "a", type: "character", do: [["walkTo", 900], { say: ["One.", "Two."] }, { say: { text: "Three.", mood: "happy" } }, { walkTo: { x: 300, y: 600 } }] }] });
  assert.deepEqual(records.scene!.dialogue.map((d) => d.text), ["One.", "Two.", "Three."]);
  assert.equal(records.issues.filter((i) => i.code === "do-step").length, 0);
});

test("things that are not people can move, and people can walk to them", () => {
  const { scene } = lenient({
    settings: wide,
    layers: [
      { id: "tree", type: "rect", position: [1000, 500], size: [120, 300], color: "#228833" },
      { id: "car", type: "rect", position: [100, 650], size: [200, 80], color: "#ff0000", do: [{ drive: "right" }] },
      { id: "a", type: "character", position: [200, 650], do: [{ walkTo: "the tree" }] },
    ],
  });
  const track = (id: string) => scene!.animations.find((a) => a.target === id && a.property === "position")!;
  assert.ok((track("car").keyframes.at(-1)!.value as number[])[0] > 900);
  const stops = (track("a").keyframes.at(-1)!.value as number[])[0];
  assert.ok(stops > 700 && stops < 1000, String(stops));
});

test("a cast, a story or spoken lines written beside the picture still make a scene", () => {
  const cast = lenient({ settings: wide, characters: [{ name: "Ada", sex: "woman", age: "young", do: ["wave"] }, { name: "Rex", animal: "dog" }] });
  assert.deepEqual(cast.scene!.layers.map((l) => l.type), ["character", "animal"]);
  assert.equal(layer(cast.scene!, "Ada").character!.age, 22);
  const story = lenient({ settings: wide, story: [{ who: "Ada", say: "First" }, { who: "Ben", say: "Second" }, "Ada: Third"] });
  assert.deepEqual(story.scene!.dialogue.map((d) => `${d.speaker} ${d.text}`), ["Ada First", "Ben Second", "Ada Third"]);
  const lines = lenient({ settings: wide, layers: [{ id: "a", type: "character" }], dialogue: ["a: Hello", { a: "Again" }] });
  assert.ok(lines.scene!.dialogue[1].start > lines.scene!.dialogue[0].start);
});

test("a layer's missing type, worded position and lone size are read", () => {
  const { scene } = lenient({ settings: wide, layers: [{ id: "a", character: { sex: "man" }, position: "right", size: 400 }, { id: "b", animal: "cat", position: ["25%", "90%"] }] });
  assert.deepEqual(layer(scene!, "a").position, [998, 648]);
  assert.deepEqual(layer(scene!, "a").size, [200, 400]);
  assert.deepEqual(layer(scene!, "b").position, [320, 648]);
});

test("a scene that stops part way keeps everything that was finished", () => {
  const whole = JSON.stringify({ version: "1.1", settings: wide, layers: [{ id: "a", type: "character", do: ["wave", { say: "Hi" }, { say: "This one is cut" }] }] });
  const result = lenient(whole.slice(0, whole.indexOf("is cut")));
  assert.deepEqual(result.scene!.dialogue.map((d) => d.text), ["Hi"]);
  assert.ok(result.issues.some((i) => i.code === "repaired" && i.message.includes("cut off")));
});
