/**
 * A tunable body. Every part of a rigged person is one number you can change by prompt ("longer legs", "broader chest") or in the
 * scene's JSON, and this file turns those numbers into maths the renderer, the pose retarget and the physics all share.
 *
 * The idea is one linear map per bone, `M_j` (a 3x3 matrix in the model's rest-pose axes):
 *
 *   - a limb stretches along its own axis by its length factor and thickens or thins across it by its girth factor,
 *     `M = girth·I + (length − girth)·u·uᵀ`, with `u` the unit vector along the bone;
 *   - the trunk scales across (width and depth) by its girth and along (height) by the torso length, `M = diag(g, length, g)`;
 *   - the head, hands and feet scale evenly, `M = s·I`.
 *
 * The same `M_p` is used twice, which is what keeps everything consistent:
 *
 *   skeleton   P'_j = P'_p + M_p·(P_j − P_p)        a joint is a point of its parent's flesh, so it moves as the flesh does
 *   skin       v'   = Σ_j w_j·(P_j + M_j·(v − P_j))  the rest-pose vertex, blended by the skin weights about the *old* joints
 *
 * Skinning moves a vertex by `JointWorld_j · IBM_j`, which at rest is the pure shift `Δ_j = P'_j − P_j`, so the body at rest is
 * `v' + Σ w_j·Δ_j = Σ w_j·(P'_j + M_j·(v − P_j))`: the skin laid out on the new skeleton, joints and flesh agreeing exactly. Posing
 * then turns every joint about its new place. Nothing is stretched across a joint, so knees and elbows stay where the legs and
 * arms bend, and the retarget (humanoid-retarget.ts) and the ragdoll (physics-ragdoll.ts) read the very same new skeleton.
 *
 * Pure and deterministic; no Babylon, so it is tested against the real people models in Node.
 */
import { classifyBone, quatInv, quatRotate } from "./humanoid-retarget.ts";
import type { BindSkeleton, Humanoid, Quat } from "./humanoid-retarget.ts";

export type V3 = readonly [number, number, number];
/** Row-major 3x3. */
export type Mat3 = readonly [number, number, number, number, number, number, number, number, number];

/** Every adjustable part of a person, as a multiplier on the model as modelled (1 = unchanged). */
export interface BodyTune {
  /** Length of thighs and shins. */
  legLength: number;
  /** Length of the trunk from the hips to the base of the neck. */
  torsoLength: number;
  /** Length of upper arms and forearms. */
  armLength: number;
  neckLength: number;
  /** Size of the head. */
  headSize: number;
  /** How far apart the shoulders are. */
  shoulderWidth: number;
  /** Width and depth of the upper trunk (the chest). */
  chest: number;
  /** Width and depth of the middle of the trunk. */
  waist: number;
  hips: number;
  /** Thickness of the arms. */
  armGirth: number;
  /** Thickness of the legs. */
  legGirth: number;
  handSize: number;
  footSize: number;
}

export const TUNE_KEYS = ["legLength", "torsoLength", "armLength", "neckLength", "headSize", "shoulderWidth", "chest", "waist", "hips", "armGirth", "legGirth", "handSize", "footSize"] as const;
export type TuneKey = (typeof TUNE_KEYS)[number];

export const NEUTRAL_TUNE: Readonly<BodyTune> = Object.freeze({
  legLength: 1, torsoLength: 1, armLength: 1, neckLength: 1, headSize: 1, shoulderWidth: 1, chest: 1, waist: 1, hips: 1, armGirth: 1, legGirth: 1, handSize: 1, footSize: 1,
});

/** What each number may be: far enough for a caricature, never so far that the skin folds through itself. */
export const TUNE_MIN = 0.4;
export const TUNE_MAX = 2.5;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** The adjustments multiplied together (a missing or invalid number counts as 1), limited to the allowed range. */
export function mergeTunes(...parts: ReadonlyArray<Partial<Record<TuneKey, number>> | undefined>): BodyTune {
  const out: BodyTune = { ...NEUTRAL_TUNE };
  for (const part of parts) {
    if (!part) continue;
    for (const key of TUNE_KEYS) {
      const v = part[key];
      if (typeof v === "number" && Number.isFinite(v)) out[key] *= v;
    }
  }
  for (const key of TUNE_KEYS) out[key] = Math.round(clamp(out[key], TUNE_MIN, TUNE_MAX) * 1e4) / 1e4;
  return out;
}

