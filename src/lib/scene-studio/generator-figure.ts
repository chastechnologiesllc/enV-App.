/**
 * The "figure" generator: a drawn person (a cartoon, or a stick figure in the line look) built on the very body of the 3D
 * character. The proportions (leg 0.25 + 0.26, arm 0.19 + 0.2, shoulders at 0.3, head at 0.37 above the hips ...) are the ones in
 * `buildCharacter` (babylon-builders.ts) and the joint angles come from the same `poseFor` clips (character-poses.ts), so a figure
 * that walks, runs, waves, talks, sits, swims or falls moves exactly like the 3D one and every platform computes the same angles.
 * `figure.test.ts` keeps the two sets of numbers from drifting apart.
 *
 * How it works: the skeleton is worked out in 3D (forward kinematics: each joint turns inside its parent, the same order Babylon
 * uses), turned to the chosen view (front, three-quarter or side) and flattened. Parts are drawn far to near, so a near arm covers
 * the body and a far one hides behind it. Eyes, nose, mouth and hair sit on a sphere (the head), so they turn with it, narrow in a
 * three-quarter view and disappear on the far side. The eyes blink, and the mouth moves when the figure talks. The feet are
 * planted on the ground line in every standing clip. Everything is a function of the time: no state, no random numbers that are
 * not derived from the scene seed.
 *
 * It draws the line look as a stick figure (no fills exist there, so a solid body would be a heap of overlapping outlines).
 * Pure; at most a few hundred shapes.
 */
import type { DrawOp } from "./generator-draw.ts";
import { CLIP_NAMES, poseFor, resolveClip } from "./character-poses.ts";
import type { Pose } from "./character-poses.ts";
import { clamp, easeOut, flagOf, numberOf, randomFor, shadeHex, textOf } from "./generator-kit.ts";
import type { Recipe } from "./generator-kit.ts";

export const FIGURE_CLIPS: readonly string[] = CLIP_NAMES;
export const FIGURE_VIEWS = ["auto", "front", "three-quarter", "side"] as const;
export const FIGURE_STYLES = ["cartoon", "stick"] as const;
export const FIGURE_HAIR = ["short", "long", "afro", "bun", "cap", "bald"] as const;
/** What a person wears below the waist besides trousers: a dress or a skirt takes the shirt's colour and shows bare legs (the `pants` colour). */
export const FIGURE_DRESS = ["none", "dress", "skirt"] as const;
export const FIGURE_MOUTHS = ["auto", "talking", "smile", "closed", "surprised"] as const;
export const FIGURE_FACING = ["right", "left"] as const;

// ---- the body (units of the character's height; copied from buildCharacter in babylon-builders.ts) ---------------------------------

export const BODY = {
  hips: 0.5, hipSide: 0.055, thigh: 0.25, shin: 0.26, foot: [-0.035, 0.085] as const, footHalfHeight: 0.02,
  shoulderSide: 0.125, shoulderUp: 0.3, arm: 0.19, forearm: 0.19, neck: 0.33, head: 0.37, headBottom: -0.02, headRadius: 0.07,
} as const;

/** The standing height (hips to the top of the head) for a head `scale` times the real head. */
export const figureHeight = (headScale: number): number => BODY.hips + BODY.head + BODY.headBottom + 2 * BODY.headRadius * headScale;

/** From the sole of a standing figure to the top of its head: the height the `scale` setting is a share of. */
export const standingHeight = (headScale: number): number => figureHeight(headScale) - (BODY.hips - BODY.thigh - BODY.shin) + BODY.footHalfHeight;

// ---- 3D forward kinematics -----------------------------------------------------------------------------------------------------------

export type V3 = readonly [number, number, number];
type Xf = (v: V3) => V3;

