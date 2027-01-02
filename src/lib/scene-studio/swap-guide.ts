/**
 * What a restyle knows about who is in the picture: where each face's features are and which pixels are people. It is worked
 * out before the video is made (src/components/engines/scene-studio-guide.ts) by two small on-device detectors, and held
 * here by file and moment. Everything in this file is plain numbers (pure, tested).
 *
 *   - faces: 468 points each, as fractions of the picture (the MediaPipe face mesh layout);
 *   - mask: one byte per cell, 255 = a person;
 *   - levels: one black point, white point and gamma for the whole clip, so hazy footage is drawn clearly and never pulses;
 *   - haze: the colour of the washed-out air over the clip and how much of it to clear, so faded areas come back.
 */
import type { PlannedBeat } from "./sequence-plan.ts";

export const FACE_POINTS = 468;
/** Points round the outside of a face. */
export const FACE_OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109] as const;
/** Each eye's upper and lower lid, from the outer corner to the inner one. */
export const EYES = [
  { up: [33, 246, 161, 160, 159, 158, 157, 173, 133], low: [33, 7, 163, 144, 145, 153, 154, 155, 133] },
  { up: [263, 466, 388, 387, 386, 385, 384, 398, 362], low: [263, 249, 390, 373, 374, 380, 381, 382, 362] },
] as const;
export const LIP_TOP = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291] as const;
export const LIP_BOTTOM = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291] as const;
/** The outer edge of the lips, going once round. */
export const LIPS: readonly number[] = [...LIP_TOP, ...LIP_BOTTOM.slice(1, -1).reverse()];

export interface Levels {
  lo: number;
  hi: number;
  gamma: number;
}
export const IDENTITY_LEVELS: Levels = { lo: 0, hi: 1, gamma: 1 };

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** The tone correction for a picture (or for samples of a whole clip), from its RGBA pixels. */
export function autoLevels(pictures: ReadonlyArray<ArrayLike<number>>): Levels {
  const histogram = new Uint32Array(256);
  let total = 0;
  let sum = 0;
  for (const rgba of pictures) {
    for (let i = 0; i + 3 < rgba.length; i += 4) {
      const lum = Math.round(0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2]);
      histogram[lum]++;
      sum += lum;
      total++;
    }
  }
  if (total === 0) return IDENTITY_LEVELS;
  const percentile = (p: number): number => {
    let seen = 0;
    for (let v = 0; v < 256; v++) {
      seen += histogram[v];
      if (seen >= total * p) return v / 255;
    }
    return 1;
  };
  // only haze and dimness are corrected: a picture that is meant to be dark or pale is never stretched far
  const lo = Math.min(0.12, percentile(0.01));
  const hi = Math.max(0.7, percentile(0.99));
  const mean = clamp((sum / total / 255 - lo) / (hi - lo), 0.02, 0.98);
  return { lo, hi, gamma: clamp(Math.log(0.55) / Math.log(mean), 0.62, 1.15) };
}

/** Washed-out air over a clip: its colour (after the levels) and how much of it to clear (worked out once, so it never pulses). */
export interface Haze {
  amount: number;
  air: [number, number, number];
}
export const NO_HAZE: Haze = { amount: 0, air: [1, 1, 1] };
/** The most haze ever cleared: more than this turns white walls and shirts grey. */
export const HAZE_MOST = 0.6;

/**
 * How washed out a picture is (or a clip, from samples of it, all `width` wide). Where even the darkest colour near a place is
 * far from black, something pale lies over it (sky glare, fog, a soft lens): its colour is that of the palest such places.
 */
