/**
 * Faces drawn properly on a restyled picture: eyes, brows, nose and mouth as clean shapes placed on the detector's points and
 * coloured from the person's own face. A filter alone turns a small face into patches; this keeps the expression readable.
 * Pure: it only says which shapes to draw (scene-studio-restyle.ts draws them on a 2D canvas).
 */
import { EYES, FACE_OVAL, LIP_BOTTOM, LIP_TOP, LIPS, facePoints, levelled } from "./swap-guide.ts";
import type { Levels } from "./swap-guide.ts";

export type Point = [number, number];
export type Rgb = [number, number, number];

export type FaceShape =
  | { kind: "fill"; points: Point[]; colour: Rgb; clip?: Point[] }
  | { kind: "stroke"; points: Point[]; colour: Rgb; width: number; clip?: Point[] }
  | { kind: "circle"; centre: Point; radius: number; colour: Rgb; clip?: Point[] }
  /** A soft round blush: `alpha` in the middle, nothing at the edge. */
  | { kind: "glow"; centre: Point; radius: number; colour: Rgb; alpha: number };

const BROWS = [
  { up: [70, 63, 105, 66, 107], low: [46, 53, 52, 65, 55] },
  { up: [300, 293, 334, 296, 336], low: [276, 283, 282, 295, 285] },
] as const;
const INNER_TOP = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308] as const;
const INNER_BOTTOM = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308] as const;
const NOSE = [98, 97, 2, 326, 327] as const;
/** An eye narrower than this (opening over width) is drawn closed. */
const CLOSED_BELOW = 0.12;

const lum = (c: Rgb): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const scale = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const distance = (a: Point, b: Point): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

interface Pixels {
  data: ArrayLike<number>;
  width: number;
  height: number;
}

/** Calls `each` for every pixel inside the polygon. */
function inside(pixels: Pixels, polygon: readonly Point[], each: (x: number, y: number, at: number) => void): void {
  const xs = polygon.map((p) => p[0]);
  const ys = polygon.map((p) => p[1]);
  for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= Math.min(pixels.height - 1, Math.ceil(Math.max(...ys))); y++) {
    for (let x = Math.max(0, Math.floor(Math.min(...xs))); x <= Math.min(pixels.width - 1, Math.ceil(Math.max(...xs))); x++) {
      let hit = false;
      for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const [xi, yi] = polygon[i];
        const [xj, yj] = polygon[j];
        if (yi > y + 0.5 !== yj > y + 0.5 && x + 0.5 < ((xj - xi) * (y + 0.5 - yi)) / (yj - yi) + xi) hit = !hit;
      }
      if (hit) each(x, y, (y * pixels.width + x) * 4);
    }
  }
}

/** The average colour of the part of a shape whose brightness lies between two shares (0.35, 0.85 = skip the darkest and brightest). */
export function regionColour(pixels: Pixels, polygon: readonly Point[], from = 0, to = 1, levels?: Levels): Rgb {
  const found: Array<[number, number, number, number]> = [];
  inside(pixels, polygon, (_x, _y, i) => {
    const c: Rgb = [pixels.data[i], pixels.data[i + 1], pixels.data[i + 2]];
    found.push([lum(c), c[0], c[1], c[2]]);
  });
  // a shape thinner than a pixel: read the pixel at its middle
  if (found.length === 0) {
    const x = Math.min(pixels.width - 1, Math.max(0, Math.round(polygon.reduce((s, p) => s + p[0], 0) / polygon.length)));
    const y = Math.min(pixels.height - 1, Math.max(0, Math.round(polygon.reduce((s, p) => s + p[1], 0) / polygon.length)));
    const i = (y * pixels.width + x) * 4;
    found.push([0, pixels.data[i], pixels.data[i + 1], pixels.data[i + 2]]);
  }
  found.sort((a, b) => a[0] - b[0]);
  const lo = Math.min(found.length - 1, Math.floor(found.length * from));
  const part = found.slice(lo, Math.max(lo + 1, Math.ceil(found.length * to)));
  const out: Rgb = [0, 0, 0];
  for (const [, r, g, b] of part) {
    out[0] += r / part.length;
    out[1] += g / part.length;
    out[2] += b / part.length;
  }
  return levels ? [levelled(out[0], levels), levelled(out[1], levels), levelled(out[2], levels)] : out;
}

