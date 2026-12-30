/**
 * One hand-drawn master, many people and looks. The drawing is reshaped by the body model, moved by a small rig and finished
 * by a look. The result is SVG that this app's own reader draws. Front view. Infants and men are variations (variants.ts).
 */
import { mergeSpec, mix, resolveBody } from "./body.ts";
import type { HumanInput } from "./body.ts";
import { CLIPS, ITEMS } from "./master-anime.ts";
import type { MasterItem } from "./master-anime.ts";
import { CARTOONS, faceItems, settle, warp, wearItems } from "./tune.ts";
import type { Settings, Tuning } from "./tune.ts";
import { addCane, armsDown, fists, infantItems, maleItems, suitItems } from "./variants.ts";
import { GAITS, profileLimbs } from "./profile.ts";
import { backItems, hang, sideItems, threeQuarter } from "./views.ts";
import type { GaitName } from "./profile.ts";

export const LOOKS = [
  "anime",
  "flat",
  "comic",
  "manga",
  "retro",
  "pencil",
  "cutout",
  "silhouette",
  "watercolour",
  "sticker",
  "chibi",
] as const;
export type LookName = (typeof LOOKS)[number];
import { ACTIONS, motionAt } from "./motion.ts";
import type { Action, Beat, Physique, Push } from "./motion.ts";
export { ACTIONS, motionAt };
export type { Action, Beat, Push };
export type Expression = "neutral" | "happy" | "sad" | "surprised" | "angry";
/** Which way the person faces: front, back (face hidden), or sideways in profile. */
export const FACINGS = ["front", "back", "left", "right"] as const;
export type Facing = (typeof FACINGS)[number];
export type Viseme = "rest" | "A" | "E" | "O" | "MBP";
export const OUTFITS = ["casual", "suit"] as const;
export * from "./tune.ts";
export interface CharacterOptions extends Tuning {
  /** A ready-made funny shape; your own settings win over it. */
  cartoon?: string;
  /** A performance: moves from one action to the next without snapping. Replaces `action`. */
  timeline?: readonly Beat[];
  /** Shoves at given moments; a hard one knocks the person over and they get up again. */
  pushes?: readonly Push[];
  /** -1 to 1: blows hair and clothes, and leans the body a little. */
  wind?: number;
  outfit?: (typeof OUTFITS)[number];
  person?: HumanInput;
  band?: string;
  look?: LookName;
  action?: Action;
  /** Front by default; walk/run face sideways unless a facing is named. */
  facing?: Facing;
  expression?: Expression;
  viseme?: Viseme;
  time?: number;
  /**
   * How the legs really move, when the caller knows: `travel` is the distance covered so far in drawing units (6.8 per cm),
   * `strength` is 0 standing still to 1 in full stride. Without it, walk and run step on the spot.
   */
  gait?: { travel: number; strength: number };
  /** A colour behind the character; leave out for a see-through picture. */
  background?: string;
  /** Frame the picture tightly on this person instead of the shared full-height frame (which keeps everyone to scale). */
  fit?: boolean;
}
export const VIEW = { x: 40, y: -190, width: 720, height: 1450 } as const;

type P = [number, number];
const INK = "#2a1720";
const GROUND = 1225,
  HIP = 566,
  CHIN = 325;
const DEFAULT: HumanInput = {
  age: 24,
  sex: "female",
  skin: "#ab7352",
  hair: { color: "#321f2c" },
  outfit: { top: "#ec6a41", bottomColor: "#34527a" },
};
const HEAD = new Set([
  "puff",
  "ear",
  "earring",
  "face",
  "eyeL",
  "eyeR",
  "browL",
  "browR",
  "nose",
  "mouth",
  "wrinkle",
  "hair",
  "coilL",
  "coilR",
]);
const CLIP_PART: Record<string, string> = {
  face: "face",
  eL: "eyeL",
  eR: "eyeR",
  cap: "hair",
  puff: "puff",
  pants: "legs",
  jl: "torso",
  jr: "torso",
};
const FPS: Record<LookName, number> = {
  anime: 12,
  flat: 30,
  comic: 12,
  manga: 8,
  retro: 8,
  pencil: 8,
  cutout: 12,
  silhouette: 30,
  watercolour: 12,
  sticker: 24,
  chibi: 12,
};
const DETAIL = /^(eye|brow|nose|mouth|wrinkle|cane)/;

const parsed = new Map<string, (string | P)[]>();
const read = (d: string) => {
  let t = parsed.get(d);
  if (!t)
    parsed.set(
      d,
      (t = (d.match(/[MLCQZ]|-?[\d.]+,-?[\d.]+/g) ?? []).map((w) =>
        w.length > 1 ? (w.split(",").map(Number) as P) : w,
      )),
    );
  return t;
};
const write = (d: string, move: (p: P) => P) =>
  read(d)
    .map((t) =>
      typeof t === "string"
        ? t
        : move(t)
            .map((v) => Math.round(v * 10) / 10)
            .join(","),
    )
    .join(" ");
