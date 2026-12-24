/**
 * One parametric human. No stored art: every person is these numbers.
 * Growth and ageing figures: head = about 1/4 of length at birth; upper:lower body ratio 1.7 at birth, 1.5 at 1 year,
 * 1.2 at 5, 1.0 after 7 (MSD Manual); height loss from 30 to 80 of about 5 cm (men) and 8 cm (women) (Baltimore
 * Longitudinal Study of Aging). Skin tones: Monk Skin Tone Scale (Ellis Monk, skintone.google, CC BY 4.0).
 * Widths are drawing values, not clinical measurements. There is no "race" switch: each trait is its own control.
 */
export type Sex = "female" | "male" | "neutral";
export type HairStyle =
  | "auto"
  | "bald"
  | "buzz"
  | "short"
  | "afro"
  | "bob"
  | "long"
  | "ponytail"
  | "bun"
  | "braids"
  | "locs";
export type HairTexture = "straight" | "wavy" | "curly" | "coily";
export type Limb = "leftArm" | "rightArm" | "leftLeg" | "rightLeg";
export type LimbState = "full" | "short" | "prosthetic";
export const SLIDERS = [
  "head",
  "neck",
  "shoulders",
  "chest",
  "bust",
  "belly",
  "waist",
  "hips",
  "butt",
  "arms",
  "legs",
  "hands",
  "feet",
] as const;
export type Sliders = Record<(typeof SLIDERS)[number], number>;
export const SKIN = [
  "#f6ede4",
  "#f3e7db",
  "#f7ead0",
  "#eadaba",
  "#d7bd96",
  "#a07e56",
  "#825c43",
  "#604134",
  "#3a312a",
  "#292420",
] as const;

export interface FaceSpec {
  shape: "oval" | "round" | "square" | "heart" | "long";
  eyeSize: number;
  eyeSpacing: number;
  eyeTilt: number;
  lid: "crease" | "monolid" | "hooded";
  iris: string;
  noseWidth: number;
  noseLength: number;
  lips: number;
  mouthWidth: number;
  brows: number;
  ears: number;
  beard: "none" | "stubble" | "moustache" | "full";
  freckles: boolean;
  vitiligo: boolean;
  glasses: boolean;
}
export interface HumanSpec {
  age: number;
  sex: Sex;
  heightCm?: number;
  /** -1 very thin, 0 average, 1 very heavy. */
  weight: number;
  /** 0..1 */
  muscle: number;
  body: Partial<Sliders>;
  face: Partial<FaceSpec>;
  /** Monk tone 1..10, or any hex colour. */
  skin: number | string;
  hair: { style: HairStyle; texture: HairTexture; color: string };
  outfit: {
    top: string;
    bottom: "trousers" | "shorts" | "skirt" | "dress";
    bottomColor: string;
    shoes: string;
  };
  limbs: Partial<Record<Limb, LimbState>>;
}
export type HumanInput = Partial<Omit<HumanSpec, "hair" | "outfit">> & {
  hair?: Partial<HumanSpec["hair"]>;
  outfit?: Partial<HumanSpec["outfit"]>;
};

export const AGE_PRESETS = {
  newborn: { age: 0 },
  baby: { age: 0.8 },
  toddler: { age: 2 },
  child: { age: 6 },
  preteen: { age: 11 },
  teen: { age: 15 },
  youngAdult: { age: 22 },
  adult: { age: 35 },
  middleAged: { age: 52 },
  senior: { age: 68 },
  elder: { age: 82 },
  oldest: { age: 115 },
} satisfies Record<string, HumanInput>;

