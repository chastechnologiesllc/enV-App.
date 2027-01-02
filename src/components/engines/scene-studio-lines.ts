/**
 * Browser-only: runs the line finder (lib/scene-studio/line-model.ts) on the graphics chip, in the same WebGL2 context the
 * drawn looks use, so the picture never leaves the chip. Every layer is one or a few full-screen passes: a tensor is a stack
 * of half-float textures holding four channels each, and the weights sit in uniform blocks.
 *
 * It needs WebGL2 with half-float render targets. Anywhere else `LineFinder.create` returns null and the looks keep the
 * lines they work out from the light alone.
 */
import { LINE_MEAN, LINE_MODEL, PACK_BLOCKS, lineSize, packConv, packEnlarge, packGrouped, packOwn, parseLineWeights } from "@/lib/scene-studio/line-model";
import type { LineLayer, LineWeights } from "@/lib/scene-studio/line-model";

let loading: Promise<LineWeights | null> | null = null;
let loaded: LineWeights | null = null;

/** Fetches the line finder's numbers from this site, once. Null when they cannot be had; a later call tries again. */
export function loadLineWeights(): Promise<LineWeights | null> {
  loading ??= (async () => {
    try {
      // a connection that never answers must not hold the video up
      const answer = await fetch(LINE_MODEL.url, typeof AbortSignal.timeout === "function" ? { signal: AbortSignal.timeout(20_000) } : {});
      if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
      // weights ship base64-encoded (.bin.b64) so they travel through text-only tooling; decode to the exact bytes
      const text = await answer.text();
      const binary = atob(text.replace(/\s+/g, ""));
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      return (loaded = parseLineWeights(bytes.buffer));
    } catch {
      loading = null;
      return null;
    }
  })();
  return loading;
}

/** The numbers if they have arrived. */
export const lineWeightsNow = (): LineWeights | null => loaded;

