/**
 * Clothes for the stock people models, cut from the body's own skin (the reshaping of the body itself is in body-tune.ts):
 *
 *  - `landmarksOf` finds where the hips, knees, ankles, neck and shoulders are on the model as modelled.
 *  - `buildGarment` cuts a shirt, trousers or shoes out of the skin: the triangles inside a box, clipped exactly at its planes, pushed out
 *    a few millimetres along the normals and given the same joints and weights as the skin underneath, so the clothes bend with the
 *    person. No clothing models are needed and any skin colour or shirt colour is just a material colour.
 *
 * The cut is decided on the model's own (unshaped) positions, so "a hand's width below the hip" means the same place however the body
 * has been tuned; the garment is then emitted on the shaped skin, so it follows every adjustment (a broader chest, longer legs).
 *
 * Everything works on plain typed arrays (the renderer reads them from Babylon, the tests from the GLB file), in the model's rest
 * pose, which for the stock models is a T-pose with +Y up and the character's left on +X. Pure and deterministic.
 */
import type { Humanoid } from "./humanoid-retarget.ts";
import type { BottomName, FootwearName, TopName } from "./body-look.ts";

export type V3 = readonly [number, number, number];

/** The skin of a body: what the renderer reads from the loaded mesh. */
export interface BodyGeometry {
  positions: Float32Array;
  normals: Float32Array;
  indices: ArrayLike<number>;
  /** Four joint numbers per vertex, as listed in the skin. */
  joints: ArrayLike<number>;
  /** Four weights per vertex. */
  weights: ArrayLike<number>;
}

/** The skeleton in its rest pose: what `prepareHumanoid` works out. */
export type BodyRig = Pick<Humanoid, "map" | "worldPosition">;

/** The height of the stock male model. Measurements below are written for it and scaled for any other body. */
export const STOCK_BODY_HEIGHT = 1.81;

export interface Landmarks {
  /** Metres per stock metre: 1 for the stock male, a little less for the female. */
  unit: number;
  soleY: number;
  hipY: number;
  kneeY: number;
  ankleY: number;
  neckY: number;
  headPivot: V3;
  headIndex: number;
  shoulderX: number;
  elbowX: number;
  wristX: number;
}

const v = (rig: BodyRig, bone: number | undefined): V3 => (bone === undefined ? [0, 0, 0] : (rig.worldPosition[bone] as V3));

/** Where the parts of the body are, from the rest pose of the skeleton and the lowest point of the skin. */
export function landmarksOf(rig: BodyRig, geometry: BodyGeometry): Landmarks {
  const m = rig.map;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 1; i < geometry.positions.length; i += 3) {
    const y = geometry.positions[i] as number;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const unit = Math.max(0.2, (maxY - minY) / STOCK_BODY_HEIGHT);
  const avg = (a: number, b: number): number => (a + b) / 2;
  return {
    unit,
    soleY: minY,
    hipY: v(rig, m.hips)[1],
    kneeY: avg(v(rig, m.lowLeg[0])[1], v(rig, m.lowLeg[1])[1]),
    ankleY: avg(v(rig, m.foot[0])[1], v(rig, m.foot[1])[1]),
    neckY: v(rig, m.neck ?? m.head)[1],
    headPivot: v(rig, m.head),
    headIndex: m.head,
    shoulderX: avg(Math.abs(v(rig, m.upperArm[0])[0]), Math.abs(v(rig, m.upperArm[1])[0])),
    elbowX: avg(Math.abs(v(rig, m.foreArm[0])[0]), Math.abs(v(rig, m.foreArm[1])[0])),
    wristX: avg(Math.abs(v(rig, m.hand[0] ?? m.foreArm[0])[0]), Math.abs(v(rig, m.hand[1] ?? m.foreArm[1])[0])),
  };
}

// ---- clothes ----------------------------------------------------------------------------------------------------------------------------

