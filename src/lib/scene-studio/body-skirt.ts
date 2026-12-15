/**
 * A skirt or a gown for a tuned body, built from the body itself rather than from a modelled garment: rings that start at the waist,
 * hug the body where it is wide (the hips) and flare to a hem, each ring an ellipse that is never narrower than the skin at that
 * height. Because the rings are measured on the tuned skin, a gown fits a broad chest, wide hips or long legs without a pattern per
 * body, and it grows with a giant exactly as the body does.
 *
 * The skirt is skinned to the pelvis and, a little, to the thighs: stepping swings the skirt but does not split it like trousers.
 * Positions are made for the same vertex buffer space as the body (see body-tune.ts: the skinned rest pose is the buffer plus each
 * joint's shift), so it stands exactly where it was built. Pure and deterministic.
 */
import type { Garment, BodyRig } from "./body-garments.ts";
import type { V3 } from "./body-tune.ts";

export type SkirtKind = "skirt" | "gown";

export interface SkirtBody {
  /** The skeleton's joints as the tuned body stands (`TunedSkeleton.worldPosition`). */
  worldPosition: readonly V3[];
  /** How far each joint moved from the model's rest pose (`TunedSkeleton.delta`). */
  delta: readonly V3[];
  /** The tuned skin as it stands: `ShapedBody.final`. */
  skin: ArrayLike<number>;
}

export interface SkirtOptions {
  /** Points around each ring. */
  segments?: number;
  /** Rows from the waist to the hem. */
  rows?: number;
  /** How much wider than the waist the hem is, as a multiple (defaults: 1.5 for a skirt, 2.1 for a gown). */
  flare?: number;
}

const smooth = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** The widest the skin is, left to right and front to back, in a thin slab at `y`. */
export function envelopeAt(skin: ArrayLike<number>, y: number, slab: number): { cx: number; cz: number; a: number; b: number } | undefined {
  let xMin = Infinity, xMax = -Infinity, zMin = Infinity, zMax = -Infinity;
  for (let i = 0; i < skin.length; i += 3) {
    if (Math.abs((skin[i + 1] as number) - y) > slab) continue;
    const x = skin[i] as number;
    const z = skin[i + 2] as number;
    if (x < xMin) xMin = x;
    if (x > xMax) xMax = x;
    if (z < zMin) zMin = z;
    if (z > zMax) zMax = z;
  }
  if (!(xMax > xMin)) return undefined;
  return { cx: (xMin + xMax) / 2, cz: (zMin + zMax) / 2, a: (xMax - xMin) / 2, b: (zMax - zMin) / 2 };
}

/**
 * @param rig   which bones are the pelvis and thighs
 * @param body  the tuned body
 * @param unit  metres per stock metre (the tuned body's height over 1.81), which scales every clearance
 */
