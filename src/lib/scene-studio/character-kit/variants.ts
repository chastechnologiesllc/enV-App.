/** What the one master drawing cannot be reshaped into: a man's head, the two infant poses and a walking stick. */
import type { MasterItem } from "./master-anime.ts";

const INK = "#2a1720";
const shape = (p: string, d: string, f: string, extra: Partial<MasterItem> = {}): MasterItem => ({
  p,
  d,
  f,
  s: INK,
  w: 2.6,
  u: 1,
  ...extra,
});
const line = (p: string, d: string, w = 3, s = INK): MasterItem => ({ p, d, f: "none", s, w });
/** Mirrors an absolute M/L/C path about the middle of the drawing. */
const flip = (d: string) =>
  d.replace(/(-?[\d.]+),(-?[\d.]+)/g, (_, x, y) => `${800 - Number(x)},${y}`);
const curl = (p: string, x: number, y: number) =>
  line(
    p,
    `M ${x},${y} C ${x - 9},${y + 3} ${x - 7},${y + 15} ${x + 3},${y + 12} C ${x + 10},${y + 9} ${x + 7},${y + 1} ${x + 1},${y + 3}`,
    2.5,
    "$hH",
  );

export function maleItems(items: MasterItem[], age: number, beardAsked = false): MasterItem[] {
  const out = items
    .filter((i) => !["puff", "coilL", "coilR", "hair", "earring"].includes(i.p))
    // the woman's fringe shadow does not belong under a man's hairline
    .filter((i) => !(i.p === "face" && i.f === "$sS" && i.d.startsWith("M310,120")))
    // lashes become a plain upper lid, brows get heavier
    .map((i) => {
      if ((i.p === "eyeL" || i.p === "eyeR") && i.s === INK && i.w === 1.4)
        return line(
          i.p,
          i.p === "eyeL"
            ? "M 342,240 C 354,229 374,229 388,238"
            : flip("M 342,240 C 354,229 374,229 388,238"),
          5,
        );
      // heavier brows only from the teens: on a small boy they read as a frown
      return age >= 14 && (i.p === "browL" || i.p === "browR") ? { ...i, s: "$hS", w: 5 } : i;
    });
  if (age >= 40 || (beardAsked && age >= 18)) {
    const beard =
      age >= 90
        ? "M 336,278 C 340,330 372,392 400,404 C 428,392 460,330 464,278 C 448,300 430,294 420,290 C 408,286 392,286 380,290 C 370,294 352,300 336,278 Z"
        : "M 334,276 C 340,314 374,340 400,340 C 426,340 460,314 466,276 C 448,300 430,295 420,290 C 408,286 392,286 380,290 C 370,295 352,300 334,276 Z";
    const at = out.findIndex((i) => i.p === "mouth");
    out.splice(
      at,
      0,
      shape("beard", beard, "$h", { u: 0 }),
      line("beard", "M 376,291 C 388,284 412,284 424,291", 6, "$hS"),
    );
  }
  if (age >= 68) {
    const side = "M 321,238 C 310,208 314,180 332,162 C 336,188 331,212 321,238 Z";
    out.push(
      shape("hair", side, "$h"),
      shape("hair", flip(side), "$h"),
      line("hair", "M 352,150 C 368,138 388,134 402,135", 5, "$sH"),
    );
  } else if (age >= 40) {
    const side =
      "M 320,230 C 304,172 320,136 358,124 C 346,146 340,166 340,184 C 330,192 324,208 320,230 Z";
    out.push(
      shape("hair", side, "$h"),
      shape("hair", flip(side), "$h"),
      shape("hair", "M 356,125 C 386,110 416,110 446,126 C 420,134 382,134 356,125 Z", "$h"),
    );
  } else {
    out.push(
      shape(
        "hair",
        "M 318,220 C 298,150 330,108 366,112 C 378,94 424,94 438,110 C 478,108 502,152 482,220 C 476,194 466,178 450,170 C 420,160 380,160 350,170 C 334,178 324,196 318,220 Z",
        "$h",
      ),
      ...[
        [346, 140],
        [378, 120],
        [414, 122],
        [446, 140],
        [396, 142],
      ].map(([x, y]) => curl("hair", x, y)),
    );
  }
  return out;
}

