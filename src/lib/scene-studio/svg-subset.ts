/**
 * SVG for 2D layers: a small, safe subset of SVG, read into plain drawing instructions.
 *
 * Why SVG: it is the 2D format a language model knows best. A small model that cannot be trusted to place forty numbers in a custom
 * JSON layout can still write `<circle cx="50" cy="40" r="20" fill="#e4572e"/>` correctly, and a character, a logo, a flag or a
 * background drawn this way scales to any frame size without blur. The scene stays JSON (position, size, timing and animation of the
 * layer); the picture inside the layer is SVG.
 *
 * Safety: the SVG text is never put into a web page or loaded as an image. It is read here by a small parser and drawn by our own code onto
 * a canvas, so a script, a link, a font file or a web address in it has nothing to run or fetch. Anything outside the subset is left out
 * and reported in plain words, so the person (or the chatbot) knows what was dropped.
 *
 * Supported: svg (viewBox, width, height), g, a, defs, linearGradient, radialGradient, stop, path (all commands, arcs included), rect
 * (rounded too), circle, ellipse, line, polyline, polygon, text and tspan; fill, stroke, stroke-width, opacity, fill-opacity,
 * stroke-opacity, stroke-linecap, stroke-linejoin, stroke-dasharray, fill-rule, transform (matrix, translate, scale, rotate, skewX,
 * skewY), style="" with those properties, colours as names, #rgb, #rrggbb, rgb(), rgba(), hsl(), and url(#gradient) fills.
 * Also: clipPath (clip-path), pattern fills (with patternTransform), and filter with feDropShadow or feGaussianBlur.
 * Left out, with a note: masks, images, <use>, <style> sheets, class names, animation.
 *
 * Pure: no browser needed, so the same text always gives the same drawing, in tests, in the preview and in the exported video.
 */

import { LIMITS } from "./constants.ts";

export const SVG_LIMITS = { maxChars: LIMITS.maxSvgLength, maxElements: 800, maxSegments: 20_000, maxGradients: 24, maxDepth: 32, maxTextChars: 200 } as const;

export type Matrix = readonly [number, number, number, number, number, number];
export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** `m` then `n` applied to a point: the result is m · n, so n acts first, like SVG's transform lists read right to left. */
export const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];

/** A path made only of absolute moves, lines and cubic curves, so a drawer needs nothing else. */
export type PathCmd = readonly ["M", number, number] | readonly ["L", number, number] | readonly ["C", number, number, number, number, number, number] | readonly ["Z"];

export type Paint = { kind: "none" } | { kind: "color"; css: string; alpha: number } | { kind: "gradient"; id: string } | { kind: "current" };

export interface SvgStyle {
  fill: Paint;
  stroke: Paint;
  strokeWidth: number;
  opacity: number;
  fillOpacity: number;
  strokeOpacity: number;
  lineCap: "butt" | "round" | "square";
  lineJoin: "miter" | "round" | "bevel";
  dash: readonly number[];
  evenOdd: boolean;
  fontSize: number;
  fontFamily: string;
  bold: boolean;
  anchor: "start" | "middle" | "end";
}

/** A clip-path: the union of these shapes, each placed by its own matrix in the picture's space. */
export interface SvgClip { paths: readonly { commands: readonly PathCmd[]; matrix: Matrix }[]; evenOdd: boolean }
export interface SvgShadow { dx: number; dy: number; blur: number; css: string; alpha: number }
/** What `clip-path` and `filter` add to a shape. */
export interface SvgEffects { clips?: readonly SvgClip[]; shadow?: SvgShadow; blur?: number }
/** A repeating fill. `box` means x, y, width and height are fractions of the filled shape's box. */
export interface SvgPattern { id: string; box: boolean; x: number; y: number; width: number; height: number; matrix: Matrix; items: readonly SvgPath[] }

export interface SvgPath extends SvgEffects {
  kind: "path";
  commands: readonly PathCmd[];
  matrix: Matrix;
  style: SvgStyle;
  /** Left, top, right, bottom of the path's points in its own space (for gradients that follow the shape). */
  box: readonly [number, number, number, number];
}

export interface SvgText extends SvgEffects {
  kind: "text";
  text: string;
  x: number;
  y: number;
  matrix: Matrix;
  style: SvgStyle;
}

export type SvgItem = SvgPath | SvgText;

export interface SvgStop {
  offset: number;
  css: string;
  alpha: number;
}

export interface SvgGradient {
  id: string;
  type: "linear" | "radial";
  /** True when the numbers are fractions of the shape's box (the default); false when they are in the picture's own units. */
  box: boolean;
  /** Linear: x1, y1, x2, y2. Radial: cx, cy, r, 0. */
  coords: readonly [number, number, number, number];
  stops: readonly SvgStop[];
}

export interface SvgDoc {
  minX: number;
  minY: number;
  width: number;
  height: number;
  items: readonly SvgItem[];
  gradients: Readonly<Record<string, SvgGradient>>;
  patterns?: Readonly<Record<string, SvgPattern>>;
}

export interface SvgIssue {
  severity: "error" | "warning";
  code: string;
  message: string;
  fix: string;
}

export interface SvgResult {
  doc?: SvgDoc;
  issues: SvgIssue[];
}

// ---- colours -----------------------------------------------------------------------------------

const NAMED: Readonly<Record<string, string>> = {
  black: "#000000", white: "#ffffff", red: "#ff0000", green: "#008000", blue: "#0000ff", yellow: "#ffff00", orange: "#ffa500", purple: "#800080",
  pink: "#ffc0cb", brown: "#a52a2a", grey: "#808080", gray: "#808080", silver: "#c0c0c0", gold: "#ffd700", navy: "#000080", teal: "#008080",
  cyan: "#00ffff", aqua: "#00ffff", magenta: "#ff00ff", fuchsia: "#ff00ff", lime: "#00ff00", maroon: "#800000", olive: "#808000",
  skyblue: "#87ceeb", lightblue: "#add8e6", darkblue: "#00008b", lightgreen: "#90ee90", darkgreen: "#006400", forestgreen: "#228b22",
  lightgrey: "#d3d3d3", lightgray: "#d3d3d3", darkgrey: "#a9a9a9", darkgray: "#a9a9a9", dimgray: "#696969", dimgrey: "#696969",
  tan: "#d2b48c", beige: "#f5f5dc", ivory: "#fffff0", khaki: "#f0e68c", coral: "#ff7f50", salmon: "#fa8072", crimson: "#dc143c",
  indigo: "#4b0082", violet: "#ee82ee", turquoise: "#40e0d0", chocolate: "#d2691e", peru: "#cd853f", sienna: "#a0522d", saddlebrown: "#8b4513",
  tomato: "#ff6347", orchid: "#da70d6", plum: "#dda0dd", wheat: "#f5deb3", linen: "#faf0e6", lavender: "#e6e6fa", azure: "#f0ffff",
  steelblue: "#4682b4", royalblue: "#4169e1", firebrick: "#b22222", goldenrod: "#daa520", seagreen: "#2e8b57", limegreen: "#32cd32",
  hotpink: "#ff69b4", deeppink: "#ff1493", slategray: "#708090", slategrey: "#708090", midnightblue: "#191970", darkred: "#8b0000",
  darkorange: "#ff8c00", peachpuff: "#ffdab9", moccasin: "#ffe4b5", burlywood: "#deb887", rosybrown: "#bc8f8f", sandybrown: "#f4a460",
};

