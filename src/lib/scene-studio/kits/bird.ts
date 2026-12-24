/**
 * The bird rig: one body plan for every bird in birds.ts. Stands, walks and flies; kit-render.ts draws it.
 */
import { noise, renderCreature, rolled, surfacePoint } from "./kit-render.ts";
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
import { BIRDS } from "./birds.ts";
import type { Bird, BirdCoat, BirdExtra } from "./birds.ts";

export interface BirdShape {
  species: string;
  variant: "male" | "female" | "young" | "giant";
  coat?: string;
  pose: "stand" | "walk" | "fly";
  /** Where in the step or wingbeat, 0..1. */
  step: number;
}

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
const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => mix(a, b, t);

/** Species with its sex, age and coat applied. */
export function birdOf(shape: Pick<BirdShape, "species" | "variant" | "coat">): {
  bird: Bird;
  size: number;
  chick: boolean;
} {
  const base = BIRDS[shape.species];
  let bird: Bird = { ...base, ...(shape.variant === "female" ? base.female : undefined) };
  const coat = shape.coat ? base.coats?.[shape.coat] : undefined;
  if (coat) bird = { ...bird, coat };
  const chick = shape.variant === "young";
  if (chick) {
    const [len, R, r, w] = bird.body;
    const c = bird.coat;
    const soft = base.chick ?? {
      ...c,
      body: mix(c.body, [186, 176, 164], 0.55),
      breast: mix(c.breast ?? c.body, [220, 212, 200], 0.55),
      head: c.head && mix(c.head, [186, 176, 164], 0.4),
      neck: undefined,
      wing: undefined,
      flight: undefined,
      tail: undefined,
      pattern: "plain" as const,
    };
    bird = {
      ...bird,
      body: [len * 0.55, R * 0.98, r * 1.1, w],
      tilt: Math.min(bird.tilt + 6, 84),
      legs: [
        bird.legs[0] * (bird.legs[0] > 8 ? 0.7 : 0.62),
        bird.legs[1] * 1.05,
        bird.legs[2] * 0.85,
        bird.legs[3],
      ],
      neck: [bird.neck[0] * 0.3, 70, R * 0.55, R * 0.45],
      curve: false,
      head: Math.max(bird.head * 1.2, R * 0.55),
      bill: [bird.bill[0], bird.bill[1] * 0.55, bird.bill[2] * 0.85],
      eye: [bird.eye[0] * 0.95, bird.eye[1]],
      tail: ["stub", R * 0.45, 20],
      wing: [0.35, 0.8],
      feather: 2,
      extras: [] as BirdExtra[],
      coat: soft as BirdCoat,
    };
  }
  const size = shape.variant === "giant" ? 2 : chick ? 0.36 : 1;
  return { bird, size, chick };
}

interface Built {
  parts: Part[];
  head: Vec3;
  top: number;
  eyes: { at: Vec3; aim: Vec3; right: Vec3; r: number }[];
  center: Vec3;
  axis: Vec3;
  up: Vec3;
  bill: { from: Vec3; tip: Vec3 };
  disc?: Vec3;
  neckBase: Vec3;
}

