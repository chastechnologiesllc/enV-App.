/**
 * The restyle drawn on plain arrays: the same passes as the GPU shaders in restyle-shader.ts, with the same numbers
 * (`RestyleUniforms`). It is the reference the tests check, and what a phone without WebGL falls back to (on a smaller copy of
 * the picture, because it is much slower than the GPU). Pixels are RGBA, 8 bits each, the first row at the top.
 *
 * The paper grain, the noise and the wobble use the same hash as the shader, worked in 32-bit floats as a GPU does, so both
 * draw the same grain and match to within a step or two of 8-bit colour.
 */
import { ART_CODES, FAINT_BOOST, FAINT_ALIKE, FLAT_REACH, LINE_EDGES, WALL_EDGES, paintNumbers, workSize } from "./restyle-plan.ts";
import type { Finish, RestyleUniforms } from "./restyle-plan.ts";

const LR = 0.2126;
const LG = 0.7152;
const LB = 0.0722;

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const fract = (v: number): number => v - Math.floor(v);
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

// the shader works in 32-bit floats; the hash is worked the same way so that both draw the same grain
const f = Math.fround;
const fract32 = (v: number): number => f(v - Math.floor(v));

function hash21(px: number, py: number): number {
  let x = fract32(f(f(px) * f(123.34)));
  let y = fract32(f(f(py) * f(456.21)));
  const d = f(f(x * f(x + f(45.32))) + f(y * f(y + f(45.32))));
  x = f(x + d);
  y = f(y + d);
  return fract32(f(x * y));
}

function vnoise(px: number, py: number): number {
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  let fx = px - ix;
  let fy = py - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const a = hash21(ix, iy);
  const b = hash21(ix + 1, iy);
  const c = hash21(ix, iy + 1);
  const d = hash21(ix + 1, iy + 1);
  return mix(mix(a, b, fx), mix(c, d, fx), fy) * 2 - 1;
}

function dots(px: number, py: number, spacing: number, amount: number): number {
  const rx = (0.9659 * px + 0.2588 * py) / spacing;
  const ry = (-0.2588 * px + 0.9659 * py) / spacing;
  return clamp01((Math.sqrt(amount) * 0.62 - Math.hypot(fract(rx) - 0.5, fract(ry) - 0.5)) * 8);
}

/** Steps of light: crisp where the light really changes, soft across a gentle slope so that no rings appear. */
function softStep(lum: number, count: number, slope: number, soft: number): number {
  const x = lum * count;
  const half = 0.5 - (0.5 - soft) * smoothstep(0.004, 0.015, slope);
  const lift = 0.5 / count;
  return lift + ((1 - lift) * (Math.floor(x) + smoothstep(0.5 - half, 0.5 + half, fract(x)))) / count;
}

/** More colour for what already has colour; greys, whites and blacks stay as they are. */
function vivid(c: Float64Array, amount: number): number {
  return mix(1, amount, smoothstep(0.03, 0.2, Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2])));
}

/** Brings `c` to the light `target`; in shadows its colour is not stretched with it, so faint noise stays faint. */
function relight(c: Float64Array, lum: number, target: number): void {
  const k = Math.min(target / Math.max(lum, 0.02), 3);
  const colour = mix(Math.min(k, 1), k, smoothstep(0.06, 0.4, lum));
  for (let i = 0; i < 3; i++) c[i] = clamp01(lum * k + (c[i] - lum) * colour);
}

const light = (r: number, g: number, b: number): number => LR * r + LG * g + LB * b;

/** Muted warm colours (skin of every shade, wood, sand) are sharpened, stepped and coloured less than the rest. */
function gentleColour(r: number, g: number, b: number): number {
  const chroma = Math.max(r, g, b) - Math.min(r, g, b);
  return smoothstep(-0.09, -0.01, r - b) * smoothstep(-0.04, 0.02, r - g) * smoothstep(0.02, 0.06, chroma) * (1 - smoothstep(0.36, 0.55, chroma)) * (1 - smoothstep(0.82, 0.93, light(r, g, b)));
}

/** Who and where (swap-guide.ts `guidePicture`): red a person, green a face, blue eyes and lips. */
/** What the line finder saw: how sure it is, one byte a cell (only the graphics chip runs it; the checks hand its answer in here). */
export interface LineMap {
  data: ArrayLike<number>;
  width: number;
  height: number;
}

export interface GuidePicture {
  data: ArrayLike<number>;
  width: number;
  height: number;
}

/** A picture kept between passes: `channels` numbers a pixel, 0..1, in 8-bit steps like the GPU's textures. */
export interface Plane {
  data: Float32Array;
  width: number;
  height: number;
  channels: number;
}

const plane = (width: number, height: number, channels: number): Plane => ({ data: new Float32Array(width * height * channels), width, height, channels });
const byte = (v: number): number => Math.round(clamp01(v) * 255) / 255;

/** A texture lookup at a picture position (0..1), with the same linear blending and clamped edges as the GPU. */
function bilinear(data: ArrayLike<number>, width: number, height: number, channels: number, channel: number, u: number, v: number): number {
  const fx = u * width - 0.5;
  const fy = v * height - 0.5;
  let x0 = Math.floor(fx);
  let y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  let x1 = x0 + 1;
  let y1 = y0 + 1;
  x0 = x0 < 0 ? 0 : x0 >= width ? width - 1 : x0;
  x1 = x1 < 0 ? 0 : x1 >= width ? width - 1 : x1;
  y0 = y0 < 0 ? 0 : y0 >= height ? height - 1 : y0;
  y1 = y1 < 0 ? 0 : y1 >= height ? height - 1 : y1;
  const top = mix(data[(y0 * width + x0) * channels + channel] as number, data[(y0 * width + x1) * channels + channel] as number, tx);
  const bottom = mix(data[(y1 * width + x0) * channels + channel] as number, data[(y1 * width + x1) * channels + channel] as number, tx);
  return mix(top, bottom, ty);
}
const read = (p: Plane, channel: number, u: number, v: number): number => bilinear(p.data, p.width, p.height, p.channels, channel, u, v);
const lightOf = (p: Plane, u: number, v: number): number => light(read(p, 0, u, v), read(p, 1, u, v), read(p, 2, u, v));

/** How much a place is part of a fine stroke: lighter or darker than what lies on both sides of it. */
function fineStroke(base: Plane, u: number, v: number, scale: number): number {
  const reachX = Math.max(1, 1.6 * scale) / base.width;
  const reachY = Math.max(1, 1.6 * scale) / base.height;
  const l0 = lightOf(base, u, v);
  let strength = 0;
  for (let k = 0; k < 4; k++) {
    const wx = k === 0 ? 1 : k === 1 ? 0 : 0.7;
    const wy = k === 0 ? 0 : k === 1 ? 1 : k === 2 ? 0.7 : -0.7;
    const a = lightOf(base, u + wx * reachX, v + wy * reachY) - l0;
    const b = lightOf(base, u - wx * reachX, v - wy * reachY) - l0;
    strength = Math.max(strength, Math.min(a, b), Math.min(-a, -b));
  }
  return smoothstep(0.16, 0.34, strength);
}

/** How white a colour is: bright and nearly without colour. */
function whiteness(r: number, g: number, b: number): number {
  return smoothstep(0.76, 0.86, light(r, g, b)) * (1 - smoothstep(0.14, 0.22, Math.max(r, g, b) - Math.min(r, g, b)));
}

/** The tone correction. Returns RGB in 0..1, in 8-bit steps like every picture kept between passes. */
export function levelsPass(rgba: ArrayLike<number>, width: number, height: number, levels: readonly [number, number, number]): Float32Array {
  const [lo, hi, gamma] = levels;
  const table = new Float32Array(256);
  for (let v = 0; v < 256; v++) table[v] = byte(Math.pow(clamp01((v / 255 - lo) / Math.max(hi - lo, 0.01)), gamma));
  const out = new Float32Array(width * height * 3);
  for (let p = 0; p < width * height; p++) for (let i = 0; i < 3; i++) out[p * 3 + i] = table[rgba[p * 4 + i] as number] as number;
  return out;
}

