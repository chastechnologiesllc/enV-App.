/**
 * 2.5D, the pure part: which beats get a depth camera, where that camera is at each moment, how the model's raw depth
 * becomes a small smooth map, and the parallax maths the shader does (also used when there is no WebGL, and in tests).
 *
 * Depth here is 0..1 with 1 nearest. It is an estimate from one picture, so the camera only moves a little: enough to
 * feel the space, not enough to see behind anything.
 */
import type { SceneDepth } from "./media-types.ts";

export const DEPTH_DEFAULT_AMOUNT = 0.5;
/** Things at this depth stay still; nearer and farther things move opposite ways around them. */
export const DEPTH_FOCUS = 0.5;

export const pickDepth = (beat?: SceneDepth, media?: SceneDepth, sequence?: SceneDepth): SceneDepth | undefined => {
  const d = beat ?? media ?? sequence;
  return d && d.move !== "none" ? d : undefined;
};

/** The name under which the loader keeps the moved copy of one beat's picture. */
export const depthViewKey = (baseKey: string, depth: SceneDepth, beat: number): string => `${baseKey}\u0002${depth.move}:${depth.amount ?? DEPTH_DEFAULT_AMOUNT}:${beat}`;

export interface DepthCamera {
  /** Shift between the nearest and the farthest thing, in picture widths and heights. */
  x: number;
  y: number;
  /** Difference in size between the nearest and the farthest thing (a push in). */
  zoom: number;
  /** How much the picture is enlarged so the camera never shows past its edge; steady for the whole move. */
  over: number;
}

const ease = (p: number): number => p * p * (3 - 2 * p);

/** The camera at `progress` (0..1 through the beat). `aspect` is width / height. */
export function cameraAt(depth: SceneDepth, progress: number, aspect: number): DepthCamera {
  const p = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0));
  const amount = Math.min(1, Math.max(0, depth.amount ?? DEPTH_DEFAULT_AMOUNT));
  const shift = 0.02 + 0.05 * amount;
  const grow = 0.06 + 0.14 * amount;
  // a very tall or very wide picture must not swing further than an ordinary one would
  const a = Math.min(2.5, Math.max(0.25, aspect > 0 && Number.isFinite(aspect) ? aspect : 1));
  const still: DepthCamera = { x: 0, y: 0, zoom: 0, over: 1 };
  // enlarge just enough that the largest shift never shows past the edge
  const room = (largest: number) => 1.004 / (1 - largest);
  switch (depth.move) {
    case "orbit":
      return { ...still, x: shift * Math.sin(2 * Math.PI * p), y: shift * a * 0.4 * Math.cos(2 * Math.PI * p), over: room(shift * Math.max(1, a * 0.4)) };
    case "sway":
      return { ...still, x: shift * (2 * ease(p) - 1), over: room(shift) };
    case "rise":
      return { ...still, y: shift * a * 0.7 * (1 - 2 * ease(p)), over: room(shift * a * 0.7) };
    case "push":
      return { ...still, zoom: grow * ease(p), over: 1 / (1 - grow * DEPTH_FOCUS) };
    default:
      return still;
  }
}

/** Beats whose picture has no depth estimate lose the depth camera, and get back the gentle zoom it replaced. */
export function withoutDepth<T extends { depth?: SceneDepth; media?: { file: string }; motion: string; stillForDepth?: boolean }>(beats: readonly T[], has: (file: string) => boolean): T[] {
  return beats.map((b) => {
    if (!b.depth || (b.media && has(b.media.file))) return b;
    const { depth: _dropped, stillForDepth, ...rest } = b;
    return { ...rest, motion: stillForDepth ? "zoomIn" : b.motion } as unknown as T;
  });
}

// ---- the model's input and output --------------------------------------------------------------------------------

/** The size to give the model: the long side about `longSide`, both sides a multiple of `multiple`, shape kept. */
export function depthInputSize(width: number, height: number, longSide: number, multiple: number): { width: number; height: number } {
  const scale = longSide / Math.max(1, width, height);
  const fit = (v: number) => Math.max(multiple, Math.round((v * scale) / multiple) * multiple);
  return { width: fit(width), height: fit(height) };
}

/** RGBA bytes to the model's planar float input. */
export function toDepthTensor(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number, mean: readonly number[], std: readonly number[]): Float32Array {
  const n = width * height;
  const out = new Float32Array(3 * n);
  for (let c = 0; c < 3; c++) for (let i = 0; i < n; i++) out[c * n + i] = (rgba[i * 4 + c] / 255 - mean[c]) / std[c];
  return out;
}

export interface DepthRange {
  lo: number;
  hi: number;
}

