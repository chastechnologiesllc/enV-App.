import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { LINE_LAYERS, LINE_MODEL, LINE_MULTIPLE, PACK_BLOCKS, lineSize, packBlocks, parseLineWeights } from "./line-model.ts";

const file = readFileSync(new URL("../../../public/models/lines/teed-biped-f16.bin", import.meta.url));
const bytes = (): ArrayBuffer => file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;

test("the line finder's weights file is the one expected, and every number in it is sound", () => {
  assert.equal(file.byteLength, LINE_MODEL.bytes);
  assert.equal(createHash("sha256").update(file).digest("hex"), LINE_MODEL.sha256);
  const weights = parseLineWeights(bytes());
  assert.deepEqual(Object.keys(weights), Object.keys(LINE_LAYERS));
  for (const layer of Object.values(weights)) {
    assert.ok([...layer.weight, ...layer.bias].every(Number.isFinite));
  }
});

test("a cut-off download is refused", () => {
  assert.throws(() => parseLineWeights(bytes().slice(0, 1000)), /bytes/);
});

test("the network reads at a size it can halve, no longer than asked", () => {
  for (const [w, h] of [[720, 1282], [1920, 1080], [100, 3000], [40, 24]] as const) {
    const size = lineSize(w, h, 640);
    assert.equal(size.width % LINE_MULTIPLE, 0);
    assert.equal(size.height % LINE_MULTIPLE, 0);
    assert.ok(size.width >= LINE_MULTIPLE * 2 && size.height >= LINE_MULTIPLE * 2);
    assert.ok(Math.max(size.width, size.height) <= 640 + LINE_MULTIPLE / 2);
  }
});

test("packing puts every weight where the shader looks for it", () => {
  const [outs, ins, side] = [6, 5, 3];
  const tables = packBlocks(outs, ins, side, (out, input, place) => 1 + out * 1000 + input * 100 + place);
  assert.equal(tables.length, Math.ceil(outs / 4));
  const inLayers = Math.ceil(ins / 4);
  for (let out = 0; out < outs; out++) {
    for (let input = 0; input < ins; input++) {
      for (let place = 0; place < side * side; place++) {
        const block = (place * inLayers + (input >> 2)) * 16;
        assert.equal(tables[out >> 2][block + (input & 3) * 4 + (out & 3)], 1 + out * 1000 + input * 100 + place);
      }
    }
  }
  assert.equal(tables[0].length, PACK_BLOCKS * 16);
});