/** A smaller copy: the mean of four places around each new pixel. */
export function halfPass(src: Plane, width: number, height: number): Plane {
  const out = plane(width, height, 3);
  const dx = 0.25 / width;
  const dy = 0.25 / height;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width;
      const v = (y + 0.5) / height;
      for (let i = 0; i < 3; i++) out.data[(y * width + x) * 3 + i] = byte((read(src, i, u + dx, v + dy) + read(src, i, u - dx, v - dy) + read(src, i, u + dx, v - dy) + read(src, i, u - dx, v + dy)) * 0.25);
    }
  }
  return out;
}

/**
 * Pale air taken away and faint detail brought up (see restyle-shader.ts): how much air lies over each place is found on a
 * broad map from the smaller copy, the light there is opened up and the colour only partly; then what differs only softly
 * from its wider surroundings is enlarged.
 */
export function clearPass(base: Plane, work: { width: number; height: number }, air: readonly [number, number, number], haze: number, guide?: GuidePicture): Plane {
  const small = halfPass(base, work.width, work.height);
  const map = plane(Math.max(1, Math.round(work.width / 4)), Math.max(1, Math.round(work.height / 4)), 3);
  const soften = (from: Plane): Plane => softPass(softPass(from, 1, 0), 0, 1);
  const sx = 2 / work.width;
  const sy = 2 / work.height;
  // without haze the map stays empty, and the clearing below changes nothing
  for (let y = 0; haze > 0 && y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      let dark = 1;
      for (let j = -2; j <= 2; j++) {
        for (let i = -2; i <= 2; i++) {
          const u = (x + 0.5) / map.width + i * sx;
          const v = (y + 0.5) / map.height + j * sy;
          dark = Math.min(dark, read(small, 0, u, v) / air[0], read(small, 1, u, v) / air[1], read(small, 2, u, v) / air[2]);
        }
      }
      const o = (y * map.width + x) * 3;
      map.data[o] = map.data[o + 1] = map.data[o + 2] = byte(dark);
    }
  }
  const smooth = soften(map);
  const { width, height, data } = base;
  const out = plane(width, height, 3);
  const clear = [0, 0, 0];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 3;
      const u = (x + 0.5) / width;
      const v = (y + 0.5) / height;
      const through = Math.max(1 - haze * read(smooth, 0, u, v), 0.45);
      const person = guide ? bilinear(guide.data, guide.width, guide.height, 4, 0, u, v) / 255 : 1;
      const floor = mix(0.17, 0.05, guide ? person : 0);
      for (let i = 0; i < 3; i++) clear[i] = Math.max(((data[o + i] as number) - (air[i] as number)) / through + (air[i] as number), (data[o + i] as number) - floor);
      const opened = light(clear[0] as number, clear[1] as number, clear[2] as number);
      const before = light(data[o] as number, data[o + 1] as number, data[o + 2] as number);
      // taken wide enough that the square blocks of a squeezed video are not brought up along with the features
      const ex = 2.5 / work.width;
      const ey = 2.5 / work.height;
      let fine = 0;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) fine += (i === 0 ? 0.5 : 0.25) * (j === 0 ? 0.5 : 0.25) * lightOf(small, u + i * ex, v + j * ey);
      }
      // pairs of places on opposite sides, at two distances, counted by how near they are in tone: taken in pairs, an even
      // slope cancels out, and a pair with one foot on the sky is left out whole
      let sum = 0;
      let total = 1;
      for (let k = 0; k < 8; k++) {
        const turn = k * 0.7853982 + (k < 4 ? 0 : 0.3926991);
        const reach = k < 4 ? 6 : 12;
        const du = (Math.cos(turn) * reach) / work.width;
        const dv = (Math.sin(turn) * reach) / work.height;
        const one = lightOf(small, u + du, v + dv) - fine;
        const two = lightOf(small, u - du, v - dv) - fine;
        const w = Math.exp(-Math.max(one * one, two * two) / (2 * FAINT_ALIKE * FAINT_ALIKE));
        sum += (one + two) * w;
        total += 2 * w;
      }
      const band = -sum / total;
      const face = guide ? bilinear(guide.data, guide.width, guide.height, 4, 1, u, v) / 255 : 0;
      const lift = FAINT_BOOST * (0.3 + 0.7 * person) * (1 + 0.15 * face);
      for (let i = 0; i < 3; i++) out.data[o + i] = byte(mix(clear[i] as number, opened + ((data[o + i] as number) - before) * (1 + haze / 3), 0.6) + lift * band);
    }
  }
  return out;
}

/** One pass of laying colour flat: the mean of the places `gap` away whose colour is near, never from across a seen line. */
export function flatPass(src: Plane, edges: LineMap | undefined, guide: GuidePicture | undefined, gap: number, reach: number): Plane {
  const { width, height } = src;
  const out = plane(width, height, 3);
  const wallAt = (u: number, v: number): number => (edges ? smoothstep(WALL_EDGES[0], WALL_EDGES[1], bilinear(edges.data, edges.width, edges.height, 1, 0, u, v) / 255) : 0);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width;
      const v = (y + 0.5) / height;
      const o = (y * width + x) * 3;
      const r = src.data[o] as number;
      const g = src.data[o + 1] as number;
      const b = src.data[o + 2] as number;
      // without the detectors nothing is a face
      const far = reach * (1 + 0.35 * (guide ? bilinear(guide.data, guide.width, guide.height, 4, 1, u, v) / 255 : 0));
      let sr = r * 0.25;
      let sg = g * 0.25;
      let sb = b * 0.25;
      let total = 0.25;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          if (i === 0 && j === 0) continue;
          const dx = (i * gap) / width;
          const dy = (j * gap) / height;
          const cr = read(src, 0, u + dx, v + dy);
          const cg = read(src, 1, u + dx, v + dy);
          const cb = read(src, 2, u + dx, v + dy);
          const shut = Math.max(wallAt(u + dx * 0.5, v + dy * 0.5), wallAt(u + dx, v + dy));
          const w = (i === 0 || j === 0 ? 0.125 : 0.0625) * Math.exp(-((cr - r) * (cr - r) + (cg - g) * (cg - g) + (cb - b) * (cb - b)) / (far * far)) * (1 - 0.96 * shut);
          sr += cr * w;
          sg += cg * w;
          sb += cb * w;
          total += w;
        }
      }
      out.data[o] = byte(sr / total);
      out.data[o + 1] = byte(sg / total);
      out.data[o + 2] = byte(sb / total);
    }
  }
  return out;
}

