import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { createFrameSampler } from "./frame-state.ts";
import { renderSprite, spriteCount, spriteIndex } from "./kits/sprite.ts";
import { analyseScene } from "./studio-session.ts";

const env = { uploads: new Set<string>() };
const scene = (layer: Record<string, unknown>) =>
  JSON.stringify({
    version: "1.1",
    settings: { width: 720, height: 1280, fps: 24, duration: 4 },
    layers: [{ id: "a", type: "animal", ...layer }],
  });

test("an animal layer is read, placed by its feet and carried into each frame", () => {
  const read = analyseScene(scene({ animal: "dog", pose: "walk" }), env);
  assert.equal(read.ok, true, read.issues.map((i) => i.message).join(" "));
  assert.equal(read.warnings, 0);
  const layer = read.scene!.layers[0];
  assert.deepEqual(layer.anchor, [0.5, 0.93]);
  assert.equal(createFrameSampler(read.scene!)(0).layers[0].animal, "dog");
});

test("an animal that is not built is an error, never a different animal", () => {
  for (const animal of ["python", "dragon"]) {
    const read = analyseScene(scene({ animal }), env);
    assert.equal(read.ok, false, animal);
  }
  assert.equal(analyseScene(scene({}), env).ok, false);
});

test("walking and flying use several pictures that loop", () => {
  assert.equal(spriteCount({ animal: "dog" }), 1);
  assert.equal(spriteCount({ animal: "dog", pose: "walk" }), 12);
  assert.equal(spriteCount({ animal: "eagle", pose: "fly" }), 10);
  assert.equal(spriteIndex(12, "walk", 0), 0);
  assert.ok(spriteIndex(12, "walk", 0.5) > 0);
});

test("animal pictures are see-through around the animal", () => {
  const { rgba } = renderSprite({ animal: "cat", look: "flat" }, 120, 100, 0);
  assert.equal(rgba[3], 0);
  assert.ok(rgba.some((v, i) => i % 4 === 3 && v === 255));
});

test("the example animal scenes have no mistakes", () => {
  const dir = new URL("../../../apps/shared/scene-studio/scenes/animals/", import.meta.url);
  for (const name of readdirSync(dir)) {
    const read = analyseScene(readFileSync(new URL(name, dir), "utf8"), env);
    assert.equal(
      read.errors + read.warnings,
      0,
      `${name}: ${read.issues.map((i) => i.message).join(" ")}`,
    );
  }
});
