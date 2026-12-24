import test from "node:test";
import assert from "node:assert/strict";
import { ACTIONS, CARTOONS, characterSvg, CONTROLS, LOOKS } from "./character-kit/index.ts";
import { resolveBody } from "./character-kit/body.ts";
import { parseSvg, SVG_LIMITS } from "./svg-subset.ts";
import { validateScene } from "./index.ts";

const big = { age: 70, sex: "female", weight: 1 } as const;

test("every look and action is SVG the app reads without any warning, inside its limits", () => {
  for (const look of LOOKS)
    for (const action of ACTIONS) {
      const svg = characterSvg({ look, action, person: big, time: 1.3, expression: "happy" });
      assert.ok(svg.length <= SVG_LIMITS.maxChars, `${look} ${action}: ${svg.length}`);
      assert.doesNotMatch(svg, /NaN|undefined|Infinity/);
      assert.deepEqual(parseSvg(svg).issues, [], `${look} ${action}`);
      assert.equal(
        validateScene({ version: "1.1", layers: [{ id: "who", type: "svg", svg }] }).ok,
        true,
        `${look} ${action}`,
      );
    }
});

test("the same moment always gives the same picture, and time moves it", () => {
  const at = (time: number) => characterSvg({ action: "wave", time });
  assert.equal(at(1), at(1));
  assert.notEqual(at(1), at(1.25));
});

test("children keep child proportions whatever is asked of them", () => {
  const child = resolveBody({ age: 8, muscle: 1, body: { bust: 1, butt: 1, hips: 1, chest: 1 } });
  assert.deepEqual(
    [child.sliders.bust, child.sliders.butt, child.sliders.hips, child.sliders.chest],
    [0, 0, 0, 0],
  );
  assert.equal(child.soft.bust + child.soft.butt, 0);
});

test("women and men from day one to 100 are all pictures the app reads", () => {
  for (const sex of ["female", "male"] as const)
    for (const age of [0, 0.6, 2, 8, 17, 45, 70, 100])
      for (const look of LOOKS) {
        const svg = characterSvg({ look, person: { age, sex }, fit: true });
        assert.ok(svg.length <= SVG_LIMITS.maxChars, `${sex} ${age} ${look}`);
        assert.doesNotMatch(svg, /NaN|undefined|Infinity/);
        assert.deepEqual(parseSvg(svg).issues, [], `${sex} ${age} ${look}`);
      }
});

test("a scene can put a character straight on the stage, and a flexing giant in a suit is drawable", () => {
  const scene = validateScene({
    version: "1.1",
    layers: [
      {
        id: "boss",
        type: "character",
        position: [200, 900],
        size: [10, 500],
        character: { sex: "male", heightCm: 250, muscle: 1, outfit: "suit", action: "flex" },
      },
    ],
  });
  assert.equal(scene.ok, true);
  const svg = characterSvg({
    person: { sex: "male", heightCm: 250, muscle: 1 },
    outfit: "suit",
    action: "flex",
    time: 1,
  });
  assert.deepEqual(parseSvg(svg).issues, []);
  assert.doesNotMatch(svg, /NaN|undefined|Infinity/);
});

test("no control is dead: changing any one of them changes the drawing", () => {
  const base = { person: { age: 30, sex: "female" as const }, wear: { hat: "cap" } };
  const dead: string[] = [];
  for (const [group, rules] of Object.entries(CONTROLS))
    for (const [key, rule] of Object.entries(rules as Record<string, unknown>)) {
      // a value that differs from a woman's default for this control
      const other: Record<string, string> = { facialHair: "beard", hair: "mohawk", hat: "crown" };
      const value =
        other[key] ??
        (Array.isArray(rule) ? rule[1] : typeof rule === "boolean" ? !rule : "#00ff00");
      const before = characterSvg({ ...base, time: 0.5 });
      const svg = characterSvg({
        ...base,
        time: 0.5,
        [group]: { ...(group === "wear" ? base.wear : {}), [key]: value },
      });
      if (svg === before) dead.push(`${group}.${key}`);
      assert.ok(svg.length <= SVG_LIMITS.maxChars, `${group}.${key}`);
      assert.deepEqual(parseSvg(svg).issues, [], `${group}.${key}`);
      assert.doesNotMatch(svg, /NaN|undefined|Infinity/, `${group}.${key}`);
    }
  assert.deepEqual(dead, []);
});

test("every cartoon preset is drawable, and children never get adult body shapes", () => {
  for (const cartoon of Object.keys(CARTOONS))
    assert.deepEqual(parseSvg(characterSvg({ cartoon, person: { age: 9 } })).issues, [], cartoon);
  const child = (shape?: Record<string, number>) => characterSvg({ person: { age: 9 }, shape });
  assert.equal(child({ bust: 2, butt: 2, chest: 1.8, hips: 2 }), child());
});
