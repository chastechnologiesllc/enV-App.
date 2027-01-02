/**
 * Redrawing a photo or a video clip as a drawing, on the device (the `restyle` field of a beat, a media entry or the sequence).
 *
 * The drawing uses no picture-making AI: every pixel is worked out from its neighbours in a few small passes.
 *   1. Tone. Haze and dimness are corrected with one black point, white point and gamma for the whole clip; pale air over
 *      a washed-out place is then cleared, so faded areas come back.
 *   2. Painting. On a half-size copy, which way the edges run (the flow) is worked out, and a painterly filter stretched
 *      along it (anisotropic Kuwahara) turns skin, walls and busy cloth into even paint while edges stay. For the drawn
 *      looks the paint is then laid flat between the lines and given hard shadows and glints, as a cel is painted.
 *   3. Lines. The difference of two blurs taken across each edge and gathered along it, which gives clean running strokes.
 *   4. The style. Steps of light (cartoon, flat, comic), two-tone shading (anime), paint (watercolour, oil), big dots (pop
 *      art), blocks (pixel), glow (neon), chalk, graphite (pencil), solid ink, or nothing but lines. Where the detectors have
 *      found people (swap-guide.ts), the background is calmer and faces are shaded gently; then face-art.ts draws the faces.
 *      Burned-in captions are kept readable. Paper grain and the hand-drawn wobble (redrawn on twos) come last.
 *
 * This file is the plan: plain numbers for one style at one picture size (pure, tested, the same on every platform). The
 * GPU shader is in restyle-shader.ts; restyle-cpu.ts does the same arithmetic on plain arrays, for tests and for phones
 * without WebGL. The step-of-light, hatching, paper and wobble arithmetic is the one the scene's own pencil, ink and cartoon
 * looks use (look-shader.ts), so a restyled photo and a drawn 3D scene sit together.
 */
import { LOOK_PRESET_DEFAULTS } from "./constants.ts";
import { PAPER_COLOURS, PAPER_GRAIN, REFERENCE_HEIGHT, WOBBLE_MAX_PX, WOBBLE_WAVELENGTH_PX, lineColourFor, wobblePhase } from "./look-plan.ts";
import type { Tone } from "./look-plan.ts";
import { TONE_CODES } from "./look-shader.ts";
import type { RestyleName, SceneRestyle } from "./media-types.ts";
import { RESTYLE_NAMES } from "./media-types.ts";
import { hexToRgb } from "./render-look.ts";
import type { Quality } from "./types.ts";

export type PaperName = NonNullable<SceneRestyle["paper"]>;

/** Largest smoothing radius, in pixels (the shader's loops are this long). */
export const MAX_SMOOTH_RADIUS = 3;
/** The light a pixel needs, relative to the paper, to stay paper in the ink style. */
export const INK_LEVEL = 0.42;
/** The long side of the picture the line finder (line-model.ts) reads, by quality setting. */
export const LINE_SIDE: Record<Quality, number> = { low: 480, medium: 640, high: 768 };
/** In a clip: how much of a new frame gets into a patch that has not moved, and the change (0..1) that counts as movement. */
export const STEADY_NEW = 0.35;
export const STEADY_MOVES: [number, number] = [0.018, 0.055];
/** The longest gap between two frames of a clip, in seconds, over which the earlier one still steadies the later. */
export const STEADY_GAP = 0.1;
/** How sure the line finder must be before a line starts to show, and where it is at full strength. */
export const LINE_EDGES: [number, number] = [0.6, 0.86];
/**
 * Faint detail brought up before anything is drawn: a blurred or hazy face still holds its eyes, nose and mouth, only softly.
 * How much the soft differences are enlarged.
 */