/** Where the eye is looking: the middle of the darkest part inside it. */
export function pupil(pixels: Pixels, eye: readonly Point[]): Point {
  const found: Array<[number, number, number]> = [];
  inside(pixels, eye, (x, y, i) => found.push([x + 0.5, y + 0.5, lum([pixels.data[i], pixels.data[i + 1], pixels.data[i + 2]])]));
  const middle: Point = [eye.reduce((s, p) => s + p[0], 0) / eye.length, eye.reduce((s, p) => s + p[1], 0) / eye.length];
  if (found.length === 0) return middle;
  const cut = found.map((f) => f[2]).sort((a, b) => a - b)[Math.floor(found.length * 0.35)];
  let sum = 0;
  let x = 0;
  let y = 0;
  for (const [px, py, l] of found) {
    const w = Math.max(0, cut - l) + 1e-3;
    sum += w;
    x += px * w;
    y += py * w;
  }
  return [x / sum, y / sum];
}

/** An anime face needs room for its large eyes: a narrower face is drawn the ordinary way. */
const ANIME_FROM_WIDTH = 40;
/** The cheeks, for a blush. */
const CHEEKS = [50, 280] as const;

/**
 * How a style colours a face: `colour` uses the person's own colours, `mono` draws it with the pen on the paper, `anime`
 * gives it large bright eyes, a small nose and mouth and a blush, still in the person's own colours.
 */
export interface FaceInk {
  look: "colour" | "mono" | "anime";
  ink: Rgb;
  paper: Rgb;
}

/** How evenly the tip of the nose has to sit between the two sides of a face for it to count as facing the camera. */
const SQUARE_FROM = 0.48;

/**
 * Whether a face looks at the camera closely enough for features to be painted on it. On a head seen from the side the
 * finder's points for the far eye and the mouth are guesses, and painted eyes would stare where the person's own look down.
 */
export function facesCamera(face: Float32Array, width: number, height: number): boolean {
  const [nose, left, right] = facePoints(face, [1, 234, 454], width, height);
  const a = distance(nose, left);
  const b = distance(nose, right);
  return Math.min(a, b) >= SQUARE_FROM * Math.max(a, b);
}

/** The shapes of one face. `source` is the untouched picture the points were found on. */
export function faceShapes(source: Pixels, face: Float32Array, style: FaceInk, levels: Levels): FaceShape[] {
  const at = (numbers: readonly number[]): Point[] => facePoints(face, numbers, source.width, source.height);
  const width = distance(at([234])[0], at([454])[0]);
  if (width < 14) return []; // too small to hold features: the drawing underneath is left as it is
  if (style.look === "anime") {
    if (width >= ANIME_FROM_WIDTH) return animeShapes(source, face, style, levels);
    style = { ...style, look: "colour" };
  }
  const line = (k: number): number => Math.max(0.6, width * k);
  const { ink, paper } = style;
  const colour = style.look === "colour";
  const tone = (from: number, to: number, shape: readonly Point[]): Rgb => regionColour(source, shape, from, to, levels);
  const skin = tone(0.35, 0.85, at(FACE_OVAL));
  const out: FaceShape[] = [];

  for (const brow of BROWS) {
    const points = [...at(brow.up), ...at(brow.low).reverse()];
    out.push({ kind: "fill", points, colour: colour ? scale(tone(0, 0.45, points), 0.75) : mix(ink, paper, 0.4) });
  }
  for (const eye of EYES) {
    const up = at(eye.up);
    const low = at(eye.low);
    const shape = [...up, ...low.slice(1, -1).reverse()];
    const eyeWidth = distance(up[0], up[up.length - 1]);
    const opening = distance(up[4], low[4]);
    if (opening / Math.max(eyeWidth, 1) <= CLOSED_BELOW) {
      out.push({ kind: "stroke", points: low, colour: ink, width: line(0.02) });
      continue;
    }
    // drawings make eyes a touch larger than life
    const cx = shape.reduce((s, p) => s + p[0], 0) / shape.length;
    const cy = shape.reduce((s, p) => s + p[1], 0) / shape.length;
    const grow = (points: Point[]): Point[] => points.map(([x, y]) => [cx + (x - cx) * 1.03, cy + (y - cy) * 1.12]);
    const open = grow(shape);
    const centre = pupil(source, shape);
    const radius = Math.min(opening * 0.72, eyeWidth * 0.24);
    out.push({ kind: "fill", points: open, colour: colour ? mix(tone(0.7, 1, shape), [222, 224, 230], 0.4) : mix(paper, ink, 0.1) });
    out.push({ kind: "circle", centre, radius, colour: colour ? scale(tone(0, 0.3, shape), 0.7) : ink, clip: open });
    if (colour) out.push({ kind: "circle", centre, radius: radius * 0.5, colour: ink, clip: open });
    out.push({ kind: "circle", centre: [centre[0] - radius * 0.35, centre[1] - radius * 0.35], radius: radius * 0.22, colour: colour ? [250, 250, 250] : paper, clip: open });
    out.push({ kind: "stroke", points: grow(up), colour: ink, width: line(0.02) });
    out.push({ kind: "stroke", points: grow(low), colour: mix(ink, colour ? skin : paper, 0.5), width: line(0.008) });
  }
  out.push(...glasses(source, face, levels, colour ? undefined : ink));
  out.push({ kind: "stroke", points: at(NOSE), colour: colour ? scale(skin, 0.55) : mix(ink, paper, 0.3), width: line(0.012) });

  const lips = at(LIPS);
  const innerTop = at(INNER_TOP);
  const innerBottom = at(INNER_BOTTOM);
  const inner = [...innerTop, ...innerBottom.slice(1, -1).reverse()];
  const lip = tone(0.25, 0.8, lips);
  const lipColour: Rgb = [lip[0] * 1.06, lip[1] * 0.86, lip[2] * 0.9];
  const open = distance(at([13])[0], at([14])[0]) > distance(at([78])[0], at([308])[0]) * 0.08;
  if (colour) out.push({ kind: "fill", points: lips, colour: lipColour });
  else {
    out.push({ kind: "stroke", points: at(LIP_TOP), colour: mix(ink, paper, 0.4), width: line(0.006) });
    out.push({ kind: "stroke", points: at(LIP_BOTTOM).slice(1, -1), colour: mix(ink, paper, 0.4), width: line(0.007) });
  }
  if (open) {
    if (colour) {
      out.push({ kind: "fill", points: inner, colour: scale(tone(0, 0.4, inner), 0.7) });
      const bright = tone(0.75, 1, inner);
      // teeth show when the brightest part of the mouth is about as light as the skin
      if (lum(bright) > lum(skin) * 0.95) {
        const half = innerTop.map((p, i): Point => [p[0] * 0.45 + innerBottom[i][0] * 0.55, p[1] * 0.45 + innerBottom[i][1] * 0.55]);
        out.push({ kind: "fill", points: [...innerTop, ...half.slice(1, -1).reverse()], colour: [Math.max(205, bright[0]), Math.max(205, bright[1]), Math.max(205, bright[2])] });
      }
    }
    out.push({ kind: "stroke", points: innerTop, colour: ink, width: line(colour ? 0.008 : 0.012) });
    out.push({ kind: "stroke", points: innerBottom, colour: colour ? mix(ink, lipColour, 0.6) : ink, width: line(colour ? 0.007 : 0.009) });
  } else {
    out.push({ kind: "stroke", points: innerTop, colour: colour ? mix(ink, lipColour, 0.3) : ink, width: line(0.012) });
  }
  return out;
}

