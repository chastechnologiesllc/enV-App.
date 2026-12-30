/**
 * The cat kit. One description of a cat that covers its forms (male, female, kitten, giant, African wildcat), coats,
 * poses, turn angles and looks. A small AI model only picks words; all drawing is done here and in kit-render.ts.
 *
 *   { "variant": "kitten", "coat": "ginger", "pose": "sit", "turn": 60, "look": "pencil" }
 *
 * African wildcat traits (long legs, faint stripes, thin ringed tail with a black tip, rusty ear backs) follow
 * wildcatconservation.org and the IUCN Cat Specialist Group page on Felis lybica.
 */
import { LOOKS, noise, renderCreature } from "./kit-render.ts";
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

export const CAT_VARIANTS = ["female", "male", "kitten", "giant", "african-wildcat"] as const;
export const CAT_COATS = ["tabby", "ginger", "black", "white", "grey", "tuxedo", "sand"] as const;
export const CAT_POSES = ["sit", "stand", "walk"] as const;
export type CatVariant = (typeof CAT_VARIANTS)[number];
export type CatCoat = (typeof CAT_COATS)[number];
export type CatPose = (typeof CAT_POSES)[number];

export const CAT_LABEL = {
  id: "animal/cat",
  name: "Cat",
  scientificName: { domestic: "Felis catus", "african-wildcat": "Felis lybica" },
  class: "mammal",
  family: "Felidae",
  tags: ["animal", "pet", "cat", "kitten", "feline", "wildcat"],
  variants: CAT_VARIANTS,
  coats: CAT_COATS,
  poses: CAT_POSES,
  looks: LOOKS,
  turn: "0 to 360 degrees (0 side facing right, 90 facing you, 270 back)",
} as const;

export interface CatRequest {
  variant: CatVariant;
  coat: CatCoat;
  pose: CatPose;
  look: Look;
  turn: number;
}

const WORDS: Record<string, Record<string, string>> = {
  variant: {
    tom: "male",
    boy: "male",
    queen: "female",
    girl: "female",
    adult: "female",
    baby: "kitten",
    young: "kitten",
    big: "giant",
    huge: "giant",
    african: "african-wildcat",
    wildcat: "african-wildcat",
    "african wildcat": "african-wildcat",
  },
  coat: {
    orange: "ginger",
    gray: "grey",
    blue: "grey",
    stripes: "tabby",
    striped: "tabby",
    brown: "tabby",
    "black and white": "tuxedo",
  },
  pose: { sitting: "sit", seated: "sit", standing: "stand", walking: "walk", run: "walk", running: "walk" },
  look: {
    "2.5d": "realistic",
    "2d": "flat",
    cartoon: "flat",
    "1d": "line",
    outline: "line",
    sketch: "pencil",
  },
};
const TURNS: Record<string, number> = {
  right: 0,
  side: 0,
  front: 90,
  left: 180,
  back: 270,
  "three-quarter": 55,
};

/** Accepts the loose words a small model writes; anything unknown falls back to a default and is reported. */
export function resolveCat(input: Record<string, unknown> = {}): {
  request: CatRequest;
  notes: string[];
} {
  const notes: string[] = [];
  const pick = <T extends string>(key: string, list: readonly T[], fallback: T): T => {
    const raw = input[key];
    if (raw === undefined) return fallback;
    const word = String(raw).trim().toLowerCase();
    const found = list.find((v) => v === word) ?? list.find((v) => v === WORDS[key]?.[word]);
    if (!found)
      notes.push(
        `Unknown ${key} "${String(raw)}", used "${fallback}". Choose: ${list.join(", ")}.`,
      );
    return found ?? fallback;
  };
  const variant = pick("variant", CAT_VARIANTS, "female");
  const coat = pick("coat", CAT_COATS, variant === "african-wildcat" ? "sand" : "tabby");
  const pose = pick("pose", CAT_POSES, "sit");
  const look = pick("look", LOOKS, "realistic");
  const raw = input.turn;
  let turn =
    typeof raw === "string" && raw.trim().toLowerCase() in TURNS
      ? TURNS[raw.trim().toLowerCase()]
      : raw === undefined
        ? 60
        : Number(raw);
  if (!Number.isFinite(turn)) {
    notes.push(`Unknown turn "${String(raw)}", used 60.`);
    turn = 60;
  }
  return { request: { variant, coat, pose, look, turn: ((turn % 360) + 360) % 360 }, notes };
}

