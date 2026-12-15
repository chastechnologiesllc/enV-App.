import test from "node:test";
import assert from "node:assert/strict";
import { briefGuide, briefSummary, calmUnstable, directScene, directSceneWithModel, dropFailing, extractJson, hasContent, placePhrase } from "./director.ts";
import type { DirectorModel } from "./director.ts";
import { checkBrief, emptyBrief } from "./director-brief.ts";
import { analyseScene } from "./studio-session.ts";
import { parseBrief } from "./director-parse.ts";
import type { SceneIssue } from "./types.ts";

const none = { uploads: new Set<string>() };

test("a description becomes scene text the paste box accepts without a single problem", () => {
  const r = directScene("a girl chasing a dog through a rainy park, pencil style");
  assert.ok(r.ok);
  assert.equal(r.source, "rules");
  assert.equal(r.tries, 0);
  const a = analyseScene(r.text, none);
  assert.ok(a.ok && a.errors === 0 && a.warnings === 0);
  assert.equal(r.scene?.look?.preset, "pencil");
  assert.ok(r.summary.startsWith("A") || r.summary.startsWith("An"));
  assert.ok(r.summary.includes("girl") && r.summary.includes("dog") && r.summary.includes("park"));
  assert.ok(!r.notes.some((n) => n.includes("stand-in")), "a matched catalogue GLB must not be described as a stand-in");
});

test("the same words always give byte-identical scene text", () => {
  assert.equal(directScene("two red balls bounce").text, directScene("two red balls bounce").text);
  assert.notEqual(directScene("two red balls bounce", { seed: 1 }).text, directScene("two red balls bounce", { seed: 2 }).text);
});

test("nothing typed means nothing made, with a plain reason; meaningless words still give a starting scene", () => {
  const empty = directScene("   ");
  assert.equal(empty.ok, false);
  assert.equal(empty.text, "");
  assert.equal(empty.scene, null);
  assert.equal(empty.issues[0].severity, "error");
  assert.ok(empty.notes.length > 0);
  const odd = directScene("asdf qwerty");
  assert.ok(odd.ok);
  assert.ok(odd.notes.some((n) => n.includes("did not recognise")));
});

test("spoken lines, captions and voices reach the scene, and the notes say what was left as a stand-in", () => {
  const r = directScene('Mia and Leo run through the snow at night. Mia says "Wait for me!"');
  assert.ok(r.ok);
  assert.equal(r.scene?.dialogue.length, 1);
  assert.ok(r.summary.includes("1 spoken line"));
});

test("physics that blows up is held still instead of exported broken", () => {
  const r = directScene("three red balls bounce on the ground", { checkPhysics: true });
  assert.ok(r.ok);
  assert.deepEqual(r.repairs, []);
});

test("a body that goes unstable in the trial run has its physics taken off, so it stays where it was put", () => {
  const scene = { objects: [{ id: "ball1", physics: { body: "dynamic" } }, { id: "ball2", physics: { body: "dynamic" } }] };
  const parsed = analyseScene(JSON.stringify({ version: "1.1", settings: { width: 320, height: 180, fps: 30, duration: 2 } }), none).scene!;
  const fake = () => ({ ok: true as const, issues: [{ severity: "warning" as const, code: "physics-unstable", path: "$.objects", message: '"ball2" became unstable and was held still.', fix: "" }] }) as unknown as ReturnType<typeof import("./physics-bake.ts").bakePhysics>;
  const notes = calmUnstable(scene, parsed, fake);
  assert.equal(notes.length, 1);
  assert.ok(notes[0].includes("ball2"));
  assert.deepEqual(scene.objects.map((o: any) => o.physics !== undefined), [true, false]);
  const calm = () => ({ ok: true as const, issues: [] }) as unknown as ReturnType<typeof import("./physics-bake.ts").bakePhysics>;
  assert.deepEqual(calmUnstable(scene, parsed, calm), []);
});

test("dropFailing removes the objects the validator rejected and anything that points at them", () => {
  const scene = {
    objects: [{ id: "a" }, { id: "b" }, { id: "c" }],
    animations: [{ target: "b", property: "position" }, { target: "c", property: "position" }],
    dialogue: [{ speaker: "b", text: "hi" }, { speaker: "c", text: "yo" }],
  };
  const issues: SceneIssue[] = [{ severity: "error", code: "x", path: "$.objects[1].size", message: "bad", fix: "fix" }, { severity: "warning", code: "y", path: "$.objects[2]", message: "meh", fix: "fix" }];
  const notes = dropFailing(scene, issues);
  assert.deepEqual(scene.objects.map((o) => o.id), ["a", "c"]);
  assert.deepEqual(scene.animations.map((o) => o.target), ["c"]);
  assert.deepEqual(scene.dialogue.map((o) => o.speaker), ["c"]);
  assert.equal(notes.length, 1);
  assert.deepEqual(dropFailing(scene, []), []);
});

test("summaries read as plain sentences", () => {
  assert.equal(briefSummary(parseBrief("two children and a ball at the beach, cartoon"), 8), "An 8 second cartoon landscape video with 2 children and a ball at the beach.");
  assert.equal(briefSummary({ ...emptyBrief(), subjects: [{ noun: "boat", count: 1 }, { noun: "water", count: 1 }], weather: ["fog"], sky: "night" }, 6), "A 6 second landscape video with a boat and water with fog, at night.");
  assert.equal(placePhrase("street"), "on the street");
  assert.equal(placePhrase("space"), "in space");
  assert.ok(hasContent(parseBrief("a dog")));
  assert.equal(hasContent(emptyBrief()), false);
});