const rotX = (v: V3, a: number): V3 => [v[0], v[1] * Math.cos(a) - v[2] * Math.sin(a), v[1] * Math.sin(a) + v[2] * Math.cos(a)];
const rotY = (v: V3, a: number): V3 => [v[0] * Math.cos(a) + v[2] * Math.sin(a), v[1], -v[0] * Math.sin(a) + v[2] * Math.cos(a)];
const rotZ = (v: V3, a: number): V3 => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a), v[2]];
/** A joint: its own turns (z, then x, then y: Babylon's order), then its place in the parent. */
const joint = (parent: Xf, pos: V3, rx = 0, ry = 0, rz = 0): Xf => (v) => {
  const r = rotY(rotX(rotZ(v, rz), rx), ry);
  return parent([pos[0] + r[0], pos[1] + r[1], pos[2] + r[2]]);
};

export interface Limb { root: V3; mid: V3; end: V3 }
export interface Skeleton {
  hips: V3;
  waist: V3;
  neckBase: V3;
  /** [left, right]: left is the +X side, like the 3D character's. */
  legs: [Limb & { toe: V3; heel: V3 }, Limb & { toe: V3; heel: V3 }];
  arms: [Limb, Limb];
  head: Xf;
  headCentre: V3;
  headRadius: number;
}

/** The joint positions of the character at a pose, in the character's own space (faces +Z, +Y up, feet at y = 0 before planting). */
export function skeletonFor(p: Pose, headScale: number): Skeleton {
  const id: Xf = (v) => v;
  const body = joint(id, [0, p.bodyY, 0], p.bodyPitch);
  const hips = joint(body, [0, BODY.hips, 0]);
  const upper = joint(hips, [0, 0, 0], p.spinePitch);
  const sides = [1, -1] as const;
  const legs = sides.map((s, i) => {
    const hip = joint(hips, [BODY.hipSide * s, 0, 0], -(i === 0 ? p.hipL : p.hipR));
    const knee = joint(hip, [0, -BODY.thigh, 0], i === 0 ? p.kneeL : p.kneeR);
    return { root: hip([0, 0, 0]), mid: knee([0, 0, 0]), end: knee([0, -BODY.shin, 0]), toe: knee([0, -BODY.shin, BODY.foot[1]]), heel: knee([0, -BODY.shin, BODY.foot[0]]) };
  }) as Skeleton["legs"];
  const arms = sides.map((s, i) => {
    const shoulder = joint(upper, [BODY.shoulderSide * s, BODY.shoulderUp, 0], -(i === 0 ? p.shoulderL : p.shoulderR), 0, (i === 0 ? p.armOutL : p.armOutR) * s);
    const elbow = joint(shoulder, [0, -BODY.arm, 0], -(i === 0 ? p.elbowL : p.elbowR));
    return { root: shoulder([0, 0, 0]), mid: elbow([0, 0, 0]), end: elbow([0, -BODY.forearm, 0]) };
  }) as Skeleton["arms"];
  const head = joint(upper, [0, BODY.head, 0], p.headNod, p.headTurn);
  const radius = BODY.headRadius * headScale;
  return {
    hips: hips([0, 0, 0]), waist: upper([0, 0.02, 0]), neckBase: upper([0, BODY.neck, 0]), legs, arms, head,
    headCentre: head([0, BODY.headBottom + radius, 0]), headRadius: radius,
  };
}

/** How far to lift the whole figure so the lowest sole is on the ground (standing clips), or to centre it (swimming, falling). */
export function liftFor(clip: string, s: Skeleton, headScale: number): number {
  const feet = s.legs.flatMap((l) => [l.end, l.toe, l.heel]);
  if (clip !== "Swim" && clip !== "Fall") return -(Math.min(...feet.map((f) => f[1])) - BODY.footHalfHeight);
  const ys = [...feet, ...s.arms.map((a) => a.end), s.headCentre, s.hips].map((p) => p[1]);
  return 0.5 * figureHeight(headScale) - (Math.min(...ys) + Math.max(...ys)) / 2;
}

// ---- the look ---------------------------------------------------------------------------------------------------------------------------

const YAW: Record<string, number> = { Idle: 24, Talk: 24, Wave: 18, Walk: 80, Run: 84, Sit: 80, Swim: 90, Fall: 28 };
const VIEW_YAW: Record<string, number> = { front: 0, "three-quarter": 38, side: 90 };
const MOUTH_AUTO: Record<string, string> = { Talk: "talking", Fall: "surprised", Swim: "closed" };
const SHOE = "#2b2b30";
const MOUTH_INSIDE = "#5a1f1f";
const CHAIR = "#b8895a";
const CHAIR_DARK = "#8f6a43";

