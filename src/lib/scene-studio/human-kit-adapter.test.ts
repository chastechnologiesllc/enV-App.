import test from "node:test";
import assert from "node:assert/strict";
import { inspectSuppliedHumanKit, selectHumanKitAdultAnimationNames } from "./human-kit-adapter.ts";

function makeGlb(document: unknown): Uint8Array {
  let json = JSON.stringify(document);
  while (new TextEncoder().encode(json).byteLength % 4) json += " ";
  const jsonBytes = new TextEncoder().encode(json);
  const bytes = new Uint8Array(20 + jsonBytes.byteLength);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, bytes.byteLength, true);
  view.setUint32(12, jsonBytes.byteLength, true);
  view.setUint32(16, 0x4e4f534a, true);
  bytes.set(jsonBytes, 20);
  return bytes;
}

function kitDocument() {
  return {
    asset: { version: "2.0", generator: "human2.py" },
    scene: 0,
    scenes: [
      { name: "adult", nodes: [0, 1, 2] },
      { name: "cage_adult", nodes: [] },
      { name: "child", nodes: [] },
      { name: "cage_child", nodes: [] },
      { name: "wardrobe", nodes: [] },
    ],
    nodes: [{ name: "motion" }, { name: "adult_body" }, { name: "adult_eyes" }],
    animations: [{ name: "adult:walk" }, { name: "child:walk" }, { name: "adult:wave" }],
  };
}

test("recognizes the supplied kit only with its maker, adult default scene, scene family and paired clips", () => {
  const profile = inspectSuppliedHumanKit(makeGlb(kitDocument()));
  assert.deepEqual(profile, { adultAnimationNames: ["adult:walk", "adult:wave"] });
});

test("does not recognize a lookalike with a different generator, default scene or incomplete signature", () => {
  const wrongMaker = kitDocument();
  wrongMaker.asset.generator = "other-tool";
  assert.equal(inspectSuppliedHumanKit(makeGlb(wrongMaker)), undefined);

  const wrongDefault = kitDocument();
  wrongDefault.scene = 2;
  assert.equal(inspectSuppliedHumanKit(makeGlb(wrongDefault)), undefined);

  const missingAdultClip = kitDocument();
  missingAdultClip.animations = [{ name: "child:walk" }];
  assert.equal(inspectSuppliedHumanKit(makeGlb(missingAdultClip)), undefined);
});

test("rejects malformed GLB headers and invalid JSON rather than guessing from bytes", () => {
  const valid = makeGlb(kitDocument());
  const wrongMagic = valid.slice();
  new DataView(wrongMagic.buffer).setUint32(0, 0, true);
  assert.equal(inspectSuppliedHumanKit(wrongMagic), undefined);

  const wrongLength = valid.slice();
  new DataView(wrongLength.buffer).setUint32(8, wrongLength.byteLength + 4, true);
  assert.equal(inspectSuppliedHumanKit(wrongLength), undefined);

  const invalidJson = makeGlb({ asset: { version: "2.0", generator: "human2.py" } });
  invalidJson[20] = 0x21;
  assert.equal(inspectSuppliedHumanKit(invalidJson), undefined);
});

test("adult clip filter excludes child, unnamespaced and malformed animation names", () => {
  assert.deepEqual(selectHumanKitAdultAnimationNames([
    "adult:walk", "child:walk", "adult:wave", "adultish:idle", "walk", "adult:", "adult:two:parts",
  ]), ["adult:walk", "adult:wave"]);
});