/** The part of the body a garment covers, as a box in the model's rest pose, and how far it stands off the skin (metres). */
export interface GarmentBox {
  yMin: number;
  yMax: number;
  /** The garment covers |x| up to this. */
  xMax: number;
  offset: number;
  /** The upper edge rises this much for every metre away from the middle line, which makes a neckline instead of a flat cut. 0 or missing = flat. */
  slope?: number;
}

export interface Garment {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  joints: Uint16Array;
  weights: Float32Array;
}

export type GarmentName = "top" | "bottom" | "shoes";

export interface Outfit {
  top?: GarmentBox;
  bottom?: GarmentBox;
  shoes?: GarmentBox;
}

/** Where each garment starts and ends on this body. */
export function outfitBoxes(top: TopName, bottom: BottomName, footwear: FootwearName, lm: Landmarks): Outfit {
  const u = lm.unit;
  const outfit: Outfit = {};
  if (top !== "none") {
    // a sleeveless top is cut a little outside the shoulder joint, so it reaches the armpit: cut inside it, the stock body's dark underwear shows
    // between the top and the arm
    const sleeve = top === "longsleeve" ? lm.wristX - 0.04 * u : top === "tank" ? lm.shoulderX + 0.015 * u : lm.shoulderX + 0.5 * (lm.elbowX - lm.shoulderX);
    // under a skirt or gown the bodice stops at the waist: the skirt covers the hips, so a bodice that goes lower only sticks out over it
    const covered = bottom === "skirt" || bottom === "gown";
    outfit.top = { yMin: covered ? lm.hipY + 0.03 * u : lm.hipY - 0.055 * u, yMax: lm.neckY - 0.035 * u, xMax: sleeve, offset: 0.014 * u, slope: 1.2 };
  }
  // a skirt or gown is not cut from the legs: body-skirt.ts builds it
  if (bottom === "trousers" || bottom === "shorts") {
    const cuff = bottom === "shorts" ? lm.kneeY + 0.13 * u : lm.ankleY + 0.012 * u;
    outfit.bottom = { yMin: cuff, yMax: lm.hipY + 0.075 * u, xMax: Infinity, offset: 0.011 * u };
  }
  if (footwear === "shoes") outfit.shoes = { yMin: -Infinity, yMax: lm.ankleY + 0.03 * u, xMax: Infinity, offset: 0.008 * u };
  return outfit;
}

interface Corner {
  /** On the model as modelled: what the garment's planes are tested against. */
  p: [number, number, number];
  /** On the shaped skin: where the garment goes. */
  q: [number, number, number];
  /** The shaped skin's normal. */
  n: [number, number, number];
  j: [number, number, number, number];
  w: [number, number, number, number];
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Sutherland–Hodgman against one plane: keeps what `inside(corner) >= 0`. New corners take the joints of the nearer old one. */
function clip(poly: Corner[], inside: (c: Corner) => number): Corner[] {
  const out: Corner[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i] as Corner;
    const b = poly[(i + 1) % poly.length] as Corner;
    const fa = inside(a);
    const fb = inside(b);
    if (fa >= 0) out.push(a);
    if ((fa >= 0) !== (fb >= 0)) {
      const t = fa / (fa - fb);
      const nx = lerp(a.n[0], b.n[0], t);
      const ny = lerp(a.n[1], b.n[1], t);
      const nz = lerp(a.n[2], b.n[2], t);
      const nl = Math.hypot(nx, ny, nz) || 1;
      const near = t < 0.5 ? a : b;
      out.push({
        p: [lerp(a.p[0], b.p[0], t), lerp(a.p[1], b.p[1], t), lerp(a.p[2], b.p[2], t)],
        q: [lerp(a.q[0], b.q[0], t), lerp(a.q[1], b.q[1], t), lerp(a.q[2], b.q[2], t)],
        n: [nx / nl, ny / nl, nz / nl],
        j: near.j,
        w: near.w,
      });
    }
  }
  return out;
}