export const FAINT_BOOST = 1.15;
/** How far apart in light two places may be and still count as one surface, which faint detail is measured within. */
export const FAINT_ALIKE = 0.09;
/** How sure the line finder must be of an edge before colour is kept from flowing over it, and where nothing flows over. */
export const WALL_EDGES: [number, number] = [0.5, 0.8];
/** Laying colour flat: the gaps (in pixels of the smaller copy) of each pass, for the flat colour and then for its surroundings. */
export const FLAT_GAPS: Record<Quality, { base: number[]; region: number[] }> = {
  low: { base: [1, 3], region: [6, 14] },
  medium: { base: [1, 2, 4], region: [4, 8, 16] },
  high: { base: [1, 2, 4], region: [4, 8, 16] },
};
/** How different (0..1, all three colours together) two colours may be and still be laid as one flat colour. */
export const FLAT_REACH = { base: 0.13, region: 0.16 };

/** How a look is finished: what makes people and places read as drawn in that look, not as a filtered photograph. */
export interface Finish {
  /** How flat the colour is laid between the lines, 0..1.2 (0 = left as painted). */
  flat: number;
  /** Hard shadows where the light dips, 0..1, and what they multiply the colour by. */
  shade: number;
  tint: [number, number, number];
  /** Glints where the light catches, 0..1. */
  glint: number;
  /** A heavier line (in the neon look, a glow) round the figures, 0..1. */
  outline: number;
  /** Washed-out, bright background is given a sky's colour, 0..1. */
  sky: number;
}

const PLAIN: Finish = { flat: 0, shade: 0, tint: [1, 1, 1], glint: 0, outline: 0, sky: 0 };
const FINISH: Record<Exclude<RestyleName, "none">, Finish> = {
  cartoon: { flat: 1, shade: 0.8, tint: [0.76, 0.69, 0.8], glint: 0.22, outline: 1, sky: 0.55 },
  anime: { flat: 1, shade: 1, tint: [0.74, 0.68, 0.92], glint: 0.3, outline: 0.55, sky: 0.9 },
  flat: { ...PLAIN, flat: 1.2, sky: 0.45 },
  comic: { flat: 0.85, shade: 1, tint: [0.56, 0.5, 0.64], glint: 0, outline: 1, sky: 0 },
  watercolour: { flat: 0.6, shade: 0.4, tint: [0.82, 0.8, 0.92], glint: 0, outline: 0, sky: 0.45 },
  oil: PLAIN,
  popart: { ...PLAIN, flat: 0.9, outline: 0.9 },
  pixel: { flat: 0.7, shade: 0.6, tint: [0.72, 0.66, 0.86], glint: 0.2, outline: 0, sky: 0.5 },
  neon: { ...PLAIN, flat: 0.6, outline: 1 },
  chalk: { ...PLAIN, flat: 0.5, outline: 0.8 },
  pencil: { flat: 0.6, shade: 0.5, tint: [0.76, 0.76, 0.76], glint: 0, outline: 0.7, sky: 0 },
  ink: { flat: 0.5, shade: 0.4, tint: [0.72, 0.72, 0.72], glint: 0, outline: 0.8, sky: 0 },
  line: { ...PLAIN, outline: 0.8 },
};

/** The way the colours are put down, on top of `tone`. The numbers are what the style shader reads. */
export const ART_CODES = { classic: 0, anime: 1, watercolour: 2, oil: 3, popart: 4, pixel: 5, neon: 6, chalk: 7 } as const;
export type ArtName = keyof typeof ART_CODES;
/** How faces are drawn over the finished picture (face-art.ts), or not at all. */
export type FaceLook = "colour" | "anime" | "mono" | "none";

interface Recipe {
  art?: ArtName;
  face: FaceLook;
  tone: Tone;
  /** Steps of light (0 = smooth). */
  bands: number;
  saturation: number;
  /** 0..1 */
  lines: number;
  /** Pixels at a frame height of 1080. */
  lineWeight: number;
  lineColour: string;
  detail: number;
  /** Hatching strength, 0..1 (graphite only). */
  hatch: number;
  /** Printed dots in the shadows, 0..1. */
  halftone: number;
  paper: PaperName;
  wobble: number;
}

const D = LOOK_PRESET_DEFAULTS;

