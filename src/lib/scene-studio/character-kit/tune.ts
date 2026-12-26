/**
 * Every control of the kit, in one table: numbers are [min, max, default], lists are choices (first is the default).
 * The scene reader, the tests and any future sliders all read this table. All outfits are fully clothed.
 */
import type { MasterItem } from "./master-anime.ts";

export const CONTROLS = {
  shape: {
    head: [0.6, 2.2, 1],
    neck: [0, 3, 1],
    shoulders: [0.6, 1.8, 1],
    chest: [0.7, 1.8, 1],
    bust: [1, 2, 1],
    belly: [0.7, 2.4, 1],
    hips: [0.7, 2, 1],
    butt: [1, 2, 1],
    armLength: [0.6, 1.6, 1],
    armThickness: [0.6, 2.2, 1],
    hands: [0.6, 2.2, 1],
    legLength: [0.4, 1.6, 1],
    legThickness: [0.6, 2.2, 1],
    feet: [0.6, 2.2, 1],
  },
  face: {
    headWidth: [0.7, 1.5, 1],
    headLength: [0.75, 1.4, 1],
    jaw: [0.6, 1.6, 1],
    chin: [0.5, 2, 1],
    eyeSize: [0.5, 1.7, 1],
    eyeGap: [0.7, 1.5, 1],
    eyeHeight: [-1, 1, 0],
    browAngle: [-1, 1, 0],
    browThickness: [0.5, 2.5, 1],
    noseSize: [0.5, 2.5, 1],
    mouthSize: [0.5, 2, 1],
    earSize: [0.6, 2.5, 1],
    eyes: ["anime", "round", "dot", "sleepy", "googly"],
    nose: ["small", "button", "big", "long"],
    teeth: ["normal", "buck", "gap"],
    hair: ["default", "bald", "crop", "afro", "mohawk", "spikes", "bob", "long", "puff"],
    facialHair: ["default", "none", "moustache", "goatee", "beard"],
    glasses: ["none", "round", "square"],
    freckles: false,
  },
  wear: {
    top: ["jacket", "suit", "tshirt", "hoodie", "dress"],
    bottom: ["trousers", "shorts", "skirt"],
    shoes: ["sneakers", "boots", "formal"],
    hat: ["none", "cap", "beanie", "tophat", "crown"],
    pattern: ["plain", "stripes", "dots", "checks"],
    hatColor: "#c2343f",
    shoeColor: "#f7f5f2",
  },
  /** Overrides on top of the chosen look: change these to make new looks. */
  style: {
    outline: [0, 3, 1],
    saturation: [0, 2, 1],
    sketch: [0, 4, 0],
    shading: true,
    halftone: false,
    shadow: false,
    border: false,
    ink: "#2a1720",
  },
} as const;
export type Group = keyof typeof CONTROLS;
export type Settings = Record<string, number | string | boolean>;
export interface Tuning {
  shape?: Settings;
  face?: Settings;
  wear?: Settings;
  style?: Settings;
}

/** Ready-made funny bodies and faces. Anything you set yourself wins over the preset. */
export const CARTOONS: Record<string, Tuning> = {
  none: {},
  bobblehead: { shape: { head: 1.9, legLength: 0.65, feet: 0.8 }, face: { eyes: "round" } },
  beanpole: {
    shape: {
      head: 0.8,
      neck: 2.6,
      shoulders: 0.65,
      chest: 0.75,
      hips: 0.75,
      armLength: 1.45,
      armThickness: 0.6,
      legLength: 1.5,
      legThickness: 0.65,
    },
    face: { headWidth: 0.8, headLength: 1.3, nose: "long" },
  },
  roundy: {
    shape: { belly: 2.3, hips: 1.6, neck: 0, legLength: 0.5, hands: 1.3 },
    face: { headWidth: 1.35, jaw: 1.45, nose: "button", eyes: "dot" },
  },
  strongman: {
    shape: {
      head: 0.8,
      shoulders: 1.3,
      chest: 1.55,
      armThickness: 1.25,
      hands: 1.5,
      legLength: 0.65,
    },
    face: { jaw: 1.5, chin: 1.7, eyes: "sleepy", facialHair: "moustache" },
  },
  goofy: {
    shape: { neck: 2.2, feet: 2.1, hands: 1.7, legThickness: 0.7 },
    face: { eyes: "googly", teeth: "buck", earSize: 2.3, nose: "big" },
  },
};