const hex2 = (n: number): string => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");

/** A colour as "#rrggbb" and an opacity, or undefined when the text is not a colour. */
export function parseColor(text: string): { css: string; alpha: number } | undefined {
  const t = text.trim().toLowerCase();
  if (t === "transparent") return { css: "#000000", alpha: 0 };
  if (NAMED[t]) return { css: NAMED[t], alpha: 1 };
  const hex = /^#([0-9a-f]{3,8})$/.exec(t);
  if (hex) {
    const h = hex[1];
    if (h.length === 3 || h.length === 4) return { css: `#${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`, alpha: h.length === 4 ? parseInt(h[3] + h[3], 16) / 255 : 1 };
    if (h.length === 6) return { css: `#${h}`, alpha: 1 };
    if (h.length === 8) return { css: `#${h.slice(0, 6)}`, alpha: parseInt(h.slice(6), 16) / 255 };
    return undefined;
  }
  const fn = /^(rgba?|hsla?)\(([^)]*)\)$/.exec(t);
  if (fn) {
    const parts = fn[2].split(/[\s,/]+/).filter((p) => p !== "");
    if (parts.length < 3) return undefined;
    const alphaPart = parts[3];
    const alpha = alphaPart === undefined ? 1 : alphaPart.endsWith("%") ? parseFloat(alphaPart) / 100 : parseFloat(alphaPart);
    if (!Number.isFinite(alpha)) return undefined;
    if (fn[1].startsWith("rgb")) {
      const channel = (p: string): number => (p.endsWith("%") ? (parseFloat(p) / 100) * 255 : parseFloat(p));
      const [r, g, b] = [channel(parts[0]), channel(parts[1]), channel(parts[2])];
      if (![r, g, b].every(Number.isFinite)) return undefined;
      return { css: `#${hex2(r)}${hex2(g)}${hex2(b)}`, alpha: Math.min(1, Math.max(0, alpha)) };
    }
    const h = (((parseFloat(parts[0]) % 360) + 360) % 360) / 360;
    const s = Math.min(1, Math.max(0, parseFloat(parts[1]) / 100));
    const l = Math.min(1, Math.max(0, parseFloat(parts[2]) / 100));
    if (![h, s, l].every(Number.isFinite)) return undefined;
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const channel = (tc: number): number => {
      const t2 = tc < 0 ? tc + 1 : tc > 1 ? tc - 1 : tc;
      return t2 < 1 / 6 ? p + (q - p) * 6 * t2 : t2 < 1 / 2 ? q : t2 < 2 / 3 ? p + (q - p) * (2 / 3 - t2) * 6 : p;
    };
    return { css: `#${hex2(channel(h + 1 / 3) * 255)}${hex2(channel(h) * 255)}${hex2(channel(h - 1 / 3) * 255)}`, alpha: Math.min(1, Math.max(0, alpha)) };
  }
  return undefined;
}

// ---- XML ---------------------------------------------------------------------------------------

interface XmlNode {
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  /** Text directly inside the element (for <text>). */
  text: string;
}

const ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string): string => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
  if (body[0] === "#") {
    const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
  }
  return ENTITIES[body.toLowerCase()] ?? whole;
});

