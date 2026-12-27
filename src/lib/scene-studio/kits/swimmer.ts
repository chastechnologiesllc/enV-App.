/**
 * The swimming rig: fish and sea mammals. A body along the x axis, fins as flat shapes, and a wave that travels down
 * the body when it swims (side to side for fish, up and down for whales). kit-render.ts draws it.
 */
import { noise, renderCreature, surfacePoint } from "./kit-render.ts";
import type {
  Creature,
  Feature,
  Group,
  Look,
  Part,
  Picture,
  RenderOptions,
  Surface,
  Vec3,
} from "./kit-render.ts";
import { SWIMMERS } from "./fishes.ts";
import type { SwimExtra } from "./fishes.ts";

export interface SwimShape {
  species: string;
  variant: "male" | "female" | "young" | "giant";
  coat?: string;
  pose: "stand" | "swim";
  step: number;
}

const L = 40;
const step = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: Vec3, b: Vec3, t: number): Vec3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const add = (a: Vec3, x: number, y: number, z: number): Vec3 => [a[0] + x, a[1] + y, a[2] + z];
const unit = (x: number, y: number, z: number): Vec3 => {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};
const band = (v: number, at: number, half: number) =>
  step(half * 1.25, half * 0.75, Math.abs(v - at));

interface Eye {
  at: Vec3;
  aim: Vec3;
  right: Vec3;
  r: number;
}