export function settle(group: Group, input: Settings = {}): Settings {
  const out: Settings = {};
  for (const [key, rule] of Object.entries(CONTROLS[group]) as [string, unknown][]) {
    const v = input[key];
    if (Array.isArray(rule) && typeof rule[0] === "number")
      out[key] = Math.max(
        rule[0],
        Math.min(
          rule[1] as number,
          typeof v === "number" && Number.isFinite(v) ? v : (rule[2] as number),
        ),
      );
    else if (Array.isArray(rule)) out[key] = rule.includes(v) ? (v as string) : (rule[0] as string);
    else if (typeof rule === "boolean") out[key] = typeof v === "boolean" ? v : rule;
    else out[key] = typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : (rule as string);
  }
  return out;
}

type P = [number, number];
const ramp = (v: number) => Math.max(0, Math.min(1, v));
const bump = (y: number, at: number, wide: number) => Math.exp(-(((y - at) / wide) ** 2));

/** Reshapes one point of the master drawing, before the body model and the pose. */
export function warp(part: string, [x, y]: P, s: Settings, f: Settings): P {
  const n = (o: Settings, k: string) => o[k] as number;
  const side = x < 400 ? -1 : 1;
  const arm = /^(upper|fore|hand|armL)/.test(part);
  const head = /^(puff|ear|face|eye|brow|nose|mouth|wrinkle|hair|coil|beard|hat|glasses)/.test(
    part,
  );
  if (head) {
    const eye = /^(eye|brow|glasses)/.test(part);
    if (eye) {
      const cx = 400 + side * 35,
        cy = part.startsWith("brow") ? 209 : 251;
      if (part.startsWith("eye")) {
        x = cx + (x - cx) * n(f, "eyeSize");
        y = cy + (y - cy) * n(f, "eyeSize");
      }
      if (part.startsWith("brow")) {
        y = cy + (y - cy) * n(f, "browThickness");
        const a = side * n(f, "browAngle") * 0.38,
          dx = x - cx,
          dy = y - cy;
        x = cx + dx * Math.cos(a) - dy * Math.sin(a);
        y = cy + dx * Math.sin(a) + dy * Math.cos(a);
      }
      x += side * (n(f, "eyeGap") - 1) * 40;
      y += n(f, "eyeHeight") * 20;
    }
    const scaleAt = (cx: number, cy: number, k: number) => {
      x = cx + (x - cx) * k;
      y = cy + (y - cy) * k;
    };
    if (part === "nose") scaleAt(403, 276, n(f, "noseSize"));
    if (part === "mouth") scaleAt(400, 304, n(f, "mouthSize"));
    if (part.startsWith("ear"))
      scaleAt(400 + side * 82, part === "earring" ? 280 : 258, n(f, "earSize"));
    if (part === "face" || part === "beard") {
      x = 400 + (x - 400) * (1 + (n(f, "jaw") - 1) * ramp((y - 245) / 55));
      if (y > 295) y = 295 + (y - 295) * n(f, "chin");
    }
    x = 400 + (x - 400) * n(f, "headWidth");
    y = 325 + (y - 325) * n(f, "headLength") - (n(s, "neck") - 1) * 28;
    return [x, y];
  }
  if (part === "neck") return [x, y - (n(s, "neck") - 1) * 28 * ramp((378 - y) / 60)];
  // the middle of the body swells at different heights; arms move out with it
  const swell =
    (n(s, "chest") - 1) * 0.55 * bump(y, 440, 55) +
    (n(s, "bust") - 1) * 0.22 * bump(y, 455, 32) +
    (n(s, "belly") - 1) * 0.65 * bump(y, 545, 80) +
    (n(s, "butt") - 1) * 0.3 * bump(y, 655, 70);
  if (arm) {
    const centre = 400 + side * (96 + (y - 400) * 0.16);
    if (part.startsWith("hand")) {
      const wrist = 400 + side * 129;
      x = wrist + (x - wrist) * n(s, "hands");
      y = 595 + (y - 595) * n(s, "hands");
    } else x = centre + (x - centre) * n(s, "armThickness");
    y = 400 + (y - 400) * n(s, "armLength");
    return [
      x + side * (swell * 90 + (n(s, "armThickness") - 1) * 16 + (n(s, "shoulders") - 1) * 90),
      y,
    ];
  }
  if (part === "shoes") {
    const cx = 400 + side * 75;
    return [
      cx + (x - cx) * n(s, "feet") + side * Math.max(0, n(s, "feet") - 1) * 24,
      1224 + (y - 1224) * n(s, "feet"),
    ];
  }
  x =
    400 +
    (x - 400) *
      (1 + swell * 1.3 + (part === "legs" ? 0 : (n(s, "shoulders") - 1) * bump(y, 385, 95)));
  if (part === "legs" && y > 600) {
    const cx = 400 + side * (45 + (y - 600) * 0.04);
    const thick = cx + (x - cx) * (1 + (n(s, "legThickness") - 1) * ramp((y - 600) / 170));
    x = side < 0 ? Math.min(399, thick) : Math.max(401, thick);
  }
  return [x, y];
}

