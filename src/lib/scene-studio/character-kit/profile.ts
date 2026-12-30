/**
 * Side-on arms and legs. The master drawing is a front view, so seen from the side it could not stride: it marched on the
 * spot. These limbs are built from joints instead. Walking and running keep the standing foot on one spot of the ground while
 * the body passes over it, and when the caller says how far the person has travelled, the steps are tied to that distance.
 */
import type { MasterItem } from "./master-anime.ts";

type P = [number, number];
const INK = "#2a1720";

/** One cycle is two steps. `stance` is the share of it each foot spends on the ground; lengths are in leg lengths. */
export const GAITS = {
  walk: { stance: 0.62, stride: 1.45, clearance: 0.12, rate: 0.95, swing: 24, lean: 3 },
  run: { stance: 0.34, stride: 2.3, clearance: 0.4, rate: 1.6, swing: 46, lean: 11 },
} as const;
export type GaitName = keyof typeof GAITS;

const frac = (v: number) => v - Math.floor(v);
const mixN = (a: number, b: number, t: number) => a + (b - a) * t;
const ramp = (v: number) => Math.max(0, Math.min(1, v));

export interface Foot {
  /** Ahead of the hip (negative: behind), and above the ground, in drawing units. */
  x: number;
  up: number;
  /** Toe up is positive, in degrees. */
  pitch: number;
  planted: boolean;
}

/** Where one foot is at `u` (0..1) of its own cycle, for a leg `leg` units long. */
export function footAt(gait: GaitName, u: number, leg: number): Foot {
  const g = GAITS[gait];
  const stride = g.stride * leg,
    reach = (g.stance * stride) / 2;
  if (u < g.stance) {
    // planted: it moves back under the body exactly as fast as the body moves forward
    const strike = gait === "walk" ? 14 * ramp(1 - u / 0.1) : 0;
    const off = ramp((u - (g.stance - 0.14)) / 0.14);
    return { x: reach - stride * u, up: 0.07 * leg * off * off, pitch: strike - 28 * off, planted: true };
  }
  const s = (u - g.stance) / (1 - g.stance);
  const ease = (1 - Math.cos(Math.PI * s)) / 2;
  return {
    x: -reach + 2 * reach * ease,
    up: 0.07 * leg * (1 - ramp(s * 2.5)) + g.clearance * leg * Math.sin(Math.PI * s),
    pitch: mixN(-32, gait === "walk" ? 14 : 4, ease),
    planted: false,
  };
}

/** How high the hips ride: lowest when both feet share the weight walking, or mid-stance running. */
export function hipHeight(gait: GaitName, phase: number, leg: number): number {
  const wave = gait === "walk" ? phase - 0.06 : phase - 0.43;
  const wanted =
    gait === "walk"
      ? 0.985 - (0.108 * (1 + Math.cos(4 * Math.PI * wave))) / 2
      : 0.89 + 0.045 * Math.cos(4 * Math.PI * wave);
  let height = wanted * leg;
  // never so high that a planted foot could not reach the ground
  for (const offset of [0, 0.5]) {
    const foot = footAt(gait, frac(phase + offset), leg);
    if (foot.planted)
      height = Math.min(height, Math.sqrt(Math.max(0, (0.997 * leg) ** 2 - foot.x ** 2)) + foot.up);
  }
  return height;
}

/** Two-bone reach: the knee sits ahead of the line from hip to ankle. */
export function kneeFor(hip: P, ankle: P, thigh: number, shin: number): P {
  const dx = ankle[0] - hip[0],
    dy = ankle[1] - hip[1];
  const d = Math.max(Math.abs(thigh - shin) + 0.01, Math.min(thigh + shin - 0.01, Math.hypot(dx, dy)));
  const along = Math.atan2(dx, dy);
  const bend = Math.acos(Math.max(-1, Math.min(1, (thigh * thigh + d * d - shin * shin) / (2 * thigh * d))));
  return [hip[0] + thigh * Math.sin(along + bend), hip[1] + thigh * Math.cos(along + bend)];
}

