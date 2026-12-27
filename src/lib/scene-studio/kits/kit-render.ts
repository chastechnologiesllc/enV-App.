/**
 * Turnable 2.5D creature renderer for Scene Studio kits.
 *
 * A kit describes a creature as named, rounded parts with volume. This file turns that into a flat picture at any
 * turn angle and in any look, with a depth map for 2.5D. No meshes, no GPU, no dependencies, no randomness that is
 * not seeded: the same request always gives the same pixels, in Node or in the browser.
 *
 * Model axes (cm): +X is where the creature faces, +Y is up, +Z is the creature's right.
 * turn 0 = facing right (side view), 90 = facing the viewer, 180 = facing left, 270 = back view.
 */

export type Vec3 = [number, number, number];
export type Group =
  "torso" | "neck" | "head" | "muzzle" | "ear" | "leg" | "paw" | "tail" | "horn" | "mane" | "wing";
export const LOOKS = ["realistic", "flat", "ink", "pencil", "line"] as const;
export type Look = (typeof LOOKS)[number];
/** 0 fur, 1 iris, 2 pupil, 3 eye rim, 4 nose, 5 drawn crease (mouth, toes), 6 catchlight, 7 inner ear (fur with its own contour) */
export type Feature = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface Part {
  name: string;
  group: Group;
  /** Start of a tapered capsule, or the centre of an ellipsoid. */
  a: Vec3;
  b?: Vec3;
  r1?: number;
  r2?: number;
  radii?: Vec3;
  /** Squashes the part front-to-back (ears). */
  flatX?: number;
  /** Squashes it top-to-bottom (spread wings, tail feathers, bills). */
  flatY?: number;
  /** Squashes it side-to-side (folded wings, a narrow body). */
  flatZ?: number;
  /** Turns the part about a line along X through (y, z): how a wing flaps. */
  roll?: { angle: number; y: number; z: number };
  /** For squashed shapes: judge distance by direction, which draws much faster. */
  tight?: boolean;
  /** How softly it joins its neighbours, in cm. */
  blend: number;
  /** Where along a chain (the tail) this piece sits, 0..1. */
  span?: [number, number];
}

export interface Surface {
  color: Vec3;
  feature: Feature;
  /** Hair length in cm (0 = no hair). */
  fur: number;
  /** Direction the hair lies. */
  flow: Vec3;
  /** How far hair stands off the body (quills stick out). */
  lift?: number;
  /** Wet or polished shine, 0..1. */
  gloss?: number;
}

export interface Creature {
  parts: Part[];
  /** Size of the creature relative to the adult form; hair and soft edges scale with it. */
  unit: number;
  /** X of the vertical turning axis. */
  pivot: number;
  /** "clean" asks for solid colour areas without hair-level speckle (flat and ink looks). */
  paint(p: Vec3, n: Vec3, part: Part, clean?: boolean): Surface;
  whiskers: Vec3[][];
  /** Skips cast shadows, for things that live in water. */
  sunless?: boolean;
  /** Colour of the fine lines in the realistic look (whiskers are pale; spines are not). */
  lines?: Vec3;
  /** Thickness of those lines compared with a whisker. */
  lineWidth?: number;
}

export interface RenderOptions {
  width: number;
  height: number;
  turn?: number;
  look?: Look;
  /** Fixed scale (pixels per cm) to compare sizes. Left out: fitted so no turn angle is cut off. */
  pxPerCm?: number;
  /** Camera height, degrees looking down. */
  pitch?: number;
  /** Null keeps the picture see-through so it can be layered. */
  background?: Vec3 | null;
  shadow?: boolean;
  /** Height (cm) to hold in the middle of the picture, for things that are off the ground. */
  middle?: number;
}

export interface Picture {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  /** Distance toward the viewer in cm per pixel (-Infinity where empty): the 2.5D layer information. */
  depth: Float32Array;
}

interface Prep {
  part: Part;
  c: Vec3;
  R: number;
}

/** Same as Math.hypot for three numbers, but several times faster in the hot loops. */
const len3 = (x: number, y: number, z: number): number => Math.sqrt(x * x + y * y + z * z);
const clamp = (v: number, lo = 0, hi = 1): number => (v < lo ? lo : v > hi ? hi : v);
const norm = (x: number, y: number, z: number): Vec3 => {
  const l = len3(x, y, z) || 1;
  return [x / l, y / l, z / l];
};