export function buildSwimmer(shape: SwimShape): Creature & { middle: number } {
  const base = SWIMMERS[shape.species];
  const young = shape.variant === "young";
  const coat = (shape.coat ? base.coats?.[shape.coat] : undefined) ?? base.coat;
  const sp = base;
  const [H0, W, deep, snout, stalk] = sp.body;
  const H = young ? H0 * 1.12 : H0;
  const mammal = sp.plan === "sea-mammal";
  const swim = shape.pose === "swim";
  const extras: SwimExtra[] = young
    ? (sp.extras ?? []).filter((e) => !["tusk", "tusks", "bill"].includes(e))
    : (sp.extras ?? []);
  const has = (e: SwimExtra) => extras.includes(e);
  const [tailKind, tailSize] = sp.tail;
  const [dorsalKind, dorsalH, from, to] = sp.dorsal;
  const wave = shape.step * Math.PI * 2;

  const parts: Part[] = [];
  const cone = (
    name: string,
    group: Group,
    a: Vec3,
    b: Vec3,
    r1: number,
    r2: number,
    blend = 0.4,
    extra: Partial<Part> = {},
  ) => {
    const part: Part = { name, group, a, b, r1, r2, blend, tight: true, ...extra };
    parts.push(part);
    return part;
  };
  const ball = (
    name: string,
    group: Group,
    c: Vec3,
    radii: Vec3,
    blend = 0.6,
    extra: Partial<Part> = {},
  ) => {
    const part: Part = { name, group, a: c, radii, blend, ...extra };
    parts.push(part);
    return part;
  };
  const chain = (
    name: string,
    group: Group,
    pts: Vec3[],
    r1: number,
    r2: number,
    n: number,
    blend = 0.3,
    extra: Partial<Part> = {},
  ) => {
    const curve = (t: number): Vec3 => {
      const m = pts.length - 1,
        i = Math.min(m - 1, Math.floor(t * m)),
        f = t * m - i;
      const p0 = pts[Math.max(0, i - 1)],
        p1 = pts[i],
        p2 = pts[i + 1],
        p3 = pts[Math.min(m, i + 2)];
      const k = (j: number) =>
        0.5 *
        (2 * p1[j] +
          (p2[j] - p0[j]) * f +
          (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * f * f +
          (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * f * f * f);
      return [k(0), k(1), k(2)];
    };
    for (let i = 0; i < n; i++)
      cone(
        `${name}-${i + 1}`,
        group,
        curve(i / n),
        curve((i + 1) / n),
        r1 + ((r2 - r1) * i) / n,
        r1 + ((r2 - r1) * (i + 1)) / n,
        blend,
        extra,
      );
  };

  const finTall = Math.max(dorsalH, sp.anal ?? 0, tailKind === "flow" ? tailSize * 0.8 : 0);
  const Y = sp.shape === "seahorse" ? 22 : sp.shape === "ray" ? 16 : H + finTall + 3;
  const bend = sp.bend ?? 1;

  /** How far the body is pushed aside at t: nothing at the head, most at the tail. */
  const push = (t: number): [number, number] => {
    if (!swim) return [0, 0];
    if (sp.bend) return [Math.sin(wave - t * 7) * bend * (0.25 + t), 0];
    const amp = L * 0.085 * t * t * Math.sin(wave - t * 2.4);
    return mammal ? [amp, 0] : [0, amp];
  };
  const radius = (t: number): number => {
    const full = sp.blunt ?? 0;
    if (t <= deep)
      return (
        H *
        (snout +
          (1 - snout) *
            Math.pow(Math.sin((Math.PI / 2) * (t / Math.max(deep, 0.01))), 0.85 - full * 0.6))
      );
    const k = (t - deep) / (1 - deep);
    return H * (stalk + (1 - stalk) * Math.pow(Math.cos((Math.PI / 2) * k), 1.25));
  };
  const spineY = (t: number) => Y + push(t)[0];
  const spineZ = (t: number) => push(t)[1];
  const at = (t: number, up = 0, side = 0): Vec3 => [
    L / 2 - t * L,
    spineY(t) + up,
    spineZ(t) + side,
  ];

  let tailBase = at(1);
  const headStart = parts.length;
  if (sp.shape === "seahorse") {
    const sway = swim ? Math.sin(wave) * 1.2 : 0;
    const pts: Vec3[] = [
      [13, 33, 0],
      [8, 35.4, 0],
      [3.4, 34.6, 0],
    ];
    cone("snout", "muzzle", pts[0], pts[1], 1.25, 1.7, 0.8);
    ball("head", "head", [4.6, 35, 0], [4.6, 3.8, 3], 1.4);
    chain(
      "neck",
      "neck",
      [
        [3, 34, 0],
        [-0.4, 30, 0],
        [0.4, 26, 0],
      ],
      2.6,
      3.2,
      4,
      1.2,
      { flatZ: 0.7 },
    );
    chain(
      "body",
      "torso",
      [
        [0.4, 27, 0],
        [3.4, 21.5, 0],
        [1.4, 16, 0],
      ],
      4.4,
      4,
      5,
      2,
      { flatZ: 0.62 },
    );
    chain(
      "tail",
      "tail",
      [
        [1.4, 17, 0],
        [-2.4, 11, 0],
        [-2 + sway, 6, 0],
        [1.8 + sway, 3, 0],
        [5.6 + sway, 4.6, 0],
        [4.8 + sway, 8, 0],
        [2.4 + sway, 7, 0],
      ],
      3,
      0.6,
      16,
      0.5,
    );
    for (let i = 0; i < 5; i++)
      cone(
        `crest-${i + 1}`,
        "mane",
        [4.6 - i * 1.1, 38 - i * 0.25, 0],
        [4 - i * 1.3, 40.4 - i * 0.5, 0],
        0.6,
        0.12,
        0.2,
      );
    for (let i = 0; i < 7; i++) {
      const y = 25 - i * 2.2;
      cone(
        `fin-dorsal-${i + 1}`,
        "wing",
        [-0.4 + Math.sin(i * 0.5) * 0.8, y, 0],
        [-5.6 + Math.sin(wave + i) * (swim ? 0.5 : 0), y - 1.4, 0],
        0.8,
        0.9,
        0.2,
        { flatZ: 0.16 },
      );
    }
    tailBase = [2.4, 7, 0];
  } else if (sp.shape === "ray") {
    const span = sp.pectoral[0];
    const flap = swim ? Math.sin(wave) * 0.42 : 0.1;
    chain(
      "body",
      "torso",
      [
        [L * 0.28, Y, 0],
        [L * 0.08, Y + 0.4, 0],
        [-L * 0.14, Y, 0],
      ],
      H * 0.9,
      H * 0.45,
      6,
      2,
    );
    ball("head", "head", [L * 0.2, Y + 0.5, 0], [L * 0.11, H * 1.1, H * 2], 2.4);
    ball("disc", "torso", [0.5, Y, 0], [L * 0.22, H * 0.85, span * 0.42], 2);
    for (const side of [-1, 1]) {
      const tag = side < 0 ? "left" : "right";
      const roll = { angle: -side * flap, y: Y, z: side * span * 0.2 };
      const tip: Vec3 = [-L * 0.1, Y, side * span];
      cone(
        `fin-${tag}-front`,
        "wing",
        [L * 0.17, Y, side * span * 0.16],
        tip,
        H * 0.8,
        H * 0.18,
        1.4,
        { flatY: 0.6, roll },
      );
      for (let i = 0; i < 5; i++) {
        const k = i / 4;
        const root: Vec3 = [L * (0.1 - k * 0.2), Y, side * span * 0.14];
        cone(
          `fin-${tag}-${i + 1}`,
          "wing",
          root,
          add(tip, -k * L * 0.05, 0, -side * k * span * 0.42),
          H * 3,
          H * 0.4,
          2.4,
          { flatY: 0.18, roll },
        );
      }
    }
    tailBase = [-L * 0.14, Y, 0];
    if (has("horns"))
      for (const side of [-1, 1])
        cone(
          `horn-${side < 0 ? "left" : "right"}`,
          "wing",
          [L * 0.24, Y, side * H * 1.6],
          [L * 0.42, Y - 1.8, side * H * 1.2],
          H * 1.15,
          H * 0.45,
          0.8,
          { flatZ: 0.35 },
        );
  } else {
    const N = sp.bend ? 22 : 14;
    for (let i = 0; i < N; i++) {
      const a = i / N,
        b = (i + 1) / N;
      cone(`body-${i + 1}`, "torso", at(a), at(b), radius(a), radius(b), H * 0.2, { flatZ: W });
    }
    ball(
      "head",
      "head",
      at(Math.max(0.09, deep * 0.3)),
      [
        L * 0.09,
        radius(Math.max(0.09, deep * 0.3)) * 0.92,
        radius(Math.max(0.09, deep * 0.3)) * W * 0.94,
      ],
      H * 0.3,
    );
    if ((sp.blunt ?? 0) > 0.6)
      ball(
        "forehead",
        "head",
        at(0.075, H * 0.12),
        [L * 0.085, radius(0.09) * 0.9, radius(0.09) * W * 0.9],
        H * 0.35,
      );
  }

  if (has("beak")) {
    cone("beak", "muzzle", at(0.06, -H * 0.22), at(-0.09, -H * 0.3), H * 0.34, H * 0.12, H * 0.25);
    cone(
      "lower-beak",
      "muzzle",
      at(0.07, -H * 0.42),
      at(-0.075, -H * 0.46),
      H * 0.22,
      H * 0.08,
      H * 0.1,
    );
  }
  if (has("bill"))
    cone(
      "bill",
      "horn",
      at(0.04, H * 0.05),
      at(sp.name.includes("marlin") ? -0.3 : -0.46, H * 0.12),
      H * 0.3,
      H * 0.03,
      H * 0.2,
      { flatY: 0.55 },
    );
  if (has("hammer")) {
    cone("hammer", "head", at(0.04, 0, -H * 1.5), at(0.04, 0, H * 1.5), H * 0.34, H * 0.34, 1.6, {
      flatY: 0.55,
    });
  }

  // eyes
  const head = parts
    .slice(headStart)
    .filter((p) => p.group === "head" || p.group === "torso" || p.group === "muzzle");
  const eyes: Eye[] = [];
  const [eyeSize, eyeAt, eyeHigh] = sp.eye;
  const er =
    sp.shape === "seahorse"
      ? 1.15
      : sp.shape === "ray"
        ? 1.3
        : Math.max(0.55, Math.min(H * 0.2, 1.3)) * eyeSize * (young ? 1.25 : 1);
  for (const side of [-1, 1]) {
    const tag = side < 0 ? "left" : "right";
    let where: Vec3, aim: Vec3;
    if (has("hammer")) {
      where = at(0.04, 0, side * H * 1.78);
      aim = unit(0.25, 0.1, side);
    } else if (has("eyes-top")) {
      where = at(eyeAt, radius(eyeAt) * 1.06, side * radius(eyeAt) * W * 0.5);
      aim = unit(0.45, 0.35, side);
      ball(
        `${tag}-eye-stalk`,
        "head",
        add(where, 0, -er * 0.5, 0),
        [er * 1.1, er, er * 0.9],
        er * 0.5,
      );
    } else {
      const centre: Vec3 =
        sp.shape === "seahorse"
          ? [4.8, 35.4, 0]
          : sp.shape === "ray"
            ? [L * 0.2, Y + 0.6, side * H * 1.2]
            : at(eyeAt, radius(eyeAt) * eyeHigh);
      const dir: Vec3 = sp.shape === "ray" ? unit(0.35, 0.75, side * 0.55) : unit(0.16, 0.08, side);
      const hit = surfacePoint(head, centre, dir, L);
      where = [hit[0] - dir[0] * er * 0.5, hit[1] - dir[1] * er * 0.5, hit[2] - dir[2] * er * 0.5];
      aim = sp.shape === "ray" ? dir : unit(0.3, 0.05, side);
    }
    eyes.push({ at: where, aim, right: unit(aim[2], 0, -aim[0]), r: er });
    ball(`${tag}-eye`, "head", where, [er, er, er], er * 0.25);
  }

  // tail
  const T = tailBase;
  const S0 = H * stalk;
  const tilt = swim && !mammal ? Math.sin(wave - 2.9) * 0.45 : 0;
  const lift = swim && mammal ? Math.sin(wave - 2.9) * 0.4 : 0;
  const back = (len: number, up: number, side = 0): Vec3 => [
    T[0] - len * Math.cos(tilt),
    T[1] + up + len * lift,
    T[2] + side + len * Math.sin(tilt),
  ];
  const ray = (
    name: string,
    end: Vec3,
    r1: number,
    r2: number,
    flat: Partial<Part> = { flatZ: 0.13 },
  ) => cone(name, "tail", T, end, r1, r2, Math.max(0.6, tailSize * 0.12), flat);
  const k = tailSize;
  if (tailKind === "fork" || tailKind === "crescent" || tailKind === "shark") {
    const reach = tailKind === "crescent" ? 0.66 : 0.92;
    for (const [tag, up, long] of [
      ["upper", 1, tailKind === "shark" ? 1.2 : 1],
      ["lower", -1, tailKind === "shark" ? 0.66 : 1],
    ] as const) {
      const tip = back(k * reach * long, up * k * (tailKind === "crescent" ? 0.95 : 0.72) * long);
      const bow = back(k * 0.34 * long, up * k * 0.5 * long);
      cone(`tail-${tag}`, "tail", T, bow, Math.max(S0, k * 0.15), k * 0.11, 0.3, { flatZ: 0.14 });
      cone(`tail-${tag}-tip`, "tail", bow, tip, k * 0.11, k * 0.025, 0.25, { flatZ: 0.14 });
      ray(
        `tail-${tag}-web`,
        back(k * (tailKind === "crescent" ? 0.4 : 0.66) * long, up * k * 0.34 * long),
        Math.max(S0, k * 0.1),
        k * (tailKind === "crescent" ? 0.1 : 0.22),
      );
    }
  } else if (tailKind === "round" || tailKind === "square" || tailKind === "flow") {
    const flow = tailKind === "flow";
    const spread = flow ? 2 : tailKind === "square" ? 0.95 : 1.7;
    const n = flow ? 11 : 7;
    for (let i = 0; i < n; i++) {
      const a = (i / (n - 1) - 0.5) * spread;
      const long =
        k *
        (flow
          ? 0.85 + 0.25 * Math.sin(i * 2.3)
          : tailKind === "square"
            ? 1 / Math.cos(a * 0.6)
            : 1);
      const droop = flow
        ? -Math.max(0, 0.4 - a) * k * 0.34 + Math.sin(wave + i) * (swim ? 0.8 : 0)
        : 0;
      ray(
        `tail-ray-${i + 1}`,
        back(long * Math.cos(a), long * Math.sin(a) + droop),
        Math.max(S0 * 0.8, k * 0.05),
        k * (flow ? 0.15 : 0.19),
      );
    }
  } else if (tailKind === "fluke") {
    for (const side of [-1, 1]) {
      const tag = side < 0 ? "left" : "right";
      const bow = back(k * 0.42, 0, side * k * 0.5);
      cone(`tail-${tag}`, "tail", T, bow, Math.max(S0 * 1.3, k * 0.18), k * 0.13, 0.5, {
        flatY: 0.2,
      });
      cone(
        `tail-${tag}-tip`,
        "tail",
        bow,
        back(k * 0.86, 0, side * k * 1.05),
        k * 0.13,
        k * 0.04,
        0.3,
        { flatY: 0.2 },
      );
      ray(
        `tail-${tag}-web`,
        back(k * 0.6, 0, side * k * 0.36),
        Math.max(S0 * 1.2, k * 0.14),
        k * 0.18,
        { flatY: 0.2 },
      );
    }
  } else if (tailKind === "paddle") {
    ball("tail-paddle", "tail", back(k * 0.62, 0), [k * 0.72, k * 0.16, k * 0.56], 1.6);
  } else if (tailKind === "flippers") {
    for (const side of [-1, 1]) {
      const tag = side < 0 ? "left" : "right";
      chain(
        `tail-${tag}`,
        "tail",
        [T, back(k * 0.5, -H * 0.05, side * k * 0.25), back(k * 1.05, k * 0.12, side * k * 0.55)],
        Math.max(S0, k * 0.16),
        k * 0.16,
        5,
        0.6,
        { flatY: 0.3 },
      );
      for (let i = 0; i < 3; i++)
        cone(
          `tail-${tag}-toe-${i + 1}`,
          "tail",
          back(k * 0.8, 0, side * k * 0.42),
          back(k * 1.3, (i - 1) * k * 0.2, side * k * 0.6),
          k * 0.09,
          k * 0.04,
          0.3,
          { flatY: 0.4 },
        );
    }
  } else if (tailKind === "whip") {
    const w = swim ? Math.sin(wave - 2) * 2 : 1;
    chain(
      "tail",
      "tail",
      [T, back(k * 0.34, w * 0.4), back(k * 0.68, w), back(k, w * 0.6)],
      Math.max(S0, 0.9),
      0.12,
      12,
      0.4,
    );
    if (sp.name.includes("stingray"))
      cone("tail-sting", "horn", back(k * 0.3, 0.8), back(k * 0.52, 2.4), 0.3, 0.05, 0.2);
  } else if (tailKind === "point")
    chain(
      "tail",
      "tail",
      [at(0.96), back(k * 0.5, 0), back(k, 0)],
      Math.max(S0, 0.8),
      0.15,
      5,
      0.6,
      { flatZ: 0.3 },
    );

  // back and belly fins
  const top = (t: number) => at(t, radius(t) * 0.9);
  const under = (t: number) => at(t, -radius(t) * 0.9);
  const span = (to - from) * L;
  const flutter = (i: number) => (swim ? Math.sin(wave + i * 0.9) * 0.5 : 0);
  const fin = (name: string, a: Vec3, b: Vec3, r1: number, r2: number, blend = 0.4) =>
    cone(name, "wing", a, b, r1, r2, blend, { flatZ: 0.13 });
  if (sp.shape !== "seahorse") {
    if (dorsalKind === "tri" || dorsalKind === "small") {
      const root = top((from + to) / 2);
      const tip = add(root, -dorsalH * 0.62, dorsalH, flutter(0) * 0.5);
      fin(
        "fin-dorsal",
        add(root, span * 0.08, -dorsalH * 0.12, 0),
        tip,
        span * 0.34,
        dorsalH * 0.07,
      );
      fin(
        "fin-dorsal-back",
        add(root, -span * 0.22, -dorsalH * 0.1, 0),
        add(root, -dorsalH * 0.55, dorsalH * 0.5, 0),
        span * 0.22,
        dorsalH * 0.06,
      );
    } else if (dorsalKind === "ridge") {
      for (let i = 0; i < 12; i++) {
        const a = from + ((to - from) * i) / 12,
          b = from + ((to - from) * (i + 1)) / 12;
        cone(
          `fin-dorsal-${i + 1}`,
          "wing",
          add(top(a), 0, dorsalH * 0.45, 0),
          add(top(b), 0, dorsalH * 0.45, 0),
          dorsalH * 0.8,
          dorsalH * 0.8,
          0.8,
          { flatZ: 0.16 },
        );
      }
    } else if (dorsalKind !== "none") {
      const n = dorsalKind === "flow" ? 6 : 9;
      for (let i = 0; i < n; i++) {
        const u = i / (n - 1);
        const root = top(from + (to - from) * u);
        const shapeH =
          dorsalKind === "sail"
            ? 1.25 - u * 0.95
            : dorsalKind === "soft"
              ? 0.62 + 0.38 * Math.sin(u * Math.PI)
              : dorsalKind === "flow"
                ? 0.45 + u * 0.55
                : 0.7 + 0.3 * Math.sin(u * Math.PI);
        const h = dorsalH * shapeH;
        const leanBack = dorsalKind === "flow" ? 1.1 : dorsalKind === "spiny" ? 0.3 : 0.55;
        const thick = Math.max(0.45, (span / n) * (dorsalKind === "spiny" ? 0.42 : 1.05));
        fin(
          `fin-dorsal-${i + 1}`,
          add(root, 0, -thick * 0.5, 0),
          add(root, -h * leanBack, h + flutter(i) * 0.4, flutter(i)),
          thick,
          dorsalKind === "spiny" ? 0.12 : thick * 0.9,
          dorsalKind === "spiny" ? 0.3 : 1.8,
        );
        if (dorsalKind === "spiny" && i < n - 1)
          fin(
            `fin-web-${i + 1}`,
            root,
            add(root, -h * 0.34 - span / n / 2, h * 0.52, 0),
            thick * 1.5,
            thick * 1.3,
            1.2,
          );
      }
    }
    if (has("second-dorsal"))
      fin("fin-second", top(0.76), add(top(0.76), -H * 0.55, H * 0.5, 0), L * 0.035, H * 0.05);
    const anal = sp.anal ?? 0;
    if (anal > 0) {
      const n = dorsalKind === "flow" || anal > 9 ? 6 : 4;
      for (let i = 0; i < n; i++) {
        const u = i / (n - 1);
        const root = under(0.62 + u * 0.22);
        const h = anal * (anal > 9 ? 0.55 + u * 0.45 : 1 - u * 0.45);
        fin(
          `fin-anal-${i + 1}`,
          add(root, 0, 0.6, 0),
          add(root, -h * (anal > 9 ? 0.75 : 0.55), -h + flutter(i) * 0.4, flutter(i)),
          Math.max(0.8, (0.22 * L) / n),
          Math.max(0.6, (0.22 * L * 0.85) / n),
          1.8,
        );
      }
    }
  }
  const [pl, pw] = sp.pectoral;
  if (sp.shape === "seahorse") {
    for (const side of [-1, 1])
      fin(
        `fin-${side < 0 ? "left" : "right"}-side`,
        [2.6, 32, side * 2.6],
        [-0.6, 31 + flutter(side), side * 4],
        0.6,
        1.3,
      );
  } else if (sp.shape !== "ray") {
    const root = Math.min(0.34, Math.max(0.2, deep * 0.7));
    for (const side of [-1, 1]) {
      const tag = side < 0 ? "left" : "right";
      const a = at(root, -radius(root) * (mammal ? 0.55 : 0.28), side * radius(root) * W * 0.92);
      const beat = swim ? Math.sin(wave + 1) * pl * 0.18 : 0;
      const end: Vec3 = mammal
        ? add(a, -pl * 0.62, -pl * 0.58 + beat, side * pl * 0.3)
        : add(a, -pl * 0.86, -pl * 0.3 + beat, side * pl * 0.34);
      const flat = mammal ? { flatZ: 0.3 } : { flatZ: 0.14 };
      if (mammal) cone(`fin-${tag}-side`, "wing", a, end, pw * 0.55, pw * 0.24, 0.35, flat);
      else
        for (let f = 0; f < 3; f++)
          cone(
            `fin-${tag}-side-${f + 1}`,
            "wing",
            a,
            add(end, pl * f * 0.04, -pl * f * 0.2, 0),
            pw * 0.16,
            pw * 0.34,
            1.1,
            flat,
          );
      if (has("spines"))
        for (let i = 0; i < 6; i++)
          cone(
            `fin-${tag}-spine-${i + 1}`,
            "wing",
            a,
            add(a, -pl * (0.4 + i * 0.1), pl * (0.5 - i * 0.22), side * pl * (0.3 + i * 0.04)),
            0.45,
            0.14,
            0.15,
          );
      // the small pair further back
      if (!mammal && sp.mouth !== "under")
        fin(
          `fin-${tag}-pelvic`,
          at(0.46, -radius(0.46) * 0.86, side * radius(0.46) * W * 0.4),
          at(0.55, -radius(0.46) * 0.86 - pl * 0.26, side * radius(0.46) * W * 0.8),
          pw * 0.42,
          pw * 0.1,
        );
    }
  }

  // head extras
  if (has("barbels"))
    for (const side of [-1, 1]) {
      const m = at(0.02, -radius(0.04) * 0.5, side * radius(0.04) * W);
      const long = sp.name.includes("catfish") ? 12 : 4;
      chain(
        `barbel-${side < 0 ? "left" : "right"}`,
        "mane",
        [
          m,
          add(m, long * 0.1, -long * 0.25, side * long * 0.3),
          add(m, -long * 0.4, -long * 0.55 + flutter(side), side * long * 0.45),
        ],
        0.38,
        0.09,
        8,
        0.15,
      );
      if (long > 8)
        chain(
          `barbel-${side < 0 ? "left" : "right"}-upper`,
          "mane",
          [
            add(m, 0, H * 0.3, 0),
            add(m, long * 0.5, H * 0.5, side * long * 0.35),
            add(m, long * 0.2, H * 0.05, side * long * 0.75),
          ],
          0.3,
          0.08,
          7,
          0.15,
        );
    }
  if (has("tusk"))
    chain(
      "tusk",
      "horn",
      [at(0.03, -H * 0.1), at(-0.24, H * 0.04), at(-0.5, H * 0.22)],
      H * 0.11,
      H * 0.03,
      12,
      0.2,
    );
  if (has("tusks"))
    for (const side of [-1, 1]) {
      const m = at(0.05, -radius(0.05) * 0.62, side * radius(0.05) * W * 0.55);
      chain(
        `tusk-${side < 0 ? "left" : "right"}`,
        "horn",
        [
          m,
          add(m, H * 0.2, -H * 0.75, side * H * 0.08),
          add(m, -H * 0.05, -H * 1.4, side * H * 0.14),
        ],
        H * 0.14,
        H * 0.05,
        7,
        0.2,
      );
    }
  // whiskers
  const whiskers: Vec3[][] = [];
  if (has("spikes"))
    for (let i = 0; i < 110; i++) {
      const v = 1 - (2 * (i + 0.5)) / 110,
        ring = Math.sqrt(1 - v * v),
        a = i * 2.39996;
      const t = 0.42 - Math.cos(a) * ring * 0.3;
      const n: Vec3 = unit(Math.cos(a) * ring * 0.7, v, Math.sin(a) * ring);
      const root = at(t, v * radius(t) * 0.96, Math.sin(a) * ring * radius(t) * W * 0.96);
      whiskers.push([
        root,
        add(root, n[0] - 0.2, n[1] * 1.1, n[2] * 1.1),
        add(root, n[0] * 1.8 - 0.6, n[1] * 2.2, n[2] * 2.2),
      ]);
    }
  if (has("whiskers"))
    for (const side of [-1, 1])
      for (let i = 0; i < 6; i++) {
        const m = at(
          0.025 + (i % 2) * 0.012,
          -radius(0.05) * (0.25 + i * 0.07),
          side * radius(0.05) * W * 0.8,
        );
        whiskers.push(
          Array.from({ length: 9 }, (_, j) =>
            add(m, (j / 8) * (2 - i * 0.5), -((j / 8) ** 2) * (1.5 + i * 0.5), (side * j) / 2),
          ),
        );
      }

  // scale to real size: "cm" is the whole length
  const length =
    sp.shape === "seahorse"
      ? 38
      : sp.shape === "ray"
        ? Math.max(L, sp.pectoral[0] * 2)
        : L + tailSize * 0.8;
  const size = shape.variant === "giant" ? 2 : young ? 0.32 : shape.variant === "female" ? 0.95 : 1;
  const S = (sp.cm / length) * size;
  const big = (v: Vec3): Vec3 => [v[0] * S, v[1] * S, v[2] * S];
  const sized = parts.map((p): Part => ({
    ...p,
    a: big(p.a),
    b: p.b && big(p.b),
    r1: p.r1 && p.r1 * S,
    r2: p.r2 && p.r2 * S,
    radii: p.radii && big(p.radii),
    blend: p.blend * S,
    roll: p.roll && { angle: p.roll.angle, y: p.roll.y * S, z: p.roll.z * S },
  }));
  const source = new Map(sized.map((p, i) => [p, parts[i]]));
  const pattern = coat.pattern ?? "plain";
  const mark = coat.mark ?? coat.back;
  const eyeColor: Vec3 = coat.eye ?? (mammal ? [52, 34, 24] : [214, 176, 72]);

  const paint = (world: Vec3, n: Vec3, scaled: Part, clean = false): Surface => {
    const part = source.get(scaled)!;
    const g = part.group;
    const q: Vec3 = [world[0] / S, world[1] / S, world[2] / S];
    const t = Math.min(1, Math.max(0, (L / 2 - q[0]) / L));
    const wob = noise(q[0] * 0.3 + 2, q[1] * 0.3, q[2] * 0.3) - 0.5;
    const fine = clean ? 0 : noise(q[0] * 1.5, q[1] * 1.5, q[2] * 1.5) - 0.5;
    // -1 at the belly line, 1 at the back
    let v =
      sp.shape === "seahorse"
        ? n[0] * -1
        : sp.shape === "ray"
          ? n[1]
          : (q[1] - spineY(t)) / Math.max(0.5, radius(t));
    if (g === "muzzle") v = n[1];
    let color: Vec3 = mix(coat.side, coat.back, step(0.1, 0.65, v + wob * 0.35));
    color = mix(color, coat.belly, step(-0.05, -0.55, v + wob * 0.25));
    let feature: Feature = 0;
    let gloss = sp.gloss;
    const flow: Vec3 = [-1, 0, 0];

    if (g === "horn")
      return {
        color: part.name.startsWith("bill")
          ? coat.back
          : part.name.includes("tusk")
            ? mix([232, 224, 198], [150, 132, 100], step(0.6, 0.9, Math.sin(q[0] * 2.4 + q[1] * 3)))
            : [70, 60, 50],
        feature: 0,
        fur: 0,
        flow,
        gloss: 0.4,
      };
    if (g === "mane")
      return {
        color: part.name.startsWith("spike")
          ? [214, 204, 170]
          : part.name.startsWith("barbel")
            ? mix(coat.side, coat.back, 0.5)
            : coat.back,
        feature: 0,
        fur: 0,
        flow,
        gloss,
      };

    const isFin =
      g === "wing" ||
      (g === "tail" && sp.shape !== "seahorse" && sp.shape !== "ray" && tailKind !== "point");
    if (isFin) {
      color = sp.shape === "ray" ? (n[1] < -0.2 ? coat.belly : coat.back) : coat.fin;
      if (mammal && part.name.includes("dorsal")) color = coat.back;
      if (mammal && g === "tail")
        color = n[1] < -0.3 ? mix(coat.fin, coat.belly, 0.45) : mix(coat.back, coat.fin, 0.5);
      gloss *= 0.5;
      // the rays that hold a fin open
      if (!mammal && sp.shape !== "ray" && part.b) {
        const root = part.a;
        const angle = Math.atan2(q[1] - root[1], q[0] - root[0] + 0.001);
        const line = step(0.55, 0.95, Math.sin(angle * 34 + wob * 2));
        color = mix(color, [20, 14, 14], line * (clean ? 0.12 : 0.24));
        const bx = part.b[0] - root[0],
          by = part.b[1] - root[1];
        const along = ((q[0] - root[0]) * bx + (q[1] - root[1]) * by) / (bx * bx + by * by || 1);
        color = mix(color, [255, 250, 232], step(0.7, 1.05, along) * 0.3);
        if (pattern === "bands" && along > 0.86) color = [28, 22, 22];
        if (pattern === "lion") color = mix(color, mark, step(0.1, 0.5, Math.sin(along * 17)));
        if (pattern === "spots" && sp.name.includes("Guppy") && g === "tail") {
          if (noise(q[0] * 0.5, q[1] * 0.5, 3) > 0.6) color = mark;
        }
      }
      if (pattern === "bars" && sp.name.includes("angelfish"))
        color = mix(color, mark, step(0.6, 0.9, Math.sin(q[0] * 0.55 + 1)) * 0.75);
    } else if (
      g !== "tail" ||
      sp.shape === "seahorse" ||
      tailKind === "point" ||
      sp.shape === "ray"
    ) {
      if (pattern === "bands") {
        const x = t + wob * 0.012;
        for (const [centre, half] of [
          [0.27, 0.055],
          [0.6, 0.075],
          [0.95, 0.04],
        ] as const) {
          color = mix(color, [24, 18, 18], band(x, centre, half + 0.022));
          color = mix(color, mark, band(x, centre, half));
        }
      } else if (pattern === "bars") {
        const thin = sp.name.includes("angelfish")
          ? step(0.55, 0.85, Math.sin(t * 17 + 0.4))
          : step(0.3, 0.85, Math.sin(t * 34 + wob * 3)) * step(-0.35, 0.15, v);
        color = mix(color, mark, thin * (sp.name.includes("angelfish") ? 0.94 : 0.55));
      } else if (pattern === "stripes") {
        color = mix(color, mark, step(0.55, 0.9, Math.sin(q[1] * 2.3 + wob)) * 0.55);
      } else if (pattern === "spots") {
        const whaleShark = sp.name === "Whale shark";
        const cell = whaleShark ? 1.35 : sp.name === "Pufferfish" ? 0.55 : 1.7;
        const dot = noise(q[0] * cell + 5, q[1] * cell, q[2] * cell * 1.4);
        if (v > (whaleShark ? -0.25 : sp.name.includes("piranha") ? -0.1 : -0.4))
          color = mix(color, mark, step(0.68, 0.75, dot));
        if (sp.name.includes("trout")) color = mix(color, coat.back, step(0.3, 0.7, v + wob));
      } else if (pattern === "patches") {
        color = mix(
          color,
          mark,
          step(0.52, 0.56, noise(q[0] * 0.16 + 9, q[1] * 0.2, q[2] * 0.2 + 4)),
        );
        color = mix(
          color,
          [28, 24, 26],
          step(0.7, 0.74, noise(q[0] * 0.3 + 21, q[1] * 0.3, q[2] * 0.3)),
        );
      } else if (pattern === "mackerel") {
        if (v > 0.12)
          color = mix(
            color,
            mark,
            step(0.2, 0.6, Math.sin(q[0] * 2.1 + Math.sin(q[1] * 2.2) * 1.8)),
          );
      } else if (pattern === "lion") {
        color = mix(color, mark, step(0.15, 0.55, Math.sin(t * 46 + q[1] * 0.5 + wob * 2)));
      } else if (pattern === "orca") {
        color = v < -0.22 + wob * 0.05 && t < 0.62 ? coat.belly : coat.back;
        const patch = Math.hypot((t - 0.19) / 0.062, (v - 0.3) / 0.19);
        if (patch < 1) color = coat.belly;
        if (Math.hypot((t - 0.64) / 0.085, (v - 0.72) / 0.36) + wob * 0.7 < 1)
          color = [128, 132, 140];
      } else if (pattern === "mottled") {
        color = mix(
          color,
          mark,
          step(0.56, 0.68, noise(q[0] * 0.75 + 13, q[1] * 0.75, q[2] * 0.75)) * step(-0.6, 0, v),
        );
      } else if (pattern === "grooves") {
        if (v < -0.25 && t < 0.5)
          color = mix(color, [40, 48, 60], step(0.6, 0.95, Math.sin(q[1] * 5 + q[2] * 2.4)) * 0.6);
        else
          color = mix(
            color,
            mark,
            step(0.62, 0.78, noise(q[0] * 0.5 + 3, q[1] * 0.6, q[2])) * 0.55,
          );
      }
      if (sp.shape === "seahorse")
        color = mix(color, mark, step(0.72, 0.96, Math.sin((q[1] + q[0] * 0.4) * 3.4)) * 0.45);
      if (sp.shape === "ray" && coat.mark && v > 0.4) {
        // pale shoulder patches, wide from side to side
        const patch = Math.hypot(
          (q[0] - L * 0.1 + Math.abs(q[2]) * 0.2) / (L * 0.028),
          (Math.abs(q[2]) - sp.pectoral[0] * 0.3) / (sp.pectoral[0] * 0.19),
        );
        color = mix(color, coat.mark, step(1.3, 0.6, patch + wob * 0.8) * 0.75);
      }
      if (sp.name.includes("salmon") && v > 0.55) color = mix(color, coat.back, 0.6);

      // overlapping scales
      if (sp.scales && !clean && g !== "head" && g !== "muzzle") {
        const col = q[0] * 0.72 + wob,
          row = q[1] * 1.05 + (Math.floor(col) % 2) * 0.5 + fine * 0.3;
        const fx = col - Math.floor(col),
          fy = row - Math.floor(row);
        const round = Math.hypot(fx - 0.85, (fy - 0.5) * 1.1);
        const rim = step(0.13, 0.04, Math.abs(round - 0.55)) * step(0.72, 0.5, fx);
        color = mix(color, [20, 24, 30], rim * 0.16);
        color = mix(color, [255, 255, 255], step(0.3, 0.08, Math.hypot(fx - 0.62, fy - 0.5)) * 0.1);
      }
    }

    // mouth and gills, only on the head
    if (!isFin && sp.shape === undefined) {
      const long =
        sp.mouth === "long"
          ? 0.2
          : sp.mouth === "teeth"
            ? 0.15
            : sp.mouth === "under"
              ? 0.17
              : 0.075;
      const snoutY = spineY(0);
      let lipY = snoutY - H * snout * 0.25 - (L / 2 - q[0]) * (mammal ? 0.1 : 0.26);
      if (sp.mouth === "under")
        lipY = spineY(t) - radius(t) * (0.5 + Math.sin(Math.min(1, t / long) * Math.PI) * 0.12);
      if (has("beak")) lipY = spineY(0) - H * 0.36 - (q[0] - L / 2) * 0.03;
      const start = sp.mouth === "under" ? 0.045 : -0.2;
      const onHead = g === "head" || g === "muzzle" || g === "torso";
      if (sp.mouth !== "none" && onHead && t < long && (sp.mouth !== "under" || t > start)) {
        const gap = Math.abs(q[1] - lipY);
        if (gap < Math.max(0.16, H * 0.028)) {
          feature = 5;
          color = [40, 22, 24];
        }
        if (sp.mouth === "teeth" || sp.mouth === "under") {
          if (
            gap < Math.max(0.5, H * 0.1) &&
            gap >= Math.max(0.16, H * 0.028) &&
            Math.sin(q[0] * 6.5) > 0.35
          ) {
            color = [246, 242, 228];
            feature = 0;
          }
        }
      }
      if (sp.gills === "one" && onHead && Math.abs(v) < 0.72) {
        const line = Math.min(0.32, Math.max(0.2, deep * 0.72)) - 0.055 * v * v;
        if (Math.abs(t - line) < 0.006) color = mix(color, [20, 18, 22], 0.55);
        else if (t > line && t < line + 0.014) color = mix(color, [255, 255, 255], 0.18);
      }
      if (sp.gills === "slits" && onHead && Math.abs(v + 0.05) < 0.34) {
        for (let i = 0; i < 5; i++)
          if (Math.abs(t - (0.2 + i * 0.022) + 0.012 * v * v) < 0.0038)
            color = mix(color, [24, 30, 40], 0.7);
      }
    }
    if (sp.shape === "seahorse" && g === "muzzle" && q[0] > 12.6 && n[0] > 0.5) {
      color = [90, 56, 20];
      feature = 5;
    }

    // eyes
    if (g === "head" || g === "torso" || g === "muzzle") {
      const eye = eyes[q[2] - spineZ(t) < 0 ? 0 : 1];
      const e3: Vec3 = [q[0] - eye.at[0], q[1] - eye.at[1], q[2] - eye.at[2]];
      const far = Math.hypot(e3[0], e3[1], e3[2]) / eye.r;
      if (far < 1.9) {
        const c: Vec3 = [e3[0] / (far * eye.r), e3[1] / (far * eye.r), e3[2] / (far * eye.r)];
        const facing = c[0] * eye.aim[0] + c[1] * eye.aim[1] + c[2] * eye.aim[2];
        const eu = c[0] * eye.right[0] + c[2] * eye.right[2],
          ev = c[1];
        const e = eu * eu + ev * ev;
        if (facing > 0.25 && e < 0.74 && far < 1.45) {
          if (e < 0.27 || mammal) {
            feature = 2;
            color = [14, 11, 12];
          } else {
            feature = 1;
            color = mix(eyeColor, [60, 34, 12], step(0.5, 0.72, e) * 0.6);
          }
          if (e > 0.64) {
            feature = 3;
            color = [30, 22, 22];
          }
          const gz = eye.aim[2] + 0.34,
            gl = Math.hypot(eye.aim[0], 0.44, gz);
          if ((c[0] * eye.aim[0] + c[1] * 0.44 + c[2] * gz) / gl > 0.962) {
            feature = 6;
            color = [255, 255, 255];
          }
        } else if (facing > 0.3 && e < 1.1 && far < 1.5) color = mix(color, [30, 24, 28], 0.5);
      }
    }
    if (feature === 0) {
      color = mix(color, [0, 0, 0], Math.max(0, -fine) * 0.14);
      color = mix(color, [255, 252, 240], Math.max(0, fine) * 0.1);
    }
    return { color, feature, fur: 0, flow, gloss };
  };

  return {
    parts: sized,
    unit: S * (sp.shape === "seahorse" ? 0.9 : 0.8),
    pivot: 0,
    paint,
    whiskers: whiskers.map((w) => w.map(big)),
    middle: Y * S,
    sunless: true,
    lines: has("spikes") ? [96, 78, 46] : undefined,
    lineWidth: has("spikes") ? 5 : 1,
  };
}

export function renderSwimmer(
  shape: SwimShape,
  look: Look,
  turn: number,
  size: Omit<RenderOptions, "look" | "turn">,
): Picture {
  const creature = buildSwimmer(shape);
  const pitch = size.pitch ?? SWIMMERS[shape.species].view?.[1];
  return renderCreature(creature, {
    ...size,
    look,
    turn,
    pitch,
    middle: creature.middle,
    shadow: false,
  });
}
