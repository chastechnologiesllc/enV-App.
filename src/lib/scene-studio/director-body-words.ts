/**
 * Plain words about a person's body, age and clothes → the numbers that shape them (body-tune.ts, body-look.ts). "A tall boy with a big
 * chest and very long legs, wearing a hoodie and shorts" becomes `{ tune: { chest: 1.3, legLength: 1.48 }, top: "longsleeve",
 * bottom: "shorts" }`. The same numbers can be typed in the scene file, so a prompt and a hand edit are two ways of writing one thing.
 *
 * It reads the words around one person (the director's appearance reader hands them over); it never throws, matches whole words only
 * and gives the same answer for the same words. Pure.
 */
import { AGE_NAMES, BUILD_NAMES, SHAPE_NAMES } from "./body-look.ts";
import type { AgeName, BottomName, BuildName, FootwearName, ShapeName, TopName } from "./body-look.ts";
import { TUNE_MAX, TUNE_MIN } from "./body-tune.ts";
import type { TuneKey } from "./body-tune.ts";

export interface BodyWords {
  age?: AgeName;
  build?: BuildName;
  shape?: ShapeName;
  top?: TopName;
  bottom?: BottomName;
  footwear?: FootwearName;
  beard?: boolean;
  tune?: Partial<Record<TuneKey, number>>;
  /** An absolute height in metres ("2 m tall", "six feet tall"). */
  height?: number;
}

// ---- how big each word means ------------------------------------------------------------------------------------------------------------

/** How far from 1 a word moves a part, before an intensifier: "big" is a third more, "tiny" is 40 % less. */
const UP: Readonly<Record<string, number>> = {
  big: 0.3, bigger: 0.3, large: 0.3, larger: 0.3, broad: 0.3, broader: 0.3, wide: 0.3, wider: 0.3, thick: 0.3, thicker: 0.3, long: 0.3, longer: 0.3, tall: 0.3, taller: 0.3,
  strong: 0.25, muscular: 0.3, powerful: 0.3, heavy: 0.3, round: 0.25, huge: 0.6, massive: 0.6, enormous: 0.7, gigantic: 0.7, giant: 0.7, oversized: 0.6,
};
const DOWN: Readonly<Record<string, number>> = {
  small: -0.2, smaller: -0.2, little: -0.2, narrow: -0.2, narrower: -0.2, thin: -0.2, thinner: -0.2, short: -0.25, shorter: -0.25, slim: -0.2, slender: -0.2, flat: -0.15,
  tiny: -0.4, skinny: -0.35, petite: -0.3, puny: -0.4, scrawny: -0.35, bony: -0.3,
};
const MODIFIER: Readonly<Record<string, number>> = { ...UP, ...DOWN };
const LENGTH_WORDS: ReadonlySet<string> = new Set(["long", "longer", "tall", "taller", "short", "shorter"]);

/** "very long" moves a part further, "slightly long" less. */
const INTENSIFIERS: Readonly<Record<string, number>> = {
  very: 1.6, really: 1.6, extremely: 2, super: 2, incredibly: 2, so: 1.5, too: 1.6, ridiculously: 2, massively: 2, quite: 1.2, rather: 1.2,
  slightly: 0.5, somewhat: 0.6, "a bit": 0.5, "a little": 0.5, "a touch": 0.4, "kind of": 0.6, fairly: 0.8,
};

const PART_WORDS = "chest|waist|hips?|shoulders?|arms?|forearms?|legs?|thighs?|calves|neck|head|hands?|feet|foot|torso|body|belly|stomach|tummy|bust|trunk";

type PartKey = "chest" | "waist" | "hips" | "shoulders" | "arms" | "legs" | "neck" | "head" | "hands" | "feet" | "torso";

function partOf(word: string): PartKey | undefined {
  if (/^chest|^bust$/.test(word)) return "chest";
  if (/^(waist|belly|stomach|tummy)$/.test(word)) return "waist";
  if (/^hips?$/.test(word)) return "hips";
  if (/^shoulders?$/.test(word)) return "shoulders";
  if (/^(arms?|forearms?)$/.test(word)) return "arms";
  if (/^(legs?|thighs?|calves)$/.test(word)) return "legs";
  if (word === "neck") return "neck";
  if (word === "head") return "head";
  if (/^hands?$/.test(word)) return "hands";
  if (/^(feet|foot)$/.test(word)) return "feet";
  if (/^(torso|body|trunk)$/.test(word)) return "torso";
  return undefined;
}