export const isNeutralTune = (t: BodyTune): boolean => TUNE_KEYS.every((k) => Math.abs(t[k] - 1) < 1e-6);

// ---- small maths ------------------------------------------------------------------------------------------------------------------------

const I3: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const diag = (x: number, y: number, z: number): Mat3 => [x, 0, 0, 0, y, 0, 0, 0, z];
const mulVec = (m: Mat3, v: V3): V3 => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
const smooth = (e0: number, e1: number, x: number): number => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

/** `girth` across the axis `u`, `along` along it. */
function axisMap(u: V3, along: number, girth: number): Mat3 {
  const k = along - girth;
  return [
    girth + k * u[0] * u[0], k * u[0] * u[1], k * u[0] * u[2],
    k * u[1] * u[0], girth + k * u[1] * u[1], k * u[1] * u[2],
    k * u[2] * u[0], k * u[2] * u[1], girth + k * u[2] * u[2],
  ];
}

// ---- one map per bone -------------------------------------------------------------------------------------------------------------------

export type BoneShape =
  | { kind: "affine"; pivot: V3; A: Mat3 }
  /** A limb segment from joint `a` to joint `b`: its girth eases back to 1 over the first `easeStart` and last `easeEnd` of its length, where it meets the body, hand or foot. */
  | { kind: "limb"; a: V3; b: V3; along: number; girth: number; easeStart: number; easeEnd: number };

export function matrixOfShape(s: BoneShape): Mat3 {
  if (s.kind === "affine") return s.A;
  const d = sub(s.b, s.a);
  const l = len(d);
  return l < 1e-9 ? I3 : axisMap([d[0] / l, d[1] / l, d[2] / l], s.along, s.girth);
}

/** The rest-pose shape map of every bone for these adjustments. */
export function boneShapes(rig: Pick<Humanoid, "bind" | "map" | "order" | "worldPosition">, tune: BodyTune): BoneShape[] {
  const n = rig.bind.names.length;
  const P = rig.worldPosition;
  const m = rig.map;
  const shapes: (BoneShape | undefined)[] = new Array(n).fill(undefined);
  const affine = (bone: number | undefined, A: Mat3): void => {
    if (bone !== undefined && bone >= 0 && bone < n) shapes[bone] = { kind: "affine", pivot: P[bone] as V3, A };
  };
  const limb = (bone: number | undefined, child: number | undefined, along: number, girth: number, easeStart: number, easeEnd: number): void => {
    if (bone === undefined || bone < 0 || bone >= n) return;
    if (child === undefined) return affine(bone, diag(girth, along, girth));
    shapes[bone] = { kind: "limb", a: P[bone] as V3, b: P[child] as V3, along, girth, easeStart, easeEnd };
  };

  affine(m.hips, diag(tune.hips, 1, tune.hips));
  m.spine.forEach((bone, k) => {
    const f = m.spine.length > 1 ? k / (m.spine.length - 1) : 1;
    const g = Math.pow(tune.waist, 1 - f) * Math.pow(tune.chest, f); // waist at the bottom, chest at the top
    affine(bone, diag(g, tune.torsoLength, g));
  });
  affine(m.neck, diag(1, tune.neckLength, 1));
  affine(m.head, diag(tune.headSize, tune.headSize, tune.headSize));
  for (const side of [0, 1] as const) {
    const upper = m.upperArm[side];
    const clavicle = rig.bind.parents[upper] as number;
    if (clavicle >= 0 && classifyBone(rig.bind.names[clavicle] as string)?.part === "shoulder") {
      // The collarbone is only part of the way from the spine to the shoulder joint, so it is stretched by more than the width asked for:
      // enough that the shoulder joint ends up `shoulderWidth` (times what a broader chest carries with it) away from the middle line.
      const reach = sub(P[upper] as V3, P[clavicle] as V3);
      const half = Math.abs((P[upper] as V3)[0] - (P[m.hips] as V3)[0]);
      const want = tune.shoulderWidth * Math.pow(tune.chest, 0.85);
      const f = half > 1e-6 && Math.abs(reach[0]) > 0.2 * half ? 1 + ((want - 1) * half) / Math.abs(reach[0]) : want;
      limb(clavicle, upper, clamp(f, 0.2, 4), 1, 0, 0);
    }
    limb(upper, m.foreArm[side], tune.armLength, tune.armGirth, 0.25, 0);
    limb(m.foreArm[side], m.hand[side], tune.armLength, tune.armGirth, 0, 0.3);
    affine(m.hand[side], diag(tune.handSize, tune.handSize, tune.handSize));
    limb(m.upLeg[side], m.lowLeg[side], tune.legLength, tune.legGirth, 0.3, 0);
    limb(m.lowLeg[side], m.foot[side], tune.legLength, tune.legGirth, 0, 0.35);
    affine(m.foot[side], diag(tune.footSize, tune.footSize, tune.footSize));
    affine(m.toe[side], diag(tune.footSize, tune.footSize, tune.footSize));
  }
  // fingers, eyes, jaw, twist and helper bones follow the bone they hang from
  const out: BoneShape[] = [];
  for (const j of rig.order) {
    let s = shapes[j];
    if (!s) {
      const p = rig.bind.parents[j] as number;
      const parent = p >= 0 ? (out[p] as BoneShape | undefined) : undefined;
      s = { kind: "affine", pivot: P[j] as V3, A: parent ? matrixOfShape(parent) : I3 };
    }
    out[j] = s;
  }
  return out;
}