export function autoHaze(pictures: ReadonlyArray<ArrayLike<number>>, width: number, levels: Levels): Haze {
  const count = new Uint32Array(256);
  const colour = new Float64Array(256 * 3);
  let total = 0;
  let sum = 0;
  const table = Array.from({ length: 256 }, (_, v) => levelled(v, levels));
  for (const rgba of pictures) {
    const height = Math.floor(rgba.length / 4 / Math.max(1, width));
    if (width < 1 || height < 1) continue;
    const least = new Float32Array(width * height);
    for (let p = 0; p < width * height; p++) least[p] = Math.min(table[rgba[p * 4]], table[rgba[p * 4 + 1]], table[rgba[p * 4 + 2]]);
    // the darkest within two places, across and then down
    const across = new Float32Array(width * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let low = 255;
        for (let d = -2; d <= 2; d++) low = Math.min(low, least[y * width + clamp(x + d, 0, width - 1)]);
        across[y * width + x] = low;
      }
    }
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let low = 255;
        for (let d = -2; d <= 2; d++) low = Math.min(low, across[clamp(y + d, 0, height - 1) * width + x]);
        const bin = Math.round(low);
        const p = y * width + x;
        count[bin]++;
        for (let i = 0; i < 3; i++) colour[bin * 3 + i] += table[rgba[p * 4 + i]];
        sum += low / 255;
        total++;
      }
    }
  }
  if (total === 0) return NO_HAZE;
  // the colour of the air: the mean of the palest half of a hundredth of places
  const air = [0, 0, 0];
  let taken = 0;
  for (let bin = 255; bin >= 0 && taken < total * 0.005; bin--) {
    if (count[bin] === 0) continue;
    taken += count[bin];
    for (let i = 0; i < 3; i++) air[i] += colour[bin * 3 + i];
  }
  const t = clamp((sum / total - 0.05) / 0.25, 0, 1);
  return { amount: HAZE_MOST * t * t * (3 - 2 * t), air: air.map((v) => clamp(v / taken / 255, 0.6, 1)) as Haze["air"] };
}

/** One 0..255 colour value with the correction applied. */
export function levelled(value: number, levels: Levels): number {
  return Math.pow(clamp((value / 255 - levels.lo) / (levels.hi - levels.lo), 0, 1), levels.gamma) * 255;
}

export interface Guide {
  /** Each face: x, y pairs as fractions of the picture, `FACE_POINTS` of them. */
  faces: Float32Array[];
  mask: Uint8Array | null;
  maskWidth: number;
  maskHeight: number;
  levels: Levels;
  haze?: Haze;
  /** Changes whenever what the guide says changes. */
  stamp: string;
}

interface Sample {
  t: number;
  faces: Float32Array[];
  mask: Uint8Array | null;
}

interface Track {
  samples: Sample[];
  maskWidth: number;
  maskHeight: number;
  levels: Levels;
  haze: Haze;
}

/** The centre and width (cheek to cheek) of a face, in fractions of the picture. */
export function faceBox(face: Float32Array): { x: number; y: number; width: number } {
  const x = (face[234 * 2] + face[454 * 2]) / 2;
  const y = (face[234 * 2 + 1] + face[454 * 2 + 1]) / 2;
  return { x, y, width: Math.hypot(face[454 * 2] - face[234 * 2], face[454 * 2 + 1] - face[234 * 2 + 1]) };
}

/** Which face in `b` is each face of `a` (or -1): nearest centres first, never further apart than a face is wide. */
export function matchFaces(a: readonly Float32Array[], b: readonly Float32Array[]): number[] {
  const pairs: Array<[number, number, number]> = [];
  a.forEach((fa, i) => {
    const pa = faceBox(fa);
    b.forEach((fb, j) => {
      const pb = faceBox(fb);
      const d = Math.hypot(pa.x - pb.x, pa.y - pb.y);
      if (d <= Math.max(pa.width, pb.width)) pairs.push([d, i, j]);
    });
  });
  pairs.sort((p, q) => p[0] - q[0]);
  const out = a.map(() => -1);
  const used = new Set<number>();
  for (const [, i, j] of pairs) {
    if (out[i] !== -1 || used.has(j)) continue;
    out[i] = j;
    used.add(j);
  }
  return out;
}

/**
 * The detector sometimes reports one head twice, a little apart, and both would be drawn. Of faces that overlap, the one
 * that follows on from the moment before is kept; two people side by side are a whole face apart and both stay.
 */
