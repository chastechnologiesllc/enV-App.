/**
 * The restyle drawn on plain arrays: the same passes as the GPU shaders in restyle-shader.ts, with the same numbers
 * (`RestyleUniforms`). It is the reference the tests check, and what a phone without WebGL falls back to (on a smaller copy of
 * the picture, because it is much slower than the GPU). Pixels are RGBA, 8 bits each, the first row at the top.
 *
 * The paper grain, the noise and the wobble use the same hash as the shader, worked in 32-bit floats as a GPU does, so both
 * draw the same grain and match to within a step or two of 8-bit colour.
 */
import { ART_CODES } from "./restyle-plan.ts";
import type { RestyleUniforms } from "./restyle-plan.ts";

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

function stripes(px: number, py: number, angle: number, spacing: number, width: number): number {
  const drift = (Math.sin(px / (spacing * 3.7) + 2 * Math.sin(py / (spacing * 5.3))) + Math.sin(py / (spacing * 2.9))) * spacing * 0.2;
  const t = (px * Math.cos(angle) + py * Math.sin(angle) + drift) / spacing;
  const d = Math.min(fract(t), 1 - fract(t)) * spacing;
  return 1 - smoothstep(width * 0.5, width * 0.5 + 1, d);
}

/** Steps of light with a short soft join between them. */
function stepped(lum: number, count: number): number {
  const x = lum * count;
  return (Math.floor(x) + smoothstep(0.4, 0.6, fract(x))) / count;
}

/** Oil paint's smoothing: the Kuwahara filter. Returns RGB as 8-bit steps in 0..1 (the GPU keeps this pass in an 8-bit texture). */
export function smoothPass(rgba: ArrayLike<number>, width: number, height: number, radius: number): Float32Array {
  const out = new Float32Array(width * height * 3);
  const at = (x: number, y: number, o: Float32Array | null, i: number): number => {
    const cx = x < 0 ? 0 : x >= width ? width - 1 : x;
    const cy = y < 0 ? 0 : y >= height ? height - 1 : y;
    return (rgba[(cy * width + cx) * 4 + i] as number) / 255;
  };
  const r = Math.round(radius);
  if (r <= 0) {
    for (let p = 0; p < width * height; p++) for (let i = 0; i < 3; i++) out[p * 3 + i] = (rgba[p * 4 + i] as number) / 255;
    return out;
  }
  const n = (r + 1) * (r + 1);
  const sums = new Float64Array(16); // four windows × (r, g, b, light squared)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      sums.fill(0);
      for (let i = 0; i <= r; i++) {
        for (let j = 0; j <= r; j++) {
          for (let w = 0; w < 4; w++) {
            const sx = x + (w & 1 ? i : -i);
            const sy = y + (w & 2 ? j : -j);
            const cr = at(sx, sy, null, 0);
            const cg = at(sx, sy, null, 1);
            const cb = at(sx, sy, null, 2);
            const l = LR * cr + LG * cg + LB * cb;
            sums[w * 4] += cr;
            sums[w * 4 + 1] += cg;
            sums[w * 4 + 2] += cb;
            sums[w * 4 + 3] += l * l;
          }
        }
      }
      let best = 0;
      let low = Infinity;
      for (let w = 0; w < 4; w++) {
        const mean = (LR * sums[w * 4] + LG * sums[w * 4 + 1] + LB * sums[w * 4 + 2]) / n;
        const variance = sums[w * 4 + 3] / n - mean * mean;
        if (variance < low) {
          low = variance;
          best = w;
        }
      }
      const o = (y * width + x) * 3;
      for (let i = 0; i < 3; i++) out[o + i] = Math.round(clamp01(sums[best * 4 + i] / n) * 255) / 255;
    }
  }
  return out;
}

