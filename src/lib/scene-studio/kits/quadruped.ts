/**
 * One body rig for every four-legged animal. Species are data (species.ts); this file turns a species, a variant and a
 * pose into labelled parts and colours, and kit-render.ts draws them in any look at any turn angle.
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
import { SPECIES } from "./species.ts";
import type { Coat, Extra, Species } from "./species.ts";

export interface AnimalShape {
  species: string;
  variant: "male" | "female" | "young" | "giant";
  form?: string;
  coat?: string;
  pose: "stand" | "walk";
  /** Where in the walk cycle, 0..1. */
  step: number;
}

const TOP = 25;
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
const toward = (a: Vec3, b: Vec3, t: number): Vec3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const unit = (x: number, y: number, z: number): Vec3 => {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};

/** Nearest and second-nearest random spot: the basis of spots, rosettes and giraffe patches. */
function cells(x: number, y: number, z: number): [number, number, number] {
  const xi = Math.floor(x),
    yi = Math.floor(y),
    zi = Math.floor(z);
  let first = 9,
    second = 9,
    id = 0;
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      for (let k = -1; k <= 1; k++) {
        const cx = xi + i,
          cy = yi + j,
          cz = zi + k;
        const d = Math.hypot(
          cx + noise(cx * 7.13 + 0.5, cy * 3.7, cz * 5.9) - x,
          cy + noise(cx * 2.3, cy * 9.1 + 0.5, cz * 4.3) - y,
          cz + noise(cx * 5.7, cy * 1.9, cz * 8.3 + 0.5) - z,
        );
        if (d < first) {
          second = first;
          first = d;
          id = noise(cx * 4.1 + 2, cy * 6.7, cz * 2.9);
        } else if (d < second) second = d;
      }
    }
  }
  return [first, second, id];
}