/** Design choices (not measurements) in the same spirit as the scene's looks: the line weight, paper and wobble come from them. */
const RECIPES: Record<Exclude<RestyleName, "none">, Recipe> = {
  cartoon: { face: "colour", tone: "colour", bands: 6, saturation: 1.3, lines: 0.6, lineWeight: D.cartoon.lineWeight, lineColour: "#141414", detail: 0.5, hatch: 0, halftone: 0, paper: D.cartoon.paper, wobble: D.cartoon.wobble },
  anime: { art: "anime", face: "anime", tone: "colour", bands: 3, saturation: 1.45, lines: 0.6, lineWeight: 3, lineColour: "#2b1b24", detail: 0.3, hatch: 0, halftone: 0, paper: "none", wobble: 0 },
  flat: { face: "colour", tone: "colour", bands: 4, saturation: 1.15, lines: 0.15, lineWeight: D.flat.lineWeight, lineColour: "#1a1a1a", detail: 0.3, hatch: 0, halftone: 0, paper: D.flat.paper, wobble: D.flat.wobble },
  comic: { face: "colour", tone: "colour", bands: 5, saturation: 1.35, lines: 0.7, lineWeight: 4, lineColour: "#101010", detail: 0.5, hatch: 0, halftone: 0.8, paper: "none", wobble: 0 },
  watercolour: { art: "watercolour", face: "colour", tone: "colour", bands: 7, saturation: 1.2, lines: 0.4, lineWeight: 3, lineColour: "#4b3a36", detail: 0.5, hatch: 0, halftone: 0, paper: "white", wobble: 0.3 },
  oil: { art: "oil", face: "none", tone: "colour", bands: 0, saturation: 1.3, lines: 0, lineWeight: 2, lineColour: "#2a1c14", detail: 0.2, hatch: 0, halftone: 0, paper: "none", wobble: 0 },
  popart: { art: "popart", face: "colour", tone: "colour", bands: 3, saturation: 1.9, lines: 0.75, lineWeight: 5, lineColour: "#0b0b0b", detail: 0.3, hatch: 0, halftone: 0.85, paper: "none", wobble: 0 },
  pixel: { art: "pixel", face: "colour", tone: "colour", bands: 7, saturation: 1.25, lines: 0.55, lineWeight: 2, lineColour: "#121016", detail: 0.35, hatch: 0, halftone: 0, paper: "none", wobble: 0 },
  neon: { art: "neon", face: "mono", tone: "colour", bands: 0, saturation: 2, lines: 0.8, lineWeight: 3, lineColour: "#eafcff", detail: 0.35, hatch: 0, halftone: 0, paper: "none", wobble: 0 },
  chalk: { art: "chalk", face: "mono", tone: "colour", bands: 0, saturation: 1, lines: 0.75, lineWeight: 3, lineColour: "#f3f3ec", detail: 0.45, hatch: 0.7, halftone: 0, paper: "none", wobble: 0.2 },
  pencil: { face: "mono", tone: "graphite", bands: 5, saturation: 1, lines: 0.5, lineWeight: D.pencil.lineWeight, lineColour: "#3a3a3a", detail: 0.5, hatch: 0.7, halftone: 0, paper: D.pencil.paper, wobble: D.pencil.wobble },
  ink: { face: "mono", tone: "ink", bands: 0, saturation: 1, lines: 0.7, lineWeight: D.ink.lineWeight, lineColour: "#080808", detail: 0.5, hatch: 1, halftone: 0, paper: D.ink.paper, wobble: D.ink.wobble },
  line: { face: "mono", tone: "none", bands: 0, saturation: 1, lines: 0.8, lineWeight: D.line.lineWeight, lineColour: "#111111", detail: 0.5, hatch: 0, halftone: 0, paper: "white", wobble: D.line.wobble },
};
/** The dark ground of the looks that draw light on dark. */
const GROUNDS: Partial<Record<ArtName, string>> = { neon: "#07060f", chalk: "#2b4a3d" };

