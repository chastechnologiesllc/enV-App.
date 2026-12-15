/**
 * What a person looks like, as numbers: how big the head is for the height (a boy is not a small man), how slim, what they
 * wear and how their hair is styled. Pure maths and tables, so a test can check them without a browser; the Babylon side
 * (babylon-human.ts) only applies the result to the real body model.
 */
import { hexToLinear } from "./colour-math.ts";
import { TUNE_KEYS, heightFactor, mergeTunes } from "./body-tune.ts";
import type { BodyTune, TuneKey } from "./body-tune.ts";

export const AGE_NAMES = ["toddler", "child", "teen", "adult", "elder"] as const;
export type AgeName = (typeof AGE_NAMES)[number];

export const BUILD_NAMES = ["slim", "average", "strong"] as const;
export type BuildName = (typeof BUILD_NAMES)[number];

export const TOP_NAMES = ["tshirt", "longsleeve", "tank", "none"] as const;
export type TopName = (typeof TOP_NAMES)[number];

export const BOTTOM_NAMES = ["trousers", "shorts", "skirt", "gown", "none"] as const;
export type BottomName = (typeof BOTTOM_NAMES)[number];

export const FOOTWEAR_NAMES = ["shoes", "barefoot"] as const;
export type FootwearName = (typeof FOOTWEAR_NAMES)[number];

/** The usual standing height of each age, in metres. */
export const AGE_HEIGHT: Readonly<Record<AgeName, number>> = { toddler: 0.9, child: 1.3, teen: 1.62, adult: 1.75, elder: 1.68 };

/** The height the stock adult body model is scaled from: heads and limbs are sized against it. */
export const ADULT_REFERENCE_HEIGHT = 1.75;

export { TUNE_KEYS };

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * How much bigger than the adult's the head should be for a person of this height. A child's head is a larger part of the
 * body: about 1/5.5 of a five-year-old's height against 1/7.5 for an adult, so a 1.1 m child needs a head at least 1.35 times
 * the size the adult model would have at that height (a little more than that reads better at a distance).
 */
export function headScaleForHeight(height: number): number {
  const ratio = clamp(height, 0.3, 3) / ADULT_REFERENCE_HEIGHT;
  return Math.round(clamp(1 + 1.5 * Math.max(0, 0.97 - ratio), 1, 1.6) * 1000) / 1000;
}

/** The age a height most likely means when the person did not say one. */
export function ageForHeight(height: number): AgeName {
  if (height < 1.0) return "toddler";
  if (height < 1.5) return "child";
  if (height < 1.7) return "teen";
  return "adult";
}

/** The adjustments each named build stands for: the stock model is an athlete, so "strong" is as modelled and the others slim it down. */
export const BUILD_TUNES: Readonly<Record<BuildName, Readonly<Partial<Record<TuneKey, number>>>>> = {
  slim: { chest: 0.82, waist: 0.82, hips: 0.86, armGirth: 0.8, legGirth: 0.8 },
  average: { chest: 0.92, waist: 0.92, hips: 0.94, armGirth: 0.9, legGirth: 0.9 },
  strong: {},
};

/**
 * Named body shapes: a recipe of adjustments you can name in a prompt or in the scene file ("shape": "heavyset"). They are multipliers
 * on top of the age and build, and the person's own single adjustments are multiplied on top of those, so
 * `"shape": "lanky", "legLength": 1.2` is a lanky person with 20 % longer legs than that.
 */
export const SHAPE_PRESETS = {
  athletic: { chest: 1.1, waist: 0.95, shoulderWidth: 1.08, armGirth: 1.08, legGirth: 1.05 },
  bodybuilder: { chest: 1.3, waist: 1.02, shoulderWidth: 1.18, armGirth: 1.4, legGirth: 1.22, neckLength: 0.9, hips: 1.04 },
  heavyset: { chest: 1.2, waist: 1.5, hips: 1.3, armGirth: 1.25, legGirth: 1.25, shoulderWidth: 1.05 },
  stocky: { legLength: 0.86, armLength: 0.92, neckLength: 0.8, chest: 1.15, waist: 1.2, hips: 1.1, armGirth: 1.15, legGirth: 1.15 },
  lanky: { legLength: 1.12, armLength: 1.1, torsoLength: 1.05, neckLength: 1.15, chest: 0.9, waist: 0.85, armGirth: 0.85, legGirth: 0.85 },
  hourglass: { chest: 1.1, waist: 0.76, hips: 1.18, shoulderWidth: 0.95 },
  pear: { chest: 0.92, waist: 1.05, hips: 1.3, legGirth: 1.15, shoulderWidth: 0.95 },
  bighead: { headSize: 1.5, handSize: 1.2, footSize: 1.2, legLength: 0.82, armLength: 0.86 },
} as const satisfies Record<string, Partial<Record<TuneKey, number>>>;
export type ShapeName = keyof typeof SHAPE_PRESETS;
export const SHAPE_NAMES = Object.keys(SHAPE_PRESETS) as ShapeName[];

/** Children are not muscular; toddlers are round. Everyone else is average unless the person said otherwise. */
export function defaultBuild(height: number, age: AgeName): BuildName {
  if (age === "toddler" || height < 1.05) return "average";
  if (age === "child" || age === "teen" || height < 1.68) return "slim";
  return "average";
}

export type HairStyleName = "short" | "long" | "afro" | "bun" | "cap" | "bald";

