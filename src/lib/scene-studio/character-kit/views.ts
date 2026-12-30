/**
 * The master figure is drawn from the front. This is what it needs to look like a whole person from every side:
 * arms of a real length, a three-quarter turn for side-on (both eyes stay, the far one narrower), and a real back
 * (back of the head, back of the jacket, back pockets, heels) instead of a front with the face rubbed out.
 */
import type { MasterItem } from "./master-anime.ts";

type P = [number, number];
const INK = "#2a1720";

/** The master's arms stop at the waist. Real ones reach the thigh, so they are drawn longer and hang closer in. */
const ARM = { stretch: 1.5, hand: 1.12, inward: 4 } as const;

export function hang(part: string, p: P): P {
  const arm = /^(upper|fore|hand)[LR]$/.exec(part);
  if (!arm) return p;
  const side = part.endsWith("R") ? 1 : -1;
  const sx = 400 + side * 92,
    sy = 405;
  const length = Math.hypot(37, 190),
    ux = (side * 37) / length,
    uy = 190 / length;
  const rx = p[0] - sx,
    ry = p[1] - sy;
  let along = rx * ux + ry * uy,
    across = ry * ux - rx * uy;
  if (arm[1] === "hand") {
    along = length * ARM.stretch + (along - length) * ARM.hand;
    across *= ARM.hand;
  } else if (along > 0) along *= ARM.stretch;
  const x = along * ux - across * uy,
    y = along * uy + across * ux;
  const a = (side * ARM.inward * Math.PI) / 180;
  return [sx + x * Math.cos(a) - y * Math.sin(a), sy + x * Math.sin(a) + y * Math.cos(a)];
}

/** Where a point of the front view lands when the person turns three-quarters to their left (screen right). */
export function threeQuarter(part: string, [x, y]: P): P {
  const u = x - 400;
  if (part === "ear" || part === "earring") return [x + 24, y];
  const head = /^(face|eye|brow|nose|mouth|wrinkle|glasses|beard)/.test(part);
  const crown = /^(puff|hair|coil|hat)/.test(part);
  const body = part === "torso" || part === "skirt" || part === "neck" || part === "legs";
  if (!head && !crown && !body) return [x, y];
  const [radius, shift] = head ? [96, 26] : crown ? [110, 9] : part === "neck" ? [60, 8] : [112, 24];
  return [400 + u * 0.96 + shift * Math.max(0, 1 - (u / radius) ** 2), y];
}

const solid = (p: string, d: string, f: string, extra: Partial<MasterItem> = {}): MasterItem => ({
  p,
  d,
  f,
  s: INK,
  w: 2.6,
  u: 1,
  ...extra,
});
const flat = (p: string, d: string, f: string, o = 1): MasterItem => ({ p, d, f, ...(o < 1 ? { o } : {}) });
const line = (p: string, d: string, w = 2): MasterItem => ({ p, d, f: "none", s: INK, w });
const firstX = (d: string) => Number(/-?[\d.]+/.exec(d)?.[0] ?? 400);
const insert = (items: MasterItem[], at: number, more: MasterItem[]) => [
  ...items.slice(0, at),
  ...more,
  ...items.slice(at),
];
const lastOf = (items: MasterItem[], test: (i: MasterItem) => boolean) => {
  for (let i = items.length - 1; i >= 0; i--) if (test(items[i])) return i;
  return -1;
};

/** Side-on: the back of the skull shows behind the face, the near ear sits on the head, and the far one is out of sight. */
export function sideItems(items: MasterItem[], bald: boolean): MasterItem[] {
  const ears = items.filter((i) => (i.p === "ear" || i.p === "earring") && firstX(i.d) < 400);
  let out = items.filter((i) => i.p !== "ear" && i.p !== "earring" && i.p !== "coilR");
  out = out.map((i) =>
    i.p === "nose" ? { p: "nose", d: "M403,256C409,270 424,280 417,286C411,290 402,288 397,286", f: "none", s: "$sS", w: 3.4 } : i,
  );
  const skull = solid(
    "face",
    "M302,218C296,152 338,108 398,108C450,108 484,148 484,205C478,250 446,296 404,306C368,312 330,296 314,268C306,252 303,236 302,218Z",
    bald ? "$s" : "$h",
  );
  const face = out.findIndex((i) => i.p === "face");
  if (face >= 0) out = insert(out, face, [skull]);
  const patch = bald
    ? []
    : [flat("hair", "M306,196C316,170 342,164 358,172C346,196 348,230 340,268C326,270 308,246 306,196Z", "$h")];
  const after = lastOf(out, (i) => i.p === "face") + 1;
  return insert(out, after, [...patch, ...ears]);
}