/** Reads the XML into a tree. Returns the root and an error message when the text is not well formed. */
function parseXml(source: string, notes: Set<string>): { root?: XmlNode; error?: string } {
  const stack: XmlNode[] = [];
  let root: XmlNode | undefined;
  let i = 0;
  let elements = 0;
  const n = source.length;
  while (i < n) {
    const lt = source.indexOf("<", i);
    const text = source.slice(i, lt < 0 ? n : lt);
    if (stack.length > 0 && text !== "") stack[stack.length - 1].text += decode(text);
    if (lt < 0) break;
    i = lt;
    if (source.startsWith("<!--", i)) {
      const end = source.indexOf("-->", i + 4);
      if (end < 0) return { error: "A comment <!-- ... is never closed with -->." };
      i = end + 3;
      continue;
    }
    if (source.startsWith("<![CDATA[", i)) {
      const end = source.indexOf("]]>", i + 9);
      if (end < 0) return { error: "A CDATA section is never closed." };
      if (stack.length > 0) stack[stack.length - 1].text += source.slice(i + 9, end);
      i = end + 3;
      continue;
    }
    if (source.startsWith("<?", i)) {
      const end = source.indexOf("?>", i + 2);
      if (end < 0) return { error: "An <?xml ... declaration is never closed with ?>." };
      i = end + 2;
      continue;
    }
    if (source.startsWith("<!", i)) {
      // a DOCTYPE: skipped whole (its entity definitions are never expanded, so nothing can blow up)
      let depth = 0;
      let j = i;
      for (; j < n; j++) {
        if (source[j] === "[") depth++;
        else if (source[j] === "]") depth--;
        else if (source[j] === ">" && depth <= 0) break;
      }
      notes.add("doctype");
      i = j + 1;
      continue;
    }
    if (source.startsWith("</", i)) {
      const end = source.indexOf(">", i);
      if (end < 0) return { error: "A closing tag </...> is missing its >." };
      const name = source.slice(i + 2, end).trim().replace(/^[\w-]+:/, "");
      const open = stack.pop();
      if (!open) return { error: `The closing tag </${name}> has no opening tag.` };
      if (open.name !== name) return { error: `The tag <${open.name}> is closed by </${name}>; they must match.` };
      // words inside a <tspan> read on in the line of the text around it
      if (open.name === "tspan" && stack.length > 0) stack[stack.length - 1].text += open.text;
      i = end + 1;
      continue;
    }
    // an opening tag: read to the matching ">" while respecting quotes
    let j = i + 1;
    let quote = "";
    for (; j < n; j++) {
      const c = source[j];
      if (quote) {
        if (c === quote) quote = "";
      } else if (c === '"' || c === "'") quote = c;
      else if (c === ">") break;
    }
    if (j >= n) return { error: "A tag starting with < is never closed with >." };
    const selfClosing = source[j - 1] === "/";
    const inner = source.slice(i + 1, selfClosing ? j - 1 : j);
    const nameMatch = /^\s*([A-Za-z_][\w:.-]*)/.exec(inner);
    if (!nameMatch) return { error: "A < is followed by something that is not a tag name; write &lt; for a less-than sign in text." };
    const attrs: Record<string, string> = {};
    const attrRe = /([^\s=/>"']+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
    attrRe.lastIndex = nameMatch[0].length;
    for (let m = attrRe.exec(inner); m; m = attrRe.exec(inner)) attrs[m[1].replace(/^[\w-]+:(?=[\w-]+$)/, (prefix) => (prefix === "xlink:" ? "xlink:" : ""))] = decode(m[2] ?? m[3] ?? m[4] ?? "");
    const node: XmlNode = { name: nameMatch[1].replace(/^svg:/, ""), attrs, children: [], text: "" };
    if (++elements > SVG_LIMITS.maxElements) return { error: `The SVG has more than ${SVG_LIMITS.maxElements} elements.` };
    if (stack.length > SVG_LIMITS.maxDepth) return { error: `The SVG nests elements more than ${SVG_LIMITS.maxDepth} deep.` };
    if (stack.length > 0) stack[stack.length - 1].children.push(node);
    else if (root === undefined) root = node;
    else return { error: "The SVG has more than one top-level element; wrap everything in one <svg>." };
    if (!selfClosing) stack.push(node);
    i = j + 1;
  }
  if (stack.length > 0) return { error: `The tag <${stack[stack.length - 1].name}> is never closed.` };
  if (!root) return { error: "No SVG element was found." };
  return { root };
}

// ---- numbers, lengths, transforms ---------------------------------------------------------------

const NUMBER = /[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/y;

function numbers(text: string): number[] {
  const out: number[] = [];
  NUMBER.lastIndex = 0;
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === " " || c === "," || c === "\n" || c === "\t" || c === "\r") {
      i++;
      continue;
    }
    NUMBER.lastIndex = i;
    const m = NUMBER.exec(text);
    if (!m) {
      i++;
      continue;
    }
    out.push(parseFloat(m[0]));
    i = NUMBER.lastIndex;
  }
  return out;
}

/** "12", "12px", "50%" of `whole`, or the fallback. Other units (em, mm, pt) are read as plain numbers. */
function length(value: string | undefined, whole: number, fallback: number): number {
  if (value === undefined) return fallback;
  const m = /^\s*([-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?)\s*(%|[a-z]*)\s*$/i.exec(value);
  if (!m) return fallback;
  const v = parseFloat(m[1]);
  return m[2] === "%" ? (v / 100) * whole : v;
}

const DEG = Math.PI / 180;

function parseTransform(text: string | undefined, notes: Set<string>): Matrix {
  if (!text) return IDENTITY;
  let m: Matrix = IDENTITY;
  const re = /([a-zA-Z]+)\s*\(([^)]*)\)/g;
  for (let t = re.exec(text); t; t = re.exec(text)) {
    const a = numbers(t[2]);
    let next: Matrix | undefined;
    switch (t[1]) {
      case "matrix": if (a.length >= 6) next = [a[0], a[1], a[2], a[3], a[4], a[5]]; break;
      case "translate": next = [1, 0, 0, 1, a[0] ?? 0, a[1] ?? 0]; break;
      case "scale": next = [a[0] ?? 1, 0, 0, a[1] ?? a[0] ?? 1, 0, 0]; break;
      case "rotate": {
        const r = (a[0] ?? 0) * DEG;
        const rot: Matrix = [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0];
        next = a.length >= 3 ? multiply(multiply([1, 0, 0, 1, a[1], a[2]], rot), [1, 0, 0, 1, -a[1], -a[2]]) : rot;
        break;
      }
      case "skewX": next = [1, 0, Math.tan((a[0] ?? 0) * DEG), 1, 0, 0]; break;
      case "skewY": next = [1, Math.tan((a[0] ?? 0) * DEG), 0, 1, 0, 0]; break;
      default: notes.add(`transform:${t[1]}`);
    }
    if (next && next.every(Number.isFinite)) m = multiply(m, next);
  }
  return m;
}

// ---- paths -------------------------------------------------------------------------------------

/** Converts an SVG arc to cubic curves (SVG 1.1 appendix F.6): at most a quarter turn each. */
function arcToCubics(x1: number, y1: number, rxIn: number, ryIn: number, angle: number, large: boolean, sweep: boolean, x2: number, y2: number): PathCmd[] {
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx === 0 || ry === 0 || (x1 === x2 && y1 === y2)) return x1 === x2 && y1 === y2 ? [] : [["L", x2, y2]];
  const phi = angle * DEG;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);
  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const x1p = cosPhi * dx + sinPhi * dy;
  const y1p = -sinPhi * dx + cosPhi * dy;
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) {
    const s = Math.sqrt(lambda);
    rx *= s;
    ry *= s;
  }
  const numerator = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const denominator = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  const factor = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, numerator / denominator));
  const cxp = (factor * rx * y1p) / ry;
  const cyp = (-factor * ry * x1p) / rx;
  const cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) / 2;
  const cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) / 2;
  const angleOf = (ux: number, uy: number, vx: number, vy: number): number => {
    const sign = ux * vy - uy * vx < 0 ? -1 : 1;
    const dot = (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy));
    return sign * Math.acos(Math.min(1, Math.max(-1, dot)));
  };
  const theta1 = angleOf(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let delta = angleOf((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!sweep && delta > 0) delta -= 2 * Math.PI;
  else if (sweep && delta < 0) delta += 2 * Math.PI;
  const pieces = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2) - 1e-9));
  const step = delta / pieces;
  const k = (4 / 3) * Math.tan(step / 4);
  const out: PathCmd[] = [];
  let a = theta1;
  for (let p = 0; p < pieces; p++, a += step) {
    const cosA = Math.cos(a);
    const sinA = Math.sin(a);
    const cosB = Math.cos(a + step);
    const sinB = Math.sin(a + step);
    const point = (c: number, s: number, ox: number, oy: number): [number, number] => [
      cx + rx * cosPhi * (c + ox * s) - ry * sinPhi * (s - oy * c),
      cy + rx * sinPhi * (c + ox * s) + ry * cosPhi * (s - oy * c),
    ];
    const [c1x, c1y] = point(cosA, sinA, -k, k);
    const [c2x, c2y] = point(cosB, sinB, k, -k);
    const last = p === pieces - 1;
    const [ex, ey] = last ? [x2, y2] : point(cosB, sinB, 0, 0);
    out.push(["C", c1x, c1y, c2x, c2y, ex, ey]);
  }
  return out;
}