export const rng = (seed: number) => (): number => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const hash = (x: number, y: number, z: number): number => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1440662683);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** Smooth seeded noise, 0..1. */
export function noise(x: number, y: number, z: number): number {
  const xi = Math.floor(x),
    yi = Math.floor(y),
    zi = Math.floor(z);
  const s = (t: number) => t * t * (3 - 2 * t);
  const fx = s(x - xi),
    fy = s(y - yi),
    fz = s(z - zi);
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const row = (j: number, k: number) =>
    mix(hash(xi, yi + j, zi + k), hash(xi + 1, yi + j, zi + k), fx);
  return mix(mix(row(0, 0), row(1, 0), fy), mix(row(0, 1), row(1, 1), fy), fz);
}

/** Where a point of a rolled part really is; "back" undoes it, giving the part's own flat coordinates. */
export function rolled(part: Part, p: Vec3, back = false): Vec3 {
  const r = part.roll;
  if (!r) return p;
  const a = back ? -r.angle : r.angle;
  const c = Math.cos(a),
    s = Math.sin(a),
    y = p[1] - r.y,
    z = p[2] - r.z;
  return [p[0], r.y + y * c - z * s, r.z + y * s + z * c];
}

function prepare(parts: Part[]): Prep[] {
  return parts.map((part) => {
    if (!part.b) return { part, c: rolled(part, part.a), R: Math.max(...(part.radii as Vec3)) };
    const c: Vec3 = [
      (part.a[0] + part.b[0]) / 2,
      (part.a[1] + part.b[1]) / 2,
      (part.a[2] + part.b[2]) / 2,
    ];
    const half = len3(part.b[0] - part.a[0], part.b[1] - part.a[1], part.b[2] - part.a[2]) / 2;
    return { part, c: rolled(part, c), R: half + Math.max(part.r1!, part.r2!) };
  });
}

