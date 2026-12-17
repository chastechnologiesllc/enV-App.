import test from "node:test";
import assert from "node:assert/strict";
import { composeScene, graphLimits, briefSeed, MAX_OBJECTS } from "./director-compose.ts";
import { emptyBrief } from "./director-brief.ts";
import type { Brief } from "./director-brief.ts";
import { parseBrief } from "./director-parse.ts";
import { analyseScene } from "./studio-session.ts";
import { FORMAT_SIZES } from "./director-lexicon.ts";
import { bakePhysics } from "./physics-bake.ts";

const none = { uploads: new Set<string>() };
const make = (prompt: string) => {
  const brief = parseBrief(prompt);
  const { scene, notes } = composeScene(brief);
  const analysis = analyseScene(JSON.stringify(scene), none);
  return { brief, scene: scene as any, notes, analysis };
};
const idsOf = (scene: any): string[] => scene.objects.map((o: any) => o.id);

const SAMPLES = [
  "a girl chasing a dog through a rainy park, pencil style",
  'Mia and Leo run through the snow at night. Mia says "Wait for me!"',
  "three red balls bounce on the ground, cartoon, 10 seconds",
  "a maths lesson: graph of y = x^2 - 3 from -4 to 4, then a number line from -5 to 5 marking 0 and 3",
  "bar chart of cats 4, dogs 7, birds 2",
  "a tower of five wooden crates collapses, slow zoom in, black and white comic, vertical",
  "a boat floats on the sea",
  "a boy kicks a ball in a park",
  "a house on fire at night, cartoon",
  "a car drives down a road past trees, sunset",
  "a teacher says \"Today we learn fractions\" next to a flowchart: add, divide, simplify",
  "stick figure waves, line drawing",
  "twelve cubes fall onto a beach, square",
  "a campfire in a forest at night, aerial view",
];

test("every sample description becomes a scene with no errors and no warnings", () => {
  for (const text of SAMPLES) {
    const { analysis } = make(text);
    assert.ok(analysis.ok, `${text}: ${JSON.stringify(analysis.issues)}`);
    assert.equal(analysis.warnings, 0, `${text}: ${JSON.stringify(analysis.issues)}`);
  }
});

test("the same Brief always makes the same scene, and a different seed moves the scenery", () => {
  const brief = parseBrief("a girl walks in a park");
  assert.deepEqual(composeScene(brief).scene, composeScene(brief).scene);
  assert.equal(briefSeed(brief), briefSeed(JSON.parse(JSON.stringify(brief))));
  assert.notDeepEqual(composeScene(brief, { seed: 1 }).scene, composeScene(brief, { seed: 2 }).scene);
});

test("the format sets the size, and the Brief's look and length reach the scene", () => {
  const v = make("a girl walks, vertical, pencil, 12 seconds");
  assert.equal(v.scene.settings.width, FORMAT_SIZES.vertical.width);
  assert.equal(v.scene.settings.height, FORMAT_SIZES.vertical.height);
  assert.equal(v.scene.settings.duration, 12);
  assert.equal(v.scene.look.preset, "pencil");
  assert.equal(v.scene.camera.type, "orthographic");
  const r = make("a girl walks");
  assert.equal(r.scene.look, undefined);
  assert.equal(r.scene.camera.type, "perspective", "the realistic look defaults to a 3D perspective camera");
});

test("people move along the stage, chasers start behind and the thing chased is ahead", () => {
  const { scene } = make("a girl chasing a dog through a park");
  const track = (id: string) => scene.animations.find((a: any) => a.target === id && a.property === "position").keyframes;
  const girl = track("girl");
  const dog = track("dog");
  assert.ok(girl[girl.length - 1].value[0] > girl[0].value[0]);
  assert.ok(girl[0].value[0] < dog[0].value[0], "the girl starts behind the dog");
  const girlObj = scene.objects.find((o: any) => o.id === "girl");
  assert.equal(girlObj.clip, "Run");
  assert.equal(girlObj.rotation[1], 90);
});