/** Cel shading: one hard shadow colour where a place is darker than its surroundings, a glint where it is lighter. */
export function celPass(flat: Plane, around: Plane, guide: GuidePicture | undefined, finish: Finish): Plane {
  const { width, height } = flat;
  const out = plane(width, height, 3);
  const ex = 0.75 / width;
  const ey = 0.75 / height;
  const tint = light(finish.tint[0], finish.tint[1], finish.tint[2]);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width;
      const v = (y + 0.5) / height;
      const o = (y * width + x) * 3;
      const r = flat.data[o] as number;
      const g = flat.data[o + 1] as number;
      const b = flat.data[o + 2] as number;
      const here = (lightOf(flat, u + ex, v + ey) + lightOf(flat, u - ex, v - ey) + lightOf(flat, u + ex, v - ey) + lightOf(flat, u - ex, v + ey)) * 0.25;
      const far = lightOf(around, u, v);
      const person = guide ? bilinear(guide.data, guide.width, guide.height, 4, 0, u, v) / 255 : 1;
      const face = guide ? bilinear(guide.data, guide.width, guide.height, 4, 1, u, v) / 255 : 0;
      // far darker than around is another surface, a head against the sky say, and that is no shadow
      const lower = far - here;
      const shadow = smoothstep(0.022, 0.08, lower) * (1 - smoothstep(0.16, 0.3, lower)) * finish.shade * (1 - 0.55 * face) * smoothstep(0.07, 0.25, here) * (0.6 + 0.4 * person);
      // a painter shades skin warm, whatever colour the other shadows are
      const skin = Math.max(face, gentleColour(r, g, b) * person);
      const warm = [1.1, 0.93, 0.86];
      const glint = smoothstep(0.035, 0.095, here - far) * finish.glint;
      for (let i = 0; i < 3; i++) {
        const shaded = (flat.data[o + i] as number) * mix(1, mix(finish.tint[i] as number, (warm[i] as number) * tint, skin), shadow);
        out.data[o + i] = byte(1 - (1 - shaded) * (1 - glint));
      }
    }
  }
  return out;
}

/** Which way the light changes at each pixel, as a doubled angle (two numbers) and a strength. */
export function tensorPass(src: Plane): Plane {
  const { width, height, data, channels } = src;
  const out = plane(width, height, 3);
  const tap = (x: number, y: number, i: number): number => data[((y < 0 ? 0 : y >= height ? height - 1 : y) * width + (x < 0 ? 0 : x >= width ? width - 1 : x)) * channels + i] as number;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let e = 0;
      let j = 0;
      let both = 0;
      for (let i = 0; i < 3; i++) {
        const gx = (tap(x + 1, y - 1, i) + 2 * tap(x + 1, y, i) + tap(x + 1, y + 1, i) - tap(x - 1, y - 1, i) - 2 * tap(x - 1, y, i) - tap(x - 1, y + 1, i)) * 0.25;
        const gy = (tap(x - 1, y + 1, i) + 2 * tap(x, y + 1, i) + tap(x + 1, y + 1, i) - tap(x - 1, y - 1, i) - 2 * tap(x, y - 1, i) - tap(x + 1, y - 1, i)) * 0.25;
        e += gx * gx;
        j += gy * gy;
        both += gx * gy;
      }
      const m = Math.sqrt(Math.sqrt(e + j + 1e-12));
      const cube = m * m * m;
      const o = (y * width + x) * 3;
      out.data[o] = byte((Math.min(1, Math.max(-1, (e - j) / cube)) * 127 + 128) / 255);
      out.data[o + 1] = byte((Math.min(1, Math.max(-1, (2 * both) / cube)) * 127 + 128) / 255);
      out.data[o + 2] = byte(m);
    }
  }
  return out;
}

/** A plain soft blur along one direction (`dx`, `dy` in pixels). */
export function softPass(src: Plane, dx: number, dy: number): Plane {
  const { width, height, data } = src;
  const out = plane(width, height, 3);
  const near = Array.from({ length: 5 }, (_, i) => Math.exp(-(i * i) / 8));
  let total = 1;
  for (let i = 1; i <= 4; i++) total += 2 * (near[i] as number);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 3;
      for (let c = 0; c < 3; c++) {
        let sum = data[o + c] as number;
        for (let i = 1; i <= 4; i++) {
          const ax = Math.min(width - 1, x + i * dx);
          const ay = Math.min(height - 1, y + i * dy);
          const bx = Math.max(0, x - i * dx);
          const by = Math.max(0, y - i * dy);
          sum += ((data[(ay * width + ax) * 3 + c] as number) + (data[(by * width + bx) * 3 + c] as number)) * (near[i] as number);
        }
        out.data[o + c] = byte(sum / total);
      }
    }
  }
  return out;
}

/** The flow at a place: cosine and sine of the direction the light changes in, edge strength, how ordered. */
function flowAt(tensor: Plane, u: number, v: number, out: Float64Array): Float64Array {
  const x = (read(tensor, 0, u, v) * 255 - 128) / 127;
  const y = (read(tensor, 1, u, v) * 255 - 128) / 127;
  const m = read(tensor, 2, u, v);
  const len = Math.hypot(x, y);
  const theta = len > 0.004 ? 0.5 * Math.atan2(y, x) : 0;
  out[0] = Math.cos(theta);
  out[1] = Math.sin(theta);
  out[2] = m;
  out[3] = clamp01(len / (m + 0.02));
  return out;
}

/** The painterly smoothing (anisotropic Kuwahara with polynomial weights), see restyle-shader.ts. */
export function paintPass(src: Plane, tensor: Plane, radius: number): Plane {
  const { width, height, data } = src;
  const out = plane(width, height, 3);
  const reach = Math.min(6, Math.ceil(2 * radius));
  const zeta = 2 / radius;
  const eta = (zeta + 0.92387953) / 0.14644661;
  const m = new Float64Array(32); // eight slices × (r, g, b, weight)
  const q = new Float64Array(24);
  const w = new Float64Array(8);
  const flow = new Float64Array(4);
  const square = (z: number): number => (z > 0 ? z * z : 0);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      flowAt(tensor, (x + 0.5) / width, (y + 0.5) / height, flow);
      const a = radius * Math.min(2, Math.max(1, 1 + flow[3]));
      const b = radius * Math.min(1, Math.max(0.5, 1 / (1 + flow[3])));
      const c = -flow[1];
      const s = flow[0];
      m.fill(0);
      q.fill(0);
      for (let j = -reach; j <= reach; j++) {
        const row = (y + j < 0 ? 0 : y + j >= height ? height - 1 : y + j) * width;
        for (let i = -reach; i <= reach; i++) {
          const px = ((i * c + j * s) / a) * 0.5;
          const py = ((j * c - i * s) / b) * 0.5;
          const rr = px * px + py * py;
          if (rr > 0.25) continue;
          const at = (row + (x + i < 0 ? 0 : x + i >= width ? width - 1 : x + i)) * 3;
          let xx = zeta - eta * px * px;
          let yy = zeta - eta * py * py;
          w[0] = square(py + xx);
          w[2] = square(-px + yy);
          w[4] = square(-py + xx);
          w[6] = square(px + yy);
          const rx = 0.70710678 * (px - py);
          const ry = 0.70710678 * (px + py);
          xx = zeta - eta * rx * rx;
          yy = zeta - eta * ry * ry;
          w[1] = square(ry + xx);
          w[3] = square(-rx + yy);
          w[5] = square(-ry + xx);
          w[7] = square(rx + yy);
          const g = Math.exp(-3.125 * rr) / ((w[0] as number) + (w[1] as number) + (w[2] as number) + (w[3] as number) + (w[4] as number) + (w[5] as number) + (w[6] as number) + (w[7] as number) + 1e-9);
          const r0 = data[at] as number;
          const g0 = data[at + 1] as number;
          const b0 = data[at + 2] as number;
          for (let k = 0; k < 8; k++) {
            const wk = (w[k] as number) * g;
            if (wk === 0) continue;
            m[k * 4] += r0 * wk;
            m[k * 4 + 1] += g0 * wk;
            m[k * 4 + 2] += b0 * wk;
            m[k * 4 + 3] += wk;
            q[k * 3] += r0 * r0 * wk;
            q[k * 3 + 1] += g0 * g0 * wk;
            q[k * 3 + 2] += b0 * b0 * wk;
          }
        }
      }
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let total = 0;
      for (let k = 0; k < 8; k++) {
        const n = m[k * 4 + 3] as number;
        if (n <= 1e-6) continue;
        const mr = (m[k * 4] as number) / n;
        const mg = (m[k * 4 + 1] as number) / n;
        const mb = (m[k * 4 + 2] as number) / n;
        const spread = Math.abs((q[k * 3] as number) / n - mr * mr) + Math.abs((q[k * 3 + 1] as number) / n - mg * mg) + Math.abs((q[k * 3 + 2] as number) / n - mb * mb);
        const weight = 1 / (1 + Math.pow(1000 * spread, 4));
        sr += mr * weight;
        sg += mg * weight;
        sb += mb * weight;
        total += weight;
      }
      const o = (y * width + x) * 3;
      const calm = total > 1e-12;
      out.data[o] = byte(calm ? sr / total : (data[o] as number));
      out.data[o + 1] = byte(calm ? sg / total : (data[o + 1] as number));
      out.data[o + 2] = byte(calm ? sb / total : (data[o + 2] as number));
    }
  }
  return out;
}

