/**
 * 2D drawing for Scene Studio: background, 2D layers, captions, and putting the 3D picture between them.
 * It draws on any object shaped like a canvas 2D context, so it runs in the browser (the preview and the video
 * export use the very same function) and in Node tests with a recording stand-in.
 *
 * Layer rules (2D convention: pixels, origin top-left, +y down, clockwise degrees):
 *  - `position` is where the layer's anchor point sits on the picture; scale and rotation turn around that point.
 *  - The box is `size` wide and high; `anchor` is a 0..1 point inside it (default the centre).
 *  - solid: fills the whole picture and ignores position, size, anchor, scale and rotation.
 *  - text: centred lines of `fontSize` px. With `size[0]` above 0 the text wraps to that width; otherwise only
 *    explicit line breaks apply. The box is the measured text. `strokeWidth` is the visible outline width.
 *  - image: drawn to fit inside the box without stretching (centred).
 *  - svg: the layer's SVG drawing, fitted inside the box without stretching (centred) and cut off at its own viewBox.
 *  - Fonts are family groups, not exact files, so letter shapes differ a little between devices:
 *    sans, serif, display (heavy, for headlines) and mono.
 */
import { visemeForMouth } from "./lip-sync.ts";
import { captionAt } from "./captions.ts";
import type { CaptionDraw, CaptionGroup, CaptionOptions } from "./captions.ts";
import { wrapWords } from "./captions.ts";
import type { LayerState } from "./frame-state.ts";
import { restyleKey } from "./restyle-plan.ts";
import { depthViewKey } from "./depth-plan.ts";
import type { MediaDraw } from "./sequence-plan.ts";
import { drawSvg } from "./svg-draw.ts";
import type { SvgCtx } from "./svg-draw.ts";
import { parseSvg, parseSvgCached } from "./svg-subset.ts";
import { characterPicture, FEET, UNITS_PER_CM } from "./character-kit/index.ts";
import type { CaptionSettings, Scene } from "./types.ts";

type SvgCtxMembers = keyof SvgCtx;
type Ctx2DMembers =
  | "save" | "restore" | "translate" | "rotate" | "scale"
  | "fillStyle" | "strokeStyle" | "lineWidth" | "globalAlpha" | "font" | "textAlign" | "textBaseline" | "lineJoin" | "miterLimit"
  | "fillRect" | "strokeRect" | "beginPath" | "ellipse" | "fill" | "stroke" | "fillText" | "strokeText" | "drawImage" | "measureText"
  | SvgCtxMembers;
/** The part of CanvasRenderingContext2D this file uses. */
export type Ctx2D = Pick<CanvasRenderingContext2D, Ctx2DMembers>;

/** Anything drawImage accepts that also knows its size (a loaded picture, a canvas). */
export interface Drawable {
  width: number;
  height: number;
}

const FONT_STACKS: Record<string, { family: string; weight: string }> = {
  sans: { family: 'system-ui, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif', weight: "700" },
  serif: { family: 'Georgia, Cambria, "Times New Roman", serif', weight: "700" },
  display: { family: 'Impact, "Arial Black", "Helvetica Neue", Arial, sans-serif', weight: "900" },
  mono: { family: 'ui-monospace, Menlo, Consolas, "Courier New", monospace', weight: "400" },
};

export const cssFont = (font: string, sizePx: number): string => {
  const f = FONT_STACKS[font] ?? FONT_STACKS.sans;
  return `${f.weight} ${sizePx}px ${f.family}`;
};

/** Font for text inside an SVG: the family group and weight the drawing asks for. */
const svgFont = (family: string, sizePx: number, bold: boolean): string => {
  const f = FONT_STACKS[family] ?? FONT_STACKS.sans;
  return `${bold ? "700" : family === "sans" || family === "serif" ? "400" : f.weight} ${sizePx}px ${f.family}`;
};