export interface RestylePlan {
  style: Exclude<RestyleName, "none">;
  tone: Tone;
  art: ArtName;
  face: FaceLook;
  /** Smoothing window size in pixels: 0 = none, up to `MAX_SMOOTH_RADIUS`. */
  smoothRadius: number;
  /** How many times the edge-keeping blur is run (oil paint runs its own filter once). */
  passes: number;
  bands: number;
  saturation: number;
  edge: { amount: number; low: number; high: number; stepPx: number; colour: string };
  hatch: { strength: number; spacingPx: number; widthPx: number; angleDeg: number; crossBelow: number };
  halftone: { strength: number; spacingPx: number };
  /** The paper colour (white when the style has no paper) and how rough it is. */
  paperColour: string;
  paperGrain: number;
  inkLevel: number;
  wobble: { amplitudePx: number; wavelengthPx: number; onTwos: boolean };
  /** The long side the line finder reads this picture at; 0 for a look with neither lines nor flat colour. */
  lineSide: number;
  finish: Finish;
  /** The gaps of the passes that lay colour flat; empty for a look that leaves the paint as it is. */
  flatGaps: { base: number[]; region: number[] };
  /** Plain-words things the person should know (a style that is lighter on a slow setting). */
  notes: string[];
}

const clamp = (v: number, lo: number, hi: number): number => (Number.isNaN(v) ? lo : Math.min(hi, Math.max(lo, v)));
const finite = (v: number | undefined, fallback: number): number => (typeof v === "number" && Number.isFinite(v) ? v : fallback);

/** The smoothing radius a quality setting allows (the lightest on a slow setting). */
export const SMOOTH_CAP: Record<Quality, number> = { low: 1, medium: 2, high: MAX_SMOOTH_RADIUS };

/** The style of a restyle once its tunes are applied, or undefined when it draws nothing (`none`, or no restyle at all). */
export const isRestyled = (r: SceneRestyle | undefined): r is SceneRestyle => r !== undefined && r.style !== "none" && (RESTYLE_NAMES as readonly string[]).includes(r.style);

/**
 * The numbers for one restyle on a picture of `size` pixels. `size` is the decoded picture itself, so a line is the same
 * fraction of the picture whatever the frame. `quality` low leaves out the two heaviest parts (hatching and printed dots)
 * and uses a smaller smoothing window.
 */
export function planRestyle(restyle: SceneRestyle & { style: Exclude<RestyleName, "none"> }, size: { width: number; height: number }, quality: Quality = "medium"): RestylePlan {
  const recipe = RECIPES[restyle.style];
  const scale = Math.max(1, size.height) / REFERENCE_HEIGHT;
  const lines = clamp(finite(restyle.lines, recipe.lines), 0, 1);
  const detail = clamp(finite(restyle.detail, recipe.detail), 0, 1);
  const wobble = clamp(finite(restyle.wobble, recipe.wobble), 0, 1);
  const paper: PaperName = restyle.paper ?? recipe.paper;
  const notes: string[] = [];

  // a picture of 720 lines at detail 0.5 smooths over 2 pixels; bigger pictures look through a wider window
  const radiusScale = clamp(Math.max(1, size.height) / 720, 0.5, 1.5);
  let smoothRadius = clamp(Math.round((1 - detail) * 4 * radiusScale), 0, MAX_SMOOTH_RADIUS);
  const cap = SMOOTH_CAP[quality];
  if (smoothRadius > cap) smoothRadius = cap;

  let hatch = recipe.hatch;
  let halftone = recipe.halftone;
  if (quality === "low") {
    if (hatch > 0) notes.push("Low quality leaves out the shading strokes to keep the picture quick.");
    if (halftone > 0) notes.push("Low quality leaves out the printed dots to keep the picture quick.");
    hatch = 0;
    halftone = 0;
  }

  const art = recipe.art ?? "classic";
  const finish = FINISH[restyle.style];
  const ground = GROUNDS[art] ?? (paper === "none" ? "#ffffff" : PAPER_COLOURS[paper]);
  const lowEdge = 0.22 + (0.03 - 0.22) * lines;
  return {
    style: restyle.style,
    tone: recipe.tone,
    art,
    face: recipe.face,
    smoothRadius,
    passes: smoothRadius === 0 ? 0 : quality === "low" || art === "oil" ? 1 : 2,
    bands: recipe.bands,
    saturation: recipe.saturation,
    edge: {
      amount: clamp(lines * 2, 0, 1),
      low: lowEdge,
      high: lowEdge + 0.05 + lowEdge * 0.5,
      stepPx: Math.max(1, recipe.lineWeight * scale * 0.5),
      colour: lineColourFor(recipe.lineColour, ground),
    },
    hatch: { strength: hatch, spacingPx: Math.max(4, 9 * scale), widthPx: Math.max(1, 1.3 * scale), angleDeg: 45, crossBelow: 0.35 },
    halftone: { strength: halftone, spacingPx: Math.max(4, 7 * scale) },
    paperColour: ground,
    paperGrain: paper === "none" ? 0 : PAPER_GRAIN[paper],
    inkLevel: INK_LEVEL,
    lineSide: lines > 0 || finish.flat > 0 ? LINE_SIDE[quality] : 0,
    finish,
    flatGaps: finish.flat > 0 ? FLAT_GAPS[quality] : { base: [], region: [] },
    wobble: { amplitudePx: wobble * WOBBLE_MAX_PX * scale, wavelengthPx: WOBBLE_WAVELENGTH_PX * scale, onTwos: wobble > 0 },
    notes,
  };
}