export function withoutTwins(faces: readonly Float32Array[], before: readonly Float32Array[]): Float32Array[] {
  const apart = (a: Float32Array, b: Float32Array): number => {
    const p = faceBox(a);
    const q = faceBox(b);
    return Math.hypot(p.x - q.x, p.y - q.y) / Math.max(p.width, q.width, 1e-6);
  };
  const order = faces.map((face) => ({ face, moved: Math.min(Infinity, ...before.map((b) => apart(face, b))) }));
  // a stable sort: with nothing before to go by, the detector's own order stands
  order.sort((a, b) => (a.moved === b.moved ? 0 : a.moved - b.moved));
  const kept: Float32Array[] = [];
  for (const { face } of order) if (kept.every((other) => apart(face, other) > 0.7)) kept.push(face);
  return faces.filter((face) => kept.includes(face));
}

/** Moments further apart than this are too far apart to say that a face seen only once was a false alarm. */
const CLOSE_MOMENTS = 0.25;

const blendFace = (a: Float32Array, b: Float32Array, f: number): Float32Array => a.map((v, i) => v + (b[i] - v) * f);

/** How far two faces' points are apart on average, as a part of the face's width. */
function motion(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i += 2) sum += Math.hypot(a[i] - b[i], a[i + 1] - b[i + 1]);
  return sum / (a.length / 2) / Math.max(1e-6, faceBox(a).width);
}

/** The longest miss, in seconds, that is taken to be the detector blinking rather than someone leaving. */
const BLINK = 0.3;

/**
 * Quick movement makes the detectors miss a moment now and then, and the look would flicker with it. A face seen just before
 * and again just after is carried across; a hole in the person mask is closed where the moments either side both saw someone
 * (so a person who has moved is not smeared).
 */
function fillGaps(samples: Sample[]): void {
  for (let k = 1; k < samples.length - 1; k++) {
    const last = samples[k - 1];
    last.faces.forEach((face, i) => {
      if (matchFaces(last.faces, samples[k].faces)[i] >= 0) return;
      for (let j = k + 1; j < samples.length && samples[j].t - last.t <= BLINK; j++) {
        const found = matchFaces(last.faces, samples[j].faces)[i];
        if (found < 0) continue;
        samples[k].faces = [...samples[k].faces, blendFace(face, samples[j].faces[found], (samples[k].t - last.t) / (samples[j].t - last.t))];
        return;
      }
    });
  }
  const masks = samples.map((s) => s.mask);
  for (let k = 1; k < samples.length - 1; k++) {
    const [a, b, c] = [masks[k - 1], masks[k], masks[k + 1]];
    if (!a || !b || !c || a.length !== b.length || c.length !== b.length || samples[k + 1].t - samples[k - 1].t > BLINK) continue;
    samples[k].mask = b.map((v, i) => Math.max(v, Math.min(a[i], c[i])));
  }
}

export class GuideStore {
  private readonly files = new Map<string, Track>();

  add(file: string, t: number, faces: Float32Array[], mask: Uint8Array | null): void {
    const track = this.track(file);
    track.samples.push({ t, faces, mask });
    track.samples.sort((a, b) => a.t - b.t);
  }

  describe(file: string, info: { maskWidth: number; maskHeight: number; levels: Levels; haze?: Haze }): void {
    Object.assign(this.track(file), info);
  }

  /** Call once every moment of a file is in: the detector's small shake is evened out, real movement is left alone. */
  finish(file: string): void {
    const samples = this.files.get(file)?.samples;
    if (!samples) return;
    for (let k = 0; k < samples.length; k++) samples[k].faces = withoutTwins(samples[k].faces, (k > 0 ? samples[k - 1] : samples[1])?.faces ?? []);
    if (samples.length < 3) return;
    // something seen in one moment only, with nothing like it just before or just after, is not a face
    const seen = samples.map((s) => s.faces);
    for (let k = 1; k < samples.length - 1; k++) {
      if (samples[k + 1].t - samples[k - 1].t > 2 * CLOSE_MOMENTS) continue;
      const earlier = matchFaces(seen[k], seen[k - 1]);
      const later = matchFaces(seen[k], seen[k + 1]);
      samples[k].faces = seen[k].filter((_, i) => earlier[i] >= 0 || later[i] >= 0);
    }
    fillGaps(samples);
    const before = samples.map((s) => s.faces);
    for (let k = 1; k < samples.length - 1; k++) {
      const earlier = matchFaces(before[k], before[k - 1]);
      const later = matchFaces(before[k], before[k + 1]);
      samples[k].faces = before[k].map((face, i) => {
        if (earlier[i] < 0 || later[i] < 0) return face;
        const p = before[k - 1][earlier[i]];
        const n = before[k + 1][later[i]];
        const still = clamp(1 - Math.max(motion(face, p), motion(face, n)) / 0.06, 0, 1);
        if (still === 0) return face;
        return face.map((v, j) => v + ((p[j] + 2 * v + n[j]) / 4 - v) * still);
      });
    }
  }

