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
export const ACTIONS = ["idle", "wave", "talk", "jump", "flex", "walk", "run"] as const;
/** Which way the person faces: front, back (face hidden, hair and outfit back), or sideways in profile. */
export const FACINGS = ["front", "back", "left", "right"] as const;
export type Facing = (typeof FACINGS)[number];
export type Action = (typeof ACTIONS)[number];
export type Expression = "neutral" | "happy" | "sad" | "surprised" | "angry";
export type Viseme = "rest" | "A" | "E" | "O" | "MBP";
export const OUTFITS = ["casual", "suit"] as const;
export * from "./tune.ts";
export interface CharacterOptions extends Tuning {
  /** A ready-made funny shape; your own settings win over it. */
  cartoon?: string;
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
  return { body: b, morph };
}

const headAngle = (action: Action, t: number) =>
  action === "talk"
    ? -4 + 2.2 * Math.sin(t * 5)
    : action === "wave"
      ? -5 - 3 * Math.min(1, t / 0.35)
      : -5 + 1.6 * Math.sin(t * 1.3);
function jumpAt(action: Action, t: number) {
  if (action !== "jump") return { air: 0, crouch: 0 };
  const u = (t % 1.2) / 1.2;
  return {
    air: u > 0.25 && u < 0.75 ? Math.sin(((u - 0.25) / 0.5) * Math.PI) : 0,
    crouch:
      u <= 0.25
        ? Math.sin((u / 0.25) * Math.PI)
        : u >= 0.75
          ? Math.sin(((u - 0.75) / 0.25) * Math.PI)
          : 0,
  };
}
/** Hair and earrings lag behind the head and the jump. Fixed steps, so the same time always gives the same picture. */
function swingAt(action: Action, t: number) {
  const dt = 1 / 60;
  let angle = 0,
    av = 0,
    lift = 0,
    lv = 0;
  for (let i = 1; i <= Math.round(t / dt); i++) {
    const now = i * dt;
    const turning = (headAngle(action, now) - headAngle(action, now - dt)) / dt;
    const rising = (jumpAt(action, now).air - jumpAt(action, now - dt).air) / dt;
    av += (-90 * angle - 7 * av - turning * 14 - rising * 9 * Math.sign(Math.sin(now * 3))) * dt;
    angle += av * dt;
    lv += (-140 * lift - 9 * lv + rising * 2.2) * dt;
    lift += lv * dt;
  }
  return { angle: Math.max(-22, Math.min(22, angle)), lift: Math.max(-0.12, Math.min(0.12, lift)) };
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
  const look = options.look ?? "anime",
    action = options.action ?? "idle",
    facing = options.facing ?? (action === "walk" || action === "run" ? "right" : "front"),
    expression = options.expression ?? "neutral";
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
  const pivot = (part: string, p: P) => morph(warp(part, p, shape, face));
  const male = spec.sex === "male";
  const infant = spec.age < 1.5,
    newborn = spec.age < 0.25;
  if (spec.age < 2.5) spec.outfit = { ...spec.outfit, bottomColor: spec.outfit.top };
  const viseme =
    options.viseme ??
    (action === "talk"
      ? (["A", "MBP", "E", "O", "rest", "E"] as const)[Math.floor(t * 8) % 6]
      : "rest");
  const blink = newborn || t % 3.4 > 3.28;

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
  const { air, crouch } = jumpAt(action, t);
  const swing = swingAt(action, t);
  const ease = Math.min(1, t / 0.35);
  const a1 =
    action === "flex"
      ? 0
      : action === "wave"
        ? -82 * ease
        : action === "talk"
          ? -10 * ease
          : action === "jump"
            ? -115 * air
            : 1.5 * Math.sin(t * 1.1);
  const a2 =
    action === "wave"
      ? (-78 + 18 * Math.sin(t * 9)) * ease
      : action === "talk"
        ? (-68 + 12 * Math.sin(t * 4)) * ease
        : action === "jump"
          ? -25 * air
          : 0;
  const a3 = action === "wave" ? 8 * Math.sin(t * 9 + 0.6) * ease : 0;
  const breathe = -2.2 * Math.sin(t * 2);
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
  const place = (part: string, p: P): P => {
    if (infant) {
      // the master head, smaller, with full cheeks and a short chin, on a body already drawn in place
      if (!HEAD.has(part) && part !== "beard") return p;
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
                ? 0.72 + (action === "flex" ? 0.85 : 0.22) * swell(452, 34)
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
    let q = morph([x, y0]);
    if (part === "puff")
      q = [
        q[0],
        pivot("puff", [400, 150])[1] + (q[1] - pivot("puff", [400, 150])[1]) * (1 + swing.lift),
      ];
    if (part === "coilL" || part === "coilR")
      q = turn(
        q,
        pivot(part, [part === "coilL" ? 320 : 481, 206]),
        swing.angle * Math.min(1, Math.max(0, (p[1] - 206) / 90)),
      );
    if (part === "earring")
      q = turn(q, pivot(part, [p[0] < 400 ? 315 : 485, 277]), swing.angle * 1.4);
    if (part === "browL" || part === "browR") {
      const side = part === "browL" ? 1 : -1;
      const tilt = expression === "angry" ? 13 : expression === "sad" ? -13 : 0;
      q = turn(q, pivot(part, [side > 0 ? 362 : 438, 209]), tilt * side);
      q = [q[0], q[1] + (expression === "surprised" ? -9 : expression === "angry" ? 4 : 0)];
    }
    if (HEAD.has(part) || part === "beard" || part === "hat" || part === "glasses")
      q = turn(q, pivot("face", [400, CHIN]), headAngle(action, t));
    if (part === "handR") q = turn(q, pivot("handR", [529, 595]), a3);
    if (part === "handR" || part === "foreR") q = turn(q, pivot("foreR", [515, 503]), a2);
    if (part === "handR" || part === "foreR" || part === "upperR")
      q = turn(q, pivot("upperR", [492, 405]), a1);
    const still = part === "legs" || part === "shoes";
    const flare = side && /^(upper|fore|hand)/.test(part) ? body.spec.muscle * 7 : 0;
    if (side < 0 && flare) q = turn(q, pivot("upperL", [308, 405]), flare);
    if (side > 0 && flare) q = turn(q, pivot("upperR", [492, 405]), -flare);
    if (action === "flex" && side && /^(upper|fore|hand)/.test(part)) {
      // double biceps: upper arms out level, forearms up, both sides mirrored
      const up = -side * ease;
      if (!part.startsWith("upper"))
        q = turn(
          q,
          pivot("foreR".replace("R", side > 0 ? "R" : "L"), [400 + side * 115, 503]),
          92 * up,
        );
      q = turn(
        q,
        pivot(side > 0 ? "upperR" : "upperL", [400 + side * 92, 405]),
        (96 - body.spec.muscle * 7) * up,
      );
    }
    q = [q[0], GROUND - (GROUND - q[1] - (still ? 0 : breathe)) * (1 - 0.06 * crouch) - air * 120];
    // ---- gait and facing: walk/run swing the arms and legs and bob; sideways narrows the body into
    // profile with the face shifted toward the direction of travel; back hides the face (items below).
    const gait = action === "walk" || action === "run";
    if (gait && !infant) {
      const freq = action === "run" ? 11 : 6.5;
      const amp = action === "run" ? 1 : 0.62;
      const phase = Math.sin(t * freq);
      const bob = Math.abs(Math.cos(t * freq)) * 14 * amp;
      if (side && /^(upper|fore|hand)/.test(part)) {
        q = turn(q, pivot(side > 0 ? "upperR" : "upperL", [400 + side * 92, 405]), side * phase * 34 * amp);
      }
      if (part === "legs") q = [q[0] + phase * 26 * amp, q[1]];
      if (part === "shoes") q = [q[0] - phase * 30 * amp, q[1] - Math.max(0, phase) * 10 * amp];
      if (!still) q = [q[0], q[1] - bob];
      // a forward lean, stronger at a run
      q = turn(q, [400, GROUND], (action === "run" ? 7 : 3.5) * (facing === "left" ? -1 : 1));
    }
    if (facing !== "front" && !infant) {
      const dir = facing === "left" ? -1 : 1;
      const narrow = facing === "back" ? 0.94 : 0.64;
      q = [400 + dir * (q[0] - 400) * narrow, q[1]];
      if (facing !== "back" && (HEAD.has(part) || part === "beard" || part === "glasses" || part === "hat")) {
        q = [q[0] + dir * 30, q[1]];
      }
    }
    if (rough)
      q = [
        q[0] + rough * Math.sin(q[1] * 0.11 + q[0] * 0.05 + seed),
        q[1] + rough * Math.sin(q[0] * 0.09 - q[1] * 0.04 + seed * 1.7),
      ];
    return q;
  };

  // ---- which shapes are drawn ----------------------------------------------------------------------------------
  let items: MasterItem[] = ITEMS.filter(
    (i) => !(i.p === "wrinkle" && body.spec.age < 55) && !(i.p === "earring" && body.spec.age < 12),
  );
  if (infant) items = infantItems(items, newborn, !male);
  else if (male) items = maleItems(items, body.spec.age, body.face.beard === "full");
  if (!infant && spec.age >= 88) items = addCane(items);
  if (
    !infant &&
    (options.outfit === "suit" ||
      body.spec.muscle > 0.5 ||
      action === "flex" ||
      shape.armThickness !== 1 ||
      shape.armLength !== 1)
  )
    items = armsDown(items);
  if (!infant && action === "flex") items = fists(items);
  if (!infant) {
    if (wear.top !== "jacket" && wear.top !== "suit") items = armsDown(items);
    if (wear.top === "suit") items = suitItems(armsDown(items), body.spec.muscle);
    items = faceItems(wearItems(items, wear), face, spec.age, ITEMS);
  }
  const replace = (part: string, shapes: MasterItem[]) => {
    const at = items.findIndex((i) => i.p === part);
    if (at >= 0)
      items = [...items.slice(0, at), ...shapes, ...items.slice(at).filter((i) => i.p !== part)];
  };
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
  if (facing === "back" && !infant)
    items = items.filter((i) => !/^(eye|brow|nose|mouth|blush|glasses|beard|wrinkle)/.test(i.p));
  if ((facing === "left" || facing === "right") && !infant) {
    // profile: the far eye and brow are hidden behind the head
    const far = facing === "right" ? /^(eyeL|browL)$/ : /^(eyeR|browR)$/;
    items = items.filter((i) => !far.test(i.p));
  }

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
  let under = "",
    out = "";
  for (const item of items) {
    const d = write(item.d, mover(item.p));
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
  const shadow = `<ellipse cx="400" cy="${GROUND + 2}" rx="${Math.round((infant ? 120 : 175) * (1 - 0.35 * air))}" ry="16" fill="#3b2a45" opacity="0.18"/>`;
  return {
    view,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view.x} ${view.y} ${view.width} ${view.height}"><defs>${clips.join("")}${used.join("")}</defs>${back}${shadow}${body_}</svg>`,
  };
}