/** Smooth curve through control points. */
function curve(points: Vec3[], t: number): Vec3 {
  const n = points.length - 1;
  const i = Math.min(n - 1, Math.floor(t * n));
  const f = t * n - i;
  const p0 = points[Math.max(0, i - 1)],
    p1 = points[i],
    p2 = points[i + 1],
    p3 = points[Math.min(n, i + 2)];
  const at = (k: number) =>
    0.5 *
    (2 * p1[k] +
      (p2[k] - p0[k]) * f +
      (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * f * f +
      (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * f * f * f);
  return [at(0), at(1), at(2)];
}

/** Species after its form and variant are applied. */
export function shapeOf(request: Pick<AnimalShape, "species" | "variant" | "form" | "coat">) {
  const base = SPECIES[request.species];
  const species: Species = { ...base, ...(request.form ? base.forms?.[request.form] : undefined) };
  const coat: Coat = (request.coat ? species.coats?.[request.coat] : undefined) ?? species.coat;
  const young = request.variant === "young";
  const female = request.variant === "female";
  const size = { male: 1, female: 0.91, young: 0.52, giant: 2 }[request.variant];
  let extras: Extra[] = species.extras ?? [];
  if (female)
    extras = extras.filter(
      (e) =>
        e !== "lion-mane" &&
        e !== "palm-antlers" &&
        (e !== "antlers" || request.species === "reindeer") &&
        !(species.femaleHornless && /horns/.test(e)),
    );
  if (young)
    extras = extras.filter(
      (e) =>
        ![
          "lion-mane",
          "antlers",
          "cow-horns",
          "goat-horns",
          "nose-horns",
          "tusks",
          "beard",
          "straight-horns",
          "lyre-horns",
          "spiral-horns",
          "wide-horns",
          "curl-horns",
          "palm-antlers",
          "upper-tusks",
          "warts",
        ].includes(e),
    );
  const s: Species = { ...species, extras, coat };
  if (young) {
    const [len, chest, waist, rump, width] = species.body;
    s.body = [len * 0.82, chest * 0.9, waist * 0.92, rump * 0.9, width];
    s.head = [
      species.head[0] * 1.28,
      species.head[1] * 0.7,
      species.head[2] * 1.05,
      species.head[3] * 0.65,
    ];
    s.neck = [
      species.neck[0] * 0.72,
      species.neck[1],
      species.neck[2] * 0.9,
      species.neck[3] * 1.08,
    ];
    s.eye = [species.eye[0] * 1.02, species.eye[1], species.eye[2], species.eye[3]];
    s.ears = [species.ears[0], species.ears[1] * 1.02];
    s.fur = species.fur * 1.25;
  }
  if (female && !extras.includes("quills")) s.horn = (species.horn ?? 1) * 0.6;
  return { species: s, scale: (species.cm / (species.stance ?? TOP)) * size };
}

interface Eye {
  at: Vec3;
  aim: Vec3;
  right: Vec3;
  r: number;
}
interface Ear {
  base: Vec3;
  tip: Vec3;
}

export function buildAnimal(request: AnimalShape): Creature {
  const { species: sp, scale: S } = shapeOf(request);
  const coat = sp.coat;
  const has = (e: Extra) => sp.extras!.includes(e);
  const [len, chest, waist, rump, width] = sp.body;
  const parts: Part[] = [];
  const cone = (
    name: string,
    group: Group,
    a: Vec3,
    b: Vec3,
    r1: number,
    r2: number,
    blend = 1.4,
    extra: Partial<Part> = {},
  ) => {
    const part: Part = { name, group, a, b, r1, r2, blend, ...extra };
    parts.push(part);
    return part;
  };
  const ball = (name: string, group: Group, c: Vec3, radii: Vec3, blend = 2) => {
    const part: Part = { name, group, a: c, radii, blend };
    parts.push(part);
    return part;
  };
  const chain = (
    name: string,
    group: Group,
    points: Vec3[],
    r1: number,
    r2: number,
    pieces: number,
    blend = 0.4,
    span = false,
  ) => {
    for (let k = 0; k < pieces; k++) {
      const a = k / pieces,
        b = (k + 1) / pieces;
      cone(
        `${name}-${k + 1}`,
        group,
        curve(points, a),
        curve(points, b),
        r1 + (r2 - r1) * a,
        r1 + (r2 - r1) * b,
        blend,
        span ? { span: [a, b] } : {},
      );
    }
  };

  // torso
  const fx = len / 2,
    hx = -len / 2;
  const back = sp.stance ?? TOP;
  const fy = back - chest,
    by = back + (sp.slope ?? 0) - rump;
  const chestAt: Vec3 = [fx - chest * 0.25, fy, 0];
  const rumpAt: Vec3 = [hx + rump * 0.25, by, 0];
  ball("chest", "torso", chestAt, [chest * 1.02, chest, chest * width], 3);
  cone(
    "belly",
    "torso",
    [chestAt[0], fy + (chest - waist) * 0.75, 0],
    [rumpAt[0], by + (rump - waist) * 0.75, 0],
    waist * Math.min(1, width + 0.06),
    waist * Math.min(1, width),
    3,
  );
  ball("hips", "torso", rumpAt, [rump * 1.04, rump, rump * width], 3);
  if (has("hump"))
    ball(
      "hump",
      "torso",
      request.species === "camel"
        ? [-len * 0.04, back - 0.2, 0]
        : [len * 0.24, back - chest * 0.3, 0],
      request.species === "camel"
        ? [len * 0.3, chest * 1.02, chest * width * 0.6]
        : [len * 0.3, chest * 0.56, chest * width * 0.66],
      3,
    );

  // legs
  const [top, low, foot] = sp.legs;
  const elbow = back - 2 * chest + Math.min(2, chest * 0.3);
  const walking = request.pose === "walk";
  const stride = (back - chest) * 0.22;
  const paws: { name: string; at: Vec3 }[] = [];
  for (const [end, side, phase] of [
    ["hind", -1, 0],
    ["front", -1, 0.25],
    ["hind", 1, 0.5],
    ["front", 1, 0.75],
  ] as const) {
    const label = `${end}-${side < 0 ? "left" : "right"}`;
    const t = (request.step + phase) % 1;
    const swing = t < 0.25;
    const move = !walking
      ? end === "front"
        ? side * 0.6
        : -side * 0.6
      : swing
        ? stride * (-1 + 8 * t)
        : stride * (1 - (2 * (t - 0.25)) / 0.75);
    const lift = walking && swing ? Math.sin((t / 0.25) * Math.PI) * stride * 0.55 : 0;
    const x = end === "front" ? fx : hx;
    const y = end === "front" ? fy : by;
    const z = side * (end === "front" ? chest : rump) * width * 0.56;
    const j = (px: number, py: number, w: number): Vec3 => [x + px + move * w, py + lift * w, z];
    const footR = foot === "column" ? low * 1.12 : foot === "paw" ? low * 1.2 : low * 1.05;
    let ankle: Vec3;
    if (foot === "column") {
      const mid = j(end === "front" ? 0.2 : 0.6, y * 0.48, 0.5);
      ankle = j(0, footR * 0.9, 1);
      cone(`${label}-upper-leg`, "leg", j(0, y - 1, 0), mid, top, (top + low) / 2, 2);
      cone(`${label}-lower-leg`, "leg", mid, ankle, (top + low) / 2, low, 0.8);
      ball(`${label}-paw`, "paw", j(0.4, footR * 0.72, 1), [footR, footR * 0.75, footR], 0.6);
    } else if (end === "front") {
      const knee = j(-0.3, foot === "hoof" ? elbow * 0.55 : elbow, foot === "hoof" ? 0.55 : 0.3);
      ankle = j(0.4, foot === "hoof" ? low * 3.2 : low * 1.9, 0.92);
      const shoulder = j(-0.2, y, 0);
      if (foot === "hoof") {
        const above = j(-0.5, elbow, 0.15);
        cone(`${label}-shoulder`, "leg", shoulder, above, top, top * 0.62, 1.8);
        cone(`${label}-upper-leg`, "leg", above, knee, top * 0.6, low * 1.1, 0.8);
      } else cone(`${label}-upper-leg`, "leg", shoulder, knee, top, (top + low) / 2.1, 1.6);
      cone(
        `${label}-lower-leg`,
        "leg",
        knee,
        ankle,
        foot === "hoof" ? low : (top + low) / 2.2,
        low,
        0.6,
      );
    } else {
      const stifle = j(y * 0.17, Math.max(elbow * (foot === "hoof" ? 1.0 : 0.82), y * 0.42), 0.3);
      const hock = j(-y * (foot === "hoof" ? 0.14 : 0.2), y * (foot === "hoof" ? 0.34 : 0.27), 0.7);
      ankle = j(
        -y * (foot === "hoof" ? 0.07 : 0.09),
        foot === "hoof" ? low * 3.2 : low * 1.7,
        0.95,
      );
      cone(`${label}-thigh`, "leg", j(0.5, y - 0.5, 0), stifle, top * 1.45, (top + low) / 1.9, 2);
      cone(`${label}-shin`, "leg", stifle, hock, (top + low) / 2.1, low * 1.15, 0.8);
      cone(`${label}-hock`, "leg", hock, ankle, low * 1.15, low, 0.6);
    }
    if (foot === "paw") {
      const at: Vec3 = [ankle[0] + low * 0.8, footR * 0.66 + lift, z];
      cone(`${label}-pastern`, "leg", ankle, at, low, low * 1.05, 0.5);
      ball(`${label}-paw`, "paw", at, [footR * 1.12, footR * 0.7, footR * 0.92], 0.7);
      paws.push({ name: `${label}-paw`, at });
    } else if (foot === "hoof") {
      const fetlock: Vec3 = [ankle[0] + 0.1, ankle[1] - low * 0.4, z];
      const hoof: Vec3 = [ankle[0] + low * 0.4, low * 2.0 + lift, z];
      ball(`${label}-fetlock`, "leg", fetlock, [low * 1.15, low * 1.1, low * 1.1], 0.5);
      cone(`${label}-pastern`, "leg", fetlock, hoof, low * 0.95, low * 0.9, 0.4);
      ball(
        `${label}-hoof`,
        "horn",
        [hoof[0] + low * 0.3, low * 1.02 + lift, z],
        [low * 1.5, low * 1.02, low * 1.32],
        0.12,
      );
      cone(
        `${label}-coronet`,
        "horn",
        hoof,
        [hoof[0] + low * 0.3, low * 1.1 + lift, z],
        low * 0.95,
        low * 1.15,
        0.3,
      );
    }
  }

  // neck and head
  const [neckLen, neckDeg, neckBase, neckTopR] = sp.neck;
  const lean = (neckDeg * Math.PI) / 180;
  const neckFrom: Vec3 = [fx + chest * 0.2, fy + chest * 0.28, 0];
  const neckTo: Vec3 = [
    neckFrom[0] + Math.cos(lean) * (neckLen + chest * 0.3),
    neckFrom[1] + Math.sin(lean) * (neckLen + chest * 0.3),
    0,
  ];
  if (sp.sag) {
    // a camel's neck dips forward before it rises
    const dip: Vec3 = add(
      toward(neckFrom, neckTo, 0.46),
      Math.sin(lean) * sp.sag,
      -Math.cos(lean) * sp.sag,
      0,
    );
    cone("neck", "neck", neckFrom, dip, neckBase, (neckBase + neckTopR) / 2, 2.6);
    cone("upper-neck", "neck", dip, neckTo, (neckBase + neckTopR) / 2, neckTopR, 1.6);
  } else cone("neck", "neck", neckFrom, neckTo, neckBase, neckTopR, 2.6);
  const [R, muzzleLen, muzzleR, drop] = sp.head;
  const C: Vec3 = [neckTo[0] + R * 0.35, neckTo[1] + R * 0.18, 0];
  const skullParts = parts.length;
  ball("skull", "head", C, [R, R * 0.93, R * 0.92], 1.8);
  const felid = sp.nose === "cat";
  const trunk = has("trunk");
  let nose: Vec3 = add(C, R, -R * 0.3, 0);
  if (!trunk) {
    const from = add(C, R * 0.4, -R * 0.24 - drop * 0.12, 0);
    const to = add(C, R * 0.62 + muzzleLen, -R * 0.3 - drop, 0);
    cone("muzzle", "muzzle", from, to, muzzleR * 1.22, muzzleR, 1.2);
    cone(
      "jaw",
      "muzzle",
      add(C, R * 0.05, -R * 0.55, 0),
      add(to, -muzzleR * 0.45, -muzzleR * 0.52, 0),
      R * 0.42,
      muzzleR * 0.55,
      0.8,
    );
    const forward = unit(to[0] - from[0], to[1] - from[1], 0);
    nose = add(to, forward[0] * muzzleR * 0.92, forward[1] * muzzleR * 0.92 + muzzleR * 0.14, 0);
    if (sp.nose === "grazer" && sp.legs[2] === "hoof")
      ball("cheek", "head", add(C, R * 0.28, -R * 0.55, 0), [R * 0.82, R * 0.78, R * 0.62], 1.4);
    if (felid) {
      for (const side of [-1, 1])
        ball(
          `${side < 0 ? "left" : "right"}-whisker-pad`,
          "muzzle",
          add(to, muzzleR * 0.32, -muzzleR * 0.25, side * muzzleR * 0.5),
          [muzzleR * 0.66, muzzleR * 0.6, muzzleR * 0.66],
          0.4,
        );
      for (const side of [-1, 1])
        ball(
          `${side < 0 ? "left" : "right"}-cheek`,
          "head",
          add(C, R * 0.14, -R * 0.33, side * R * 0.52),
          [R * 0.62, R * 0.52, R * 0.55],
          1.3,
        );
    }
    if (sp.nose === "disc") {
      ball(
        "snout-disc",
        "muzzle",
        add(to, muzzleR * 0.75, 0, 0),
        [muzzleR * 0.34, muzzleR * 1.08, muzzleR * 1.08],
        0.25,
      );
      nose = add(to, muzzleR * 1.1, 0, 0);
    }
  } else {
    ball("brow", "head", add(C, R * 0.25, R * 0.38, 0), [R * 0.72, R * 0.66, R * 0.84], 2);
    const points = [
      add(C, R * 0.5, -R * 0.15, 0),
      add(C, R * 1.12, -R * 0.9, 0),
      add(C, R * 1.2, -R * 2.0, 0),
      add(C, R * 1.05, -R * 2.9, 0),
      add(C, R * 1.45, -R * 3.3, 0),
    ];
    chain("trunk", "muzzle", points, muzzleR, muzzleR * 0.38, 12, 0.5);
    ball("jaw", "muzzle", add(C, R * 0.3, -R * 0.72, 0), [R * 0.5, R * 0.3, R * 0.42], 1.2);
    nose = points[points.length - 1];
  }

  // eyes, seated on the finished head
  const head = parts.slice(skullParts);
  const [eyeSize, eyeColor, pupil, set] = sp.eye;
  const eyes: Eye[] = [];
  const er = R * 0.21 * eyeSize * (R < 3 ? 1.12 : 1);
  for (const side of [-1, 1]) {
    const dir = set === "front" ? unit(0.76, 0.3, side * 0.56) : unit(0.42, 0.26, side * 0.87);
    const hit = surfacePoint(head, C, dir, R * 4);
    const at = add(hit, -dir[0] * er * 0.42, -dir[1] * er * 0.42, -dir[2] * er * 0.42);
    const aim = set === "front" ? unit(1, 0.04, side * 0.4) : unit(0.55, 0.04, side);
    eyes.push({ at, aim, right: unit(aim[2], 0, -aim[0]), r: er });
    ball(`${side < 0 ? "left" : "right"}-eye`, "head", at, [er, er, er], er * 0.3);
  }

  // ears
  const [earType, E] = sp.ears;
  const ears: Ear[] = [];
  for (const side of [-1, 1]) {
    const name = `${side < 0 ? "left" : "right"}-ear`;
    const sideways = earType === "flop" || earType === "leaf" || earType === "fan";
    const hit = surfacePoint(
      head,
      C,
      sideways ? unit(-0.25, 0.62, side * 0.75) : unit(-0.18, 0.82, side * 0.56),
      R * 4,
    );
    const base = toward(hit, C, 0.12);
    let tip: Vec3;
    if (earType === "point") {
      tip = add(base, -E * 0.08, E * 0.94, side * E * 0.3);
      cone(name, "ear", base, tip, E * 0.44, E * 0.06, 0.7, { flatX: 0.5 });
    } else if (earType === "round") {
      tip = add(base, 0, E * 0.82, side * E * 0.3);
      ball(
        name,
        "ear",
        add(base, 0, E * 0.34, side * E * 0.12),
        [E * 0.3, E * 0.55, E * 0.55],
        0.6,
      );
    } else if (earType === "long") {
      tip = add(base, -E * 0.22, E * 0.95, side * E * 0.2);
      const mid = toward(base, tip, 0.62);
      cone(name, "ear", base, mid, E * 0.11, E * 0.19, 0.6, { flatX: 0.45 });
      cone(`${name}-tip`, "ear", mid, tip, E * 0.19, E * 0.05, 0.3, { flatX: 0.45 });
    } else if (earType === "flop") {
      tip = add(base, E * 0.12, -E * 0.82, side * E * 0.45);
      cone(name, "ear", base, tip, E * 0.24, E * 0.32, 0.5, { flatX: 0.5 });
    } else if (earType === "leaf") {
      tip = add(base, -E * 0.18, E * (request.species === "pig" ? 0.6 : 0.34), side * E * 0.92);
      if (request.species === "pig") tip = add(base, E * 0.45, E * 0.5, side * E * 0.6);
      const mid = toward(base, tip, 0.55);
      cone(name, "ear", base, mid, E * 0.16, E * 0.27, 0.5, { flatX: 0.5 });
      cone(`${name}-tip`, "ear", mid, tip, E * 0.27, E * 0.04, 0.3, { flatX: 0.5 });
    } else {
      const c = add(base, -R * 0.45, -R * 0.62, side * E * 0.56);
      tip = add(c, 0, E, side * E * 0.4);
      ball(name, "ear", c, [E * 0.11, E * 0.98, E * 0.7], 0.5);
      ball(
        `${name}-lobe`,
        "ear",
        add(c, 0, -E * 0.62, -side * E * 0.18),
        [E * 0.1, E * 0.55, E * 0.42],
        1,
      );
    }
    ears.push({ base, tip });
  }

  // extras
  const horn = sp.horn ?? 1;
  const crown = (side: number, back = 0.1) =>
    toward(surfacePoint(head, C, unit(-back, 0.9, side * 0.4), R * 4), C, 0.15);
  for (const side of [-1, 1]) {
    const tag = side < 0 ? "left" : "right";
    const horns = (points: Vec3[], r1: number, r2: number) =>
      chain(`${tag}-horn`, "horn", points, r1, r2, 10, 0.18);
    if (has("straight-horns")) {
      const a = crown(side, 0.15),
        k = R * 2.6 * horn;
      horns(
        [
          a,
          add(a, -k * 0.32, k * 0.62, side * k * 0.1),
          add(a, -k * 0.72, k * 1.2, side * k * 0.2),
        ],
        R * 0.15,
        R * 0.025,
      );
    }
    if (has("lyre-horns")) {
      const a = crown(side, 0.1),
        k = R * 2 * horn;
      horns(
        [
          a,
          add(a, -k * 0.2, k * 0.4, side * k * 0.22),
          add(a, -k * 0.38, k * 0.72, side * k * 0.34),
          add(a, -k * 0.24, k * 1.05, side * k * 0.22),
        ],
        R * 0.17,
        R * 0.03,
      );
    }
    if (has("spiral-horns")) {
      const a = crown(side, 0.1),
        k = R * 2.8 * horn;
      horns(
        Array.from({ length: 11 }, (_, i) => {
          const t = i / 10;
          return add(
            a,
            -k * 0.4 * t + Math.sin(t * 9) * k * 0.11,
            k * 1.05 * t,
            side * (k * 0.36 * t + (1 - Math.cos(t * 9)) * k * 0.09),
          );
        }),
        R * 0.2,
        R * 0.03,
      );
    }
    if (has("wide-horns")) {
      const a = crown(side, 0.05),
        k = R * 1.25 * horn;
      horns(
        [
          a,
          add(a, -k * 0.05, -k * 0.18, side * k * 0.66),
          add(a, -k * 0.22, 0, side * k * 1.12),
          add(a, -k * 0.28, k * 0.56, side * k * 0.98),
        ],
        R * 0.28,
        R * 0.04,
      );
    }
    if (has("curl-horns")) {
      const a = crown(side, 0.25),
        k = R * 1.5 * horn;
      horns(
        Array.from({ length: 9 }, (_, i) => {
          const t = i / 8,
            turn = Math.PI / 2 + t * Math.PI * 1.65;
          return add(
            a,
            -k * 0.2 + Math.cos(turn) * k * 0.56,
            -k * 0.55 + Math.sin(turn) * k * 0.56,
            side * t * k * 0.5,
          );
        }),
        R * 0.33,
        R * 0.07,
      );
    }
    if (has("palm-antlers")) {
      const a = crown(side, 0.2),
        k = R * 1.9 * horn;
      const palm = add(a, -k * 0.25, k * 0.55, side * k * 0.85);
      chain(
        `${tag}-antler`,
        "horn",
        [a, add(a, -k * 0.1, k * 0.2, side * k * 0.45), palm],
        R * 0.2,
        R * 0.16,
        5,
        0.3,
      );
      ball(
        `${tag}-antler-palm`,
        "horn",
        add(palm, 0, k * 0.2, side * k * 0.16),
        [k * 0.44, k * 0.34, k * 0.09],
        0.4,
      );
      for (let i = 0; i < 5; i++) {
        const t = i / 4 - 0.5;
        const from = add(palm, t * k * 0.7, k * 0.42, side * k * 0.18);
        cone(
          `${tag}-antler-tine-${i + 1}`,
          "horn",
          from,
          add(from, t * k * 0.3, k * 0.36, side * k * 0.06),
          R * 0.1,
          R * 0.03,
          0.3,
        );
      }
    }
    if (has("upper-tusks")) {
      const a = add(nose, -muzzleR * 1.2, -muzzleR * 0.45, side * muzzleR * 0.92);
      chain(
        `${tag}-tusk`,
        "horn",
        [
          a,
          add(a, muzzleR * 0.55, muzzleR * 0.1, side * muzzleR * 0.7),
          add(a, muzzleR * 0.35, muzzleR * 1.1 * horn, side * muzzleR * 0.9),
        ],
        muzzleR * 0.24,
        muzzleR * 0.05,
        7,
        0.12,
      );
    }
    if (has("warts"))
      ball(
        `${tag}-wart`,
        "head",
        add(C, R * 0.5, -R * 0.28, side * R * 0.82),
        [R * 0.24, R * 0.2, R * 0.3],
        0.4,
      );
    if (has("cow-horns")) {
      const a = crown(side);
      const k = R * horn;
      chain(
        `${tag}-horn`,
        "horn",
        [
          a,
          add(a, 0, k * 0.2, side * k * 0.55),
          add(a, k * 0.06, k * 0.6, side * k * 0.85),
          add(a, k * 0.2, k * 0.95, side * k * 0.8),
        ],
        R * 0.16 * Math.sqrt(horn),
        R * 0.03,
        8,
        0.2,
      );
    }
    if (has("goat-horns")) {
      const a = crown(side, 0.05);
      const k = R * 1.5 * horn;
      chain(
        `${tag}-horn`,
        "horn",
        [
          a,
          add(a, -k * 0.15, k * 0.55, side * k * 0.14),
          add(a, -k * 0.55, k * 0.75, side * k * 0.3),
          add(a, -k * 0.95, k * 0.55, side * k * 0.45),
        ],
        R * 0.19,
        R * 0.04,
        9,
        0.2,
      );
    }
    if (has("antlers")) {
      const a = crown(side, 0.2);
      const k = R * 2.2 * horn;
      const beam: Vec3[] = [
        a,
        add(a, -k * 0.2, k * 0.55, side * k * 0.34),
        add(a, -k * 0.34, k * 1.05, side * k * 0.6),
        add(a, -k * 0.2, k * 1.5, side * k * 0.55),
      ];
      chain(`${tag}-antler`, "horn", beam, R * 0.17, R * 0.055, 9, 0.2);
      for (const [i, t] of [0.16, 0.48, 0.76].entries()) {
        const from = curve(beam, t);
        chain(
          `${tag}-antler-tine-${i + 1}`,
          "horn",
          [
            from,
            add(from, k * 0.24, k * 0.16, side * k * 0.03),
            add(from, k * 0.34, k * 0.42, side * k * 0.04),
          ],
          R * 0.1,
          R * 0.03,
          3,
          0.15,
        );
      }
    }
    if (has("ossicones")) {
      const a = crown(side, 0.25);
      cone(
        `${tag}-ossicone`,
        "head",
        a,
        add(a, -R * 0.2, R * 0.95, side * R * 0.12),
        R * 0.17,
        R * 0.14,
        0.4,
      );
      ball(
        `${tag}-ossicone-tip`,
        "mane",
        add(a, -R * 0.2, R * 1.0, side * R * 0.12),
        [R * 0.23, R * 0.2, R * 0.23],
        0.15,
      );
    }
    if (has("tusks")) {
      const a = add(C, R * 0.72, -R * 0.6, side * R * 0.42);
      const k = R * horn;
      chain(
        `${tag}-tusk`,
        "horn",
        [
          a,
          add(a, k * 0.45, -k * 0.85, side * k * 0.14),
          add(a, k * 1.05, -k * 1.3, side * k * 0.1),
          add(a, k * 1.65, -k * 1.15, -side * k * 0.04),
        ],
        R * 0.14,
        R * 0.035,
        10,
        0.15,
      );
    }
  }
  if (has("two-humps"))
    for (const [i, at] of [0.2, -0.22].entries())
      ball(
        `hump-${i + 1}`,
        "torso",
        [len * at, back + chest * 0.12, 0],
        [len * 0.19, chest * 0.85, chest * width * 0.55],
        1.8,
      );
  if (has("snout"))
    chain(
      "snout",
      "muzzle",
      [
        add(nose, -muzzleR * 0.6, 0, 0),
        add(nose, muzzleR * 0.7, -muzzleR * 0.35, 0),
        add(nose, muzzleR * 0.9, -muzzleR * 1.4, 0),
      ],
      muzzleR * 0.72,
      muzzleR * 0.4,
      5,
      0.5,
    );
  if (sp.nose === "bill")
    ball(
      "bill",
      "horn",
      add(nose, muzzleR * 0.35, -muzzleR * 0.15, 0),
      [muzzleR * 1.6, muzzleR * 0.48, muzzleR * 1.25],
      0.25,
    );
  if (has("nose-horns")) {
    const front = surfacePoint(head, add(nose, -muzzleR * 1.1, 0, 0), [0.45, 1, 0], R * 4);
    chain(
      "front-horn",
      "horn",
      [
        add(front, 0, -muzzleR * 0.25, 0),
        add(front, R * 0.22, R * 0.72, 0),
        add(front, R * 0.1, R * 1.35 * horn, 0),
      ],
      R * 0.34,
      R * 0.035,
      7,
      0.3,
    );
    const second = surfacePoint(head, add(nose, -muzzleR * 2.4, 0, 0), [0.3, 1, 0], R * 4);
    cone(
      "back-horn",
      "horn",
      add(second, 0, -R * 0.12, 0),
      add(second, 0, R * 0.5, 0),
      R * 0.26,
      R * 0.04,
      0.25,
    );
  }
  if (has("beard"))
    cone(
      "beard",
      "mane",
      add(C, R * 0.55 + muzzleLen * 0.45, -R * 0.75 - drop * 0.5, 0),
      add(C, R * 0.3 + muzzleLen * 0.3, -R * 1.7 - drop * 0.6, 0),
      R * 0.22,
      R * 0.05,
      0.4,
      { flatX: 0.8 },
    );
  if (has("lion-mane")) {
    ball("mane-crown", "mane", add(C, -R * 0.72, -R * 0.02, 0), [R * 0.82, R * 1.42, R * 1.36], 1);
    ball(
      "mane-collar",
      "mane",
      add(C, -R * 0.85, -R * 0.82, 0),
      [R * 1.02, R * 1.3, R * 1.24],
      1.6,
    );
    ball(
      "mane-chest",
      "mane",
      [chestAt[0] + chest * 0.45, chestAt[1] - chest * 0.08, 0],
      [chest * 0.72, chest * 0.92, chest * width * 0.92],
      2,
    );
  }
  if (has("horse-mane")) {
    const upright = request.species !== "horse" || request.variant === "young";
    const n: Vec3 = [-Math.sin(lean), Math.cos(lean), 0];
    for (let k = 0; k < 9; k++) {
      const t = k / 8;
      const r = neckBase + (neckTopR - neckBase) * t;
      const a = add(toward(neckFrom, neckTo, t * 0.98), n[0] * r * 0.82, n[1] * r * 0.82, 0);
      if (upright)
        cone(
          `mane-${k + 1}`,
          "mane",
          a,
          add(a, n[0] * R * 0.34, n[1] * R * 0.34, 0),
          R * 0.24,
          R * 0.1,
          0.5,
          { flatX: 1 },
        );
      else
        cone(
          `mane-${k + 1}`,
          "mane",
          a,
          add(a, -R * 0.45, -R * 0.95 - (1 - t) * R * 0.3, R * 0.55),
          R * 0.4,
          R * 0.14,
          0.6,
        );
    }
    if (!upright)
      cone(
        "forelock",
        "mane",
        add(C, -R * 0.1, R * 0.95, 0),
        add(C, R * 0.9, R * 0.35, R * 0.18),
        R * 0.26,
        R * 0.08,
        0.5,
      );
  }
  if (has("wool")) {
    let k = 0;
    for (const [centre, r] of [
      [chestAt, chest],
      [[0, (fy + by) / 2, 0], waist],
      [rumpAt, rump],
    ] as [Vec3, number][]) {
      for (let i = 0; i < 26; i++) {
        const y = 1 - (2 * (i + 0.5)) / 26,
          ring = Math.sqrt(1 - y * y),
          a = i * 2.39996 + k;
        const at = add(
          centre,
          Math.cos(a) * ring * r * 0.9,
          y * r * 0.88,
          Math.sin(a) * ring * r * width * 0.9,
        );
        ball(`wool-${++k}`, "torso", at, [r * 0.3, r * 0.3, r * 0.3], 0.7);
      }
    }
    ball("wool-cap", "mane", add(C, -R * 0.3, R * 0.72, 0), [R * 0.62, R * 0.48, R * 0.7], 0.6);
  }

  // tail
  const [tailType, T, tr] = sp.tail;
  const root: Vec3 = [hx - rump * 0.72, by + rump * 0.42, 0];
  const tailPath: Record<string, Vec3[]> = {
    long: [
      root,
      add(root, -T * 0.24, -T * 0.16, 0),
      add(root, -T * 0.38, -T * 0.46, 0.4),
      add(root, -T * 0.52, -T * 0.58, 0.9),
      add(root, -T * 0.72, -T * 0.46, 1.2),
    ],
    bushy: [
      root,
      add(root, -T * 0.34, -T * 0.14, 0),
      add(root, -T * 0.62, -T * 0.42, 0),
      add(root, -T * 0.8, -T * 0.68, 0),
    ],
    tuft: [
      root,
      add(root, -T * 0.16, -T * 0.22, 0),
      add(root, -T * 0.2, -T * 0.6, 0.2),
      add(root, -T * 0.2, -T * 0.94, 0.4),
    ],
    hair: [
      root,
      add(root, -T * 0.3, -T * 0.08, 0),
      add(root, -T * 0.42, -T * 0.45, 0),
      add(root, -T * 0.36, -T * 0.92, 0),
    ],
    short: [root, add(root, -T * 0.7, T * 0.05, 0), add(root, -T * 0.95, -T * 0.35, 0)],
    curl: [
      root,
      add(root, -T * 0.34, T * 0.18, 0),
      add(root, -T * 0.3, T * 0.6, 0.6),
      add(root, T * 0.08, T * 0.62, 1.4),
      add(root, T * 0.14, T * 0.32, 2),
    ],
    puff: [root, add(root, -T * 0.4, T * 0.2, 0)],
    flat: [
      add(root, 0, -rump * 0.5, 0),
      [root[0] - T * 0.9, Math.max(tr * 0.3, root[1] - rump * 0.5 - T * 0.5), 0],
    ],
    up: [
      root,
      add(root, -T * 0.42, T * 0.06, 0),
      add(root, -T * 0.52, T * 0.48, 0),
      add(root, -T * 0.28, T * 0.82, 0),
      add(root, T * 0.1, T * 0.8, 0),
    ],
    none: [root, root],
  };
  const ground = (p: Vec3): Vec3 => [p[0], Math.max(tr * 0.75, p[1]), p[2]];
  const path = tailPath[tailType].map(ground);
  if (tailType === "none") {
    // some animals simply have no tail to see
  } else if (tailType === "flat")
    cone("tail-paddle", "tail", path[0], path[1], tr * 0.5, tr, 0.6, { flatY: 0.24, span: [0, 1] });
  else if (tailType === "up") chain("tail", "tail", path, tr * 0.55, tr, 9, 0.8, true);
  else if (tailType === "puff")
    ball("tail", "tail", add(root, -tr * 0.2, 0, 0), [tr * 0.85, tr * 0.85, tr * 0.85], 0.6);
  else if (tailType === "bushy") {
    chain("tail", "tail", path.slice(0, 4), tr * 0.55, tr, 6, 0.6, true);
    cone(
      "tail-tip",
      "tail",
      curve(path, 1),
      ground(add(curve(path, 1), -T * 0.12, -T * 0.14, 0)),
      tr,
      tr * 0.2,
      0.8,
      { span: [1, 1.1] },
    );
  } else if (tailType === "hair") {
    chain("tail", "tail", path, tr * 0.7, tr * 1.05, 7, 0.7, true);
    cone(
      "tail-end",
      "tail",
      curve(path, 1),
      ground(add(curve(path, 1), T * 0.02, -T * 0.2, 0)),
      tr * 1.05,
      tr * 0.2,
      0.8,
      { span: [1, 1.1] },
    );
  } else {
    chain(
      "tail",
      "tail",
      path,
      tr,
      tr * (tailType === "short" ? 0.5 : 0.65),
      tailType === "short" ? 4 : 12,
      0.5,
      true,
    );
    if (tailType === "tuft")
      cone(
        "tail-tuft",
        "tail",
        curve(path, 0.97),
        ground(add(curve(path, 1), -T * 0.01, -T * 0.2, 0)),
        tr * 1.9,
        tr * 0.4,
        0.4,
        { span: [1, 1.2] },
      );
  }

  const whiskers: Vec3[][] = [];
  if (has("whiskers")) {
    const k = muzzleR;
    for (const side of [-1, 1]) {
      for (let i = 0; i < 5; i++) {
        const from = add(
          nose,
          -k * 0.55,
          -k * (0.45 + i * 0.1),
          side * k * (0.55 + (i % 3) * 0.14),
        );
        const mid = add(from, k * 0.4, k * (0.35 - i * 0.1), side * k * 1.5);
        const to = add(from, -k * i * 0.1, k * (0.2 - i * 0.4), side * k * (2.7 + (i % 3) * 0.3));
        whiskers.push(
          Array.from({ length: 13 }, (_, n) => {
            const t = n / 12,
              u = 1 - t;
            return [0, 1, 2].map(
              (a) => u * u * from[a] + 2 * u * t * mid[a] + t * t * to[a],
            ) as Vec3;
          }),
        );
      }
    }
  }

  // scale to real size
  const big = (v: Vec3): Vec3 => [v[0] * S, v[1] * S, v[2] * S];
  const sized = parts.map((p): Part => ({
    ...p,
    a: big(p.a),
    b: p.b && big(p.b),
    r1: p.r1 && p.r1 * S,
    r2: p.r2 && p.r2 * S,
    radii: p.radii && big(p.radii),
    blend: p.blend * S,
  }));
  const source = new Map(sized.map((p, i) => [p, parts[i]]));

  const pattern = coat.pattern ?? "plain";
  const belly = coat.belly ?? coat.base;
  const mark = coat.mark ?? coat.base;
  const mane = coat.mane ?? mix(coat.base, [0, 0, 0], 0.35);
  const PINK: Vec3 = [190, 128, 118];
  const inner: Vec3 = mix(belly, PINK, request.species === "elephant" || sp.fur === 0 ? 0.1 : 0.5);

  const paint = (p: Vec3, n: Vec3, scaled: Part, clean = false): Surface => {
    const part = source.get(scaled)!;
    const g = part.group;
    const q: Vec3 = [p[0] / S, p[1] / S, p[2] / S];
    const h: Vec3 = [(q[0] - C[0]) / R, (q[1] - C[1]) / R, (q[2] - C[2]) / R];
    const wob = noise(q[0] * 0.23 + 4, q[1] * 0.23, q[2] * 0.23) - 0.5;
    const fine = clean ? 0 : noise(q[0] * 1.6, q[1] * 1.6, q[2] * 1.6) - 0.5;
    let flow: Vec3 = [-1, -0.45, 0];
    let fur = sp.fur;
    let feature: Feature = 0;

    if (g === "horn") {
      const hoof = part.name.endsWith("hoof") || part.name.endsWith("coronet");
      if (part.name === "bill") return { color: mark, feature: 0, fur: 0, flow };
      const tusk = part.name.includes("tusk");
      const ridge = noise(q[0] * 2.4, q[1] * 2.4, q[2] * 2.4) - 0.5;
      let c: Vec3 = hoof
        ? [58, 48, 42]
        : tusk
          ? [236, 226, 200]
          : part.name.includes("antler")
            ? [146, 114, 82]
            : part.name.includes("nose") || (part.name.includes("-horn") && has("nose-horns"))
              ? [112, 104, 94]
              : has("wide-horns")
                ? [72, 62, 52]
                : [164, 146, 118];
      if (!hoof && (request.species === "cow" || request.species === "goat"))
        c = mix(
          [206, 190, 158],
          [72, 58, 46],
          step(0.4, 1, (q[1] - C[1]) / (R * 1.6 * horn) - 0.25),
        );
      return {
        color: mix(c, [30, 24, 20], Math.max(0, -ridge) * (tusk ? 0.12 : 0.45)),
        feature: 0,
        fur: 0,
        flow,
      };
    }

    if (g === "leg" || g === "paw") {
      flow = [0.1, -1, 0];
      fur = sp.fur * 0.55;
    } else if (g === "tail") {
      flow = part.b
        ? [part.b[0] - part.a[0], part.b[1] - part.a[1], part.b[2] - part.a[2]]
        : [-1, 0, 0];
      if (tailType === "bushy" || tailType === "puff") fur = sp.fur * 1.5;
      if (part.name === "tail-tuft") fur = Math.max(1.4, sp.fur * 3);
      if (tailType === "hair") fur = 3.6;
    } else if (g === "head" || g === "muzzle") {
      flow = [q[0] - nose[0], q[1] - nose[1], q[2] - nose[2]];
      fur = sp.fur * (g === "muzzle" ? 0.35 : 0.6);
    } else if (g === "ear") {
      flow = [0, 1, 0];
      fur = sp.fur * 0.45;
    } else if (g === "neck") flow = [-0.7, -0.7, 0];

    // body colour and markings
    let color = coat.base;
    const soft = g === "torso" || g === "neck" || g === "mane";
    const under = soft
      ? step(-0.2, -0.85, n[1] + wob * 0.35)
      : g === "head" || g === "muzzle"
        ? step(-0.45, -0.95, h[1] + wob * 0.3)
        : 0;
    const chestFront = soft
      ? step(0.45, 1.1, n[0] + wob * 0.8) * step(fx - chest * 0.6, fx, q[0])
      : 0;
    color = mix(color, belly, Math.max(under, chestFront * 0.7));
    if (coat.muzzle && (g === "muzzle" || (g === "head" && h[0] > 0.75 && h[1] < 0.05))) {
      const reach = trunk
        ? 0
        : step(
            C[0] + R * 0.45,
            C[0] + R * 0.62 + muzzleLen * (sp.nose === "grazer" ? 0.6 : 0.2),
            q[0] + wob,
          );
      color = mix(
        color,
        coat.muzzle,
        g === "muzzle" ? Math.max(reach, sp.nose === "grazer" ? 0 : 0.6) : reach,
      );
    }
    if (coat.legs && (g === "leg" || g === "paw"))
      color = mix(color, coat.legs, step(elbow + 2, elbow - 3, q[1] + wob * 3));

    let m = 0;
    let other: Vec3 = mark;
    if (pattern === "stripes") {
      const thin = clean ? 0 : fine * 0.5;
      if (g === "torso")
        m = step(
          0.1,
          0.45,
          Math.sin(q[0] * 1.55 + q[1] * 0.12 * (q[0] < 0 ? -1 : 1) + wob * 5) + thin,
        );
      else if (g === "neck")
        m = step(
          0,
          0.4,
          Math.sin((q[0] * Math.cos(lean) + q[1] * Math.sin(lean)) * 1.9 + wob * 3) + thin,
        );
      else if (g === "leg") m = step(0, 0.4, Math.sin(q[1] * 2.1 + wob * 4) + thin);
      else if (g === "head")
        m =
          step(0.25, 0.6, Math.sin(Math.abs(h[2]) * 9 + h[1] * 4 + wob * 3) + thin) *
          step(-0.5, 0, h[1]);
      else if (g === "tail")
        m = step(
          0.1,
          0.5,
          Math.sin((part.span ? (part.span[0] + part.span[1]) / 2 : 0) * 38 + q[1] * 0.8),
        );
      if (request.species !== "zebra") m *= 1 - under * 0.8;
    } else if (
      pattern === "spots" &&
      (g === "torso" || g === "neck" || g === "leg" || g === "tail" || g === "head" || g === "ear")
    ) {
      const size = request.species === "cheetah" ? 0.72 : 0.46;
      const [d, , id] = cells(q[0] * size + wob, q[1] * size, q[2] * size);
      m =
        step(0.4, 0.3, d + (id - 0.5) * 0.25 - fine * 0.2) *
        (1 - under * 0.6) *
        (g === "head" ? step(-0.2, 0.3, h[1]) : 1);
    } else if (pattern === "rosettes" && g !== "muzzle" && g !== "paw") {
      const [d, , id] = cells(q[0] * 0.38, q[1] * 0.38, q[2] * 0.38);
      const ring =
        step(0.27, 0.32, d) *
        step(0.5, 0.43, d) *
        step(0.33, 0.46, noise(q[0] * 1.5 + 5, q[1] * 1.5, q[2] * 1.5) + id * 0.1);
      const dot = g === "head" || g === "leg" ? step(0.36, 0.26, d) : 0;
      m = Math.max(g === "head" || g === "leg" ? dot : ring, 0) * (1 - under * 0.5);
      if (g === "torso") color = mix(color, [170, 106, 44], step(0.31, 0.24, d) * 0.75);
    } else if (
      pattern === "patches" &&
      (g === "torso" || g === "neck" || g === "leg" || g === "head")
    ) {
      const size = g === "head" ? 0.6 : 0.33;
      const [d, e] = cells(q[0] * size + wob * 0.5, q[1] * size + fine * 0.15, q[2] * size);
      m =
        step(0.08, 0.18, e - d) *
        (g === "leg" ? step(elbow - 8, elbow, q[1]) : 1) *
        (g === "head" ? step(-0.1, 0.3, h[1]) : 1);
    } else if (pattern === "blotches" && g !== "muzzle") {
      m = step(0.52, 0.56, noise(q[0] * 0.17 + 11, q[1] * 0.17 + 3, q[2] * 0.17));
      if (g === "ear") m = 1;
      if (g === "head") m = Math.max(step(0.5, 0.8, Math.abs(h[2])), 0) * step(-0.4, 0, h[1]);
      if (g === "leg") m *= step(elbow - 4, elbow + 2, q[1]);
    } else if (pattern === "speckles") {
      const [d, , id] = cells(q[0] * 0.55, q[1] * 0.55, q[2] * 0.55);
      m = id > 0.34 ? step(0.34, 0.26, d + (id - 0.5) * 0.2) : 0;
      if (g === "ear") m = Math.max(m, 0.8);
    } else if (pattern === "painted") {
      const a = noise(q[0] * 0.2 + 2, q[1] * 0.2, q[2] * 0.2 + 7),
        b = noise(q[0] * 0.26 + 19, q[1] * 0.26, q[2] * 0.26);
      color = mix(color, mark, step(0.48, 0.52, a));
      if (b > 0.6 && (g === "leg" || g === "torso" || g === "tail"))
        color = mix(color, belly, step(0.6, 0.64, b));
      if (g === "ear") color = mix(color, mark, 0.85);
      if (g === "head" && h[1] > 0.1 && Math.abs(h[2]) < 0.09) color = mark;
    } else if (pattern === "panda") {
      if (g === "leg" || g === "paw" || g === "ear") m = 1;
      else if (g === "torso" || g === "neck")
        m = step(
          1.2,
          -0.4,
          Math.abs(q[0] - (fx - chest * 0.55 - (q[1] - fy) * 0.3)) - chest * 0.42 + wob * 2,
        );
    } else if (pattern === "saddle") {
      if (g === "torso" || g === "neck")
        m = step(-0.1, 0.55, n[1] + wob * 0.9 + (q[1] - (fy + chest * 0.25)) * 0.09);
      else if (g === "tail") m = step(-0.4, 0.3, n[1] + wob);
      else if (g === "head") m = step(0.45, 0.85, h[1] + wob) * 0.8;
      else if (g === "ear") m = n[0] < 0.3 ? 0.75 : 0;
      else if (g === "muzzle" && request.form === "shepherd") m = 0.85;
    } else if (pattern === "points") {
      if (g === "ear" && n[0] < 0.25) m = 1;
      if (g === "tail")
        color = mix(
          color,
          belly,
          step(0.86, 0.94, part.span ? (part.span[0] + part.span[1]) / 2 : 0),
        );
      if ((g === "head" || g === "muzzle") && h[1] < -0.12 + wob * 0.3)
        color = mix(color, belly, step(-0.12, -0.3, h[1]));
    }
    color = mix(color, other, Math.min(1, m));

    // markings that depend on where on the animal we are
    const trunkish = g === "torso" || g === "neck";
    const face = g === "head" || g === "muzzle";
    const tailAt = part.span ? (part.span[0] + part.span[1]) / 2 : 0;
    const eyeAt = eyes[q[2] < 0 ? 0 : 1].at;
    if (pattern === "mask") {
      if (face)
        color = mix(
          color,
          belly,
          Math.min(1, step(-0.1, -0.45, h[1]) + step(0.3, 0.65, h[1]) * 0.7),
        );
      if (
        face &&
        h[0] > 0.15 &&
        Math.hypot(
          (q[0] - eyeAt[0]) / (R * 0.55),
          (q[1] - eyeAt[1] + Math.abs(q[2] - eyeAt[2]) * 0.3) / (R * 0.34),
        ) <
          1 + wob
      )
        color = mark;
      if (g === "tail") color = mix(color, mark, step(0.1, 0.5, Math.sin(tailAt * 34)));
    } else if (pattern === "dorsal") {
      const z = Math.abs(q[2]) + wob * 0.6;
      if (trunkish && n[1] > 0.15 && z > chest * 0.12 && z < chest * 0.6) color = belly;
      if (face && h[1] > 0.15 && Math.abs(h[2]) < 0.16) color = belly;
      if (g === "tail" && n[1] + wob > -0.1) color = belly;
    } else if (pattern === "cape") {
      if (
        (trunkish || g === "tail" || (face && h[1] > 0.05)) &&
        n[1] + wob * 0.4 + (q[1] - fy) * 0.05 > 0.2
      )
        color = mark;
    } else if (pattern === "badger") {
      if (face)
        color =
          Math.abs(Math.abs(q[2]) - Math.abs(eyeAt[2]) * 0.92) < R * 0.2 + wob * 0.4 && h[1] > -0.25
            ? mark
            : belly;
      if (g === "ear") color = mark;
    } else if (pattern === "flank") {
      if (g === "torso") {
        const low = q[1] - (fy - chest * 0.28 + wob * 0.6);
        if (low < 0) color = belly;
        if (Math.abs(low - chest * 0.1) < chest * 0.11) color = mark;
        if (q[0] < hx - rump * 0.45) color = belly;
      }
      if (
        face &&
        h[0] > 0.2 &&
        Math.abs(q[1] - eyeAt[1] + (q[0] - eyeAt[0]) * 0.55) < R * 0.15 &&
        q[0] > eyeAt[0]
      )
        color = mark;
      else if (face && h[1] < -0.25) color = belly;
    } else if (pattern === "thin-stripes") {
      if (g === "torso" && Math.sin(q[0] * 2.3 + wob * 2.5) > 0.9 && q[1] > fy - chest * 0.5)
        color = mark;
    } else if (pattern === "rear-stripes") {
      if (
        ((g === "leg" && q[1] < fy - 1) ||
          (g === "torso" && q[0] < hx + rump * 0.1 && q[1] < by + rump * 0.4)) &&
        Math.sin(q[1] * 2.5 + q[0] * 0.5 + wob * 3) > 0.25
      )
        color = belly;
      if (face && h[1] < 0.2 && h[0] < 1.1) color = mix(color, belly, 0.8);
    } else if (pattern === "lengthwise") {
      if ((trunkish || (g === "head" && h[1] > -0.2)) && n[1] > -0.15) {
        const lane = Math.sin(q[2] * 1.9 + wob * 1.2);
        if (lane > 0.45) color = mark;
        else if (lane < -0.75) color = belly;
      }
    } else if (pattern === "scales") {
      if (!face && n[1] > -0.45) {
        const [d, e, id] = cells(q[0] * 0.8, q[1] * 0.95, q[2] * 0.8);
        color = mix(
          mix(coat.base, [236, 214, 180], (id - 0.5) * 0.5 + Math.max(0, 0.3 - d)),
          mark,
          step(0.16, 0.04, e - d),
        );
        fur = 0;
      }
    } else if (pattern === "bands") {
      if (!face && g !== "leg" && n[1] > -0.35) {
        const band = Math.abs(q[0]) < len * 0.3 && Math.sin(q[0] * 3.4) > 0.7;
        const [d] = cells(q[0] * 1.3, q[1] * 1.3, q[2] * 1.3);
        color = band ? mark : mix(color, mark, step(0.34, 0.22, d) * 0.35);
        fur = 0;
      }
    } else if (pattern === "red-panda") {
      if (g === "leg" || g === "paw" || (g === "torso" && n[1] < -0.35)) color = mark;
      if (face) {
        if (
          h[1] < -0.2 + wob * 0.3 ||
          Math.hypot((q[0] - eyeAt[0]) / (R * 0.4), (q[1] - eyeAt[1] - R * 0.36) / (R * 0.2)) < 1
        )
          color = belly;
        if (
          h[0] > 0 &&
          Math.abs(q[1] - eyeAt[1] + R * 0.5 + (Math.abs(q[2]) - Math.abs(eyeAt[2])) * 0.5) <
            R * 0.14 &&
          Math.abs(q[2]) > R * 0.3
        )
          color = mark;
      }
      if (g === "ear") color = n[0] > 0.25 ? belly : mark;
      if (g === "tail") color = mix(color, belly, step(0.3, 0.7, Math.sin(tailAt * 30)) * 0.55);
    }
    if (tailType === "flat" && g === "tail") {
      const [d, e] = cells(q[0] * 1.6, q[1] * 1.6, q[2] * 1.6);
      color = mix(mark, [30, 24, 22], step(0.14, 0.04, e - d));
      fur = 0;
    }

    if (g === "mane")
      color = part.name.startsWith("wool")
        ? coat.base
        : part.name.includes("ossicone")
          ? mane
          : request.species === "zebra"
            ? mix(mane, coat.base, step(0.1, 0.5, Math.sin(q[0] * 2.2 + q[1] * 2.2)))
            : mane;
    if (part.name.startsWith("mane-") && has("lion-mane")) {
      flow = [q[0] - nose[0], q[1] - nose[1] - R * 0.6, q[2]];
      fur = 3.4;
      color = mix(
        mane,
        coat.base,
        step(0.55, 0.95, noise(q[0] * 0.5, q[1] * 0.5, q[2] * 0.5)) * 0.55 +
          step(C[0] - R * 0.2, C[0] + R * 0.3, q[0]) * 0.45,
      );
    } else if (g === "mane" && has("horse-mane")) {
      flow = [-0.25, -1, 0.3];
      fur = request.species === "horse" ? 2.4 : 1;
      if (request.species !== "horse") flow = [-0.3, 1, 0];
    }
    if (has("wool") && (g === "torso" || part.name.startsWith("wool") || g === "neck")) {
      flow = [
        noise(q[0] * 1.3, q[1] * 1.3, q[2] * 1.3) - 0.5,
        noise(q[0] * 1.3 + 5, q[1] * 1.3, q[2] * 1.3) - 0.5,
        noise(q[0] * 1.3, q[1] * 1.3 + 9, q[2] * 1.3) - 0.5,
      ];
      color = mix(
        coat.base,
        [120, 104, 80],
        Math.max(0, 0.5 - noise(q[0] * 1.1, q[1] * 1.1, q[2] * 1.1)) * 0.5,
      );
    }
    if (part.name === "tail-tuft" || (tailType === "hair" && g === "tail"))
      color =
        pattern === "stripes" || tailType === "hair" ? mane : mix(coat.base, [20, 14, 10], 0.65);
    if (request.species === "fox" || request.species === "african-wild-dog") {
      if (part.name === "tail-tip") color = belly;
    }

    // bare skin creases
    if (sp.fur === 0) {
      const rings = part.name.startsWith("trunk") || g === "leg" || g === "paw" || g === "neck";
      const fold = Math.sin(
        q[1] * (part.name.startsWith("trunk") ? 9 : 5) +
          noise(q[0] * 0.8, q[1] * 0.8, q[2] * 0.8) * 9,
      );
      color = mix(
        color,
        [40, 32, 28],
        rings ? step(0.82, 0.98, fold) * step(0.35, 0.65, noise(q[0], q[1] * 0.6, q[2])) * 0.35 : 0,
      );
      color = mix(
        color,
        [70, 58, 50],
        Math.max(0, noise(q[0] * 0.9, q[1] * 0.9, q[2] * 0.9) - 0.55) * 0.35,
      );
      color = mix(
        color,
        [232, 222, 206],
        Math.max(0, noise(q[0] * 0.35, q[1] * 0.35, q[2] * 0.35) - 0.5) * 0.3,
      );
    }

    if (g === "ear") {
      const ear = ears[q[2] < 0 ? 0 : 1];
      const ax = ear.tip[0] - ear.base[0],
        ay = ear.tip[1] - ear.base[1],
        az = ear.tip[2] - ear.base[2];
      const t =
        ((q[0] - ear.base[0]) * ax + (q[1] - ear.base[1]) * ay + (q[2] - ear.base[2]) * az) /
        (ax * ax + ay * ay + az * az);
      const off = Math.hypot(q[1] - ear.base[1] - ay * t, q[2] - ear.base[2] - az * t);
      const wide =
        earType === "fan"
          ? E * 0.6
          : earType === "round"
            ? E * 0.34
            : earType === "long"
              ? E * 0.12
              : earType === "point"
                ? E * 0.32 * (1 - t) + 0.2
                : E * 0.18;
      const lining =
        step(0.2, 0.55, n[0]) *
        step(wide * 1.15, wide * 0.8, off) *
        (earType === "fan" || earType === "round" ? 1 : step(0.08, 0.28, t)) *
        (earType === "flop" ? 0 : 1);
      if (lining > 0) {
        color = mix(
          color,
          pattern === "panda" ? coat.base : inner,
          earType === "round" || earType === "fan" ? lining * 0.55 : lining,
        );
        if (pattern === "panda") color = mix(mark, inner, 0.08);
        if (lining > 0.5 && sp.fur > 0) {
          feature = 7;
          fur *= 0.6;
        }
      }
    }

    // toes
    if (g === "paw") {
      const paw = paws.find((x) => x.name === part.name);
      const at = paw ? paw.at : part.a;
      const dz = Math.abs(q[2] - at[2]) / (part.radii![2] || 1),
        dx = (q[0] - at[0]) / part.radii![0];
      if (foot === "paw" && dx > 0.45 && Math.abs(dz - 0.34) < 0.075) {
        color = mix(color, [30, 20, 16], 0.38);
        feature = 5;
        fur = 0;
      }
      if (
        foot === "column" &&
        dx > 0.45 &&
        q[1] < part.radii![1] * 0.85 &&
        Math.abs(Math.sin(((q[2] - at[2]) / part.radii![2]) * 5.2)) > 0.6
      ) {
        color = [196, 184, 162];
        fur = 0;
      }
    }

    const grain = Math.min(1, 0.25 + sp.fur);
    color = mix(color, [0, 0, 0], Math.max(0, -fine) * 0.22 * grain);
    color = mix(color, [255, 244, 226], Math.max(0, fine) * 0.1 * grain);

    // eyes
    if (g === "head" || g === "muzzle") {
      const eye = eyes[q[2] < 0 ? 0 : 1];
      const d: Vec3 = [q[0] - eye.at[0], q[1] - eye.at[1], q[2] - eye.at[2]];
      const far = Math.hypot(d[0], d[1], d[2]) / eye.r;
      if (pattern === "panda" && h[0] > 0.2) {
        const px = (d[0] * 0.3 + d[2] * eye.right[2]) / eye.r,
          py = (d[1] + Math.abs(q[2] - eye.at[2]) * 0.2 + eye.r * 0.5) / eye.r;
        if (far < 4 && px * px * 0.3 + py * py * 0.22 < 1 + wob) color = mark;
      }
      if (coat.tears && h[0] > 0.45) {
        const t = step(0, 1, (eye.at[1] - q[1]) / (eye.at[1] - (nose[1] - muzzleR * 0.6) || 1));
        const lineZ = Math.abs(eye.at[2]) * (1 - t) + muzzleR * 0.75 * t;
        if (
          q[1] < eye.at[1] &&
          q[1] > nose[1] - muzzleR * 0.7 &&
          Math.abs(Math.abs(q[2]) - lineZ) < R * 0.075 &&
          q[0] > eye.at[0] - R * 0.3
        )
          color = mark;
      }
      if (far < 1.9) {
        const k: Vec3 = [d[0] / (far * eye.r), d[1] / (far * eye.r), d[2] / (far * eye.r)];
        const facing = k[0] * eye.aim[0] + k[1] * eye.aim[1] + k[2] * eye.aim[2];
        const u = k[0] * eye.right[0] + k[2] * eye.right[2];
        const v = k[1];
        const e =
          (u / 0.98) ** 2 + (v / (pupil === "round" || pupil === "slit" ? 0.84 : 0.76)) ** 2;
        if (e < 1 && facing > 0.2 && far < 1.45) {
          const black =
            pupil === "slit"
              ? (u / 0.24) ** 2 + (v / 0.72) ** 2 < 1
              : pupil === "bar"
                ? (u / 0.62) ** 2 + (v / 0.24) ** 2 < 1
                : pupil === "round"
                  ? u * u + v * v < 0.17
                  : u * u + v * v < 0.42;
          if (e > 0.82) {
            feature = 3;
            color = [38, 26, 20];
          } else if (black) {
            feature = 2;
            color = [14, 11, 10];
          } else {
            feature = 1;
            color = mix(
              mix(eyeColor, [240, 214, 130], Math.max(0, 0.45 - e) * (pupil === "dark" ? 0.2 : 1)),
              [30, 20, 10],
              step(0.4, 0.85, e) * 0.5 + step(0, 0.6, v) * 0.45,
            );
          }
          const gz = eye.aim[2] + 0.36,
            gl = Math.hypot(eye.aim[0], 0.42, gz);
          if ((k[0] * eye.aim[0] + k[1] * 0.42 + k[2] * gz) / gl > 0.974) {
            feature = 6;
            color = [255, 255, 255];
          }
          fur = 0;
        } else if (e < 1.5 && facing > 0.25 && far < 1.4) {
          color = mix(color, [44, 30, 22], pattern === "panda" ? 0.2 : 0.5);
          fur *= 0.35;
        }
      }
    }

    // nose, nostrils and mouth
    if ((g === "muzzle" || g === "head") && feature === 0) {
      const d: Vec3 = [q[0] - nose[0], q[1] - nose[1], q[2] - nose[2]];
      const far = Math.hypot(d[0], d[1], d[2]) / muzzleR;
      if (sp.nose === "dog" && far < 0.72 && d[1] > -muzzleR * 0.3) {
        feature = 4;
        color =
          Math.abs(Math.abs(d[2]) - muzzleR * 0.3) + Math.abs(d[1]) * 0.8 < muzzleR * 0.14
            ? [12, 9, 10]
            : [42, 34, 36];
        fur = 0;
      }
      if (
        sp.nose === "cat" &&
        far < 0.62 &&
        d[1] > -muzzleR * 0.26 &&
        Math.abs(d[2]) < muzzleR * 0.14 + (d[1] + muzzleR * 0.26) * 0.9
      ) {
        feature = 4;
        color = request.species === "rabbit" ? [190, 122, 118] : [164, 96, 90];
        fur = 0;
      }
      if (sp.nose === "grazer" || sp.nose === "disc") {
        const nostril =
          Math.hypot(
            d[0] + muzzleR * (sp.nose === "disc" ? 0.1 : 0.34),
            d[1] - muzzleR * (sp.nose === "disc" ? 0 : 0.2),
            Math.abs(d[2]) - muzzleR * (sp.nose === "disc" ? 0.42 : 0.62),
          ) / muzzleR;
        if (nostril < 0.25) {
          feature = 5;
          color = [34, 24, 22];
          fur = 0;
        }
      }
      const lipY =
        nose[1] -
        muzzleR * (sp.nose === "grazer" ? 0.62 : 0.66) -
        (nose[0] - q[0]) * (drop / (muzzleLen + R)) * 0.9;
      if (
        !trunk &&
        feature === 0 &&
        q[0] > nose[0] - muzzleR * 1.5 - muzzleLen * 0.25 &&
        Math.abs(q[1] - lipY) < muzzleR * 0.045 + 0.025
      ) {
        feature = 5;
        color = mix(color, [36, 22, 20], 0.65);
        fur = 0;
      }
    }

    let lift: number | undefined;
    // quills: long stiff hair over the back, banded dark and pale
    if (
      has("quills") &&
      (g === "torso" || g === "neck") &&
      n[1] > -0.3 &&
      q[0] < fx + chest * 0.25
    ) {
      flow = [-1, 0.2, q[2] * 0.12];
      fur = horn;
      lift = 0.95;
      color = mix(mark, belly, step(0.54, 0.62, noise(q[0] * 2.1, q[1] * 2.1, q[2] * 2.1)));
    }
    return { color, feature, fur: fur * S, flow, lift };
  };

  return { parts: sized, unit: S, pivot: 0, paint, whiskers: whiskers.map((w) => w.map(big)) };
}

export function renderAnimalShape(
  shape: AnimalShape,
  look: Look,
  turn: number,
  size: Omit<RenderOptions, "look" | "turn">,
): Picture {
  return renderCreature(buildAnimal(shape), { ...size, look, turn });
}