/** What the shaders (and the plain-array version) read for one picture and one frame. */
export interface RestyleUniforms {
  size: [number, number];
  radius: number;
  tone: number;
  art: number;
  bands: number;
  saturation: number;
  passes: number;
  /** Width in pixels of the finer of the two blurs the lines come from. */
  sigma: number;
  /** Picture height / 720: the size of strokes, dots and blocks. */
  scale: number;
  /** Black point, white point and gamma. */
  levels: [number, number, number];
  /** How far round a pixel a face's fine dark detail is looked for (0 = no faces). */
  ring: number;
  /** Strength, lowest and highest edge size that counts, and the distance in pixels the lines are thickened by. */
  edge: [number, number, number, number];
  lineColour: [number, number, number];
  hatch: number;
  halftone: [number, number];
  paperColour: [number, number, number];
  grain: number;
  /** Most it moves a pixel, and the size of one ripple, both in pixels. */
  wobble: [number, number];
  phase: [number, number];
  ink: number;
  lineSide: number;
  /** The colour of washed-out air (after the levels) and how much of it to clear. */
  air: [number, number, number];
  haze: number;
  finish: Finish;
  flatGaps: { base: number[]; region: number[] };
}

/** What the detectors saw in this picture, when they ran. */
export interface Seen {
  levels?: { lo: number; hi: number; gamma: number };
  haze?: { amount: number; air: [number, number, number] };
  /** The width of the widest face, in pixels of the picture. */
  faceWidth?: number;
}

/** The uniforms for one frame. The wobble depends only on the scene seed and the frame number, never the clock, so a scrub or an export repeats exactly. */
export function restyleUniforms(plan: RestylePlan, size: { width: number; height: number }, frameNumber: number, sceneSeed: number, seen: Seen = {}): RestyleUniforms {
  const scale = Math.max(1, size.height) / 720;
  return {
    size: [size.width, size.height],
    radius: plan.smoothRadius,
    tone: TONE_CODES[plan.tone],
    art: ART_CODES[plan.art],
    bands: plan.bands,
    saturation: plan.saturation,
    passes: plan.passes,
    sigma: clamp(0.4 + plan.edge.stepPx * 0.75, 0.9, 2.4),
    scale,
    levels: seen.levels ? [seen.levels.lo, seen.levels.hi, seen.levels.gamma] : [0, 1, 1],
    ring: seen.faceWidth ? clamp(seen.faceWidth * 0.06, 2, 24) : 0,
    edge: [plan.edge.amount, plan.edge.low, plan.edge.high, plan.edge.stepPx],
    lineColour: hexToRgb(plan.edge.colour),
    hatch: plan.hatch.strength,
    halftone: [plan.halftone.strength, plan.halftone.spacingPx],
    paperColour: hexToRgb(plan.paperColour),
    grain: plan.paperGrain,
    wobble: [plan.wobble.amplitudePx, plan.wobble.wavelengthPx],
    phase: wobblePhase(sceneSeed, frameNumber, plan.wobble.onTwos),
    ink: plan.inkLevel,
    lineSide: plan.lineSide,
    air: seen.haze?.air ?? [1, 1, 1],
    haze: seen.haze?.amount ?? 0,
    finish: plan.finish,
    flatGaps: plan.flatGaps,
  };
}