// ---- the skeleton -----------------------------------------------------------------------------------------------------------------------

export interface TunedSkeleton {
  /** The skeleton with every bone's offset from its parent changed (turns are untouched). */
  bind: BindSkeleton;
  /** `P'_j − P_j`: how far each joint moved in the world at rest. */
  delta: V3[];
  /** Each joint's new place in the world at rest. */
  worldPosition: V3[];
}

/**
 * The skeleton after the shapes: every joint's offset from its parent goes through the parent's map. The legs now reach lower (or less
 * low) than before, so the whole body is then lifted until the ankles are as high above the floor as the stock ankles were, scaled with
 * the foot, which keeps the sole on the floor exactly as the retarget's foot planting assumes.
 */
export function tuneSkeleton(rig: Pick<Humanoid, "bind" | "map" | "order" | "worldPosition" | "worldRotation">, shapes: readonly BoneShape[], tune: BodyTune): TunedSkeleton {
  const n = rig.bind.names.length;
  const root = { t: rig.bind.rootTranslation ?? ([0, 0, 0] as V3), r: rig.bind.rootRotation ?? ([0, 0, 0, 1] as Quat), s: rig.bind.rootScale ?? 1 };
  const mats = shapes.map(matrixOfShape);
  const free: V3[] = new Array(n);
  for (const j of rig.order) {
    const p = rig.bind.parents[j] as number;
    free[j] = p < 0 ? (rig.worldPosition[j] as V3) : add(free[p] as V3, mulVec(mats[p] as Mat3, sub(rig.worldPosition[j] as V3, rig.worldPosition[p] as V3)));
  }
  const ankles = rig.map.foot;
  const stockAnkle = (rig.worldPosition[ankles[0]] as V3)[1] + (rig.worldPosition[ankles[1]] as V3)[1];
  const tunedAnkle = (free[ankles[0]] as V3)[1] + (free[ankles[1]] as V3)[1];
  const lift: V3 = [0, (tune.footSize * stockAnkle - tunedAnkle) / 2, 0];

  const under = new Array<boolean>(n).fill(false);
  const world: V3[] = new Array(n);
  const delta: V3[] = new Array(n);
  const translations: V3[] = rig.bind.translations.map((t) => [t[0], t[1], t[2]] as V3);
  for (const j of rig.order) {
    const p = rig.bind.parents[j] as number;
    under[j] = j === rig.map.hips || (p >= 0 && (under[p] as boolean));
    world[j] = under[j] ? add(free[j] as V3, lift) : (free[j] as V3);
    delta[j] = sub(world[j] as V3, rig.worldPosition[j] as V3);
    if (p < 0) {
      const local = quatRotate(quatInv(root.r), sub(world[j] as V3, root.t));
      translations[j] = [local[0] / root.s, local[1] / root.s, local[2] / root.s];
    } else {
      const local = quatRotate(quatInv(rig.worldRotation[p]), sub(world[j] as V3, world[p] as V3));
      translations[j] = [local[0] / root.s, local[1] / root.s, local[2] / root.s];
    }
  }
  return { bind: { ...rig.bind, translations }, delta, worldPosition: world };
}

// ---- the skin ---------------------------------------------------------------------------------------------------------------------------

export interface SkinGeometry {
  positions: ArrayLike<number>;
  /** Four joint numbers per vertex. */
  joints: ArrayLike<number>;
  /** Four weights per vertex. */
  weights: ArrayLike<number>;
  /** Surface normals, when they should be carried along with the reshaped skin. */
  normals?: ArrayLike<number>;
}