/** Short pencil strokes: noise drawn out along one direction. */
function strokes(px: number, py: number, angle: number, length: number, width: number): number {
  const ax = Math.cos(angle);
  const ay = Math.sin(angle);
  return smoothstep(-0.1, 0.5, vnoise((px * ax + py * ay) / length, (px * -ay + py * ax) / width));
}

/** The darkest step is lifted a little, so shadows keep their colour instead of turning into black holes. */
function toneStep(lum: number, count: number): number {
  const lift = 0.5 / count;
  return lift + (1 - lift) * stepped(lum, count);
}

function dots(px: number, py: number, spacing: number, amount: number): number {
  const rx = (0.9659 * px + 0.2588 * py) / spacing;
  const ry = (-0.2588 * px + 0.9659 * py) / spacing;
  return clamp01((Math.sqrt(amount) * 0.62 - Math.hypot(fract(rx) - 0.5, fract(ry) - 0.5)) * 8);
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

/** Who and where (swap-guide.ts `guidePicture`): red a person, green a face, blue eyes and lips. */
export interface GuidePicture {
  data: ArrayLike<number>;
  width: number;
  height: number;
}

const byte = (v: number): number => Math.round(clamp01(v) * 255) / 255;

/** The tone correction. Returns RGB in 0..1, in 8-bit steps like every picture kept between passes. */
export function levelsPass(rgba: ArrayLike<number>, width: number, height: number, levels: readonly [number, number, number]): Float32Array {
  const [lo, hi, gamma] = levels;
  const table = new Float32Array(256);
  for (let v = 0; v < 256; v++) table[v] = byte(Math.pow(clamp01((v / 255 - lo) / Math.max(hi - lo, 0.01)), gamma));
  const out = new Float32Array(width * height * 3);
  for (let p = 0; p < width * height; p++) for (let i = 0; i < 3; i++) out[p * 3 + i] = table[rgba[p * 4 + i] as number] as number;
  return out;
}

/** The edge-keeping smoothing along one direction (`dx`, `dy` in pixels). */
export function blurPass(rgb: Float32Array, width: number, height: number, dx: number, dy: number, radius: number, range: number): Float32Array {
  const out = new Float32Array(rgb.length);
  const reach = Math.min(6, Math.floor(radius * 2 + 0.5));
  const spread = Math.max(radius, 1);
  const near = Array.from({ length: reach + 1 }, (_, i) => Math.exp(-(i * i) / (2 * spread * spread)));
  const far = 1 / (2 * range * range);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 3;
      const cr = rgb[at] as number;
      const cg = rgb[at + 1] as number;
      const cb = rgb[at + 2] as number;
      let r = cr;
      let g = cg;
      let b = cb;
      let total = 1;
      for (let i = 1; i <= reach; i++) {
        for (let side = -1; side <= 1; side += 2) {
          const sx = Math.min(width - 1, Math.max(0, x + side * i * dx));
          const sy = Math.min(height - 1, Math.max(0, y + side * i * dy));
          const o = (sy * width + sx) * 3;
          const vr = rgb[o] as number;
          const vg = rgb[o + 1] as number;
          const vb = rgb[o + 2] as number;
          const w = (near[i] as number) * Math.exp(-((vr - cr) * (vr - cr) + (vg - cg) * (vg - cg) + (vb - cb) * (vb - cb)) * far);
          r += vr * w;
          g += vg * w;
          b += vb * w;
          total += w;
        }
      }
      out[at] = byte(r / total);
      out[at + 1] = byte(g / total);
      out[at + 2] = byte(b / total);
    }
  }
  return out;
}

/** The smoothed picture the style is drawn from. */
export function smoothing(base: Float32Array, width: number, height: number, u: RestyleUniforms): Float32Array {
  if (u.radius < 0.5) return base;
  if (u.art === ART_CODES.oil) {
    const bytes = new Uint8ClampedArray(width * height * 4);
    for (let p = 0; p < width * height; p++) for (let i = 0; i < 3; i++) bytes[p * 4 + i] = Math.round((base[p * 3 + i] as number) * 255);
    return smoothPass(bytes, width, height, u.radius);
  }
  let out = base;
  for (let pass = 0; pass < u.passes; pass++) {
    out = blurPass(out, width, height, u.stride, 0, u.radius, u.range);
    out = blurPass(out, width, height, 0, u.stride, u.radius, u.range);
  }
  return out;
}