test("a standalone tower stays a real subject and gets a multi-storey collapse scene", () => {
  const { scene, notes } = make("a tower collapses");
  const tower = scene.objects.find((object: any) => object.id === "tower");
  assert.equal(tower?.type, "house");
  assert.ok((tower?.params?.floors ?? 0) >= 8);
  assert.ok(scene.animations.some((animation: any) => animation.target === "tower" && animation.property === "position"));
  assert.match(String(tower?.asset ?? ""), /^library\/nature_batch\d+_\d+_tower$/, "the tower should use a real catalogue GLB");
});

test("the Director assigns real catalogue models to its tree objects", () => {
  const { scene } = make("a tree in a park");
  const tree = scene.objects.find((object: any) => object.type === "tree");
  assert.ok(tree);
  assert.match(tree.asset, /^library\/nature_batch2_/);
});

test("the Director selects catalogue GLBs for people, animals, plants and catalogue-only props", () => {
  const { scene } = make("a girl and a dog beside a horse, a sheep, a pig and a wooden chair in a park");
  const byId = (id: string) => scene.objects.find((object: any) => object.id === id);
  assert.ok(byId("girl")?.asset?.includes("people_human_"));
  assert.ok(byId("dog")?.asset?.includes("pug"));
  assert.ok(byId("horse")?.asset?.includes("horse"));
  assert.ok(byId("sheep")?.asset?.includes("sheep"));
  assert.ok(byId("pig")?.asset?.includes("pig"));
  assert.ok(byId("catalog_chair")?.asset?.includes("chair"));
  assert.ok(
    scene.objects.some((object: any) => object.type === "scatter" && object.params?.kit === "oak"),
    "the park is planted with real tree models from the asset library (scatter groups), not drawn shapes",
  );
});

test("naming the form (\"3d human\") does not add a second person", () => {
  const people = (prompt: string) => make(prompt).scene.objects.filter((o: any) => o.type === "character").length;
  assert.equal(people("a girl, 3d human"), 1);
  assert.equal(people("a girl, 3d human model standing"), 1);
  assert.equal(people("a human"), 1, "but a human on its own is a person");
});

test("snow or winter puts the person on snow, unless a place says otherwise", () => {
  const ground = (prompt: string) => make(prompt).scene.objects.find((o: any) => o.id === "ground") as any;
  assert.equal(ground("a girl in the snow").params?.surface, "snow");
  assert.equal(ground("a girl in winter").params?.surface, "snow");
  assert.equal(ground("it was snowing in a park").params?.surface, "grass", "a park is a park, with snow falling on it");
  assert.equal(ground("a boy on a beach while it snows").params?.surface, "sand");
});

test("a chest on a person's body is not a treasure chest, but a chest in the scene still is", () => {
  const chestAssets = (prompt: string) => make(prompt).scene.objects.filter((o: any) => String(o.asset ?? "").includes("_chest"));
  assert.equal(chestAssets("a muscular man with a big chest").length, 0, "a big chest describes the man's body");
  assert.equal(chestAssets("a woman with her hands on her chest").length, 0);
  assert.equal(chestAssets("a boy standing next to a wooden chest").length, 1);
  assert.equal(chestAssets("a pirate opening a treasure chest").length, 1);
  assert.equal(chestAssets("chest").length, 1);
});

test("things that fall get physics and something solid to land on; towers are stacked, not overlapping", () => {
  const balls = make("three red balls bounce on the ground, cartoon");
  assert.equal(balls.scene.objects.filter((o: any) => o.type === "sphere" && o.physics?.body === "dynamic").length, 3);
  assert.ok(balls.scene.objects.some((o: any) => o.physics?.body === "static"));
  const { scene } = make("a tower of five wooden crates collapses");
  const crates = scene.objects.filter((o: any) => o.type === "crate");
  assert.equal(crates.length, 5);
  assert.equal(scene.objects.some((o: any) => o.type === "asset"), false, "the tower phrase groups the crates instead of adding a second model subject");
  const ys = crates.map((c: any) => c.position[1]).sort((a: number, b: number) => a - b);
  for (let i = 1; i < ys.length; i++) assert.ok(ys[i] - ys[i - 1] >= 1, "each crate sits above the last");
  const baked = bakePhysics(analyseScene(JSON.stringify(scene), none).scene!);
  assert.ok(baked.ok);
});