function partDistance(part: Part, x: number, y: number, z: number): number {
  const a = part.a;
  if (part.roll) {
    const local = rolled(part, [x, y, z], true);
    x = local[0];
    y = local[1];
    z = local[2];
  }
  if (!part.b) {
    const r = part.radii!;
    const qx = x - a[0],
      qy = y - a[1],
      qz = z - a[2];
    const k0 = len3(qx / r[0], qy / r[1], qz / r[2]);
    const k1 = len3(qx / (r[0] * r[0]), qy / (r[1] * r[1]), qz / (r[2] * r[2]));
    const near = k1 > 0 ? (k0 * (k0 - 1)) / k1 : -Math.min(r[0], r[1], r[2]);
    // never closer than the enclosing ball allows: keeps very flat shapes (fan ears) honest far away
    return Math.max(near, len3(qx, qy, qz) - Math.max(r[0], r[1], r[2]));
  }
  const fx = part.flatX ?? 1,
    fy = part.flatY ?? 1,
    fz = part.flatZ ?? 1;
  const bax = (part.b[0] - a[0]) / fx,
    bay = (part.b[1] - a[1]) / fy,
    baz = (part.b[2] - a[2]) / fz;
  const pax = (x - a[0]) / fx,
    pay = (y - a[1]) / fy,
    paz = (z - a[2]) / fz;
  const r1 = part.r1!,
    r2 = part.r2!;
  const l2 = bax * bax + bay * bay + baz * baz;
  const rr = r1 - r2;
  const a2 = l2 - rr * rr;
  const il2 = 1 / l2;
  const yy = pax * bax + pay * bay + paz * baz;
  const zz = yy - l2;
  const wx = pax * l2 - bax * yy,
    wy = pay * l2 - bay * yy,
    wz = paz * l2 - baz * yy;
  const x2 = wx * wx + wy * wy + wz * wz;
  const y2 = yy * yy * l2,
    z2 = zz * zz * l2;
  const k = Math.sign(rr) * rr * rr * x2;
  let d: number;
  if (Math.sign(zz) * a2 * z2 > k) d = Math.sqrt(x2 + z2) * il2 - r2;
  else if (Math.sign(yy) * a2 * y2 < k) d = Math.sqrt(x2 + y2) * il2 - r1;
  else d = (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - r1;
  const squash = Math.min(fx, fy, fz);
  if (squash === 1) return d;
  if (part.tight) {
    // which way out of the part are we? A squashed direction is that much closer than it looks.
    const along = Math.max(0, Math.min(1, yy * il2));
    const ux = pax - bax * along,
      uy = pay - bay * along,
      uz = paz - baz * along;
    const reach = len3(ux, uy, uz);
    if (reach > 1e-6) return (d * reach) / len3(ux / fx, uy / fy, uz / fz);
  }
  const mid = len3(
    x - (a[0] + part.b[0]) / 2,
    y - (a[1] + part.b[1]) / 2,
    z - (a[2] + part.b[2]) / 2,
  );
  const ball = len3(part.b[0] - a[0], part.b[1] - a[1], part.b[2] - a[2]) / 2 + Math.max(r1, r2);
  return Math.max(d * squash, mid - ball);
}

function distance(list: Prep[], x: number, y: number, z: number): number {
  let d = 1e9;
  for (let i = 0; i < list.length; i++) {
    const q = list[i];
    const k = q.part.blend;
    if (d < 1e8) {
      const reach = d + k + q.R;
      const dx = x - q.c[0],
        dy = y - q.c[1],
        dz = z - q.c[2];
      if (reach > 0 && dx * dx + dy * dy + dz * dz > reach * reach) continue;
    }
    const e = partDistance(q.part, x, y, z);
    const h = Math.max(k - Math.abs(d - e), 0) / k;
    d = Math.min(d, e) - h * h * k * 0.25;
  }
  return d;
}

function nearestPart(list: Prep[], x: number, y: number, z: number): Part {
  let best = list[0].part,
    d = 1e9;
  for (const q of list) {
    const e = partDistance(q.part, x, y, z);
    if (e < d) {
      d = e;
      best = q.part;
    }
  }
  return best;
}

/** Where a ray from "from" in direction "dir" meets the surface, coming from outside. Used to seat eyes and ears. */
export function surfacePoint(parts: Part[], from: Vec3, dir: Vec3, reach: number): Vec3 {
  const list = prepare(parts);
  const d = norm(dir[0], dir[1], dir[2]);
  let t = reach;
  for (let i = 0; i < 120 && t > 0; i++) {
    const gap = distance(list, from[0] + d[0] * t, from[1] + d[1] * t, from[2] + d[2] * t);
    if (gap < reach * 0.0005) break;
    t -= Math.max(gap * 0.8, reach * 0.0005);
  }
  t = Math.max(0, t);
  return [from[0] + d[0] * t, from[1] + d[1] * t, from[2] + d[2] * t];
}

function gradient(list: Prep[], x: number, y: number, z: number, h: number): Vec3 {
  const a = distance(list, x + h, y - h, z - h),
    b = distance(list, x - h, y - h, z + h);
  const c = distance(list, x - h, y + h, z - h),
    d = distance(list, x + h, y + h, z + h);
  return norm(a - b - c + d, -a - b + c + d, -a + b - c + d);
}

function occlusion(all: Prep[], p: Vec3, n: Vec3, unit: number): number {
  let occ = 0,
    weight = 1;
  for (let i = 1; i <= 4; i++) {
    const h = i * 0.75 * unit;
    occ +=
      clamp((h - distance(all, p[0] + n[0] * h, p[1] + n[1] * h, p[2] + n[2] * h)) / h) * weight;
    weight *= 0.65;
  }
  return clamp(1 - occ * 0.55, 0.25, 1);
}

interface Strand {
  p: Vec3;
  tip: Vec3;
  n: Vec3;
  color: Vec3;
  ao: number;
  jitter: number;
}

const strandCache = new WeakMap<Creature, Strand[]>();

/** Hair roots fixed to the body, so the coat does not crawl when the creature turns. */
function strandsOf(creature: Creature, all: Prep[]): Strand[] {
  const made = strandCache.get(creature);
  if (made) return made;
  const out: Strand[] = [];
  const u = creature.unit;
  creature.parts.forEach((part, index) => {
    const random = rng(1009 * (index + 1));
    const area = part.b
      ? Math.PI *
          (part.r1! + part.r2!) *
          len3(part.b[0] - part.a[0], part.b[1] - part.a[1], part.b[2] - part.a[2]) +
        2 * Math.PI * (part.r1! ** 2 + part.r2! ** 2)
      : (4 *
          Math.PI *
          (part.radii![0] * part.radii![1] +
            part.radii![1] * part.radii![2] +
            part.radii![0] * part.radii![2])) /
        3;
    const count = Math.round((area / (u * u)) * 17);
    for (let i = 0; i < count; i++) {
      // every strand takes the same numbers whether kept or not, so the coat stays put while legs move
      const roll = Array.from({ length: 9 }, random);
      const z = 2 * roll[0] - 1,
        angle = 2 * Math.PI * roll[1],
        ring = Math.sqrt(1 - z * z);
      const s: Vec3 = [ring * Math.cos(angle), ring * Math.sin(angle), z];
      let p: Vec3;
      if (part.b) {
        const t = roll[2];
        const r = part.r1! + (part.r2! - part.r1!) * t;
        p = [
          part.a[0] + (part.b[0] - part.a[0]) * t + s[0] * r * (part.flatX ?? 1),
          part.a[1] + (part.b[1] - part.a[1]) * t + s[1] * r * (part.flatY ?? 1),
          part.a[2] + (part.b[2] - part.a[2]) * t + s[2] * r * (part.flatZ ?? 1),
        ];
      } else {
        p = [
          part.a[0] + s[0] * part.radii![0],
          part.a[1] + s[1] * part.radii![1],
          part.a[2] + s[2] * part.radii![2],
        ];
      }
      p = rolled(part, p);
      let n: Vec3 = s;
      let d = 0;
      for (let k = 0; k < 3; k++) {
        n = gradient(all, p[0], p[1], p[2], 0.05 * u);
        d = distance(all, p[0], p[1], p[2]);
        p = [p[0] - n[0] * d, p[1] - n[1] * d, p[2] - n[2] * d];
      }
      if (
        Math.abs(distance(all, p[0], p[1], p[2])) > 0.12 * u ||
        nearestPart(all, p[0], p[1], p[2]) !== part
      )
        continue;
      const surface = creature.paint(p, n, part);
      if (surface.fur <= 0 || (surface.feature !== 0 && surface.feature !== 7)) continue;
      const along = surface.flow[0] * n[0] + surface.flow[1] * n[1] + surface.flow[2] * n[2];
      const tangent = norm(
        surface.flow[0] - n[0] * along,
        surface.flow[1] - n[1] * along,
        surface.flow[2] - n[2] * along,
      );
      const lift = surface.lift ?? 0.22 + roll[3] * 0.18;
      const dir = norm(
        tangent[0] + n[0] * lift + (roll[4] - 0.5) * 0.3,
        tangent[1] + n[1] * lift + (roll[5] - 0.5) * 0.3,
        tangent[2] + n[2] * lift + (roll[6] - 0.5) * 0.3,
      );
      const len = surface.fur * (0.7 + roll[7] * 0.7);
      out.push({
        p,
        n,
        tip: [p[0] + dir[0] * len, p[1] + dir[1] * len, p[2] + dir[2] * len],
        color: surface.color,
        ao: occlusion(all, p, n, u),
        jitter: roll[8] - 0.5,
      });
    }
  });
  strandCache.set(creature, out);
  return out;
}

const LIGHT = norm(-0.5, 0.68, 0.55);
const FILL = norm(0.85, 0.1, 0.45);

function lit(n: Vec3, ao: number, sun: number): number {
  const key = clamp((n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2] + 0.3) / 1.3);
  const fill = clamp(n[0] * FILL[0] + n[1] * FILL[1] + n[2] * FILL[2]);
  return (0.5 + 0.14 * n[1]) * (0.35 + 0.65 * ao) + 0.72 * key * (0.4 + 0.6 * sun) + 0.12 * fill;
}