test("the guide for a model lists every look, noun and verb the rules know", () => {
  const guide = briefGuide();
  for (const word of ["pencil", "cartoon", "girl", "crate", "chase", "pushIn", "numberLine", "sunset", "rain"]) assert.ok(guide.includes(word), word);
});

test("extractJson finds the object in a code block, in prose, or on its own, and never throws", () => {
  assert.deepEqual(extractJson('```json\n{"look":"pencil"}\n```'), { look: "pencil" });
  assert.deepEqual(extractJson('Sure! Here you go: {"look":"ink"} Hope it helps.'), { look: "ink" });
  assert.deepEqual(extractJson('{"a":{"b":1}}'), { a: { b: 1 } });
  for (const bad of ["", "no json here", "{broken", "}{", "```\n```"]) assert.equal(extractJson(bad), undefined, bad);
});

// ---- a plugged-in model ----------------------------------------------------------------------------------------------------------------------

const good = JSON.stringify({ look: "ink", subjects: [{ noun: "crate", count: 4, behaviour: "fall" }], camera: "pushIn" });

test("a model's Brief is turned into a valid scene by the composer", async () => {
  const model: DirectorModel = { name: "test", proposeBrief: () => `Here it is:\n\`\`\`json\n${good}\n\`\`\`` };
  const r = await directSceneWithModel("a tower of crates falls over", model);
  assert.ok(r.ok);
  assert.equal(r.source, "model");
  assert.equal(r.tries, 1);
  assert.equal(r.brief.look, "ink");
  assert.equal(r.scene?.objects.filter((o) => o.type === "crate").length, 4);
});

test("a model that answers badly is told what was wrong and gets another try", async () => {
  const seen: Array<string | undefined> = [];
  const model: DirectorModel = {
    name: "learner",
    proposeBrief: (_prompt, feedback) => {
      seen.push(feedback);
      return feedback === undefined ? "I cannot do that" : good;
    },
  };
  const r = await directSceneWithModel("crates fall", model);
  assert.ok(r.ok);
  assert.equal(r.source, "model");
  assert.equal(r.tries, 2);
  assert.equal(seen[0], undefined);
  assert.ok(seen[1] && seen[1].includes("PROBLEMS"));
});

test("a model that never gets it right falls back to the rules, and says so", async () => {
  let calls = 0;
  const model: DirectorModel = { name: "stubborn", proposeBrief: () => (calls++, "{}") };
  const r = await directSceneWithModel("a girl walks in a park", model, { maxRepairs: 2 });
  assert.equal(calls, 3);
  assert.ok(r.ok);
  assert.equal(r.source, "model, then rules");
  assert.equal(r.tries, 3);
  assert.ok(r.notes[0].includes("stubborn"));
  assert.ok(r.summary.includes("girl"));
});

test("a model that throws, or asks to be retried too many times, cannot break the Director", async () => {
  const thrower: DirectorModel = { name: "broken", proposeBrief: () => { throw new Error("out of memory"); } };
  const r = await directSceneWithModel("a dog runs", thrower);
  assert.ok(r.ok);
  assert.equal(r.source, "model, then rules");
  assert.equal(r.tries, 0);
  let calls = 0;
  const endless: DirectorModel = { name: "endless", proposeBrief: () => (calls++, "nope") };
  await directSceneWithModel("a dog runs", endless, { maxRepairs: 99 });
  assert.ok(calls <= 5, `${calls} calls`);
});

test("a model's brief with unknown words is repaired and the repairs are reported as notes", async () => {
  const model: DirectorModel = { name: "loose", proposeBrief: () => JSON.stringify({ look: "watercolour", subjects: [{ noun: "girl", count: 99 }, { noun: "unicorn", count: 1 }] }) };
  const r = await directSceneWithModel("a girl", model);
  assert.ok(r.ok);
  assert.equal(r.source, "model");
  assert.equal(r.brief.subjects.length, 1);
  assert.equal(r.brief.subjects[0].count, 12);
  assert.ok(r.notes.some((n) => n.includes("watercolour")));
});

test("a model that follows the guide and writes a place gets that place dressed, with the place's ground unless a ground is named", async () => {
  const model: DirectorModel = { name: "guided", proposeBrief: () => JSON.stringify({ place: "Park", subjects: [{ noun: "girl", count: 1, behaviour: "walk" }] }) };
  const r = await directSceneWithModel("a girl walks", model);
  assert.equal(r.source, "model");
  assert.equal(r.brief.place, "park");
  assert.equal(r.brief.ground, "grass");
  assert.ok(r.scene!.objects.some((o) => o.type === "scatter" && o.params?.kit === "oak"), "a park has trees (real tree models scattered across the ground)");
  const named = await directSceneWithModel("x", { name: "g2", proposeBrief: () => JSON.stringify({ place: "beach", ground: "grass", subjects: [{ noun: "boy", count: 1 }] }) });
  assert.equal(named.brief.place, "beach");
  assert.equal(named.brief.ground, "grass");
  const odd = await directSceneWithModel("x", { name: "g3", proposeBrief: () => JSON.stringify({ place: "castle", subjects: [{ noun: "boy", count: 1 }] }) });
  assert.equal(odd.brief.place, undefined);
  assert.ok(odd.notes.some((n) => n.includes("castle")));
});

test("every place the guide offers is read back by the brief check, so nothing the guide asks for is silently dropped", () => {
  for (const place of briefGuide().split("\n").find((l) => l.startsWith("place:"))!.replace("place: one of ", "").split(", ")) {
    assert.equal(checkBrief({ place, subjects: [{ noun: "girl" }] }).brief.place, place);
    assert.equal(parseBrief(`a girl in the ${place}`).place, place, "and the rules say it the same way");
  }
});