/** The painterly smoothing of one picture at its own size (RGB in 0..1): what `restylePixels` does to its smaller copy. */
export function smoothPass(rgba: ArrayLike<number>, width: number, height: number, radius: number): Float32Array {
  const src = plane(width, height, 3);
  for (let p = 0; p < width * height; p++) for (let i = 0; i < 3; i++) src.data[p * 3 + i] = (rgba[p * 4 + i] as number) / 255;
  if (radius <= 0) return src.data;
  const tensor = softPass(softPass(tensorPass(src), 1, 0), 0, 1);
  return paintPass(src, tensor, radius + 1.5).data;
}

/**
 * The painting brought back to full size along the sharp picture's edges, with a little more local contrast. The fourth
 * number marks thin bright strokes, from which the burned-in captions are found.
 */
export function fullPass(paint: Plane, small: Plane, base: Plane, broad: Plane, painted: boolean, punch: number, scale: number, keep = 0.85): Plane {
  const { width, height } = base;
  const out = plane(width, height, 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width;
      const v = (y + 0.5) / height;
      const sharp = [base.data[(y * width + x) * 3] as number, base.data[(y * width + x) * 3 + 1] as number, base.data[(y * width + x) * 3 + 2] as number] as const;
      let r: number = sharp[0];
      let g: number = sharp[1];
      let b: number = sharp[2];
      if (painted) {
        const qx = u * small.width - 0.5;
        const qy = v * small.height - 0.5;
        const nx = Math.floor(qx + 0.5);
        const ny = Math.floor(qy + 0.5);
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let total = 0;
        for (let j = -1; j <= 1; j++) {
          for (let i = -1; i <= 1; i++) {
            const su = (nx + i + 0.5) / small.width;
            const sv = (ny + j + 0.5) / small.height;
            const dr = read(small, 0, su, sv) - sharp[0];
            const dg = read(small, 1, su, sv) - sharp[1];
            const db = read(small, 2, su, sv) - sharp[2];
            const weight = Math.exp(-((nx + i - qx) * (nx + i - qx) + (ny + j - qy) * (ny + j - qy)) / 1.2) * Math.exp(-(dr * dr + dg * dg + db * db) / 0.045) + 1e-5;
            sr += read(paint, 0, su, sv) * weight;
            sg += read(paint, 1, su, sv) * weight;
            sb += read(paint, 2, su, sv) * weight;
            total += weight;
          }
        }
        r = sr / total;
        g = sg / total;
        b = sb / total;
        const more = Math.min(0.12, Math.max(-0.12, (light(r, g, b) - lightOf(broad, u, v)) * punch * mix(1, 0.3, gentleColour(r, g, b))));
        r = clamp01(r + more);
        g = clamp01(g + more);
        b = clamp01(b + more);
        // fine strokes (small print, stripes, lashes): the smoothing is taken back there
        const fine = fineStroke(base, u, v, scale) * keep;
        r = mix(r, sharp[0], fine);
        g = mix(g, sharp[1], fine);
        b = mix(b, sharp[2], fine);
      }
      // thin bright strokes: white, with something darker on both sides, as subtitle letters are even with a soft shadow
      const l0 = light(sharp[0] as number, sharp[1] as number, sharp[2] as number);
      const white = whiteness(sharp[0] as number, sharp[1] as number, sharp[2] as number);
      let ridge = 0;
      if (white > 0) {
        for (let n = 0; n < 2; n++) {
          const reachX = Math.max(1, (n === 0 ? 2 : 4) * scale) / width;
          const reachY = Math.max(1, (n === 0 ? 2 : 4) * scale) / height;
          for (let k = 0; k < 4; k++) {
            const wx = k === 0 ? 1 : k === 1 ? 0 : 0.7;
            const wy = k === 0 ? 0 : k === 1 ? 1 : k === 2 ? 0.7 : -0.7;
            const a = l0 - lightOf(base, u + wx * reachX, v + wy * reachY);
            const c = l0 - lightOf(base, u - wx * reachX, v - wy * reachY);
            ridge = Math.max(ridge, Math.min(a, c));
          }
        }
      }
      const o = (y * width + x) * 4;
      out.data[o] = byte(r);
      out.data[o + 1] = byte(g);
      out.data[o + 2] = byte(b);
      out.data[o + 3] = byte(white * smoothstep(0.05, 0.15, ridge));
    }
  }
  return out;
}

/** The difference of two blurs taken across the edge only, relative to the light there. One number a pixel. */
export function dogPass(full: Plane, base: Plane, tensor: Plane, sigma: number): Plane {
  const { width, height } = base;
  const out = plane(width, height, 1);
  const wide = sigma * 1.6;
  const reach = Math.min(Math.ceil(2 * wide), 6);
  const flow = new Float64Array(4);
  const lightAt = (u: number, v: number): number => light(mix(read(full, 0, u, v), read(base, 0, u, v), 0.3), mix(read(full, 1, u, v), read(base, 1, u, v), 0.3), mix(read(full, 2, u, v), read(base, 2, u, v), 0.3));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width;
      const v = (y + 0.5) / height;
      flowAt(tensor, u, v, flow);
      const dx = flow[0] / width;
      const dy = flow[1] / height;
      let a = lightAt(u, v);
      let b = a;
      let na = 1;
      let nb = 1;
      for (let i = 1; i <= reach; i++) {
        const both = lightAt(u + dx * i, v + dy * i) + lightAt(u - dx * i, v - dy * i);
        const wa = Math.exp(-(i * i) / (2 * sigma * sigma));
        const wb = Math.exp(-(i * i) / (2 * wide * wide));
        a += both * wa;
        b += both * wb;
        na += 2 * wa;
        nb += 2 * wb;
      }
      const d = (a / na - 0.985 * (b / nb)) / (b / nb + 0.35);
      // kept with 16 bits, as the GPU does
      const kept = Math.min(0.99999, Math.max(0, d * 2 + 0.5)) * 255;
      out.data[y * width + x] = Math.floor(kept) / 255 + Math.round((kept - Math.floor(kept)) * 255) / 255 / 255;
    }
  }
  return out;
}