type P2 = readonly [number, number];
interface Part { order: number; depth: number; ops: (shade: number) => DrawOp[] }

/** The outline of a capsule (two circles joined by their outer tangents) as one polygon, so a limb has no line across it. */
export function capsule(ax: number, ay: number, bx: number, by: number, ra: number, rb: number): number[] {
  const dx = bx - ax;
  const dy = by - ay;
  const d = Math.hypot(dx, dy);
  const out: number[] = [];
  const arc = (cx: number, cy: number, r: number, from: number, to: number, n: number) => {
    for (let i = 0; i <= n; i++) {
      const a = from + ((to - from) * i) / n;
      out.push(cx + r * Math.cos(a), cy + r * Math.sin(a));
    }
  };
  if (d < 1e-6 || d <= Math.abs(ra - rb)) {
    const big = ra >= rb;
    arc(big ? ax : bx, big ? ay : by, Math.max(ra, rb), 0, 2 * Math.PI, 16);
    return out;
  }
  const th = Math.atan2(dy, dx);
  const phi = Math.acos((ra - rb) / d);
  arc(ax, ay, ra, th + phi, th + 2 * Math.PI - phi, 8);
  arc(bx, by, rb, th - phi, th + phi, 8);
  return out;
}

/** The corners of the smallest convex shape around the points (monotone chain). */
export function hull(points: readonly P2[]): number[] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts.flatMap((p) => [p[0], p[1]]);
  const cross = (o: P2, a: P2, b: P2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: P2[]) => {
    const h: P2[] = [];
    for (const p of list) {
      while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop();
      h.push(p);
    }
    h.pop();
    return h;
  };
  return [...half(pts), ...half([...pts].reverse())].flatMap((p) => [p[0], p[1]]);
}

const ellipseLoop = (cx: number, cy: number, rx: number, ry: number, n = 16): number[] => {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(cx + rx * Math.cos((2 * Math.PI * i) / n), cy + ry * Math.sin((2 * Math.PI * i) / n));
  return out;
};

/** 0 = eyes open, 1 = shut: a quick blink every few seconds, at a moment that depends on the scene seed. */
export function blinkAt(time: number, seed: number): number {
  const period = 3.4;
  const phase = (((time + randomFor(seed, "figure:blink")() * period) % period) + period) % period;
  return phase < 0.14 ? Math.sin((Math.PI * phase) / 0.14) : 0;
}

/** How open a talking mouth is, 0..1: syllables inside phrases, with a pause between phrases. */
export function talkAt(time: number): number {
  const phrase = 0.5 + 0.5 * Math.sin(2 * Math.PI * 0.45 * time);
  const gate = clamp((phrase - 0.15) / 0.25, 0, 1);
  return gate * Math.abs(Math.sin(Math.PI * 3.3 * time)) * 0.9;
}

export interface FigureLook {
  clip: string;
  time: number;
  headScale: number;
  yaw: number;
  facing: 1 | -1;
  style: "cartoon" | "stick";
  skin: string;
  hair: string;
  hairColor: string;
  shirt: string;
  pants: string;
  dress: string;
  mouth: string;
  blink: number;
  talk: number;
}

export interface FigureLayout {
  skeleton: Skeleton;
  lift: number;
  /** World point (character space) to the picture: [x, y, depth], a bigger depth being nearer the viewer. */
  project: (v: V3) => [number, number, number];
  scalePx: number;
  ground: number;
  centre: number;
}

/** How much of the body's turn the head turns back towards the viewer: a cartoon in profile still shows both eyes (a three-quarter face). */
export const HEAD_BACK = 0.45;