export const BODY_PRESETS = {
  average: {},
  thin: { weight: -0.8 },
  slim: { weight: -0.4 },
  athletic: { muscle: 0.55, weight: -0.1 },
  muscular: { muscle: 1, body: { shoulders: 0.4, neck: 0.4 } },
  chubby: { weight: 0.4 },
  fat: { weight: 0.95 },
  bigBelly: { weight: 0.25, body: { belly: 1 } },
  pear: { sex: "female", body: { hips: 0.8, butt: 0.4, shoulders: -0.3 } },
  hourglass: { sex: "female", body: { bust: 0.6, hips: 0.6, waist: -0.5 } },
  broadChest: { sex: "male", muscle: 0.6, body: { chest: 1, shoulders: 0.6 } },
  bigBust: { sex: "female", body: { bust: 1 } },
  bigButt: { body: { butt: 1, hips: 0.4 } },
  bigHead: { body: { head: 0.8 } },
  tall: { heightCm: 198, body: { legs: 0.4 } },
  short: { heightCm: 150 },
  giant: { heightCm: 250, body: { legs: 0.3, hands: 0.4, feet: 0.4 } },
  shortStature: { heightCm: 128, body: { legs: -1, arms: -1, head: 0.15 } },
} satisfies Record<string, HumanInput>;