test("water gets a hidden floor under it and floating things start above the surface", () => {
  const { scene, analysis } = make("a boat floats on the sea");
  const floor = scene.objects.find((o: any) => o.id === "floor");
  assert.equal(floor.visible, false);
  assert.ok(floor.position[1] < -1);
  assert.ok(analysis.ok && analysis.warnings === 0);
});

test("a place dresses the scene, but never replaces what the person asked for", () => {
  const park = make("a girl walks in a park");
  const groups = idsOf(park.scene).filter((id) => id.startsWith("scenery-"));
  assert.ok(groups.length >= 3, "a park is dressed with several groups of library models");
  assert.ok(groups.includes("scenery-oak") && groups.includes("scenery-grass"));
  assert.ok(park.notes.some((n) => n.includes("scenery models from the asset library")));
  const mine = make("two trees and a girl in a park");
  assert.equal(idsOf(mine.scene).filter((id) => /^tree\d*$/.test(id)).length, 2, "the two asked-for trees are not topped up");
});

test("speech: lines are timed one after another, voices are set, captions are on, and the video is long enough", () => {
  const { scene, analysis } = make('Anna says "Hello there, how are you today?" Ben says "Fine, thank you very much."');
  assert.equal(scene.dialogue.length, 2);
  assert.ok(scene.dialogue[1].start > scene.dialogue[0].start);
  assert.deepEqual(Object.keys(scene.voices).sort(), ["anna", "ben"]);
  assert.equal(scene.captions.enabled, true);
  const end = Math.max(...analysis.spokenLines.map((l) => l.end));
  assert.ok(scene.settings.duration >= end, `${scene.settings.duration} < ${end}`);
  const short = composeScene({ ...parseBrief('Anna says "one two three four five six seven eight nine ten eleven twelve thirteen fourteen"'), duration: 3 });
  assert.ok(short.notes.some((n) => n.includes("longer than")));
});

test("explicit prompt voice choices reach the generated scene for each named speaker", () => {
  const result = make('Anna says "Hello there." Ben says "Hi there." Use a British female voice for Anna and a male voice for Ben.');
  assert.equal(result.scene.voices.anna.voice, "british female");
  assert.equal(result.scene.voices.ben.voice, "male");
});

test("drawings: each gets a place on the page, a start time, and the page is not crowded", () => {
  const { scene, analysis } = make("a maths lesson: graph of y = x^2 - 3 from -4 to 4, then a number line from -5 to 5 marking 0 and 3, then a bar chart of cats 4, dogs 7");
  const gens = scene.objects.filter((o: any) => o.type === "generator");
  assert.equal(gens.length, 3);
  assert.equal(new Set(gens.map((g: any) => g.params.start)).size, 3, "each drawing starts at its own time");
  for (const g of gens) {
    assert.ok(Math.abs(g.position[0]) + g.size[0] / 2 <= 17, "inside the page width");
    assert.ok(g.size[0] > 1 && g.size[1] > 1);
  }
  assert.ok(analysis.ok);
  assert.ok(scene.settings.duration >= Math.max(...gens.map((g: any) => g.params.start)) + 2);
});

test("graph limits fit the curve and ignore wild values", () => {
  const sq = graphLimits("x^2 - 3", -4, 4);
  assert.ok(sq.yMin <= -3 && sq.yMax >= 13 && sq.yMax <= 20);
  assert.equal(sq.xMin, -4);
  const wave = graphLimits("sin(x)");
  assert.ok(wave.xMin < -6 && wave.xMax > 6 && wave.yMin <= -1 && wave.yMax >= 1 && wave.yMax <= 3);
  const wild = graphLimits("1/x", -5, 5);
  assert.ok(Number.isFinite(wild.yMin) && Number.isFinite(wild.yMax) && wild.yMax - wild.yMin <= 130);
  const flat = graphLimits("0", -1, 1);
  assert.ok(flat.yMax - flat.yMin >= 2);
});