export interface ShapedBody {
  /** What goes into the vertex buffer: `Σ w_j·(P_j + M_j·(v − P_j))`. */
  rest: Float32Array;
  /** Where the skin lies at rest once the skeleton has moved: `rest + Σ w_j·Δ_j`. Use this for heights and bounds. */
  final: Float32Array;
  /** The normals for `rest`, present when the geometry had normals. */
  normals?: Float32Array;
}

/** The pivot and the linear map that one bone's shape applies to a vertex `v`: `v' = pivot + M·(v − pivot)`. */
function fleshMap(s: BoneShape, v: V3): { pivot: V3; M: Mat3 } {
  if (s.kind === "affine") return { pivot: s.pivot, M: s.A };
  const d = sub(s.b, s.a);
  const l2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
  if (l2 < 1e-12) return { pivot: s.a, M: I3 };
  const l = Math.sqrt(l2);
  const u: V3 = [d[0] / l, d[1] / l, d[2] / l];
  const rel = sub(v, s.a);
  const traw = (rel[0] * u[0] + rel[1] * u[1] + rel[2] * u[2]) / l;
  let g = s.girth;
  if (s.easeStart > 0) g += (1 - s.girth) * (1 - smooth(0, s.easeStart, traw));
  if (s.easeEnd > 0) g += (1 - s.girth) * smooth(1 - s.easeEnd, 1, traw);
  g = s.girth < 1 ? Math.min(1, g) : Math.max(1, g);
  return { pivot: s.a, M: axisMap(u, s.along, g) };
}

/** The matrix that carries a surface normal along with a body that `M` has reshaped: the inverse transpose, as cofactors over the determinant. */
function normalMap(M: Mat3): Mat3 {
  const [a, b, c, d, e, f, g, h, i] = M;
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (Math.abs(det) < 1e-9) return I3;
  const k = 1 / det;
  return [
    (e * i - f * h) * k, (f * g - d * i) * k, (d * h - e * g) * k,
    (c * h - b * i) * k, (a * i - c * g) * k, (b * g - a * h) * k,
    (b * f - c * e) * k, (c * d - a * f) * k, (a * e - b * d) * k,
  ];
}

export function shapeBody(geometry: SkinGeometry, shapes: readonly BoneShape[], delta: readonly V3[]): ShapedBody {
  const n = geometry.positions.length / 3;
  const rest = new Float32Array(n * 3);
  const final = new Float32Array(n * 3);
  const normals = geometry.normals ? new Float32Array(n * 3) : undefined;
  for (let i = 0; i < n; i++) {
    const v: V3 = [geometry.positions[i * 3] as number, geometry.positions[i * 3 + 1] as number, geometry.positions[i * 3 + 2] as number];
    const nv: V3 | undefined = geometry.normals ? [geometry.normals[i * 3] as number, geometry.normals[i * 3 + 1] as number, geometry.normals[i * 3 + 2] as number] : undefined;
    let x = 0, y = 0, z = 0, dx = 0, dy = 0, dz = 0, nx = 0, ny = 0, nz = 0, used = 0;
    for (let k = 0; k < 4; k++) {
      const w = geometry.weights[i * 4 + k] as number;
      if (!(w > 0)) continue;
      const j = geometry.joints[i * 4 + k] as number;
      const s = shapes[j];
      const d = delta[j] ?? [0, 0, 0];
      used += w;
      dx += w * d[0]; dy += w * d[1]; dz += w * d[2];
      if (!s) {
        x += w * v[0]; y += w * v[1]; z += w * v[2];
        if (nv) { nx += w * nv[0]; ny += w * nv[1]; nz += w * nv[2]; }
        continue;
      }
      const { pivot, M } = fleshMap(s, v);
      const q = add(pivot, mulVec(M, sub(v, pivot)));
      x += w * q[0]; y += w * q[1]; z += w * q[2];
      if (nv) {
        const m = mulVec(normalMap(M), nv);
        nx += w * m[0]; ny += w * m[1]; nz += w * m[2];
      }
    }
    const left = Math.max(0, 1 - used);
    x += left * v[0]; y += left * v[1]; z += left * v[2];
    rest[i * 3] = x; rest[i * 3 + 1] = y; rest[i * 3 + 2] = z;
    final[i * 3] = x + dx; final[i * 3 + 1] = y + dy; final[i * 3 + 2] = z + dz;
    if (normals && nv) {
      nx += left * nv[0]; ny += left * nv[1]; nz += left * nv[2];
      const l = Math.hypot(nx, ny, nz) || 1;
      normals[i * 3] = nx / l; normals[i * 3 + 1] = ny / l; normals[i * 3 + 2] = nz / l;
    }
  }
  return { rest, final, normals };
}