  has(file: string): boolean {
    return (this.files.get(file)?.samples.length ?? 0) > 0;
  }

  /** The guide for one moment of a file, blended between the two samples either side of it. */
  at(file: string, t: number): Guide | undefined {
    const track = this.files.get(file);
    if (!track || track.samples.length === 0) return undefined;
    const list = track.samples;
    let next = 0;
    while (next < list.length && list[next].t <= t) next++;
    const a = list[Math.max(0, next - 1)];
    const b = list[Math.min(list.length - 1, next)];
    const f = b.t > a.t ? Math.round(clamp((t - a.t) / (b.t - a.t), 0, 1) * 16) / 16 : 0;
    const stamp = `${file}@${a.t}+${f}`;
    const base = { maskWidth: track.maskWidth, maskHeight: track.maskHeight, levels: track.levels, haze: track.haze, stamp };
    if (f === 0) return { ...base, faces: a.faces, mask: a.mask };
    if (f === 1) return { ...base, faces: b.faces, mask: b.mask };
    const match = matchFaces(a.faces, b.faces);
    const faces: Float32Array[] = [];
    a.faces.forEach((face, i) => {
      if (match[i] >= 0) faces.push(blendFace(face, b.faces[match[i]], f));
      else if (f < 0.5) faces.push(face);
    });
    const taken = new Set(match);
    if (f >= 0.5) b.faces.forEach((face, j) => { if (!taken.has(j)) faces.push(face); });
    let mask = f < 0.5 ? a.mask : b.mask;
    if (a.mask && b.mask && a.mask.length === b.mask.length) {
      mask = new Uint8Array(a.mask.length);
      for (let i = 0; i < mask.length; i++) mask[i] = Math.round(a.mask[i] + (b.mask[i] - a.mask[i]) * f);
    }
    return { ...base, faces, mask };
  }

  private track(file: string): Track {
    let track = this.files.get(file);
    if (!track) this.files.set(file, (track = { samples: [], maskWidth: 0, maskHeight: 0, levels: IDENTITY_LEVELS, haze: NO_HAZE }));
    return track;
  }
}

/** Fills a polygon (pixel corners, x and y pairs) into one channel of an RGBA picture, by scan lines. */
export function fillPolygon(out: Uint8ClampedArray, width: number, height: number, channel: number, points: ReadonlyArray<readonly [number, number]>): void {
  let top = Infinity;
  let bottom = -Infinity;
  for (const [, y] of points) {
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  for (let y = Math.max(0, Math.floor(top)); y <= Math.min(height - 1, Math.ceil(bottom)); y++) {
    const cy = y + 0.5;
    const cuts: number[] = [];
    for (let i = 0; i < points.length; i++) {
      const [x1, y1] = points[i];
      const [x2, y2] = points[(i + 1) % points.length];
      if (y1 <= cy !== y2 <= cy) cuts.push(x1 + ((cy - y1) / (y2 - y1)) * (x2 - x1));
    }
    cuts.sort((p, q) => p - q);
    for (let k = 0; k + 1 < cuts.length; k += 2) {
      for (let x = Math.max(0, Math.round(cuts[k])); x < Math.min(width, Math.round(cuts[k + 1])); x++) out[(y * width + x) * 4 + channel] = 255;
    }
  }
}

/** The points of a face at these numbers, in pixels of a `width` x `height` picture. */
export function facePoints(face: Float32Array, numbers: readonly number[], width: number, height: number): Array<[number, number]> {
  return numbers.map((i) => [face[i * 2] * width, face[i * 2 + 1] * height]);
}

/** A person mask counts only when it finds somebody: a sliver is noise, and then the whole picture is drawn alike. */
export function hasPeople(mask: Uint8Array): boolean {
  let n = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i] > 127) n++;
  return n > mask.length * 0.01;
}