function geometry(
  bird: Bird,
  pose: BirdShape["pose"],
  phase: number,
  species: string,
  chick: boolean,
): Built {
  const [L, R, r, W] = bird.body;
  const fly = pose === "fly",
    walk = pose === "walk";
  const [legH, legT, toe, footKind] = bird.legs;
  const angle = ((fly ? 6 : bird.tilt) * Math.PI) / 180;
  const axis: Vec3 = [Math.cos(angle), Math.sin(angle), 0];
  const up: Vec3 = [-Math.sin(angle), Math.cos(angle), 0];
  const cy = fly ? legH + r + L * 1.2 : legH + r + (Math.sin(angle) * L) / 2;
  const center: Vec3 = [0, cy, 0];
  const at = (along: number, over: number, side = 0): Vec3 => [
    center[0] + axis[0] * along + up[0] * over,
    center[1] + axis[1] * along + up[1] * over,
    side,
  ];
  const chest = at(L / 2, 0),
    rump = at(-L / 2, 0);

  const parts: Part[] = [];
  const cone = (
    name: string,
    group: Group,
    a: Vec3,
    b: Vec3,
    r1: number,
    r2: number,
    blend = 1,
    extra: Partial<Part> = {},
  ) => {
    const part: Part = { name, group, a, b, r1, r2, blend, ...extra };
    parts.push(part);
    return part;
  };
  const ball = (
    name: string,
    group: Group,
    c: Vec3,
    radii: Vec3,
    blend = 1,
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

  cone("body", "torso", chest, rump, R, r, 2, { flatZ: W });
  ball("breast", "torso", at(L * 0.18, -R * 0.14), [R * 0.86, R * 0.86, R * W * 0.94], 2.4);

  // legs
  const stride = legH * 0.22 + 0.7;
  for (const side of [-1, 1]) {
    const tag = side < 0 ? "left" : "right";
    const t = (phase + (side < 0 ? 0 : 0.5)) % 1;
    const swing = t < 0.4;
    const move = !walk
      ? side * toe * 0.12
      : swing
        ? stride * (-1 + 5 * t)
        : stride * (1 - (2 * (t - 0.4)) / 0.6);
    const lift = walk && swing ? Math.sin((t / 0.4) * Math.PI) * stride * 0.55 : 0;
    const z = side * R * W * 0.44;
    const hip = at(-L * 0.06, -R * 0.42, z);
    let ankle: Vec3, foot: Vec3;
    if (fly && (bird.bare || legH > 8)) {
      ankle = [rump[0] - legH * 0.4, rump[1] - r * 0.35, z * 0.5];
      foot = [rump[0] - legH * 1.05, rump[1] - r * 0.55, z * 0.5];
    } else if (fly) {
      ankle = at(-L * 0.3, -R * 0.86, z * 0.6);
      foot = at(-L * 0.62, -R * 0.74, z * 0.6);
    } else {
      foot = [hip[0] + move + legH * 0.04, legT * 0.75 + lift, z];
      ankle = [hip[0] + move * 0.5 - legH * 0.16, foot[1] + (hip[1] - foot[1]) * 0.5, z];
    }
    const bare = bird.bare && !chick;
    cone(
      `${tag}-thigh`,
      "leg",
      hip,
      ankle,
      bare ? legT * 2 : Math.max(R * 0.3, legT * 1.6),
      bare ? legT * 1.15 : legT * 1.35,
      bare ? 0.5 : 1.2,
    );
    cone(`${tag}-tarsus`, "horn", ankle, foot, legT * 0.92, legT, 0.25);
    const trail = fly ? -1 : 1;
    for (const [i, spread] of [-0.55, 0, 0.55].entries())
      cone(
        `${tag}-toe-${i + 1}`,
        "horn",
        foot,
        [
          foot[0] + Math.cos(spread) * toe * trail * (fly ? 0.7 : 1),
          foot[1] - legT * 0.4 + (fly ? -toe * 0.12 : 0),
          z + Math.sin(spread) * toe * (fly ? 0.35 : 1),
        ],
        legT * 0.72,
        legT * 0.3,
        0.2,
      );
    cone(
      `${tag}-hind-toe`,
      "horn",
      foot,
      [foot[0] - toe * 0.5 * trail, foot[1] - legT * 0.4, z],
      legT * 0.66,
      legT * 0.28,
      0.2,
    );
    if (footKind === "web")
      cone(
        `${tag}-web`,
        "horn",
        foot,
        [foot[0] + toe * 0.62 * trail, foot[1] - legT * 0.45, z],
        legT * 0.8,
        toe * 0.42,
        0.2,
        { flatY: 0.2 },
      );
  }

  // neck and head
  const [neckLen, neckDeg, nr1, nr2] = bird.neck;
  const flying = fly ? (bird.curve && species === "egret" ? 24 : 12) : neckDeg;
  const reach = fly && species === "egret" ? neckLen * 0.35 : neckLen;
  const lean = (flying * Math.PI) / 180;
  const bob = walk ? Math.sin(phase * Math.PI * 4) * bird.head * 0.28 : 0;
  const neckBase = at(L * 0.5 + R * 0.12, R * (fly ? 0.12 : 0.34 * Math.cos(angle)));
  const neckEnd: Vec3 = [
    neckBase[0] + Math.cos(lean) * (reach + R * 0.35) + bob,
    neckBase[1] + Math.sin(lean) * (reach + R * 0.35),
    0,
  ];
  const span = (v: number): [number, number] => [
    neckBase[0] + (neckEnd[0] - neckBase[0]) * v,
    neckBase[1] + (neckEnd[1] - neckBase[1]) * v,
  ];
  if (bird.curve && !fly) {
    const p = (v: number, push: number): Vec3 => [
      span(v)[0] + Math.sin(lean) * push,
      span(v)[1] - Math.cos(lean) * push,
      0,
    ];
    chain(
      "neck",
      "neck",
      [
        neckBase,
        p(0.28, neckLen * 0.22),
        p(0.62, -neckLen * 0.08),
        p(0.88, -neckLen * 0.04),
        neckEnd,
      ],
      nr1,
      nr2,
      12,
      1.5,
    );
  } else cone("neck", "neck", neckBase, neckEnd, nr1, nr2, 2);
  const h = bird.head;
  const H: Vec3 = [neckEnd[0] + h * 0.22, neckEnd[1] + h * 0.22, 0];
  const headStart = parts.length;
  ball("head", "head", H, [h * 1.05, h * 0.96, h * 0.92], 1);
  let disc: Vec3 | undefined;
  if (bird.extras?.includes("disc")) {
    disc = add(H, h * 0.42, -h * 0.06, 0);
    ball("face-disc", "head", disc, [h * 0.64, h * 0.98, h * 0.94], 0.4);
  }

  // bill
  const [kind, len, d] = bird.bill;
  const B: Vec3 = add(H, h * (disc ? 0.98 : 0.74), -h * (disc ? 0.26 : 0.1), 0);
  let tip: Vec3 = add(B, len, -len * 0.12, 0);
  if (kind === "cone") cone("bill", "horn", B, tip, d, d * 0.08, 0.25);
  else if (kind === "spear")
    cone("bill", "horn", B, (tip = add(B, len, -len * 0.08, 0)), d, d * 0.06, 0.25);
  else if (kind === "chick") {
    tip = add(B, len, -len * 0.36, 0);
    chain(
      "bill",
      "horn",
      [add(B, 0, d * 0.1, 0), add(B, len * 0.62, -len * 0.03, 0), tip],
      d,
      d * 0.1,
      4,
      0.2,
    );
    cone(
      "lower-bill",
      "horn",
      add(B, -d * 0.1, -d * 0.62, 0),
      add(B, len * 0.6, -d * 0.85, 0),
      d * 0.45,
      d * 0.1,
      0.1,
    );
  } else if (kind === "flat") {
    tip = add(B, len, -len * 0.24, 0);
    cone("bill", "horn", add(B, -h * 0.1, 0, 0), tip, d, d * 0.82, 0.3, { flatY: 0.52 });
    cone(
      "lower-bill",
      "horn",
      add(B, -h * 0.1, -d * 0.45, 0),
      add(tip, -d * 0.6, -d * 0.4, 0),
      d * 0.8,
      d * 0.6,
      0.1,
      { flatY: 0.34 },
    );
  } else if (kind === "hook") {
    tip = add(B, len * 0.98, -len * 0.58, 0);
    chain(
      "bill",
      "horn",
      [B, add(B, len * 0.56, len * 0.05, 0), add(B, len * 0.96, -len * 0.18, 0), tip],
      d,
      d * 0.08,
      7,
      0.2,
    );
    cone(
      "lower-bill",
      "horn",
      add(B, 0, -d * 0.7, 0),
      add(B, len * 0.58, -d * 0.98, 0),
      d * 0.46,
      d * 0.14,
      0.15,
    );
  } else if (kind === "parrot") {
    tip = add(B, len * 0.62, -len * 0.98, 0);
    chain(
      "bill",
      "horn",
      [
        add(B, -d * 0.1, d * 0.16, 0),
        add(B, len * 0.62, d * 0.1, 0),
        add(B, len * 0.94, -len * 0.46, 0),
        tip,
      ],
      d,
      d * 0.07,
      7,
      0.2,
    );
    cone(
      "lower-bill",
      "horn",
      add(B, -d * 0.1, -d * 0.76, 0),
      add(B, len * 0.46, -d * 0.92, 0),
      d * 0.52,
      d * 0.24,
      0.15,
    );
  } else if (kind === "toucan") {
    tip = add(B, len, -len * 0.24, 0);
    chain(
      "bill",
      "horn",
      [B, add(B, len * 0.45, len * 0.02, 0), add(B, len * 0.8, -len * 0.06, 0), tip],
      d,
      d * 0.22,
      8,
      0.2,
      { flatZ: 0.6 },
    );
  } else if (kind === "flamingo") {
    tip = add(B, len * 0.84, -len * 0.82, 0);
    chain(
      "bill",
      "horn",
      [B, add(B, len * 0.52, -len * 0.08, 0), add(B, len * 0.8, -len * 0.42, 0), tip],
      d,
      d * 0.3,
      6,
      0.2,
    );
  } else if (kind === "deep") {
    // a puffin's bill: tall, thin from side to side
    tip = add(B, len, -len * 0.3, 0);
    cone("bill", "horn", add(B, -d * 0.3, 0, 0), tip, d, d * 0.1, 0.2, { flatZ: 0.42 });
  } else {
    tip = add(B, len, -len * 0.5, 0);
    cone("bill", "horn", B, tip, d, d * 0.36, 0.2, { flatY: 0.55 });
    const belly = add(lerp(B, tip, 0.36), 0, -d * 1.15, 0);
    cone("pouch", "mane", add(B, -d * 0.4, -d * 0.6, 0), belly, d * 0.9, d * 1.05, 0.8, {
      flatZ: 0.34,
    });
    cone(
      "pouch-front",
      "mane",
      belly,
      add(tip, -len * 0.08, -d * 0.35, 0),
      d * 1.05,
      d * 0.22,
      0.8,
      { flatZ: 0.34 },
    );
    ball("bill-hook", "horn", add(tip, 0, -d * 0.2, 0), [d * 0.34, d * 0.34, d * 0.24], 0.1);
  }

  // eyes, seated on the head
  const head = parts.slice(headStart).filter((x) => x.group === "head");
  const eyes: Built["eyes"] = [];
  const er = h * 0.2 * bird.eye[0];
  for (const side of [-1, 1]) {
    const dir: Vec3 = disc ? [0.83, 0.1, side * 0.55] : [0.42, 0.2, side * 0.88];
    const hit = surfacePoint(head, disc ?? H, dir, h * 4);
    const where: Vec3 = [
      hit[0] - dir[0] * er * 0.5,
      hit[1] - dir[1] * er * 0.5,
      hit[2] - dir[2] * er * 0.5,
    ];
    const l = disc ? Math.hypot(1, 0.3) : Math.hypot(0.42, 1);
    const aim: Vec3 = disc ? [1 / l, 0, (side * 0.3) / l] : [0.42 / l, 0, side / l];
    eyes.push({ at: where, aim, right: [aim[2], 0, -aim[0]], r: er });
    ball(`${side < 0 ? "left" : "right"}-eye`, "head", where, [er, er, er], er * 0.25);
  }

  // head decorations
  const extras = bird.extras ?? [];
  const male = extras.includes("comb") && bird.tail[0] === "sickle";
  if (extras.includes("comb")) {
    const k = male ? 1 : 0.55;
    for (let i = 0; i < 5; i++) {
      const t = i / 4;
      ball(
        `comb-${i + 1}`,
        "mane",
        add(
          H,
          h * (0.7 - t * 1.25),
          h * (0.84 + Math.sin((t * 0.8 + 0.15) * Math.PI) * 0.34 * k),
          0,
        ),
        [h * 0.24, h * 0.44 * k, h * 0.11],
        0.2,
      );
    }
  }
  if (extras.includes("wattle"))
    for (const side of [-1, 1])
      ball(
        `${side < 0 ? "left" : "right"}-wattle`,
        "mane",
        add(H, h * 0.72, -h * (male ? 1.05 : 0.82), side * h * 0.22),
        [h * 0.2, h * (male ? 0.52 : 0.28), h * 0.13],
        0.25,
      );
  if (extras.includes("snood"))
    chain(
      "snood",
      "mane",
      [
        add(B, -h * 0.1, h * 0.35, 0),
        add(B, len * 0.8, h * 0.1, h * 0.2),
        add(B, len * 0.95, -h * 0.8, h * 0.3),
      ],
      h * 0.16,
      h * 0.12,
      4,
      0.2,
    );
  if (extras.includes("crest")) {
    for (let i = 0; i < 5; i++) {
      const from = add(H, -h * 0.1, h * 0.85, (i - 2) * h * 0.1);
      const end = add(
        from,
        -h * 0.25 + (i - 2) * h * 0.2,
        h * (species === "peacock" ? 1.1 : 0.45),
        (i - 2) * h * 0.24,
      );
      cone(`crest-stem-${i + 1}`, "mane", from, end, h * 0.05, h * 0.04, 0.1);
      ball(`crest-tip-${i + 1}`, "mane", end, [h * 0.13, h * 0.13, h * 0.1], 0.1);
    }
  }

  if (extras.includes("casque"))
    cone(
      "casque-bill",
      "horn",
      add(B, -h * 0.2, d * 0.7, 0),
      add(B, len * 0.5, d * 0.62, 0),
      d * 0.55,
      d * 0.14,
      0.25,
      { flatZ: 0.55 },
    );
  if (extras.includes("fan-crest"))
    for (let i = 0; i < 9; i++) {
      const a = (i / 8) * 1.7 - 0.55;
      const from = add(H, h * (0.35 - i * 0.07), h * 0.8, ((i % 3) - 1) * h * 0.12);
      cone(
        `fan-${i + 1}`,
        "mane",
        from,
        add(from, -Math.sin(a) * h * 1.5, Math.cos(a) * h * 1.5, ((i % 3) - 1) * h * 0.4),
        h * 0.13,
        h * 0.03,
        0.12,
        { flatZ: 0.7 },
      );
    }
  if (extras.includes("quill-crest"))
    for (let i = 0; i < 6; i++) {
      const from = add(H, -h * 0.6, h * (0.5 - i * 0.12), ((i % 3) - 1) * h * 0.2);
      cone(
        `quill-${i + 1}`,
        "mane",
        from,
        add(from, -h * (1.5 + (i % 2) * 0.5), h * (0.55 - i * 0.2), ((i % 3) - 1) * h * 0.5),
        h * 0.08,
        h * 0.04,
        0.1,
      );
    }

  // wings
  const [fold, spread] = bird.wing;
  for (const side of [-1, 1]) {
    const tag = side < 0 ? "left" : "right";
    if (!fly) {
      const shoulder = at(L * 0.34, R * 0.2, side * R * W * 0.86);
      const mid = at(-L * 0.22, R * 0.08, side * R * W * 0.94);
      const end = at(-L * 0.5 - L * fold * 0.55, r * 0.12, side * r * W * 0.55);
      cone(`${tag}-wing-coverts`, "wing", shoulder, mid, R * 0.56, R * 0.55, 0.5, { flatZ: 0.3 });
      cone(`${tag}-wing-secondaries`, "wing", mid, end, R * 0.52, R * 0.1, 0.3, { flatZ: 0.24 });
      for (let i = 0; i < 3; i++) {
        const from = lerp(mid, end, 0.1 + i * 0.12);
        const to = add(end, L * fold * (0.04 - i * 0.2), -R * (0.02 + i * 0.07), side * 0.1);
        cone(
          `${tag}-wing-primary-${i + 1}`,
          "wing",
          add(from, 0, -R * (0.06 + i * 0.07), 0),
          to,
          R * 0.2,
          R * 0.07,
          0.3,
          { flatZ: 0.34 },
        );
      }
      continue;
    }
    const full = L * spread;
    const flap = Math.sin(phase * Math.PI * 2) * 0.6 + 0.12;
    const shoulder = at(L * 0.22, R * 0.3, side * R * W * 0.55);
    const roll = { angle: -side * flap, y: shoulder[1], z: shoulder[2] };
    const wrist = add(shoulder, L * 0.14, 0, side * full * 0.42);
    const hand = add(shoulder, L * 0.02, 0, side * full * 0.66);
    const chord = L * 0.72;
    cone(`${tag}-wing-arm`, "wing", shoulder, wrist, R * 0.3, R * 0.2, 0.6, { flatY: 0.5, roll });
    cone(`${tag}-wing-hand`, "wing", wrist, hand, R * 0.2, R * 0.13, 0.4, { flatY: 0.5, roll });
    cone(
      `${tag}-wing-coverts`,
      "wing",
      add(shoulder, -chord * 0.28, 0, 0),
      add(hand, -chord * 0.2, 0, 0),
      chord * 0.3,
      chord * 0.14,
      0.5,
      { flatY: 0.16, roll },
    );
    const wide = (full * 0.42) / 8;
    for (let i = 0; i < 8; i++) {
      const from = add(lerp(shoulder, wrist, (i + 0.5) / 8), -chord * 0.2, -R * 0.02, 0);
      cone(
        `${tag}-wing-secondary-${i + 1}`,
        "wing",
        from,
        add(from, -chord * (0.86 - i * 0.015), -R * 0.03, side * wide * 0.25),
        wide * 0.78,
        wide * 0.6,
        0.15,
        { flatY: 0.18, roll },
      );
    }
    for (let i = 0; i < 8; i++) {
      const t = i / 7;
      const from = add(lerp(wrist, hand, Math.min(1, t * 1.1)), -chord * 0.12, -R * 0.02, 0);
      const turn = 0.08 + 1.32 * t ** 1.4;
      const long = chord * (0.95 + Math.sin(t * 2.4) * 0.4) + full * 0.05;
      cone(
        `${tag}-wing-primary-${i + 1}`,
        "wing",
        from,
        add(from, -Math.cos(turn) * long, -R * 0.03, side * Math.sin(turn) * long),
        wide * 0.72,
        wide * 0.3,
        0.1,
        { flatY: 0.18, roll },
      );
    }
  }

  // tail
  const [tailKind, T, lifted] = bird.tail;
  const root = at(-L * 0.5 - r * 0.45, r * 0.25);
  const wanted = ((fly ? 2 : bird.tilt - lifted) * Math.PI) / 180;
  const down =
    fly || (tailKind !== "fan" && tailKind !== "fork")
      ? wanted
      : Math.min(wanted, Math.asin(Math.max(-1, Math.min(1, (root[1] - 1) / T))));
  const feather = (name: string, yaw: number, length: number, wide: number, from = root) =>
    cone(
      name,
      "tail",
      from,
      [
        from[0] - Math.cos(down) * Math.cos(yaw) * length,
        from[1] - Math.sin(down) * length,
        from[2] + Math.sin(yaw) * length,
      ],
      wide * 0.55,
      wide,
      0.25,
      { flatY: 0.3 },
    );
  const fan = (count: number, angle: number, length: number) => {
    for (let i = 0; i < count; i++) {
      const k = count === 1 ? 0 : i / (count - 1) - 0.5;
      const long = length * (1 - Math.abs(k) * 0.18),
        wide = length * 0.12 + 0.25;
      if (bird.upright && !fly) {
        const rise = down - k * 0.9,
          side = (i % 2 ? 0.35 : -0.35) * (1 + Math.abs(k));
        cone(
          `tail-feather-${i + 1}`,
          "tail",
          root,
          [root[0] - Math.cos(rise) * long, root[1] - Math.sin(rise) * long, side],
          wide * 0.55,
          wide,
          0.25,
          { flatZ: 0.28 },
        );
      } else feather(`tail-feather-${i + 1}`, k * angle, long, wide);
    }
  };
  if (tailKind === "fan") fan(T > 12 ? 5 : 7, fly ? 1.25 : T > 12 ? 0.25 : 0.6, T);
  else if (tailKind === "fork") {
    for (const side of [-1, 1]) {
      const tag = side < 0 ? "left" : "right";
      feather(`tail-streamer-${tag}`, side * (fly ? 0.42 : 0.14), T, T * 0.05 + 0.35);
      feather(`tail-feather-${tag}`, side * (fly ? 0.2 : 0.06), T * 0.62, T * 0.07 + 0.35);
    }
    feather("tail-centre", 0, T * 0.45, T * 0.09 + 0.35);
  } else if (tailKind === "stub")
    cone(
      "tail-stub",
      "tail",
      at(-L * 0.45, -r * 0.3),
      add(root, -T * 0.7, -T * 0.5, 0),
      r * 0.4,
      r * 0.08,
      0.6,
      { flatZ: 0.7 },
    );
  else if (tailKind === "sickle") {
    fan(5, 0.5, T * 0.5);
    chain(
      "tail-core",
      "tail",
      [
        root,
        add(root, -T * 0.22, T * 0.34, 0),
        add(root, -T * 0.52, T * 0.4, 0),
        add(root, -T * 0.74, T * 0.2, 0),
      ],
      T * 0.17,
      T * 0.07,
      6,
      0.8,
      { flatZ: 0.36 },
    );
    for (let i = 0; i < 12; i++) {
      const z = (i - 5.5) * 0.36,
        k = 1 - Math.abs(i - 5.5) * 0.04 - (i % 3) * 0.12;
      chain(
        `sickle-${i + 1}`,
        "tail",
        [
          add(root, 0, 0, z * 0.3),
          add(root, -T * 0.24 * k, T * (0.56 - (i % 3) * 0.06) * k, z),
          add(root, -T * 0.7 * k, T * (0.56 - (i % 3) * 0.1) * k, z * 1.5),
          add(root, -T * (0.98 - (i % 2) * 0.1) * k, T * (0.02 - (i % 3) * 0.08) * k, z * 1.9),
        ],
        T * 0.082,
        T * 0.015,
        9,
        0.2,
        { flatZ: 0.34 },
      );
    }
  } else if (tailKind === "tuft") {
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4;
      cone(
        `tail-plume-${i + 1}`,
        "tail",
        root,
        add(
          root,
          -T * (0.55 + (i % 3) * 0.2),
          Math.sin(a) * T * 0.45 + T * 0.1,
          Math.cos(a) * T * 0.4,
        ),
        T * 0.16,
        T * 0.24,
        1,
      );
    }
  } else if (tailKind === "display" && !walk && !fly) {
    const hub = add(root, R * 0.1, -R * 0.1, 0);
    const n = species === "peacock" ? 17 : 13;
    for (let i = 0; i < n; i++) {
      const a = (i / (n - 1) - 0.5) * 3.7;
      const far = T * (i % 2 ? 0.92 : 1);
      cone(
        `train-${i + 1}`,
        "tail",
        add(hub, -0.15 * (i % 2), 0, 0),
        add(hub, -far * 0.24, Math.cos(a) * far, Math.sin(a) * far),
        T * 0.035,
        T * (species === "peacock" ? 0.11 : 0.13),
        0.15,
        { flatX: 0.14 },
      );
    }
    cone("tail-base", "tail", root, add(hub, -T * 0.12, T * 0.3, 0), r * 0.7, r * 0.4, 0.8);
  } else {
    // a long train carried behind (walking or flying peafowl)
    for (let i = 0; i < 7; i++) {
      const k = i / 6 - 0.5;
      cone(
        `train-${i + 1}`,
        "tail",
        root,
        [
          root[0] - T * (1 - Math.abs(k) * 0.2),
          Math.max(0.6, root[1] - T * (fly ? 0.05 : 0.3) - Math.abs(k) * 2),
          k * T * 0.24,
        ],
        T * 0.03,
        T * 0.08,
        0.2,
        { flatY: 0.25 },
      );
    }
  }

  const top = H[1] + h * 1.1;
  return { parts, head: H, top, eyes, center, axis, up, bill: { from: B, tip }, disc, neckBase };
}