const num = (p: P) => `${Math.round(p[0] * 10) / 10},${Math.round(p[1] * 10) / 10}`;

/** A rounded, tapered bone from `a` (radius r1) to `b` (radius r2). */
export function bone(a: P, r1: number, b: P, r2: number): string {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const d: P = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  const n: P = [-d[1], d[0]];
  const at = (c: P, across: number, along: number): P => [
    c[0] + n[0] * across + d[0] * along,
    c[1] + n[1] * across + d[1] * along,
  ];
  return [
    "M", num(at(a, r1, 0)),
    "L", num(at(b, r2, 0)),
    "C", num(at(b, r2, r2 * 1.33)), num(at(b, -r2, r2 * 1.33)), num(at(b, -r2, 0)),
    "L", num(at(a, -r1, 0)),
    "C", num(at(a, -r1, -r1 * 1.33)), num(at(a, r1, -r1 * 1.33)), num(at(a, r1, 0)),
    "Z",
  ].join(" ");
}

export interface LimbInput {
  /** Heights of the joints in the reshaped drawing, standing. */
  hipY: number;
  kneeY: number;
  ankleY: number;
  groundY: number;
  shoulderY: number;
  elbowY: number;
  wristY: number;
  /** Width stretches of the body at the thigh and the shoulder. */
  legWide: number;
  armWide: number;
  muscle: number;
  /** Which gait moves the legs, how far through its cycle, and how much (0 stands still). */
  gait: GaitName;
  phase: number;
  strength: number;
  /** Arms follow the legs (walking, running, standing about); otherwise they make the action's gesture. */
  swingArms: boolean;
  action: string;
  arms: { upperR: number; foreR: number; upperL: number; foreL: number };
  /** 0 standing to 1 seated. */
  sit: number;
  /** Crouch (dip), lifted feet while falling, and height off the ground. */
  dip: number;
  liftR: number;
  liftL: number;
  hop: number;
  fists: boolean;
  wear: { top: string; bottom: string; shoes: string };
  cane: boolean;
}

export interface Limbs {
  /** Drawn behind the whole body, under the body, and in front of everything. */
  far: MasterItem[];
  legs: MasterItem[];
  near: MasterItem[];
  /** How far the upper body comes down and back, and leans forward about the hips (degrees). */
  back: number;
  drop: number;
  lean: number;
  hipY: number;
}

/**
 * Limbs for a person facing right, standing at x = 400. `upper` moves a point with the upper body; `finish` applies what
 * moves the whole figure (jumping, toppling, mirroring to face left).
 */