/** Day one (swaddled) and about six months (sitting). The head is the master's; the body is drawn for the pose. */
export function infantItems(master: MasterItem[], newborn: boolean, girl: boolean): MasterItem[] {
  const head = master.filter(
    (i) =>
      ["ear", "face", "eyeL", "eyeR", "nose", "mouth"].includes(i.p) &&
      !(i.p === "face" && i.d.startsWith("M310,120")),
  );
  const hair = newborn
    ? [
        line("hair", "M 372,142 C 384,118 404,120 398,138", 3, "$h"),
        line("hair", "M 398,134 C 414,112 436,124 422,140", 3, "$h"),
        line("hair", "M 352,156 C 358,140 370,136 376,142", 3, "$h"),
      ]
    : [
        [350, 150],
        [374, 134],
        [400, 128],
        [426, 134],
        [450, 152],
        [388, 150],
        [414, 152],
      ].map(([x, y]) => ({ ...curl("hair", x, y), s: "$h", w: 4 }));
  const bow =
    girl && !newborn
      ? [
          shape(
            "hair",
            "M 400,124 C 378,100 362,112 372,132 C 380,140 392,132 400,124 C 408,132 420,140 428,132 C 438,112 422,100 400,124 Z",
            "$b",
            { u: 0 },
          ),
        ]
      : [];
  if (newborn) {
    const wrap =
      "M 316,984 C 350,1014 450,1014 484,984 C 522,1052 504,1154 400,1222 C 296,1154 278,1052 316,984 Z";
    return [
      shape(
        "baby",
        "M 296,950 C 296,840 350,816 400,816 C 450,816 504,840 504,950 C 504,1020 460,1050 400,1050 C 340,1050 296,1020 296,950 Z",
        "$jS",
      ),
      ...head,
      ...hair,
      shape("baby", wrap, "$j"),
      line("baby", "M 322,996 C 370,1070 430,1100 494,1056"),
      line("baby", "M 480,996 C 440,1040 400,1060 356,1064"),
      line("baby", "M 352,1150 C 384,1128 424,1130 452,1150", 2.4),
    ];
  }
  const arm =
    "M 350,988 C 312,1004 282,1056 276,1104 C 276,1128 308,1134 314,1110 C 322,1074 340,1048 366,1030 Z";
  const leg =
    "M 344,1124 C 296,1134 240,1170 234,1198 C 238,1228 272,1230 294,1216 C 322,1198 372,1194 396,1170 Z";
  return [
    ...[leg, flip(leg)].map((d) => shape("baby", d, "$j")),
    ...[
      [246, 1204],
      [554, 1204],
    ].map(([x, y]) =>
      shape(
        "baby",
        `M ${x - 20},${y} C ${x - 20},${y - 28} ${x + 20},${y - 28} ${x + 20},${y} C ${x + 20},${y + 24} ${x - 20},${y + 24} ${x - 20},${y} Z`,
        "$s",
      ),
    ),
    shape(
      "baby",
      "M 346,966 C 374,988 426,988 454,966 C 486,1030 494,1102 478,1164 C 440,1192 360,1192 322,1164 C 306,1102 314,1030 346,966 Z",
      "$j",
    ),
    line("baby", "M 400,1010 L 400,1150", 2),
    ...[arm, flip(arm)].map((d) => shape("baby", d, "$j")),
    ...[
      [294, 1120],
      [506, 1120],
    ].map(([x, y]) =>
      shape(
        "baby",
        `M ${x - 19},${y} C ${x - 19},${y - 24} ${x + 19},${y - 24} ${x + 19},${y} C ${x + 19},${y + 24} ${x - 19},${y + 24} ${x - 19},${y} Z`,
        "$s",
      ),
    ),
    ...head,
    ...hair,
    ...bow,
  ];
}

export function addCane(items: MasterItem[]): MasterItem[] {
  const at = items.findIndex((i) => i.p === "handR");
  const stick = "M 512,640 C 512,604 556,604 556,646 L 566,1216";
  return [
    ...items.slice(0, at),
    line("cane", stick, 16),
    line("cane", stick, 9, "#8a5a34"),
    ...items.slice(at),
  ];
}

/** Both arms hang loose: the right arm, mirrored, replaces the hand-on-hip one. */
export function armsDown(items: MasterItem[]): MasterItem[] {
  const right = items.filter((i) => ["upperR", "foreR", "handR"].includes(i.p));
  const left = right.map((i) => ({ ...i, p: i.p.replace(/R$/, "L"), d: flip(i.d) }));
  const at = items.findIndex((i) => i.p === "armL");
  if (at < 0) return items;
  return [...items.slice(0, at), ...left, ...items.slice(at).filter((i) => i.p !== "armL")];
}

