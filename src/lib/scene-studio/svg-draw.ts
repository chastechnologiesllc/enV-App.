/**
 * Draws a parsed SVG (svg-subset.ts) on any canvas-2D-like context. Used by the 2D compositor for `svg` layers, so the preview,
 * the video export and the tests all draw it the same way.
 *
 * Approximations, all small: `opacity` on a group is applied to each shape in it instead of to the group as a whole (they differ only
 * where shapes in one group overlap); a stroke painted with a gradient in "box" units uses the shape's box for its end points.
 */
import { fitSvg } from "./svg-subset.ts";
import type { Paint, PathCmd, SvgDoc, SvgGradient, SvgItem, SvgPath, SvgPattern } from "./svg-subset.ts";

type Members =
  | "save" | "restore" | "transform" | "beginPath" | "moveTo" | "lineTo" | "bezierCurveTo" | "closePath" | "rect" | "clip" | "fill" | "stroke"
  | "fillText" | "strokeText" | "setLineDash" | "createLinearGradient" | "createRadialGradient"
  | "fillStyle" | "strokeStyle" | "lineWidth" | "globalAlpha" | "lineCap" | "lineJoin" | "miterLimit" | "font" | "textAlign" | "textBaseline" | "shadowColor" | "shadowBlur" | "shadowOffsetX" | "shadowOffsetY";
/** The part of CanvasRenderingContext2D this file uses. */
export type SvgCtx = Pick<CanvasRenderingContext2D, Members>;

export interface SvgBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