const turn = (p: P, c: P, degrees: number): P => {
  const a = (degrees * Math.PI) / 180,
    x = p[0] - c[0],
    y = p[1] - c[1];
  return [c[0] + x * Math.cos(a) - y * Math.sin(a), c[1] + x * Math.sin(a) + y * Math.cos(a)];
};
const oval = (cx: number, cy: number, rx: number, ry: number) => {
  const k = 0.5523;
  return `M ${cx - rx},${cy} C ${cx - rx},${cy - ry * k} ${cx - rx * k},${cy - ry} ${cx},${cy - ry} C ${cx + rx * k},${cy - ry} ${cx + rx},${cy - ry * k} ${cx + rx},${cy} C ${cx + rx},${cy + ry * k} ${cx + rx * k},${cy + ry} ${cx},${cy + ry} C ${cx - rx * k},${cy + ry} ${cx - rx},${cy + ry * k} ${cx - rx},${cy} Z`;
};

/** The body model's measurements, as stretches of the master drawing. */
function shapeOf(spec: ReturnType<typeof mergeSpec>, chibi: boolean, tune: Settings) {
  const base = resolveBody({ age: 30, sex: "female" });
  const b = resolveBody({ ...spec, age: Math.max(1.5, spec.age) });
  const k = chibi
    ? { head: 1.42, torso: 0.62, legs: 0.42, wide: 0.82 }
    : { head: 1, torso: 1, legs: 1, wide: 1 };
  const head =
    (b.headH / base.headH) ** 0.25 *
    (b.spec.age < 10 ? 1.08 : 1) *
    (1 - 0.1 * b.spec.muscle) *
    k.head;
  const m = b.spec.muscle;
  const shoulder = (b.shW / base.shW) * k.wide * (1 + 0.2 * m),
    waist = (b.waW / base.waW) * k.wide * (1 - 0.12 * m);
  const tall = Math.max(1, b.height / base.height);
  const hip = (b.hiW / base.hiW) * k.wide,
    limb = (b.legR / base.legR / tall) ** 0.7 * tall * k.wide * (1 + 0.32 * b.spec.muscle);
  const legs = ((b.thigh + b.shin) / (base.thigh + base.shin)) * k.legs,
    torso = (b.torso / base.torso) * k.torso;
  const face = 1 + 0.1 * Math.max(0, b.spec.weight);
  const T = (k: string) => tune[k] as number;
  const widths0: P[] = [
    [CHIN, head * face],
    [390, shoulder],
    [470, ((shoulder + waist) / 2) * (1 + 0.12 * b.spec.muscle)],
    [560, waist],
    [660, hip],
    [900, limb],
    [GROUND, limb],
  ];
  const widths = widths0.map(([y, v]): P => [
    y,
    v * (y <= CHIN ? T("head") : y > 560 && y <= 660 ? T("hips") : 1),
  ]);
  const at = (y: number) => {
    if (y <= widths[0][0]) return widths[0][1];
    for (let i = 1; i < widths.length; i++) {
      const [a, c] = [widths[i - 1], widths[i]];
      if (y <= c[0]) return a[1] + ((c[1] - a[1]) * (y - a[0])) / (c[0] - a[0]);
    }
    return limb;
  };
  const hipY = GROUND - (GROUND - HIP) * legs * T("legLength"),
    chinY = hipY - (HIP - CHIN) * torso;
  const morph = ([x, y]: P): P => [
    400 + (x - 400) * at(y),
    y >= HIP
      ? GROUND - (GROUND - y) * legs * T("legLength")
      : y >= CHIN
        ? hipY - (HIP - y) * torso
        : chinY - (CHIN - y) * head * T("head"),
  ];
  // arms keep the body's measure all the way down: below the hips they are still arms, not legs
  const armMorph = ([x, y]: P): P => (y >= CHIN ? [400 + (x - 400) * at(y), hipY - (HIP - y) * torso] : morph([x, y]));
  return { body: b, morph: Object.assign(morph, { arm: armMorph }) };
}

const mirror = (d: string) => write(d, ([x, y]) => [800 - x, y]);
const stroke = (p: string, d: string, w: number, s = INK): MasterItem => ({
  p,
  d,
  f: "none",
  s,
  w,
});
function mouthShapes(viseme: Viseme, expression: Expression): MasterItem[] | undefined {
  if (viseme === "rest" && expression === "neutral") return undefined;
  const open = (d: string, teeth: boolean): MasterItem[] => [
    { p: "mouth", d, f: "#6b222c", s: INK, w: 2 },
    ...(teeth
      ? [
          {
            p: "mouth",
            d: "M 388,299 C 396,297 404,297 412,299 L 410,303 C 402,305 398,305 390,303 Z",
            f: "#fff6f2",
          },
        ]
      : []),
    { p: "mouth", d: oval(400, 309, 8, 3.5), f: "#e07a76" },
  ];
  if (viseme === "A")
    return open("M 383,297 C 392,294 408,294 417,297 C 415,321 385,321 383,297 Z", true);
  if (viseme === "E")
    return open("M 379,298 C 392,297 408,297 421,298 C 414,312 386,312 379,298 Z", true);
  if (viseme === "O" || expression === "surprised") return open(oval(400, 305, 8, 11), false);
  if (viseme === "MBP") return [stroke("mouth", "M 386,302 C 394,305 406,305 414,301", 3)];
  if (expression === "happy")
    return open("M 379,295 C 392,300 408,300 421,295 C 416,321 384,321 379,295 Z", true);
  return [stroke("mouth", "M 387,307 C 394,299 406,299 413,307", 3)];
}