/** A two-button suit with shirt and tie. `$j` is the suit colour, `$b` the tie and pocket square. */
export function suitItems(items: MasterItem[], muscle: number): MasterItem[] {
  const jacket =
    "M 368,350 C 352,360 320,368 304,390 C 294,410 306,452 314,484 C 326,530 326,580 320,648 C 346,660 376,660 398,642 L 400,494 C 388,460 376,420 368,350 Z";
  const lapel = "M 368,350 L 342,380 L 358,396 L 344,404 L 400,502 C 386,450 376,400 368,350 Z";
  const trap = "M 380,322 C 374,354 340,364 304,394 L 392,400 Z";
  const collar = "M 370,348 L 399,378 L 383,398 Z";
  const dot = (y: number) =>
    `M 394,${y} C 394,${y - 8} 406,${y - 8} 406,${y} C 406,${y + 8} 394,${y + 8} 394,${y} Z`;
  const suit: MasterItem[] = [
    ...(muscle > 0.5 ? [shape("torso", trap, "$j"), shape("torso", flip(trap), "$j")] : []),
    shape(
      "torso",
      "M 368,350 C 386,374 414,374 432,350 L 426,420 L 400,510 L 374,420 Z",
      "#f8f6f2",
    ),
    shape("torso", collar, "#ffffff", { u: 0 }),
    shape("torso", flip(collar), "#ffffff", { u: 0 }),
    shape("torso", "M 395,394 L 405,394 L 413,470 L 400,498 L 387,470 Z", "$b", { u: 0 }),
    shape("torso", "M 390,378 L 410,378 L 405,395 L 395,395 Z", "$b", { u: 0 }),
    shape("torso", jacket, "$j"),
    shape("torso", flip(jacket), "$j"),
    {
      p: "torso",
      d: "M 448,412 C 478,444 484,510 474,570 C 470,608 478,632 478,648 L 450,650 C 456,590 466,500 448,412 Z",
      f: "$jS",
    },
    {
      p: "torso",
      d: "M 322,430 C 338,480 336,560 326,640 L 338,646 C 346,570 346,490 322,430 Z",
      f: "$jH",
      o: 0.6,
    },
    shape("torso", lapel, "$jH", { u: 0 }),
    shape("torso", flip(lapel), "$jH", { u: 0 }),
    shape("torso", "M 434,430 L 440,416 L 447,427 L 454,414 L 459,428 Z", "$b", { u: 0 }),
    line("torso", "M 428,431 L 464,427"),
    line("torso", "M 400,504 L 398,642", 2),
    line("torso", "M 330,588 L 370,592", 2.5),
    line("torso", "M 470,588 L 430,592", 2.5),
    shape("torso", dot(522), "$jS", { u: 0 }),
    shape("torso", dot(560), "$jS", { u: 0 }),
  ];
  const at = items.findIndex((i) => i.p === "torso");
  const rest = items
    .filter((i) => i.p !== "torso")
    .map((i) => {
      // white shirt cuffs and polished black shoes
      if (i.p.startsWith("fore") && i.f === "$jS" && i.s) return { ...i, f: "#f8f6f2" };
      if (i.p !== "shoes") return i;
      return {
        ...i,
        f: i.f === "#f7f5f2" ? "#2a2028" : i.f === "#cfc8cf" ? "#120c12" : i.f,
        s: i.s === "$j" ? "#6d6070" : i.s,
      };
    });
  return [...rest.slice(0, at), ...suit, ...rest.slice(at)];
}

/** Swaps both open hands for closed fists, drawn where the right hand hangs and mirrored for the left. */
export function fists(items: MasterItem[]): MasterItem[] {
  const fist =
    "M 509,592 C 500,606 499,630 512,642 C 528,652 552,646 557,628 C 560,612 552,598 546,590 Z";
  return (["handR", "handL"] as const).reduce((list, part) => {
    const turnIt = (d: string) => (part === "handL" ? flip(d) : d);
    const shapes = [
      shape(part, turnIt(fist), "$s"),
      line(part, turnIt("M 514,624 C 524,630 540,630 552,622"), 2.2),
      line(part, turnIt("M 524,628 L 523,642"), 2),
      line(part, turnIt("M 537,628 L 538,644"), 2),
      line(part, turnIt("M 544,600 C 534,606 530,616 532,624"), 2.2),
    ];
    const at = list.findIndex((i) => i.p === part);
    return at < 0
      ? list
      : [...list.slice(0, at), ...shapes, ...list.slice(at).filter((i) => i.p !== part)];
  }, items);
}
