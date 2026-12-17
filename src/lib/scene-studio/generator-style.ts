/**
 * How a generator's picture is made for a scene's look: its pixel size, the colour of its lines, how thick they are and
 * whether they wobble. Pure, so the browser, the tests and the native apps all choose the same things; the canvas
 * itself is only touched by the renderer (babylon-builders.ts) through `drawOps`.
 */
import type { DrawOp, DrawStyle } from "./generator-draw.ts";
import { DEFAULT_GENERATOR_SIZE, drawGenerator, generatorCanvasSize } from "./generators.ts";
import { LOOK_PRESET_DEFAULTS } from "./constants.ts";
import { REFERENCE_HEIGHT, wobbleSeed } from "./look-plan.ts";
import type { LookPlan } from "./look-plan.ts";
import type { ParamValue, Quality } from "./types.ts";

/** How sharp a generator's picture is, in pixels for each metre it covers in the world. */
export const GENERATOR_PIXELS_PER_METRE: Record<Quality, number> = { low: 80, medium: 120, high: 180 };

export interface GeneratorRenderInput {
  look: LookPlan;
  /** The object's own colour: it overrides the automatic light-or-dark ink. */
  objectColour?: string;
  /** The object's width and height in metres (missing = the default sheet). */
  size?: readonly number[];
  quality: Quality;
  /** The height of the whole picture being drawn, in pixels (the look's line weight is written for that). */
  frameHeight: number;
  sceneSeed: number;
  time: number;
  fps: number;
}

export interface GeneratorRender {
  ops: DrawOp[];
  notes: string[];
  style: DrawStyle;
  /** Size in pixels of the generator's own picture. */
  width: number;
  height: number;
}

/** The pixel size of an object's generator picture. */
export function generatorPixelSize(size: readonly number[] | undefined, quality: Quality): { width: number; height: number } {
  const [w, h] = [size?.[0] ?? DEFAULT_GENERATOR_SIZE[0], size?.[1] ?? DEFAULT_GENERATOR_SIZE[1]];
  return generatorCanvasSize([w, h], GENERATOR_PIXELS_PER_METRE[quality]);
}

/** How much thicker an inked picture's lines are drawn than the look's weight says, so the ink look's default weight comes out about 1 % of the picture's height. */
function inkBoost(height: number, toCanvas: number, frameHeight: number): number {
  const defaultPx = Math.max(1, LOOK_PRESET_DEFAULTS.ink.lineWeight * (Math.max(1, frameHeight) / REFERENCE_HEIGHT)) * toCanvas;
  return Math.max(1, (height * 0.011) / defaultPx);
}

/** The instructions and style for one generator object at one moment. */
export function renderGenerator(name: string, params: Record<string, ParamValue>, input: GeneratorRenderInput): GeneratorRender {
  const { look } = input;
  const { width, height } = generatorPixelSize(input.size, input.quality);
  const toCanvas = height / Math.max(1, input.frameHeight); // frame pixels to this picture's pixels
  const frame = Math.round(input.time * input.fps);
  const amplitude = look.wobble.amplitudePx * toCanvas;
  const style: DrawStyle = {
    outlineOnly: look.dimension === "1d" || look.preset === "line",
    wobble: amplitude > 0 ? { seed: wobbleSeed(input.sceneSeed, frame, look.wobble.onTwos), amplitudePx: amplitude, wavelengthPx: Math.max(8, look.wobble.wavelengthPx * toCanvas) } : null,
  };
  const out = drawGenerator(name, params, {
    width,
    height,
    time: input.time,
    seed: input.sceneSeed,
    ink: input.objectColour ?? look.lines.colour,
    // The ink look keeps only what is nearly black (look-shader.ts) and a hairline gets averaged to grey on its way to the screen, so
    // an inked picture draws its lines about 1 % of its height thick at the ink look's own weight, or the outlines vanish. The boost
    // is one multiplier, so a lighter or heavier `lineWeight` still draws a thinner or thicker line (a flat floor would hide it).
    line: Math.max(1, look.lines.widthPx * toCanvas * (look.tone === "ink" ? inkBoost(height, toCanvas, input.frameHeight) : 1)),
    outlineOnly: style.outlineOnly,
  });
  return { ops: out.ops, notes: out.notes, style, width, height };
}
