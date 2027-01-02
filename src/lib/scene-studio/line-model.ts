/**
 * The line finder the drawn looks use: TEED (Tiny and Efficient Edge Detector, Xavier Soria and others), 58,910 numbers, MIT
 * licence, trained to answer "where would a person draw a line here?". It only finds lines; every pixel of a look is still
 * drawn from the person's own picture. Unlike the face finder it does not need a face to be turned to the camera, so a head
 * seen from the side still gets its eye, nose, mouth and ear.
 *
 * The weights are the authors' own (BIPED, last checkpoint), stored as 16-bit numbers under public/models/lines/ with the
 * licence beside them. This file is the pure part: the file's layout and the packing of the numbers for the graphics chip.
 * The network itself runs in components/engines/scene-studio-lines.ts. Where it cannot run (no WebGL2, or the file cannot
 * be fetched) the looks fall back to lines worked out from the light alone (restyle-shader.ts).
 */

export const LINE_MODEL = {
  url: "/models/lines/teed-biped-f16.bin.b64",
  bytes: 117_820,
  sha256: "2ababcdd0f6d1526524270806f38bc58400ab56fe5e421979b65fc412daf54de",
} as const;

/** The mean colour the network was trained with, in blue, green, red order, on the 0–255 scale. */
export const LINE_MEAN: [number, number, number] = [103.939, 116.779, 123.68];
/** Both sides of the picture the network reads must be a multiple of this. */
export const LINE_MULTIPLE = 8;

/**
 * Every layer in the order its numbers are stored: its weights, then its biases. Shapes are PyTorch's: a convolution is
 * [out, in, side, side], a transposed (enlarging) one is [in, out, side, side].
 */
export const LINE_LAYERS = {
  "block_1.conv1": [16, 3, 3],
  "block_1.conv2": [16, 16, 3],
  "block_2.conv1": [32, 16, 3],
  "block_2.conv2": [32, 32, 3],
  "dblock_3.denselayer1.conv1": [48, 32, 3],
  "dblock_3.denselayer1.conv2": [48, 48, 3],
  "side_1.conv": [32, 16, 1],
  "pre_dense_3.conv": [48, 32, 1],
  "up_block_1.features.0": [1, 16, 1],
  "up_block_1.features.2": [1, 1, 2],
  "up_block_2.features.0": [1, 32, 1],
  "up_block_2.features.2": [1, 1, 2],
  "up_block_3.features.0": [16, 48, 1],
  "up_block_3.features.2": [16, 16, 4],
  "up_block_3.features.3": [1, 16, 1],
  "up_block_3.features.5": [1, 1, 4],
  "block_cat.DWconv1": [24, 1, 3],
  "block_cat.DWconv2": [24, 1, 3],
} as const satisfies Record<string, readonly [number, number, number]>;

export type LineLayerName = keyof typeof LINE_LAYERS;

export interface LineLayer {
  /** The first two numbers of the weight's shape, and the side of its window. */
  first: number;
  second: number;
  side: number;
  weight: Float32Array;
  bias: Float32Array;
}

export type LineWeights = Record<LineLayerName, LineLayer>;

/** The enlarging layers, whose weights are [in, out, …] so that their biases follow the second number. */
const ENLARGING = new Set<LineLayerName>(["up_block_1.features.2", "up_block_2.features.2", "up_block_3.features.2", "up_block_3.features.5"]);

function half(bits: number): number {
  const sign = bits & 0x8000 ? -1 : 1;
  const exponent = (bits >> 10) & 0x1f;
  const fraction = bits & 0x3ff;
  if (exponent === 0) return sign * fraction * 2 ** -24;
  if (exponent === 31) return fraction ? Number.NaN : sign * Infinity;
  return sign * (1 + fraction / 1024) * 2 ** (exponent - 15);
}