/** A rim has to stand out from the skin above and below it by this share of the skin's light. */
const RIM_CONTRAST = 0.1;

/**
 * Spectacles are part of who someone is, and drawn eyes must not lose them. A thin dark line crossing the skin under both
 * eyes, with skin above and below it and at much the same height, is taken to be a pair of glasses, which is then drawn
 * over the face. A soft shadow has no such line. Thin clear frames are not seen.
 */
export function glasses(source: Pixels, face: Float32Array, levels: Levels, ink?: Rgb): FaceShape[] {
  const at = (numbers: readonly number[]): Point[] => facePoints(face, numbers, source.width, source.height);
  const [left, right] = at([33, 263]);
  const across = distance(left, right);
  if (across < 30) return [];
  const u: Point = [(right[0] - left[0]) / across, (right[1] - left[1]) / across];
  const down: Point = [-u[1], u[0]];
  const place = (centre: Point, x: number, y: number): Point => [centre[0] + u[0] * x + down[0] * y, centre[1] + u[1] * x + down[1] * y];
  const skin = lum(regionColour(source, at(FACE_OVAL), 0.45, 0.9));
  const eyes = EYES.map((eye) => {
    const up = at(eye.up);
    const shape = [...up, ...at(eye.low).slice(1, -1).reverse()];
    const centre: Point = [shape.reduce((s, p) => s + p[0], 0) / shape.length, shape.reduce((s, p) => s + p[1], 0) / shape.length];
    return { centre, width: distance(up[0], up[up.length - 1]) };
  });
  const depths: number[] = [];
  const colours: Rgb[] = [];
  for (const { centre, width } of eyes) {
    const columns = 9;
    const reach = Math.max(2, Math.round(width * 0.25));
    const found: number[] = [];
    for (let c = 0; c < columns; c++) {
      // one column of pixels going down from below the eye
      const line: Array<{ light: number; colour: Rgb; depth: number }> = [];
      for (let d = width * 0.36 - reach; d <= width * 1.2 + reach; d += 1) {
        const [px, py] = place(centre, (c / (columns - 1) - 0.5) * 1.1 * width, d);
        const x = Math.min(source.width - 1, Math.max(0, Math.round(px)));
        const y = Math.min(source.height - 1, Math.max(0, Math.round(py)));
        const i = (y * source.width + x) * 4;
        const colour: Rgb = [source.data[i], source.data[i + 1], source.data[i + 2]];
        line.push({ light: lum(colour), colour, depth: d / width });
      }
      let best = 0;
      let rim: (typeof line)[number] | undefined;
      for (let j = reach; j < line.length - reach; j++) {
        const above = Math.max(...line.slice(j - reach, j).map((p) => p.light));
        const below = Math.max(...line.slice(j + 1, j + reach + 1).map((p) => p.light));
        const contrast = Math.min(above, below) - line[j].light;
        if (contrast > best) {
          best = contrast;
          rim = line[j];
        }
      }
      if (rim && best > skin * RIM_CONTRAST) {
        found.push(rim.depth);
        colours.push(rim.colour);
      }
    }
    if (found.length < 6) return [];
    found.sort((a, b) => a - b);
    const middle = found[found.length >> 1];
    if (found.filter((d) => Math.abs(d - middle) <= 0.22).length < 5) return [];
    depths.push(middle);
  }
  const depth = Math.min(0.9, Math.max(0.55, (depths[0] + depths[1]) / 2));
  const average = colours.reduce<Rgb>((sum, c) => [sum[0] + c[0] / colours.length, sum[1] + c[1] / colours.length, sum[2] + c[2] / colours.length], [0, 0, 0]);
  const colour: Rgb = ink ?? [levelled(average[0], levels) * 0.6, levelled(average[1], levels) * 0.6, levelled(average[2], levels) * 0.6];
  const stroke = Math.max(0.8, across * 0.026);
  const [a, b] = eyes;
  const half = Math.min(distance(a.centre, b.centre) * 0.43, a.width);
  const out: FaceShape[] = eyes.map(({ centre, width }): FaceShape => {
    // a rounded rectangle, the shape of most frames
    const points = Array.from({ length: 25 }, (_, i): Point => {
      const angle = (i / 24) * Math.PI * 2;
      const round = (v: number): number => Math.sign(v) * Math.abs(v) ** 0.62;
      return place(centre, round(Math.cos(angle)) * half, round(Math.sin(angle)) * width * depth);
    });
    return { kind: "stroke", points, colour, width: stroke };
  });
  out.push({ kind: "stroke", points: [place(a.centre, half, -a.width * 0.15), place(b.centre, -half, -b.width * 0.15)], colour, width: stroke });
  const ears = at([127, 356]);
  out.push({ kind: "stroke", points: [place(a.centre, -half, -a.width * 0.15), ears[0]], colour, width: stroke });
  out.push({ kind: "stroke", points: [place(b.centre, half, -b.width * 0.15), ears[1]], colour, width: stroke });
  return out;
}