// ---- shapes for faces, hair, hats and clothes -------------------------------------------------------------------
const INK = "#2a1720";
const solid = (p: string, d: string, f: string, extra: Partial<MasterItem> = {}): MasterItem => ({
  p,
  d,
  f,
  s: INK,
  w: 2.6,
  u: 1,
  ...extra,
});
const small = (p: string, d: string, f: string): MasterItem => ({ p, d, f, s: INK, w: 2 });
const line = (p: string, d: string, w = 3): MasterItem => ({ p, d, f: "none", s: INK, w });
const flip = (d: string) =>
  d.replace(/(-?[\d.]+),(-?[\d.]+)/g, (_, x, y) => `${800 - Number(x)},${y}`);
const both = (make: (d: string) => MasterItem, d: string) => [make(d), make(flip(d))];
export const oval = (cx: number, cy: number, rx: number, ry: number) => {
  const k = 0.5523;
  return `M ${cx - rx},${cy} C ${cx - rx},${cy - ry * k} ${cx - rx * k},${cy - ry} ${cx},${cy - ry} C ${cx + rx * k},${cy - ry} ${cx + rx},${cy - ry * k} ${cx + rx},${cy} C ${cx + rx},${cy + ry * k} ${cx + rx * k},${cy + ry} ${cx},${cy + ry} C ${cx - rx * k},${cy + ry} ${cx - rx},${cy + ry * k} ${cx - rx},${cy} Z`;
};

const CROP =
  "M 318,220 C 298,150 330,108 366,112 C 378,94 424,94 438,110 C 478,108 502,152 482,220 C 476,194 466,178 450,170 C 420,160 380,160 350,170 C 334,178 324,196 318,220 Z";
const FRINGE =
  "M 318,215 C 308,110 492,110 482,215 C 452,172 424,194 400,166 C 374,192 344,178 318,215 Z";