/** From behind. `bald` leaves the skull bare; `ring` is the hair an older man keeps round the back. */
export function backItems(
  items: MasterItem[],
  wear: { top: string; bottom: string },
  bald: boolean,
  ring: boolean,
): MasterItem[] {
  // long and bobbed hair hang as one curtain from behind; the front drawing's notch for the neck closes up
  const puff = items
    .filter((i) => i.p === "puff")
    .map((i) => ({
      ...i,
      d: i.d
        .replace("C 494,494 462,476 456,430 L 344,430 C 338,476 306,494 276,474", "C 470,502 330,502 276,474")
        .replace("C 488,354 462,342 456,318 L 344,318 C 338,342 312,354 286,338", "C 460,364 340,364 286,338"),
    }));
  const bottom = wear.top === "dress" ? "dress" : wear.bottom;
  let out = items
    .filter((i) => !/^(puff|eye|brow|nose|mouth|blush|glasses|beard|wrinkle|face)/.test(i.p))
    // the hollow of the ear faces forward
    .filter((i) => !(i.p === "ear" && i.f === "none"))
    // belt buckle, fly and front pockets
    .filter((i) => !(i.p === "legs" && (i.s === "#f2b632" || /^M\s?(400,612|340,592|460,592)/.test(i.d))))
    // laces
    .filter((i) => !(i.p === "shoes" && i.f === "none"))
    // a hoodie's front pocket, drawstrings and hood opening
    .filter((i) => !(wear.top === "hoodie" && i.p === "torso" && /^M\s?(356,500|388,378|412,378|334,356)/.test(i.d)))
    // hair seen from behind has no fringe edge to outline
    .map((i) => (i.p === "hair" && i.f === "$h" ? { ...i, s: "" } : i));

  // ---- the back of the clothes ----------------------------------------------------------------------------------
  const back: MasterItem[] = [];
  if (wear.top === "jacket" || wear.top === "suit") {
    const hem = wear.top === "suit" ? 646 : 566;
    back.push(
      solid(
        "torso",
        `M372,358C352,366 322,372 308,390C297,406 301,436 306,458L326,${hem}C370,${hem + 12} 430,${hem + 12} 474,${hem}L494,458C499,436 503,406 492,390C478,372 448,366 428,358C414,370 386,370 372,358Z`,
        "$j",
      ),
      flat("torso", `M452,392C488,432 496,510 472,${hem}L448,${hem + 4}C462,510 460,450 452,392Z`, "$jS"),
      line("torso", `M400,382C398,440 402,500 400,${hem + 6}`),
      solid("torso", "M372,358C386,372 414,372 428,358L430,370C412,386 388,386 370,370Z", "$jS", { u: 0, w: 2 }),
    );
    if (wear.top === "jacket") back.push(line("torso", "M328,545C372,558 428,558 472,545"));
  }
  if (wear.top === "hoodie")
    back.push(solid("torso", "M350,362C344,420 368,458 400,464C432,458 456,420 450,362C420,382 380,382 350,362Z", "$jS"));
  if (back.length) out = insert(out, lastOf(out, (i) => i.p === "torso") + 1, back);
  if (bottom === "trousers" || bottom === "shorts") {
    const pockets = [
      line("legs", "M346,622L348,668L370,682L390,668L388,626Z"),
      line("legs", "M412,626L410,668L430,682L452,668L454,622Z"),
    ];
    out = insert(out, lastOf(out, (i) => i.p === "legs") + 1, pockets);
  }
  const heels = [322, 454].map((x) => flat("shoes", `M${x},1172L${x + 24},1172L${x + 22},1202L${x + 2},1202Z`, "#cfc8cf"));
  const shoe = lastOf(out, (i) => i.p === "shoes");
  if (shoe >= 0) out = insert(out, shoe + 1, heels);

  // ---- the back of the head --------------------------------------------------------------------------------------
  // narrower than the ears, so they peep out at the sides
  const skull: MasterItem[] = [
    solid(
      "face",
      "M318,224C308,144 346,102 400,102C454,102 492,144 482,224C486,268 470,300 444,310C426,304 410,313 400,315C390,313 374,304 356,310C330,300 314,268 318,224Z",
      bald || ring ? "$s" : "$h",
    ),
  ];
  if (ring)
    skull.push(
      solid("face", "M318,196C310,264 348,300 400,300C452,300 490,264 482,196C470,232 442,252 400,252C358,252 330,232 318,196Z", "$h", { u: 0 }),
    );
  else if (!bald) skull.push({ p: "hair", d: "M340,160C350,134 372,120 396,118", f: "none", s: "$hH", w: 4, o: 0.6 });
  const hairAt = out.findIndex((i) => i.p === "hair" || i.p === "coilL" || i.p === "hat");
  out = insert(out, hairAt < 0 ? out.length : hairAt, skull);
  return [...out, ...puff];
}