function view(creature: Creature, turn: number, pitch: number) {
  const a = (turn * Math.PI) / 180,
    b = (pitch * Math.PI) / 180;
  const cy = Math.cos(a),
    sy = Math.sin(a),
    cp = Math.cos(b),
    sp = Math.sin(b);
  const P = creature.pivot;
  return {
    toView(x: number, y: number, z: number): Vec3 {
      const vx = (x - P) * cy - z * sy,
        vz = (x - P) * sy + z * cy;
      return [vx, y * cp - vz * sp, y * sp + vz * cp];
    },
    toModel(vx: number, vy: number, vz: number): Vec3 {
      const y = vy * cp + vz * sp,
        w = -vy * sp + vz * cp;
      return [vx * cy + w * sy + P, y, -vx * sy + w * cy];
    },
    dirToView(v: Vec3): Vec3 {
      const vx = v[0] * cy - v[2] * sy,
        vz = v[0] * sy + v[2] * cy;
      return [vx, v[1] * cp - vz * sp, v[1] * sp + vz * cp];
    },
    dirToModel(v: Vec3): Vec3 {
      const y = v[1] * cp + v[2] * sp,
        w = -v[1] * sp + v[2] * cp;
      return [v[0] * cy + w * sy, y, -v[0] * sy + w * cy];
    },
  };
}