const BACK: Record<string, string> = {
  afro: oval(400, 175, 142, 132),
  bob: "M 300,210 C 290,80 510,80 500,210 C 506,260 520,310 514,338 C 488,354 462,342 456,318 L 344,318 C 338,342 312,354 286,338 C 280,310 294,260 300,210 Z",
  long: "M 298,200 C 290,78 510,78 502,200 C 520,300 544,400 524,474 C 494,494 462,476 456,430 L 344,430 C 338,476 306,494 276,474 C 256,400 280,300 298,200 Z",
};
const FRONT: Record<string, string> = {
  crop: CROP,
  afro: CROP,
  bob: FRINGE,
  long: FRINGE,
  mohawk: "M 376,176 C 362,112 368,40 400,16 C 432,40 438,112 424,176 C 408,162 392,162 376,176 Z",
  spikes:
    "M 316,224 L 298,138 L 342,156 L 336,70 L 378,124 L 402,48 L 424,124 L 470,70 L 462,152 L 504,136 L 484,224 C 466,170 334,170 316,224 Z",
};

function hair(items: MasterItem[], style: string, master: MasterItem[]): MasterItem[] {
  if (style === "default") return items;
  const out = items.filter((i) => !/^(puff|hair|coil)/.test(i.p));
  if (style === "puff")
    return [
      ...master.filter((i) => i.p === "puff"),
      ...out,
      ...master.filter((i) => /^(hair|coil)/.test(i.p)),
    ];
  const front =
    style === "bald"
      ? [line("hair", "M 352,148 C 368,134 388,130 402,132", 5)]
      : [solid("hair", FRONT[style], "$h")];
  return [...(BACK[style] ? [solid("puff", BACK[style], "$h")] : []), ...out, ...front];
}

function replace(items: MasterItem[], part: string, shapes: MasterItem[]): MasterItem[] {
  const at = items.findIndex((i) => i.p === part);
  return at < 0
    ? items
    : [...items.slice(0, at), ...shapes, ...items.slice(at).filter((i) => i.p !== part)];
}

function eyes(items: MasterItem[], style: string): MasterItem[] {
  if (style === "anime") return items;
  return (["eyeL", "eyeR"] as const).reduce((list, part) => {
    const cx = part === "eyeL" ? 365 : 435,
      lazy = part === "eyeL" ? [cx + 7, 260] : [cx - 6, 244];
    const shapes =
      style === "dot"
        ? [
            { p: part, d: oval(cx, 251, 7, 10), f: INK },
            { p: part, d: oval(cx - 2, 247, 2.5, 3), f: "#ffffff" },
          ]
        : style === "round"
          ? [
              small(part, oval(cx, 251, 20, 23), "#ffffff"),
              { p: part, d: oval(cx, 254, 10, 12), f: INK },
              { p: part, d: oval(cx - 4, 249, 3, 4), f: "#ffffff" },
            ]
          : style === "googly"
            ? [
                small(part, oval(cx, 251, 31, 31), "#ffffff"),
                { p: part, d: oval(lazy[0], lazy[1], 10, 10), f: INK },
              ]
            : [
                small(
                  part,
                  `M ${cx - 22},250 C ${cx - 20},274 ${cx + 20},274 ${cx + 22},250 Z`,
                  "#ffffff",
                ),
                {
                  p: part,
                  d: `M ${cx - 9},250 C ${cx - 9},266 ${cx + 9},266 ${cx + 9},250 Z`,
                  f: INK,
                },
                line(part, `M ${cx - 26},250 L ${cx + 26},250`, 5),
              ];
    return replace(list, part, shapes);
  }, items);
}