export function buildBird(shape: BirdShape): Creature & { middle?: number } {
  const { bird, size, chick } = birdOf(shape);
  const standing = geometry(bird, "stand", 0, shape.species, chick);
  const g0 =
    shape.pose === "stand"
      ? geometry(bird, "stand", shape.step, shape.species, chick)
      : geometry(bird, shape.pose, shape.step, shape.species, chick);
  const S =
    (BIRDS[shape.species].cm *
      (shape.variant === "female" ? bird.cm / BIRDS[shape.species].cm : 1) *
      size) /
    standing.top;
  const { parts, head: H, eyes, center, axis, up, bill, disc } = g0;
  const [L, R] = bird.body;
  const h = bird.head;
  const coat = bird.coat;
  const pattern = coat.pattern ?? "plain";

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
  const eyeColor = bird.eye[1];
  const WHITE: Vec3 = [244, 242, 234];

  const paint = (world: Vec3, n: Vec3, scaled: Part, clean = false): Surface => {
    const part = source.get(scaled)!;
    const g = part.group;
    const q = rolled(part, [world[0] / S, world[1] / S, world[2] / S], true);
    const d: Vec3 = [q[0] - center[0], q[1] - center[1], q[2]];
    const u = (d[0] * axis[0] + d[1] * axis[1]) / L;
    const v = (d[0] * up[0] + d[1] * up[1]) / R;
    const hv: Vec3 = [(q[0] - H[0]) / h, (q[1] - H[1]) / h, q[2] / h];
    const fine = clean ? 0 : noise(q[0] * 1.8, q[1] * 1.8, q[2] * 1.8) - 0.5;
    const wob = noise(q[0] * 0.5 + 3, q[1] * 0.5, q[2] * 0.5) - 0.5;
    let color: Vec3 = coat.body;
    let flow: Vec3 = [-axis[0], -axis[1] - 0.2, 0];
    let fur = bird.feather * 0.85;
    let feature: Feature = 0;

    // how far along a feather-like part, and how near its edge
    let along = 0,
      edge = 0;
    if (part.b) {
      const bx = part.b[0] - part.a[0],
        by = part.b[1] - part.a[1],
        bz = part.b[2] - part.a[2];
      along = Math.min(
        1,
        Math.max(
          0,
          ((q[0] - part.a[0]) * bx + (q[1] - part.a[1]) * by + (q[2] - part.a[2]) * bz) /
            (bx * bx + by * by + bz * bz),
        ),
      );
      const fx = part.flatX ?? 1,
        fy = part.flatY ?? 1,
        fz = part.flatZ ?? 1;
      const off: Vec3 = [
        (q[0] - part.a[0] - bx * along) / (fx < 1 ? 3 : 1),
        (q[1] - part.a[1] - by * along) / (fy < 1 ? 3 : 1),
        (q[2] - part.a[2] - bz * along) / (fz < 1 ? 3 : 1),
      ];
      edge = Math.hypot(off[0], off[1], off[2]) / (part.r1! + (part.r2! - part.r1!) * along || 1);
    }

    if (g === "horn") {
      const isBill = part.name.includes("bill");
      let c = isBill ? coat.beak : coat.legs;
      if (isBill) {
        const dx = bill.tip[0] - bill.from[0],
          dy = bill.tip[1] - bill.from[1];
        const t =
          ((q[0] - bill.from[0]) * dx + (q[1] - bill.from[1]) * dy) / (dx * dx + dy * dy || 1);
        if (coat.beakTip) c = mix(c, coat.beakTip, step(0.72, 0.8, t));
        if (bird.bill[0] === "deep" && t < 0.34) c = t > 0.27 ? [240, 214, 120] : [86, 96, 118];
        const nostril = Math.hypot(
          (t - 0.24) * 2.2,
          (q[1] - (bill.from[1] + dy * t)) / (bird.bill[2] || 1) - 0.3,
        );
        if (nostril < 0.22 && bird.bill[0] !== "toucan") c = mix(c, [30, 20, 18], 0.7);
        if (part.name.startsWith("lower")) c = mix(c, [40, 26, 20], 0.18);
        if (bird.bill[0] === "toucan" && t < 0.07) c = [30, 24, 28];
      } else {
        const ring = Math.sin(q[1] * 9 + q[0] * 4);
        c = mix(c, [40, 28, 24], step(0.7, 1, ring) * 0.28);
      }
      return { color: mix(c, [255, 255, 255], Math.max(0, fine) * 0.12), feature: 0, fur: 0, flow };
    }
    if (g === "mane") {
      let c: Vec3 = part.name.startsWith("pouch")
        ? (coat.mark ?? coat.beak)
        : part.name.startsWith("crest")
          ? shape.species === "peacock"
            ? coat.neck!
            : mix(coat.body, [20, 16, 16], 0.4)
          : [204, 40, 36];
      if (shape.species === "guinea-fowl" && part.name.startsWith("crest")) c = [190, 150, 100];
      if (part.name.startsWith("fan-")) c = coat.mark ?? coat.body;
      if (part.name.startsWith("quill-")) c = [36, 32, 36];
      return { color: mix(c, [30, 0, 0], Math.max(0, -fine) * 0.3), feature: 0, fur: 0, flow };
    }

    if (g === "torso" || g === "neck" || g === "head") {
      if (g === "torso") {
        if (coat.back) color = mix(color, coat.back, step(0, 0.5, v + wob * 0.4));
        if (coat.breast)
          color = mix(color, coat.breast, step(-0.1, 0.25, u + wob * 0.3) * step(0.55, 0.1, v));
        if (coat.belly) color = mix(color, coat.belly, step(-0.15, -0.6, v + wob * 0.3));
      } else if (g === "neck") {
        color = coat.neck ?? coat.body;
        if (coat.breast && !coat.neck) color = mix(color, coat.breast, step(0.2, 0.7, n[0]));
        flow = [-0.3, -1, 0];
        fur *= 0.75;
      } else {
        color = coat.head ?? coat.neck ?? coat.body;
        if (coat.crown) color = mix(color, coat.crown, step(0.3, 0.6, hv[1] + wob * 0.3));
        flow = [q[0] - bill.from[0], q[1] - bill.from[1], q[2] - bill.from[2]];
        fur *= 0.5;
      }
      if (
        coat.throat &&
        ((g === "head" &&
          hv[1] < (shape.species === "sparrow" ? -0.48 : -0.3) + wob * 0.2 &&
          hv[0] > (shape.species === "sparrow" ? 0.15 : -0.2)) ||
          (g === "neck" && shape.species !== "sparrow" && n[0] > 0.1) ||
          (g === "torso" &&
            (shape.species === "toucan"
              ? u > 0.28 && v < 0.55
              : shape.species !== "sparrow" && u > 0.46 && v > 0.15 && n[0] > 0.55)))
      )
        color = coat.throat;
    } else if (g === "leg") {
      color = bird.bare && !chick ? coat.legs : (coat.belly ?? coat.breast ?? coat.body);
      fur = bird.bare && !chick ? 0 : bird.feather * 0.7;
      flow = [-0.2, -1, 0];
    } else if (g === "wing") {
      const flight = /secondar|primary/.test(part.name);
      color = flight
        ? (coat.flight ?? coat.wing ?? coat.back ?? coat.body)
        : (coat.wing ?? coat.back ?? coat.body);
      fur = flight ? 0 : bird.feather * 0.35;
    } else if (g === "tail") {
      color = coat.tail ?? coat.flight ?? coat.wing ?? coat.body;
      fur = bird.tail[0] === "tuft" ? 3 : chick ? bird.feather : 0;
      if (bird.tail[0] === "tuft") flow = [-1, -0.6, 0];
    }

    // markings
    const soft = g === "torso" || g === "neck" || g === "head";
    if (pattern === "speckled" && coat.mark && (g === "torso" || g === "wing" || g === "tail")) {
      const dot = noise(q[0] * 1.5 + 7, q[1] * 1.5, q[2] * 1.5);
      color = mix(
        color,
        coat.mark,
        step(0.68, 0.76, dot) *
          (shape.species === "kingfisher" ? (g === "wing" || v > 0.3 ? 0.85 : 0) : 1),
      );
    } else if (
      pattern === "barred" &&
      coat.mark &&
      (g === "wing" || g === "tail" || (g === "torso" && v > 0))
    ) {
      color = mix(
        color,
        coat.mark,
        step(0.2, 0.7, Math.sin((q[0] + q[1] * 0.4) * 3.6 + wob * 3)) * 0.8,
      );
    } else if (
      pattern === "streaked" &&
      coat.mark &&
      (g === "wing" || (g === "torso" && v > -0.1))
    ) {
      const lines =
        g === "wing"
          ? Math.sin(q[1] * 3.6 - q[0] * 0.7 + wob * 2)
          : Math.sin(q[2] * 4.2 + q[1] * 1.6 + wob * 2.4);
      color = mix(color, coat.mark, step(0.35, 0.8, lines + fine * 1.4) * 0.85);
    } else if (pattern === "penguin") {
      const front =
        (g === "torso" && v + wob * 0.12 < -0.02) || (g === "neck" && n[0] > 0.25) || g === "leg";
      if (front)
        color = mix(coat.belly!, coat.mark!, step(L * 0.3, L * 0.62, q[1] - center[1]) * 0.55);
      if ((g === "head" || g === "neck") && Math.abs(q[2]) > h * 0.4) {
        const patch = Math.hypot(
          (q[0] - (H[0] - h * 0.6)) / (h * 0.55),
          (q[1] - (H[1] - h * 0.55)) / (h * 0.75),
        );
        color = mix(color, coat.mark!, step(1.15, 0.75, patch + wob * 0.3));
      }
      if (g === "wing" || g === "head")
        color = g === "head" && Math.abs(q[2]) > h * 0.4 ? color : coat.body;
    } else if (pattern === "pied") {
      if (
        (g === "torso" && u + wob * 0.15 > -0.05 && v < 0.45 && u < 0.52) ||
        (g === "torso" && u > 0.2 && v > 0.45)
      )
        color = WHITE;
    } else if (pattern === "pigeon") {
      if (g === "neck")
        color = mix(
          color,
          noise(q[0], q[1], q[2]) + n[2] * 0.3 > 0.5 ? [72, 128, 108] : [128, 82, 140],
          0.55,
        );
      if (g === "wing" && !/primary/.test(part.name))
        color = mix(
          color,
          coat.mark!,
          Math.max(
            step(0.45, 0.2, Math.abs(u + 0.18) * 6),
            step(0.45, 0.2, Math.abs(u + 0.42) * 6),
          ),
        );
    } else if (pattern === "mallard") {
      if (g === "neck" && q[1] - g0.neckBase[1] < bird.neck[0] * 0.3)
        color = q[1] - g0.neckBase[1] < bird.neck[0] * 0.14 ? coat.breast! : WHITE;
      if (g === "torso" && u > 0.2 && v < 0.6) color = coat.breast!;
      if (g === "torso" && u < -0.42) color = [28, 28, 34];
    } else if (pattern === "owl" && coat.mark) {
      const dots = step(0.7, 0.8, noise(q[0] * 1.9 + 2, q[1] * 1.9, q[2] * 1.9));
      if (g === "torso")
        color = mix(
          color,
          v > 0.15 ? coat.mark : [150, 112, 76],
          v > 0.15
            ? step(0.45, 0.65, noise(q[0] * 0.8, q[1] * 0.8, q[2] * 0.8)) * 0.6 + dots * 0.4
            : dots * 0.8,
        );
      if (g === "wing")
        color = mix(
          color,
          coat.mark,
          step(0.4, 0.9, Math.sin(q[0] * 3 + wob * 4)) * 0.55 + dots * 0.4,
        );
    } else if (pattern === "peacock" && coat.mark) {
      if (g === "wing" && !/primary/.test(part.name))
        color = mix(color, coat.mark, step(0.1, 0.7, Math.sin(q[0] * 3.2 + q[1] * 1.4 + wob * 5)));
    }
    if (shape.species === "toucan" && g === "torso" && v < -0.4 && u < -0.3) color = [200, 40, 36];
    if (!chick && shape.species === "parrot" && g === "torso" && u < -0.45) color = coat.tail!;
    if (!chick && shape.species === "macaw" && g === "tail" && along > 0.72) color = coat.flight!;
    if (chick && shape.species === "penguin" && g === "head")
      color =
        Math.hypot((hv[1] + 0.05) * 1.1, (hv[0] - 0.5) * 0.9) < 0.62 ? coat.face! : coat.head!;

    // overlapping feather tips
    if (!chick && !clean && (g === "torso" || g === "neck" || /coverts|arm|hand/.test(part.name))) {
      const col = q[0] * 1.15 + wob * 1.8,
        row =
          q[1] * 1.7 +
          q[2] * 1.7 +
          (Math.floor(col) % 2) * 0.5 +
          noise(q[0] * 1.3, q[1] * 1.3, q[2] * 1.3) * 0.8;
      const fx = col - Math.floor(col),
        fy = row - Math.floor(row);
      const rim = step(0.34, 0.5, Math.hypot(fx - 0.5, (fy - 0.5) * 0.9)) * step(0.62, 0.3, fx);
      const pale = (color[0] + color[1] + color[2]) / 765;
      color = mix(color, [24, 18, 18], rim * (g === "wing" ? 0.26 : 0.15) * (1 - pale * 0.6));
    }
    // flight and tail feathers: a darker rim and a shaft
    if (
      (g === "wing" && /secondar|primary/.test(part.name)) ||
      (g === "tail" && !chick && bird.tail[0] !== "tuft" && !part.name.startsWith("train"))
    ) {
      color = mix(color, [20, 16, 18], step(0.6, 0.95, edge) * 0.42);
      color = mix(color, mix(color, [255, 244, 220], 0.35), step(0.16, 0.05, edge) * 0.6);
    }
    if (part.name.startsWith("train") && shape.species === "turkey") {
      color =
        along > 0.93
          ? [232, 214, 180]
          : along > 0.82
            ? [44, 30, 22]
            : mix(coat.tail!, coat.mark!, step(0.2, 0.7, Math.sin(along * 34)) * 0.7);
      color = mix(color, [20, 14, 12], step(0.7, 0.98, edge) * 0.4);
    } else if (part.name.startsWith("train")) {
      // the peacock's eye spots sit near the end of each feather
      const spot = Math.hypot((along - 0.82) / 0.13, edge / 0.85);
      color = mix(
        coat.tail!,
        [130, 110, 46],
        step(0.2, 0.9, Math.sin(along * 60 + edge * 7)) * 0.3,
      );
      if (spot < 1)
        color =
          spot < 0.3
            ? [20, 30, 100]
            : spot < 0.55
              ? [20, 150, 170]
              : spot < 0.82
                ? [176, 110, 40]
                : [204, 180, 90];
      color = mix(color, [14, 40, 30], step(0.75, 0.98, edge) * 0.35);
    }

    if (soft) {
      const eye = eyes[q[2] < 0 ? 0 : 1];
      const e3: Vec3 = [q[0] - eye.at[0], q[1] - eye.at[1], q[2] - eye.at[2]];
      const far = Math.hypot(e3[0], e3[1], e3[2]) / eye.r;
      // bare or coloured skin round the eye
      if (g === "head" && coat.face && !chick && !disc && pattern !== "streaked") {
        const reachFace =
          shape.species === "puffin"
            ? 4.4
            : shape.species === "macaw" || shape.species === "parrot"
              ? 3.2
              : shape.species === "swan"
                ? 2.2
                : 2.4;
        const patch =
          shape.species === "kingfisher"
            ? Math.hypot(
                (e3[0] + eye.r * 2.2) / (eye.r * 2.4),
                (e3[1] + eye.r * 0.2) / (eye.r * 1.1),
              ) < 1
            : far < reachFace + wob * 2;
        if (patch) {
          color = coat.face;
          fur = shape.species === "kingfisher" ? fur : 0.1;
        }
        if (shape.species === "swan" && hv[0] > 0.55 && hv[1] > -0.35 && hv[1] < 0.5) {
          color = coat.face;
          fur = 0;
        }
      }
      if (
        g === "head" &&
        shape.species === "sparrow" &&
        coat.face &&
        Math.hypot((e3[0] - eye.r) / (eye.r * 2.4), e3[1] / (eye.r * 1.1)) + wob * 0.5 < 1
      )
        color = coat.face;
      if (disc && g === "head" && hv[0] > 0.35) {
        const heart = Math.hypot(
          q[2] / (h * 0.86),
          (q[1] - disc[1] - Math.abs(q[2]) * 0.18) / (h * 0.92),
        );
        if (heart < 1.04) {
          color =
            heart > 0.86
              ? [168, 112, 62]
              : mix(coat.face!, [222, 190, 150], step(0.3, 0.05, Math.abs(q[2]) / h) * 0.5);
          flow = [0, q[1] - disc[1], q[2]];
          fur = bird.feather * 0.45;
        }
      }
      if (g === "head" && far < 2.1) {
        const k: Vec3 = [e3[0] / (far * eye.r), e3[1] / (far * eye.r), e3[2] / (far * eye.r)];
        const facing = k[0] * eye.aim[0] + k[1] * eye.aim[1] + k[2] * eye.aim[2];
        const eu = k[0] * eye.right[0] + k[2] * eye.right[2],
          ev = k[1];
        const e = eu * eu + ev * ev;
        if (facing > 0.25 && e < 0.72 && far < 1.45) {
          if (e < 0.3 || eyeColor[0] < 70) {
            feature = 2;
            color =
              eyeColor[0] < 70 ? mix([14, 10, 10], eyeColor, step(0.3, 0.7, e)) : [14, 11, 10];
          } else {
            feature = 1;
            color = mix(eyeColor, [40, 20, 8], step(0.5, 0.72, e) * 0.7);
          }
          if (e > 0.62) {
            feature = 3;
            color = [30, 20, 18];
          }
          const gz = eye.aim[2] + 0.4,
            gl = Math.hypot(eye.aim[0], 0.42, gz);
          if ((k[0] * eye.aim[0] + k[1] * 0.42 + k[2] * gz) / gl > 0.965) {
            feature = 6;
            color = [255, 255, 255];
          }
          fur = 0;
        } else if (facing > 0.3 && e < 1.15 && far < 1.5) {
          color = coat.ring ?? mix(color, [40, 26, 20], 0.55);
          fur = 0.06;
        } else if (coat.ring && facing > 0.3 && far < 2) {
          color = coat.face ?? color;
        }
      }
    }

    if (chick) {
      flow = [
        noise(q[0] * 2, q[1] * 2, q[2] * 2) - 0.5,
        noise(q[0] * 2 + 9, q[1] * 2, q[2] * 2) - 0.8,
        noise(q[0] * 2, q[1] * 2 + 9, q[2] * 2) - 0.5,
      ];
      if (g === "head" && feature === 0) fur = bird.feather * 0.5;
    }
    if (feature === 0) {
      color = mix(color, [0, 0, 0], Math.max(0, -fine) * 0.2);
      color = mix(color, [255, 246, 230], Math.max(0, fine) * 0.12);
    }
    return { color, feature, fur: fur * S, flow };
  };

  return {
    parts: sized,
    unit: S * 1.05,
    pivot: 0,
    paint,
    whiskers: [],
    middle: shape.pose === "fly" ? center[1] * S : undefined,
  };
}

export function renderBird(
  shape: BirdShape,
  look: Look,
  turn: number,
  size: Omit<RenderOptions, "look" | "turn">,
): Picture {
  const creature = buildBird(shape);
  return renderCreature(creature, {
    ...size,
    look,
    turn,
    middle: creature.middle,
    shadow: shape.pose === "fly" ? false : size.shadow,
  });
}