export function buildSkirt(rig: BodyRig, body: SkirtBody, kind: SkirtKind, unit: number, options: SkirtOptions = {}): Garment | undefined {
  const S = Math.max(8, Math.floor(options.segments ?? 28));
  const M = Math.max(3, Math.floor(options.rows ?? 12));
  const m = rig.map;
  const W = body.worldPosition;
  const hips = W[m.hips] as V3;
  const kneeY = ((W[m.lowLeg[0]] as V3)[1] + (W[m.lowLeg[1]] as V3)[1]) / 2;
  let soleY = Infinity;
  for (let i = 1; i < body.skin.length; i += 3) soleY = Math.min(soleY, body.skin[i] as number);
  const yTop = hips[1] + 0.06 * unit;
  const yHem = kind === "gown" ? soleY + 0.03 * unit : kneeY + 0.03 * unit;
  if (!(yTop > yHem + 0.1 * unit)) return undefined;
  const slab = Math.max(0.012, 0.025 * unit);

  const top = envelopeAt(body.skin, yTop, slab);
  if (!top) return undefined;
  const flare = options.flare ?? (kind === "gown" ? 2.1 : 1.5);
  const hemA = Math.max(top.a * flare, (envelopeAt(body.skin, yHem + 0.05 * unit, slab)?.a ?? top.a) + 0.08 * unit);
  const hemB = Math.max(top.b * (1 + (flare - 1) * 0.8), (envelopeAt(body.skin, yHem + 0.05 * unit, slab)?.b ?? top.b) + 0.06 * unit);

  // The model is skinned in a pose with its arms away from the body, but a person stands with the arms hanging at the sides, so the hands
  // end up at the width of the shoulders. A skirt measured on the skin alone is narrower than that and the hands would poke through its
  // surface in jagged patches: keep it wide enough (here and, below, deep enough) that the hands hang inside the fabric from just below the waist.
  const armX = (Math.abs((W[m.upperArm[0]] as V3)[0] - ((W[m.hips] as V3)[0])) + Math.abs((W[m.upperArm[1]] as V3)[0] - ((W[m.hips] as V3)[0]))) / 2;
  const handClear = armX + 0.09 * unit;

  const rows = M + 1;
  const P = new Float32Array(rows * S * 3);
  const J = new Uint16Array(rows * S * 4);
  const Wt = new Float32Array(rows * S * 4);
  const thighL = m.upLeg[0];
  const thighR = m.upLeg[1];
  const shift = (idx: number): V3 => (body.delta[idx] ?? [0, 0, 0]) as V3;
  for (let r = 0; r < rows; r++) {
    const t = r / M;
    const y = yTop + (yHem - yTop) * t;
    const env = envelopeAt(body.skin, y, slab) ?? top;
    const clearance = (0.010 + 0.025 * smooth(0, 0.25, t)) * unit;
    const ease = Math.pow(t, kind === "gown" ? 1.25 : 1.1);
    const a = Math.max(top.a + (hemA - top.a) * ease, env.a + clearance, handClear * smooth(0, 0.14, t));
    // hands hang in front of the thighs as well as beside them: make room for them front and back too, easing away below the hips
    const room = 0.06 * unit * smooth(0, 0.08, t) * (1 - smooth(0.2, 0.55, t));
    const b = Math.max(top.b + (hemB - top.b) * ease, env.b + clearance + room);
    const cx = top.cx + (env.cx - top.cx) * 0.5;
    const cz = top.cz + (env.cz - top.cz) * 0.5 + (hemB - top.b) * 0.0;
    const thigh = Math.min(0.5, 0.55 * Math.pow(t, 0.8)) * (kind === "gown" ? 0.8 : 1);
    for (let k = 0; k < S; k++) {
      const theta = (2 * Math.PI * k) / S;
      const x = cx + a * Math.cos(theta);
      const z = cz + b * Math.sin(theta);
      const side = smooth(-1, 1, (x - cx) / (0.35 * top.a)); // 1 on the character's left (+X)
      const wl = thigh * side;
      const wr = thigh * (1 - side);
      const wh = 1 - wl - wr;
      const v = r * S + k;
      const dx = wh * shift(m.hips)[0] + wl * shift(thighL)[0] + wr * shift(thighR)[0];
      const dy = wh * shift(m.hips)[1] + wl * shift(thighL)[1] + wr * shift(thighR)[1];
      const dz = wh * shift(m.hips)[2] + wl * shift(thighL)[2] + wr * shift(thighR)[2];
      P[v * 3] = x - dx; P[v * 3 + 1] = y - dy; P[v * 3 + 2] = z - dz;
      J[v * 4] = m.hips; J[v * 4 + 1] = thighL; J[v * 4 + 2] = thighR; J[v * 4 + 3] = 0;
      Wt[v * 4] = wh; Wt[v * 4 + 1] = wl; Wt[v * 4 + 2] = wr; Wt[v * 4 + 3] = 0;
    }
  }

  const indices = new Uint32Array(M * S * 6);
  let n = 0;
  for (let r = 0; r < M; r++) {
    for (let k = 0; k < S; k++) {
      const a = r * S + k;
      const b = r * S + ((k + 1) % S);
      const c = (r + 1) * S + k;
      const d = (r + 1) * S + ((k + 1) % S);
      indices[n++] = a; indices[n++] = c; indices[n++] = b;
      indices[n++] = b; indices[n++] = c; indices[n++] = d;
    }
  }
  // smooth normals: the average of the faces round each point (the skirt is a tube, so they wrap)
  const N = new Float32Array(P.length);
  for (let f = 0; f < indices.length; f += 3) {
    const i0 = indices[f] as number, i1 = indices[f + 1] as number, i2 = indices[f + 2] as number;
    const ux = (P[i1 * 3] as number) - (P[i0 * 3] as number), uy = (P[i1 * 3 + 1] as number) - (P[i0 * 3 + 1] as number), uz = (P[i1 * 3 + 2] as number) - (P[i0 * 3 + 2] as number);
    const vx = (P[i2 * 3] as number) - (P[i0 * 3] as number), vy = (P[i2 * 3 + 1] as number) - (P[i0 * 3 + 1] as number), vz = (P[i2 * 3 + 2] as number) - (P[i0 * 3 + 2] as number);
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const i of [i0, i1, i2]) { N[i * 3] += nx; N[i * 3 + 1] += ny; N[i * 3 + 2] += nz; }
  }
  // the winding above faces inwards for this ring order, so flip to point out of the skirt
  for (let i = 0; i < N.length; i += 3) {
    const l = Math.hypot(N[i] as number, N[i + 1] as number, N[i + 2] as number) || 1;
    N[i] = -(N[i] as number) / l; N[i + 1] = -(N[i + 1] as number) / l; N[i + 2] = -(N[i + 2] as number) / l;
  }
  return { positions: P, normals: N, indices, joints: J, weights: Wt };
}