/** Reads the `d` of a path into absolute moves, lines and cubic curves. Returns what could be read and whether it was all valid. */
export function parsePathData(d: string): { commands: PathCmd[]; ok: boolean } {
  const out: PathCmd[] = [];
  let i = 0;
  const n = d.length;
  let ok = true;
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let lastC: [number, number] | undefined; // last cubic control point, for S
  let lastQ: [number, number] | undefined; // last quadratic control point, for T
  let cmd = "";
  const skip = (): void => {
    while (i < n && (d[i] === " " || d[i] === "," || d[i] === "\n" || d[i] === "\t" || d[i] === "\r")) i++;
  };
  const number = (): number | undefined => {
    skip();
    NUMBER.lastIndex = i;
    const m = NUMBER.exec(d);
    if (!m || m.index !== i) return undefined;
    i = NUMBER.lastIndex;
    return parseFloat(m[0]);
  };
  const flag = (): boolean | undefined => {
    skip();
    if (d[i] === "0" || d[i] === "1") return d[i++] === "1";
    return undefined;
  };
  const args = (count: number): number[] | undefined => {
    const a: number[] = [];
    for (let k = 0; k < count; k++) {
      const v = number();
      if (v === undefined) return undefined;
      a.push(v);
    }
    return a;
  };
  while (true) {
    skip();
    if (i >= n) break;
    const c = d[i];
    if (/[MmLlHhVvCcSsQqTtAaZz]/.test(c)) {
      if (out.length === 0 && c !== "M" && c !== "m") {
        ok = false; // a path has to start with a moveto
        break;
      }
      cmd = c;
      i++;
    } else if (cmd === "" || cmd === "Z" || cmd === "z") {
      ok = false;
      break;
    } else if (cmd === "M") cmd = "L";
    else if (cmd === "m") cmd = "l";
    const rel = cmd === cmd.toLowerCase();
    const up = cmd.toUpperCase();
    if (up === "Z") {
      out.push(["Z"]);
      cx = sx;
      cy = sy;
      lastC = lastQ = undefined;
      continue;
    }
    if (up === "M" || up === "L" || up === "T") {
      const a = args(2);
      if (!a) { ok = false; break; }
      const x = rel ? cx + a[0] : a[0];
      const y = rel ? cy + a[1] : a[1];
      if (up === "M") {
        out.push(["M", x, y]);
        sx = x;
        sy = y;
        lastC = lastQ = undefined;
      } else if (up === "L") {
        out.push(["L", x, y]);
        lastC = lastQ = undefined;
      } else {
        const q: [number, number] = lastQ ? [2 * cx - lastQ[0], 2 * cy - lastQ[1]] : [cx, cy];
        out.push(["C", cx + (2 / 3) * (q[0] - cx), cy + (2 / 3) * (q[1] - cy), x + (2 / 3) * (q[0] - x), y + (2 / 3) * (q[1] - y), x, y]);
        lastQ = q;
        lastC = undefined;
      }
      cx = x;
      cy = y;
    } else if (up === "H" || up === "V") {
      const a = args(1);
      if (!a) { ok = false; break; }
      const x = up === "H" ? (rel ? cx + a[0] : a[0]) : cx;
      const y = up === "V" ? (rel ? cy + a[0] : a[0]) : cy;
      out.push(["L", x, y]);
      cx = x;
      cy = y;
      lastC = lastQ = undefined;
    } else if (up === "C" || up === "S") {
      const a = args(up === "C" ? 6 : 4);
      if (!a) { ok = false; break; }
      const o = (v: number, base: number): number => (rel ? base + v : v);
      let x1: number;
      let y1: number;
      let k = 0;
      if (up === "C") {
        x1 = o(a[0], cx);
        y1 = o(a[1], cy);
        k = 2;
      } else {
        [x1, y1] = lastC ? [2 * cx - lastC[0], 2 * cy - lastC[1]] : [cx, cy];
      }
      const x2 = o(a[k], cx);
      const y2 = o(a[k + 1], cy);
      const x = o(a[k + 2], cx);
      const y = o(a[k + 3], cy);
      out.push(["C", x1, y1, x2, y2, x, y]);
      lastC = [x2, y2];
      lastQ = undefined;
      cx = x;
      cy = y;
    } else if (up === "Q") {
      const a = args(4);
      if (!a) { ok = false; break; }
      const qx = rel ? cx + a[0] : a[0];
      const qy = rel ? cy + a[1] : a[1];
      const x = rel ? cx + a[2] : a[2];
      const y = rel ? cy + a[3] : a[3];
      out.push(["C", cx + (2 / 3) * (qx - cx), cy + (2 / 3) * (qy - cy), x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), x, y]);
      lastQ = [qx, qy];
      lastC = undefined;
      cx = x;
      cy = y;
    } else if (up === "A") {
      const r = args(3);
      const large = r ? flag() : undefined;
      const sweep = r ? flag() : undefined;
      const e = r && large !== undefined && sweep !== undefined ? args(2) : undefined;
      if (!r || !e) { ok = false; break; }
      const x = rel ? cx + e[0] : e[0];
      const y = rel ? cy + e[1] : e[1];
      out.push(...arcToCubics(cx, cy, r[0], r[1], r[2], large as boolean, sweep as boolean, x, y));
      cx = x;
      cy = y;
      lastC = lastQ = undefined;
    }
    if (out.length > SVG_LIMITS.maxSegments) { ok = false; break; }
  }
  return { commands: out, ok };
}

const KAPPA = 0.5522847498;