interface Shape {
  scale: number;
  head: number;
  ear: number;
  leg: number;
  girth: number;
  length: number;
  tail: number;
  eye: number;
  jowl: number;
  fluff: number;
}
const BASE: Shape = {
  scale: 1,
  head: 1,
  ear: 1,
  leg: 1,
  girth: 1,
  length: 1,
  tail: 1,
  eye: 1,
  jowl: 1,
  fluff: 1,
};
const SHAPES: Record<CatVariant, Shape> = {
  female: { ...BASE, scale: 0.95, girth: 0.95, jowl: 0.9 },
  male: { ...BASE, scale: 1.08, girth: 1.08, jowl: 1.28, head: 1.03 },
  kitten: {
    ...BASE,
    scale: 0.5,
    head: 1.36,
    ear: 1.04,
    leg: 0.8,
    girth: 1.06,
    length: 0.8,
    tail: 0.7,
    eye: 1.02,
    jowl: 0.95,
    fluff: 1.3,
  },
  giant: { ...BASE, scale: 2.1, girth: 1.06, jowl: 1.15 },
  "african-wildcat": {
    ...BASE,
    scale: 1.02,
    leg: 1.2,
    girth: 0.86,
    ear: 1.16,
    tail: 1.08,
    jowl: 0.85,
    fluff: 0.8,
  },
};

interface Coat {
  base: Vec3;
  mark: Vec3;
  pale: Vec3;
  marks: number;
  eye: Vec3;
  nose: Vec3;
  earBack?: Vec3;
}
const COATS: Record<CatCoat, Coat> = {
  tabby: {
    base: [150, 121, 92],
    mark: [56, 40, 29],
    pale: [226, 212, 189],
    marks: 1,
    eye: [170, 176, 66],
    nose: [180, 104, 96],
  },
  ginger: {
    base: [222, 142, 66],
    mark: [164, 84, 32],
    pale: [246, 219, 181],
    marks: 0.9,
    eye: [216, 150, 38],
    nose: [214, 120, 112],
  },
  black: {
    base: [44, 39, 39],
    mark: [24, 21, 22],
    pale: [52, 46, 46],
    marks: 0.35,
    eye: [226, 176, 40],
    nose: [62, 48, 50],
  },
  white: {
    base: [238, 234, 226],
    mark: [222, 214, 202],
    pale: [248, 245, 239],
    marks: 0.25,
    eye: [96, 156, 204],
    nose: [226, 146, 146],
  },
  grey: {
    base: [130, 135, 146],
    mark: [96, 101, 114],
    pale: [176, 180, 190],
    marks: 0.45,
    eye: [206, 156, 54],
    nose: [106, 92, 100],
  },
  tuxedo: {
    base: [38, 34, 36],
    mark: [24, 22, 24],
    pale: [242, 239, 233],
    marks: 0,
    eye: [152, 184, 76],
    nose: [190, 112, 112],
  },
  sand: {
    base: [180, 152, 112],
    mark: [108, 82, 56],
    pale: [228, 208, 170],
    marks: 0.6,
    eye: [158, 172, 74],
    nose: [176, 102, 88],
    earBack: [152, 82, 46],
  },
};