export function faceItems(
  items: MasterItem[],
  f: Settings,
  age: number,
  master: MasterItem[],
): MasterItem[] {
  let out = eyes(hair(items, f.hair as string, master), f.eyes as string);
  const nose = {
    button: oval(402, 277, 10, 9),
    big: oval(402, 279, 19, 17),
    long: "M 396,250 C 398,268 408,280 424,288 C 424,300 402,300 394,290 C 392,276 394,262 396,250 Z",
  }[f.nose as string];
  if (nose) out = replace(out, "nose", [small("nose", nose, "$s")]);
  if (f.teeth !== "normal") {
    const tooth =
      f.teeth === "buck"
        ? "M 389,302 L 399,302 L 399,317 L 390,316 Z"
        : "M 385,301 L 395,301 L 395,311 L 386,310 Z";
    const at = out.map((i) => i.p).lastIndexOf("mouth");
    out.splice(at + 1, 0, ...both((d) => small("mouth", d, "#ffffff"), tooth));
  }
  if (f.facialHair !== "default" && age >= 16) {
    out = out.filter((i) => i.p !== "beard");
    const stache = small(
      "beard",
      "M 374,292 C 386,280 398,288 400,291 C 402,288 414,280 426,292 C 412,298 388,298 374,292 Z",
      "$h",
    );
    const set = {
      none: [],
      moustache: [stache],
      goatee: [
        stache,
        small("beard", "M 384,319 C 394,314 406,314 416,319 C 414,346 386,346 384,319 Z", "$h"),
      ],
      beard: [
        small(
          "beard",
          "M 334,276 C 340,314 374,340 400,340 C 426,340 460,314 466,276 C 448,300 430,295 420,290 C 408,286 392,286 380,290 C 370,295 352,300 334,276 Z",
          "$h",
        ),
      ],
    }[f.facialHair as "none"];
    out.splice(
      out.findIndex((i) => i.p === "mouth"),
      0,
      ...set,
    );
  }
  if (f.freckles) {
    const at = out.map((i) => i.p).lastIndexOf("face");
    out.splice(
      at + 1,
      0,
      ...[
        [338, 276],
        [350, 283],
        [361, 274],
        [439, 274],
        [450, 283],
        [462, 276],
      ].map(([x, y]) => ({ p: "face", d: oval(x, y, 3, 3), f: "#6d3a22" })),
    );
  }
  if (f.glasses !== "none") {
    const lens =
      f.glasses === "round"
        ? oval(365, 253, 31, 30)
        : "M 334,232 C 346,228 384,228 396,232 L 394,272 C 382,278 348,278 336,272 Z";
    out.push(
      line("glasses", lens, 5),
      line("glasses", flip(lens), 5),
      line("glasses", "M 396,246 C 398,242 402,242 404,246", 4),
    );
  }
  return out;
}