/** Reads the weights file. Throws when it is not the file expected, so a cut-off download is never used. */
export function parseLineWeights(data: ArrayBuffer): LineWeights {
  if (data.byteLength !== LINE_MODEL.bytes) throw new Error(`the line finder's file is ${data.byteLength} bytes, not ${LINE_MODEL.bytes}`);
  const view = new DataView(data);
  let at = 0;
  const take = (count: number): Float32Array => {
    const out = new Float32Array(count);
    for (let i = 0; i < count; i++, at += 2) out[i] = half(view.getUint16(at, true));
    return out;
  };
  const weights = {} as LineWeights;
  for (const name of Object.keys(LINE_LAYERS) as LineLayerName[]) {
    const [first, second, side] = LINE_LAYERS[name];
    const weight = take(first * second * side * side);
    const bias = take(ENLARGING.has(name) ? second : first);
    weights[name] = { first, second, side, weight, bias };
  }
  return weights;
}

/** The size the network reads a picture at: the long side at most `longSide`, both sides a multiple of 8. */
export function lineSize(width: number, height: number, longSide: number): { width: number; height: number } {
  const k = Math.min(1, longSide / Math.max(width, height, 1));
  const fit = (side: number): number => Math.max(LINE_MULTIPLE * 2, Math.round((side * k) / LINE_MULTIPLE) * LINE_MULTIPLE);
  return { width: fit(width), height: fit(height) };
}

/** How many 4×4 blocks one output layer's table holds at most (a 3×3 window over 12 input layers). */
export const PACK_BLOCKS = 108;

/**
 * A convolution's weights laid out for the graphics chip, which works on four channels at once: one table for each group of
 * four output channels, holding a 4×4 block for every place in the window and every group of four input channels. A block's
 * column is the input channel and its row the output channel (the order a `mat4` is read in). `at` says where one weight
 * comes from: output channel, input channel, place in the window.
 */
export function packBlocks(outChannels: number, inChannels: number, side: number, at: (out: number, input: number, place: number) => number): Float32Array[] {
  const inLayers = Math.ceil(inChannels / 4);
  const places = side * side;
  return Array.from({ length: Math.ceil(outChannels / 4) }, (_, o) => {
    const table = new Float32Array(PACK_BLOCKS * 16);
    for (let place = 0; place < places; place++) {
      for (let n = 0; n < inLayers; n++) {
        const block = (place * inLayers + n) * 16;
        for (let input = 0; input < 4; input++) {
          for (let out = 0; out < 4; out++) {
            const i = n * 4 + input;
            const j = o * 4 + out;
            if (i < inChannels && j < outChannels) table[block + input * 4 + out] = at(j, i, place);
          }
        }
      }
    }
    return table;
  });
}

/** The tables of an ordinary convolution. */
export const packConv = (layer: LineLayer): Float32Array[] =>
  packBlocks(layer.first, layer.second, layer.side, (out, input, place) => layer.weight[(out * layer.second + input) * layer.side * layer.side + place]);

/** The tables of an enlarging convolution, whose weights are stored input first. */
export const packEnlarge = (layer: LineLayer): Float32Array[] =>
  packBlocks(layer.second, layer.first, layer.side, (out, input, place) => layer.weight[(input * layer.second + out) * layer.side * layer.side + place]);

/** The first grouped convolution of the last step (3 inputs, 8 outputs each) written as an ordinary one. */
export function packGrouped(layer: LineLayer): Float32Array[] {
  const perInput = layer.first / 3;
  return packBlocks(layer.first, 3, layer.side, (out, input, place) => (Math.floor(out / perInput) === input ? layer.weight[out * layer.side * layer.side + place] : 0));
}

/** The second grouped convolution (each channel on its own) as four numbers for every place and group of four channels. */
export function packOwn(layer: LineLayer): Float32Array {
  const places = layer.side * layer.side;
  const layers = layer.first / 4;
  const table = new Float32Array(places * layers * 4);
  for (let place = 0; place < places; place++) {
    for (let channel = 0; channel < layer.first; channel++) table[(place * layers + (channel >> 2)) * 4 + (channel & 3)] = layer.weight[channel * places + place];
  }
  return table;
}