/**
 * The guide as a small picture the drawing reads: red = a person, green = a face, blue = eyes and lips (drawn on their own,
 * so nothing else is traced there). Without a person mask, red is 255 everywhere.
 */
export function guidePicture(guide: Guide, width: number, height: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  const { mask, maskWidth: mw, maskHeight: mh } = guide;
  const people = mask !== null && mw > 0 && mh > 0 && hasPeople(mask);
  for (let y = 0; y < height; y++) {
    const fy = clamp(((y + 0.5) / height) * mh - 0.5, 0, Math.max(0, mh - 1));
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4;
      out[at + 3] = 255;
      if (!people) {
        out[at] = 255;
        continue;
      }
      const fx = clamp(((x + 0.5) / width) * mw - 0.5, 0, mw - 1);
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const x1 = Math.min(mw - 1, x0 + 1);
      const y1 = Math.min(mh - 1, y0 + 1);
      const top = mask[y0 * mw + x0] + (mask[y0 * mw + x1] - mask[y0 * mw + x0]) * (fx - x0);
      const bottom = mask[y1 * mw + x0] + (mask[y1 * mw + x1] - mask[y1 * mw + x0]) * (fx - x0);
      out[at] = top + (bottom - top) * (fy - y0);
    }
  }
  if (people) smoothMask(out, width, height);
  for (const face of guide.faces) {
    fillPolygon(out, width, height, 1, facePoints(face, FACE_OVAL, width, height));
    for (const eye of EYES) fillPolygon(out, width, height, 2, facePoints(face, [...eye.up, ...eye.low.slice(1, -1).reverse()], width, height));
    fillPolygon(out, width, height, 2, facePoints(face, LIPS, width, height));
  }
  return out;
}

/**
 * The detector's mask has a ragged edge, which the outline round people would copy as dashes. Blurring it and then
 * tightening it again rounds the edge without widening it.
 */
function smoothMask(rgba: Uint8ClampedArray, width: number, height: number): void {
  const reach = Math.max(1, Math.round(width / 200));
  const from = new Float32Array(width * height);
  const to = new Float32Array(width * height);
  for (let i = 0; i < from.length; i++) from[i] = rgba[i * 4];
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let sum = 0;
        for (let d = -reach; d <= reach; d++) sum += from[y * width + Math.min(width - 1, Math.max(0, x + d))];
        to[y * width + x] = sum / (2 * reach + 1);
      }
    }
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let sum = 0;
        for (let d = -reach; d <= reach; d++) sum += to[Math.min(height - 1, Math.max(0, y + d)) * width + x];
        from[y * width + x] = sum / (2 * reach + 1);
      }
    }
  }
  for (let i = 0; i < from.length; i++) {
    const t = clamp((from[i] / 255 - 0.32) / 0.36, 0, 1);
    rgba[i * 4] = 255 * t * t * (3 - 2 * t);
  }
}

