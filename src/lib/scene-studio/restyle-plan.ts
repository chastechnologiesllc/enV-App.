/**
 * Redrawing a photo or a video clip as a drawing, on the device (the `restyle` field of a beat, a media entry or the sequence).
 *
 * No AI model and nothing to download: every pixel is worked out from its neighbours in two small passes.
 *   1. Smoothing. A Kuwahara filter: round each pixel, look at four windows that touch it, and take the average of the
 *      calmest one. Flat areas stay flat, edges stay sharp, and the picture looks painted instead of blurred.
 *   2. The style. Steps of light (cartoon, flat, comic), graphite shading with hatching (pencil), solid ink (ink), or nothing
 *      but lines (line). Outlines are found with a Sobel filter on the smoothed light, so they follow the real shapes. Paper
 *      grain and the hand-drawn wobble (redrawn on twos) come last.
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

interface Recipe {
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
  cartoon: { tone: "colour", bands: 4, saturation: 1.3, lines: 0.6, lineWeight: D.cartoon.lineWeight, lineColour: "#141414", detail: 0.5, hatch: 0, halftone: 0, paper: D.cartoon.paper, wobble: D.cartoon.wobble },
  flat: { tone: "colour", bands: 3, saturation: 1.15, lines: 0.35, lineWeight: D.flat.lineWeight, lineColour: "#1a1a1a", detail: 0.3, hatch: 0, halftone: 0, paper: D.flat.paper, wobble: D.flat.wobble },
  pencil: { tone: "graphite", bands: 5, saturation: 1, lines: 0.5, lineWeight: D.pencil.lineWeight, lineColour: "#3a3a3a", detail: 0.5, hatch: 0.7, halftone: 0, paper: D.pencil.paper, wobble: D.pencil.wobble },
  ink: { tone: "ink", bands: 0, saturation: 1, lines: 0.7, lineWeight: D.ink.lineWeight, lineColour: "#080808", detail: 0.5, hatch: 1, halftone: 0, paper: D.ink.paper, wobble: D.ink.wobble },
  line: { tone: "none", bands: 0, saturation: 1, lines: 0.8, lineWeight: D.line.lineWeight, lineColour: "#111111", detail: 0.5, hatch: 0, halftone: 0, paper: "white", wobble: D.line.wobble },
  comic: { tone: "colour", bands: 4, saturation: 1.35, lines: 0.7, lineWeight: 4, lineColour: "#101010", detail: 0.5, hatch: 0, halftone: 0.8, paper: "none", wobble: 0 },
};

export interface RestylePlan {
  style: Exclude<RestyleName, "none">;
  tone: Tone;
  /** Kuwahara window size in pixels: 0 = none, up to `MAX_SMOOTH_RADIUS`. */
  smoothRadius: number;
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

  const ground = paper === "none" ? "#ffffff" : PAPER_COLOURS[paper];
  const lowEdge = 0.22 + (0.03 - 0.22) * lines;
  return {
    style: restyle.style,
    tone: recipe.tone,
    smoothRadius,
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
    wobble: { amplitudePx: wobble * WOBBLE_MAX_PX * scale, wavelengthPx: WOBBLE_WAVELENGTH_PX * scale, onTwos: wobble > 0 },
    notes,
  };
}

/** What the shaders (and the plain-array version) read for one picture and one frame. */
export interface RestyleUniforms {
  size: [number, number];
  radius: number;
  tone: number;
  bands: number;
  saturation: number;
  /** Strength, lowest and highest edge size that counts, and the distance in pixels the edge filter looks. */
  edge: [number, number, number, number];
  lineColour: [number, number, number];
  hatch: number;
  /** Spacing in pixels, stroke width in pixels, angle in radians, and the tone below which strokes cross. */
  hatchParams: [number, number, number, number];
  halftone: [number, number];
  paperColour: [number, number, number];
  grain: number;
  /** Most it moves a pixel, and the size of one ripple, both in pixels. */
  wobble: [number, number];
  phase: [number, number];
  ink: number;
}

/** The uniforms for one frame. The wobble depends only on the scene seed and the frame number, never the clock, so a scrub or an export repeats exactly. */
export function restyleUniforms(plan: RestylePlan, size: { width: number; height: number }, frameNumber: number, sceneSeed: number): RestyleUniforms {
  return {
    size: [size.width, size.height],
    radius: plan.smoothRadius,
    tone: TONE_CODES[plan.tone],
    bands: plan.bands,
    saturation: plan.saturation,
    edge: [plan.edge.amount, plan.edge.low, plan.edge.high, plan.edge.stepPx],
    lineColour: hexToRgb(plan.edge.colour),
    hatch: plan.hatch.strength,
    hatchParams: [plan.hatch.spacingPx, plan.hatch.widthPx, (plan.hatch.angleDeg * Math.PI) / 180, plan.hatch.crossBelow],
    halftone: [plan.halftone.strength, plan.halftone.spacingPx],
    paperColour: hexToRgb(plan.paperColour),
    grain: plan.paperGrain,
    wobble: [plan.wobble.amplitudePx, plan.wobble.wavelengthPx],
    phase: wobblePhase(sceneSeed, frameNumber, plan.wobble.onTwos),
    ink: plan.inkLevel,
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