/** Ink in the first number: the lines gathered along the flow. Pencil strokes in the other two. */
export function linesPass(dog: Plane, tensor: Plane, u: RestyleUniforms, strokes: boolean, step: number, full: Plane, learned?: LineMap, brush = 1, seed: readonly [number, number] = u.phase): Plane {
  const { width, height } = dog;
  const out = plane(width, height, 4);
  const flow = new Float64Array(4);
  const other = new Float64Array(4);
  const scale = u.scale;
  const broad = brush >= 1.5;
  const gap = Math.max(1, 0.9 * scale) * (broad ? 0.5 * brush : 1);
  const cell = Math.max(1.2, 0.9 * scale) * brush;
  const edgeAt = (x: number, y: number): number => (read(dog, 0, x, y) - 0.5) * 0.5;
  const farX = Math.max(3, 6 * scale) / width;
  const farY = Math.max(3, 6 * scale) / height;
  const stroke = (px: number, py: number, order: number, set: number): number => {
    // a painter's dabs turn about as they cover a wide flat place; a pencil's shading keeps its slant
    const fixed = set + (broad ? vnoise(px / (70 * scale) + seed[0], py / (70 * scale) + seed[1]) * 1.6 : 0);
    const follow = smoothstep(0.14, 0.3, flow[2]) * smoothstep(0.35, 0.75, order);
    const along = Math.atan2(flow[0], -flow[1]);
    const vx = follow * Math.cos(2 * along) + (1 - follow) * Math.cos(2 * fixed);
    const vy = follow * Math.sin(2 * along) + (1 - follow) * Math.sin(2 * fixed);
    const angle = 0.5 * Math.atan2(vy, vx);
    const dx = Math.cos(angle) * gap;
    const dy = Math.sin(angle) * gap;
    let sum = 0;
    for (let i = -8; i <= 8; i++) sum += vnoise((px + dx * i) / cell + seed[0], (py + dy * i) / cell + seed[1]);
    return clamp01(0.5 + (sum / 17) * 1.8);
  };
  // a picture without one thin bright stroke skips the lettering lookups, which would all give nothing
  let anyStroke = false;
  for (let i = 3; i < full.data.length && !anyStroke; i += 4) anyStroke = (full.data[i] as number) > 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const tx = (x + 0.5) / width;
      const ty = (y + 0.5) / height;
      flowAt(tensor, tx, ty, flow);
      let acc = edgeAt(tx, ty);
      let den = 1;
      for (let side = 1; side >= -1; side -= 2) {
        let dx = -flow[1] * side;
        let dy = flow[0] * side;
        let ax = tx;
        let ay = ty;
        for (let i = 1; i <= 6; i++) {
          ax += (dx * step) / width;
          ay += (dy * step) / height;
          const weight = Math.exp(-(i * i) / 18);
          acc += edgeAt(ax, ay) * weight;
          den += weight;
          flowAt(tensor, ax, ay, other);
          const turn = -other[1] * dx + other[0] * dy < 0 ? -1 : 1;
          dx = -other[1] * turn;
          dy = other[0] * turn;
        }
      }
      const order =
        (flow[3] + flowAt(tensor, tx + farX, ty + farY, other)[3] + flowAt(tensor, tx - farX, ty - farY, other)[3] + flowAt(tensor, tx + farX, ty - farY, other)[3] + flowAt(tensor, tx - farX, ty + farY, other)[3]) * 0.2;
      const d = (acc / den) * (0.35 + 0.65 * smoothstep(0.25, 0.6, order));
      const eps = Math.max(u.edge[1] * 0.1, 0.001);
      const o = (y * width + x) * 4;
      out.data[o] = byte(smoothstep(0.35 * eps, 1.35 * eps, -d) * u.edge[0]);
      out.data[o + 1] = byte(strokes ? stroke(x + 0.5, y + 0.5, order, -0.95) : 0.5);
      out.data[o + 2] = byte(strokes ? stroke(x + 0.5, y + 0.5, order, 0.75) : 0.5);
      // patches of lettering: many thin bright strokes, turning on and off along more than one row
      let total = 0;
      let busy = 0;
      const gap3 = Math.max(1, 3 * scale);
      if (anyStroke) {
        for (let j = -2; j <= 2; j++) {
          let last = 0;
          let changes = 0;
          for (let i = -3; i <= 3; i++) {
            const s = read(full, 3, tx + (i * gap3) / width, ty + (j * gap3) / height);
            total += s;
            const tone = s > 0.5 ? 1 : s < 0.15 ? -1 : 0;
            if (tone !== 0) {
              if (last !== 0 && tone !== last) changes++;
              last = tone;
            }
          }
          if (changes > 1) busy++;
        }
      }
      const region = smoothstep(0.05, 0.12, total / 35) * Math.min(1, busy * 0.5);
      if (learned) {
        const sure = bilinear(learned.data, learned.width, learned.height, 1, 0, tx, ty) / 255;
        out.data[o] = byte(smoothstep(LINE_EDGES[0], LINE_EDGES[1], sure) * u.edge[0] * (1 - smoothstep(0, 0.3, region)));
      }
      out.data[o + 3] = byte(region);
    }
  }
  return out;
}