/** The tune key a modifier on a part changes, or undefined when the pair means nothing ("long chest"). */
function keyFor(part: PartKey, modifier: string): TuneKey | undefined {
  const length = LENGTH_WORDS.has(modifier);
  switch (part) {
    case "legs": return length ? "legLength" : "legGirth";
    case "arms": return length ? "armLength" : "armGirth";
    case "neck": return length ? "neckLength" : undefined;
    case "torso": return length ? "torsoLength" : undefined;
    case "head": return length ? undefined : "headSize";
    case "hands": return length ? undefined : "handSize";
    case "feet": return length ? undefined : "footSize";
    case "shoulders": return length ? undefined : "shoulderWidth";
    case "chest": return length ? undefined : "chest";
    case "waist": return length ? undefined : "waist";
    case "hips": return length ? undefined : "hips";
  }
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const round = (v: number): number => Math.round(v * 1000) / 1000;

// ---- whole-body words -------------------------------------------------------------------------------------------------------------------

const SHAPE_WORDS: ReadonlyArray<readonly [RegExp, ShapeName]> = [
  [/\b(?:muscular|buff|ripped|jacked|bodybuilder|body-builder|strongman|beefy|hunky|swole)\b/, "bodybuilder"],
  [/\b(?:athletic|toned|sporty)\b/, "athletic"],
  [/\b(?:fat|chubby|obese|plump|overweight|heavyset|heavy-set|portly|pudgy|big-boned|large-bodied|round-bellied)\b/, "heavyset"],
  [/\b(?:stocky|stout|burly|squat)\b/, "stocky"],
  [/\b(?:lanky|gangly|beanpole|lean-limbed|spindly)\b/, "lanky"],
  [/\b(?:hourglass)\b/, "hourglass"],
  [/\b(?:pear-shaped|pear shaped)\b/, "pear"],
  [/\b(?:big-headed|bighead|big headed|caricature|bobblehead)\b/, "bighead"],
];
const BUILD_WORDS: ReadonlyArray<readonly [RegExp, BuildName]> = [
  [/\b(?:skinny|thin|slim|slender|lean|petite|scrawny|bony|slight|frail)\b/, "slim"],
  [/\b(?:strong|sturdy|athletic|muscular|buff|ripped)\b/, "strong"],
];

const AGE_WORDS: ReadonlyArray<readonly [RegExp, AgeName]> = [
  [/\b(?:baby|infant|toddler|newborn)\b/, "toddler"],
  [/\b(?:teen|teens|teenage|teenaged|teenager|adolescent)\b/, "teen"],
  [/\b(?:old|elderly|aged|senior|grandma|grandpa|grandmother|grandfather|granny|elder|ancient|wrinkled)\b/, "elder"],
  [/\b(?:kid|child|little)\b/, "child"],
];

const TOP_WORDS: ReadonlyArray<readonly [RegExp, TopName]> = [
  [/\b(?:shirtless|topless|bare-chested|bare chested|no shirt|without a shirt)\b/, "none"],
  [/\b(?:tank|tank-top|tank top|vest|singlet|sleeveless)\b/, "tank"],
  [/\b(?:hoodie|sweater|jumper|jacket|coat|sweatshirt|cardigan|long-sleeve|long-sleeved|long sleeve|long sleeves|pullover|blazer|suit)\b/, "longsleeve"],
  [/\b(?:t-shirt|tshirt|tee|t shirt|shirt|polo|blouse)\b/, "tshirt"],
];
const BOTTOM_WORDS: ReadonlyArray<readonly [RegExp, BottomName]> = [
  [/\b(?:gown|ballgown|ball gown|dress|frock|robe|kaftan|sundress|wedding dress|maxi)\b/, "gown"],
  [/\b(?:skirt|miniskirt|mini-skirt|kilt)\b/, "skirt"],
  [/\b(?:shorts|short pants|swim trunks|trunks|bermudas)\b/, "shorts"],
  [/\b(?:trousers|pants|jeans|slacks|leggings|joggers|chinos)\b/, "trousers"],
];
const BAREFOOT = /\b(?:barefoot|barefooted|bare feet|bare-footed|no shoes|without shoes)\b/;
const SHOES = /\b(?:shoes|sneakers|boots|trainers|sandals|loafers|heels)\b/;
const BEARD = /\b(?:beard|bearded|goatee|moustache|mustache)\b/;

/** Every word this reader gives a meaning to, so the director does not mistake a capitalised one for a name. */
export const BODY_VOCABULARY: ReadonlySet<string> = new Set([
  ...Object.keys(MODIFIER), ...Object.keys(INTENSIFIERS), ...PART_WORDS.split("|").map((w) => w.replace(/\?$/, "")), "hip", "hips", "shoulder", "shoulders", "arm", "arms", "leg", "legs", "hand", "hands", "thigh", "thighs",
  "skinny", "muscular", "buff", "ripped", "athletic", "chubby", "obese", "plump", "overweight", "stocky", "lanky", "gangly", "hourglass", "bald", "bearded", "beard",
  "baby", "infant", "toddler", "teen", "teenage", "teenager", "elderly", "aged", "senior", "kid", "child", "old", "young",
  "gown", "dress", "skirt", "shorts", "trousers", "pants", "jeans", "hoodie", "sweater", "jacket", "shirt", "t-shirt", "tshirt", "tank", "barefoot", "shoes", "sneakers", "boots",
  "shirtless", "topless", "metres", "meters", "feet", "ft", "cm", "percent",
  ...AGE_NAMES, ...BUILD_NAMES, ...SHAPE_NAMES,
]);

// ---- the reader -------------------------------------------------------------------------------------------------------------------------

/** Reads one person's description. `text` is the words before and after their noun, lower case. */
export function bodyWordsFrom(input: string): BodyWords {
  let text = " " + input.toLowerCase().replace(/[‐‑‒–—]/g, "-").replace(/\s+/g, " ") + " ";
  const out: BodyWords = {};
  const tune: Partial<Record<TuneKey, number>> = {};
  const set = (key: TuneKey, factor: number): void => {
    tune[key] = round(clamp((tune[key] ?? 1) * factor, TUNE_MIN, TUNE_MAX));
  };
  const take = (re: RegExp, each: (m: RegExpExecArray) => void): void => {
    const global = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
    for (const m of text.matchAll(global)) each(m as RegExpExecArray);
    text = text.replace(global, " ");
  };

  // an absolute height: "2 m tall", "1.9 metres tall", "six feet tall" (digits only; the director's tokens split a decimal point apart)
  const heightMatch = /\b(\d+)(?:\s*\.\s*(\d+))?\s*(m|metres?|meters?|cm|centimet(?:re|er)s?|feet|foot|ft)\s+tall\b/.exec(text);
  if (heightMatch) {
    const value = Number(heightMatch[1] + (heightMatch[2] ? "." + heightMatch[2] : ""));
    const unit = heightMatch[3] as string;
    const metres = /^cm|^centi/.test(unit) ? value / 100 : /^(feet|foot|ft)$/.test(unit) ? value * 0.3048 : value;
    if (metres >= 0.3 && metres <= 40) out.height = round(metres);
    text = text.replace(heightMatch[0], " ");
  }

  // "20% longer legs", "legs 20 percent longer"
  const comparative = "(longer|bigger|larger|wider|broader|thicker|taller|shorter|smaller|narrower|thinner)";
  take(new RegExp(`\\b(\\d+(?:\\.\\d+)?)\\s*(?:%|percent)\\s+${comparative}\\s+(?:in\\s+)?(${PART_WORDS})\\b`), (m) => {
    const part = partOf(m[3] as string);
    const key = part ? keyFor(part, m[2] as string) : undefined;
    if (key) set(key, 1 + (Number(m[1]) / 100) * ((DOWN[m[2] as string] ?? 0) < 0 ? -1 : 1));
  });
  take(new RegExp(`\\b(${PART_WORDS})\\s+(?:is |are |being )?(\\d+(?:\\.\\d+)?)\\s*(?:%|percent)\\s+${comparative}\\b`), (m) => {
    const part = partOf(m[1] as string);
    const key = part ? keyFor(part, m[3] as string) : undefined;
    if (key) set(key, 1 + (Number(m[2]) / 100) * ((DOWN[m[3] as string] ?? 0) < 0 ? -1 : 1));
  });

  // compound adjectives: "long-legged", "broad-shouldered", "big-headed", "barrel-chested"
  const compound = new RegExp(`\\b(?:(${Object.keys(INTENSIFIERS).filter((w) => !w.includes(" ")).join("|")})\\s+)?([a-z]+)-(legged|armed|shouldered|headed|hipped|chested|necked|handed|footed|waisted|bellied|bodied)\\b`);
  take(compound, (m) => {
    const modifier = m[2] === "barrel" ? "big" : (m[2] as string);
    const dev = MODIFIER[modifier];
    if (dev === undefined) return;
    const part = ({ legged: "legs", armed: "arms", shouldered: "shoulders", headed: "head", hipped: "hips", chested: "chest", necked: "neck", handed: "hands", footed: "feet", waisted: "waist", bellied: "waist", bodied: "torso" } as const)[m[3] as "legged"];
    const key = keyFor(part, modifier);
    if (key) set(key, 1 + dev * (INTENSIFIERS[m[1] ?? ""] ?? 1));
  });

  // "<intensifier> <modifier> <part>": "very long legs", "a big chest", "slightly broader shoulders"
  const intensifiers = Object.keys(INTENSIFIERS).sort((a, b) => b.length - a.length).join("|");
  const phrase = new RegExp(`\\b(?:(${intensifiers})\\s+)?(${Object.keys(MODIFIER).join("|")})(?:\\s+and\\s+(${Object.keys(MODIFIER).join("|")}))?\\s+(?:(?:upper|lower)\\s+)?(${PART_WORDS})\\b`);
  take(phrase, (m) => {
    const part = partOf(m[4] as string);
    if (!part) return;
    for (const modifier of [m[2] as string, m[3]].filter((w): w is string => w !== undefined)) {
      const key = keyFor(part, modifier);
      if (key) set(key, 1 + (MODIFIER[modifier] as number) * (INTENSIFIERS[m[1] ?? ""] ?? 1));
    }
  });
  // the part first: "legs longer", "the chest is bigger", "arms very thin"
  const trailing = new RegExp(`\\b(${PART_WORDS})\\s+(?:is |are |to be |be |look |looks )?(?:(${intensifiers})\\s+)?(${Object.keys(MODIFIER).join("|")})\\b`);
  take(trailing, (m) => {
    const part = partOf(m[1] as string);
    const key = part ? keyFor(part, m[3] as string) : undefined;
    if (key) set(key, 1 + (MODIFIER[m[3] as string] as number) * (INTENSIFIERS[m[2] ?? ""] ?? 1));
  });
  // "increase the chest", "enlarge the head", "lengthen the legs", "widen the shoulders"
  take(new RegExp(`\\b(increase|enlarge|grow|widen|lengthen|stretch|broaden|expand|reduce|shrink|narrow|shorten|slim|trim)\\s+(?:the\\s+|his\\s+|her\\s+|their\\s+)?(${PART_WORDS})\\b`), (m) => {
    const part = partOf(m[2] as string);
    if (!part) return;
    const up = /^(increase|enlarge|grow|widen|lengthen|stretch|broaden|expand)$/.test(m[1] as string);
    const lengthVerb = /^(lengthen|stretch|shorten)$/.test(m[1] as string);
    const key = keyFor(part, lengthVerb ? "long" : "wide");
    if (key) set(key, up ? 1.3 : 0.8);
  });

  // whole-body words
  for (const [re, shape] of SHAPE_WORDS) if (re.test(text)) { out.shape = shape; break; }
  for (const [re, build] of BUILD_WORDS) if (re.test(text)) { out.build = build; break; }
  if (out.shape === "heavyset" && !out.build) out.build = "strong";
  for (const [re, age] of AGE_WORDS) if (re.test(text)) { out.age = age; break; }

  // clothes
  for (const [re, top] of TOP_WORDS) if (re.test(text)) { out.top = top; break; }
  for (const [re, bottom] of BOTTOM_WORDS) if (re.test(text)) { out.bottom = bottom; break; }
  if (BAREFOOT.test(text)) out.footwear = "barefoot";
  else if (SHOES.test(text)) out.footwear = "shoes";
  if (BEARD.test(text)) out.beard = true;

  if (Object.keys(tune).length > 0) out.tune = tune;
  return out;
}
