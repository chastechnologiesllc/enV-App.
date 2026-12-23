/**
 * The restyle drawn on plain arrays: the same two passes as the GPU shaders in restyle-shader.ts, with the same numbers
 * (`RestyleUniforms`). It is the reference the tests check, and what a phone without WebGL falls back to (on a smaller copy of
 * the picture, because it is much slower than the GPU). Pixels are RGBA, 8 bits each, the first row at the top.
 *
 * The paper grain and wobble use the same hash as the shader; a GPU computes it in 32-bit floats and this in 64-bit, so those
 * two noises can differ in single pixels while looking the same. Everything else matches to within one step of 8-bit colour.
 */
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

function hash21(px: number, py: number): number {
  let x = fract(px * 123.34);
  let y = fract(py * 456.21);
  const d = x * (x + 45.32) + y * (y + 45.32);
  x += d;
  y += d;
  return fract(x * y);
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

/** Pass 1: the Kuwahara smoothing. Returns RGB as 8-bit steps in 0..1 (the GPU keeps this pass in an 8-bit texture). */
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

/** Everything after the smoothing: outlines, tone, dots, grain, wobble. Returns RGBA bytes. */
export function stylePass(smooth: Float32Array, width: number, height: number, u: RestyleUniforms): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  const luma = new Float32Array(width * height);
  for (let p = 0; p < width * height; p++) luma[p] = LR * smooth[p * 3] + LG * smooth[p * 3 + 1] + LB * smooth[p * 3 + 2];

  // a texture lookup at a picture position (0..1), with the same linear blending and clamped edges as the GPU
  const bilinear = (buf: Float32Array, stride: number, channel: number, u0: number, v0: number): number => {
    const fx = u0 * width - 0.5;
    const fy = v0 * height - 0.5;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const tx = fx - x0;
    const ty = fy - y0;
    const get = (x: number, y: number): number => {
      const cx = x < 0 ? 0 : x >= width ? width - 1 : x;
      const cy = y < 0 ? 0 : y >= height ? height - 1 : y;
      return buf[(cy * width + cx) * stride + channel] as number;
    };
    return mix(mix(get(x0, y0), get(x0 + 1, y0), tx), mix(get(x0, y0 + 1), get(x0 + 1, y0 + 1), tx), ty);
  };

  const [w, h] = u.size;
  const paperLum = Math.max(LR * u.paperColour[0] + LG * u.paperColour[1] + LB * u.paperColour[2], 0.05);
  const sx = u.edge[3] / w;
  const sy = u.edge[3] / h;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      let uvx = px / w;
      let uvy = py / h;
      if (u.wobble[0] > 0) {
        const qx = px / Math.max(u.wobble[1], 1) + u.phase[0];
        const qy = py / Math.max(u.wobble[1], 1) + u.phase[1];
        uvx += (vnoise(qx, qy) * u.wobble[0]) / w;
        uvy += (vnoise(qx + 31.7, qy + 17.3) * u.wobble[0]) / h;
      }
      let r = bilinear(smooth, 3, 0, uvx, uvy);
      let g = bilinear(smooth, 3, 1, uvx, uvy);
      let b = bilinear(smooth, 3, 2, uvx, uvy);
      let lum = LR * r + LG * g + LB * b;

      const L = (dx: number, dy: number): number => bilinear(luma, 1, 0, uvx + dx, uvy + dy);
      const tl = L(-sx, -sy);
      const tc = L(0, -sy);
      const tr = L(sx, -sy);
      const ml = L(-sx, 0);
      const mr = L(sx, 0);
      const bl = L(-sx, sy);
      const bc = L(0, sy);
      const br = L(sx, sy);
      const gx = tr + 2 * mr + br - (tl + 2 * ml + bl);
      const gy = bl + 2 * bc + br - (tl + 2 * tc + tr);
      const edge = smoothstep(u.edge[1], u.edge[2], Math.sqrt(gx * gx + gy * gy) * 0.25) * u.edge[0];

      let cr = r;
      let cg = g;
      let cb = b;
      if (u.tone < 0.5) {
        if (u.bands > 0.5) {
          const lift = 0.5 / u.bands;
          const target = lift + (1 - lift) * stepped(lum, u.bands);
          const k = Math.min(target / Math.max(lum, 0.02), 3);
          r *= k;
          g *= k;
          b *= k;
          lum = target;
        }
        r = clamp01(mix(lum, r, u.saturation));
        g = clamp01(mix(lum, g, u.saturation));
        b = clamp01(mix(lum, b, u.saturation));
        if (u.halftone[0] > 0) {
          const rx = (0.9659 * px + 0.2588 * py) / u.halftone[1];
          const ry = (-0.2588 * px + 0.9659 * py) / u.halftone[1];
          const dark = clamp01((0.62 - lum) / 0.62);
          const dotMask = clamp01((Math.sqrt(dark) * 0.62 - Math.hypot(fract(rx) - 0.5, fract(ry) - 0.5)) * 8);
          const k = mix(1, 0.4, dotMask * u.halftone[0]);
          r *= k;
          g *= k;
          b *= k;
        }
        cr = r;
        cg = g;
        cb = b;
      } else if (u.tone < 1.5) {
        if (u.bands > 0.5) lum = stepped(lum, u.bands);
        const rel = clamp01(lum / paperLum);
        const darkness = 1 - rel;
        const solid = (1 - smoothstep(0.04, 0.2, rel)) * 0.85;
        const h1 = stripes(px, py, u.hatchParams[2], u.hatchParams[0], u.hatchParams[1]);
        const h2 = stripes(px, py, u.hatchParams[2] + 1.5708, u.hatchParams[0], u.hatchParams[1]) * (u.hatchParams[3] < rel ? 0 : 1);
        const mark = Math.max(h1, h2) * smoothstep(0.12, 0.5, darkness) * u.hatch;
        const k = darkness * 0.5 * (1 - 0.6 * u.hatch);
        const t = Math.max(mark, solid);
        cr = mix(mix(u.paperColour[0], u.lineColour[0], k), u.lineColour[0], t);
        cg = mix(mix(u.paperColour[1], u.lineColour[1], k), u.lineColour[1], t);
        cb = mix(mix(u.paperColour[2], u.lineColour[2], k), u.lineColour[2], t);
      } else if (u.tone < 2.5) {
        const rel = clamp01(lum / paperLum);
        let t = 1 - smoothstep(u.ink - 0.04, u.ink + 0.04, rel);
        if (u.hatch > 0) {
          const solid = 1 - smoothstep(u.ink * 0.5 - 0.03, u.ink * 0.5 + 0.03, rel);
          t = Math.max(solid, t * stripes(px, py, u.hatchParams[2], u.hatchParams[0], u.hatchParams[1] * 1.5) * u.hatch);
        }
        cr = mix(u.paperColour[0], u.lineColour[0], t);
        cg = mix(u.paperColour[1], u.lineColour[1], t);
        cb = mix(u.paperColour[2], u.lineColour[2], t);
      } else {
        cr = u.paperColour[0];
        cg = u.paperColour[1];
        cb = u.paperColour[2];
      }
      cr = mix(cr, u.lineColour[0], edge);
      cg = mix(cg, u.lineColour[1], edge);
      cb = mix(cb, u.lineColour[2], edge);
      if (u.grain > 0) {
        const grain = (hash21(Math.floor(px / 1.5), Math.floor(py / 1.5)) - 0.5) * u.grain * 0.14;
        cr = clamp01(cr + grain);
        cg = clamp01(cg + grain);
        cb = clamp01(cb + grain);
      }
      const o = (y * width + x) * 4;
      out[o] = Math.round(clamp01(cr) * 255);
      out[o + 1] = Math.round(clamp01(cg) * 255);
      out[o + 2] = Math.round(clamp01(cb) * 255);
      out[o + 3] = 255;
    }
  }
  return out;
}

/** The whole restyle of one picture. `rgba` has `width * height * 4` bytes; the result has the same size. */
export function restylePixels(rgba: ArrayLike<number>, width: number, height: number, u: RestyleUniforms): Uint8ClampedArray {
  return stylePass(smoothPass(rgba, width, height, u.radius), width, height, u);
}