function ellipsePath(cx: number, cy: number, rx: number, ry: number): PathCmd[] {
  const kx = rx * KAPPA;
  const ky = ry * KAPPA;
  return [
    ["M", cx + rx, cy],
    ["C", cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry],
    ["C", cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy],
    ["C", cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry],
    ["C", cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy],
    ["Z"],
  ];
}

function rectPath(x: number, y: number, w: number, h: number, rxIn: number, ryIn: number): PathCmd[] {
  const rx = Math.min(Math.max(0, rxIn), w / 2);
  const ry = Math.min(Math.max(0, ryIn), h / 2);
  if (rx === 0 || ry === 0) return [["M", x, y], ["L", x + w, y], ["L", x + w, y + h], ["L", x, y + h], ["Z"]];
  const kx = rx * KAPPA;
  const ky = ry * KAPPA;
  return [
    ["M", x + rx, y],
    ["L", x + w - rx, y],
    ["C", x + w - rx + kx, y, x + w, y + ry - ky, x + w, y + ry],
    ["L", x + w, y + h - ry],
    ["C", x + w, y + h - ry + ky, x + w - rx + kx, y + h, x + w - rx, y + h],
    ["L", x + rx, y + h],
    ["C", x + rx - kx, y + h, x, y + h - ry + ky, x, y + h - ry],
    ["L", x, y + ry],
    ["C", x, y + ry - ky, x + rx - kx, y, x + rx, y],
    ["Z"],
  ];
}

function boxOf(commands: readonly PathCmd[]): readonly [number, number, number, number] {
  let l = Infinity;
  let t = Infinity;
  let r = -Infinity;
  let b = -Infinity;
  for (const c of commands) {
    for (let k = 1; k + 1 < c.length; k += 2) {
      const x = c[k] as number;
      const y = c[k + 1] as number;
      if (x < l) l = x;
      if (x > r) r = x;
      if (y < t) t = y;
      if (y > b) b = y;
    }
  }
  return l === Infinity ? [0, 0, 0, 0] : [l, t, r, b];
}

// ---- style -------------------------------------------------------------------------------------

const DEFAULT_STYLE: SvgStyle = {
  fill: { kind: "color", css: "#000000", alpha: 1 },
  stroke: { kind: "none" },
  strokeWidth: 1,
  opacity: 1,
  fillOpacity: 1,
  strokeOpacity: 1,
  lineCap: "butt",
  lineJoin: "miter",
  dash: [],
  evenOdd: false,
  fontSize: 16,
  fontFamily: "sans",
  bold: false,
  anchor: "start",
};

const STYLE_PROPERTIES = new Set(["clip-path", "filter",
  "fill", "stroke", "stroke-width", "opacity", "fill-opacity", "stroke-opacity", "stroke-linecap", "stroke-linejoin", "stroke-dasharray", "fill-rule",
  "font-size", "font-family", "font-weight", "text-anchor", "color", "display", "visibility",
]);

function readPaint(value: string, notes: Set<string>): Paint | undefined {
  const t = value.trim();
  if (t === "none") return { kind: "none" };
  if (t.toLowerCase() === "currentcolor") return { kind: "current" };
  const url = /^url\(\s*['"]?#([^'")\s]+)['"]?\s*\)/.exec(t);
  if (url) return { kind: "gradient", id: url[1] };
  const c = parseColor(t);
  if (c) return { kind: "color", css: c.css, alpha: c.alpha };
  notes.add(`colour:${t.slice(0, 24)}`);
  return undefined;
}

/** The style an element has: what its parent had, then its attributes, then its `style=""`. */
function styleOf(node: XmlNode, parent: SvgStyle, notes: Set<string>): { style: SvgStyle; hidden: boolean } {
  const props: Record<string, string> = {};
  for (const [name, value] of Object.entries(node.attrs)) if (STYLE_PROPERTIES.has(name)) props[name] = value;
  const inline = node.attrs.style;
  if (inline) {
    for (const part of inline.split(";")) {
      const colon = part.indexOf(":");
      if (colon < 0) continue;
      const name = part.slice(0, colon).trim().toLowerCase();
      const value = part.slice(colon + 1).trim();
      if (STYLE_PROPERTIES.has(name)) props[name] = value;
      else if (name !== "") notes.add(`css:${name}`);
    }
  }
  const style: SvgStyle = { ...parent };
  let hidden = false;
  const num = (v: string | undefined, fallback: number): number => {
    const x = v === undefined ? NaN : parseFloat(v);
    return Number.isFinite(x) ? x : fallback;
  };
  if (props.fill !== undefined) style.fill = readPaint(props.fill, notes) ?? style.fill;
  if (props.stroke !== undefined) style.stroke = readPaint(props.stroke, notes) ?? style.stroke;
  if (props["stroke-width"] !== undefined) style.strokeWidth = Math.max(0, length(props["stroke-width"], 100, style.strokeWidth));
  if (props.opacity !== undefined) style.opacity = style.opacity * Math.min(1, Math.max(0, num(props.opacity, 1)));
  if (props["fill-opacity"] !== undefined) style.fillOpacity = Math.min(1, Math.max(0, num(props["fill-opacity"], 1)));
  if (props["stroke-opacity"] !== undefined) style.strokeOpacity = Math.min(1, Math.max(0, num(props["stroke-opacity"], 1)));
  if (props["stroke-linecap"] === "butt" || props["stroke-linecap"] === "round" || props["stroke-linecap"] === "square") style.lineCap = props["stroke-linecap"];
  if (props["stroke-linejoin"] === "miter" || props["stroke-linejoin"] === "round" || props["stroke-linejoin"] === "bevel") style.lineJoin = props["stroke-linejoin"];
  if (props["stroke-dasharray"] !== undefined) style.dash = props["stroke-dasharray"].trim() === "none" ? [] : numbers(props["stroke-dasharray"]).filter((v) => v >= 0).slice(0, 8);
  if (props["fill-rule"] !== undefined) style.evenOdd = props["fill-rule"].trim() === "evenodd";
  if (props["font-size"] !== undefined) style.fontSize = Math.max(1, length(props["font-size"], style.fontSize, style.fontSize));
  if (props["font-family"] !== undefined) {
    const f = props["font-family"].toLowerCase();
    style.fontFamily = /mono|courier|consolas/.test(f) ? "mono" : /impact|black|display/.test(f) ? "display" : /serif/.test(f) && !/sans/.test(f) ? "serif" : /georgia|times|garamond/.test(f) ? "serif" : "sans";
  }
  if (props["font-weight"] !== undefined) style.bold = /bold|[6-9]00/.test(props["font-weight"]);
  if (props["text-anchor"] === "start" || props["text-anchor"] === "middle" || props["text-anchor"] === "end") style.anchor = props["text-anchor"];
  if (props.color !== undefined) {
    const c = parseColor(props.color);
    if (c) {
      // `color` only matters as what currentColor means: store it on the paints that already point at it
      if (style.fill.kind === "current") style.fill = { kind: "color", css: c.css, alpha: c.alpha };
      if (style.stroke.kind === "current") style.stroke = { kind: "color", css: c.css, alpha: c.alpha };
    }
  }
  if (props.display === "none" || props.visibility === "hidden") hidden = true;
  return { style, hidden };
}