/** The 2nd and 98th percentile of the raw values, so a few odd pixels do not squash everything else. */
export function depthRange(values: ArrayLike<number>): DepthRange {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (!Number.isFinite(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (!(max > min)) return { lo: 0, hi: 1 };
  const bins = new Uint32Array(1024);
  let count = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (!Number.isFinite(v)) continue;
    bins[Math.min(1023, Math.floor(((v - min) / (max - min)) * 1024))]++;
    count++;
  }
  const at = (fraction: number) => {
    let seen = 0;
    for (let b = 0; b < 1024; b++) {
      seen += bins[b];
      if (seen >= count * fraction) return min + ((b + 0.5) / 1024) * (max - min);
    }
    return max;
  };
  const lo = at(0.02);
  const hi = at(0.98);
  return hi > lo ? { lo, hi } : { lo: min, hi: max };
}

/** Raw model output (larger = nearer) to bytes, 255 nearest. A picture with no depth at all comes out flat. */
export function toDepthMap(values: ArrayLike<number>, range: DepthRange): Uint8Array {
  const out = new Uint8Array(values.length);
  const span = range.hi - range.lo;
  for (let i = 0; i < values.length; i++) {
    const v = span > 1e-9 ? (values[i] - range.lo) / span : DEPTH_FOCUS;
    out[i] = Math.round(255 * Math.min(1, Math.max(0, Number.isFinite(v) ? v : DEPTH_FOCUS)));
  }
  return out;
}

/**
 * Widen near things by two pixels and soften the steps. The stretched seam that a moving camera opens beside a near
 * thing then falls on the background, so a person's outline moves whole instead of tearing or smearing.
 */
export function softenDepth(map: Uint8Array, width: number, height: number): Uint8Array {
  const radius = 2;
  // one direction at a time: the largest, or the average, of the five pixels around each one
  const pass = (src: Uint8Array, stepX: number, stepY: number, widen: boolean): Uint8Array => {
    const out = new Uint8Array(src.length);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let sum = 0;
        let largest = 0;
        for (let k = -radius; k <= radius; k++) {
          const i = Math.min(width - 1, Math.max(0, x + k * stepX));
          const j = Math.min(height - 1, Math.max(0, y + k * stepY));
          const v = src[j * width + i];
          sum += v;
          if (v > largest) largest = v;
        }
        out[y * width + x] = widen ? largest : Math.round(sum / (2 * radius + 1));
      }
    }
    return out;
  };
  return pass(pass(pass(pass(map, 1, 0, true), 0, 1, true), 1, 0, false), 0, 1, false);
}

// ---- what to estimate, and keeping the answers -------------------------------------------------------------------

export interface DepthBeat {
  kind: "image" | "video" | "card";
  media?: { file: string };
  depth?: SceneDepth;
  start: number;
  end: number;
  in: number;
  out?: number;
}

export interface DepthRequest {
  file: string;
  kind: "image" | "video";
  /** Seconds of the clip to estimate; a photo has just [0]. */
  times: number[];
}

/**
 * One estimate per photo, and one every half second or so of each clip that is shown (the ones between are blended).
 * The model is the slow part on a phone, so a long stretch of clip is sampled more thinly, `videoFrames` in all.
 */
export function depthRequests(beats: readonly DepthBeat[], videoFrames: number): DepthRequest[] {
  const photos = new Set<string>();
  const spans = new Map<string, Array<[number, number]>>();
  for (const b of beats) {
    if (!b.depth || b.depth.move === "none" || !b.media) continue;
    if (b.kind === "image") photos.add(b.media.file);
    else if (b.kind === "video") {
      const from = Math.max(0, b.in);
      const to = Math.max(from, Math.min(b.out ?? Infinity, b.in + Math.max(0, b.end - b.start)));
      spans.set(b.media.file, [...(spans.get(b.media.file) ?? []), [from, to]]);
    }
  }
  const merged = new Map<string, Array<[number, number]>>();
  let seconds = 0;
  for (const [file, list] of spans) {
    const out: Array<[number, number]> = [];
    for (const [from, to] of [...list].sort((a, b) => a[0] - b[0])) {
      const last = out[out.length - 1];
      if (last && from <= last[1]) last[1] = Math.max(last[1], to);
      else out.push([from, to]);
    }
    merged.set(file, out);
    for (const [from, to] of out) seconds += to - from;
  }
  const step = Math.max(0.5, seconds / Math.max(1, videoFrames));
  const requests: DepthRequest[] = [...photos].map((file) => ({ file, kind: "image", times: [0] }));
  for (const [file, list] of merged) {
    const times: number[] = [];
    for (const [from, to] of list) {
      const count = Math.max(1, Math.ceil((to - from) / step - 1e-6));
      for (let i = 0; i <= count; i++) times.push(Math.round((from + ((to - from) * i) / count) * 1000) / 1000);
    }
    requests.push({ file, kind: "video", times: [...new Set(times)] });
  }
  return requests;
}

export interface DepthMap {
  map: Uint8Array;
  width: number;
  height: number;
  /** Changes when the content does. */
  stamp: string;
}

interface Keyed {
  t: number;
  map: Uint8Array;
  width: number;
  height: number;
}