const step = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: Vec3, b: Vec3, t: number): Vec3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** Builds the labelled parts of one cat. */
export function buildCat(request: Pick<CatRequest, "variant" | "coat" | "pose"> & { step?: number }): Creature {
  const shape = SHAPES[request.variant];
  const coat = COATS[request.coat];
  const sit = request.pose === "sit";
  const S = shape.scale;
  const eyeColor: Vec3 = request.variant === "kitten" ? [108, 142, 178] : coat.eye;
  const parts: Part[] = [];

  const hip = 18;
  const place = (p: Vec3): Vec3 => [
    p[0] * shape.length * S,
    (p[1] < hip ? p[1] * shape.leg : p[1] + hip * (shape.leg - 1)) * S,
    p[2] * S,
  ];
  const cone = (
    name: string,
    group: Group,
    a: Vec3,
    b: Vec3,
    r1: number,
    r2: number,
    blend = 1.6,
    girth = shape.girth,
    extra: Partial<Part> = {},
  ) =>
    parts.push({
      name,
      group,
      a: place(a),
      b: place(b),
      r1: r1 * S * girth,
      r2: r2 * S * girth,
      blend: blend * S,
      ...extra,
    });
  const ball = (name: string, group: Group, c: Vec3, r: Vec3, blend = 2.2, girth = shape.girth) =>
    parts.push({
      name,
      group,
      a: place(c),
      radii: [r[0] * S * shape.length, r[1] * S * girth, r[2] * S * girth],
      blend: blend * S,
    });

  const legGirth = Math.sqrt(shape.girth);
  let neckTop: Vec3;
  let tail: Vec3[];
  if (sit) {
    ball("hips", "torso", [-4.6, 8.4, 0], [8, 7.8, 6.8], 3);
    cone("back", "torso", [-3.8, 10, 0], [3.6, 20, 0], 7.2, 5.3, 3);
    ball("chest", "torso", [4.6, 17.6, 0], [5.6, 7.4, 5.4], 3);
    cone("neck", "neck", [4.8, 22, 0], [7.4, 27.4, 0], 4.9, 3.9, 2.4);
    neckTop = [9, 31, 0];
    for (const side of [-1, 1]) {
      const label = side < 0 ? "left" : "right";
      cone(
        `front-${label}-upper-leg`,
        "leg",
        [6, 18, side * 3.1],
        [7.6, 9.5, side * 2.8],
        3,
        1.85,
        1.5,
        legGirth,
      );
      cone(
        `front-${label}-lower-leg`,
        "leg",
        [7.6, 9.5, side * 2.8],
        [8.3, 2.4, side * 2.7],
        1.85,
        1.5,
        0.8,
        legGirth,
      );
      ball(`front-${label}-paw`, "paw", [9.4, 1.45, side * 2.8], [2.6, 1.55, 1.9], 0.9, legGirth);
      ball(`hind-${label}-thigh`, "leg", [-2.8, 7.6, side * 5.2], [6.4, 6.2, 2.9], 1.6, legGirth);
      cone(
        `hind-${label}-foot`,
        "leg",
        [-4, 2, side * 5.9],
        [2.6, 1.4, side * 6],
        1.9,
        1.3,
        1,
        legGirth,
      );
      ball(`hind-${label}-paw`, "paw", [3.8, 1.35, side * 6], [2.5, 1.4, 1.8], 0.8, legGirth);
    }
    tail = [
      [-10.5, 4, 0],
      [-12.6, 1.9, 5],
      [-7.5, 1.6, 9],
      [0.5, 1.6, 9.8],
      [7, 1.7, 8.2],
      [10.8, 2.2, 5.6],
    ];
  } else {
    ball("ribcage", "torso", [5.4, 20.4, 0], [9, 7.3, 6], 3);
    cone("belly", "torso", [6, 19.4, 0], [-8, 20, 0], 6.4, 6, 3);
    ball("hips", "torso", [-8.8, 20.6, 0], [7, 6.9, 6], 3);
    cone("neck", "neck", [10, 22.6, 0], [15.6, 28, 0], 5, 3.7, 2.4);
    neckTop = [17.8, 30.6, 0];
    const walking = request.pose === "walk";
    for (const side of [-1, 1]) {
      const label = side < 0 ? "left" : "right";
      const front = walking ? 0 : side < 0 ? -1.3 : 1.2;
      // the paws land one after another: hind, then the fore on the same side, then the other side
      const gait = (phase: number) => {
        const t = ((request.step ?? 0) + phase) % 1,
          reach = 3.4;
        if (!walking) return { move: 0, lift: 0 };
        return t < 0.25
          ? { move: reach * (-1 + 8 * t), lift: Math.sin((t / 0.25) * Math.PI) * reach * 0.75 }
          : { move: reach * (1 - (2 * (t - 0.25)) / 0.75), lift: 0 };
      };
      const hindStep = gait(side < 0 ? 0 : 0.5),
        foreStep = gait(side < 0 ? 0.25 : 0.75);
      // how much of the step each joint takes: none at the body, all of it at the paw
      const f = (p: Vec3, w: number): Vec3 => [p[0] + foreStep.move * w, p[1] + foreStep.lift * w, p[2]];
      const h = (p: Vec3, w: number): Vec3 => [p[0] + hindStep.move * w, p[1] + hindStep.lift * w, p[2]];
      cone(
        `front-${label}-upper-leg`,
        "leg",
        [9.4, 19.5, side * 3.4],
        f([9 + front * 0.5, 11.5, side * 3.5], 0.45),
        3.1,
        1.95,
        1.4,
        legGirth,
      );
      cone(
        `front-${label}-lower-leg`,
        "leg",
        f([9 + front * 0.5, 11.5, side * 3.5], 0.45),
        f([10 + front, 2.6, side * 3.4], 1),
        1.95,
        1.4,
        0.8,
        legGirth,
      );
      ball(
        `front-${label}-paw`,
        "paw",
        f([11 + front, 1.45, side * 3.4], 1),
        [2.5, 1.55, 1.9],
        0.9,
        legGirth,
      );
      cone(
        `hind-${label}-thigh`,
        "leg",
        [-9, 19.4, side * 3.6],
        h([-5.6 - front, 12.4, side * 4], 0.3),
        4.6,
        2.5,
        1.8,
        legGirth,
      );
      cone(
        `hind-${label}-shin`,
        "leg",
        h([-5.6 - front, 12.4, side * 4], 0.3),
        h([-12.2 - front, 7.2, side * 3.8], 0.65),
        2.4,
        1.7,
        0.9,
        legGirth,
      );
      cone(
        `hind-${label}-hock`,
        "leg",
        h([-12.2 - front, 7.2, side * 3.8], 0.65),
        h([-10.8 - front, 2.2, side * 3.7], 1),
        1.7,
        1.55,
        0.8,
        legGirth,
      );
      ball(
        `hind-${label}-paw`,
        "paw",
        h([-9.6 - front, 1.4, side * 3.7], 1),
        [2.6, 1.45, 1.9],
        0.8,
        legGirth,
      );
    }
    tail = [
      [-14.6, 23, 0],
      [-19.5, 25.4, 0],
      [-22.6, 30, 0],
      [-22.8, 35.6, 0.4],
      [-20.8, 39.8, 0.9],
      [-18.2, 41, 1.2],
    ];
  }

  // tail: a smooth chain through the control points
  const spline = (t: number): Vec3 => {
    const n = tail.length - 1;
    const i = Math.min(n - 1, Math.floor(t * n));
    const f = t * n - i;
    const p0 = tail[Math.max(0, i - 1)],
      p1 = tail[i],
      p2 = tail[i + 1],
      p3 = tail[Math.min(n, i + 2)];
    const at = (k: number) =>
      0.5 *
      (2 * p1[k] +
        (p2[k] - p0[k]) * f +
        (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * f * f +
        (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * f * f * f);
    return [at(0), at(1), at(2)];
  };
  const root = tail[0];
  const reach = (p: Vec3): Vec3 => [
    root[0] + (p[0] - root[0]) * shape.tail,
    root[1] + (p[1] - root[1]) * (sit ? 1 : shape.tail),
    root[2] + (p[2] - root[2]) * shape.tail,
  ];
  const thin = request.variant === "african-wildcat" ? 0.86 : shape.fluff > 1 ? 1.15 : 1;
  for (let k = 0; k < 12; k++) {
    const a = k / 12,
      b = (k + 1) / 12;
    cone(
      `tail-${k + 1}`,
      "tail",
      reach(spline(a)),
      reach(spline(b)),
      (1.85 - 0.65 * a) * thin,
      (1.85 - 0.65 * b) * thin,
      0.5,
      1,
      { span: [a, b] },
    );
  }

  // the head, described around its own centre
  const centre = place(neckTop);
  const H = S * shape.head;
  const at = (x: number, y: number, z: number): Vec3 => [
    centre[0] + x * H,
    centre[1] + y * H,
    centre[2] + z * H,
  ];
  const lump = (name: string, group: Group, c: Vec3, r: Vec3, blend: number) =>
    parts.push({
      name,
      group,
      a: at(...c),
      radii: [r[0] * H, r[1] * H, r[2] * H],
      blend: blend * H,
    });
  lump("skull", "head", [0, 0, 0], [4.9, 4.7, 5.3], 2);
  lump("left-cheek", "head", [0.9, -1.5, -2.6], [3, 2.3, 2.7 * shape.jowl], 1.6);
  lump("right-cheek", "head", [0.9, -1.5, 2.6], [3, 2.3, 2.7 * shape.jowl], 1.6);
  lump("muzzle", "muzzle", [3.9, -1.85, 0], [1.9, 1.65, 2.5], 1.1);
  lump("left-whisker-pad", "muzzle", [4.85, -2.05, -0.95], [1.15, 1.05, 1.3], 0.5);
  lump("right-whisker-pad", "muzzle", [4.85, -2.05, 0.95], [1.15, 1.05, 1.3], 0.5);
  lump("chin", "muzzle", [3.5, -3.25, 0], [1.3, 1.05, 1.5], 0.7);
  parts.push({
    name: "nose-bridge",
    group: "head",
    a: at(3.1, 0.2, 0),
    b: at(5.25, -0.95, 0),
    r1: 1.45 * H,
    r2: 0.8 * H,
    blend: 1 * H,
  });
  lump("left-eye", "head", [4.08, 0.45, -2.15], [1.1, 0.95 * shape.eye, 1.15 * shape.eye], 0.45);
  lump("right-eye", "head", [4.08, 0.45, 2.15], [1.1, 0.95 * shape.eye, 1.15 * shape.eye], 0.45);
  const ears: { base: Vec3; tip: Vec3 }[] = [];
  for (const side of [-1, 1]) {
    const base: Vec3 = [-0.2, 2.9, side * 2.9];
    const tip: Vec3 = [
      base[0] - 0.4 * shape.ear,
      base[1] + 5.3 * shape.ear,
      base[2] + side * 1.8 * shape.ear,
    ];
    ears.push({ base: at(...base), tip: at(...tip) });
    parts.push({
      name: `${side < 0 ? "left" : "right"}-ear`,
      group: "ear",
      a: at(...base),
      b: at(...tip),
      r1: 2.55 * H * shape.ear,
      r2: 0.3 * H,
      flatX: 0.5,
      blend: 0.8 * H,
    });
  }

  const whiskers: Vec3[][] = [];
  const curve = (from: Vec3, mid: Vec3, to: Vec3) =>
    Array.from({ length: 15 }, (_, k) => {
      const t = k / 14,
        u = 1 - t;
      return at(
        ...([0, 1, 2].map((i) => u * u * from[i] + 2 * u * t * mid[i] + t * t * to[i]) as Vec3),
      );
    });
  for (const side of [-1, 1]) {
    for (let k = 0; k < 6; k++) {
      const from: Vec3 = [5.25 - (k % 2) * 0.2, -1.6 - k * 0.2, side * (1.1 + (k % 3) * 0.35)];
      whiskers.push(
        curve(
          from,
          [from[0] + 0.9, from[1] + 0.9 - k * 0.22, side * 4.6],
          [from[0] + 0.4 - k * 0.3, from[1] + 0.5 - k * 0.85, side * (7.4 + (k % 3) * 0.7)],
        ),
      );
    }
  }

  const nose = at(5.95, -1.1, 0);
  const paint = (p: Vec3, n: Vec3, part: Part, clean = false): Surface => {
    const g = part.group;
    // canonical coordinates, so markings stay put on every variant
    const q: Vec3 = [p[0] / (S * shape.length), p[1] / S, p[2] / S];
    const h: Vec3 = [(p[0] - centre[0]) / H, (p[1] - centre[1]) / H, (p[2] - centre[2]) / H];
    const wob = noise(q[0] * 0.23 + 4, q[1] * 0.23, q[2] * 0.23) - 0.5;
    const fine = clean ? 0 : noise(q[0] * 1.7, q[1] * 1.7, q[2] * 1.7) - 0.5;
    const broken = 0.3 + 0.7 * step(0.3, 0.55, noise(q[0] * 0.6 + 9, q[1] * 0.6, q[2] * 0.6));
    const bands = (v: number, edge = 0.3) => step(edge, edge + 0.55, Math.sin(v) + fine * 1.15);

    let marks = 0;
    let flow: Vec3 = sit ? [-0.45, -0.9, 0] : [-1, -0.4, 0];
    let fur = 1.05;
    if (g === "torso" || g === "neck") {
      const along = sit ? q[0] * 0.55 + q[1] * 0.83 : q[0];
      marks =
        bands(along * 1.22 + wob * 6.5 + Math.abs(q[2]) * 0.12, 0.34) *
        broken *
        (1 - step(0.15, -0.6, n[1]));
      marks = Math.max(marks, step(1.9, 0.5, Math.abs(q[2])) * step(0.3, 0.75, sit ? -n[0] : n[1]));
    } else if (g === "leg" || g === "paw") {
      flow = [0.15, -1, 0];
      fur = g === "paw" ? 0.42 : 0.62;
      marks = g === "paw" ? 0 : bands(q[1] * 1.9 + wob * 8, 0.45) * broken * 0.85;
    } else if (g === "tail") {
      const along = part.b
        ? [part.b[0] - part.a[0], part.b[1] - part.a[1], part.b[2] - part.a[2]]
        : [1, 0, 0];
      flow = along as Vec3;
      fur = 1.3;
      const span = part.span!;
      const dx = along[0],
        dy = along[1],
        dz = along[2];
      const f = Math.min(
        1,
        Math.max(
          0,
          ((p[0] - part.a[0]) * dx + (p[1] - part.a[1]) * dy + (p[2] - part.a[2]) * dz) /
            (dx * dx + dy * dy + dz * dz),
        ),
      );
      const t = span[0] + (span[1] - span[0]) * f;
      marks = request.coat === "sand" && t < 0.55 ? 0 : bands(t * 34 + wob * 2, 0.1);
      marks = Math.max(marks, step(0.84, 0.9, t));
    } else if (g === "ear") {
      flow = [0, 1, 0];
      fur = 0.36;
    } else {
      flow = [p[0] - nose[0], p[1] - nose[1], p[2] - nose[2]];
      fur = h[0] > 2.6 ? 0.3 : h[1] < -0.5 ? 0.85 : 0.55;
      const brow = step(0.6, 1.9, h[1]) * step(-2, 0.5, h[0]);
      marks = bands(Math.abs(h[2]) * 2.7 + 1.9 + wob * 1.5, 0.15) * brow;
      const side =
        step(-2.4, -1.4, h[1]) *
        step(1.6, 0.6, h[1]) *
        step(3, 1.8, h[0]) *
        step(2.2, 3.4, Math.abs(h[2]));
      marks = Math.max(marks, bands((h[1] + h[0] * 0.3) * 3.1 + 0.6, 0.2) * side);
    }

    let color = mix(
      coat.base,
      coat.mark,
      Math.min(
        1,
        marks * coat.marks +
          (request.coat === "sand" && (g === "leg" || g === "tail") ? marks * 0.35 : 0),
      ),
    );
    // the darker saddle along the back
    color = mix(color, coat.mark, step(0.5, 1, n[1]) * (g === "torso" ? 0.22 * coat.marks : 0));
    let pale = 0;
    if (g === "torso" || g === "neck")
      pale = Math.max(
        step(-0.25, -0.92, n[1] + wob * 0.35),
        step(0.4, 1.15, n[0] + wob * 0.9 + fine * 0.35) *
          step(sit ? 1 : 8, sit ? 8 : 15, q[0]) *
          0.72,
      );
    if (g === "muzzle") pale = step(0.2, -0.9, h[1] + wob) * 0.95 + 0.05;
    if (g === "head") pale = step(-2.3, -3.4, h[1]) * step(1, 3, h[0]) * 0.8;
    if (g === "paw") pale = 0.3;
    if (request.coat === "tuxedo") {
      const bib = (g === "torso" || g === "neck") && n[0] + wob > 0.25 && q[0] > (sit ? 2.5 : 8);
      const muzzleWhite = h[1] + wob * 0.6 < -0.75 - Math.max(0, Math.abs(h[2]) - 0.9) * 0.55;
      const blaze = Math.abs(h[2]) < 0.7 * step(2.2, -0.4, h[1]) + wob * 0.2;
      const face = (g === "muzzle" || g === "head") && h[0] > 2.4 && (muzzleWhite || blaze);
      pale = bib || face || g === "paw" || (g === "leg" && q[1] < 4) ? 1 : 0;
    }
    color = mix(color, coat.pale, pale);

    // the African wildcat's tail ends in a black tip
    if (g === "tail" && request.coat === "sand")
      color = mix(color, [34, 26, 22], step(0.83, 0.88, (part.span![0] + part.span![1]) / 2));

    let innerEar = false;
    if (g === "ear") {
      const ear = ears[p[2] < centre[2] ? 0 : 1];
      const ax = ear.tip[0] - ear.base[0],
        ay = ear.tip[1] - ear.base[1],
        az = ear.tip[2] - ear.base[2];
      const t =
        ((p[0] - ear.base[0]) * ax + (p[1] - ear.base[1]) * ay + (p[2] - ear.base[2]) * az) /
        (ax * ax + ay * ay + az * az);
      const off = Math.abs(p[2] - (ear.base[2] + az * t)) / H;
      const inner =
        step(0.15, 0.45, n[0]) *
        step(1.9 * shape.ear * (1 - t) + 0.25, 1.1 * shape.ear * (1 - t), off) *
        step(0.1, 0.35, t);
      let back = mix(
        coat.earBack ?? mix(coat.base, coat.mark, 0.35),
        coat.base,
        step(0.2, 0.8, n[0]),
      );
      back = mix(back, coat.mark, step(0.72, 0.95, t) * 0.6 * coat.marks);
      color = mix(color, back, step(0.02, 0.4, t));
      if (inner > 0) {
        const tuft = step(0.62, 0.22, t + fine * 0.5);
        const pink: Vec3 = mix([176, 126, 114], coat.pale, tuft * 0.85 + Math.max(0, fine) * 0.8);
        color = mix(color, request.coat === "black" ? mix(pink, coat.base, 0.6) : pink, inner);
        fur = inner > 0.5 ? (tuft > 0.5 ? 0.75 : 0.14) : fur;
        innerEar = inner > 0.5;
      }
    }
    let crease = false;
    if (g === "paw" && n[0] > -0.1) {
      const dz = Math.abs(p[2] - part.a[2]) / S,
        dx = (p[0] - part.a[0]) / S;
      const groove = step(0.2, 0.06, Math.abs(dz - 0.55)) * step(0.9, 1.7, dx);
      color = mix(color, coat.mark, groove * 0.6);
      if (groove > 0.5) {
        fur = 0;
        crease = true;
      }
    }
    color = mix(color, [0, 0, 0], Math.max(0, -fine) * 0.2);
    color = mix(color, coat.pale, Math.max(0, fine) * 0.16);

    let feature: Feature = crease ? 5 : innerEar ? 7 : 0;
    if (g === "head" || g === "muzzle") {
      const side = Math.sign(h[2]) || 1;
      const from: Vec3 = [h[0] - 4.08, h[1] - 0.45, h[2] - side * 2.15];
      const far = Math.hypot(...from);
      if (far < 2.2 * shape.eye && h[0] > 2.2) {
        const d: Vec3 = [from[0] / far, from[1] / far, from[2] / far];
        const aim = Math.hypot(1, 0.34);
        const fx = 1 / aim,
          fz = (side * 0.34) / aim;
        const facing = d[0] * fx + d[2] * fz;
        const u = (d[0] * fz - d[2] * fx) * side; // across the eye, positive toward the nose
        const v = d[1] + u * 0.07;
        const w = 0.98 * shape.eye,
          tall = 0.93 * shape.eye * Math.max(0.2, 1 - 0.22 * (u / w) ** 2);
        const e = (u / w) ** 2 + (v / tall) ** 2;
        if (e < 1 && facing > 0.15 && far < 1.52 * shape.eye) {
          const pupil = request.variant === "kitten" ? 0.42 : 0.32;
          if (e > 0.85) {
            feature = 3;
            color = [48, 32, 22];
          } else if ((u / (pupil * shape.eye)) ** 2 + (v / (0.74 * shape.eye)) ** 2 < 1) {
            feature = 2;
            color = [14, 11, 10];
          } else {
            feature = 1;
            const spoke = noise(Math.atan2(v, u) * 7, side * 3, 0.5) - 0.5;
            color = mix(
              mix(eyeColor, [232, 196, 96], Math.max(0, 0.5 - e)),
              [58, 50, 20],
              Math.max(0, step(0.3, 0.8, e) * 0.55 + spoke * 0.45 + step(-0.05, 0.45, v) * 0.6),
            );
          }
          // one catchlight per eye, on the side the key light comes from
          const gx = fx,
            gy = 0.4,
            gz = fz + 0.34,
            gl = Math.hypot(gx, gy, gz);
          if ((d[0] * gx + d[1] * gy + d[2] * gz) / gl > 0.978) {
            feature = 6;
            color = [255, 255, 255];
          }
          fur = 0;
        } else if (e < 1.45 && facing > 0.2 && far < 1.45 * shape.eye) {
          color = mix(
            color,
            e < 1.2 ? [70, 50, 36] : coat.pale,
            e < 1.2 ? 0.45 : 0.3 * step(0.1, -0.3, v),
          );
          fur = 0.2;
        }
      }
      if (h[0] > 4.8) {
        const top = -0.72,
          bottom = -1.62;
        const half = 0.14 + (h[1] - bottom) * 0.82;
        if (h[1] < top && h[1] > bottom && Math.abs(h[2]) < half) {
          feature = 4;
          color = mix(
            coat.nose,
            [70, 36, 34],
            step(0.45, 0.05, Math.abs(Math.abs(h[2]) - 0.42) + Math.abs(h[1] + 1.05)),
          );
          fur = 0;
        }
      }
      if (h[0] > 3.2 && feature === 0) {
        const z = Math.abs(h[2]);
        const stem = z < 0.08 && h[1] <= -1.62 && h[1] > -2.3;
        const lip =
          z < 1.05 &&
          Math.abs(h[1] - (-2.3 - 0.22 * Math.sin((z / 1.05) * Math.PI) - z * 0.08)) < 0.085;
        if (stem || lip) {
          feature = 5;
          color = [74, 46, 40];
          fur = 0;
        }
      }
    }
    return { color, feature, fur: fur * S * shape.fluff, flow };
  };

  return { parts, unit: S, pivot: sit ? 0.4 * S * shape.length : 0, paint, whiskers };
}

/** One call from loose words to a picture. */
export function renderCat(
  input: Record<string, unknown>,
  size: Omit<RenderOptions, "look" | "turn">,
): Picture & { request: CatRequest; notes: string[] } {
  const { request, notes } = resolveCat(input);
  const picture = renderCreature(buildCat(request), {
    ...size,
    turn: request.turn,
    look: request.look,
  });
  return { ...picture, request, notes };
}