/** A short text for a restyle's own words, to tell two restyles of the same file apart. */
export const restyleSpec = (r: SceneRestyle): string => `${r.style}:${r.lines ?? ""}:${r.detail ?? ""}:${r.wobble ?? ""}:${r.paper ?? ""}`;

/** The name under which the loader keeps the redrawn copy of `file` (the file's own name keeps the untouched one). */
export const restyleKey = (file: string, r: SceneRestyle): string => `${file}\u0001${restyleSpec(r)}`;

/**
 * Which restyle a beat uses: the beat's own, else its media entry's, else the sequence's. `{ "style": "none" }` at any level
 * is an answer (it switches a lower level's default off). Undefined means the picture is shown as it is.
 */
export function pickRestyle(beat: SceneRestyle | undefined, media: SceneRestyle | undefined, sequence: SceneRestyle | undefined): SceneRestyle | undefined {
  const chosen = beat ?? media ?? sequence;
  return isRestyled(chosen) ? chosen : undefined;
}

/**
 * Whether the redrawn picture of a frame needs drawing again. A still picture without wobble is drawn once; with wobble it is
 * drawn again for each new hand-made drawing (every second frame with `onTwos`); a clip frame is drawn for each new frame of the clip.
 */
export function restyleStamp(plan: RestylePlan, sourceVersion: string | number, frameNumber: number, sceneSeed: number): string {
  const drawing = plan.wobble.amplitudePx > 0 ? wobblePhase(sceneSeed, frameNumber, plan.wobble.onTwos).join(",") : "";
  return `${sourceVersion}|${plan.style}|${plan.smoothRadius}|${drawing}`;
}

/** The longest side the painting passes work on: half the picture, and never more than this. */
export const WORK_SIDE = 640;

/** The size of the smaller copy the painting is worked out on. */
export function workSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(0.5, WORK_SIDE / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** How much local contrast each way of painting gets back. */
const PUNCH: Record<ArtName, number> = { classic: 0.8, anime: 0.6, watercolour: 0.5, oil: 0.6, popart: 0.8, pixel: 0.6, neon: 0.6, chalk: 0.8 };

/** What the painting and line passes need beyond the look's own numbers; the same for the GPU and the plain-code version. */
export function paintNumbers(u: RestyleUniforms): { painted: boolean; radii: number[]; punch: number; keep: number; lineSigma: number; strokes: boolean; brush: number; seed: [number, number] } {
  const art = (Object.keys(ART_CODES) as ArtName[]).find((name) => ART_CODES[name] === u.art) ?? "classic";
  const graphite = u.tone === TONE_CODES.graphite;
  const ink = u.tone === TONE_CODES.ink;
  // the reach of the painting ellipse, in pixels of the smaller copy: oil paint is broader
  const reach = u.radius + (art === "oil" ? 2.5 : 1.5);
  const painted = u.radius >= 0.5;
  return {
    painted,
    // one painting pass after another: a broad first one, then a finer one that tidies it
    radii: painted ? Array.from({ length: Math.max(1, u.passes) }, (_, i) => reach * (i ? 0.85 : 1.2)) : [],
    punch: ink ? 1.4 : graphite ? 0.9 : PUNCH[art],
    // how much of the untouched picture comes back on fine strokes: less where colour is laid flat, or its noise returns with it
    keep: u.finish.flat > 0 ? 0.55 : 0.85,
    lineSigma: Math.max(0.7, u.sigma * 0.6),
    // oil paint gets brush strokes: the same strokes as a pencil's, several times as broad
    strokes: art === "oil" || (u.hatch > 0 && (graphite || ink || art === "chalk")),
    brush: art === "oil" ? 3.5 : 1,
    // a hand-made drawing that wobbles gets its strokes anew with each drawing; without wobble they stay where they were put,
    // or a clip would seethe
    seed: u.wobble[0] > 0 ? u.phase : [0, 0],
  };
}