// ---- the whole document --------------------------------------------------------------------------

const IGNORED_QUIETLY = new Set(["title", "desc", "metadata", "sodipodi:namedview"]);
const LEFT_OUT = new Set(["mask", "marker", "symbol", "use", "image", "style", "script", "foreignObject", "animate", "animateTransform", "animateMotion", "set", "switch", "view", "font", "iframe", "object", "embed", "feGaussianBlur", "feOffset", "feBlend", "feColorMatrix", "feFlood", "feMerge", "feComposite", "feDropShadow"]);

const WARNINGS: Readonly<Record<string, [string, string]>> = {
  doctype: ["A DOCTYPE line was skipped.", "Start the SVG at the <svg> tag."],
};

/** Reads SVG text into drawing instructions. Never throws. */
export function parseSvg(source: string): SvgResult {
  const issues: SvgIssue[] = [];
  const notes = new Set<string>();
  const fail = (code: string, message: string, fix: string): SvgResult => ({ issues: [{ severity: "error", code, message, fix }] });
  if (typeof source !== "string" || source.trim() === "") return fail("svg-empty", "The SVG text is empty.", `Write a complete SVG, for example <svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="#e4572e"/></svg>.`);
  if (source.length > SVG_LIMITS.maxChars) return fail("svg-too-long", `The SVG is ${source.length} characters; the limit is ${SVG_LIMITS.maxChars}.`, "Draw it with fewer, simpler shapes.");
  const parsed = parseXml(source, notes);
  if (!parsed.root) return fail("svg-not-xml", `The SVG is not well-formed: ${parsed.error ?? "it could not be read"}`, `Check that every tag is closed (<path .../> or <g>...</g>) and every attribute value is in quotes.`);
  const root = parsed.root;
  if (root.name !== "svg") return fail("svg-no-root", `The text starts with <${root.name}>, not <svg>.`, `Wrap the drawing in <svg viewBox="0 0 100 100"> ... </svg>.`);

  // the size of the picture's own space
  let minX = 0;
  let minY = 0;
  let width = 0;
  let height = 0;
  const viewBox = root.attrs.viewBox ?? root.attrs.viewbox;
  if (viewBox) {
    const v = numbers(viewBox);
    if (v.length === 4 && v[2] > 0 && v[3] > 0) [minX, minY, width, height] = v;
    else notes.add("viewBox");
  }
  if (!(width > 0 && height > 0)) {
    width = length(root.attrs.width, 100, 0);
    height = length(root.attrs.height, 100, 0);
    if (!(width > 0 && height > 0)) {
      width = 100;
      height = 100;
      issues.push({ severity: "warning", code: "svg-no-size", message: `The <svg> has no viewBox, so a 100 by 100 picture was assumed.`, fix: `Add viewBox="0 0 W H" to the <svg> tag, where W and H are the width and height your coordinates use.` });
    }
  }

  let items: SvgItem[] = [];
  const patterns: Record<string, SvgPattern> = {};
  const refNodes = new Map<string, XmlNode>();
  const gradients: Record<string, SvgGradient> = {};
  const gradientNodes = new Map<string, XmlNode>();
  const collect = (node: XmlNode): void => {
    if ((node.name === "linearGradient" || node.name === "radialGradient") && node.attrs.id) gradientNodes.set(node.attrs.id, node);
    if ((node.name === "clipPath" || node.name === "pattern" || node.name === "filter") && node.attrs.id) refNodes.set(node.attrs.id, node);
    node.children.forEach(collect);
  };
  collect(root);
  const readGradient = (id: string, depth = 0): SvgGradient | undefined => {
    const node = gradientNodes.get(id);
    if (!node || depth > 4) return undefined;
    const linear = node.name === "linearGradient";
    const box = (node.attrs.gradientUnits ?? "objectBoundingBox") !== "userSpaceOnUse";
    const whole = (axis: "x" | "y" | "r"): number => (box ? 1 : axis === "x" ? width : axis === "y" ? height : Math.hypot(width, height) / Math.SQRT2);
    const stops: SvgStop[] = [];
    let source: XmlNode | undefined = node;
    for (let hops = 0; source && stops.length === 0 && hops < 5; hops++) {
      for (const child of source.children) {
        if (child.name !== "stop") continue;
        const props: Record<string, string> = { ...child.attrs };
        for (const part of (child.attrs.style ?? "").split(";")) {
          const colon = part.indexOf(":");
          if (colon > 0) props[part.slice(0, colon).trim().toLowerCase()] = part.slice(colon + 1).trim();
        }
        const colour = parseColor(props["stop-color"] ?? "#000000") ?? { css: "#000000", alpha: 1 };
        const op = props["stop-opacity"] !== undefined ? parseFloat(props["stop-opacity"]) : 1;
        const offset = length(child.attrs.offset, 1, 0);
        stops.push({ offset: Math.min(1, Math.max(0, child.attrs.offset?.trim().endsWith("%") ? offset : offset)), css: colour.css, alpha: colour.alpha * (Number.isFinite(op) ? Math.min(1, Math.max(0, op)) : 1) });
      }
      const href: string | undefined = source.attrs["xlink:href"] ?? source.attrs.href;
      source = stops.length === 0 && href?.startsWith("#") ? gradientNodes.get(href.slice(1)) : undefined;
    }
    if (stops.length === 0) return undefined;
    if (node.attrs.gradientTransform) notes.add("gradientTransform");
    const coords: [number, number, number, number] = linear
      ? [length(node.attrs.x1, whole("x"), 0), length(node.attrs.y1, whole("y"), 0), length(node.attrs.x2, whole("x"), box ? 1 : width), length(node.attrs.y2, whole("y"), 0)]
      : [length(node.attrs.cx, whole("x"), box ? 0.5 : width / 2), length(node.attrs.cy, whole("y"), box ? 0.5 : height / 2), length(node.attrs.r, whole("r"), box ? 0.5 : Math.min(width, height) / 2), 0];
    return { id, type: linear ? "linear" : "radial", box, coords, stops: stops.sort((a, b) => a.offset - b.offset) };
  };

  const addPath = (commands: PathCmd[], matrix: Matrix, style: SvgStyle): void => {
    if (commands.length === 0) return;
    items.push({ kind: "path", commands, matrix, style, box: boxOf(commands), ...active });
  };
  const wantedGradient = (paint: Paint): void => {
    if (paint.kind !== "gradient" || gradients[paint.id] || patterns[paint.id]) return;
    if (refNodes.get(paint.id)?.name === "pattern") {
      readPattern(paint.id);
      return;
    }
    if (Object.keys(gradients).length >= SVG_LIMITS.maxGradients) {
      notes.add("gradient-limit");
      return;
    }
    const g = readGradient(paint.id);
    if (g) gradients[paint.id] = g;
    else notes.add(`gradient:${paint.id}`);
  };

  let active: SvgEffects = {};
  let insideDefinition = 0;
  /** The shapes inside a clipPath or pattern, read by the same reader as the picture. */
  const shapesOf = (node: XmlNode, base: Matrix, depth: number): SvgPath[] => {
    const keep = items;
    const effects = active;
    items = [];
    insideDefinition++;
    for (const child of node.children) walk(child, base, DEFAULT_STYLE, depth + 1, {});
    insideDefinition--;
    const found = items.filter((item): item is SvgPath => item.kind === "path");
    items = keep;
    active = effects;
    return found;
  };
  const refOf = (node: XmlNode, name: string): XmlNode | undefined => {
    const inline = (node.attrs.style ?? "").split(";").find((part) => part.trim().toLowerCase().startsWith(`${name}:`));
    const value = inline ? inline.slice(inline.indexOf(":") + 1) : node.attrs[name];
    const id = /url\(\s*["']?#([^"')\s]+)/.exec(value ?? "")?.[1];
    return id ? refNodes.get(id) : undefined;
  };
  const amount = (value: string, fallback: number): number => {
    const n = parseFloat(value);
    return Number.isFinite(n) ? Math.max(-1000, Math.min(1000, n)) : fallback;
  };
  const effectsFor = (node: XmlNode, matrix: Matrix, inherited: SvgEffects, depth: number): SvgEffects => {
    const effects: SvgEffects = { ...inherited };
    if (insideDefinition > 0) return effects;
    const clip = refOf(node, "clip-path");
    if (clip?.name === "clipPath" && depth < 8) {
      const base = multiply(matrix, parseTransform(clip.attrs.transform, notes));
      const paths = shapesOf(clip, base, depth).map((p) => ({ commands: p.commands, matrix: p.matrix }));
      effects.clips = [...(inherited.clips ?? []), { paths, evenOdd: clip.attrs["clip-rule"] === "evenodd" }];
    }
    const filter = refOf(node, "filter");
    for (const step of filter?.name === "filter" ? filter.children : []) {
      const blur = Math.max(0, amount(step.attrs.stdDeviation ?? "0", 0));
      if (step.name === "feGaussianBlur") effects.blur = blur;
      else if (step.name === "feDropShadow") {
        const colour = parseColor(step.attrs["flood-color"] ?? "#000000") ?? { css: "#000000", alpha: 1 };
        effects.shadow = { dx: amount(step.attrs.dx ?? "2", 2), dy: amount(step.attrs.dy ?? "2", 2), blur, css: colour.css, alpha: colour.alpha * amount(step.attrs["flood-opacity"] ?? "1", 1) };
      } else notes.add(`unknown:${step.name}`);
    }
    return effects;
  };
  const readPattern = (id: string): void => {
    const node = refNodes.get(id);
    if (!node || Object.keys(patterns).length >= SVG_LIMITS.maxGradients) return;
    const box = (node.attrs.patternUnits ?? "objectBoundingBox") !== "userSpaceOnUse";
    const read = (name: string, whole: number): number => length(node.attrs[name], box ? 1 : whole, 0);
    // entered before its shapes are read, so a pattern that fills itself cannot recurse
    patterns[id] = { id, box, x: 0, y: 0, width: 0, height: 0, matrix: IDENTITY, items: [] };
    patterns[id] = { id, box, x: read("x", width), y: read("y", height), width: read("width", width), height: read("height", height), matrix: parseTransform(node.attrs.patternTransform, notes), items: shapesOf(node, IDENTITY, 0).slice(0, 32) };
  };

  const walk = (node: XmlNode, parentMatrix: Matrix, parentStyle: SvgStyle, depth: number, inherited: SvgEffects = {}): void => {
    const { style, hidden } = styleOf(node, parentStyle, notes);
    if (hidden) return;
    const matrix = multiply(parentMatrix, parseTransform(node.attrs.transform, notes));
    const attrNumber = (name: string, whole: number, fallback = 0): number => length(node.attrs[name], whole, fallback);
    const effects = node.name === "clipPath" || node.name === "pattern" || node.name === "filter" ? inherited : effectsFor(node, matrix, inherited, depth);
    active = effects;
    switch (node.name) {
      case "svg":
        if (depth > 0) notes.add("nested-svg");
        for (const child of node.children) walk(child, matrix, style, depth + 1, effects);
        return;
      case "g":
      case "a":
        for (const child of node.children) walk(child, matrix, style, depth + 1, effects);
        return;
      case "defs":
      case "linearGradient":
      case "radialGradient":
      case "stop":
      case "clipPath":
      case "pattern":
      case "filter":
        return;
      case "path": {
        const { commands, ok } = parsePathData(node.attrs.d ?? "");
        if (!ok) notes.add("path-data");
        addPath(commands, matrix, style);
        break;
      }
      case "rect":
        addPath(rectPath(attrNumber("x", width), attrNumber("y", height), attrNumber("width", width), attrNumber("height", height), attrNumber("rx", width, node.attrs.ry === undefined ? 0 : attrNumber("ry", height)), attrNumber("ry", height, node.attrs.rx === undefined ? 0 : attrNumber("rx", width))), matrix, style);
        break;
      case "circle": {
        const r = attrNumber("r", Math.hypot(width, height) / Math.SQRT2);
        if (r > 0) addPath(ellipsePath(attrNumber("cx", width), attrNumber("cy", height), r, r), matrix, style);
        break;
      }
      case "ellipse": {
        const rx = attrNumber("rx", width);
        const ry = attrNumber("ry", height);
        if (rx > 0 && ry > 0) addPath(ellipsePath(attrNumber("cx", width), attrNumber("cy", height), rx, ry), matrix, style);
        break;
      }
      case "line":
        // a line has no inside: it is only ever stroked
        addPath([["M", attrNumber("x1", width), attrNumber("y1", height)], ["L", attrNumber("x2", width), attrNumber("y2", height)]], matrix, { ...style, fill: { kind: "none" } });
        break;
      case "polyline":
      case "polygon": {
        const p = numbers(node.attrs.points ?? "");
        const commands: PathCmd[] = [];
        for (let k = 0; k + 1 < p.length; k += 2) commands.push([k === 0 ? "M" : "L", p[k], p[k + 1]] as PathCmd);
        if (node.name === "polygon" && commands.length > 0) commands.push(["Z"]);
        addPath(commands, matrix, style);
        break;
      }
      case "text": {
        const text = node.text.replace(/\s+/g, " ").trim().slice(0, SVG_LIMITS.maxTextChars);
        if (text !== "") items.push({ kind: "text", text, x: attrNumber("x", width), y: attrNumber("y", height), matrix, style, ...effects });
        return;
      }
      default:
        if (LEFT_OUT.has(node.name)) notes.add(`element:${node.name}`);
        else if (!IGNORED_QUIETLY.has(node.name)) notes.add(`unknown:${node.name}`);
        return;
    }
    // for shapes: a gradient fill or stroke must be readable
    wantedGradient(style.fill);
    wantedGradient(style.stroke);
  };
  walk(root, IDENTITY, DEFAULT_STYLE, 0);

  let segments = 0;
  for (const item of items) if (item.kind === "path") segments += item.commands.length;
  if (segments > SVG_LIMITS.maxSegments) return fail("svg-too-complex", `The SVG has ${segments} path segments; the limit is ${SVG_LIMITS.maxSegments}.`, "Use fewer, simpler paths.");

  for (const note of notes) {
    const [kind, what = ""] = note.split(/:(.*)/s);
    if (kind === "doctype") issues.push({ severity: "warning", code: "svg-doctype", message: WARNINGS.doctype[0], fix: WARNINGS.doctype[1] });
    else if (kind === "element") issues.push({ severity: "warning", code: "svg-left-out", message: `<${what}> is not supported and was left out.`, fix: `Draw it with plain shapes, fills, strokes and gradients instead.` });
    else if (kind === "unknown") issues.push({ severity: "warning", code: "svg-unknown-element", message: `<${what}> is not an SVG element this app draws, so it was left out.`, fix: `Use path, rect, circle, ellipse, line, polyline, polygon, text or g.` });
    else if (kind === "css") issues.push({ severity: "warning", code: "svg-left-out", message: `The style property "${what}" is not supported and was left out.`, fix: `Use fill, stroke, stroke-width, opacity or the other basic properties.` });
    else if (kind === "transform") issues.push({ severity: "warning", code: "svg-left-out", message: `The transform "${what}" is not supported and was left out.`, fix: `Use translate, scale, rotate, skewX, skewY or matrix.` });
    else if (kind === "colour") issues.push({ severity: "warning", code: "svg-bad-colour", message: `"${what}" is not a colour this app reads, so the shape keeps its previous colour.`, fix: `Use a hex colour like #e4572e, rgb(228,87,46) or a basic name like red.` });
    else if (kind === "gradient") issues.push({ severity: "warning", code: "svg-bad-gradient", message: `The gradient "${what}" was not found or has no <stop> colours, so that fill was left out.`, fix: `Put <linearGradient id="${what}"> with <stop offset="0" stop-color="#..."/> elements inside <defs>.` });
    else if (kind === "gradient-limit") issues.push({ severity: "warning", code: "svg-too-many-gradients", message: `More than ${SVG_LIMITS.maxGradients} gradients; the extra ones were left out.`, fix: "Use fewer gradients." });
    else if (kind === "gradientTransform") issues.push({ severity: "warning", code: "svg-left-out", message: "gradientTransform is not supported and was left out.", fix: "Set the gradient's x1, y1, x2, y2 instead." });
    else if (kind === "path-data") issues.push({ severity: "warning", code: "svg-bad-path", message: `A path's "d" has a mistake, so only the part before it is drawn.`, fix: `Check the path commands (M, L, C, Q, A, Z...) and that each has the right number of numbers.` });
    else if (kind === "nested-svg") issues.push({ severity: "warning", code: "svg-nested", message: "A nested <svg> was drawn as a plain group, without its own viewBox.", fix: "Use <g transform=\"translate(x,y) scale(s)\"> to place a sub-drawing." });
    else if (kind === "viewBox") issues.push({ severity: "warning", code: "svg-bad-viewbox", message: `The viewBox is not four numbers with a positive width and height, so it was ignored.`, fix: `Write viewBox="0 0 W H".` });
  }
  if (items.length === 0) issues.push({ severity: "warning", code: "svg-empty-picture", message: "The SVG has nothing to draw.", fix: "Add shapes such as <circle>, <rect> or <path>." });
  return { doc: { minX, minY, width, height, items, gradients, patterns }, issues };
}

const CACHE_SIZE = 16;
const cache = new Map<string, SvgResult>();
/** `parseSvg` remembered by text, so drawing the same picture on every frame reads it once. */
export function parseSvgCached(source: string): SvgResult {
  const hit = cache.get(source);
  if (hit) return hit;
  const result = parseSvg(source);
  if (cache.size >= CACHE_SIZE) cache.delete(cache.keys().next().value as string);
  cache.set(source, result);
  return result;
}

// ---- layer placement -----------------------------------------------------------------------------

/** Where a picture of `doc` goes in a box `w` by `h` (it keeps its shape and is centred): scale and the shift of the viewBox's corner. */
export function fitSvg(doc: Pick<SvgDoc, "minX" | "minY" | "width" | "height">, w: number, h: number): { scale: number; x: number; y: number } {
  const scale = Math.min(w / doc.width, h / doc.height);
  return { scale, x: (w - doc.width * scale) / 2 - doc.minX * scale, y: (h - doc.height * scale) / 2 - doc.minY * scale };
}