const CAPTION_FONT = (sizePx: number) => `800 ${sizePx}px ${FONT_STACKS.sans.family}`;
const LINE_HEIGHT = 1.2;
const DEG = Math.PI / 180;

/**
 * True when something must be drawn behind the 3D picture, so the 3D picture has to be see-through: a back layer, or a
 * media sequence on the back plane (photos and clips with 3D things standing in front of them).
 */
export const needsTransparent3D = (scene: Pick<Scene, "layers"> & Partial<Pick<Scene, "sequence">>): boolean =>
  scene.layers.some((l) => l.plane === "back") || (scene.sequence !== undefined && scene.sequence.plane === "back" && scene.sequence.beats.length > 0);

function wrapLines(ctx: Ctx2D, text: string, font: string, maxWidth: number): string[] {
  ctx.font = font;
  const out: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    const words = paragraph.split(/\s+/).filter((w) => w.length > 0);
    if (words.length === 0) {
      out.push("");
      continue;
    }
    if (!(maxWidth > 0)) {
      out.push(words.join(" "));
      continue;
    }
    const space = ctx.measureText(" ").width;
    const rows = wrapWords(words.map((w) => ctx.measureText(w).width), space, maxWidth);
    for (const row of rows) out.push(row.map((i) => words[i]).join(" "));
  }
  return out;
}

export interface LayerAssets {
  /** Loaded pictures by the layer's `asset` name. */
  images: ReadonlyMap<string, Drawable>;
}

/** A person standing with the feet at the current origin. `tall` is how many pixels a 180 cm person would be. */
function drawCharacter(ctx: Ctx2D, c: NonNullable<LayerState["character"]>, time: number, tall: number, stretch: number, mouth?: LayerState["mouth"]): void {
  const px = tall / (180 * UNITS_PER_CM);
  // the distance covered on screen, in the drawing's own units, so the feet keep to the ground
  const gait = c.gait && px > 0 ? { travel: c.gait.travelled / (px * (Math.abs(stretch) || 1)), strength: c.gait.strength } : undefined;
  const picture = characterPicture({
    person: { age: c.age, sex: c.sex, heightCm: c.heightCm, weight: c.weight, muscle: c.muscle, skin: c.skin, face: { beard: c.beard ? "full" : "none" }, hair: { color: c.hair }, outfit: { top: c.color, bottomColor: c.trousers } },
    outfit: c.outfit, cartoon: c.cartoon, timeline: c.timeline, pushes: c.pushes, wind: c.wind, shape: c.shape, face: c.face, wear: c.wear, style: c.style, band: c.accent, look: c.look as Parameters<typeof characterPicture>[0] extends { look?: infer L } | undefined ? L : never,
    action: c.action, facing: c.facing, expression: c.expression, time, gait, viseme: mouth ? visemeForMouth(mouth) : undefined, fit: true,
  });
  // not cached: a moving person is a new picture every frame
  const doc = parseSvg(picture.svg).doc;
  if (!doc) return;
  const { x, y, width, height } = picture.view;
  drawSvg(ctx, doc, { left: (x - FEET[0]) * px, top: (y - FEET[1]) * px, width: width * px, height: height * px }, svgFont);
}

