import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { NEUTRAL_TUNE, TUNE_MAX, TUNE_MIN, bodyMassKg, boneShapes, extentY, heightFactor, isNeutralTune, massFactor, mergeTunes, personBox, shapeBody, tuneSkeleton } from "./body-tune.ts";
import type { BodyTune } from "./body-tune.ts";
import { readSkinnedMeshes } from "./glb-skin-reader.ts";
import { bindSkeletonFromGlb, prepareHumanoid } from "./humanoid-retarget.ts";
import { bodyWordsFrom } from "./director-body-words.ts";
import { hexToLinear, linearToHex } from "./colour-math.ts";
import { MIN_SHOT_DISTANCE, frameSubjects } from "./shot-framing.ts";

const tuned = (part: Partial<BodyTune>): BodyTune => mergeTunes(part);

// ---- the numbers -----------------------------------------------------------------------------------------------------------------------

test("tunes multiply, ignore what is not a number, and stay in the range a body can take", () => {
  assert.ok(isNeutralTune(mergeTunes()));
  assert.ok(isNeutralTune(mergeTunes(undefined, {})));
  assert.equal(mergeTunes({ chest: 1.5 }, { chest: 1.2 }).chest, 1.8, "a preset and a person's own adjustment multiply");
  assert.equal(mergeTunes({ chest: Number.NaN, waist: Infinity, hips: "wide" as unknown as number }).chest, 1);
  assert.equal(mergeTunes({ legLength: 99 }).legLength, TUNE_MAX);
  assert.equal(mergeTunes({ legLength: 0 }).legLength, TUNE_MIN);
  assert.equal(Object.isFrozen(NEUTRAL_TUNE), true);
  assert.deepEqual(mergeTunes({ chest: 2 }, { chest: 0.5 }), mergeTunes(), "going up then down by the same amount is no change");
});

test("height, weight and the box round a person follow the adjustments in the right direction", () => {
  assert.ok(Math.abs(heightFactor(NEUTRAL_TUNE) - 1) < 1e-9, "the stock body is exactly 1");
  assert.ok(heightFactor(tuned({ legLength: 1.3 })) > heightFactor(tuned({ torsoLength: 1.3 })), "legs are a bigger share of a person than the trunk");
  assert.ok(heightFactor(tuned({ legLength: 0.7 })) < 1);
  assert.ok(Math.abs(massFactor(NEUTRAL_TUNE) - 1) < 1e-9);
  assert.ok(massFactor(tuned({ chest: 1.4, waist: 1.4, hips: 1.4 })) > 1.2);
  assert.ok(massFactor(tuned({ chest: 0.7, waist: 0.7, hips: 0.7 })) < 0.9);
  assert.equal(bodyMassKg(1.75, NEUTRAL_TUNE), 70, "a 1.75 m adult is 70 kg");
  assert.equal(bodyMassKg(3.5, NEUTRAL_TUNE), 560, "twice the size is eight times the weight");
  assert.ok(bodyMassKg(1.1, NEUTRAL_TUNE) < 20, "a child is light");
  const stock = personBox(1.81, NEUTRAL_TUNE, NEUTRAL_TUNE);
  assert.ok(Math.abs(stock.height - 1.81) < 1e-9);
  const broad = personBox(1.81, NEUTRAL_TUNE, tuned({ shoulderWidth: 1.4, chest: 1.3 }));
  assert.ok(broad.width > stock.width * 1.3 && broad.depth > stock.depth && broad.massKg > stock.massKg);
  const longLegged = personBox(1.81, NEUTRAL_TUNE, tuned({ legLength: 1.25 }));
  assert.ok(longLegged.height > stock.height * 1.1, "longer legs make a taller person");
  const giant = personBox(5.5, NEUTRAL_TUNE, NEUTRAL_TUNE);
  assert.ok(giant.width > 1.2 && giant.massKg > 1500, `a 5.5 m giant is wide and heavy (${giant.width} m, ${giant.massKg} kg)`);
});

// ---- the real people models ------------------------------------------------------------------------------------------------------------