/** Widest half-width and the top of the creature over every turn angle, in cm. */
export function extent(creature: Creature): { half: number; top: number } {
  let half = 0,
    top = 0;
  for (const part of creature.parts) {
    const ends: [Vec3, number][] = part.b
      ? [
          [part.a, part.r1!],
          [part.b, part.r2!],
        ]
      : [[part.a, Math.max(...part.radii!)]];
    for (const [own, r] of ends) {
      const p = rolled(part, own);
      half = Math.max(half, len3(p[0] - creature.pivot, p[2], 0) + r);
      top = Math.max(top, p[1] + r);
    }
  }
  for (const w of creature.whiskers)
    for (const p of w) half = Math.max(half, len3(p[0] - creature.pivot, p[2], 0));
  return { half, top };
}

export function renderCreature(creature: Creature, options: RenderOptions): Picture {
  const { width: W, height: H } = options;
  const look = options.look ?? "realistic";
  const unit = creature.unit;
  const camera = view(creature, options.turn ?? 0, options.pitch ?? 9);
  const all = prepare(creature.parts);
  const size = extent(creature);
  const s =
    options.pxPerCm ??
    Math.min((W * 0.94) / (2 * size.half), (H * 0.86) / (size.top + size.half * 0.2));
  const ox = W / 2;
  const oy =
    options.middle !== undefined
      ? H / 2 + options.middle * s
      : options.pxPerCm
        ? H * 0.93
        : (H + size.top * s) / 2;

  // where each part's two ends land in the picture: a long thin part only matters near its own outline
  const centres = all.map((q) => {
    const ends = q.part.b ? [rolled(q.part, q.part.a), rolled(q.part, q.part.b)] : [q.c, q.c];
    const wide = q.part.b ? Math.max(q.part.r1!, q.part.r2!) : q.R;
    return {
      q,
      v: camera.toView(q.c[0], q.c[1], q.c[2]),
      a: camera.toView(...ends[0]),
      b: camera.toView(...ends[1]),
      wide: wide + q.part.blend,
    };
  });
  const N = W * H;
  const alpha = new Float32Array(N),
    depth = new Float32Array(N).fill(-Infinity);
  const normal = new Float32Array(N * 3),
    albedo = new Float32Array(N * 3);
  const ao = new Float32Array(N),
    sun = new Float32Array(N),
    gloss = new Float32Array(N);
  const feature = new Uint8Array(N),
    group = new Uint8Array(N);
  const groups: Group[] = [
    "torso",
    "neck",
    "head",
    "muzzle",
    "ear",
    "leg",
    "paw",
    "tail",
    "horn",
    "mane",
    "wing",
  ];
  const light = camera.dirToModel(LIGHT);
  const pixel = 1 / s;

  for (let py = 0; py < H; py++) {
    const Y = (oy - py - 0.5) / s;
    const row = centres.filter(
      ({ a, b, wide }) => Y >= Math.min(a[1], b[1]) - wide && Y <= Math.max(a[1], b[1]) + wide,
    );
    if (row.length === 0) continue;
    for (let px = 0; px < W; px++) {
      const X = (px + 0.5 - ox) / s;
      const near: Prep[] = [];
      let front = -1e9,
        back = 1e9;
      for (const { q, v, a, b, wide } of row) {
        const reach = q.R + q.part.blend;
        const sx = b[0] - a[0],
          sy = b[1] - a[1];
        const t = clamp(((X - a[0]) * sx + (Y - a[1]) * sy) / (sx * sx + sy * sy || 1));
        if ((a[0] + sx * t - X) ** 2 + (a[1] + sy * t - Y) ** 2 > wide * wide) continue;
        near.push(q);
        front = Math.max(front, v[2] + reach);
        back = Math.min(back, v[2] - reach);
      }
      if (near.length === 0) continue;
      let t = front,
        closest = 1e9,
        closestT = front,
        hit = false;
      for (let step = 0; step < 90 && t >= back; step++) {
        const m = camera.toModel(X, Y, t);
        const d = distance(near, m[0], m[1], m[2]);
        if (d < closest) {
          closest = d;
          closestT = t;
        }
        if (d < pixel * 0.3) {
          hit = true;
          break;
        }
        t -= Math.max(d * 0.85, pixel * 0.3);
      }
      const coverage = hit ? 1 : clamp(1 - closest / pixel);
      if (coverage <= 0) continue;
      const i = py * W + px;
      const at = hit ? t : closestT;
      const m = camera.toModel(X, Y, at);
      const n = gradient(near, m[0], m[1], m[2], Math.max(pixel * 0.5, 0.04 * unit));
      const part = nearestPart(near, m[0], m[1], m[2]);
      const surface = creature.paint(
        m,
        n,
        part,
        look === "flat" || look === "ink" || look === "line",
      );
      const nv = camera.dirToView(n);
      let shade = 1;
      for (let k = 0, d = 1.2 * unit; !creature.sunless && k < 16 && d < 26 * unit; k++) {
        const h = distance(all, m[0] + light[0] * d, m[1] + light[1] * d, m[2] + light[2] * d);
        shade = Math.min(shade, clamp((7 * h) / d));
        if (shade <= 0) break;
        d += Math.max(0.7 * unit, Math.min(h, 4 * unit));
      }
      alpha[i] = coverage;
      depth[i] = at;
      normal.set(nv, i * 3);
      albedo.set(surface.color, i * 3);
      ao[i] = occlusion(all, m, n, unit);
      sun[i] = shade;
      feature[i] = surface.feature;
      gloss[i] = surface.gloss ?? 0;
      group[i] = groups.indexOf(part.group) + 1;
    }
  }

  const bg = options.background === undefined ? ([236, 231, 222] as Vec3) : options.background;
  const paper: Vec3 =
    look === "ink"
      ? [247, 243, 232]
      : look === "pencil"
        ? [240, 237, 228]
        : look === "line"
          ? [253, 252, 249]
          : (bg ?? [0, 0, 0]);
  const out = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) {
    const px = i % W,
      py = (i / W) | 0;
    let c: Vec3 = [paper[0], paper[1], paper[2]];
    if (look === "realistic" && bg) {
      const g = 1.07 - 0.16 * (py / H) - 0.1 * len3(px / W - 0.45, py / H - 0.45, 0);
      c = [bg[0] * g, bg[1] * g, bg[2] * g];
    }
    if (look === "pencil") {
      const g = (noise(px * 0.55, py * 0.55, 3) - 0.5) * 16;
      c = [c[0] + g, c[1] + g, c[2] + g];
    }
    out.set([c[0], c[1], c[2], bg ? 1 : 0], i * 4);
  }

  const blend = (i: number, r: number, g: number, b: number, a: number): void => {
    if (a <= 0) return;
    const o = i * 4;
    const under = out[o + 3] * (1 - a);
    const total = a + under;
    out[o] = (r * a + out[o] * under) / total;
    out[o + 1] = (g * a + out[o + 1] * under) / total;
    out[o + 2] = (b * a + out[o + 2] * under) / total;
    out[o + 3] = total;
  };
  const dot = (x: number, y: number, radius: number, color: Vec3, a: number): void => {
    for (let j = Math.floor(y - radius - 1); j <= Math.ceil(y + radius + 1); j++) {
      for (let k = Math.floor(x - radius - 1); k <= Math.ceil(x + radius + 1); k++) {
        if (j < 0 || k < 0 || j >= H || k >= W) continue;
        const cover = clamp(radius + 0.5 - len3(k + 0.5 - x, j + 0.5 - y, 0));
        if (cover > 0) blend(j * W + k, color[0], color[1], color[2], a * cover);
      }
    }
  };
  const stroke = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    r0: number,
    r1: number,
    color: Vec3,
    a: number,
  ): void => {
    const steps = Math.max(1, Math.ceil(len3(x1 - x0, y1 - y0, 0) / 0.7));
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      dot(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, r0 + (r1 - r0) * t, color, a);
    }
  };

  // soft contact shadow on the ground
  if ((options.shadow ?? true) && (look === "realistic" || look === "flat")) {
    const b = ((options.pitch ?? 9) * Math.PI) / 180;
    for (let py = 0; py < H; py++) {
      const Y = (oy - py - 0.5) / s;
      const vz = (-Y * Math.cos(b)) / Math.sin(b);
      if (Math.abs(vz) > size.half + 24 * unit) continue;
      for (let px = 0; px < W; px++) {
        const g = camera.toModel((px + 0.5 - ox) / s, Y, vz);
        const low = distance(all, g[0], 1.2 * unit, g[2]);
        if (low > 14 * unit) continue;
        const k =
          0.34 * clamp(1 - low / (4.5 * unit)) ** 2 +
          0.2 * clamp(1 - distance(all, g[0], 7 * unit, g[2]) / (12 * unit));
        // a see-through picture is laid over other things: let the shadow fade out before its edges
        const edge = bg
          ? 1
          : clamp(Math.min(px, W - 1 - px) / (W * 0.12)) * clamp((H - 1 - py) / (H * 0.05));
        blend(py * W + px, 40, 30, 22, k * edge);
      }
    }
  }

  const INK: Vec3 =
    look === "pencil" ? [62, 62, 68] : look === "flat" ? [52, 36, 30] : [18, 16, 16];
  const lum = (i: number) =>
    (albedo[i * 3] * 0.3 + albedo[i * 3 + 1] * 0.59 + albedo[i * 3 + 2] * 0.11) / 255;
  for (let i = 0; i < N; i++) {
    if (alpha[i] <= 0) continue;
    const px = i % W,
      py = (i / W) | 0;
    const n: Vec3 = [normal[i * 3], normal[i * 3 + 1], normal[i * 3 + 2]];
    const f = feature[i] as Feature;
    const l = lit(n, ao[i], sun[i]);
    let c: Vec3 = [albedo[i * 3], albedo[i * 3 + 1], albedo[i * 3 + 2]];
    if (look === "realistic") {
      const eye = f === 1 || f === 2 || f === 6;
      const k = f === 6 ? 1 : eye ? 0.78 + 0.22 * ao[i] : l;
      const rim = eye ? 0 : (1 - clamp(n[2])) ** 3 * 46 * clamp(n[1] * 0.6 + 0.5);
      let spec = 0;
      if (gloss[i] > 0 && !eye) {
        const h = norm(LIGHT[0], LIGHT[1], LIGHT[2] + 1);
        const facing = clamp(n[0] * h[0] + n[1] * h[1] + n[2] * h[2]);
        spec = (facing ** 40 * 120 + facing ** 6 * 26) * gloss[i] * (0.4 + 0.6 * sun[i]);
      }
      if (f === 4 || eye) {
        const h = norm(LIGHT[0], LIGHT[1], LIGHT[2] + 1);
        spec += clamp(n[0] * h[0] + n[1] * h[1] + n[2] * h[2]) ** (eye ? 90 : 22) * (eye ? 70 : 60);
      }
      c = [
        c[0] * k + rim + spec,
        c[1] * k + rim * 0.93 + spec,
        c[2] * k * (k < 0.7 ? 1.05 : 1) + rim * 0.82 + spec,
      ];
    } else if (look === "flat") {
      const k = f !== 0 && f !== 7 ? 1 : l > 0.74 ? 1.04 : 0.8;
      c = [c[0] * k, c[1] * k, c[2] * k];
    } else if (look === "ink") {
      const hatch =
        l < 0.66 && (px + py) % Math.max(5, Math.round(s * 0.42)) < (l < 0.45 ? 2.4 : 1.2);
      const black = f === 2 || f === 4 || f === 3 || f === 5 || (f === 0 && lum(i) < 0.34);
      c = f === 6 ? [255, 255, 255] : black || ((f === 0 || f === 7) && hatch) ? INK : paper;
    } else if (look === "pencil") {
      const dark =
        f === 2 || f === 3 || f === 5
          ? 0.92
          : f === 4
            ? 0.6
            : f === 6
              ? 0
              : f === 1
                ? 0.3
                : clamp(1 - lum(i) * l * 1.25) * 0.55;
      const hatch =
        (f === 0 || f === 7) &&
        l < 0.68 &&
        (px + py * 0.8 + noise(px * 0.08, py * 0.08, 7) * 5) % Math.max(4, s * 0.36) < 1.3;
      const grain = 0.65 + 0.7 * noise(px * 0.7, py * 0.7, 9);
      const k = clamp((dark + (hatch ? 0.25 : 0)) * grain);
      c = [
        paper[0] + (INK[0] - paper[0]) * k,
        paper[1] + (INK[1] - paper[1]) * k,
        paper[2] + (INK[2] - paper[2]) * k,
      ];
    } else {
      c = f === 2 || f === 4 || f === 5 || f === 3 ? INK : paper;
    }
    blend(i, c[0], c[1], c[2], alpha[i]);
  }

  // hair, drawn back to front
  if (look !== "flat" && look !== "line") {
    const hairs = strandsOf(creature, all)
      .map((h) => ({ h, v: camera.toView(h.p[0], h.p[1], h.p[2]), n: camera.dirToView(h.n) }))
      .filter((x) => x.n[2] > -0.3)
      .sort((a, b) => a.v[2] - b.v[2]);
    const width = Math.max(0.35, s * unit * 0.034);
    for (const { h, v, n } of hairs) {
      const x = ox + v[0] * s,
        y = oy - v[1] * s;
      const px = Math.floor(x),
        py = Math.floor(y);
      if (px < 0 || py < 0 || px >= W || py >= H) continue;
      const i = py * W + px;
      if (alpha[i] > 0.5 && v[2] < depth[i] - 1.1 * unit) continue;
      if (alpha[i] > 0.5 && feature[i] !== 0 && feature[i] !== 7) continue;
      const t = camera.toView(h.tip[0], h.tip[1], h.tip[2]);
      const x1 = ox + t[0] * s,
        y1 = oy - t[1] * s;
      const tip = Math.floor(y1) * W + Math.floor(x1);
      if (tip >= 0 && tip < N && feature[tip] !== 0 && feature[tip] !== 7) continue;
      if (look === "realistic") {
        const k = lit(n, h.ao, alpha[i] > 0.5 ? sun[i] : 1) * (1 + h.jitter * 0.42);
        const sheen = h.jitter > 0.3 ? 16 : 0;
        stroke(
          x,
          y,
          x1,
          y1,
          width,
          width * 0.25,
          [h.color[0] * k + sheen, h.color[1] * k + sheen, h.color[2] * k + sheen],
          0.6,
        );
      } else if (look === "pencil") {
        const dark = 1 - ((h.color[0] + h.color[1] + h.color[2]) / 765) * lit(n, h.ao, 1);
        stroke(x, y, x1, y1, width * 0.7, width * 0.2, INK, 0.08 + 0.42 * clamp(dark) ** 2);
      } else if (n[2] < 0.22 && h.jitter > 0.1) {
        stroke(x, y, x1, y1, width * 0.9, 0.15, INK, 0.85);
      }
    }
  }

  // drawn outlines
  if (look !== "realistic") {
    const weight = Math.max(
      0.6,
      s * (look === "ink" ? 0.11 : look === "flat" ? 0.085 : look === "line" ? 0.07 : 0.045),
    );
    const WING = 11;
    for (let py = 1; py < H - 1; py++) {
      for (let px = 1; px < W - 1; px++) {
        const i = py * W + px;
        if (alpha[i] <= 0.5) continue;
        let edge = 0,
          outer = false;
        for (const j of [i - 1, i + 1, i - W, i + W]) {
          if (alpha[j] <= 0.5) {
            edge = Math.max(edge, 1);
            outer = true;
          } else if (depth[i] - depth[j] > 1.0 * unit) edge = Math.max(edge, 0.85);
          else if (
            look !== "flat" &&
            feature[i] === 1 &&
            feature[j] !== 1 &&
            feature[j] !== 2 &&
            feature[j] !== 6
          )
            edge = Math.max(edge, 0.9);
          else if (look !== "flat" && feature[i] === 7 && feature[j] === 0 && group[j] === group[i])
            edge = Math.max(edge, 0.55);
          // a folded wing keeps its own outline against the body
          else if (look !== "flat" && group[i] === WING && group[j] !== WING)
            edge = Math.max(edge, 0.7);
        }
        if (edge === 0) continue;
        const white = look === "ink" && !outer && feature[i] === 0 && lum(i) < 0.34;
        const wobble =
          look === "flat" || look === "line" ? 0 : noise(px * 0.06, py * 0.06, 11) - 0.5;
        const press = look === "line" ? 1 : 0.7 + 0.6 * noise(px * 0.035, py * 0.035, 13);
        dot(
          px + 0.5 + wobble * weight * 2.2,
          py + 0.5 - wobble * weight * 1.6,
          weight * press * (edge < 1 ? 0.75 : 1) * (white ? 0.6 : 1),
          white ? paper : INK,
          look === "pencil" ? 0.5 : 0.95,
        );
      }
    }
  }

  const hairColor: Vec3 =
    look === "realistic"
      ? (creature.lines ?? [248, 244, 236])
      : look === "flat"
        ? [250, 246, 238]
        : INK;
  for (const whisker of creature.whiskers) {
    const points = whisker.map((p) => camera.toView(p[0], p[1], p[2]));
    for (let k = 1; k < points.length; k++) {
      const a = points[k - 1],
        b = points[k];
      const x = ox + b[0] * s,
        y = oy - b[1] * s;
      const i = Math.floor(y) * W + Math.floor(x);
      if (i >= 0 && i < N && alpha[i] > 0.5 && b[2] < depth[i] - 0.8 * unit) continue;
      const thick =
        Math.max(0.25, s * unit * 0.035) *
        (creature.lineWidth ?? 1) *
        (1 - (0.75 * k) / points.length);
      stroke(
        ox + a[0] * s,
        oy - a[1] * s,
        x,
        y,
        thick,
        thick,
        hairColor,
        look === "realistic" ? 0.58 : 0.9,
      );
    }
  }

  const rgba = new Uint8ClampedArray(N * 4);
  for (let i = 0; i < N; i++)
    rgba.set([out[i * 4], out[i * 4 + 1], out[i * 4 + 2], out[i * 4 + 3] * 255], i * 4);
  return { width: W, height: H, rgba, depth };
}