/** The estimated maps, by file. `at` blends the two nearest moments of a clip. */
export class DepthStore {
  private readonly files = new Map<string, Keyed[]>();
  private readonly blends = new Map<string, DepthMap>();

  add(file: string, t: number, map: Uint8Array, width: number, height: number): void {
    const list = this.files.get(file) ?? [];
    list.push({ t, map, width, height });
    list.sort((a, b) => a.t - b.t);
    this.files.set(file, list);
    this.blends.delete(file);
  }

  has(file: string): boolean {
    return this.files.has(file);
  }

  at(file: string, t: number): DepthMap | undefined {
    const list = this.files.get(file);
    if (!list || list.length === 0) return undefined;
    let next = 0;
    while (next < list.length && list[next].t <= t) next++;
    const a = list[Math.max(0, next - 1)];
    const b = list[Math.min(list.length - 1, next)];
    const f = b.t > a.t ? Math.round(Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) * 64) / 64 : 0;
    const stamp = `${file}@${a.t}+${f}`;
    if (f === 0 || a.width !== b.width || a.height !== b.height) return { map: a.map, width: a.width, height: a.height, stamp: `${file}@${a.t}+0` };
    const held = this.blends.get(file);
    if (held && held.stamp === stamp) return held;
    const map = held && held.map.length === a.map.length ? held.map : new Uint8Array(a.map.length);
    for (let i = 0; i < map.length; i++) map[i] = Math.round(a.map[i] + (b.map[i] - a.map[i]) * f);
    const out = { map, width: a.width, height: a.height, stamp };
    this.blends.set(file, out);
    return out;
  }
}

// ---- the parallax itself (the shader does the same) --------------------------------------------------------------

/** How many depth layers are searched, from near to far, for what shows at each pixel. */
export const DEPTH_STEPS = 24;

/** Moves the camera over an RGBA picture using its depth map. `out` has `outWidth` x `outHeight` pixels. */
export function warpPixels(
  src: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  depth: DepthMap,
  camera: DepthCamera,
  out: Uint8ClampedArray,
  outWidth: number,
  outHeight: number,
): void {
  const { map, width: dw, height: dh } = depth;
  const near = (u: number, v: number): number => {
    const x = Math.min(dw - 1, Math.max(0, u * dw - 0.5));
    const y = Math.min(dh - 1, Math.max(0, v * dh - 0.5));
    const x0 = x | 0;
    const y0 = y | 0;
    const x1 = Math.min(dw - 1, x0 + 1);
    const y1 = Math.min(dh - 1, y0 + 1);
    const fx = x - x0;
    const fy = y - y0;
    const top = map[y0 * dw + x0] * (1 - fx) + map[y0 * dw + x1] * fx;
    const bottom = map[y1 * dw + x0] * (1 - fx) + map[y1 * dw + x1] * fx;
    return (top * (1 - fy) + bottom * fy) / 255;
  };
  for (let y = 0; y < outHeight; y++) {
    const baseV = ((y + 0.5) / outHeight - 0.5) / camera.over;
    for (let x = 0; x < outWidth; x++) {
      const baseU = ((x + 0.5) / outWidth - 0.5) / camera.over;
      // What shows here is the nearest thing that the camera carries onto this pixel: try each depth from near to far,
      // and stop at the first whose reprojected point is at least that near.
      let u = 0.5;
      let v = 0.5;
      let lastU = 0;
      let lastV = 0;
      let lastGap = 0;
      for (let i = 0; i <= DEPTH_STEPS; i++) {
        const level = 1 - i / DEPTH_STEPS;
        const d = level - DEPTH_FOCUS;
        const grow = 1 + camera.zoom * d;
        u = baseU / grow + 0.5 - camera.x * d;
        v = baseV / grow + 0.5 - camera.y * d;
        const gap = near(u, v) - level;
        if (gap >= 0) {
          // the surface lies between this step and the one before
          if (i > 0) {
            const back = gap / (gap - lastGap);
            u += (lastU - u) * back;
            v += (lastV - v) * back;
          }
          break;
        }
        lastU = u;
        lastV = v;
        lastGap = gap;
      }
      const sx = Math.min(width - 1, Math.max(0, u * width - 0.5));
      const sy = Math.min(height - 1, Math.max(0, v * height - 0.5));
      const x0 = sx | 0;
      const y0 = sy | 0;
      const x1 = Math.min(width - 1, x0 + 1);
      const y1 = Math.min(height - 1, y0 + 1);
      const fx = sx - x0;
      const fy = sy - y0;
      const o = (y * outWidth + x) * 4;
      for (let c = 0; c < 4; c++) {
        const top = src[(y0 * width + x0) * 4 + c] * (1 - fx) + src[(y0 * width + x1) * 4 + c] * fx;
        const bottom = src[(y1 * width + x0) * 4 + c] * (1 - fx) + src[(y1 * width + x1) * 4 + c] * fx;
        out[o + c] = top * (1 - fy) + bottom * fy;
      }
    }
  }
}