/** The look itself. Returns RGBA bytes. */
export function stylePass(base: Plane, full: Plane, lines: Plane, broad: Plane, guide: GuidePicture | undefined, u: RestyleUniforms, learned = false, source: Plane = base): Uint8ClampedArray {
  const { width, height } = base;
  const out = new Uint8ClampedArray(width * height * 4);
  const [w, h] = u.size;

  const lumAt = (x: number, y: number): number => lightOf(full, x, y);
  const baseAt = (x: number, y: number): number => lightOf(base, x, y);
  const inkAt = (x: number, y: number): number => read(lines, 0, x, y);
  // without the detectors everything counts as a person and nothing as a face
  const seenAt = (channel: number, x: number, y: number): number => (guide ? bilinear(guide.data, guide.width, guide.height, 4, channel, x, y) / 255 : channel === 0 ? 1 : 0);

  const paper = u.paperColour;
  const line3 = u.lineColour;
  const paperLum = Math.max(light(paper[0], paper[1], paper[2]), 0.05);
  const block = Math.max(2, Math.floor(h / 130 + 0.5));
  const scale = u.scale;
  const c = new Float64Array(3);
  const own = new Float64Array(3);
  const finish = u.finish;
  /** How much a place is on the edge of a figure, looking `reach` pixels either side in the person mask. */
  const rimAt = (x: number, y: number, reach: number): number => {
    const rx = Math.max(1, reach) / w;
    const ry = Math.max(1, reach) / h;
    return smoothstep(0.25, 0.75, Math.hypot(seenAt(0, x + rx, y) - seenAt(0, x - rx, y), seenAt(0, x, y + ry) - seenAt(0, x, y - ry)));
  };
  // a picture without any patch of lettering skips the caption lookups, which would all give nothing
  let anyLettering = false;
  for (let i = 3; i < lines.data.length && !anyLettering; i += 4) anyLettering = (lines.data[i] as number) > 0;
  /**
   * How white a place is, by the softer measure used inside lettering: squeezed video leaves thin letters greyish. Read from
   * the frame as it was filmed: the tone and haze corrections darken a thin greyish stroke.
   */
  const softWhite = (x: number, y: number): number => {
    const r = read(source, 0, x, y);
    const g = read(source, 1, x, y);
    const b = read(source, 2, x, y);
    return smoothstep(0.62, 0.8, light(r, g, b)) * (1 - smoothstep(0.16, 0.26, Math.max(r, g, b) - Math.min(r, g, b)));
  };
  /** A burned-in caption: how much a place is a letter, how much the dark ring around the letters, and the patch. */
  const captionAt = (x: number, y: number): [number, number, number] => {
    if (!anyLettering) return [0, 0, 0];
    const wide = Math.max(1, 3 * scale);
    let region = 0;
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) region = Math.max(region, read(lines, 3, x + (i * wide) / w, y + (j * wide) / h));
    }
    region = smoothstep(0, 0.6, region);
    if (region <= 0) return [0, 0, 0];
    const near = Math.max(1, 1.6 * scale);
    let stroke = 0;
    for (let j = -1; j <= 1; j++) {
      // white places look twice as far too, or a thin letter the detector missed part of loses that part to the painting
      for (let i = -1; i <= 1; i++) stroke = Math.max(stroke, read(full, 3, x + (i * near) / w, y + (j * near) / h), read(full, 3, x + (2 * i * near) / w, y + (2 * j * near) / h) * softWhite(x, y));
    }
    stroke = region * smoothstep(0.1, 0.6, stroke);
    if (stroke <= 0) return [0, 0, region];
    // the dark ring follows the shapes of the letters: places with white beside them get it, and so does whatever was
    // already dark there, as the outline of outlined lettering is
    const beside = Math.max(1, 1.2 * scale);
    const white = softWhite(x, y);
    let letters = white;
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) letters = Math.max(letters, softWhite(x + (i * beside) / w, y + (j * beside) / h));
    }
    letters = Math.max(letters, 1 - smoothstep(0.2, 0.45, lightOf(source, x, y)));
    return [stroke * white, stroke * (1 - white) * letters, region];
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let px = x + 0.5;
      let py = y + 0.5;
      let uvx = px / w;
      let uvy = py / h;
      if (u.wobble[0] > 0) {
        const qx = px / Math.max(u.wobble[1], 1) + u.phase[0];
        const qy = py / Math.max(u.wobble[1], 1) + u.phase[1];
        uvx += (vnoise(qx, qy) * u.wobble[0]) / w;
        uvy += (vnoise(qx + 31.7, qy + 17.3) * u.wobble[0]) / h;
      }
      if (u.art === ART_CODES.pixel) {
        px = (Math.floor(px / block) + 0.5) * block;
        py = (Math.floor(py / block) + 0.5) * block;
        uvx = px / w;
        uvy = py / h;
      } else if (u.art === ART_CODES.watercolour || u.art === ART_CODES.oil) {
        const water = u.art === ART_CODES.watercolour;
        const size = (water ? 9 : 6) * scale;
        const push = (water ? 2.5 : 3) * scale;
        const qx = px / size;
        const qy = py / size;
        uvx += (vnoise(qx, qy) * push) / w;
        uvy += (vnoise(qx + (water ? 13.1 : 41.3), qy + (water ? 7.7 : 2.9)) * push) / h;
      }

      c[0] = read(full, 0, uvx, uvy);
      c[1] = read(full, 1, uvx, uvy);
      c[2] = read(full, 2, uvx, uvy);
      const painted = [c[0], c[1], c[2]] as const;
      let lum = light(c[0], c[1], c[2]);
      const person = seenAt(0, uvx, uvy);
      const face = seenAt(1, uvx, uvy);
      const back = 1 - person;
      const gentle = Math.max(gentleColour(c[0], c[1], c[2]), face);
      const strokeOne = read(lines, 1, uvx, uvy);
      const strokeTwo = read(lines, 2, uvx, uvy);

      // the lines, a touch thicker for the bold looks (the line finder's are already a full pen wide)
      const thicker = learned ? Math.max(0, u.edge[3] - 2.2) * 0.6 : u.edge[3] * 0.55;
      const rim = finish.outline > 0 ? rimAt(uvx, uvy, 3 * scale) : 0;
      // away from a figure's outline a painted look is inked finer, so faint flecks of skin and ground are left off; inside
      // a figure the ink is also a shade lighter than the outline
      const inner = finish.outline > 0 && u.tone < 0.5 && guide ? 1 - rim : 0;
      const tx = (thicker * (1 - inner * person)) / w;
      const ty = (thicker * (1 - inner * person)) / h;
      let line = Math.max(inkAt(uvx, uvy), inkAt(uvx + tx, uvy), inkAt(uvx - tx, uvy), inkAt(uvx, uvy + ty), inkAt(uvx, uvy - ty));
      // drawn lines would close up small print and other fine strokes, which already carry their own dark, so they are held back
      if (line > 0 && !learned) line = mix(line, inkAt(uvx, uvy) * 0.3, fineStroke(base, uvx, uvy, scale));
      // behind people only clear edges are drawn, so the soft shapes of sky and far walls stay open
      if (learned && line > 0 && back > 0) {
        const rx = Math.max(1, 1.5 * scale) / w;
        const ry = Math.max(1, 1.5 * scale) / h;
        const around = [baseAt(uvx, uvy), baseAt(uvx + rx, uvy), baseAt(uvx - rx, uvy), baseAt(uvx, uvy + ry), baseAt(uvx, uvy - ry)];
        line *= 1 - back * (1 - smoothstep(0.09, 0.2, Math.max(...around) - Math.min(...around)));
        // and the soft edges of clouds, pale on both sides, are barely drawn at all
        line *= 1 - 0.85 * back * smoothstep(0.5, 0.72, Math.min(...around)) * (1 - smoothstep(0.35, 0.75, (y + 0.5) / h));
      }
      line = mix(line, smoothstep(0.35, 0.95, line) * mix(1, 0.82, person), inner);
      // the outside of a figure is drawn with a heavier pen than what is inside it
      if (finish.outline > 0) {
        if (rim > 0) {
          const wx = Math.max(1, 2.4 * scale) / w;
          const wy = Math.max(1, 2.4 * scale) / h;
          let wide = Math.max(inkAt(uvx + wx, uvy), inkAt(uvx - wx, uvy), inkAt(uvx, uvy + wy), inkAt(uvx, uvy - wy));
          wide = Math.max(wide, inkAt(uvx + wx * 0.7, uvy + wy * 0.7), inkAt(uvx - wx * 0.7, uvy - wy * 0.7), inkAt(uvx + wx * 0.7, uvy - wy * 0.7), inkAt(uvx - wx * 0.7, uvy + wy * 0.7));
          line = Math.max(line, wide * rim * finish.outline);
        }
      }
      // where a cel was shaded the figure already has its tones, and its shadows have their colour
      const cel = finish.shade > 0 && guide ? person : 0;
      const cast = finish.shade > 0 ? 0.35 : 1;
      let stroke = line;

      if (u.tone < 0.5) {
        const ex = 1.5 / w;
        const ey = 1.5 / h;
        const east = lumAt(uvx + ex, uvy);
        const west = lumAt(uvx - ex, uvy);
        const south = lumAt(uvx, uvy + ey);
        const north = lumAt(uvx, uvy - ey);
        const around = (east + west + south + north) * 0.25;
        const slope = Math.hypot(east - west, south - north) / 3;
        const stepped = (count: number, soft: number): number => lum + Math.min(0.14, Math.max(-0.14, softStep(around, count, slope, soft) - around));
        if (u.art === ART_CODES.classic) {
          if (u.bands > 0.5) {
            const soft = u.halftone[0] > 0 || u.bands < 4.5 ? 0.06 : 0.12;
            const target = lum + (stepped(u.bands, soft) - lum) * (1 - 0.75 * cel);
            own.set(c);
            relight(c, lum, target);
            for (let i = 0; i < 3; i++) c[i] = mix(c[i], own[i], gentle * 0.2);
            lum = light(c[0], c[1], c[2]);
          }
          // white cloth and pale walls are not made more colourful, or the faint tint of the sky light shows on them
          const more = vivid(c, u.saturation - 0.4 * gentle - 0.2 * face - 0.25 * smoothstep(0.55, 0.85, lum));
          for (let i = 0; i < 3; i++) c[i] = Math.pow(clamp01(mix(lum, c[i], more)), 0.92);
          // a painter's shadows lean cool and lights lean warm; skin of every shade keeps its own colour in the dark
          const shade = (1 - smoothstep(0.2, 0.55, lum)) * 0.7 * cast * (1 - Math.max(gentle, cel));
          const warm = smoothstep(0.55, 0.85, lum);
          for (let i = 0; i < 3; i++) c[i] = clamp01(mix(c[i], c[i] * ([0.86, 0.82, 1.08][i] as number) + ([0, 0, 0.05][i] as number), shade) + ([0.05, 0.025, -0.02][i] as number) * warm);
          const grey = light(c[0], c[1], c[2]);
          for (let i = 0; i < 3; i++) c[i] = mix(c[i], mix(c[i], grey, 0.15) * 0.9 + 0.1, back * 0.5);
          if (u.halftone[0] > 0) {
            // comic print: solid blacks in the deepest places, and the off-white of newsprint
            const solid = 1 - 0.6 * (1 - smoothstep(0.1, 0.24, lum)) * (1 - Math.max(face, gentle));
            for (let i = 0; i < 3; i++) c[i] = clamp01((c[i] * solid * ([1, 0.975, 0.92][i] as number) - 0.5) * 1.12 + 0.52);
            const spot = dots(px, py, u.halftone[1], clamp01((0.55 - lum) / 0.55) * (1 - 0.6 * gentle)) * u.halftone[0];
            for (let i = 0; i < 3; i++) c[i] = mix(c[i], c[i] * 0.4, spot);
          }
        } else if (u.art === ART_CODES.anime) {
          const target = lum + (stepped(4, 0.08) - lum) * (1 - 0.6 * gentle) * (1 - 0.75 * cel);
          own.set(c);
          relight(c, lum, target);
          for (let i = 0; i < 3; i++) c[i] = mix(c[i], own[i], gentle * 0.3);
          lum = light(c[0], c[1], c[2]);
          const more = vivid(c, u.saturation - 0.35 * gentle);
          // bright and airy, but skin is not to be lightened
          for (let i = 0; i < 3; i++) {
            const plain = clamp01(mix(lum, c[i], more));
            c[i] = mix(Math.pow(1 - (1 - plain) * 0.93, 0.9), plain, gentle * 0.7);
          }
          // the anime colour script: violet shadows, warm lights
          const shade = (1 - smoothstep(0.22, 0.62, lum)) * 0.85 * mix(cast, 1, 0.3) * (1 - Math.max(gentle, cel));
          const warm = smoothstep(0.55, 0.85, lum);
          for (let i = 0; i < 3; i++) c[i] = clamp01(mix(c[i], c[i] * ([0.8, 0.74, 1.12][i] as number) + ([0.03, 0, 0.09][i] as number), shade) + ([0.07, 0.035, -0.02][i] as number) * warm);
          const glow = Math.min(0.25, Math.max(0, (lightOf(broad, uvx, uvy) - 0.68) * 0.9));
          const air = [0.86, 0.93, 1];
          for (let i = 0; i < 3; i++) {
            const lifted = 1 - (1 - c[i]) * (1 - glow);
            c[i] = mix(lifted, lifted * 0.85 + (air[i] as number) * 0.15, back);
          }
          stroke = line * 0.95;
        } else if (u.art === ART_CODES.watercolour) {
          const target = stepped(u.bands, 0.3);
          relight(c, lum, target);
          const more = vivid(c, u.saturation);
          // the lights are left as bare paper
          const bare = smoothstep(0.7, 0.95, lum) * 0.5 * (1 - face);
          for (let i = 0; i < 3; i++) c[i] = mix(1 - (1 - clamp01(mix(target, c[i], more))) * 0.82, 1, bare);
          const grainy = vnoise(px / (2.5 * scale), py / (2.5 * scale)) * 0.035 + vnoise(px / (23 * scale), py / (23 * scale)) * 0.055;
          const pool = 1 - 0.3 * smoothstep(0.015, 0.09, slope);
          for (let i = 0; i < 3; i++) c[i] = Math.min(1, mix(clamp01(c[i] + grainy * (1.1 - target)) * pool, 1, back * 0.2) * (paper[i] as number) * 1.04);
          stroke = line * 0.5;
        } else if (u.art === ART_CODES.oil) {
          const rx = (1.5 * scale) / w;
          const ry = (1.5 * scale) / h;
          const relief = lumAt(uvx - rx, uvy - ry) - lumAt(uvx + rx, uvy + ry);
          const weave = Math.sin((px * 2.1) / scale) * Math.sin((py * 2.1) / scale) * 0.025;
          // brush strokes: streaks of thicker and thinner paint along the shapes, whose ridges catch the light
          const vx = (x + 0.5) / w;
          const vy = (y + 0.5) / h;
          const body = read(lines, 1, vx, vy) - 0.5;
          const lit = read(lines, 1, vx - rx, vy - ry) - read(lines, 1, vx + rx, vy + ry);
          // lighter on faces, and on a pale sky where heavy strokes would look like corrugated sheet
          const soft = (1 - 0.6 * face) * (1 - 0.65 * smoothstep(0.72, 0.95, lum));
          const brushed = (body * 0.075 + Math.min(0.055, Math.max(-0.055, lit * 0.35))) * soft;
          for (let i = 0; i < 3; i++) c[i] = clamp01((clamp01(mix(lum, c[i], u.saturation)) - 0.5) * 1.12 + 0.5 + Math.min(0.05, Math.max(-0.05, relief * 0.45)) + brushed + weave);
          stroke = 0;
        } else if (u.art === ART_CODES.popart) {
          const target = softStep(around, u.bands, slope, 0.06);
          const front = target > 0.74 ? [1, 0.92, 0.35] : target > 0.5 ? [1, 0.5, 0.15] : target > 0.3 ? [0.86, 0.16, 0.44] : [0.12, 0.09, 0.36];
          const behind = target > 0.74 ? [1, 0.84, 0.14] : target > 0.5 ? [0.25, 0.8, 0.85] : target > 0.3 ? [0.15, 0.35, 0.8] : [0.1, 0.08, 0.3];
          relight(c, lum, target);
          const more = vivid(c, u.saturation);
          const ground = smoothstep(0.35, 0.65, back);
          for (let i = 0; i < 3; i++) c[i] = mix(mix(front[i] as number, behind[i] as number, ground), clamp01(mix(target, c[i], more)), 0.45);
          if (u.halftone[0] > 0) {
            const spot = dots(px, py, u.halftone[1] * 1.4, clamp01((0.75 - target) / 0.75) * (1 - 0.5 * gentle)) * u.halftone[0];
            for (let i = 0; i < 3; i++) c[i] = mix(c[i], c[i] * 0.45, spot);
          }
        } else if (u.art === ART_CODES.pixel) {
          const cellX = Math.floor(px / block) % 2;
          const cellY = Math.floor(py / block) % 2;
          const dither = cellY < 0.5 ? (cellX < 0.5 ? -0.375 : 0.125) : cellX < 0.5 ? 0.375 : -0.125;
          const steps = Math.max(u.bands - 1, 1);
          // the light and the colour are stepped apart: stepping red, green and blue on their own turns a grey wall into rainbow bands
          const more = vivid(c, u.saturation);
          const level = Math.floor(lum * steps + 0.5 + dither * (u.ring > 0.5 ? 0.22 * person : 0.15)) / steps;
          for (let i = 0; i < 3; i++) c[i] = clamp01(level + Math.floor((c[i] - lum) * more * 8 + 0.5) / 8);
          const bx = (block * 0.33) / w;
          const by = (block * 0.33) / h;
          const crossed = Math.max(inkAt(uvx + bx, uvy + by), inkAt(uvx - bx, uvy - by), inkAt(uvx + bx, uvy - by), inkAt(uvx - bx, uvy + by));
          stroke = (Math.max(line, crossed) < 0.5 ? 0 : 1) * 0.75;
        } else {
          const top = Math.max(c[0], c[1], c[2]);
          const bottom = Math.min(c[0], c[1], c[2]);
          const across = (x + 0.5) / w; // the shader's vUV.x
          const glowing = [0, 1, 2].map((i) => mix(top - bottom > 0.08 ? (c[i] - bottom) / (top - bottom) : mix([0.1, 0.9, 1][i] as number, [1, 0.25, 0.8][i] as number, across), 1, 0.12));
          if (u.art === ART_CODES.neon) {
            let halo = 0;
            // a spiral of places, so that the glow never repeats the line as a second ring
            for (let n = 0; n < 12; n++) {
              const turn = n * 2.3999632;
              const far = Math.sqrt((n + 0.5) / 12) * 9 * scale;
              halo += inkAt(uvx + (Math.cos(turn) * far) / w, uvy + (Math.sin(turn) * far) / h);
            }
            halo = clamp01(halo * 0.22);
            for (let i = 0; i < 3; i++) c[i] = mix(clamp01((paper[i] as number) + c[i] * (0.22 + 0.3 * person) + (glowing[i] as number) * halo * 0.8), mix(glowing[i] as number, line3[i] as number, 0.55), line);
          } else {
            const shading = u.hatch > 0 ? 0.3 + 0.6 * smoothstep(0.4, 0.62, strokeOne) * u.hatch : 0.5;
            // the figures are filled in solidly enough to be read as people, darker skin included
            const fill = smoothstep(0.12, 0.92, Math.sqrt(lum)) * mix(shading, 0.85, face) * (0.3 + 0.7 * person) + 0.1 * person;
            let amount = Math.max(fill, line * 0.95);
            amount *= 0.62 + 0.38 * clamp01(vnoise(px / (1.3 * scale), py / (1.3 * scale)) + 0.6);
            const smudge = vnoise(px / (60 * scale), py / (60 * scale)) * 0.025;
            for (let i = 0; i < 3; i++) c[i] = mix((paper[i] as number) + smudge, mix(line3[i] as number, glowing[i] as number, 0.35), clamp01(amount));
          }
          stroke = 0;
        }
        const vy = (y + 0.5) / h;
        // faded, open background is filled with the colour of a sky, keeping its shapes
        if (finish.sky > 0) {
          const chroma = Math.max(...painted) - Math.min(...painted);
          const open = back * smoothstep(0.62, 0.84, light(painted[0], painted[1], painted[2])) * (1 - smoothstep(0.1, 0.24, chroma)) * (1 - smoothstep(0.35, 0.75, vy));
          const low = smoothstep(0, 0.6, vy);
          for (let i = 0; i < 3; i++) {
            const sky = mix([0.6, 0.8, 1][i] as number, [0.92, 0.96, 1][i] as number, low);
            c[i] = mix(c[i], Math.min(c[i] * sky * 1.05, 1), open * finish.sky);
          }
        }
        // neon: the figures stand in their own glow
        if (finish.outline > 0 && u.art === ART_CODES.neon) {
          const glowRim = rimAt(uvx, uvy, 9 * scale);
          for (let i = 0; i < 3; i++) c[i] = 1 - (1 - c[i]) * (1 - mix([0.1, 0.8, 1][i] as number, [1, 0.2, 0.75][i] as number, vy) * glowRim * 0.6 * finish.outline);
        }
      } else if (u.tone < 1.5) {
        const gx = Math.max(1, 3 * scale) / w;
        const gy = Math.max(1, 3 * scale) / h;
        const around = (baseAt(uvx + gx, uvy + gy) + baseAt(uvx - gx, uvy - gy) + baseAt(uvx + gx, uvy - gy) + baseAt(uvx - gx, uvy + gy)) * 0.25;
        const fine = clamp01((around - baseAt(uvx, uvy)) * 3);
        const tone = Math.pow(clamp01((0.9 - lum / paperLum) / 0.9), 1.2) * (1 - 0.15 * face);
        let graphite = tone * 0.85;
        if (u.hatch > 0) graphite = tone * Math.min(1.4, Math.max(0, 0.62 + 1.3 * (strokeOne - 0.5))) + smoothstep(0.5, 0.8, tone) * clamp01((strokeTwo - 0.45) * 1.1) * 0.45;
        graphite = Math.max(graphite, fine * 0.5);
        for (let i = 0; i < 3; i++) c[i] = mix(paper[i] as number, line3[i] as number, clamp01(graphite) * 0.93);
      } else if (u.tone < 2.5) {
        const rel = clamp01(lum / paperLum);
        let shade = 1 - smoothstep(u.ink - 0.04, u.ink + 0.04, rel);
        if (u.hatch > 0) {
          const solid = 1 - smoothstep(u.ink * 0.4 - 0.02, u.ink * 0.4 + 0.02, rel);
          const dense = clamp01((u.ink + 0.06 - rel) / 0.36) * (1 - 0.4 * gentle);
          const pen = smoothstep(-0.04, 0.04, dense - strokeOne) * smoothstep(0, 0.08, dense);
          shade = Math.max(solid, pen * u.hatch);
        }
        for (let i = 0; i < 3; i++) c[i] = mix(paper[i] as number, line3[i] as number, shade);
      } else {
        for (let i = 0; i < 3; i++) c[i] = paper[i] as number;
      }

      // no drawn lines through or around lettering: they would outline the letters a second time
      const [letter, ring, patch] = captionAt((x + 0.5) / w, (y + 0.5) / h);
      const on = clamp01(stroke) * (1 - patch);
      const grain = u.grain > 0 ? (hash21(Math.floor(px / 1.5), Math.floor(py / 1.5)) - 0.5) * u.grain * 0.14 : 0;
      const o = (y * width + x) * 4;
      // burned-in captions are white, so no tint of the picture comes with them
      const kept = letter > 0 ? Math.min(1, lightOf(source, (x + 0.5) / w, (y + 0.5) / h) * 1.1) : 0;
      for (let i = 0; i < 3; i++) out[o + i] = Math.round(clamp01(mix(mix(clamp01(clamp01(mix(c[i], line3[i] as number, on)) + grain), 0.1, ring * (u.tone < 0.5 ? 0.7 : 0.95)), kept, letter)) * 255);
      out[o + 3] = 255;
    }
  }
  return out;
}