/** Which of the library's hair pieces make each style (verified against the checked-in models; see asset-catalog.ts). */
export const HAIR_PIECE: Readonly<Record<Exclude<HairStyleName, "bald">, string>> = {
  short: "library/people_human_06",
  cap: "library/people_human_06",
  afro: "library/people_human_03",
  bun: "library/people_human_03",
  long: "library/people_human_04",
};
export const BEARD_PIECE = "library/people_human_05";

/** The grey hair turns people get when they are old. */
export const ELDER_HAIR = "#cfcfcf";

export interface HumanLookInput {
  height: number;
  age?: string;
  build?: string;
  top?: string;
  bottom?: string;
  footwear?: string;
  hair?: string;
  hairColor?: string;
  skin?: string;
  shirt?: string;
  pants?: string;
  shoes?: string;
  beard?: boolean;
  /** A named body shape (SHAPE_PRESETS). */
  shape?: string;
  /** Adjustments to single parts of the body, as multipliers (1 = the build and age's own shape): see body-tune.ts. */
  tune?: Partial<Record<TuneKey, number>>;
  /** True for the female body model. */
  female?: boolean;
  /** Which of the above the person actually asked for (the rest are taste defaults and may follow the age). */
  explicit?: readonly string[];
}

export interface HumanLook {
  height: number;
  age: AgeName;
  build: BuildName;
  /** What age and build make of the stock body; `height` is the person's height with exactly this shape. */
  preset: BodyTune;
  /** The preset with the person's own adjustments on top: the shape that is built. */
  tune: BodyTune;
  top: TopName;
  bottom: BottomName;
  footwear: FootwearName;
  hair: HairStyleName;
  hairColor: string;
  skin: string;
  shirt: string;
  pants: string;
  shoes: string;
  beard: boolean;
}

const oneOf = <T extends string>(list: readonly T[], value: string | undefined): T | undefined => list.find((v) => v === value);

/** Resolves a person's look from the object's settings, filling what was not said with sensible defaults for the age. */
export function resolveHumanLook(input: HumanLookInput): HumanLook {
  const height = clamp(input.height, 0.4, 40);
  const age = oneOf(AGE_NAMES, input.age) ?? ageForHeight(height);
  const build = oneOf(BUILD_NAMES, input.build) ?? defaultBuild(height, age);
  const said = new Set(input.explicit ?? []);
  const hairColor = said.has("hairColor") || age !== "elder" ? input.hairColor ?? "#2b2118" : ELDER_HAIR;
  const hairChoice = oneOf(["short", "long", "afro", "bun", "cap", "bald"] as const, input.hair);
  const hair: HairStyleName = hairChoice ?? (input.female ? "long" : "short");
  const child = age === "toddler" || age === "child";
  const shape = oneOf(SHAPE_NAMES, input.shape);
  const bottom: BottomName = oneOf(BOTTOM_NAMES, input.bottom) ?? (child && !input.female ? "shorts" : "trousers");
  const preset = mergeTunes(BUILD_TUNES[build], { headSize: headScaleForHeight(height) });
  return {
    height,
    age,
    build,
    preset,
    tune: mergeTunes(preset, shape ? SHAPE_PRESETS[shape] : undefined, input.tune),
    top: oneOf(TOP_NAMES, input.top) ?? (bottom === "gown" ? "tank" : "tshirt"),
    bottom,
    footwear: oneOf(FOOTWEAR_NAMES, input.footwear) ?? "shoes",
    hair,
    hairColor,
    skin: input.skin ?? "#e0b48f",
    shirt: input.shirt ?? "#3f7fd9",
    pants: input.pants ?? "#37474f",
    shoes: input.shoes ?? "#2b2f36",
    beard: input.beard ?? false,
  };
}

/**
 * The colour multiplier that turns a texture whose average colour is `base` into one that looks `target`. Both are #rrggbb in
 * the usual (gamma) encoding; the product is worked out in linear light and returned as the gamma-encoded colour Babylon
 * wants for a material's albedo, which may go above 1 (a brighter result than the texture has).
 */
export function tintToward(base: string, target: string): [number, number, number] {
  const b = hexToLinear(base);
  const t = hexToLinear(target);
  return [0, 1, 2].map((i) => {
    const ratio = clamp(t[i] / Math.max(b[i], 0.004), 0.02, 12);
    return Math.pow(ratio, 1 / 2.2);
  }) as [number, number, number];
}

/** The average colour of the stock models' skin and hair textures, measured from the checked-in GLB files (sRGB). */
export const STOCK_SKIN_BASE = "#a77451";
export const STOCK_HAIR_BASE = "#8f9089";

/**
 * How tall a rigged person scene object really stands: its `height` is the height with the age and build's shape, and the person's
 * own adjustments (longer legs, a bigger head...) change it from there. For framing the camera and sizing physics without loading
 * the model.
 */
export function standingHeight(params: Readonly<Record<string, unknown>>, fallback = 1.75): number {
  const number = (key: string): number | undefined => (typeof params[key] === "number" && Number.isFinite(params[key]) ? (params[key] as number) : undefined);
  const text = (key: string): string | undefined => (typeof params[key] === "string" ? (params[key] as string) : undefined);
  const tune: Partial<Record<TuneKey, number>> = {};
  for (const key of TUNE_KEYS) tune[key] = number(key);
  const look = resolveHumanLook({ height: number("height") ?? fallback, age: text("age"), build: text("build"), shape: text("shape"), tune });
  return look.height * (heightFactor(look.tune) / heightFactor(look.preset));
}