/** The skin as shaped by body-tune.ts: where its vertices and their normals are now. */
export interface ShapedSurface {
  positions: ArrayLike<number>;
  normals: ArrayLike<number>;
}

/**
 * The part of the skin inside the box, clipped exactly at its planes and moved out along the normals. The box is tested against the
 * model's own positions (`geometry`) and the garment is emitted on the shaped skin (`shaped`), so it follows the person's proportions.
 * Undefined when nothing is inside.
 */
export function buildGarment(geometry: BodyGeometry, shaped: ShapedSurface, box: GarmentBox): Garment | undefined {
  const tris = geometry.indices.length / 3;
  const P: number[] = [];
  const N: number[] = [];
  const J: number[] = [];
  const W: number[] = [];
  const corner = (vi: number): Corner => ({
    p: [geometry.positions[vi * 3] as number, geometry.positions[vi * 3 + 1] as number, geometry.positions[vi * 3 + 2] as number],
    q: [shaped.positions[vi * 3] as number, shaped.positions[vi * 3 + 1] as number, shaped.positions[vi * 3 + 2] as number],
    n: [shaped.normals[vi * 3] as number, shaped.normals[vi * 3 + 1] as number, shaped.normals[vi * 3 + 2] as number],
    j: [geometry.joints[vi * 4] as number, geometry.joints[vi * 4 + 1] as number, geometry.joints[vi * 4 + 2] as number, geometry.joints[vi * 4 + 3] as number],
    w: [geometry.weights[vi * 4] as number, geometry.weights[vi * 4 + 1] as number, geometry.weights[vi * 4 + 2] as number, geometry.weights[vi * 4 + 3] as number],
  });
  // A neckline is two cuts, one for each side of the middle line (the upper edge rises away from it), so the shell is built per side.
  const sides: (1 | -1 | 0)[] = box.slope && box.slope > 0 ? [1, -1] : [0];
  const planeSets = sides.map((side) => {
    const planes: ((c: Corner) => number)[] = [];
    if (Number.isFinite(box.yMin)) planes.push((c) => c.p[1] - box.yMin);
    if (side === 0) {
      if (Number.isFinite(box.yMax)) planes.push((c) => box.yMax - c.p[1]);
    } else {
      planes.push((c) => c.p[0] * side);
      planes.push((c) => box.yMax + (box.slope as number) * side * c.p[0] - c.p[1]);
    }
    if (Number.isFinite(box.xMax)) {
      planes.push((c) => box.xMax - c.p[0]);
      planes.push((c) => c.p[0] + box.xMax);
    }
    return planes;
  });
  for (let t = 0; t < tris; t++) {
    for (const planes of planeSets) {
      let poly: Corner[] = [corner(geometry.indices[t * 3] as number), corner(geometry.indices[t * 3 + 1] as number), corner(geometry.indices[t * 3 + 2] as number)];
      for (const plane of planes) {
        poly = clip(poly, plane);
        if (poly.length < 3) break;
      }
      if (poly.length < 3) continue;
      for (let k = 1; k + 1 < poly.length; k++) {
        for (const c of [poly[0] as Corner, poly[k] as Corner, poly[k + 1] as Corner]) {
          P.push(c.q[0] + c.n[0] * box.offset, c.q[1] + c.n[1] * box.offset, c.q[2] + c.n[2] * box.offset);
          N.push(c.n[0], c.n[1], c.n[2]);
          J.push(c.j[0], c.j[1], c.j[2], c.j[3]);
          W.push(c.w[0], c.w[1], c.w[2], c.w[3]);
        }
      }
    }
  }
  if (P.length === 0) return undefined;
  const count = P.length / 3;
  const indices = new Uint32Array(count);
  for (let i = 0; i < count; i++) indices[i] = i;
  return { positions: Float32Array.from(P), normals: Float32Array.from(N), indices, joints: Uint16Array.from(J), weights: Float32Array.from(W) };
}