export function wearItems(items: MasterItem[], w: Settings): MasterItem[] {
  let out = items;
  const top = w.top as string,
    bottom = top === "dress" ? "bare" : (w.bottom as string);
  if (top === "tshirt" || top === "hoodie" || top === "dress") {
    const body =
      top === "dress"
        ? "M 368,354 C 386,376 414,376 432,354 L 492,390 C 496,420 484,458 472,480 C 468,540 510,740 522,850 C 460,878 340,878 278,850 C 290,740 332,540 328,480 C 316,458 304,420 308,390 Z"
        : "M 368,354 C 386,376 414,376 432,354 L 492,390 C 498,420 488,450 478,470 L 474,580 C 440,590 360,590 326,580 L 322,470 C 312,450 302,420 308,390 Z";
    const shirt = [
      solid("torso", body, "$j"),
      line("torso", "M 368,356 C 386,380 414,380 432,356", 3),
    ];
    if (top === "hoodie") {
      shirt.unshift(
        solid("torso", "M 334,356 C 332,296 468,296 466,356 C 444,404 356,404 334,356 Z", "$jS"),
      );
      shirt.push(
        solid("torso", "M 356,500 L 444,500 L 466,562 L 334,562 Z", "$jS", { u: 0 }),
        line("torso", "M 388,378 L 384,450"),
        line("torso", "M 412,378 L 416,450"),
      );
    }
    out = replace(out, "torso", shirt);
    // short sleeves show the forearms
    if (top !== "hoodie")
      out = out.map((i) =>
        /^fore/.test(i.p) && /^\$j/.test(i.f) ? { ...i, f: i.f.replace("$j", "$s") } : i,
      );
  }
  if (bottom !== "trousers") {
    const leg = "M 322,780 C 316,900 318,1050 322,1172 L 356,1172 C 368,1050 384,900 388,780 Z";
    const cover =
      bottom === "shorts"
        ? [
            solid(
              "legs",
              "M 338,566 L 462,566 C 480,620 488,720 490,840 L 408,848 L 400,744 L 392,848 L 310,840 C 312,720 320,620 338,566 Z",
              "$p",
            ),
          ]
        : bottom === "skirt"
          ? [
              solid(
                "skirt",
                "M 338,566 L 462,566 C 482,640 512,740 524,830 C 460,856 340,856 276,830 C 288,740 318,640 338,566 Z",
                "$p",
              ),
              line("skirt", "M 376,600 L 356,842", 2),
              line("skirt", "M 424,600 L 444,842", 2),
            ]
          : [];
    out = replace(out, "legs", [...both((d) => solid("legs", d, "$s"), leg), ...cover]);
  }
  out = out.map((i) => (i.p === "shoes" && i.f === "#f7f5f2" ? { ...i, f: "$o" } : i));
  if (w.shoes === "formal") out = out.filter((i) => !(i.p === "shoes" && i.s === "$j"));
  if (w.shoes === "boots") {
    const at = out.findIndex((i) => i.p === "shoes");
    out.splice(
      at,
      0,
      ...both(
        (d) => solid("legs", d, "$o"),
        "M 296,1070 C 320,1062 348,1062 372,1070 L 368,1184 L 302,1184 Z",
      ),
    );
  }
  if (w.hat !== "none") {
    out = out.filter((i) => i.p !== "puff");
    const hats: Record<string, MasterItem[]> = {
      cap: [
        solid(
          "hat",
          "M 314,174 C 312,92 360,74 400,74 C 440,74 488,92 486,174 C 440,152 360,152 314,174 Z",
          "$t",
        ),
        solid(
          "hat",
          "M 352,160 C 390,146 444,146 474,158 C 524,164 546,184 528,196 C 482,176 420,170 352,174 Z",
          "$tS",
        ),
      ],
      beanie: [
        solid(
          "hat",
          "M 312,188 C 306,92 350,60 400,60 C 450,60 494,92 488,188 C 440,164 360,164 312,188 Z",
          "$t",
        ),
        solid("hat", oval(400, 54, 24, 22), "$tH"),
        solid(
          "hat",
          "M 310,164 C 360,142 440,142 490,164 L 488,194 C 440,170 360,170 312,194 Z",
          "$tS",
        ),
      ],
      tophat: [
        solid(
          "hat",
          "M 336,148 L 328,8 C 360,-6 440,-6 472,8 L 464,148 C 430,160 370,160 336,148 Z",
          "$t",
        ),
        solid(
          "hat",
          "M 334,112 C 370,124 430,124 466,112 L 464,142 C 430,154 370,154 336,142 Z",
          "$tS",
        ),
        solid(
          "hat",
          "M 286,152 C 300,132 342,140 400,142 C 458,140 500,132 514,152 C 490,176 310,176 286,152 Z",
          "$t",
        ),
      ],
      crown: [
        solid(
          "hat",
          "M 326,142 L 314,56 L 360,100 L 400,36 L 440,100 L 486,56 L 474,142 C 430,126 370,126 326,142 Z",
          "#f4c33b",
        ),
        solid("hat", oval(400, 104, 9, 11), "$t", { u: 0 }),
      ],
    };
    out = [...out, ...hats[w.hat as string]];
  }
  if (w.pattern !== "plain")
    out = out.flatMap((i) =>
      i.p === "torso" && i.f === "$j" ? [i, { p: "torso", d: i.d, f: "url(#pat)" }] : [i],
    );
  return out;
}