/** The lowest and highest point of a set of positions. */
export function extentY(positions: ArrayLike<number>): { minY: number; maxY: number } {
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 1; i < positions.length; i += 3) {
    const y = positions[i] as number;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minY, maxY };
}

/**
 * How much heavier or lighter than the stock body these adjustments make a person, for the same overall size. Each part's share of a
 * body's mass (trunk about half, legs 30%, arms 10%, head 8%, hands and feet 2%) is multiplied by how its volume changes: length times
 * cross-section for the trunk and limbs, the cube for the head, hands and feet. 1 for the stock shape.
 */
export function massFactor(t: BodyTune): number {
  const trunkSection = Math.pow(t.chest * t.waist * t.hips, 2 / 3);
  return 0.5 * t.torsoLength * trunkSection + 0.3 * t.legLength * t.legGirth * t.legGirth + 0.1 * t.armLength * t.armGirth * t.armGirth
    + 0.08 * t.headSize * t.headSize * t.headSize + 0.02 * (Math.pow(t.handSize, 3) + Math.pow(t.footSize, 3)) / 2;
}

/**
 * A body's mass in kilograms. A 1.75 m adult of the stock shape is 70 kg; scaling a body evenly scales its weight with the cube of its
 * size (a 3.5 m giant is eight times as heavy), and every adjustment changes it by `massFactor`.
 */
export function bodyMassKg(height: number, tune: BodyTune): number {
  const size = clamp(height, 0.05, 60) / 1.75;
  return Math.round(70 * size * size * size * massFactor(tune) * 10) / 10;
}

// ---- what the tuned body measures ------------------------------------------------------------------------------------------------------

/**
 * How a standing person's height is made up, measured on the stock bodies: the share of the height that is legs, trunk, neck, head and
 * foot (ankle to sole), and a fixed remainder (the gap between the hips and the first spine bone). They add up to 1, so `heightFactor`
 * of the stock shape is exactly 1, and a test holds the whole table to the real skin within 1.5 %.
 */
const HEIGHT_SHARE = { fixed: 0.049, legLength: 0.494, torsoLength: 0.246, neckLength: 0.043, headSize: 0.115, footSize: 0.053 } as const;

/** A person's height with these adjustments, as a multiple of the stock body's height. */
export function heightFactor(t: BodyTune): number {
  return HEIGHT_SHARE.fixed + HEIGHT_SHARE.legLength * t.legLength + HEIGHT_SHARE.torsoLength * t.torsoLength
    + HEIGHT_SHARE.neckLength * t.neckLength + HEIGHT_SHARE.headSize * t.headSize + HEIGHT_SHARE.footSize * t.footSize;
}

/** The standing height of the stock male body, which the figures below are written for. */
const STOCK_HEIGHT = 1.81;

export interface PersonBox {
  /** Metres. */
  height: number;
  /** Shoulder to shoulder with the arms at the sides. */
  width: number;
  /** Front to back at the chest. */
  depth: number;
  /** Kilograms. */
  massKg: number;
}

/**
 * The box around a standing person, for physics and camera framing. `height` is the person's height with the age and build's shape
 * (the number in the scene file); `preset` is that shape and `tune` the shape with the person's own adjustments on top, so a person
 * with longer legs comes out taller, wider shoulders come out wider, and the mass follows from the volume (`bodyMassKg`).
 */
export function personBox(height: number, preset: BodyTune, tune: BodyTune): PersonBox {
  const size = height / (STOCK_HEIGHT * heightFactor(preset)); // metres per stock metre
  const width = 0.52 * size * (0.7 * tune.shoulderWidth * Math.pow(tune.chest, 0.85) + 0.3 * tune.armGirth);
  const depth = 0.28 * size * (0.6 * tune.chest + 0.4 * tune.waist);
  return {
    height: STOCK_HEIGHT * size * heightFactor(tune),
    width: Math.round(width * 1e4) / 1e4,
    depth: Math.round(depth * 1e4) / 1e4,
    massKg: bodyMassKg(height, tune),
  };
}