function drawLayer(ctx: Ctx2D, layer: LayerState, frame: { width: number; height: number }, assets: LayerAssets): void {
  if (layer.opacity <= 0) return;
  ctx.save();
  ctx.globalAlpha = Math.min(1, Math.max(0, layer.opacity));
  const color = layer.color ?? "#ffffff";

  if (layer.type === "solid") {
    ctx.fillStyle = layer.color ?? "#000000";
    ctx.fillRect(0, 0, frame.width, frame.height);
    ctx.restore();
    return;
  }

  ctx.translate(layer.position[0], layer.position[1]);
  ctx.rotate(layer.rotation * DEG);
  ctx.scale(layer.scale[0], layer.scale[1]);

  if (layer.type === "text") {
    const text = layer.text ?? "";
    const font = cssFont(layer.font, layer.fontSize);
    const lines = wrapLines(ctx, text, font, layer.size[0]);
    ctx.font = font;
    const lineHeight = layer.fontSize * LINE_HEIGHT;
    const width = layer.size[0] > 0 ? layer.size[0] : Math.max(0, ...lines.map((l) => ctx.measureText(l).width));
    const height = layer.size[1] > 0 ? layer.size[1] : lines.length * lineHeight;
    const left = -layer.anchor[0] * width;
    const top = -layer.anchor[1] * height;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.miterLimit = 2;
    lines.forEach((line, i) => {
      const x = left + width / 2;
      const y = top + lineHeight * (i + 0.5);
      if (layer.strokeWidth > 0 && layer.strokeColor) {
        ctx.strokeStyle = layer.strokeColor;
        ctx.lineWidth = layer.strokeWidth * 2;
        ctx.strokeText(line, x, y);
      }
      ctx.fillStyle = color;
      ctx.fillText(line, x, y);
    });
    ctx.restore();
    return;
  }

  if (layer.type === "character" && layer.character) {
    drawCharacter(ctx, layer.character, layer.age ?? 0, layer.size[1], layer.scale[0], layer.mouth);
    ctx.restore();
    return;
  }

  const [w, h] = layer.size;
  const left = -layer.anchor[0] * w;
  const top = -layer.anchor[1] * h;
  if (layer.type === "rect") {
    ctx.fillStyle = color;
    ctx.fillRect(left, top, w, h);
    if (layer.strokeWidth > 0 && layer.strokeColor) {
      ctx.strokeStyle = layer.strokeColor;
      ctx.lineWidth = layer.strokeWidth;
      ctx.strokeRect(left, top, w, h);
    }
  } else if (layer.type === "ellipse") {
    ctx.beginPath();
    ctx.ellipse(left + w / 2, top + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    if (layer.strokeWidth > 0 && layer.strokeColor) {
      ctx.strokeStyle = layer.strokeColor;
      ctx.lineWidth = layer.strokeWidth;
      ctx.stroke();
    }
  } else if (layer.type === "svg") {
    const doc = layer.svg ? parseSvgCached(layer.svg).doc : undefined;
    if (doc) drawSvg(ctx, doc, { left, top, width: w, height: h }, svgFont);
    else {
      ctx.fillStyle = "#5b6472";
      ctx.globalAlpha *= 0.5;
      ctx.fillRect(left, top, w, h);
    }
  } else if (layer.type === "image") {
    const image = layer.asset ? assets.images.get(layer.asset) : undefined;
    if (image && image.width > 0 && image.height > 0) {
      const fit = Math.min(w / image.width, h / image.height);
      const dw = image.width * fit;
      const dh = image.height * fit;
      ctx.drawImage(image as unknown as CanvasImageSource, left + (w - dw) / 2, top + (h - dh) / 2, dw, dh);
    } else {
      // the picture is missing: show where it goes
      ctx.fillStyle = "#5b6472";
      ctx.globalAlpha *= 0.5;
      ctx.fillRect(left, top, w, h);
    }
  }
  ctx.restore();
}

/** Draw layers of one plane, in scene order. */
export function drawLayers(ctx: Ctx2D, layers: readonly LayerState[], plane: "front" | "back", frame: { width: number; height: number }, assets: LayerAssets): void {
  for (const layer of layers) if (layer.plane === plane) drawLayer(ctx, layer, frame, assets);
}

/** Draw the words of a caption returned by `captionAt`. */
export function drawCaption(ctx: Ctx2D, draw: CaptionDraw): void {
  ctx.save();
  ctx.font = CAPTION_FONT(draw.fontSize);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.miterLimit = 2;
  for (const row of draw.rows) {
    for (const word of row.words) {
      ctx.save();
      ctx.translate(word.x + word.width / 2, row.y);
      ctx.scale(word.scale, word.scale);
      ctx.strokeStyle = draw.strokeColor;
      ctx.lineWidth = draw.strokeWidth * 2;
      ctx.strokeText(word.text, 0, 0);
      ctx.fillStyle = word.color;
      ctx.fillText(word.text, 0, 0);
      ctx.restore();
    }
  }
  ctx.restore();
}

/** Text width for caption layout, measured with the font the caption is drawn with. */
export function captionMeasure(ctx: Ctx2D): NonNullable<CaptionOptions["measure"]> {
  return (text, fontSize) => {
    ctx.save();
    ctx.font = CAPTION_FONT(fontSize);
    const width = ctx.measureText(text).width;
    ctx.restore();
    return width;
  };
}

export interface ComposeInput {
  ctx: Ctx2D;
  scene: Pick<Scene, "settings" | "captions">;
  /** From `createFrameSampler(scene)(frame).layers`. */
  layers: readonly LayerState[];
  /** The 3D picture for this frame, or null for a scene without 3D objects. */
  picture3d: Drawable | null;
  /** True when the 3D picture is see-through (the scene has back layers), so the background goes first. */
  transparent3d: boolean;
  time: number;
  captionGroups: readonly CaptionGroup[];
  assets: LayerAssets;
  speakerAnchors?: CaptionOptions["speakerAnchors"];
  /** Photos, clips and colour cards of a media sequence for this moment (`drawAt` in sequence-plan.ts); the pixels come from `assets.images` by file name. */
  media?: readonly MediaDraw[];
}

/** Draw one complete frame: background, back layers, 3D, front layers, captions. */
export function composeFrame(input: ComposeInput): void {
  const { ctx, scene, layers, picture3d } = input;
  const frame = { width: scene.settings.width, height: scene.settings.height };
  // without a 3D picture (a pure 2D scene) or with a see-through one, this file paints the background
  if (input.transparent3d || !picture3d) {
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.fillStyle = scene.settings.background;
    ctx.fillRect(0, 0, frame.width, frame.height);
    ctx.restore();
    drawLayers(ctx, layers, "back", frame, input.assets);
    drawMedia(ctx, input.media, "back", frame, input.assets);
  }
  if (picture3d) ctx.drawImage(picture3d as unknown as CanvasImageSource, 0, 0, frame.width, frame.height);
  drawMedia(ctx, input.media, "front", frame, input.assets);
  drawLayers(ctx, layers, "front", frame, input.assets);
  const caption = captionAt(input.captionGroups, input.time, scene.captions as CaptionSettings, frame, { measure: captionMeasure(ctx), speakerAnchors: input.speakerAnchors });
  if (caption) drawCaption(ctx, caption);
}

// ---- media sequence: photos, clips and colour cards --------------------------------------------------------------

export interface MediaRect {
  /** Where to draw (picture pixels). */
  dx: number;
  dy: number;
  dw: number;
  dh: number;
  /** Which part of the source to draw (source pixels). */
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

export interface MediaPlacement {
  /** `auto` settled from the real picture. */
  fit: "cover" | "contain" | "blur";
  main: MediaRect;
  /** `blur` only: the cover copy that fills the bars (not zoomed or panned, but it slides with the picture). */
  backdrop?: MediaRect;
}

const fin = (v: unknown, fallback: number): number => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const clampTo = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** The window of a source that fills the frame (cover), centred on the focus point and kept inside the source. */
function coverRect(srcW: number, srcH: number, W: number, H: number, fx: number, fy: number): MediaRect {
  const s = Math.max(W / srcW, H / srcH);
  const sw = W / s;
  const sh = H / s;
  const sx = clampTo(fx * srcW - sw / 2, 0, Math.max(0, srcW - sw));
  const sy = clampTo(fy * srcH - sh / 2, 0, Math.max(0, srcH - sh));
  return { dx: 0, dy: 0, dw: W, dh: H, sx, sy, sw, sh };
}

/** The whole source, as large as fits, centred (bars at the sides or top and bottom). */
function containRect(srcW: number, srcH: number, W: number, H: number): MediaRect {
  const s = Math.min(W / srcW, H / srcH);
  const dw = srcW * s;
  const dh = srcH * s;
  return { dx: (W - dw) / 2, dy: (H - dh) / 2, dw, dh, sx: 0, sy: 0, sw: srcW, sh: srcH };
}

/** Cut a rect to the frame, taking the matching part off the source. A rect wholly outside comes back with dw = 0. */
function clipToFrame(r: MediaRect, W: number, H: number): MediaRect {
  const x0 = Math.max(0, r.dx);
  const y0 = Math.max(0, r.dy);
  const x1 = Math.min(W, r.dx + r.dw);
  const y1 = Math.min(H, r.dy + r.dh);
  if (!(x1 > x0) || !(y1 > y0) || !(r.dw > 0) || !(r.dh > 0)) return { ...r, dw: 0, dh: 0 };
  const kx = r.sw / r.dw;
  const ky = r.sh / r.dh;
  return { dx: x0, dy: y0, dw: x1 - x0, dh: y1 - y0, sx: r.sx + (x0 - r.dx) * kx, sy: r.sy + (y0 - r.dy) * ky, sw: (x1 - x0) * kx, sh: (y1 - y0) * ky };
}

type PlacementInput = Pick<MediaDraw, "fit" | "zoom" | "panX" | "panY" | "slideX" | "slideY" | "focus">;

/**
 * Where a picture of `srcW` × `srcH` goes in a `width` × `height` frame, for a media draw. Pure, so it is tested without a
 * canvas. Order: fit → zoom about the focus (half-way to the frame's middle) → pan → (cover only) never leave a gap → slide →
 * cut to the frame. Returns null for a source or frame with no size.
 */
export function mediaPlacement(m: PlacementInput, width: number, height: number, srcW: number, srcH: number): MediaPlacement | null {
  if (!(width > 0) || !(height > 0) || !(srcW > 0) || !(srcH > 0) || !Number.isFinite(srcW) || !Number.isFinite(srcH)) return null;
  const fx = clampTo(fin(m.focus?.[0], 0.5), 0, 1);
  const fy = clampTo(fin(m.focus?.[1], 0.42), 0, 1);
  const zoom = clampTo(fin(m.zoom, 1), 0.25, 8);
  const panX = fin(m.panX, 0) * width;
  const panY = fin(m.panY, 0) * height;
  const slideX = fin(m.slideX, 0);
  const slideY = fin(m.slideY, 0);
  let fit: "cover" | "contain" | "blur";
  if (m.fit === "auto" || (m.fit !== "cover" && m.fit !== "contain" && m.fit !== "blur")) {
    const ratio = srcW / srcH / (width / height);
    fit = ratio > 0.87 && ratio < 1.15 ? "cover" : "blur";
  } else fit = m.fit;

  const base = fit === "cover" ? coverRect(srcW, srcH, width, height, fx, fy) : containRect(srcW, srcH, width, height);
  // the focus point as it sits in the frame before zooming; zoom turns about half-way between it and the middle
  const focusX = base.dx + ((fx * srcW - base.sx) / base.sw) * base.dw;
  const focusY = base.dy + ((fy * srcH - base.sy) / base.sh) * base.dh;
  const pivotX = 0.5 * clampTo(focusX, 0, width) + 0.5 * (width / 2);
  const pivotY = 0.5 * clampTo(focusY, 0, height) + 0.5 * (height / 2);
  let main: MediaRect = { ...base, dx: pivotX + (base.dx - pivotX) * zoom + panX, dy: pivotY + (base.dy - pivotY) * zoom + panY, dw: base.dw * zoom, dh: base.dh * zoom };
  if (fit === "cover") {
    // a filled picture must keep filling the frame, however it is panned
    if (main.dw >= width) main.dx = clampTo(main.dx, width - main.dw, 0);
    if (main.dh >= height) main.dy = clampTo(main.dy, height - main.dh, 0);
  }
  main = { ...main, dx: main.dx + slideX, dy: main.dy + slideY };
  const out: MediaPlacement = { fit, main: clipToFrame(main, width, height) };
  if (fit === "blur") {
    const back = coverRect(srcW, srcH, width, height, fx, fy);
    out.backdrop = clipToFrame({ ...back, dx: back.dx + slideX, dy: back.dy + slideY }, width, height);
  }
  return out;
}

/** Just the main rectangle of `mediaPlacement`, for callers that only need where the picture goes. */
export const mediaRect = (m: PlacementInput, width: number, height: number, srcW: number, srcH: number): MediaRect | null => mediaPlacement(m, width, height, srcW, srcH)?.main ?? null;

type CanvasLike = { width: number; height: number; getContext(type: "2d"): unknown };
type ScratchCtx = { drawImage(...args: unknown[]): void; fillRect(...args: number[]): void; fillStyle: unknown; filter?: string; globalAlpha?: number };

function makeScratch(w: number, h: number): CanvasLike | null {
  try {
    if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h) as unknown as CanvasLike;
    if (typeof document !== "undefined") {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      return c as unknown as CanvasLike;
    }
  } catch {
    /* no canvas here: the caller falls back to a plain dark fill */
  }
  return null;
}

/** Longest side, in pixels, of the small copy a blurred backdrop is made from. */
const BACKDROP_SIDE = 48;
const backdropCache = new WeakMap<object, { key: string; canvas: CanvasLike }>();
let sharedBackdrop: CanvasLike | null = null;
let sharedBackdropBig: CanvasLike | null = null;

/**
 * A heavily blurred, slightly darkened copy of the picture's cover crop, as a tiny canvas that is stretched over the frame
 * (the stretching is the blur, so it is the same on every browser; `ctx.filter` smooths it further where it exists).
 * Pictures keep theirs, because their pixels never change; a clip's is made again each frame (it is tiny).
 */
function backdropFor(drawable: Drawable, crop: MediaRect, width: number, height: number, cacheable: boolean): CanvasLike | null {
  const key = `${width}x${height}|${Math.round(crop.sx)},${Math.round(crop.sy)},${Math.round(crop.sw)},${Math.round(crop.sh)}`;
  if (cacheable) {
    const hit = backdropCache.get(drawable);
    if (hit && hit.key === key) return hit.canvas;
  }
  const tw = width >= height ? BACKDROP_SIDE : Math.max(2, Math.round((BACKDROP_SIDE * width) / height));
  const th = width >= height ? Math.max(2, Math.round((BACKDROP_SIDE * height) / width)) : BACKDROP_SIDE;
  const small = cacheable ? makeScratch(tw, th) : (sharedBackdrop = sharedBackdrop && sharedBackdrop.width === tw && sharedBackdrop.height === th ? sharedBackdrop : makeScratch(tw, th));
  const big = (sharedBackdropBig = sharedBackdropBig && sharedBackdropBig.width === tw * 4 && sharedBackdropBig.height === th * 4 ? sharedBackdropBig : makeScratch(tw * 4, th * 4));
  if (!small || !big) return null;
  try {
    const bigCtx = big.getContext("2d") as ScratchCtx;
    const smallCtx = small.getContext("2d") as ScratchCtx;
    // two steps down (a straight drop from a photo to 48 px would only sample it, and shimmer)
    bigCtx.drawImage(drawable, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, tw * 4, th * 4);
    if ("filter" in smallCtx) smallCtx.filter = "blur(1.5px)";
    smallCtx.drawImage(big, 0, 0, tw * 4, th * 4, 0, 0, tw, th);
    if ("filter" in smallCtx) smallCtx.filter = "none";
    smallCtx.fillStyle = "rgba(0,0,0,0.38)";
    smallCtx.fillRect(0, 0, tw, th);
  } catch {
    return null;
  }
  if (cacheable) backdropCache.set(drawable, { key, canvas: small });
  return small;
}

const drawPart = (ctx: Ctx2D, source: unknown, r: MediaRect): void => {
  if (r.dw > 0.5 && r.dh > 0.5 && r.sw > 0 && r.sh > 0) ctx.drawImage(source as CanvasImageSource, r.sx, r.sy, r.sw, r.sh, r.dx, r.dy, r.dw, r.dh);
};

/**
 * Paint one beat's picture, clip frame or colour card. A missing picture is a dark panel with its file name, never a crash.
 * `drawable` is the loaded picture (a bitmap or a canvas); `m.key` is the file name it was loaded from.
 */
export function drawMediaItem(ctx: Ctx2D, m: MediaDraw, width: number, height: number, drawable?: Drawable): void {
  const alpha = clampTo(fin(m.opacity, 1), 0, 1);
  if (alpha <= 0.001 || !(width > 0) || !(height > 0)) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  const slideX = fin(m.slideX, 0);
  const slideY = fin(m.slideY, 0);
  if (m.kind === "card") {
    ctx.fillStyle = m.color ?? "#111827";
    ctx.fillRect(slideX, slideY, width, height);
    ctx.restore();
    return;
  }
  const placement = drawable && drawable.width > 0 && drawable.height > 0 ? mediaPlacement(m, width, height, drawable.width, drawable.height) : null;
  if (!drawable || !placement) {
    ctx.fillStyle = "#2a2f3a";
    ctx.fillRect(slideX, slideY, width, height);
    ctx.fillStyle = "#8a93a3";
    ctx.font = cssFont("sans", Math.max(14, Math.round(height * 0.025)));
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const name = m.key.slice(m.key.lastIndexOf("/") + 1);
    ctx.fillText(name === "" ? "(no picture)" : name, slideX + width / 2, slideY + height / 2);
    ctx.restore();
    return;
  }
  if (placement.fit === "blur" && placement.backdrop) {
    const back = placement.backdrop;
    if (back.dw > 0) {
      // the backdrop is made from the same crop at zoom 1, whatever the slide did to where it is drawn
      const crop = coverRect(drawable.width, drawable.height, width, height, clampTo(fin(m.focus?.[0], 0.5), 0, 1), clampTo(fin(m.focus?.[1], 0.42), 0, 1));
      const small = backdropFor(drawable, crop, width, height, m.kind === "image");
      if (small) drawPart(ctx, small, { ...back, sx: (back.sx - crop.sx) / crop.sw * small.width, sy: (back.sy - crop.sy) / crop.sh * small.height, sw: back.sw / crop.sw * small.width, sh: back.sh / crop.sh * small.height });
      else {
        ctx.fillStyle = "#0d1017";
        ctx.fillRect(back.dx, back.dy, back.dw, back.dh);
      }
    }
  }
  drawPart(ctx, drawable, placement.main);
  ctx.restore();
}

/** Paint the draws of one plane in order (later beats over earlier ones). */
export function drawMedia(ctx: Ctx2D, media: readonly MediaDraw[] | undefined, plane: "front" | "back", frame: { width: number; height: number }, assets: LayerAssets): void {
  if (!media) return;
  for (const m of media) {
    if (m.plane !== plane) continue;
    // a restyled picture is drawn from its redrawn copy; if there is none (the redraw failed) the picture itself is shown
    const redrawn = m.restyle ? assets.images.get(restyleKey(m.key, m.restyle)) : undefined;
    // the 2.5D copy is made from the drawn one (or the picture), and is absent when there is no depth for it
    const moved = m.depth ? assets.images.get(depthViewKey(m.restyle ? restyleKey(m.key, m.restyle) : m.key, m.depth, m.beat)) : undefined;
    drawMediaItem(ctx, m, frame.width, frame.height, m.kind === "card" ? undefined : moved ?? redrawn ?? assets.images.get(m.key));
  }
}