/** A large-eyed anime face on the person's own points: their gaze, their open or closed eyes and mouth, their colouring. */
function animeShapes(source: Pixels, face: Float32Array, style: FaceInk, levels: Levels): FaceShape[] {
  const at = (numbers: readonly number[]): Point[] => facePoints(face, numbers, source.width, source.height);
  const width = distance(at([234])[0], at([454])[0]);
  const line = (k: number): number => Math.max(0.7, width * k);
  const { ink } = style;
  const tone = (from: number, to: number, shape: readonly Point[]): Rgb => regionColour(source, shape, from, to, levels);
  const skin = tone(0.45, 0.9, at(FACE_OVAL));
  const shade = mix(scale(skin, 0.62), [150, 60, 80], 0.25);
  const out: FaceShape[] = [];

  for (const cheek of at(CHEEKS)) out.push({ kind: "glow", centre: cheek, radius: width * 0.13, colour: [255, 104, 116], alpha: 0.22 });

  // the eyes first tell where the brows go: above the larger eyes
  const lift = distance(at([33])[0], at([133])[0]) * 0.1;
  for (const brow of BROWS) {
    const points = at(brow.up).map(([x, y]): Point => [x, y - lift]);
    out.push({ kind: "stroke", points, colour: mix(scale(tone(0, 0.35, [...at(brow.up), ...at(brow.low).reverse()]), 0.7), ink, 0.35), width: line(0.03) });
  }

  for (const eye of EYES) {
    const up = at(eye.up);
    const low = at(eye.low);
    const shape = [...up, ...low.slice(1, -1).reverse()];
    const eyeWidth = distance(up[0], up[up.length - 1]);
    const opening = distance(up[4], low[4]);
    if (opening / Math.max(eyeWidth, 1) <= CLOSED_BELOW) {
      out.push({ kind: "stroke", points: low, colour: ink, width: line(0.03) });
      continue;
    }
    const cx = shape.reduce((s, p) => s + p[0], 0) / shape.length;
    const cy = shape.reduce((s, p) => s + p[1], 0) / shape.length;
    const wide = 1.28;
    const tall = Math.min(2.4, Math.max(1.5, (eyeWidth * wide * 0.56) / Math.max(opening, 1)));
    const grow = (points: Point[]): Point[] => points.map(([x, y]) => [cx + (x - cx) * wide, cy + (y - cy) * tall]);
    const open = grow(shape);
    const looking = pupil(source, shape);
    const radius = Math.min(opening * tall * 0.5, eyeWidth * wide * 0.3);
    const centre: Point = [cx + (looking[0] - cx) * wide, cy + (looking[1] - cy) * 0.6];
    const dark = tone(0, 0.3, shape);
    const iris: Rgb = [Math.min(255, dark[0] * 1.25 + 26), Math.min(255, dark[1] * 1.25 + 18), Math.min(255, dark[2] * 1.25 + 20)];
    // a white with a little of the face in it, so it sits in the face on every skin
    out.push({ kind: "fill", points: open, colour: mix([250, 249, 252], skin, 0.14) });
    out.push({ kind: "circle", centre, radius, colour: scale(iris, 0.55), clip: open });
    out.push({ kind: "circle", centre: [centre[0], centre[1] + radius * 0.2], radius: radius * 0.78, colour: mix(iris, [255, 255, 255], 0.14), clip: open });
    out.push({ kind: "circle", centre, radius: radius * 0.42, colour: scale(ink, 0.6), clip: open });
    out.push({ kind: "circle", centre: [centre[0] - radius * 0.36, centre[1] - radius * 0.38], radius: radius * 0.3, colour: [255, 255, 255], clip: open });
    out.push({ kind: "circle", centre: [centre[0] + radius * 0.36, centre[1] + radius * 0.36], radius: radius * 0.14, colour: [255, 255, 255], clip: open });
    // the upper lash is heavy and runs a little past the outer corner (the first point)
    const lid = grow(up);
    const flick: Point = [lid[0][0] + (lid[0][0] - lid[1][0]) * 0.7, lid[0][1] - eyeWidth * 0.07];
    out.push({ kind: "stroke", points: [flick, ...lid], colour: ink, width: line(0.036) });
    out.push({ kind: "stroke", points: grow(low).slice(2, 7), colour: mix(ink, skin, 0.45), width: line(0.01) });
  }

  out.push(...glasses(source, face, levels));

  // the nose is only a small shadow under its tip
  const tip = at([2])[0];
  out.push({ kind: "stroke", points: [[tip[0] - width * 0.022, tip[1] - width * 0.004], tip, [tip[0] + width * 0.018, tip[1] - width * 0.012]], colour: shade, width: line(0.012) });

  const innerTop = at(INNER_TOP);
  const innerBottom = at(INNER_BOTTOM);
  const lips = tone(0.25, 0.8, at(LIPS));
  const mouth = mix(scale(lips, 0.6), [120, 36, 52], 0.5);
  const open = distance(at([13])[0], at([14])[0]) > distance(at([78])[0], at([308])[0]) * 0.08;
  if (open) {
    const inner = [...innerTop, ...innerBottom.slice(1, -1).reverse()];
    out.push({ kind: "fill", points: inner, colour: mouth });
    const bright = tone(0.75, 1, inner);
    if (lum(bright) > lum(skin) * 0.9) {
      const half = innerTop.map((p, i): Point => [p[0] * 0.55 + innerBottom[i][0] * 0.45, p[1] * 0.55 + innerBottom[i][1] * 0.45]);
      out.push({ kind: "fill", points: [...innerTop, ...half.slice(1, -1).reverse()], colour: [252, 250, 248] });
    }
    out.push({ kind: "stroke", points: innerTop, colour: ink, width: line(0.012) });
    out.push({ kind: "stroke", points: innerBottom, colour: mix(ink, lips, 0.35), width: line(0.01) });
  } else {
    out.push({ kind: "stroke", points: innerTop.slice(1, -1), colour: mix(ink, lips, 0.3), width: line(0.016) });
    out.push({ kind: "stroke", points: at(LIP_BOTTOM).slice(3, 8), colour: mix(skin, shade, 0.5), width: line(0.008) });
  }
  return out;
}