export function layoutFigure(look: FigureLook, width: number, height: number, scale: number, x: number): FigureLayout {
  const turn = -look.facing * ((look.yaw * Math.PI) / 180);
  const pose = poseFor(look.clip, look.time);
  pose.headTurn -= HEAD_BACK * turn;
  const skeleton = skeletonFor(pose, look.headScale);
  const lift = liftFor(look.clip, skeleton, look.headScale);
  const scalePx = (height * scale) / standingHeight(look.headScale);
  const ground = height * 0.5 + (height * scale) / 2;
  const middle = (): number => {
    // swimming and falling figures are centred across the picture by their whole reach, not by the feet
    if (look.clip !== "Swim" && look.clip !== "Fall") return 0;
    const xs = [skeleton.hips, skeleton.headCentre, ...skeleton.arms.map((a) => a.end), ...skeleton.legs.flatMap((l) => [l.end, l.toe])].map((v) => -rotY(v, turn)[0] * scalePx);
    return -(Math.min(...xs) + Math.max(...xs)) / 2;
  };
  const centre = width * x + middle();
  const project = (v: V3): [number, number, number] => {
    const r = rotY(v, turn);
    return [centre - r[0] * scalePx, ground - (r[1] + lift) * scalePx, r[2]];
  };
  return { skeleton, lift, project, scalePx, ground, centre };
}