const VERTEX = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DArray;
`;

const SMISH = `
vec4 smish(vec4 x) {
  vec4 t = 1.0 + 1.0 / (1.0 + exp(-x));
  t *= t;
  return x * (t - 1.0) / (t + 1.0);
}
`;

const OUTS = `
layout(location = 0) out vec4 o0;
layout(location = 1) out vec4 o1;
layout(location = 2) out vec4 o2;
layout(location = 3) out vec4 o3;
`;

/**
 * The picture brought to the network's size, in blue, green, red order with the training mean taken off. A phone video's
 * compression leaves square blocks that the network would draw as scratches, so it is smoothed first, keeping real edges:
 * each cell is averaged with those around it that look alike.
 */
const INPUT = `${HEAD}
uniform sampler2D uImage;
uniform vec2 uSize;
out vec4 o0;
vec3 cell(vec2 uv) {
  vec2 d = 0.25 / uSize;
  return (texture(uImage, uv + d).rgb + texture(uImage, uv - d).rgb + texture(uImage, uv + vec2(d.x, -d.y)).rgb + texture(uImage, uv + vec2(-d.x, d.y)).rgb) * 0.25;
}
void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  vec3 centre = cell(uv);
  vec3 sum = vec3(0.0);
  float total = 0.0;
  for (int j = -3; j <= 3; j++) {
    for (int i = -3; i <= 3; i++) {
      vec3 c = cell(uv + vec2(float(i), float(j)) / uSize);
      vec3 d = c - centre;
      float w = exp(-float(i * i + j * j) / 18.0 - dot(d, d) / (2.0 * ${(30 / 255).toFixed(4)} * ${(30 / 255).toFixed(4)}));
      sum += c * w;
      total += w;
    }
  }
  o0 = vec4((sum / total).bgr * 255.0 - vec3(${LINE_MEAN.join(", ")}), 0.0);
}
`;

const TABLES = [0, 1, 2, 3].map((i) => `layout(std140) uniform W${i} { mat4 w${i}[${PACK_BLOCKS}]; };`).join("\n");
const ADD_ALL = `for (int n = 0; n < uLayers; n++) {
        vec4 v = texelFetch(uIn, ivec3(p, n), 0);
        a += w0[base + n] * v;
        b += w1[base + n] * v;
        c += w2[base + n] * v;
        d += w3[base + n] * v;
      }`;
const GIVE = `
  if (uAct == 1) {
    a = smish(a);
    b = smish(b);
    c = smish(c);
    d = smish(d);
  }
  o0 = a;
  o1 = b;
  o2 = c;
  o3 = d;`;

const CONV = `${HEAD}
uniform sampler2DArray uIn;
uniform ivec2 uInSize;
uniform int uStride, uPad, uSide, uLayers, uAct;
uniform vec4 uBias[4];
${TABLES}
${SMISH}${OUTS}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy) * uStride - uPad;
  vec4 a = uBias[0], b = uBias[1], c = uBias[2], d = uBias[3];
  for (int y = 0; y < uSide; y++) {
    for (int x = 0; x < uSide; x++) {
      ivec2 p = at + ivec2(x, y);
      if (p.x < 0 || p.y < 0 || p.x >= uInSize.x || p.y >= uInSize.y) continue;
      int base = (y * uSide + x) * uLayers;
      ${ADD_ALL}
    }
  }${GIVE}
}
`;

/** A convolution that doubles the size (stride 2). */
const ENLARGE = `${HEAD}
uniform sampler2DArray uIn;
uniform ivec2 uInSize;
uniform int uPad, uSide, uLayers, uAct;
uniform vec4 uBias[4];
${TABLES}
${SMISH}${OUTS}
void main() {
  ivec2 q = ivec2(gl_FragCoord.xy) + uPad;
  vec4 a = uBias[0], b = uBias[1], c = uBias[2], d = uBias[3];
  for (int y = 0; y < uSide; y++) {
    int sy = q.y - y;
    if (sy < 0 || (sy & 1) == 1 || sy / 2 >= uInSize.y) continue;
    for (int x = 0; x < uSide; x++) {
      int sx = q.x - x;
      if (sx < 0 || (sx & 1) == 1 || sx / 2 >= uInSize.x) continue;
      ivec2 p = ivec2(sx / 2, sy / 2);
      int base = (y * uSide + x) * uLayers;
      ${ADD_ALL}
    }
  }${GIVE}
}
`;

/** 3×3 max pooling with stride 2, four layers at a time. */
const POOL = `${HEAD}
uniform sampler2DArray uIn;
uniform ivec2 uInSize;
uniform int uFirst;
${OUTS}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy) * 2 - 1;
  vec4 a = vec4(-1e9), b = vec4(-1e9), c = vec4(-1e9), d = vec4(-1e9);
  for (int y = 0; y < 3; y++) {
    for (int x = 0; x < 3; x++) {
      ivec2 p = at + ivec2(x, y);
      if (p.x < 0 || p.y < 0 || p.x >= uInSize.x || p.y >= uInSize.y) continue;
      a = max(a, texelFetch(uIn, ivec3(p, uFirst), 0));
      b = max(b, texelFetch(uIn, ivec3(p, uFirst + 1), 0));
      c = max(c, texelFetch(uIn, ivec3(p, uFirst + 2), 0));
      d = max(d, texelFetch(uIn, ivec3(p, uFirst + 3), 0));
    }
  }
  o0 = a;
  o1 = b;
  o2 = c;
  o3 = d;
}
`;

/** Two tensors added, scaled, four layers at a time. */
const ADD = `${HEAD}
uniform sampler2DArray uIn;
uniform sampler2DArray uOther;
uniform int uFirst, uAct;
uniform float uScale;
${SMISH}${OUTS}
vec4 at(int layer) {
  ivec3 p = ivec3(ivec2(gl_FragCoord.xy), layer);
  return (texelFetch(uIn, p, 0) + texelFetch(uOther, p, 0)) * uScale;
}
void main() {
  vec4 a = at(uFirst), b = at(uFirst + 1), c = at(uFirst + 2), d = at(uFirst + 3);${GIVE}
}
`;

/** The three one-channel answers side by side. */
const JOIN = `${HEAD}
uniform sampler2DArray uIn;
uniform sampler2DArray uOther;
uniform sampler2DArray uThird;
${SMISH}
out vec4 o0;
void main() {
  ivec3 p = ivec3(ivec2(gl_FragCoord.xy), 0);
  o0 = smish(vec4(texelFetch(uIn, p, 0).r, texelFetch(uOther, p, 0).r, texelFetch(uThird, p, 0).r, 0.0));
}
`;

/** The last step: each channel on its own window, all of them summed, and squeezed to 0..1. */
const FINISH = `${HEAD}
uniform sampler2DArray uIn;
uniform ivec2 uInSize;
uniform float uSum;
layout(std140) uniform W0 { vec4 w0[54]; };
${SMISH}
out vec4 o0;
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  float sum = uSum;
  for (int n = 0; n < 6; n++) sum += dot(texelFetch(uIn, ivec3(at, n), 0), vec4(1.0));
  for (int y = 0; y < 3; y++) {
    for (int x = 0; x < 3; x++) {
      ivec2 p = at + ivec2(x - 1, y - 1);
      if (p.x < 0 || p.y < 0 || p.x >= uInSize.x || p.y >= uInSize.y) continue;
      for (int n = 0; n < 6; n++) sum += dot(w0[(y * 3 + x) * 6 + n], smish(texelFetch(uIn, ivec3(p, n), 0)));
    }
  }
  float fused = smish(vec4(sum)).x;
  o0 = vec4(1.0 / (1.0 + exp(-fused)), 0.0, 0.0, 1.0);
}
`;

/**
 * The full-size answer joined with one from a half-size look at the same picture. The smaller look sees the soft edges of a
 * blurred face or a moving hand as sharp ones. It only speaks where the full one saw nothing nearby, or every line would be
 * drawn twice and fat.
 */
const MERGE = `${HEAD}
uniform sampler2D uFine;
uniform sampler2D uCoarse;
uniform vec2 uSize;
out vec4 o0;
void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  float fine = texelFetch(uFine, ivec2(gl_FragCoord.xy), 0).r;
  float near = fine;
  for (int j = -2; j <= 2; j++) {
    for (int i = -2; i <= 2; i++) near = max(near, texture(uFine, uv + vec2(float(i), float(j)) * 2.5 / uSize).r);
  }
  float coarse = texture(uCoarse, uv).r;
  // the smaller look is held to a higher bar, which also keeps its lines from spreading
  o0 = vec4(max(fine, (coarse - 0.04) * (1.0 - smoothstep(0.6, 0.86, near))), 0.0, 0.0, 1.0);
}
`;

/**
 * In a clip the answer is held steady where the picture was (the picture's see-through channel says how much of it is new,
 * see restyle-shader.ts), so a line neither flickers nor lags behind what moves.
 */
const BLEND = `${HEAD}
uniform sampler2D uNow;
uniform sampler2D uLast;
uniform sampler2D uImage;
uniform vec2 uSize;
out vec4 o0;
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  float fresh = texture(uImage, gl_FragCoord.xy / uSize).a;
  o0 = vec4(mix(texelFetch(uLast, at, 0).r, texelFetch(uNow, at, 0).r, fresh), 0.0, 0.0, 1.0);
}
`;

interface Program {
  program: WebGLProgram;
  uniform: (name: string) => WebGLUniformLocation | null;
}

interface Tensor {
  texture: WebGLTexture;
  width: number;
  height: number;
  layers: number;
}

function compile(gl: WebGL2RenderingContext, fragment: string): Program | null {
  const program = gl.createProgram();
  if (!program) return null;
  for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  for (let i = 0; i < 4; i++) {
    const block = gl.getUniformBlockIndex(program, `W${i}`);
    if (block !== gl.INVALID_INDEX) gl.uniformBlockBinding(program, block, i);
  }
  const found = new Map<string, WebGLUniformLocation | null>();
  return {
    program,
    uniform: (name) => {
      if (!found.has(name)) found.set(name, gl.getUniformLocation(program, name));
      return found.get(name) ?? null;
    },
  };
}

/** One layer's weights on the chip: a uniform block for every four output channels, and their biases. */
interface Loaded {
  tables: WebGLBuffer[];
  biases: Float32Array;
  side: number;
  layers: number;
}

const PROGRAMS = { input: INPUT, conv: CONV, enlarge: ENLARGE, pool: POOL, add: ADD, join: JOIN, finish: FINISH, merge: MERGE, blend: BLEND } as const;
type ProgramName = keyof typeof PROGRAMS;

export class LineFinder {
  private readonly gl: WebGL2RenderingContext;
  private readonly programs: Record<ProgramName, Program>;
  private readonly frame: WebGLFramebuffer;
  private readonly convs = new Map<string, Loaded>();
  private readonly zero: WebGLBuffer;
  private readonly own: WebGLBuffer;
  private readonly ownSum: number;
  private tensors = new Map<string, Tensor>();
  private edge: WebGLTexture | null = null;
  private both: WebGLTexture | null = null;
  private calm: WebGLTexture | null = null;
  private answer: WebGLTexture | null = null;
  /** The last answer for each clip being drawn. */
  private readonly past = new Map<string, WebGLTexture>();
  private size = { width: 0, height: 0 };
  private readonly weights: LineWeights;
  /** The same network again, for the half-size look. */
  private coarse: LineFinder | null = null;

  private constructor(gl: WebGL2RenderingContext, programs: Record<ProgramName, Program>, weights: LineWeights) {
    this.gl = gl;
    this.weights = weights;
    this.programs = programs;
    this.frame = gl.createFramebuffer()!;
    const block = (data: Float32Array): WebGLBuffer => {
      const buffer = gl.createBuffer()!;
      gl.bindBuffer(gl.UNIFORM_BUFFER, buffer);
      gl.bufferData(gl.UNIFORM_BUFFER, data, gl.STATIC_DRAW);
      return buffer;
    };
    this.zero = block(new Float32Array(PACK_BLOCKS * 16));
    const put = (name: string, layer: LineLayer, tables: Float32Array[], inputs: number): void => {
      const biases = new Float32Array(tables.length * 4);
      biases.set(layer.bias);
      this.convs.set(name, { tables: tables.map(block), biases, side: layer.side, layers: Math.ceil(inputs / 4) });
    };
    for (const name of ["block_1.conv1", "block_1.conv2", "block_2.conv1", "block_2.conv2", "dblock_3.denselayer1.conv1", "dblock_3.denselayer1.conv2", "side_1.conv", "pre_dense_3.conv", "up_block_1.features.0", "up_block_2.features.0", "up_block_3.features.0", "up_block_3.features.3"] as const) {
      put(name, weights[name], packConv(weights[name]), weights[name].second);
    }
    for (const name of ["up_block_1.features.2", "up_block_2.features.2", "up_block_3.features.2", "up_block_3.features.5"] as const) {
      put(name, weights[name], packEnlarge(weights[name]), weights[name].first);
    }
    const first = weights["block_cat.DWconv1"];
    put("block_cat.DWconv1", first, packGrouped(first), 3);
    const second = weights["block_cat.DWconv2"];
    this.own = block(packOwn(second));
    this.ownSum = second.bias.reduce((sum, v) => sum + v, 0);
    gl.bindBuffer(gl.UNIFORM_BUFFER, null);
  }

  static create(context: WebGLRenderingContext, weights: LineWeights): LineFinder | null {
    if (typeof WebGL2RenderingContext === "undefined" || !(context instanceof WebGL2RenderingContext)) return null;
    const gl = context as WebGL2RenderingContext;
    if (!gl.getExtension("EXT_color_buffer_float") && !gl.getExtension("EXT_color_buffer_half_float")) return null;
    const programs = {} as Record<ProgramName, Program>;
    for (const name of Object.keys(PROGRAMS) as ProgramName[]) {
      const made = compile(gl, PROGRAMS[name]);
      if (!made) return null;
      programs[name] = made;
    }
    return new LineFinder(gl, programs, weights);
  }

  private stack(name: string, width: number, height: number, channels: number): Tensor {
    const gl = this.gl;
    const layers = Math.ceil(channels / 4);
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, channels === 1 ? gl.R16F : gl.RGBA16F, width, height, layers);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    const tensor = { texture, width, height, layers };
    this.tensors.set(name, tensor);
    return tensor;
  }

  /** Makes the stacks for one network size; false when the chip cannot draw into them. */
  private allocate(width: number, height: number): boolean {
    const gl = this.gl;
    if (this.size.width === width && this.size.height === height) return true;
    this.release();
    const half = [width >> 1, height >> 1] as const;
    const quarter = [width >> 2, height >> 2] as const;
    const table: [string, number, number, number][] = [
      ["in", width, height, 4],
      ["a0", ...half, 16], ["a", ...half, 16], ["b0", ...half, 32], ["b", ...half, 32],
      ["side", ...quarter, 32], ["down", ...quarter, 32], ["x1", ...quarter, 32], ["x2", ...quarter, 48],
      ["n0", quarter[0] + 2, quarter[1] + 2, 48], ["n1", ...quarter, 48], ["c", ...quarter, 48],
      ["u1", ...half, 1], ["o1", width, height, 1], ["u2", ...half, 1], ["o2", width, height, 1],
      ["u3", ...quarter, 16], ["u4", ...half, 16], ["u5", ...half, 1], ["o3", width, height, 1],
      ["cat", width, height, 4], ["d1", width, height, 24],
    ];
    for (const [name, w, h, channels] of table) this.stack(name, w, h, channels);
    this.edge = this.flat(width, height);
    this.both = this.flat(width, height);
    this.calm = this.flat(width, height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame);
    gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, this.tensors.get("a")!.texture, 0, 0);
    const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (complete) this.size = { width, height };
    return complete;
  }

  /** An ordinary one-picture texture of the network's size. */
  private flat(width: number, height: number): WebGLTexture {
    const gl = this.gl;
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return texture;
  }

  private tensor(name: string): Tensor {
    return this.tensors.get(name)!;
  }

  private bind(program: Program, inputs: Tensor[]): void {
    const gl = this.gl;
    gl.useProgram(program.program);
    ["uIn", "uOther", "uThird"].slice(0, inputs.length).forEach((name, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, inputs[i].texture);
      gl.uniform1i(program.uniform(name), i);
    });
  }

  /** Draws into up to four layers of `into`, starting at `first`. */
  private into(into: Tensor, first: number): void {
    const gl = this.gl;
    const used = Math.min(4, into.layers - first);
    const buffers: number[] = [];
    for (let i = 0; i < 4; i++) {
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, i < used ? into.texture : null, 0, i < used ? first + i : 0);
      if (i < used) buffers.push(gl.COLOR_ATTACHMENT0 + i);
    }
    gl.drawBuffers(buffers);
    gl.viewport(0, 0, into.width, into.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private convolve(kind: "conv" | "enlarge", name: string, from: string, to: string, stride: number, pad: number, act: boolean): void {
    const gl = this.gl;
    const program = this.programs[kind];
    const source = this.tensor(from);
    const target = this.tensor(to);
    const layer = this.convs.get(name)!;
    this.bind(program, [source]);
    gl.uniform2i(program.uniform("uInSize"), source.width, source.height);
    if (kind === "conv") gl.uniform1i(program.uniform("uStride"), stride);
    gl.uniform1i(program.uniform("uPad"), pad);
    gl.uniform1i(program.uniform("uSide"), layer.side);
    gl.uniform1i(program.uniform("uLayers"), layer.layers);
    gl.uniform1i(program.uniform("uAct"), act ? 1 : 0);
    const biases = new Float32Array(16);
    for (let first = 0; first < target.layers; first += 4) {
      biases.fill(0);
      biases.set(layer.biases.subarray(first * 4, first * 4 + 16));
      gl.uniform4fv(program.uniform("uBias"), biases);
      for (let i = 0; i < 4; i++) gl.bindBufferBase(gl.UNIFORM_BUFFER, i, layer.tables[first + i] ?? this.zero);
      this.into(target, first);
    }
  }

  private combine(from: string, other: string, to: string, scale: number, act: boolean): void {
    const gl = this.gl;
    const program = this.programs.add;
    const target = this.tensor(to);
    this.bind(program, [this.tensor(from), this.tensor(other)]);
    gl.uniform1f(program.uniform("uScale"), scale);
    gl.uniform1i(program.uniform("uAct"), act ? 1 : 0);
    for (let first = 0; first < target.layers; first += 4) {
      gl.uniform1i(program.uniform("uFirst"), first);
      this.into(target, first);
    }
  }

  /**
   * The lines of the picture held in `picture`: a texture of the network's size whose red channel says how sure the network
   * is that a line belongs there. For a frame of a clip, `clip` names it and says whether this frame follows the last one
   * drawn. Null when it could not be drawn.
   */
  find(picture: WebGLTexture, width: number, height: number, longSide: number, clip?: { key: string; follows: boolean }): WebGLTexture | null {
    const gl = this.gl;
    const size = lineSize(width, height, longSide);
    if (!this.allocate(size.width, size.height)) return null;
    this.coarse ??= new LineFinder(gl, this.programs, this.weights);
    const coarse = this.coarse.look(picture, lineSize(width, height, Math.round(longSide / 2)));
    if (!this.look(picture, size)) return null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame);
    for (let i = 1; i < 4; i++) gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, null, 0, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    gl.viewport(0, 0, size.width, size.height);

    let found = this.edge!;
    if (coarse) {
      const merge = this.programs.merge;
      gl.useProgram(merge.program);
      [this.edge!, coarse].forEach((texture, i) => {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, texture);
      });
      gl.uniform1i(merge.uniform("uFine"), 0);
      gl.uniform1i(merge.uniform("uCoarse"), 1);
      gl.uniform2f(merge.uniform("uSize"), size.width, size.height);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.both, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      found = this.both!;
    }

    let answer = found;
    if (clip) {
      let past = this.past.get(clip.key);
      if (past && clip.follows) {
        const blend = this.programs.blend;
        gl.useProgram(blend.program);
        [found, past, picture].forEach((texture, i) => {
          gl.activeTexture(gl.TEXTURE0 + i);
          gl.bindTexture(gl.TEXTURE_2D, texture);
        });
        gl.uniform1i(blend.uniform("uNow"), 0);
        gl.uniform1i(blend.uniform("uLast"), 1);
        gl.uniform1i(blend.uniform("uImage"), 2);
        gl.uniform2f(blend.uniform("uSize"), size.width, size.height);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.calm, 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        answer = this.calm!;
      }
      if (!past) this.past.set(clip.key, (past = this.flat(size.width, size.height)));
      // kept for the next frame (the framebuffer still holds the answer)
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, past);
      gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, size.width, size.height);
    }

    for (let i = 0; i < 3; i++) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return (this.answer = answer);
  }

  /** One run of the network over the picture at one size, into `edge`; null when the chip cannot draw it. */
  private look(picture: WebGLTexture, size: { width: number; height: number }): WebGLTexture | null {
    const gl = this.gl;
    if (!this.allocate(size.width, size.height)) return null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame);

    const input = this.programs.input;
    gl.useProgram(input.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, picture);
    gl.uniform1i(input.uniform("uImage"), 0);
    gl.uniform2f(input.uniform("uSize"), size.width, size.height);
    this.into(this.tensor("in"), 0);

    this.convolve("conv", "block_1.conv1", "in", "a0", 2, 1, true);
    this.convolve("conv", "block_1.conv2", "a0", "a", 1, 1, true);
    this.convolve("conv", "side_1.conv", "a", "side", 2, 0, false);
    this.convolve("conv", "block_2.conv1", "a", "b0", 1, 1, true);
    this.convolve("conv", "block_2.conv2", "b0", "b", 1, 1, false);

    const pool = this.programs.pool;
    const down = this.tensor("down");
    this.bind(pool, [this.tensor("b")]);
    gl.uniform2i(pool.uniform("uInSize"), this.tensor("b").width, this.tensor("b").height);
    for (let first = 0; first < down.layers; first += 4) {
      gl.uniform1i(pool.uniform("uFirst"), first);
      this.into(down, first);
    }

    this.convolve("conv", "pre_dense_3.conv", "down", "x2", 1, 0, false);
    this.combine("down", "side", "x1", 1, true);
    this.convolve("conv", "dblock_3.denselayer1.conv1", "x1", "n0", 1, 2, true);
    this.convolve("conv", "dblock_3.denselayer1.conv2", "n0", "n1", 1, 0, false);
    this.combine("n1", "x2", "c", 0.5, false);

    this.convolve("conv", "up_block_1.features.0", "a", "u1", 1, 0, true);
    this.convolve("enlarge", "up_block_1.features.2", "u1", "o1", 2, 0, false);
    this.convolve("conv", "up_block_2.features.0", "b", "u2", 1, 0, true);
    this.convolve("enlarge", "up_block_2.features.2", "u2", "o2", 2, 0, false);
    this.convolve("conv", "up_block_3.features.0", "c", "u3", 1, 0, true);
    this.convolve("enlarge", "up_block_3.features.2", "u3", "u4", 2, 1, false);
    this.convolve("conv", "up_block_3.features.3", "u4", "u5", 1, 0, true);
    this.convolve("enlarge", "up_block_3.features.5", "u5", "o3", 2, 1, false);

    this.bind(this.programs.join, [this.tensor("o1"), this.tensor("o2"), this.tensor("o3")]);
    this.into(this.tensor("cat"), 0);
    this.convolve("conv", "block_cat.DWconv1", "cat", "d1", 1, 1, false);

    const finish = this.programs.finish;
    this.bind(finish, [this.tensor("d1")]);
    gl.uniform2i(finish.uniform("uInSize"), size.width, size.height);
    gl.uniform1f(finish.uniform("uSum"), this.ownSum);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.own);
    for (let i = 1; i < 4; i++) gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, null, 0, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.edge, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    gl.viewport(0, 0, size.width, size.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return this.edge;
  }

  /** The last lines found, read back from the chip (one byte a cell, first row first), for checks. */
  read(): { data: Uint8Array; width: number; height: number } | null {
    const gl = this.gl;
    const { width, height } = this.size;
    if (!this.answer || !width) return null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame);
    for (let i = 1; i < 4; i++) gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, null, 0, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.answer, 0);
    const rgba = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const data = new Uint8Array(width * height);
    for (let i = 0; i < data.length; i++) data[i] = rgba[i * 4];
    return { data, width, height };
  }

  private release(): void {
    const gl = this.gl;
    for (const tensor of this.tensors.values()) gl.deleteTexture(tensor.texture);
    this.tensors = new Map();
    if (this.edge) gl.deleteTexture(this.edge);
    if (this.both) gl.deleteTexture(this.both);
    if (this.calm) gl.deleteTexture(this.calm);
    for (const texture of this.past.values()) gl.deleteTexture(texture);
    this.past.clear();
    this.edge = this.both = this.calm = this.answer = null;
    this.size = { width: 0, height: 0 };
  }

  dispose(): void {
    const gl = this.gl;
    this.coarse?.free();
    this.coarse = null;
    this.free();
    for (const made of Object.values(this.programs)) gl.deleteProgram(made.program);
  }

  /** What one network holds on the chip, apart from the programs, which the two share. */
  private free(): void {
    const gl = this.gl;
    this.release();
    for (const layer of this.convs.values()) for (const table of layer.tables) gl.deleteBuffer(table);
    this.convs.clear();
    gl.deleteBuffer(this.zero);
    gl.deleteBuffer(this.own);
    gl.deleteFramebuffer(this.frame);
  }
}