/** The whole restyle of one picture. `rgba` has `width * height * 4` bytes; the result has the same size. */
export function restylePixels(rgba: ArrayLike<number>, width: number, height: number, u: RestyleUniforms, guide?: GuidePicture, learned?: LineMap): Uint8ClampedArray {
  const paint = paintNumbers(u);
  const size = workSize(width, height);
  let base: Plane = { data: levelsPass(rgba, width, height, u.levels), width, height, channels: 3 };
  base = clearPass(base, size, u.air, u.haze, guide);
  const small = halfPass(base, size.width, size.height);
  const tensor = softPass(softPass(tensorPass(small), 1, 0), 0, 1);
  let painted = small;
  for (const radius of paint.radii) painted = paintPass(painted, tensor, radius);
  // the drawn looks: the paint is laid flat between the lines, once closely and once widely, then shaded as a cel
  if (u.finish.flat > 0) {
    let flat = painted;
    u.flatGaps.base.forEach((gap, i) => {
      flat = flatPass(flat, learned, guide, gap, FLAT_REACH.base * 0.8 ** i * u.finish.flat);
    });
    if (u.finish.shade > 0 || u.finish.glint > 0) {
      let around = flat;
      u.flatGaps.region.forEach((gap, i) => {
        around = flatPass(around, learned, guide, gap, FLAT_REACH.region * 0.8 ** i * u.finish.flat);
      });
      flat = celPass(flat, around, guide, u.finish);
    }
    painted = flat;
  }
  const broad = softPass(softPass(halfPass(painted, Math.max(1, Math.round(size.width / 4)), Math.max(1, Math.round(size.height / 4))), 1, 0), 0, 1);
  const full = fullPass(painted, small, base, broad, paint.painted, paint.punch, u.scale, paint.keep);
  const lines = linesPass(dogPass(full, base, tensor, paint.lineSigma), tensor, u, paint.strokes, Math.max(1, paint.lineSigma), full, learned, paint.brush, paint.seed);
  const filmed: Plane = { data: levelsPass(rgba, width, height, [0, 1, 1]), width, height, channels: 3 };
  return stylePass(base, full, lines, broad, guide, u, learned !== undefined, filmed);
}