export function characterSvg(options: CharacterOptions = {}): string {
  return characterPicture(options).svg;
}

/** Drawing units per centimetre, and where the feet stand in the drawing: what a caller needs to draw people to scale. */
export const UNITS_PER_CM = 6.8;
export const FEET = [400, 1225] as const;

export function characterPicture(options: CharacterOptions = {}): {
  svg: string;
  view: { x: number; y: number; width: number; height: number };
} {
  const look = options.look ?? "anime";
  let expression: Expression = "neutral";
  const t =
    Math.floor(Math.max(0, Math.min(600, options.time ?? 0)) * FPS[look] + 1e-6) / FPS[look];
  const spec = mergeSpec(DEFAULT, options.person ?? {});
  const preset = CARTOONS[options.cartoon ?? "none"] ?? {};
  const shape = settle("shape", { ...preset.shape, ...options.shape });
  const face = settle("face", { ...preset.face, ...options.face });
  const wear = settle("wear", {
    ...(options.outfit === "suit" ? { top: "suit", shoes: "formal", shoeColor: "#2a2028" } : {}),
    ...preset.wear,
    ...options.wear,
  });
  const style = { ...preset.style, ...options.style } as Settings;
  const styled = settle("style", style);
  const minor = spec.age < 18;
  // adult body shapes stay off for children, whatever is asked
  if (minor) Object.assign(shape, { bust: 1, butt: 1, chest: 1, hips: 1 });
  const { body, morph } = shapeOf(spec, look === "chibi", shape);
  const armMorph = morph.arm;
  const isArm = (part: string) => /^(upper|fore|hand)/.test(part);
  const pivot = (part: string, p: P) => (isArm(part) ? armMorph(hang(part, warp(part, p, shape, face))) : morph(warp(part, p, shape, face)));
  const male = spec.sex === "male";
  const infant = spec.age < 1.5,
    newborn = spec.age < 0.25;
  if (spec.age < 2.5) spec.outfit = { ...spec.outfit, bottomColor: spec.outfit.top };
  const beats: readonly Beat[] = options.timeline?.length
    ? options.timeline
    : [{ at: 0, action: options.action ?? "idle" }];
  const facing =
    options.facing ??
    (beats.some((b) => b.action === "walk" || b.action === "run" || b.action === "sit") ? "right" : "front");
  // weight from height and build; the soft amounts are already zero for children's chest and hips
  const physique: Physique = {
    age: body.spec.age,
    heightCm: body.height,
    girth:
      (shape.belly as number) > 1 || body.spec.weight > 0
        ? 1 + Math.max(0, body.spec.weight) * 0.4 + ((shape.belly as number) - 1) * 0.3
        : 1,
    massKg:
      (19 +
        Math.min(1, body.spec.age / 18) * 3 +
        body.spec.weight * 12 +
        body.spec.muscle * 6 +
        ((shape.belly as number) - 1) * 6) *
      (body.height / 100) ** 2 *
      (body.spec.age < 3 ? 0.8 : 1),
    softBelly: body.soft.belly + ((shape.belly as number) - 1) * 8,
    softChest: body.soft.bust + ((shape.bust as number) - 1) * 6,
    softButt: body.soft.butt + ((shape.butt as number) - 1) * 6,
  };
  const posed = motionAt(
    beats,
    t,
    (Math.round(spec.age * 7 + (male ? 3 : 0)) % 17) + 1,
    physique,
    {
      pushes: options.pushes,
      wind: options.wind,
      side: !infant && (facing === "left" || facing === "right"),
    },
  );
  // the right hand is busy with the stick, so whoever carries one makes their gestures with the left
  const motion =
    !infant && spec.age >= 88
      ? {
          ...posed,
          upperR: posed.upperL,
          foreR: posed.foreL,
          handR: posed.handL,
          upperL: posed.upperR,
          foreL: posed.foreR,
          handL: posed.handR,
        }
      : posed;
  const doing = motion.action;
  expression = options.expression ?? motion.expression;
  const viseme = options.viseme ?? motion.mouth;
  const blink = newborn || motion.blink;

  // ---- colours -------------------------------------------------------------------------------------------------
  const tone = (c: string) => ({ "": c, S: mix(c, "#3a0f14", 0.28), H: mix(c, "#fff0dc", 0.28) });
  const families = {
    s: tone(body.skin),
    h: {
      "": body.hairColor,
      S: mix(body.hairColor, "#000000", 0.45),
      H: mix(body.hairColor, "#e8c4dc", 0.28),
    },
    j: tone(spec.outfit.top),
    p: tone(spec.outfit.bottomColor),
    o: tone(wear.shoeColor as string),
    t: tone(wear.hatColor as string),
  };
  const grade = (hex: string): string => {
    const c = looked(hex);
    if (style.saturation === undefined) return c;
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
    return mix(
      "#" +
        Math.round(0.3 * r + 0.59 * g + 0.11 * b)
          .toString(16)
          .padStart(2, "0")
          .repeat(3),
      c,
      styled.saturation as number,
    );
  };
  const looked = (hex: string): string => {
    const grey = () => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      return (
        "#" +
        Math.round(0.3 * r + 0.59 * g + 0.11 * b)
          .toString(16)
          .padStart(2, "0")
          .repeat(3)
      );
    };
    if (look === "silhouette") return "#1b1420";
    if (look === "manga") return grey();
    if (look === "retro") return mix(mix(grey(), hex, 0.7), "#c98a5a", 0.12);
    if (look === "comic") return mix(grey(), hex, 1.25);
    if (look === "watercolour") return mix(hex, "#fff6e8", 0.14);
    return hex;
  };
  const colour = (token: string) => {
    if (token === "none" || token.startsWith("url")) return token;
    if (token === "$b") return grade(options.band ?? "#f2b632");
    const m = /^\$([shjpot])([SH]?)$/.exec(token);
    return grade(m ? families[m[1] as keyof typeof families][m[2] as "" | "S" | "H"] : token);
  };

  // ---- the rig: where each part's points go --------------------------------------------------------------------
  const rough =
    style.sketch !== undefined
      ? (styled.sketch as number)
      : look === "pencil"
        ? 1.7
        : look === "watercolour"
          ? 2.4
          : 0;
  const seed = Math.floor(t * 8);
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  const mover =
    (part: string) =>
    (p: P): P => {
      const q = place(part, warp(part, p, shape, face));
      box.splice(
        0,
        4,
        Math.min(box[0], q[0]),
        Math.min(box[1], q[1]),
        Math.max(box[2], q[0]),
        Math.max(box[3], q[1]),
      );
      return q;
    };
  // ---- seen from the side: jointed limbs that can stride ----------------------------------------------------------
  const sideways = !infant && (facing === "left" || facing === "right");
  const roughen = (q: P): P =>
    rough
      ? [
          q[0] + rough * Math.sin(q[1] * 0.11 + q[0] * 0.05 + seed),
          q[1] + rough * Math.sin(q[0] * 0.09 - q[1] * 0.04 + seed * 1.7),
        ]
      : q;
  const topple = (q: P): P => {
    if (!motion.tilt) return q;
    const edge = Math.sign(motion.tilt) * 105 * Math.min(1, Math.abs(motion.tilt) / 16);
    const r = turn(q, [400 + edge, GROUND], motion.tilt);
    // lying down, the body rests on the floor rather than in it
    return [r[0], r[1] - Math.abs(Math.sin((motion.tilt * Math.PI) / 180)) * 48];
  };
  const stepping = doing === "walk" || doing === "run";

  const gaitName: GaitName = doing === "run" ? "run" : "walk";
  const travelled = options.gait;
  const strength = travelled ? Math.max(0, Math.min(1, travelled.strength)) : stepping ? 1 : 0;
  const legGait: GaitName = stepping ? gaitName : "walk";
  const hipMaster = morph([400, 605])[1],
    ankleMaster = morph([400, 1165])[1];
  const phase = travelled
    ? travelled.travel / (GAITS[legGait].stride * (ankleMaster - hipMaster))
    : t * GAITS[legGait].rate;
  // walking and running carry their own hip bob, sway and footfalls
  const hop = sideways && (stepping || strength > 0) ? 0 : motion.hop;
  const upperBody = (q: P, drop: number, lean: number): P =>
    turn([q[0], q[1] + drop], [400, hipMaster + drop], lean);
  const facingDir = facing === "left" ? -1 : 1;
  const whole = (q: P): P => {
    const r = topple([400 + facingDir * (q[0] - 400), q[1] - hop]);
    return roughen(r);
  };
  const limbs = sideways
    ? profileLimbs(
        {
          hipY: hipMaster,
          kneeY: morph([400, 885])[1],
          ankleY: ankleMaster,
          groundY: GROUND,
          shoulderY: morph([400, 415])[1],
          elbowY: armMorph([400, 552])[1],
          wristY: armMorph([400, 690])[1],
          // side-on, a broad build shows as much less extra width than it does from the front
          legWide: ((morph([500, 800])[0] - 400) / 100) ** 0.7,
          armWide: ((morph([500, 450])[0] - 400) / 100) ** 0.6,
          muscle: body.spec.muscle,
          gait: legGait,
          phase,
          strength,
          swingArms: stepping || (strength > 0.02 && doing === "idle"),
          action: doing,
          arms: motion,
          sit: motion.seat,
          dip: stepping ? 0 : motion.dip,
          liftR: stepping ? 0 : motion.liftR,
          liftL: stepping ? 0 : motion.liftL,
          hop,
          fists: doing === "flex" || doing === "cheer",
          wear: {
            top: wear.top as string,
            bottom: wear.bottom as string,
            shoes: wear.shoes as string,
          },
          cane: spec.age >= 88,
        },
        upperBody,
        whole,
      )
    : undefined;

  const place = (part: string, p: P): P => {
    if (infant) {
      // the master head, smaller, with full cheeks and a short chin, on a body already drawn in place
      if (!HEAD.has(part) && part !== "beard") return [p[0], p[1] - motion.breath * 1.5];
      const k = newborn ? 0.62 : 0.74,
        chin = newborn ? 1004 : 985;
      const cheek = 1 + 0.16 * Math.max(0, Math.min(1, (p[1] - 215) / 60));
      const y = p[1] > 300 ? 300 + (p[1] - 300) * 0.55 : p[1];
      return turn(
        [400 + (p[0] - 400) * cheek * k, chin + (y - 315) * k],
        [400, chin],
        newborn ? 9 : -3,
      );
    }
    let [x, y0] = p;
    const m = body.spec.muscle,
      grown = spec.age >= 16;
    const side = part.endsWith("R") ? 1 : part.endsWith("L") ? -1 : 0;
    if (m > 0.3 && side && /^(upper|fore|hand)/.test(part)) {
      // thicker arms with a bicep and forearm swell, measured from the arm's own middle
      const centre = 400 + side * (96 + (y0 - 400) * 0.16);
      const swell = (at: number, wide: number) => Math.exp(-(((y0 - at) / wide) ** 2));
      if (part.startsWith("hand")) {
        const wrist = 400 + side * 129;
        x = wrist + (x - wrist) * (1 + 0.3 * m);
        y0 = 595 + (y0 - 595) * (1 + 0.2 * m);
      } else
        x =
          centre +
          (x - centre) *
            (1 +
              (part.startsWith("upper")
                ? 0.72 + (doing === "flex" ? 0.85 : 0.22) * swell(452, 34)
                : 0.55 + 0.2 * swell(530, 26)) *
                m);
      x += side * 12 * m;
    }
    if (male && grown && (part === "eyeL" || part === "eyeR")) y0 = 251 + (y0 - 251) * 0.78;
    if (male && spec.age >= 16 && (part === "face" || part === "beard")) {
      x = 400 + (x - 400) * (1 + (0.16 + 0.14 * m) * Math.max(0, Math.min(1, (y0 - 255) / 45)));
      if (y0 > 318 && part === "face") y0 = 318 + (y0 - 318) * (0.55 + 0.25 * m);
    }
    if (male && part === "neck" && grown) x = 400 + (x - 400) * (1.25 + 0.55 * m);
    [x, y0] = hang(part, [x, y0]);
    if (sideways) [x, y0] = threeQuarter(part, [x, y0]);
    let q = isArm(part) || (part === "cane" && y0 < 800) ? armMorph([x, y0]) : morph([x, y0]);
    if (part === "puff")
      q = [
        q[0],
        pivot("puff", [400, 150])[1] + (q[1] - pivot("puff", [400, 150])[1]) * (1 + motion.puff),
      ];
    if (part === "coilL" || part === "coilR")
      q = turn(
        q,
        pivot(part, [part === "coilL" ? 320 : 481, 206]),
        motion.hair * Math.min(1, Math.max(0, (p[1] - 206) / 90)),
      );
    if (part === "earring")
      q = turn(q, pivot(part, [p[0] < 400 ? 315 : 485, 277]), motion.hair * 1.4);
    if (part === "browL" || part === "browR") {
      const brow = part === "browL" ? 1 : -1;
      const tilt = expression === "angry" ? 13 : expression === "sad" ? -13 : 0;
      q = turn(q, pivot(part, [brow > 0 ? 362 : 438, 209]), tilt * brow);
      q = [q[0], q[1] + (expression === "surprised" ? -9 : expression === "angry" ? 4 : 0)];
    }
    if (HEAD.has(part) || part === "beard" || part === "hat" || part === "glasses") {
      q = turn(q, pivot("face", [400, CHIN]), motion.head);
      q = [q[0], q[1] + motion.nod];
    }
    if (side && /^(upper|fore|hand)/.test(part)) {
      // hand, then forearm, then the whole arm; a positive angle raises the arm outward on both sides
      const end = side > 0 ? "R" : "L";
      const at = (name: string, x: number, y: number) =>
        pivot(`${name}${end}`, [400 + side * x, y]);
      const joint = (name: "upper" | "fore" | "hand") => motion[`${name}${end}`];
      if (part.startsWith("hand")) q = turn(q, at("hand", 129, 595), -side * joint("hand"));
      if (!part.startsWith("upper")) q = turn(q, at("fore", 115, 503), -side * joint("fore"));
      q = turn(q, at("upper", 92, 405), -side * (joint("upper") + body.spec.muscle * 7));
    }
    // ---- the whole body: weight, knees, steps, breath ----
    const ramp = (v: number) => Math.max(0, Math.min(1, v));
    const near = (at: number, wide: number) => Math.exp(-(((p[1] - at) / wide) ** 2));
    const hipY = morph([400, HIP])[1],
      legScale = (GROUND - hipY) / (GROUND - HIP);
    let [bx, by] = q;
    if (limbs) {
      // turned side-on the body is slimmer, rides on the hips and leans into the step
      const head = HEAD.has(part) || part === "beard" || part === "glasses" || part === "hat";
      let wide = head ? 0.92 : 0.74;
      // a skirt or long dress spreads with the stride
      if ((part === "skirt" || part === "torso") && p[1] > 590)
        wide *= 1 + 0.75 * strength * Math.min(1, (p[1] - 590) / 250);
      bx = 400 + (bx - 400) * wide + (head ? 8 : part === "neck" ? 4 : 0);
      by -= motion.breath * 2.4;
      if (part === "torso" || part === "skirt") {
        bx += motion.cloth * 0.6 * Math.max(0, Math.min(1, (p[1] - 560) / 220));
        // sitting, a skirt or long dress folds up along the thighs instead of hanging through the seat
        if (p[1] > 590 && motion.seat > 0) {
          by -= (by - morph([400, 590])[1]) * 0.72 * motion.seat;
          bx += 150 * motion.seat * Math.min(1, (p[1] - 590) / 150);
        }
      }
      return whole(upperBody([bx - limbs.back, by], limbs.drop, limbs.lean));
    }
    const leg = part === "legs" || part === "shoes";
    const outer = ramp(Math.abs(p[0] - 400) / 28),
      right = p[0] > 400;
    const lift = (right ? motion.liftR : motion.liftL) * outer * 70 * legScale;
    const drop = motion.dip * 80 * legScale;
    if (part !== "shoes") {
      // how far down the leg this point is: 1 at the hip and above, 0 on the ground
      const high = leg ? ramp((GROUND - p[1]) / (GROUND - HIP)) : 1;
      bx += motion.sway * high;
      by += drop * high;
      if (leg) {
        bx +=
          (right ? 1 : -1) *
          outer *
          (motion.dip * 40 + (right ? motion.liftR : motion.liftL) * 16) *
          near(870, 110);
        by -= lift * (1 - high);
      }
    } else by -= lift;
    if (!leg) {
      by -= motion.breath * 2.4;
      if (part === "torso") {
        bx =
          400 +
          motion.sway +
          (bx - 400 - motion.sway) * (1 + 0.014 * motion.breath * near(440, 75));
        // soft parts bounce with their own size; chest and hips are zero for children
        by +=
          motion.jiggle *
          (near(545, 75) * Math.min(1.6, 0.3 + physique.softBelly / 5) +
            near(455, 32) * Math.min(0.8, physique.softChest / 8));
        bx +=
          motion.wobble *
          (near(545, 75) * Math.min(1.2, 0.2 + physique.softBelly / 6) +
            near(455, 32) * Math.min(0.5, physique.softChest / 12));
        bx += motion.cloth * ramp((p[1] - 560) / 220);
      }
      if (side || part === "torso") by -= motion.shrug * 20 * near(385, 70);
    }
    if (part === "skirt") bx += motion.cloth * ramp((p[1] - 580) / 230) + motion.wobble * 0.4;
    if (part === "legs" || part === "skirt")
      by += motion.jiggle * near(660, 60) * Math.min(0.7, physique.softButt / 8);
    // the whole body leans or topples about the outer edge of the feet; the ground shadow stays put
    q = topple([bx, by - motion.hop]);
    if (facing === "back" && !infant) q = [400 + (q[0] - 400) * 0.94, q[1]];
    return roughen(q);
  };

  // ---- which shapes are drawn ----------------------------------------------------------------------------------
  let items: MasterItem[] = ITEMS.filter(
    (i) => !(i.p === "wrinkle" && body.spec.age < 55) && !(i.p === "earring" && body.spec.age < 12),
  );
  if (infant) items = infantItems(items, newborn, !male);
  else if (male) items = maleItems(items, body.spec.age, body.face.beard === "full");
  if (!infant && spec.age >= 88) items = addCane(items);
  if (!infant) items = armsDown(items);
  if (!infant && !sideways && (doing === "flex" || doing === "cheer")) items = fists(items);
  if (!infant) {
    if (wear.top === "suit") items = suitItems(items, body.spec.muscle);
    items = faceItems(wearItems(items, wear), face, spec.age, ITEMS);
  }
  const replace = (part: string, shapes: MasterItem[]) => {
    const at = items.findIndex((i) => i.p === part);
    if (at >= 0)
      items = [...items.slice(0, at), ...shapes, ...items.slice(at).filter((i) => i.p !== part)];
  };
  if (limbs) {
    // swap the front-view legs and arms for the jointed ones: far side behind, near side in front
    const limbPart = /^(legs|shoes|upper|fore|hand|armL|cane)/;
    const first = items.findIndex((i) => i.p === "legs");
    const before = items.slice(0, first).filter((i) => !limbPart.test(i.p));
    const after = items.slice(first).filter((i) => !limbPart.test(i.p));
    const belt = items.filter((i) => i.p === "legs" && (i.f === "#4a2e26" || i.s === "#f2b632"));
    items = [...limbs.far, ...before, ...limbs.legs, ...belt, ...after, ...limbs.near];
  }
  const mouth = mouthShapes(viseme, expression);
  if (mouth) replace("mouth", mouth);
  const lid = blink
    ? "M 341,250 C 353,262 376,262 388,248"
    : expression === "happy"
      ? "M 342,256 C 352,240 377,240 387,255"
      : undefined;
  for (const [part, flip] of [
    ["eyeL", false],
    ["eyeR", true],
  ] as const) {
    if (lid) replace(part, [stroke(part, flip ? mirror(lid) : lid, 5.5)]);
    else if ((look === "flat" || look === "cutout") && face.eyes === "anime")
      replace(part, [
        { p: part, d: oval(flip ? 435 : 365, 251, 9, 13), f: INK },
        { p: part, d: oval(flip ? 432 : 362, 246, 3, 4), f: "#ffffff" },
      ]);
  }
  if (look === "silhouette")
    items = items.filter((i) => !DETAIL.test(i.p) && !i.f.startsWith("url"));
  const bald = face.hair === "bald",
    ring = male && !bald && face.hair === "default" && spec.age >= 68;
  if (facing === "back" && !infant)
    items = backItems(items, { top: wear.top as string, bottom: wear.bottom as string }, bald, ring);
  if (sideways) items = sideItems(items, bald || (male && face.hair === "default" && spec.age >= 68));

  // ---- the finish ----------------------------------------------------------------------------------------------
  const id = `${look}${options.outfit ?? ""}${Math.round(body.height)}${male ? "m" : "f"}${Math.round(spec.age * 10)}`;
  const lookInk =
    look === "pencil"
      ? "#4a4844"
      : look === "retro"
        ? "#3b2530"
        : look === "watercolour"
          ? "#7a4a3a"
          : look === "silhouette"
            ? "#1b1420"
            : INK;
  const ink = style.ink !== undefined ? (styled.ink as string) : lookInk;
  const thickness = styled.outline as number;
  const dotted =
    style.halftone !== undefined
      ? (styled.halftone as boolean)
      : look === "comic" || look === "manga";
  const bare = look === "flat" || look === "cutout";
  const weight =
    (look === "comic" ? 1.6 : look === "watercolour" ? 0.55 : look === "manga" ? 0.9 : 1) *
    thickness;
  const tag = (d: string, fill: string, extra = "") => `<path d="${d}" fill="${fill}"${extra}/>`;
  const line = (s: string, w: number) =>
    ` stroke="${s}" stroke-width="${Math.round(w * 10) / 10}" stroke-linejoin="round" stroke-linecap="round"`;
  const measured = (p: P): P => {
    box.splice(
      0,
      4,
      Math.min(box[0], p[0]),
      Math.min(box[1], p[1]),
      Math.max(box[2], p[0]),
      Math.max(box[3], p[1]),
    );
    return p;
  };
  let under = "",
    out = "";
  for (const item of items) {
    // the jointed limbs arrive already in place
    const move = item.p.startsWith("limb-") ? measured : mover(item.p);
    // pupils and their highlights glance about inside the eye
    const pupil =
      item.p.startsWith("eye") &&
      (item.f.startsWith("url(#iris") || (!item.s && ["#ffffff", "#14070a", INK].includes(item.f)));
    const d = write(
      item.d,
      pupil
        ? (p) => {
            const q = move(p);
            return [q[0] + motion.gaze[0], q[1] + motion.gaze[1]];
          }
        : move,
    );
    const shade = !item.s && /^\$[shjp]S$/.test(item.f);
    const light = !item.s && /^\$[shjp]H$/.test(item.f);
    if ((bare || styled.shading === false) && (shade || light) && !DETAIL.test(item.p)) continue; // brows are drawn in the shade colour and must stay
    let fill = item.f.startsWith("url")
      ? look === "manga" || look === "pencil"
        ? "none"
        : item.f.replace(")", `${id})`)
      : colour(item.f);
    if (look === "pencil" && fill !== "none" && !fill.startsWith("url") && !DETAIL.test(item.p))
      fill = shade ? `url(#hatch${id})` : light ? "none" : item.f === "$h" ? "#77726a" : "#f6f0e2";
    let s = item.s ? (item.s === INK ? ink : colour(item.s)) : "";
    if (bare && fill !== "none" && item.s === INK && !DETAIL.test(item.p)) s = "";
    let extra = "";
    if (thickness === 0 && fill !== "none" && !DETAIL.test(item.p)) s = "";
    if (s) extra += line(s, (item.w ?? 2) * (fill === "none" ? 1 : weight));
    if (item.o !== undefined || look === "watercolour")
      extra += ` opacity="${(item.o ?? 1) * (look === "watercolour" ? 0.85 : 1)}"`;
    if (item.c) extra += ` clip-path="url(#${item.c}${id})"`;
    if (item.u) {
      if (look === "sticker" || styled.border)
        under = tag(d, "#ffffff", line("#ffffff", 30) + ` filter="url(#drop${id})"`) + under;
      if (look === "cutout" || styled.shadow) extra += ` filter="url(#drop${id})"`;
      else if (look === "watercolour")
        under +=
          tag(d, fill, ` opacity="0.55" filter="url(#soft${id})"`) + tag(d, ink, line(ink, 4));
      if (!bare && look !== "watercolour" && thickness > 0)
        under += tag(
          d,
          ink,
          line(ink, (look === "comic" ? 13 : 8) * thickness) +
            (look === "retro" ? ` filter="url(#glow${id})"` : ""),
        );
    }
    out += tag(d, fill, extra);
    if (shade && dotted)
      out += tag(
        d,
        `url(#dots${id})`,
        ` opacity="${look === "comic" ? 0.45 : 0.6}"${item.c ? ` clip-path="url(#${item.c}${id})"` : ""}`,
      );
  }

  // ---- definitions: only what this look uses -------------------------------------------------------------------
  const body_ = under + out;
  const clips = Object.entries(CLIPS)
    .filter(([n]) => body_.includes(`url(#${n}${id})`))
    .map(
      ([n, d]) =>
        `<clipPath id="${n}${id}">${tag(write(d, mover(CLIP_PART[n])), "#000")}</clipPath>`,
    );
  const cell = {
    stripes: `<rect width="9" height="22" fill="#ffffff"/>`,
    dots: `<circle cx="11" cy="11" r="5" fill="#ffffff"/>`,
    checks: `<rect width="11" height="11" fill="#ffffff"/><rect x="11" y="11" width="11" height="11" fill="#ffffff"/>`,
    plain: "",
  }[wear.pattern as "plain"];
  const defs: [string, string][] = [
    [
      "pat",
      `<pattern id="pat${id}" patternUnits="userSpaceOnUse" width="22" height="22" opacity="0.4">${cell.replace(/fill="#ffffff"/g, 'fill="#ffffff" fill-opacity="0.45"')}</pattern>`,
    ],
    [
      "iris",
      `<linearGradient id="iris${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${grade("#1c0b0a")}"/><stop offset="0.55" stop-color="${grade("#6b3418")}"/><stop offset="1" stop-color="${grade("#e0953f")}"/></linearGradient>`,
    ],
    [
      "blush",
      `<radialGradient id="blush${id}"><stop offset="0" stop-color="#d9544f" stop-opacity="0.55"/><stop offset="1" stop-color="#d9544f" stop-opacity="0"/></radialGradient>`,
    ],
    [
      "dots",
      `<pattern id="dots${id}" patternUnits="userSpaceOnUse" width="9" height="9" patternTransform="rotate(30)"><circle cx="4.5" cy="4.5" r="2.3" fill="${INK}"/></pattern>`,
    ],
    [
      "hatch",
      `<pattern id="hatch${id}" patternUnits="userSpaceOnUse" width="10" height="10" patternTransform="rotate(45)"><rect width="10" height="10" fill="#e4ddcc"/><rect width="1.8" height="10" fill="#4a4844"/></pattern>`,
    ],
    [
      "drop",
      `<filter id="drop${id}"><feDropShadow dx="7" dy="9" stdDeviation="4" flood-color="#2a1720" flood-opacity="0.35"/></filter>`,
    ],
    [
      "glow",
      `<filter id="glow${id}"><feDropShadow dx="0" dy="0" stdDeviation="8" flood-color="#ffd59a" flood-opacity="0.9"/></filter>`,
    ],
    ["soft", `<filter id="soft${id}"><feGaussianBlur stdDeviation="7"/></filter>`],
  ];
  const used = defs.filter(([n]) => body_.includes(`#${n}${id})`)).map(([, v]) => v);
  const pad = 45;
  const view = options.fit
    ? {
        x: Math.round(box[0] - pad),
        y: Math.round(box[1] - pad),
        width: Math.round(box[2] - box[0] + 2 * pad),
        height: Math.round(box[3] - box[1] + 2 * pad),
      }
    : VIEW;
  const back = options.background
    ? `<rect x="${view.x}" y="${view.y}" width="${view.width}" height="${view.height}" fill="${options.background}"/>`
    : "";
  const shadow = `<ellipse cx="400" cy="${GROUND + 2}" rx="${Math.round((infant ? 120 : 175) * (1 - Math.min(0.4, motion.hop / 450)))}" ry="16" fill="#3b2a45" opacity="0.18"/>`;
  return {
    view,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view.x} ${view.y} ${view.width} ${view.height}"><defs>${clips.join("")}${used.join("")}</defs>${back}${shadow}${body_}</svg>`,
  };
}