/** The lines: where a finer blur of the light is darker than a wider one. Returns the ink, 0..1, one value a pixel. */
export function linesPass(base: Float32Array, smooth: Float32Array, width: number, height: number, u: RestyleUniforms): Float32Array {
  const sigma = u.sigma;
  const wide = sigma * 1.6;
  const reach = Math.min(Math.ceil(2 * wide), 8);
  const wa = Array.from({ length: reach + 1 }, (_, i) => Math.exp(-(i * i) / (2 * sigma * sigma)));
  const wb = Array.from({ length: reach + 1 }, (_, i) => Math.exp(-(i * i) / (2 * wide * wide)));
  let na = 1;
  let nb = 1;
  for (let i = 1; i <= reach; i++) {
    na += 2 * (wa[i] as number);
    nb += 2 * (wb[i] as number);
  }
  // kept with 16 bits each between the two halves, as the GPU does
  const keep = (v: number): number => {
    const x = Math.min(0.99999, Math.max(0, v)) * 255;
    return Math.floor(x) / 255 + Math.round((x - Math.floor(x)) * 255) / 255 / 255;
  };
  const lum = new Float32Array(width * height);
  for (let p = 0; p < width * height; p++) {
    lum[p] = LR * mix(base[p * 3] as number, smooth[p * 3] as number, 0.65) + LG * mix(base[p * 3 + 1] as number, smooth[p * 3 + 1] as number, 0.65) + LB * mix(base[p * 3 + 2] as number, smooth[p * 3 + 2] as number, 0.65);
  }
  const fine = new Float64Array(width * height);
  const coarse = new Float64Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      let a = lum[p] as number;
      let b = a;
      for (let i = 1; i <= reach; i++) {
        const both = (lum[y * width + Math.min(width - 1, x + i)] as number) + (lum[y * width + Math.max(0, x - i)] as number);
        a += both * (wa[i] as number);
        b += both * (wb[i] as number);
      }
      fine[p] = keep(a / na);
      coarse[p] = keep(b / nb);
    }
  }
  const out = new Float32Array(width * height);
  const [amount, low, high] = u.edge;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      let a = fine[p] as number;
      let b = coarse[p] as number;
      for (let i = 1; i <= reach; i++) {
        const down = Math.min(height - 1, y + i) * width + x;
        const up = Math.max(0, y - i) * width + x;
        a += ((fine[down] as number) + (fine[up] as number)) * (wa[i] as number);
        b += ((coarse[down] as number) + (coarse[up] as number)) * (wb[i] as number);
      }
      const d = a / na - 0.985 * (b / nb);
      out[p] = byte(smoothstep(low * 0.08, high * 0.08, -d) * amount);
    }
  }
  return out;
}