/** A square cut of a picture, its corner and sides as fractions of the picture. */
export interface Cut {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The side of a closer cut, as a part of the picture's longer side. */
const CUT_SIDE = 0.2;

/**
 * A far-off face is too small for the detector when it is given the whole picture. These are closer cuts to look at again:
 * one round each head that sticks up out of the person mask and has no face found yet, highest first, at most `most`.
 */
export function headCuts(mask: Uint8Array, width: number, height: number, faces: readonly Float32Array[], most: number): Cut[] {
  const side = Math.min(width, height, Math.round(Math.max(width, height) * CUT_SIDE));
  if (side < 8 || most <= 0 || !hasPeople(mask)) return [];
  // the first row of each column where a person begins: something with a little width and a body below it, so that
  // stray marks in the mask (a lamp, a cable) are not taken for heads
  const half = Math.max(1, Math.round(width * 0.008));
  const body = Math.max(3, Math.round(height * 0.08));
  const thick = (x: number, y: number): boolean => {
    for (let d = -half; d <= half; d++) if (mask[y * width + Math.min(width - 1, Math.max(0, x + d))] <= 127) return false;
    return true;
  };
  const top = Array.from({ length: width }, (_, x) => {
    for (let y = 0, run = 0; y < height; y++) {
      run = thick(x, y) ? run + 1 : 0;
      if (run === body) return y - body + 1;
    }
    return height;
  });
  const near = Math.max(2, Math.round(width * 0.03));
  const drop = height * 0.04;
  /** Whether the outline falls away going from `x` towards `step`: a shoulder, the picture's background or its edge. */
  const falls = (x: number, step: number): boolean => {
    for (let k = 1; k <= near * 5; k++) {
      const at = x + step * k;
      if (at < 0 || at >= width) return true;
      if (top[at] < top[x]) return false;
      if (top[at] - top[x] >= drop) return true;
    }
    return false;
  };
  const heads: Array<{ x: number; y: number }> = [];
  for (let x = 0; x < width; x++) {
    if (top[x] >= height) continue;
    // a head's top is flat over a few columns: take the middle of the run
    let end = x;
    while (end + 1 < width && Math.abs(top[end + 1] - top[x]) <= 1) end++;
    if (falls(x, -1) && falls(end, 1)) heads.push({ x: (x + end) / 2, y: top[x] });
    x = end;
  }
  heads.sort((a, b) => a.y - b.y);
  const taken: Array<{ x: number; y: number }> = faces.map((face) => ({ x: faceBox(face).x * width, y: faceBox(face).y * height }));
  const out: Cut[] = [];
  for (const head of heads) {
    if (out.length >= most) break;
    const middle = head.y + side * 0.3;
    if (taken.some((t) => Math.abs(t.x - head.x) < side * 0.3 && Math.abs(t.y - middle) < side * 0.45)) continue;
    taken.push({ x: head.x, y: middle });
    out.push({ x: clamp(head.x - side / 2, 0, width - side) / width, y: clamp(head.y - side * 0.2, 0, height - side) / height, width: side / width, height: side / height });
  }
  return out;
}

/** Points found on a cut, put back where they belong on the whole picture. */
export function fromCut(face: Float32Array, cut: Cut): Float32Array {
  return face.map((v, i) => (i % 2 === 0 ? cut.x + v * cut.width : cut.y + v * cut.height));
}

export interface GuideRequest {
  file: string;
  kind: "image" | "video";
  times: number[];
}

/** Which moments of which files to look at: every redrawn photo once, and the used part of each redrawn clip at `rate` a second (fewer when that would be more than `most`). */
export function guideRequests(beats: ReadonlyArray<Pick<PlannedBeat, "kind" | "media" | "restyle" | "in" | "out" | "start" | "end">>, rate: number, most: number): GuideRequest[] {
  const photos = new Set<string>();
  const spans = new Map<string, Array<[number, number]>>();
  for (const b of beats) {
    if (!b.restyle || b.restyle.style === "none" || !b.media) continue;
    if (b.kind === "image") photos.add(b.media.file);
    else if (b.kind === "video") {
      const from = Math.max(0, b.in);
      const to = Math.max(from, Math.min(b.out ?? Infinity, b.in + Math.max(0, b.end - b.start)));
      spans.set(b.media.file, [...(spans.get(b.media.file) ?? []), [from, to]]);
    }
  }
  let seconds = 0;
  for (const [file, list] of spans) {
    const merged: Array<[number, number]> = [];
    for (const [from, to] of [...list].sort((a, b) => a[0] - b[0])) {
      const last = merged[merged.length - 1];
      if (last && from <= last[1]) last[1] = Math.max(last[1], to);
      else merged.push([from, to]);
    }
    spans.set(file, merged);
    for (const [from, to] of merged) seconds += to - from;
  }
  const step = Math.max(1 / rate, seconds / Math.max(1, most));
  const out: GuideRequest[] = [...photos].map((file) => ({ file, kind: "image", times: [0] }));
  for (const [file, list] of spans) {
    const times: number[] = [];
    for (const [from, to] of list) {
      const count = Math.max(1, Math.ceil((to - from) / step - 1e-6));
      for (let i = 0; i <= count; i++) times.push(Math.round((from + ((to - from) * i) / count) * 1000) / 1000);
    }
    out.push({ file, kind: "video", times: [...new Set(times)] });
  }
  return out;
}