export const figure: Recipe = (params, c, progress) => {
  const e = easeOut(progress);
  const clip = resolveClip(textOf(params, "clip", "Idle"));
  const viewName = textOf(params, "view", "auto");
  const yaw = viewName === "auto" ? (YAW[clip] ?? 24) : (VIEW_YAW[viewName] ?? 24);
  const mouthName = textOf(params, "mouth", "auto");
  const style: "cartoon" | "stick" = c.outlineOnly === true || textOf(params, "style", "cartoon") === "stick" ? "stick" : "cartoon";
  const look: FigureLook = {
    clip, time: Math.max(0, c.time) * numberOf(params, "speed", 1), yaw, facing: textOf(params, "facing", "right") === "left" ? -1 : 1, style,
    headScale: clamp(numberOf(params, "head", 1.4), 1, 2),
    skin: textOf(params, "skin", "#e0b48f"), hair: textOf(params, "hair", "short"), hairColor: textOf(params, "hairColor", "#2b2118"),
    shirt: textOf(params, "shirt", "#3f7fd9"), pants: textOf(params, "pants", "#37474f"), dress: textOf(params, "dress", "none"),
    mouth: mouthName === "auto" ? (MOUTH_AUTO[clip] ?? "smile") : mouthName,
    blink: blinkAt(c.time, c.seed), talk: talkAt(c.time),
  };
  const lay = layoutFigure(look, c.width, c.height, clamp(numberOf(params, "scale", 0.7), 0.2, 1), clamp(numberOf(params, "x", 0.5), 0, 1));
  const S = lay.skeleton;
  const sp = lay.scalePx;
  const lw = c.line;
  const ink = c.ink;
  const stick = style === "stick";
  const ops: DrawOp[] = [];
  const add = (op: DrawOp) => ops.push({ ...op, alpha: (op.alpha ?? 1) * e } as DrawOp);
  const at = (v: V3) => lay.project(v);
  const xy = (v: V3): P2 => {
    const p = at(v);
    return [p[0], p[1]];
  };

  // ---- the ground under the feet
  if (flagOf(params, "ground", true)) {
    const gx = at([S.hips[0], 0, S.hips[2]])[0];
    if (stick) add({ op: "path", points: [gx - 0.3 * sp, lay.ground, gx + 0.3 * sp, lay.ground], stroke: ink, width: lw * 0.8, alpha: 0.5 });
    else add({ op: "ellipse", cx: gx, cy: lay.ground, rx: 0.22 * sp, ry: 0.035 * sp, fill: ink, alpha: 0.13 });
  }

  // ---- a chair under a sitting person
  if (clip === "Sit" && flagOf(params, "chair", true)) {
    const seatTop = S.hips[1] - 0.055;
    const floor = -lay.lift;
    if (stick) {
      const seg = (a: V3, b: V3) => add({ op: "path", points: [...xy(a), ...xy(b)], stroke: ink, width: lw * 1.4 });
      seg([0, seatTop, -0.16], [0, seatTop, 0.3]);
      seg([0, seatTop, -0.16], [0, seatTop + 0.42, -0.16]);
      seg([0, seatTop, -0.16], [0, floor, -0.16]);
      seg([0, seatTop, 0.3], [0, floor, 0.3]);
    } else {
      const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): number[] =>
        hull([x0, x1].flatMap((x) => [y0, y1].flatMap((y) => [z0, z1].map((z) => xy([x, y, z])))));
      const piece = (points: number[], fill: string) => add({ op: "path", points, closed: true, fill, stroke: ink, width: lw });
      for (const [x, z] of [[-0.12, -0.15], [0.12, -0.15], [-0.12, 0.28], [0.12, 0.28]]) piece(box(x - 0.014, x + 0.014, floor, seatTop - 0.03, z - 0.014, z + 0.014), CHAIR_DARK);
      piece(box(-0.14, 0.14, seatTop, seatTop + 0.42, -0.17, -0.14), CHAIR_DARK);
      piece(box(-0.14, 0.14, seatTop - 0.03, seatTop, -0.17, 0.3), CHAIR);
    }
  }

  // ---- the head's own space: a point on the sphere of the head, and flat patches (eyes, mouth) on it
  const R = S.headRadius;
  const headLocal = (u: number, v: number, w: number): V3 => [u * R, BODY.headBottom + R + v * R, w * R];
  const centre = at(S.headCentre);
  const onHead = (u: number, v: number, beyond = 0) => {
    const p = at(S.head(headLocal(u, v, Math.sqrt(Math.max(0, 1 - u * u - v * v)) + beyond)));
    return { x: p[0], y: p[1], nz: (p[2] - centre[2]) / R };
  };
  const patch = (u0: number, v0: number, ru: number, rv: number, n = 14): number[] => {
    const w0 = Math.sqrt(Math.max(0, 1 - u0 * u0 - v0 * v0));
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = (2 * Math.PI * i) / n;
      out.push(...xy(S.head(headLocal(u0 + ru * Math.cos(a), v0 + rv * Math.sin(a), w0))));
    }
    return out;
  };
  /** One point on the head's surface, as a place in the picture. */
  const spot = (u: number, v: number): P2 => xy(S.head(headLocal(u, v, Math.sqrt(Math.max(0, 1 - u * u - v * v)))));
  const line = (u1: number, v1: number, u2: number, v2: number): number[] => [...spot(u1, v1), ...spot(u2, v2)];
  /** The outline of the part of a (slightly larger) head sphere where `keep(u, v, w)` is true, from every direction. */
  const shell = (grow: number, keep: (u: number, v: number, w: number) => boolean): number[] => {
    const pts: P2[] = [];
    for (let i = 0; i <= 16; i++) {
      for (let j = 0; j < 32; j++) {
        const polar = (Math.PI * i) / 16;
        const az = (2 * Math.PI * j) / 32;
        const u = Math.sin(polar) * Math.cos(az);
        const w = Math.sin(polar) * Math.sin(az);
        const v = Math.cos(polar);
        if (keep(u, v, w)) pts.push(xy(S.head(headLocal(u * grow, v * grow, w * grow))));
      }
    }
    return hull(pts);
  };
  const ball = (u: number, v: number, w: number, radius: number): number[] => {
    const p = xy(S.head(headLocal(u, v, w)));
    return ellipseLoop(p[0], p[1], radius * R * sp, radius * R * sp, 20);
  };

  // ---- the body, part by part
  const torsoDepth = (at(S.waist)[2] + at(S.neckBase)[2]) / 2;
  const tone = (hex: string, depth: number) => (depth < torsoDepth - 0.015 ? shadeHex(hex, -0.14) : hex);
  const radius = (units: number) => units * sp;
  const parts: { order: number; depth: number; ops: DrawOp[] }[] = [];
  const solid = (order: number, depth: number, segments: { poly: number[]; fill: string }[]) => {
    parts.push({
      order, depth,
      ops: [
        ...segments.map((s): DrawOp => ({ op: "path", points: s.poly, closed: true, fill: ink, stroke: ink, width: lw * 2 })),
        ...segments.map((s): DrawOp => ({ op: "path", points: s.poly, closed: true, fill: s.fill })),
      ],
    });
  };
  const bars = (order: number, depth: number, lines: { points: number[]; width: number }[]) => parts.push({ order, depth, ops: lines.map((l): DrawOp => ({ op: "path", points: l.points, stroke: ink, width: l.width })) });
  const mean = (vs: readonly V3[]) => vs.reduce((a, v) => a + at(v)[2], 0) / vs.length;

  if (stick) {
    const lines = [
      { points: [...xy(S.waist), ...xy(S.neckBase)], width: lw * 1.8 },
      { points: [...xy(S.arms[0].root), ...xy(S.arms[1].root)], width: lw * 1.8 },
    ];
    bars(0, torsoDepth, lines);
    for (const leg of S.legs) bars(1, mean([leg.root, leg.mid, leg.end]), [{ points: [...xy(S.hips), ...xy(leg.mid), ...xy(leg.end)], width: lw * 1.8 }, { points: [...xy(leg.heel), ...xy(leg.toe)], width: lw * 1.8 }]);
    for (const arm of S.arms) {
      const hand = xy(arm.end);
      bars(2, mean([arm.root, arm.mid, arm.end]), [{ points: [...xy(arm.root), ...xy(arm.mid), ...xy(arm.end)], width: lw * 1.8 }, { points: ellipseLoop(hand[0], hand[1], radius(0.022), radius(0.022), 10).concat(hand[0] + radius(0.022), hand[1]), width: lw * 1.2 }]);
    }
  } else {
    const turn = (look.yaw * Math.PI) / 180;
    const half = (w: number) => Math.hypot(w * Math.cos(turn), 0.06 * Math.sin(turn)) * sp;
    const a = xy(S.waist);
    const b = xy(S.neckBase);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const d: P2 = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const n: P2 = [-d[1], d[0]];
    const levels = [[-0.06, 0.075], [0, 0.088], [0.3, 0.097], [0.6, 0.106], [0.86, 0.108], [0.95, 0.092], [1, 0.066]] as const;
    const side = (sign: number) => levels.map(([t, w]) => [a[0] + (b[0] - a[0]) * t + n[0] * half(w) * sign, a[1] + (b[1] - a[1]) * t + n[1] * half(w) * sign] as P2);
    const torso = [...side(1), ...side(-1).reverse()].flatMap((p) => [p[0], p[1]]);
    const hipL = xy(S.legs[0].root);
    const hipR = xy(S.legs[1].root);
    // in a dress or skirt the legs are bare; the skirt is the pants colour, a dress the shirt colour
    const legColour = look.dress === "none" ? look.pants : look.skin;
    const skirtColour = look.dress === "skirt" ? look.pants : look.shirt;
    solid(0, torsoDepth, [{ poly: capsule(hipL[0], hipL[1], hipR[0], hipR[1], radius(0.052), radius(0.052)), fill: legColour }]);
    solid(2, torsoDepth, [{ poly: torso, fill: look.shirt }]);
    const neck0 = xy(S.neckBase);
    const neck1 = xy(S.head([0, BODY.headBottom + 0.01, 0]));
    solid(3, torsoDepth + 0.001, [{ poly: capsule(neck0[0], neck0[1], neck1[0], neck1[1], radius(0.03), radius(0.03)), fill: look.skin }]);
    for (const leg of S.legs) {
      const depth = mean([leg.root, leg.mid, leg.end, leg.toe]);
      const [r0, m0, e0, h0, t0] = [xy(leg.root), xy(leg.mid), xy(leg.end), xy(leg.heel), xy(leg.toe)];
      solid(1, depth, [
        { poly: capsule(r0[0], r0[1], m0[0], m0[1], radius(0.047), radius(0.04)), fill: tone(legColour, depth) },
        { poly: capsule(m0[0], m0[1], e0[0], e0[1], radius(0.04), radius(0.032)), fill: tone(legColour, depth) },
        { poly: capsule(h0[0], h0[1], t0[0], t0[1], radius(0.02), radius(0.02)), fill: SHOE },
      ]);
    }
    if (look.dress === "dress" || look.dress === "skirt") {
      // a flared skirt from the waist to the knee (a dress: to the shin), drawn over the tops of the legs but behind the arms
      const waistC = xy(S.waist);
      const hemFrom = (leg: (typeof S.legs)[number]): P2 => {
        const k = look.dress === "dress" ? 0.3 : 0;
        const m = xy(leg.mid);
        const e = xy(leg.end);
        return [m[0] + (e[0] - m[0]) * k, m[1] + (e[1] - m[1]) * k];
      };
      const [h0, h1] = [hemFrom(S.legs[0]), hemFrom(S.legs[1])];
      const hemC: P2 = [(h0[0] + h1[0]) / 2, (h0[1] + h1[1]) / 2];
      const topHalf = half(0.092);
      const hemHalf = Math.max(Math.abs(h0[0] - h1[0]) / 2 + radius(0.07), half(0.092) * 1.9);
      const sag = radius(0.012);
      const skirt: number[] = [
        waistC[0] - topHalf, waistC[1],
        waistC[0] - topHalf * 1.15, waistC[1] + (hemC[1] - waistC[1]) * 0.35,
        hemC[0] - hemHalf, hemC[1],
        hemC[0] - hemHalf * 0.5, hemC[1] + sag,
        hemC[0], hemC[1] + sag * 1.3,
        hemC[0] + hemHalf * 0.5, hemC[1] + sag,
        hemC[0] + hemHalf, hemC[1],
        waistC[0] + topHalf * 1.15, waistC[1] + (hemC[1] - waistC[1]) * 0.35,
        waistC[0] + topHalf, waistC[1],
      ];
      const legDepth = Math.max(...S.legs.map((leg) => mean([leg.root, leg.mid, leg.end, leg.toe])));
      solid(1, legDepth + 0.01, [{ poly: skirt, fill: skirtColour }]);
    }
    for (const arm of S.arms) {
      const depth = mean([arm.root, arm.mid, arm.end]);
      const [r0, m0, e0] = [xy(arm.root), xy(arm.mid), xy(arm.end)];
      solid(4, depth, [
        { poly: capsule(r0[0], r0[1], m0[0], m0[1], radius(0.034), radius(0.03)), fill: tone(look.shirt, depth) },
        { poly: capsule(m0[0], m0[1], e0[0], e0[1], radius(0.03), radius(0.026)), fill: tone(look.skin, depth) },
        { poly: ellipseLoop(e0[0], e0[1], radius(0.03), radius(0.03), 16), fill: tone(look.skin, depth) },
      ]);
    }
  }
  parts.sort((p, q) => Math.round(p.depth / 0.01) - Math.round(q.depth / 0.01) || p.order - q.order);
  const bodyStart = ops.length;
  for (const part of parts) for (const op of part.ops) add(op);

  // ---- the head, drawn over everything else: hair behind, the face, hair in front, a cap
  const hairOutline = { stroke: ink, width: lw };
  const behind: DrawOp[] = [];
  const front: DrawOp[] = [];
  const hairLine = (base: number, k: number, grow = 1.06): DrawOp => ({ op: "path", points: shell(grow, (_u, v, w) => v >= base + k * w), closed: true, fill: look.hairColor, ...hairOutline });
  if (look.hair === "long") {
    const pts: P2[] = [[-1.05, 0.2, -0.2], [1.05, 0.2, -0.2], [-1, -1.9, -0.45], [1, -1.9, -0.45], [0, -2.1, -0.5], [0, 0.9, -0.9]].map(([u, v, w]) => xy(S.head(headLocal(u, v, w))));
    behind.push({ op: "path", points: hull(pts), closed: true, fill: look.hairColor, ...hairOutline });
    front.push(hairLine(0.42, 0.26));
  } else if (look.hair === "afro") {
    const p = xy(S.head(headLocal(0, 0.2, -0.15)));
    behind.push({ op: "ellipse", cx: p[0], cy: p[1], rx: 1.45 * R * sp, ry: 1.45 * R * sp, fill: look.hairColor, ...hairOutline });
    front.push(hairLine(0.5, 0.2));
  } else if (look.hair === "bun") {
    behind.push({ op: "path", points: ball(0, 1.2, -0.35, 0.38), closed: true, fill: look.hairColor, ...hairOutline });
    front.push(hairLine(0.42, 0.26));
  } else if (look.hair === "short" && !stick) {
    front.push(hairLine(0.42, 0.26));
  }
  const headBase = (): DrawOp => ({ op: "ellipse", cx: centre[0], cy: centre[1], rx: R * sp, ry: R * sp * 1.04, fill: look.skin, stroke: ink, width: stick ? lw * 1.8 : lw });
  // long hair hangs behind the shoulders, so it goes under the body; the other hair is only ever around the head
  if (look.hair === "long") ops.splice(bodyStart, 0, ...behind.map((op) => ({ ...op, alpha: (op.alpha ?? 1) * e }) as DrawOp));
  else for (const op of behind) add(op);
  add(headBase());

  const face = (): void => {
    const eyeOpen = 1 - 0.92 * look.blink;
    for (const side of [1, -1]) {
      const u = 0.36 * side;
      const p = onHead(u, 0.14);
      if (p.nz < 0.05) continue;
      if (stick) {
        const h = 0.2 * R * sp * eyeOpen + 0.5;
        add({ op: "path", points: [p.x, p.y - h / 2, p.x, p.y + h / 2], stroke: ink, width: 0.17 * R * sp });
      } else {
        add({ op: "path", points: patch(u, 0.14, 0.17, Math.max(0.03, 0.21 * eyeOpen)), closed: true, fill: "#ffffff", stroke: ink, width: lw * 0.7 });
        if (eyeOpen > 0.3) add({ op: "path", points: patch(u, 0.14, 0.085, 0.105 * eyeOpen), closed: true, fill: "#1b1b1b" });
        add({ op: "path", points: line(u - 0.17, 0.4 - 0.03 * side, u + 0.17, 0.4 + 0.03 * side), stroke: look.hairColor, width: lw * 1.3 });
      }
    }
    const tip = onHead(0, -0.08, 0.13);
    if (!stick && tip.nz > 0) add({ op: "path", points: ellipseLoop(tip.x, tip.y, 0.09 * R * sp, 0.07 * R * sp, 10), closed: true, fill: shadeHex(look.skin, -0.14) });
    const m = onHead(0, -0.42);
    if (m.nz < -0.1) return;
    const wd = lw * (stick ? 1.4 : 1);
    if (look.mouth === "talking") add({ op: "path", points: patch(0, -0.42, 0.26, 0.05 + 0.17 * look.talk), closed: true, fill: MOUTH_INSIDE, stroke: ink, width: wd });
    else if (look.mouth === "surprised") add({ op: "path", points: patch(0, -0.45, 0.1, 0.14), closed: true, fill: MOUTH_INSIDE, stroke: ink, width: wd });
    else if (look.mouth === "closed") add({ op: "path", points: line(-0.18, -0.42, 0.18, -0.42), stroke: ink, width: wd });
    else {
      const pts: number[] = [];
      for (let i = 0; i <= 8; i++) {
        const u = -0.28 + (0.56 * i) / 8;
        pts.push(...spot(u, -0.34 - 0.12 * (1 - (u / 0.28) ** 2)));
      }
      add({ op: "path", points: pts, stroke: ink, width: wd });
    }
  };
  face();
  for (const op of front) add(op);
  if (look.hair === "cap") {
    const dome = shell(1.12, (_u, v, w) => v >= 0.05 + 0.3 * w);
    add({ op: "path", points: dome, closed: true, fill: shadeHex(look.shirt, -0.05), ...hairOutline });
    const brim = ([[-0.75, 0.08, 0.95], [0.75, 0.08, 0.95], [0.62, -0.02, 1.7], [-0.62, -0.02, 1.7]] as const).flatMap(([u, v, w]) => xy(S.head(headLocal(u, v, w))));
    add({ op: "path", points: brim, closed: true, fill: shadeHex(look.shirt, -0.3), ...hairOutline });
  }
  return { ops, notes: [] };
};