export function profileLimbs(
  input: LimbInput,
  upper: (p: P, drop: number, lean: number) => P,
  finish: (p: P) => P,
): Limbs {
  const thigh = input.kneeY - input.hipY,
    shin = input.ankleY - input.kneeY,
    leg = thigh + shin;
  const g = GAITS[input.gait];
  const amp = ramp(input.strength);
  const phase = frac(input.phase);
  // sitting: the hips come down to knee height with the thighs level and the shins upright
  const sit = ramp(input.sit);
  const crouch = Math.max(0, input.dip) * 80 * (leg / 565) * (1 - sit);
  const standing = 0.999 * leg;
  const height = mixN(mixN(standing, hipHeight(input.gait, phase, leg), amp) - crouch, shin * 1.02, sit);
  const drop = standing - height;
  const lean = g.lean * amp + Math.max(0, input.dip) * 14 * (1 - sit);
  const back = crouch * 0.5 + thigh * 0.45 * sit;
  const hip: P = [400 - back, input.ankleY - height];

  const top = input.wear.top,
    bottom = top === "dress" ? "bare" : input.wear.bottom;
  const boots = input.wear.shoes === "boots";
  const trousers = bottom === "trousers";

  const lw = input.legWide,
    aw = input.armWide * (1 + 0.2 * input.muscle);
  const r = trousers
    ? { thigh: 46 * lw, knee: 37 * lw, ankle: 31 * lw, upper: 30 * aw, elbow: 23 * aw, wrist: 17 * aw }
    : { thigh: 43 * lw, knee: 28 * lw, ankle: 18 * lw, upper: 30 * aw, elbow: 23 * aw, wrist: 17 * aw };
  // the cel shading of the front view: one band down the back of a limb or its front, unbroken across the joint
  const strip = (p: string, a: P, ra: number, k: P, rk: number, b: P, rb: number, side: -1 | 1, f: string, o = 1): MasterItem => {
    const normal = (from: P, to: P): P => {
      const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
      return [(side * (to[1] - from[1])) / length, (-side * (to[0] - from[0])) / length];
    };
    const upperN = normal(a, k),
      lowerN = normal(k, b),
      midN: P = [(upperN[0] + lowerN[0]) / 2, (upperN[1] + lowerN[1]) / 2];
    const [inner, outer] = side < 0 ? [0.34, 0.9] : [0.48, 0.72];
    const at = (c: P, n: P, r: number, share: number) => num([c[0] + n[0] * r * share, c[1] + n[1] * r * share]);
    return {
      p,
      d: `M ${at(a, upperN, ra, outer)} L ${at(k, midN, rk, outer)} L ${at(b, lowerN, rb, outer)} L ${at(b, lowerN, rb, inner)} L ${at(k, midN, rk, inner)} L ${at(a, upperN, ra, inner)} Z`,
      f,
      ...(o < 1 ? { o } : {}),
    };
  };
  // several bones drawn as one limb: a thick outline under all of them, then the fills, so no seam shows at a joint
  const joined = (p: string, parts: [string, string][]): MasterItem[] => [
    ...parts.map(([d]): MasterItem => ({ p, d, f: INK, s: INK, w: 5.2 })),
    ...parts.map(([d, f]): MasterItem => ({ p, d, f, s: f, w: 0.6 })),
  ];
  const seatFrom = finish(upper([400 - back, input.hipY - 40], drop, lean));

  const legOf = (far: boolean): MasterItem[] => {
    const S = far ? "S" : "";
    const foot = footAt(input.gait, frac(phase + (far ? 0.5 : 0)), leg);
    // standing, the far foot shows a little ahead of the near one
    const x = mixN(mixN(far ? 20 : -8, foot.x, amp), thigh * 0.52 + (far ? 18 : -6), sit);
    const air = Math.min(220, Math.max(0, input.hop));
    const up = foot.up * amp + (far ? input.liftL : input.liftR) * 60 + air * 0.28;
    const pitch = foot.pitch * amp - air * 0.15;
    const ankle: P = [400 + x - air * 0.12, input.ankleY - up];
    const root: P = [hip[0] + (far ? 6 : -2), hip[1]];
    const knee = kneeFor(root, ankle, thigh, shin);
    const out: MasterItem[] = [];
    const F = (p: P) => finish(p);
    const skin = `$s${S}`,
      cloth = `$p${S}`;
    const legFill = trousers ? cloth : skin;
    // the seat of the trousers joins the body to the top of the near leg
    const seat: [string, string][] =
      far || bottom === "bare" ? [] : [[bone(seatFrom, 34 * lw, F(root), r.thigh), cloth]];
    out.push(
      ...joined("limb-leg", [
        [bone(F(knee), r.knee, F(ankle), r.ankle), legFill],
        [bone(F(root), r.thigh, F(knee), r.knee), legFill],
        ...(trousers ? seat : []),
      ]),
    );
    if (!far) {
      const tone = trousers ? "p" : "s";
      out.push(
        strip("limb-shade", F(root), r.thigh, F(knee), r.knee, F(ankle), r.ankle, -1, `$${tone}S`),
        strip("limb-shade", F(root), r.thigh, F(knee), r.knee, F(ankle), r.ankle, 1, `$${tone}H`, 0.8),
      );
    }
    if (bottom === "shorts") {
      const hem: P = [mixN(root[0], knee[0], 0.72), mixN(root[1], knee[1], 0.72)];
      out.push(
        ...joined("limb-leg", [[bone(F(root), r.thigh * 1.06, F(hem), r.knee * 1.22), cloth], ...seat]),
      );
    }
    // the shoe: a heel, a sole and a toe, turned by the foot's pitch about the ankle
    const a = (-pitch * Math.PI) / 180;
    const sole = input.groundY - input.ankleY;
    const at = (dx: number, dy: number): string =>
      num(
        F([
          ankle[0] + dx * lw * Math.cos(a) - dy * Math.sin(a),
          ankle[1] + dx * lw * Math.sin(a) + dy * Math.cos(a),
        ]),
      );
    const shaft: P = [mixN(ankle[0], knee[0], 0.34), mixN(ankle[1], knee[1], 0.34)];
    out.push(
      ...joined("limb-shoe", [
        [
          `M ${at(-22, -12)} C ${at(-34, sole * 0.25)} ${at(-36, sole * 0.9)} ${at(-22, sole)} L ${at(50, sole)} C ${at(72, sole)} ${at(76, sole * 0.55)} ${at(52, sole * 0.38)} C ${at(36, sole * 0.24)} ${at(24, sole * 0.02)} ${at(18, -12)} Z`,
          `$o${S}`,
        ],
        ...(boots ? [[bone(F(shaft), r.ankle * 1.35, F(ankle), r.ankle * 1.25), `$o${S}`] as [string, string]] : []),
      ]),
    );
    if (input.wear.shoes !== "formal") {
      const rubber = far ? "#a89ea8" : "#cfc8cf";
      out.push({
        p: "limb-shoe",
        d: `M ${at(-31, sole * 0.7)} L ${at(70, sole * 0.7)} C ${at(74, sole * 0.88)} ${at(66, sole)} ${at(50, sole)} L ${at(-22, sole)} C ${at(-30, sole * 0.96)} ${at(-33, sole * 0.86)} ${at(-31, sole * 0.7)} Z`,
        f: rubber,
        s: INK,
        w: 2,
      });
      if (input.wear.shoes === "sneakers") {
        out.push(
          { p: "limb-shoe", d: `M ${at(-8, sole * 0.56)} C ${at(8, sole * 0.4)} ${at(26, sole * 0.42)} ${at(40, sole * 0.6)}`, f: "none", s: `$j${S}`, w: 6 },
          { p: "limb-shoe", d: `M ${at(16, sole * 0.1)} L ${at(32, sole * -0.02)} M ${at(24, sole * 0.24)} L ${at(40, sole * 0.14)}`, f: "none", s: INK, w: 2.2 },
        );
      }
    }
    return out;
  };

  // ---- arms ------------------------------------------------------------------------------------------------------
  const upperLen = Math.max(10, input.elbowY - input.shoulderY) * 1.04,
    foreLen = Math.max(10, input.wristY - input.elbowY) * 1.02;
  const armOf = (far: boolean): MasterItem[] => {
    const S = far ? "S" : "";
    let shoulderAngle = far ? input.arms.upperL : input.arms.upperR;
    let elbow = Math.abs(far ? input.arms.foreL : input.arms.foreR);
    const stick = !far && input.cane;
    if (input.swingArms) {
      // each arm swings against the leg on its own side
      const swing = Math.cos(2 * Math.PI * phase) * (far ? 1 : -1);
      const run = input.gait === "run";
      shoulderAngle = mixN(far ? 7 : -3, g.swing * swing + (run ? 6 : 2), amp);
      elbow = mixN(10, run ? 82 + 16 * swing : 20 + 14 * Math.max(0, swing), amp);
      // the arm with the stick reaches it out a little way and keeps it steady
      if (stick) [shoulderAngle, elbow] = [mixN(8, 16 + 8 * swing, amp), mixN(20, 30, amp)];
    }
    shoulderAngle += input.muscle * 5;
    const rad = (deg: number) => (deg * Math.PI) / 180;
    const start = upper([400 - back + (far ? 24 : -24), input.shoulderY + 6], drop, lean);
    const a1 = rad(shoulderAngle - lean * 0.4),
      a2 = rad(shoulderAngle - lean * 0.4 + elbow);
    const mid: P = [start[0] + upperLen * Math.sin(a1), start[1] + upperLen * Math.cos(a1)];
    const end: P = [mid[0] + foreLen * Math.sin(a2), mid[1] + foreLen * Math.cos(a2)];
    const sleeve = top === "tshirt" || top === "dress" ? `$s${S}` : `$j${S}`;
    const F = finish;
    // the hand, in its own measures: down the line of the forearm, the thumb to the front
    const size = input.armWide ** 0.4 * (upperLen + foreLen) / 290;
    const down: P = [Math.sin(a2), Math.cos(a2)];
    const fore: P = [Math.cos(a2), -Math.sin(a2)];
    const h = (x: number, y: number) =>
      num(F([end[0] + (fore[0] * x + down[0] * y) * size, end[1] + (fore[1] * x + down[1] * y) * size]));
    const hand = input.fists
      ? `M ${h(-15, -2)} C ${h(-22, 14)} ${h(-18, 36)} ${h(0, 40)} C ${h(18, 42)} ${h(27, 28)} ${h(24, 14)} C ${h(22, 6)} ${h(18, 0)} ${h(14, -2)} Z`
      : `M ${h(-15, -2)} C ${h(-21, 18)} ${h(-21, 46)} ${h(-12, 66)} C ${h(-6, 78)} ${h(10, 76)} ${h(14, 60)} C ${h(17, 50)} ${h(16, 42)} ${h(15, 32)} C ${h(21, 40)} ${h(27, 48)} ${h(33, 45)} C ${h(39, 40)} ${h(29, 18)} ${h(14, -2)} Z`;
    const creases = input.fists
      ? `M ${h(2, 36)} C ${h(-6, 28)} ${h(-6, 20)} ${h(0, 16)} M ${h(12, 33)} L ${h(9, 22)}`
      : `M ${h(-6, 68)} L ${h(-4, 46)} M ${h(3, 70)} L ${h(4, 48)}`;
    const out = joined("limb-arm", [
      [hand, `$s${S}`],
      [bone(F(mid), r.elbow, F(end), r.wrist), sleeve],
      [bone(F(start), r.upper, F(mid), r.elbow), top === "dress" ? `$s${S}` : `$j${S}`],
    ]);
    out.push({ p: "limb-hand", d: creases, f: "none", s: INK, w: 1.8 });
    if (top === "jacket" || top === "suit" || top === "hoodie") {
      const cuff: P = [mixN(end[0], mid[0], 0.14), mixN(end[1], mid[1], 0.14)];
      out.push({ p: "limb-arm", d: bone(F(cuff), r.wrist * 1.12, F(end), r.wrist * 1.12), f: top === "suit" && !far ? "#f8f6f2" : `$jS`, s: INK, w: 2 });
    }
    if (!far) {
      const cloth = sleeve.startsWith("$j") ? "j" : "s";
      out.push(strip("limb-shade", F(start), r.upper, F(mid), r.elbow, F(end), r.wrist, -1, top === "dress" ? "$sS" : `$${cloth}S`));
    }
    if (stick) {
      const grip: P = [end[0] + down[0] * 24 * size, end[1] + down[1] * 24 * size];
      const d = `M ${h(-20, 26)} L ${h(12, 24)} L ${num(F([grip[0] + 30, input.groundY]))}`;
      out.unshift(
        { p: "limb-cane", d, f: "none", s: INK, w: 16 },
        { p: "limb-cane", d, f: "none", s: "#8a5a34", w: 9 },
      );
    }
    return out;
  };

  return {
    far: [...armOf(true), ...legOf(true)],
    legs: legOf(false),
    near: armOf(false),
    back,
    drop,
    lean,
    hipY: hip[1],
  };
}