export const DEFAULT_SPEC: HumanSpec = {
  age: 30,
  sex: "neutral",
  weight: 0,
  muscle: 0.1,
  body: {},
  face: {},
  skin: 6,
  hair: { style: "auto", texture: "straight", color: "#2a1d17" },
  outfit: { top: "#3f7fd9", bottom: "trousers", bottomColor: "#37474f", shoes: "#23232a" },
  limbs: {},
};
const DEFAULT_FACE: FaceSpec = {
  shape: "oval",
  eyeSize: 0,
  eyeSpacing: 0,
  eyeTilt: 0,
  lid: "crease",
  iris: "#3b2618",
  noseWidth: 0,
  noseLength: 0,
  lips: 0,
  mouthWidth: 0,
  brows: 0,
  ears: 0,
  beard: "none",
  freckles: false,
  vitiligo: false,
  glasses: false,
};

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
function at(table: readonly (readonly number[])[], x: number, col: number): number {
  if (x <= table[0][0]) return table[0][col];
  for (let i = 1; i < table.length; i++) {
    const [a, b] = [table[i - 1], table[i]];
    if (x <= b[0]) return lerp(a[col], b[col], (x - a[0]) / (b[0] - a[0]));
  }
  return table[table.length - 1][col];
}
export function mix(a: string, b: string, t: number): string {
  const n = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [n(a), n(b)];
  return (
    "#" +
    x
      .map((v, i) =>
        Math.round(clamp(lerp(v, y[i], t), 0, 255))
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}

// age, male cm, female cm, heads tall, leg fraction
const GROWTH = [
  [0, 50, 49, 4.0, 0.37],
  [0.5, 67, 66, 4.15, 0.385],
  [1, 76, 74, 4.3, 0.4],
  [2, 87, 86, 4.8, 0.42],
  [3, 96, 95, 5.15, 0.43],
  [5, 110, 109, 5.7, 0.455],
  [7, 122, 121, 6.2, 0.49],
  [10, 138, 138, 6.6, 0.5],
  [12, 149, 151, 6.9, 0.5],
  [14, 164, 160, 7.15, 0.5],
  [16, 173, 162, 7.35, 0.5],
  [18, 176, 163, 7.5, 0.5],
  [122, 176, 163, 7.5, 0.5],
] as const;
// age, shoulder, chest, waist, hip (half widths), chest, waist, hip (half depths), arm, thigh, neck: fractions of stature
const CHILD = [
  [0, 0.135, 0.125, 0.128, 0.115, 0.1, 0.11, 0.09, 0.046, 0.072, 0.052],
  [2, 0.128, 0.108, 0.108, 0.102, 0.082, 0.085, 0.078, 0.038, 0.062, 0.042],
  [7, 0.115, 0.09, 0.08, 0.09, 0.063, 0.058, 0.064, 0.027, 0.047, 0.032],
  [12, 0.115, 0.087, 0.075, 0.092, 0.059, 0.052, 0.063, 0.026, 0.047, 0.03],
] as const;
const ADULT = {
  male: [0.128, 0.093, 0.08, 0.093, 0.065, 0.057, 0.066, 0.03, 0.05, 0.035],
  female: [0.114, 0.084, 0.071, 0.108, 0.06, 0.052, 0.07, 0.026, 0.055, 0.029],
} as const;

export interface Body {
  spec: HumanSpec;
  face: FaceSpec;
  sliders: Sliders;
  adult: boolean;
  skin: string;
  hairColor: string;
  hairStyle: Exclude<HairStyle, "auto">;
  height: number;
  headH: number;
  headW: number;
  headD: number;
  neckLen: number;
  neckR: number;
  torso: number;
  thigh: number;
  shin: number;
  ankle: number;
  foot: number;
  upperArm: number;
  foreArm: number;
  hand: number;
  shW: number;
  chW: number;
  waW: number;
  hiW: number;
  chF: number;
  chB: number;
  waF: number;
  waB: number;
  hiF: number;
  hiB: number;
  armR: number;
  legR: number;
  stoop: number;
  soft: { belly: number; bust: number; butt: number };
}

export function mergeSpec(...parts: HumanInput[]): HumanSpec {
  let s: HumanSpec = structuredClone(DEFAULT_SPEC);
  for (const p of parts) {
    s = {
      ...s,
      ...p,
      body: { ...s.body, ...p.body },
      face: { ...s.face, ...p.face },
      hair: { ...s.hair, ...p.hair },
      outfit: { ...s.outfit, ...p.outfit },
      limbs: { ...s.limbs, ...p.limbs },
    };
  }
  return s;
}

export function resolveBody(input: HumanInput | HumanSpec): Body {
  const spec = mergeSpec(input as HumanInput);
  const age = clamp(Number.isFinite(spec.age) ? spec.age : 30, 0, 122);
  spec.age = age;
  const adult = age >= 18;
  const sliders = Object.fromEntries(
    SLIDERS.map((k) => [k, clamp(spec.body[k] ?? 0, -1, 1)]),
  ) as Sliders;
  const face: FaceSpec = { ...DEFAULT_FACE, ...spec.face };
  let weight = clamp(spec.weight, -1, 1);
  let muscle = clamp(spec.muscle, 0, 1);
  // Rules for children: adult shape controls are off, and nothing below can switch them back on.
  if (!adult) {
    sliders.bust = sliders.butt = sliders.hips = sliders.chest = sliders.waist = 0;
    muscle = Math.min(muscle, 0.2);
    face.beard = "none";
  }
  // How far female and male shapes have separated (0 in childhood).
  const puberty = clamp((age - 10) / 8, 0, 1);
  const fem = spec.sex === "female" ? 1 : spec.sex === "male" ? 0 : 0.5;

  const male = at(GROWTH, age, 1),
    female = at(GROWTH, age, 2);
  let height = lerp(male, female, fem);
  if (spec.heightCm)
    height = adult
      ? clamp(spec.heightCm, 100, 275)
      : height * clamp(spec.heightCm / height, 0.8, 1.2);
  const lossM = at(
      [
        [30, 0],
        [70, 3],
        [80, 5],
        [122, 9],
      ],
      age,
      1,
    ),
    lossF = at(
      [
        [30, 0],
        [70, 5],
        [80, 8],
        [122, 13],
      ],
      age,
      1,
    );
  height -= lerp(lossM, lossF, fem);

  const col = (i: number) => {
    const grown = lerp(ADULT.male[i - 1], ADULT.female[i - 1], fem);
    return age < 12
      ? at(CHILD, age, i)
      : lerp(at(CHILD, 12, i), grown, clamp((age - 12) / 6, 0, 1));
  };
  const fat = Math.max(0, weight),
    lean = Math.min(0, weight);
  const old = clamp((age - 55) / 35, 0, 1);
  const belly = fat * (1 - 0.4 * fem * puberty) + Math.max(0, sliders.belly) + old * 0.15;
  const gyn = fat * (0.25 + 0.3 * fem * puberty);
  const w = (i: number, k: number) => col(i) * height * k;

  const headH = (height / at(GROWTH, age, 3)) * (1 + 0.32 * sliders.head);
  const neckLen = height * lerp(0.012, 0.035, clamp(age / 8, 0, 1)) * (1 + 0.5 * sliders.neck);
  const legLen = height * at(GROWTH, age, 4) * (1 + 0.2 * sliders.legs);
  const ankle = height * 0.035;
  const limbK = 1 + 0.55 * fat + 0.3 * lean;

  const chW = w(2, 1 + 0.3 * fat + 0.12 * lean + 0.22 * sliders.chest + 0.12 * muscle);
  const chD = w(5, 1 + 0.4 * fat + 0.15 * lean + 0.25 * sliders.chest + 0.1 * muscle);
  const waW = w(
    3,
    1 + 0.6 * fat + 0.25 * lean + 0.22 * sliders.waist + 0.3 * Math.max(0, sliders.belly),
  );
  const waD = w(6, 1 + 0.35 * fat + 0.22 * lean);
  const hiW = w(4, 1 + 0.25 * fat + 0.1 * lean + gyn * 0.4 + 0.24 * sliders.hips);
  const hiD = w(7, 1 + 0.25 * fat + 0.12 * lean + gyn * 0.3);
  const bust =
    adult && fem > 0 ? Math.max(0, 0.6 + sliders.bust + 0.3 * fat) * fem * height * 0.022 : 0;
  const bellyOut = belly * height * 0.055;
  const buttOut = Math.max(0, sliders.butt) * height * 0.045 + gyn * height * 0.02;

  const stoop = at(
    [
      [50, 0],
      [65, 0.1],
      [80, 0.25],
      [95, 0.42],
      [122, 0.5],
    ],
    age,
    1,
  );
  let hairStyle: Body["hairStyle"] =
    spec.hair.style === "auto"
      ? age < 1
        ? "buzz"
        : fem > 0.5
          ? "long"
          : "short"
      : spec.hair.style;
  if (spec.hair.style === "auto" && age > 72 && fem < 0.5) hairStyle = "buzz";
  const grey = face.vitiligo
    ? 0
    : at(
        [
          [38, 0],
          [55, 0.4],
          [75, 1],
        ],
        age,
        1,
      );

  return {
    spec,
    face,
    sliders,
    adult,
    hairStyle,
    stoop,
    skin: typeof spec.skin === "number" ? SKIN[clamp(Math.round(spec.skin), 1, 10) - 1] : spec.skin,
    hairColor: mix(spec.hair.color, "#d6d6d2", grey),
    height,
    headH,
    headW: headH * lerp(0.4, 0.33, clamp(age / 16, 0, 1)) * (1 + 0.14 * fat),
    headD: headH * 0.42,
    neckLen,
    neckR: w(10, 1 + 0.5 * fat + 0.25 * muscle + 0.25 * sliders.neck),
    torso: Math.max(height * 0.2, height - headH - neckLen - legLen),
    thigh: (legLen - ankle) * 0.52,
    shin: (legLen - ankle) * 0.48,
    ankle,
    foot: height * 0.145 * (1 + 0.35 * sliders.feet),
    upperArm: height * 0.168 * (1 + 0.2 * sliders.arms),
    foreArm: height * 0.145 * (1 + 0.2 * sliders.arms),
    hand: height * 0.104 * (1 + 0.35 * sliders.hands),
    shW: w(1, 1 + 0.12 * fat + 0.14 * muscle + 0.18 * sliders.shoulders + 0.06 * sliders.chest),
    chW,
    waW,
    hiW,
    chF: chD + bust,
    chB: chD,
    waF: waD + bellyOut,
    waB: waD,
    hiF: hiD + bellyOut * 0.45,
    hiB: hiD + buttOut,
    armR: w(8, limbK * (1 + 0.35 * muscle)),
    legR: w(9, limbK * (1 + 0.2 * muscle)),
    soft: {
      belly: bellyOut + fat * height * 0.02,
      bust: adult ? bust : 0,
      butt: adult ? buttOut : 0,
    },
  };
}