const rgba = (css: string, alpha: number): string => {
  const n = parseInt(css.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.round(alpha * 1000) / 1000})`;
};

function gradientFor(ctx: SvgCtx, g: SvgGradient, boxOfItem: SvgPath["box"] | undefined): CanvasGradient {
  // "box" gradients are written as fractions of the shape's box. With `boxOfItem` they are mapped onto it (strokes); without, they are
  // used as they are and the caller draws under a transform that turns the unit square into the box (fills, which keeps radial ones elliptical).
  const [a, b, c, d] = g.coords;
  let x1 = a;
  let y1 = b;
  let x2 = c;
  let y2 = d;
  let cx = a;
  let cy = b;
  let r = c;
  if (g.box && boxOfItem) {
    const [l, t, rt, bt] = boxOfItem;
    const w = rt - l;
    const h = bt - t;
    x1 = l + a * w; y1 = t + b * h; x2 = l + c * w; y2 = t + d * h;
    cx = l + a * w; cy = t + b * h; r = c * Math.max(w, h);
  }
  const gradient = g.type === "linear" ? ctx.createLinearGradient(x1, y1, x2, y2) : ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(0, r));
  for (const stop of g.stops) gradient.addColorStop(Math.min(1, Math.max(0, stop.offset)), rgba(stop.css, stop.alpha));
  return gradient;
}

function trace(ctx: SvgCtx, commands: readonly PathCmd[]): void {
  for (const c of commands) {
    if (c[0] === "M") ctx.moveTo(c[1], c[2]);
    else if (c[0] === "L") ctx.lineTo(c[1], c[2]);
    else if (c[0] === "C") ctx.bezierCurveTo(c[1], c[2], c[3], c[4], c[5], c[6]);
    else ctx.closePath();
  }
}

/** The current device matrix, where the canvas can tell us (shadows and blurs are measured in device pixels). */
const deviceMatrix = (ctx: SvgCtx): DOMMatrix | undefined => (ctx as { getTransform?: () => DOMMatrix }).getTransform?.();
const FAR = 20000;
const MAX_TILES = 4000;

/** A soft shape: the shape itself is drawn far off the canvas and only its blurred shadow lands where it belongs. Works without ctx.filter. */
function drawBlurred(ctx: SvgCtx, doc: SvgDoc, item: SvgPath, base: number): boolean {
  const m = deviceMatrix(ctx);
  const det = m ? m.a * m.d - m.b * m.c : 0;
  const fill = item.style.fill;
  const css = fill.kind === "color" ? fill.css : fill.kind === "gradient" ? doc.gradients[fill.id]?.stops[0]?.css : undefined;
  if (!m || !det || !css) return false;
  ctx.save();
  ctx.transform(1, 0, 0, 1, (-FAR * m.d) / det, (FAR * m.b) / det);
  ctx.beginPath();
  trace(ctx, item.commands);
  ctx.globalAlpha = base * item.style.opacity * item.style.fillOpacity;
  ctx.shadowColor = rgba(css, fill.kind === "color" ? fill.alpha : 1);
  ctx.shadowBlur = (item.blur ?? 0) * 2 * Math.hypot(m.a, m.b);
  ctx.shadowOffsetX = FAR;
  ctx.shadowOffsetY = 0;
  ctx.fillStyle = css;
  ctx.fill();
  ctx.restore();
  return true;
}

/** Fills the current path with a repeating tile. */
function fillPattern(ctx: SvgCtx, doc: SvgDoc, item: SvgPath, pattern: SvgPattern, alpha: number): void {
  const [l, t, r, b] = item.box;
  const unit = pattern.box ? [r - l, b - t, l, t] : [1, 1, 0, 0];
  const w = pattern.width * unit[0];
  const h = pattern.height * unit[1];
  const x = unit[2] + pattern.x * unit[0];
  const y = unit[3] + pattern.y * unit[1];
  const [a, bb, c, d, e, f] = pattern.matrix;
  const det = a * d - bb * c;
  if (!(w > 0 && h > 0) || !det) return;
  const corners = [[l, t], [r, t], [l, b], [r, b]].map(([px, py]) => [(d * (px - e) - c * (py - f)) / det, (a * (py - f) - bb * (px - e)) / det]);
  const i0 = Math.floor((Math.min(...corners.map((p) => p[0])) - x) / w);
  const i1 = Math.ceil((Math.max(...corners.map((p) => p[0])) - x) / w);
  const j0 = Math.floor((Math.min(...corners.map((p) => p[1])) - y) / h);
  const j1 = Math.ceil((Math.max(...corners.map((p) => p[1])) - y) / h);
  if ((i1 - i0) * (j1 - j0) > MAX_TILES) return;
  ctx.save();
  ctx.clip(item.style.evenOdd ? "evenodd" : "nonzero");
  ctx.transform(a, bb, c, d, e, f);
  for (let i = i0; i < i1; i++) {
    for (let j = j0; j < j1; j++) {
      ctx.save();
      ctx.transform(1, 0, 0, 1, x + i * w, y + j * h);
      for (const shape of pattern.items) {
        ctx.save();
        ctx.transform(...(shape.matrix as [number, number, number, number, number, number]));
        // a tile cannot itself be filled with a pattern, so two patterns cannot call each other for ever
        drawPath(ctx, { ...doc, patterns: undefined }, shape, alpha);
        ctx.restore();
      }
      ctx.restore();
    }
  }
  ctx.restore();
}

function drawPath(ctx: SvgCtx, doc: SvgDoc, item: SvgPath, base: number): void {
  if (item.blur && drawBlurred(ctx, doc, item, base)) return;
  ctx.beginPath();
  trace(ctx, item.commands);
  const shadow = item.shadow;
  if (shadow) {
    const m = deviceMatrix(ctx);
    const scale = m ? Math.hypot(m.a, m.b) : 1;
    ctx.save();
    ctx.shadowColor = rgba(shadow.css, shadow.alpha);
    ctx.shadowBlur = shadow.blur * 2 * scale;
    ctx.shadowOffsetX = shadow.dx * scale;
    ctx.shadowOffsetY = shadow.dy * scale;
    drawPath(ctx, doc, { ...item, shadow: undefined }, base);
    ctx.restore();
    return;
  }
  const s = item.style;
  const [l, t, r, b] = item.box;
  const w = r - l;
  const h = b - t;

  const fill: Paint = s.fill;
  if (fill.kind === "color" || fill.kind === "current") {
    const alpha = base * s.opacity * s.fillOpacity * (fill.kind === "color" ? fill.alpha : 1);
    if (alpha > 0) {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = fill.kind === "color" ? fill.css : "#000000";
      ctx.fill(s.evenOdd ? "evenodd" : "nonzero");
    }
  } else if (fill.kind === "gradient" && doc.patterns?.[fill.id]) {
    fillPattern(ctx, doc, item, doc.patterns[fill.id], base * s.opacity * s.fillOpacity);
    ctx.beginPath();
    trace(ctx, item.commands);
  } else if (fill.kind === "gradient") {
    const g = doc.gradients[fill.id];
    const alpha = base * s.opacity * s.fillOpacity;
    if (g && alpha > 0 && (!g.box || (w > 0 && h > 0))) {
      ctx.globalAlpha = alpha;
      if (g.box) {
        // the path is already placed; the fill is drawn under a transform that maps the unit square onto the shape's box
        ctx.save();
        ctx.transform(w, 0, 0, h, l, t);
        ctx.fillStyle = gradientFor(ctx, g, undefined);
        ctx.fill(s.evenOdd ? "evenodd" : "nonzero");
        ctx.restore();
      } else {
        ctx.fillStyle = gradientFor(ctx, g, undefined);
        ctx.fill(s.evenOdd ? "evenodd" : "nonzero");
      }
    }
  }

  const stroke: Paint = s.stroke;
  if (s.strokeWidth > 0 && stroke.kind !== "none") {
    const alpha = base * s.opacity * s.strokeOpacity * (stroke.kind === "color" ? stroke.alpha : 1);
    let style: string | CanvasGradient | undefined;
    if (stroke.kind === "color") style = stroke.css;
    else if (stroke.kind === "current") style = "#000000";
    else {
      const g = doc.gradients[stroke.id];
      style = g && (!g.box || (w > 0 && h > 0)) ? gradientFor(ctx, g, item.box) : undefined;
    }
    if (style !== undefined && alpha > 0) {
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = style;
      ctx.lineWidth = s.strokeWidth;
      ctx.lineCap = s.lineCap;
      ctx.lineJoin = s.lineJoin;
      ctx.miterLimit = 4;
      ctx.setLineDash([...s.dash]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
}

function drawText(ctx: SvgCtx, item: Extract<SvgItem, { kind: "text" }>, base: number, fontFor: (family: string, sizePx: number, bold: boolean) => string): void {
  const s = item.style;
  ctx.font = fontFor(s.fontFamily, s.fontSize, s.bold);
  ctx.textAlign = s.anchor === "middle" ? "center" : s.anchor === "end" ? "right" : "left";
  ctx.textBaseline = "alphabetic";
  const fill = s.fill;
  if (fill.kind === "color" || fill.kind === "current") {
    const alpha = base * s.opacity * s.fillOpacity * (fill.kind === "color" ? fill.alpha : 1);
    if (alpha > 0) {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = fill.kind === "color" ? fill.css : "#000000";
      ctx.fillText(item.text, item.x, item.y);
    }
  }
  if (s.strokeWidth > 0 && s.stroke.kind === "color") {
    ctx.globalAlpha = base * s.opacity * s.strokeOpacity * s.stroke.alpha;
    ctx.strokeStyle = s.stroke.css;
    ctx.lineWidth = s.strokeWidth;
    ctx.lineJoin = s.lineJoin;
    ctx.strokeText(item.text, item.x, item.y);
  }
}

/**
 * Draw `doc` into `box`: the picture keeps its shape, is centred in the box and is cut off at its own edges (the viewBox), like a browser
 * shows an <svg>. The context's current alpha is the layer's opacity and is kept as the starting point for every shape.
 */
export function drawSvg(ctx: SvgCtx, doc: SvgDoc, box: SvgBox, fontFor: (family: string, sizePx: number, bold: boolean) => string): void {
  if (!(box.width > 0 && box.height > 0 && doc.width > 0 && doc.height > 0)) return;
  const base = ctx.globalAlpha;
  const fit = fitSvg(doc, box.width, box.height);
  ctx.save();
  ctx.transform(fit.scale, 0, 0, fit.scale, box.left + fit.x, box.top + fit.y);
  ctx.beginPath();
  ctx.rect(doc.minX, doc.minY, doc.width, doc.height);
  ctx.clip();
  for (const item of doc.items) {
    ctx.save();
    for (const clip of item.clips ?? []) {
      ctx.beginPath();
      for (const shape of clip.paths) {
        ctx.save();
        ctx.transform(...(shape.matrix as [number, number, number, number, number, number]));
        trace(ctx, shape.commands);
        ctx.restore();
      }
      ctx.clip(clip.evenOdd ? "evenodd" : "nonzero");
    }
    ctx.transform(item.matrix[0], item.matrix[1], item.matrix[2], item.matrix[3], item.matrix[4], item.matrix[5]);
    if (item.kind === "path") drawPath(ctx, doc, item, base);
    else drawText(ctx, item, base, fontFor);
    ctx.restore();
  }
  ctx.restore();
  ctx.globalAlpha = base;
}