/** The look itself. Returns RGBA bytes. */
export function stylePass(base: Float32Array, smooth: Float32Array, ink: Float32Array, guide: GuidePicture | undefined, width: number, height: number, u: RestyleUniforms): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  const [w, h] = u.size;

  // a texture lookup at a picture position (0..1), with the same linear blending and clamped edges as the GPU
  const bilinear = (buf: ArrayLike<number>, bw: number, bh: number, stride: number, channel: number, u0: number, v0: number): number => {
    const fx = u0 * bw - 0.5;
    const fy = v0 * bh - 0.5;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const tx = fx - x0;
    const ty = fy - y0;
    const cx0 = x0 < 0 ? 0 : x0 >= bw ? bw - 1 : x0;
    const cx1 = x0 + 1 < 0 ? 0 : x0 + 1 >= bw ? bw - 1 : x0 + 1;
    const cy0 = y0 < 0 ? 0 : y0 >= bh ? bh - 1 : y0;
    const cy1 = y0 + 1 < 0 ? 0 : y0 + 1 >= bh ? bh - 1 : y0 + 1;
    const top = mix(buf[(cy0 * bw + cx0) * stride + channel] as number, buf[(cy0 * bw + cx1) * stride + channel] as number, tx);
    const bottom = mix(buf[(cy1 * bw + cx0) * stride + channel] as number, buf[(cy1 * bw + cx1) * stride + channel] as number, tx);
    return mix(top, bottom, ty);
  };
  const lumOf = (buf: Float32Array, x: number, y: number): number => LR * bilinear(buf, width, height, 3, 0, x, y) + LG * bilinear(buf, width, height, 3, 1, x, y) + LB * bilinear(buf, width, height, 3, 2, x, y);
  const lumAt = (x: number, y: number): number => lumOf(smooth, x, y);
  const baseAt = (x: number, y: number): number => lumOf(base, x, y);
  const inkAt = (x: number, y: number): number => bilinear(ink, width, height, 1, 0, x, y);
  // without the detectors everything counts as a person and nothing as a face
  const seenAt = (channel: number, x: number, y: number): number => (guide ? bilinear(guide.data, guide.width, guide.height, 4, channel, x, y) / 255 : channel === 0 ? 1 : 0);
  const ring = Array.from({ length: 8 }, (_, i) => [Math.cos(i * 0.785398163), Math.sin(i * 0.785398163)] as const);
  const between = Array.from({ length: 8 }, (_, i) => [Math.cos((i + 0.5) * 0.785398163), Math.sin((i + 0.5) * 0.785398163)] as const);
  const ringLum = (x: number, y: number, radius: number): number => ring.reduce((sum, [dx, dy]) => sum + lumAt(x + (dx * radius) / w, y + (dy * radius) / h), 0) / 8;

  const paper = u.paperColour;
  const line3 = u.lineColour;
  const paperLum = Math.max(LR * paper[0] + LG * paper[1] + LB * paper[2], 0.05);
  const block = Math.max(2, Math.floor(h / 130 + 0.5));
  const scale = u.scale;
  const c = new Float64Array(3);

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

      c[0] = bilinear(smooth, width, height, 3, 0, uvx, uvy);
      c[1] = bilinear(smooth, width, height, 3, 1, uvx, uvy);
      c[2] = bilinear(smooth, width, height, 3, 2, uvx, uvy);
      let lum = LR * c[0] + LG * c[1] + LB * c[2];
      const person = seenAt(0, uvx, uvy);
      const face = seenAt(1, uvx, uvy);
      const feature = seenAt(2, uvx, uvy);
      const back = 1 - person;

      let line = Math.max(inkAt(uvx, uvy), inkAt(uvx + 1 / w, uvy), inkAt(uvx - 1 / w, uvy), inkAt(uvx, uvy + 1 / h), inkAt(uvx, uvy - 1 / h));
      const calmer = (1 - 0.35 * face) * (0.45 + 0.55 * person);
      line *= calmer;

      let outline = 0;
      if (guide) {
        let low = person;
        let high = person;
        for (const [dx, dy] of ring) {
          const seen = seenAt(0, uvx + (dx * (2 * scale + 0.5)) / w, uvy + (dy * (2 * scale + 0.5)) / h);
          low = Math.min(low, seen);
          high = Math.max(high, seen);
        }
        outline = smoothstep(0.35, 0.65, high - low);
      }

      let detail = 0;
      if (u.ring > 0.5 && face > 0.01) detail = smoothstep(0.06, 0.15, ringLum(uvx, uvy, u.ring) - baseAt(uvx, uvy)) * face * (1 - feature) * 0.9;

      let stroke = Math.max(line, outline, detail);

      if (u.tone < 0.5) {
        if (u.art === ART_CODES.classic) {
          if (u.bands > 0.5) {
            const broad = mix(lum, ringLum(uvx, uvy, 3 * scale), 0.6);
            const target = mix(toneStep(broad, u.bands), toneStep(broad, Math.floor(u.bands * 1.6 + 0.5)), face);
            relight(c, lum, target);
            lum = target;
          }
          const more = vivid(c, u.saturation);
          for (let i = 0; i < 3; i++) c[i] = clamp01(mix(lum, c[i], more));
          const grey = LR * c[0] + LG * c[1] + LB * c[2];
          for (let i = 0; i < 3; i++) c[i] = mix(c[i], mix(c[i], grey, 0.2) * 0.84 + 0.16, back);
          if (u.halftone[0] > 0) {
            const k = mix(1, 0.4, dots(px, py, u.halftone[1], clamp01((0.62 - lum) / 0.62)) * u.halftone[0]);
            for (let i = 0; i < 3; i++) c[i] *= k;
          }
        } else if (u.art === ART_CODES.anime) {
          const broad = mix(lum, ringLum(uvx, uvy, 5 * scale), 0.5) + 0.06 * face;
          const lit = smoothstep(0.42, 0.5, broad);
          const mid = smoothstep(0.3, 0.38, broad);
          const target = clamp01(mix(mix(broad * 0.8 + 0.03, 0.56, mid), 0.82, lit) + (broad - 0.5) * 0.12);
          relight(c, lum, target);
          const more = vivid(c, u.saturation);
          for (let i = 0; i < 3; i++) c[i] = clamp01(mix(target, c[i], more));
          const shadow = [0.96, 0.92, 1.05];
          for (let i = 0; i < 3; i++) c[i] = mix(c[i], c[i] * (shadow[i] as number), mid * (1 - lit));
          let glow = 0;
          for (const [dx, dy] of ring) glow += Math.max(lumAt(uvx + (dx * 7 * scale) / w, uvy + (dy * 7 * scale) / h) - 0.72, 0);
          const air = [0.86, 0.93, 1];
          for (let i = 0; i < 3; i++) {
            const lifted = 1 - (1 - clamp01(c[i])) * (0.96 - Math.min(glow * 0.12, 0.3));
            c[i] = mix(lifted, lifted * 0.82 + (air[i] as number) * 0.18, back);
          }
          stroke = Math.max(line, outline, detail * 0.8);
        } else if (u.art === ART_CODES.watercolour) {
          const target = mix(lum, toneStep(lum, u.bands), 0.6);
          relight(c, lum, target);
          const more = vivid(c, u.saturation);
          for (let i = 0; i < 3; i++) c[i] = 1 - (1 - clamp01(mix(target, c[i], more))) * 0.86;
          const ex = (3 * scale) / w;
          const ey = (3 * scale) / h;
          const change = Math.abs(lumAt(uvx + ex, uvy) - lumAt(uvx - ex, uvy)) + Math.abs(lumAt(uvx, uvy + ey) - lumAt(uvx, uvy - ey));
          const pool = 1 - 0.28 * smoothstep(0.03, 0.22, change);
          const grainy = vnoise(px / (2.5 * scale), py / (2.5 * scale)) * 0.4 + vnoise(px / (23 * scale), py / (23 * scale)) * 0.6;
          for (let i = 0; i < 3; i++) c[i] = mix(clamp01(c[i] * pool + grainy * 0.06 * (1.1 - target)), 1, back * 0.25) * (paper[i] as number);
          stroke = Math.max(line * 0.6, outline * 0.35, detail * 0.6);
        } else if (u.art === ART_CODES.oil) {
          const ex = (1.5 * scale) / w;
          const ey = (1.5 * scale) / h;
          const relief = lumAt(uvx - ex, uvy - ey) - lumAt(uvx + ex, uvy + ey);
          const weave = Math.sin((px * 2.1) / scale) * Math.sin((py * 2.1) / scale) * 0.025;
          for (let i = 0; i < 3; i++) c[i] = clamp01((clamp01(mix(lum, c[i], u.saturation)) - 0.5) * 1.12 + 0.5 + Math.min(0.05, Math.max(-0.05, relief * 0.45)) + weave);
          stroke = 0;
        } else if (u.art === ART_CODES.popart) {
          const target = toneStep(lum, u.bands);
          relight(c, lum, target);
          const more = vivid(c, u.saturation);
          const ground = smoothstep(0.4, 0.6, back);
          const bold = target > 0.38 ? [1, 0.84, 0.14] : [0.86, 0.16, 0.44];
          for (let i = 0; i < 3; i++) c[i] = mix(clamp01(mix(target, c[i], more)), bold[i] as number, ground);
          if (u.halftone[0] > 0) {
            const spot = dots(px, py, u.halftone[1] * 1.4, mix(clamp01((0.75 - target) / 0.75), 0.3, ground)) * u.halftone[0];
            for (let i = 0; i < 3; i++) c[i] = mix(c[i], mix(c[i] * 0.45, 1, ground * 0.7), spot);
          }
        } else if (u.art === ART_CODES.pixel) {
          const cellX = Math.floor(px / block) % 2;
          const cellY = Math.floor(py / block) % 2;
          const dither = cellY < 0.5 ? (cellX < 0.5 ? -0.375 : 0.125) : cellX < 0.5 ? 0.375 : -0.125;
          const steps = Math.max(u.bands - 1, 1);
          // the light and the colour are stepped apart: stepping red, green and blue on their own turns a grey wall into rainbow bands
          const more = vivid(c, u.saturation);
          const light = Math.floor(lum * steps + 0.5 + dither * (u.ring > 0.5 ? 0.22 * person : 0.15)) / steps;
          for (let i = 0; i < 3; i++) c[i] = clamp01(light + Math.floor((c[i] - lum) * more * 8 + 0.5) / 8);
          const tx = (block * 0.33) / w;
          const ty = (block * 0.33) / h;
          const crossed = Math.max(inkAt(uvx + tx, uvy + ty), inkAt(uvx - tx, uvy - ty), inkAt(uvx + tx, uvy - ty), inkAt(uvx - tx, uvy + ty));
          stroke = (Math.max(line, crossed * calmer, outline) < 0.5 ? 0 : 1) * 0.75;
        } else {
          const top = Math.max(c[0], c[1], c[2]);
          const bottom = Math.min(c[0], c[1], c[2]);
          const across = px / w; // the shader's vUV.x
          const glowing = [0, 1, 2].map((i) => mix(top - bottom > 0.08 ? (c[i] - bottom) / (top - bottom) : mix([0.1, 0.9, 1][i] as number, [1, 0.25, 0.8][i] as number, across), 1, 0.12));
          if (u.art === ART_CODES.neon) {
            let halo = 0;
            for (let n = 0; n < 8; n++) {
              const [ax, ay] = ring[n] as readonly [number, number];
              const [bx, by] = between[n] as readonly [number, number];
              halo += inkAt(uvx + (ax * 3 * scale) / w, uvy + (ay * 3 * scale) / h) + inkAt(uvx + (bx * 7 * scale) / w, uvy + (by * 7 * scale) / h);
            }
            halo = clamp01(halo * 0.14) * (0.45 + 0.55 * person);
            const core = Math.max(line, outline, detail * 0.8);
            for (let i = 0; i < 3; i++) c[i] = mix(clamp01((paper[i] as number) + c[i] * (0.16 + 0.42 * person) + (glowing[i] as number) * halo * 0.9), mix(glowing[i] as number, line3[i] as number, 0.55), core);
          } else {
            const shading = u.hatch > 0 ? 0.3 + 0.6 * stripes(px, py, 0.9, 4 * scale + 1, 2 * scale) * u.hatch : 0.5;
            const fill = smoothstep(0.05, 0.75, lum) * mix(shading, 0.85, face) * (0.07 + 0.93 * person) + 0.06 * person;
            let amount = Math.max(fill, Math.max(line, outline, detail) * 0.95);
            amount *= 0.62 + 0.38 * clamp01(vnoise(px / (1.3 * scale), py / (1.3 * scale)) + 0.6);
            const smudge = vnoise(px / (60 * scale), py / (60 * scale)) * 0.025;
            for (let i = 0; i < 3; i++) c[i] = mix((paper[i] as number) + smudge, mix(line3[i] as number, glowing[i] as number, 0.22), clamp01(amount));
          }
          stroke = 0;
        }
      } else if (u.tone < 1.5) {
        let around = 0;
        for (let n = 0; n < 8; n++) {
          const [ax, ay] = ring[n] as readonly [number, number];
          const [bx, by] = between[n] as readonly [number, number];
          around += baseAt(uvx + (ax * 5 * scale) / w, uvy + (ay * 5 * scale) / h) + baseAt(uvx + (bx * 2.5 * scale) / w, uvy + (by * 2.5 * scale) / h);
        }
        const sketch = Math.pow(clamp01(baseAt(uvx, uvy) / Math.max(around / 16, 0.02)), 2.2);
        let shade = clamp01((0.78 - lum / paperLum) / 0.78);
        if (u.hatch > 0) {
          const angle = u.hatchParams[2] + 0.12;
          const long = u.hatchParams[0] * 2.6;
          const wide = Math.max(1.7, u.hatchParams[1] * 1.8);
          const s1 = strokes(px, py, angle, long, wide);
          const s2 = strokes(px, py, angle - 1.3, long, wide) * (shade < 0.6 ? 0 : 1);
          shade *= mix(1, 0.72 + 0.45 * Math.max(s1, s2), u.hatch * (1 - 0.7 * face));
        }
        const graphite = clamp01(Math.max((1 - sketch) * 0.9, shade) * (0.35 + 0.65 * person)) * 0.95;
        for (let i = 0; i < 3; i++) c[i] = mix(paper[i] as number, line3[i] as number, graphite);
      } else if (u.tone < 2.5) {
        const rel = clamp01(lum / paperLum);
        let shade = 1 - smoothstep(u.ink - 0.04, u.ink + 0.04, rel);
        if (u.hatch > 0) {
          const solid = 1 - smoothstep(u.ink * 0.5 - 0.03, u.ink * 0.5 + 0.03, rel);
          shade = Math.max(solid, shade * stripes(px, py, u.hatchParams[2], u.hatchParams[0], u.hatchParams[1] * 1.5) * u.hatch * (1 - face));
        }
        for (let i = 0; i < 3; i++) c[i] = mix(paper[i] as number, line3[i] as number, shade * (0.35 + 0.65 * person));
      } else {
        for (let i = 0; i < 3; i++) c[i] = paper[i] as number;
      }

      const on = clamp01(stroke);
      const grain = u.grain > 0 ? (hash21(Math.floor(px / 1.5), Math.floor(py / 1.5)) - 0.5) * u.grain * 0.14 : 0;
      const o = (y * width + x) * 4;
      for (let i = 0; i < 3; i++) out[o + i] = Math.round(clamp01(clamp01(mix(c[i], line3[i] as number, on)) + grain) * 255);
      out[o + 3] = 255;
    }
  }
  return out;
}

/** The whole restyle of one picture. `rgba` has `width * height * 4` bytes; the result has the same size. */
export function restylePixels(rgba: ArrayLike<number>, width: number, height: number, u: RestyleUniforms, guide?: GuidePicture): Uint8ClampedArray {
  const base = levelsPass(rgba, width, height, u.levels);
  const smooth = smoothing(base, width, height, u);
  return stylePass(base, smooth, linesPass(base, smooth, width, height, u), guide, width, height, u);
}
