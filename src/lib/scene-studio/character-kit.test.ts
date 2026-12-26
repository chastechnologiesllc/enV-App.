import { ADULT } from "./character-kit/motion.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {
  ACTIONS,
  CARTOONS,
  characterSvg,
  CONTROLS,
  LOOKS,
  motionAt,
} from "./character-kit/index.ts";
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

test("moves ease from one action to the next: no joint ever snaps", () => {
  const beats = [
    { at: 0, action: "idle" },
    { at: 1, action: "flex" },
    { at: 2.5, action: "walk" },
    { at: 4, action: "think" },
    { at: 5.5, action: "jump" },
  ] as const;
  let before = motionAt(beats, 0, 3);
  for (let i = 1; i <= 7 * 60; i++) {
    const now = motionAt(beats, i / 60, 3);
    for (const joint of ["upperR", "foreR", "upperL", "foreL", "head", "sway", "dip"] as const) {
      assert.ok(Math.abs(now[joint] - before[joint]) < 26, `${joint} jumped at ${i / 60}s`);
    }
    assert.ok(Math.abs(now.hop - before.hop) < 45, `hop jumped at ${i / 60}s`);
    before = now;
  }
});

test("legs bend, steps lift, eyes blink and a performance is one scene layer", () => {
  assert.ok(motionAt([{ at: 0, action: "jump" }], 0.3, 1).dip > 0.5);
  assert.ok(
    motionAt([{ at: 0, action: "walk" }], 1.3, 1).liftL +
      motionAt([{ at: 0, action: "walk" }], 1.3, 1).liftR >
      0.3,
  );
  assert.ok(Array.from({ length: 600 }, (_, i) => motionAt([], i / 60, 1).blink).some(Boolean));
  const scene = validateScene({
    version: "1.1",
    layers: [
      {
        id: "a",
        type: "character",
        position: [200, 900],
        size: [10, 500],
        character: {
          timeline: [
            { at: 0, action: "idle" },
            { at: 1, action: "wave" },
          ],
        },
      },
    ],
  });
  assert.equal(scene.ok, true);
  for (const action of ACTIONS)
    assert.deepEqual(
      parseSvg(characterSvg({ action, time: 1.4, person: { sex: "male" } })).issues,
      [],
      action,
    );
});

test("physics: a hard push topples, the person gets up, and weight and age matter", () => {
  const pushes = [{ at: 0.5, force: 3 }];
  const run = (t: number, body = ADULT, force = pushes) =>
    motionAt([], t, 1, body, { pushes: force });
  const states = Array.from({ length: 8 * 20 }, (_, i) => run(i / 20).balance);
  assert.deepEqual([...new Set(states)], ["standing", "falling", "down", "rising"]);
  assert.equal(states.at(-1), "standing");
  assert.ok(
    Math.max(...Array.from({ length: 60 }, (_, i) => run(i / 20).tilt)) >= 89,
    "lands flat, never through the floor",
  );
  const nudge = [{ at: 0.5, force: 1.6 }];
  const fell = (body: typeof ADULT) =>
    Array.from(
      { length: 40 },
      (_, i) => motionAt([], i / 20, 1, body, { pushes: nudge }).balance,
    ).includes("falling");
  assert.equal(fell(ADULT), false, "an adult keeps balance");
  assert.equal(fell({ ...ADULT, age: 85 }), true, "a very old person does not");
  const top = (body: typeof ADULT) =>
    Math.max(
      ...Array.from(
        { length: 120 },
        (_, i) => motionAt([{ at: 0, action: "jump" }], i / 60, 1, body).hop,
      ),
    );
  assert.ok(top(ADULT) > top({ ...ADULT, massKg: 110 }) && top(ADULT) > top({ ...ADULT, age: 78 }));
  assert.ok(Math.abs(motionAt([], 3, 1, ADULT, { wind: 1 }).cloth) > 8);
  const old = { ...ADULT, age: 82, heightCm: 160, massKg: 56 };
  assert.ok(
    !Array.from(
      { length: 60 },
      (_, i) => motionAt([], i / 20, 1, old, { pushes: [{ at: 0.5, force: 0.6 }] }).balance,
    ).includes("falling"),
    "a light nudge",
  );
  assert.deepEqual(
    parseSvg(characterSvg({ pushes, time: 1.2, wear: { top: "dress" }, wind: -1 })).issues,
    [],
  );
});
