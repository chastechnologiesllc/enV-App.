import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildCat,
  CAT_COATS,
  CAT_LABEL,
  CAT_POSES,
  CAT_VARIANTS,
  renderCat,
  resolveCat,
} from "./cat.ts";
import { LOOKS } from "./kit-render.ts";

const size = { width: 96, height: 96 };
const inked = (rgba: Uint8ClampedArray) => {
  let n = 0;
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] > 0) n++;
  return n;
};

test("loose words from a small model resolve to a real cat", () => {
  const { request, notes } = resolveCat({
    variant: "Baby",
    coat: "orange",
    pose: "sitting",
    look: "2.5D",
    turn: "front",
  });
  assert.deepEqual(request, {
    variant: "kitten",
    coat: "ginger",
    pose: "sit",
    look: "realistic",
    turn: 90,
  });
  assert.equal(notes.length, 0);
});

test("unknown words fall back and say so", () => {
  const { request, notes } = resolveCat({ coat: "purple", turn: "upwards" });
  assert.equal(request.coat, "tabby");
  assert.equal(request.turn, 60);
  assert.equal(notes.length, 2);
});

test("an African wildcat is sandy unless told otherwise", () => {
  assert.equal(resolveCat({ variant: "african" }).request.coat, "sand");
});

test("every part is labelled once", () => {
  for (const variant of CAT_VARIANTS) {
    for (const pose of CAT_POSES) {
      const names = buildCat({ variant, pose, coat: "tabby" }).parts.map((p) => p.name);
      assert.equal(new Set(names).size, names.length);
      for (const name of [
        "skull",
        "left-ear",
        "right-eye",
        "front-left-paw",
        "hind-right-paw",
        "tail-12",
      ])
        assert.ok(names.includes(name), name);
    }
  }
  assert.equal(CAT_LABEL.id, "animal/cat");
});

test("every variant, coat, pose and look draws something", () => {
  for (const variant of CAT_VARIANTS)
    assert.ok(
      inked(renderCat({ variant }, { ...size, background: null, shadow: false }).rgba) > 200,
      variant,
    );
  for (const coat of CAT_COATS)
    assert.ok(
      inked(renderCat({ coat }, { ...size, background: null, shadow: false }).rgba) > 200,
      coat,
    );
  for (const look of LOOKS) {
    for (const pose of CAT_POSES)
      assert.ok(
        renderCat({ look, pose }, size).depth.some((d) => d > -Infinity),
        `${look} ${pose}`,
      );
  }
});

test("the same request gives the same pixels, and 360 is 0", () => {
  const a = renderCat({ turn: 0 }, size).rgba;
  assert.deepEqual(renderCat({ turn: 360 }, size).rgba, a);
  assert.notDeepEqual(renderCat({ turn: 90 }, size).rgba, a);
});

test("a kitten is smaller than a giant at the same scale", () => {
  const at = (variant: string) =>
    inked(
      renderCat(
        { variant },
        { width: 240, height: 240, pxPerCm: 2.5, background: null, shadow: false },
      ).rgba,
    );
  assert.ok(at("giant") > at("kitten") * 6);
});