test("stand-ins and assumptions are explained in plain words", () => {
  const { notes } = make("a dog and a boat");
  assert.ok(!notes.some((n) => n.includes('"dog"') && n.includes("stand-in")), "the catalogue pug model replaces the old dog stand-in");
  assert.ok(notes.some((n) => n.includes('"boat"') && n.includes("stand-in")));
});

test("too many things are cut to the limit with a note, and ids stay unique", () => {
  const brief: Brief = { ...emptyBrief(), subjects: Array.from({ length: 24 }, (_v, i) => ({ noun: i % 2 === 0 ? "ball" : "cube", count: 12, colour: i < 12 ? "#d64545" : undefined, name: undefined })) };
  const { scene, notes } = composeScene(brief);
  assert.ok(scene.objects && (scene.objects as unknown[]).length <= MAX_OBJECTS);
  const ids = idsOf(scene);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(notes.some((n) => n.includes("instead of")));
  assert.ok(analyseScene(JSON.stringify(scene), none).ok);
});

test("an unknown noun in a Brief is skipped, not a crash", () => {
  const brief: Brief = { ...emptyBrief(), subjects: [{ noun: "spaceship", count: 2 }, { noun: "girl", count: 1 }] };
  const { scene } = composeScene(brief);
  assert.deepEqual(idsOf(scene).filter((id) => id !== "ground" && !id.startsWith("scenery-")), ["girl"]);
});

test("every artistic look composes in every dimension and video format", () => {
  for (const look of ["realistic", "cartoon", "pencil", "ink", "flat", "line"] as const) {
    for (const dimension of ["1d", "2d", "3d"] as const) {
      for (const format of ["vertical", "landscape", "square"] as const) {
        const brief: Brief = { ...parseBrief("a girl walks past a tree and a ball falls"), look, dimension, format };
        const { scene } = composeScene(brief);
        assert.deepEqual([(scene.look as any)?.preset, (scene.look as any)?.dimension], [look, dimension], `${look}/${dimension}/${format}`);
        assert.equal((scene.camera as any).type, dimension === "3d" ? "perspective" : "orthographic", `${look}/${dimension}/${format}`);
        const a = analyseScene(JSON.stringify(scene), none);
        assert.ok(a.ok, `${look}/${dimension}/${format}: ${JSON.stringify(a.issues)}`);
      }
    }
  }
});

test("realistic 3D human prompts select a full-body model that matches the described person", () => {
  const girl = make("a realistic 3D girl walking through a park");
  assert.equal(girl.scene.objects.find((o: any) => o.id === "girl")?.asset, "library/people_human_02");
  const man = make("a realistic 3D man walking through a park");
  assert.equal(man.scene.objects.find((o: any) => o.id === "man")?.asset, "library/people_human_01");
  const person = make("a realistic 3D person walking through a park");
  assert.ok(["library/people_human_01", "library/people_human_02"].includes(person.scene.objects.find((o: any) => o.id === "person")?.asset));
});

test("realistic 3D human models keep their GLB asset and carry explicit appearance parameters", () => {
  const { scene, analysis } = make("a realistic 3D dark-skinned woman with long black hair wearing a red shirt and blue trousers");
  const woman = scene.objects.find((o: any) => o.id === "woman");
  assert.equal(woman.type, "character");
  assert.ok(String(woman.asset).startsWith("library/people_human_"));
  assert.equal(woman.params.skin, "#6b4226");
  assert.equal(woman.params.hair, "long");
  assert.equal(woman.params.hairColor, "#1f1f24");
  assert.equal(woman.params.shirt, "#d64545");
  assert.equal(woman.params.pants, "#3f7fd9");
  assert.deepEqual(woman.params.appearanceKeys, ["skin", "hair", "hairColor", "shirt", "pants"]);
  assert.ok(analysis.ok, JSON.stringify(analysis.issues));
});

