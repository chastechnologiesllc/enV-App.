import assert from "node:assert/strict";
import { test } from "node:test";
import { renderAnimal, resolveAnimal } from "./animals.ts";
import { buildBird } from "./bird.ts";
import { BIRDS } from "./birds.ts";
import { SWIMMERS } from "./fishes.ts";
import { buildSwimmer } from "./swimmer.ts";
import { catalogue } from "./catalogue.ts";
import { buildAnimal } from "./quadruped.ts";
import { SPECIES } from "./species.ts";

const size = { width: 64, height: 64 };
const covered = (input: Record<string, unknown>) => {
  const { depth } = renderAnimal({ look: "flat", ...input }, size);
  return depth.reduce((n, d) => n + (d > -Infinity ? 1 : 0), 0);
};
const shape = (input: Record<string, unknown>) => {
  const { request } = resolveAnimal(input);
  assert.ok(request && request.kit === "four-legged");
  return request.shape;
};

test("every species, breed and variant draws something", () => {
  for (const [name, species] of Object.entries(SPECIES)) {
    assert.ok(covered({ animal: name }) > 50, name);
    for (const form of Object.keys(species.forms ?? {}))
      assert.ok(covered({ animal: name, variant: form }) > 50, `${name} ${form}`);
    for (const variant of ["female", "young", "giant"])
      assert.ok(covered({ animal: name, variant }) > 30, `${name} ${variant}`);
    for (const coat of Object.keys(species.coats ?? {}))
      assert.equal(shape({ animal: name, coat }).coat, coat);
  }
});

test("every part has its own label", () => {
  for (const name of Object.keys(SPECIES)) {
    const parts = buildAnimal({ species: name, variant: "male", pose: "stand", step: 0 }).parts.map(
      (p) => p.name,
    );
    assert.equal(new Set(parts).size, parts.length, name);
    for (const part of [
      "skull",
      "left-eye",
      "right-ear",
      "front-left-paw",
      "hind-right-paw",
    ].filter((p) => !(p.endsWith("paw") && SPECIES[name].legs[2] === "hoof")))
      assert.ok(parts.includes(part) || parts.includes(`${part}-tip`), `${name} ${part}`);
  }
});

test("everyday words find the right kit", () => {
  assert.deepEqual(
    [shape({ animal: "Puppy" }).species, shape({ animal: "Puppy" }).variant],
    ["dog", "young"],
  );
  assert.equal(shape({ animal: "lioness" }).variant, "female");
  assert.equal(shape({ animal: "dog", variant: "African" }).form, "africanis");
  assert.equal(shape({ animal: "polar bear" }).form, "polar");
  assert.equal(shape({ animal: "african wild dog" }).species, "african-wild-dog");
  assert.equal(resolveAnimal({ animal: "kitten" }).request?.kit, "cat");
});

test("an animal that is not built is never swapped for another", () => {
  assert.match(resolveAnimal({ animal: "python" }).notes[0], /no kit yet/);
  assert.match(resolveAnimal({ animal: "dragon" }).notes[0], /Unknown animal/);
  assert.throws(() => renderAnimal({ animal: "python" }, size), /no kit yet/);
});

test("walking moves the legs and loops", () => {
  const at = (step: number) =>
    renderAnimal({ animal: "horse", pose: "walk", step, look: "flat", turn: 0 }, size).rgba;
  assert.notDeepEqual(at(0), at(0.3));
  assert.deepEqual(at(0), at(1));
});

test("the list has no duplicates and marks what is ready", () => {
  const all = catalogue();
  assert.equal(new Set(all.map((e) => e.name)).size, all.length);
  assert.equal(
    all.filter((e) => e.status === "ready").length,
    Object.keys(SPECIES).length + Object.keys(BIRDS).length + Object.keys(SWIMMERS).length + 1,
  );
});

const bird = (input: Record<string, unknown>) => {
  const { request, notes } = resolveAnimal(input);
  assert.ok(request && request.kit === "bird");
  return { ...request.shape, notes };
};

test("every bird, sex, age and coat draws something", () => {
  for (const [key, data] of Object.entries(BIRDS)) {
    const name = key.replace(/-/g, " ");
    for (const variant of ["male", "female", "young"])
      assert.ok(covered({ animal: name, variant }) > 30, `${name} ${variant}`);
    for (const pose of data.flightless ? ["walk"] : ["walk", "fly"])
      assert.ok(covered({ animal: name, pose }) > 30, `${name} ${pose}`);
    for (const coat of Object.keys(data.coats ?? {}))
      assert.equal(bird({ animal: name, coat }).coat, coat);
  }
});

test("bird words find the right bird", () => {
  assert.equal(bird({ animal: "chicken" }).variant, "female");
  assert.equal(bird({ animal: "rooster" }).variant, "male");
  assert.equal(bird({ animal: "duckling" }).variant, "young");
  assert.equal(bird({ animal: "mallard" }).coat, "mallard");
  assert.equal(bird({ animal: "eagle", pose: "flying" }).pose, "fly");
});

test("birds that cannot fly say so", () => {
  for (const animal of ["ostrich", "penguin", "chick"]) {
    const shape = bird({ animal, pose: "fly" });
    assert.equal(shape.pose, "stand", animal);
    assert.match(shape.notes[0], /cannot fly/);
  }
});

test("wings beat, and every bird part has its own label", () => {
  const at = (step: number) =>
    renderAnimal({ animal: "eagle", pose: "fly", step, look: "flat" }, size).rgba;
  assert.notDeepEqual(at(0.25), at(0.75));
  assert.deepEqual(at(0), at(1));
  for (const species of Object.keys(BIRDS)) {
    for (const pose of ["stand", "fly"] as const) {
      const parts = buildBird({ species, variant: "male", pose, step: 0 }).parts.map((p) => p.name);
      assert.equal(new Set(parts).size, parts.length, `${species} ${pose}`);
      for (const part of ["head", "body", "left-eye", "right-tarsus"])
        assert.ok(parts.includes(part), `${species} ${part}`);
    }
  }
});

const swimmer = (input: Record<string, unknown>) => {
  const { request, notes } = resolveAnimal(input);
  assert.ok(request && request.kit === "swimmer");
  return { ...request.shape, turn: request.turn, notes };
};

test("every fish and sea mammal draws, and each part has its own label", () => {
  for (const key of Object.keys(SWIMMERS)) {
    const name = key.replace(/-/g, " ");
    assert.ok(covered({ animal: name }) > 20, name);
    const parts = buildSwimmer({
      species: key,
      variant: "male",
      pose: "swim",
      step: 0.2,
    }).parts.map((p) => p.name);
    assert.equal(new Set(parts).size, parts.length, name);
    assert.ok(parts.includes("left-eye") && parts.includes("right-eye"), name);
  }
});

test("water words find the right animal, and swimming moves the body", () => {
  assert.equal(swimmer({ animal: "whale" }).species, "blue-whale");
  assert.equal(swimmer({ animal: "killer whale" }).species, "orca");
  assert.equal(swimmer({ animal: "shark", variant: "fry" }).variant, "young");
  assert.equal(swimmer({ animal: "salmon", pose: "swimming" }).pose, "swim");
  assert.match(swimmer({ animal: "salmon", pose: "fly" }).notes[0], /only swim/);
  const at = (step: number) =>
    renderAnimal({ animal: "dolphin", pose: "swim", step, look: "flat" }, size).rgba;
  assert.notDeepEqual(at(0.25), at(0.75));
  assert.deepEqual(at(0), at(1));
});