const folder = new URL("../../../training/data/env-assets/converted/", import.meta.url);
for (const file of ["people_human_01.glb", "people_human_02.glb"]) {
  const url = new URL(file, folder);
  test(`${file}: a neutral tune changes nothing, and each adjustment moves the real skin the way its name says`, { skip: !existsSync(url) }, () => {
    const bytes = new Uint8Array(readFileSync(url));
    const skin = bindSkeletonFromGlb(bytes);
    assert.ok(skin.ok);
    const prepared = prepareHumanoid(skin.bind);
    assert.ok(prepared.ok);
    const rig = prepared.humanoid;
    const meshes = readSkinnedMeshes(bytes);
    assert.ok(meshes.length > 0);
    const body = meshes.reduce((a, b) => (b.positions.length > a.positions.length ? b : a));
    const shape = (tune: BodyTune) => {
      const shapes = boneShapes(rig, tune);
      const sk = tuneSkeleton(rig, shapes, tune);
      return shapeBody(body, shapes, sk.delta);
    };
    const stock = extentY(body.positions);
    const stockHeight = stock.maxY - stock.minY;
    const neutral = shape(NEUTRAL_TUNE);
    for (let i = 0; i < body.positions.length; i++) assert.ok(Math.abs((neutral.final[i] as number) - (body.positions[i] as number)) < 1e-4, `vertex value ${i} moved`);

    // every number in the skin is finite, whatever the tune
    for (const t of [tuned({ chest: 2.5, legLength: 0.4, headSize: 2.5 }), tuned({ waist: 0.4, armGirth: 2.5, footSize: 2 })]) {
      const out = shape(t);
      assert.ok(out.final.every(Number.isFinite) && out.rest.every(Number.isFinite));
    }

    // longer legs make the person taller by about what the height table says, and the feet stay on the floor
    for (const legLength of [0.8, 1.25]) {
      const t = tuned({ legLength });
      const { minY, maxY } = extentY(shape(t).final);
      const expected = stockHeight * heightFactor(t);
      assert.ok(Math.abs((maxY - minY) / expected - 1) < 0.03, `legLength ${legLength}: ${(maxY - minY).toFixed(3)} m, table says ${expected.toFixed(3)} m`);
      assert.ok(Math.abs(minY - stock.minY) < 0.02, `the soles stay at the floor (${minY.toFixed(3)} vs ${stock.minY.toFixed(3)})`);
    }
    // a bigger head makes the person taller, a broader chest does not
    assert.ok(extentY(shape(tuned({ headSize: 1.5 })).final).maxY > stock.maxY + 0.03);
    assert.ok(Math.abs(extentY(shape(tuned({ chest: 1.4 })).final).maxY - stock.maxY) < 0.01);

    // the chest tune widens the trunk at chest height and leaves the legs and the head where they were
    const widthAt = (positions: ArrayLike<number>, y0: number, y1: number): number => {
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = 0; i < positions.length; i += 3) {
        const y = positions[i + 1] as number;
        if (y < y0 || y > y1) continue;
        lo = Math.min(lo, positions[i] as number);
        hi = Math.max(hi, positions[i] as number);
      }
      return hi - lo;
    };
    const chestY0 = stock.minY + stockHeight * 0.68;
    const chestY1 = stock.minY + stockHeight * 0.76;
    const wide = shape(tuned({ chest: 1.4 })).final;
    assert.ok(widthAt(wide, chestY0, chestY1) > widthAt(body.positions, chestY0, chestY1) * 1.1, "a broader chest is wider at chest height");
    const shinY1 = stock.minY + stockHeight * 0.2;
    assert.ok(Math.abs(widthAt(wide, stock.minY, shinY1) - widthAt(body.positions, stock.minY, shinY1)) < 0.02, "and the shins are unchanged");
  });
}

// ---- the words -------------------------------------------------------------------------------------------------------------------------

test("words about a body become the same numbers as typing them in the scene file", () => {
  const w = bodyWordsFrom("a tall boy with a big chest and very long legs, wearing a hoodie and shorts");
  assert.ok((w.tune?.chest ?? 1) > 1.2, "big chest");
  assert.ok((w.tune?.legLength ?? 1) > (w.tune?.chest ?? 1), "very long is more than big");
  assert.equal(w.top, "longsleeve");
  assert.equal(w.bottom, "shorts");
  assert.deepEqual(bodyWordsFrom("a boy standing"), {}, "nothing to change");
  assert.deepEqual(bodyWordsFrom("a boy standing"), bodyWordsFrom("a boy standing"), "the same words give the same answer");
  const small = bodyWordsFrom("a small waist");
  assert.ok((small.tune?.waist ?? 1) < 1);
  assert.ok(Object.values(bodyWordsFrom("an enormous huge massive broad chest").tune ?? {}).every((v) => v >= TUNE_MIN && v <= TUNE_MAX), "never past what a body can take");
  assert.equal(bodyWordsFrom("2 m tall").height, 2);
  assert.doesNotThrow(() => bodyWordsFrom(""));
  assert.doesNotThrow(() => bodyWordsFrom("\u0000 ¯\\_(ツ)_/¯ " + "very ".repeat(500)));
});

// ---- colour and framing ----------------------------------------------------------------------------------------------------------------

test("colours convert to linear light and back without drifting", () => {
  for (const hex of ["#000000", "#ffffff", "#8b6b4a", "#3366cc", "#fedcba"]) assert.equal(linearToHex(hexToLinear(hex)), hex);
  assert.deepEqual(hexToLinear("not a colour"), hexToLinear("#808080"), "a bad value is grey, not a crash");
  assert.equal(linearToHex([2, -1, 0.5]).length, 7, "out-of-range light is clamped");
  assert.ok(hexToLinear("#808080")[0] < 0.25, "mid grey is dark in linear light");
});

test("the camera stands far enough back to fit a person, and never inside them", () => {
  const boy = frameSubjects({ height: 1.4, width: 0.8, fov: 40, aspect: 9 / 16 });
  const giant = frameSubjects({ height: 5.5, width: 2, fov: 40, aspect: 9 / 16 });
  assert.ok(boy.distance >= MIN_SHOT_DISTANCE);
  assert.ok(giant.distance > boy.distance * 3, "a giant needs a camera several times further away");
  const tanHalf = Math.tan((40 * Math.PI) / 360);
  const filled = 1.4 / (2 * boy.distance * tanHalf);
  assert.ok(filled > 0.3 && filled < 0.8, `the boy fills ${(filled * 100).toFixed(0)} % of the frame`);
  const crowd = frameSubjects({ height: 1.7, width: 12, fov: 40, aspect: 9 / 16 });
  assert.ok(crowd.distance > frameSubjects({ height: 1.7, width: 1, fov: 40, aspect: 9 / 16 }).distance, "a wide group is further back than one person");
  for (const bad of [Number.NaN, -3, 1e9]) {
    const f = frameSubjects({ height: bad, width: bad, fov: bad, aspect: bad });
    assert.ok(Number.isFinite(f.distance) && f.distance >= MIN_SHOT_DISTANCE && Number.isFinite(f.eye) && Number.isFinite(f.lookAt));
  }
});