test("the Director applies explicit human appearance to the 1D/2D figure recipe", () => {
  const { scene, analysis } = make("a 2D ink drawing of a dark-skinned girl with long black hair wearing a red dress");
  const girl = scene.objects.find((o: any) => o.generator === "figure");
  assert.equal(girl?.params?.skin, "#6b4226");
  assert.equal(girl?.params?.hair, "long");
  assert.equal(girl?.params?.hairColor, "#1f1f24");
  assert.equal(girl?.params?.shirt, "#d64545");
  assert.equal(girl?.params?.pants, "#d64545");
  assert.ok(analysis.ok, JSON.stringify(analysis.issues));
});

test("human representation follows the requested dimension without dropping the 3D GLB pipeline", () => {
  const threeD = make("a girl runs in 3D");
  const threeDGirl = threeD.scene.objects.find((o: any) => o.id === "girl");
  assert.equal(threeDGirl.type, "character");
  assert.ok(String(threeDGirl.asset).startsWith("library/people_human_"));

  const realisticTwoD = make("a realistic 2D scene of a woman walking");
  const realisticTwoDWoman = realisticTwoD.scene.objects.find((o: any) => o.id === "woman");
  assert.equal(realisticTwoDWoman.type, "character");
  assert.ok(String(realisticTwoDWoman.asset).startsWith("library/people_human_"));
  assert.ok(realisticTwoD.analysis.ok, JSON.stringify(realisticTwoD.analysis.issues));

  const twoD = make("a 2D pencil sketch of a girl walking");
  const twoDGirl = twoD.scene.objects.find((o: any) => o.id === "girl");
  assert.equal(twoDGirl.type, "generator");
  assert.equal(twoDGirl.generator, "figure");
  assert.equal(twoDGirl.asset, undefined);
  assert.equal(twoDGirl.params.style, "cartoon");
  assert.equal(twoDGirl.params.clip, "Walk");
  assert.ok(twoD.analysis.ok, JSON.stringify(twoD.analysis.issues));

  const oneD = make("a girl runs in a 1D line scene");
  const oneDGirl = oneD.scene.objects.find((o: any) => o.id === "girl");
  assert.equal(oneDGirl.type, "generator");
  assert.equal(oneDGirl.generator, "figure");
  assert.equal(oneDGirl.params.style, "stick");
  assert.equal(oneDGirl.params.clip, "Run");
  assert.ok(oneD.analysis.ok, JSON.stringify(oneD.analysis.issues));

  const twoDLine = make("a 2D line drawing of a person waving");
  const drawnPerson = twoDLine.scene.objects.find((o: any) => o.generator === "figure");
  assert.equal(drawnPerson?.params?.style, "stick");
  assert.equal(drawnPerson?.params?.clip, "Wave");
  assert.ok(twoDLine.analysis.ok, JSON.stringify(twoDLine.analysis.issues));
});

test("Director titles and name tags become true front-plane 2D overlays in a 3D scene", () => {
  const { scene } = make('a 3D ink scene of a girl walking, titled "The Journey", name tag saying "Mia"');
  assert.equal((scene.look as any).preset, "ink");
  assert.equal((scene.look as any).dimension, "3d");
  assert.deepEqual((scene.layers as any[]).map((layer) => [layer.id, layer.type, layer.plane]), [
    ["director-title", "text", "front"],
    ["director-lower-third-bg", "rect", "front"],
    ["director-lower-third", "text", "front"],
  ]);
  assert.equal((scene.animations as any[]).some((track) => track.target === "director-title" && track.property === "opacity"), false);
  assert.equal((scene.animations as any[]).some((track) => track.target === "director-lower-third" && track.property === "opacity"), false);
  assert.equal(analyseScene(JSON.stringify(scene), none).ok, true);
});
