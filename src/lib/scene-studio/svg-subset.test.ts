import test from "node:test";
import assert from "node:assert/strict";
import { drawLayers } from "./compose2d.ts";
import type { Ctx2D } from "./compose2d.ts";
import { frameStateAt } from "./frame-state.ts";
import { fitSvg, multiply, parseColor, parsePathData, parseSvg, parseSvgCached, SVG_LIMITS } from "./svg-subset.ts";
import type { PathCmd } from "./svg-subset.ts";
import { LAYER_TYPES } from "./constants.ts";
import { parseScene, validateScene } from "./index.ts";
import type { Scene } from "./types.ts";

const codes = (text: string) => parseSvg(text).issues.map((i) => `${i.severity}:${i.code}`);
const wrap = (inner: string, attrs = `viewBox="0 0 100 100"`) => `<svg ${attrs}>${inner}</svg>`;

test("colours: names, short and long hex, rgb(), rgba() and hsl() all become #rrggbb with an opacity", () => {
  assert.deepEqual(parseColor("red"), { css: "#ff0000", alpha: 1 });
  assert.deepEqual(parseColor("#0f8"), { css: "#00ff88", alpha: 1 });
  assert.deepEqual(parseColor("#112233"), { css: "#112233", alpha: 1 });
  assert.deepEqual(parseColor("rgb(255, 0, 128)"), { css: "#ff0080", alpha: 1 });
  assert.deepEqual(parseColor("rgba(0,0,0,.5)"), { css: "#000000", alpha: 0.5 });
  assert.deepEqual(parseColor("hsl(120, 100%, 50%)"), { css: "#00ff00", alpha: 1 });
  assert.equal(parseColor("transparent")?.alpha, 0);
  assert.equal(parseColor("not-a-colour"), undefined);
  assert.equal(parseColor("#12"), undefined);
});

test("path data: relative commands, implicit repeats, H/V and Z", () => {
  const { commands, ok } = parsePathData("M10 10 h20 v20 H10 Z m5 5 l1 1 2 2");
  assert.equal(ok, true);
  assert.deepEqual(commands, [["M", 10, 10], ["L", 30, 10], ["L", 30, 30], ["L", 10, 30], ["Z"], ["M", 15, 15], ["L", 16, 16], ["L", 18, 18]]);
  // numbers written tightly, like minifiers do
  assert.deepEqual(parsePathData("M.5.5L1-1").commands, [["M", 0.5, 0.5], ["L", 1, -1]]);
});

test("path data: a quadratic curve becomes the equal cubic; S and T reflect the previous control point", () => {
  const q = parsePathData("M0 0 Q 30 60 60 0").commands[1] as Extract<PathCmd, readonly ["C", ...number[]]>;
  assert.deepEqual(q.slice(1).map((v) => Math.round((v as number) * 1000) / 1000), [20, 40, 40, 40, 60, 0]);
  const s = parsePathData("M0 0 C 0 10 10 20 20 20 S 40 10 40 0").commands[2] as Extract<PathCmd, readonly ["C", ...number[]]>;
  assert.deepEqual(s.slice(1, 3), [30, 20]); // reflection of (10,20) about (20,20)
});

test("path data: an arc ends exactly where it was told and passes through the right side", () => {
  const { commands } = parsePathData("M0 0 A 10 10 0 0 1 20 0");
  assert.equal(commands.length, 3); // a half turn is two quarter turns
  const last = commands[commands.length - 1] as readonly [string, ...number[]];
  assert.deepEqual([last[5], last[6]].map((v) => Math.abs(Math.round((v as number) * 1e6) / 1e6)), [20, 0]);
  const mid = commands[1] as readonly [string, ...number[]];
  assert.ok(Math.abs((mid[5] as number) - 10) < 1e-6 && Math.abs((mid[6] as number) + 10) < 1e-6, "sweep=1 from (0,0) to (20,0) goes over the top (y negative)");
  // radii too small are scaled up, as SVG says
  const small = parsePathData("M0 0 A 1 1 0 0 1 20 0").commands.at(-1) as readonly [string, ...number[]];
  assert.ok(Math.abs((small[5] as number) - 20) < 1e-6);
  // a zero radius is a straight line
  assert.deepEqual(parsePathData("M0 0 A 0 5 0 0 1 20 0").commands[1], ["L", 20, 0]);
});

test("path data: a mistake keeps what came before it and reports it", () => {
  const r = parsePathData("M0 0 L 10 10 L x");
  assert.equal(r.ok, false);
  assert.equal(r.commands.length, 2);
  assert.equal(parsePathData("L 5 5").ok, false); // no moveto first... a path starts with a command letter, not a number
});

test("the basic shapes become paths; rounded rects and ellipses use curves", () => {
  const r = parseSvg(wrap(`<rect x="1" y="2" width="30" height="20"/><rect width="30" height="20" rx="5"/><circle cx="50" cy="50" r="10"/><ellipse cx="20" cy="20" rx="10" ry="5"/><line x1="0" y1="0" x2="10" y2="10" stroke="red"/><polygon points="0,0 10,0 5,8"/><polyline points="0,0 10,0 5,8" fill="none" stroke="#000"/>`));
  assert.equal(r.issues.length, 0);
  assert.equal(r.doc!.items.length, 7);
  const kinds = r.doc!.items.map((i) => (i.kind === "path" ? i.commands.map((c) => c[0]).join("") : "text"));
  assert.equal(kinds[0], "MLLLZ");
  assert.match(kinds[1], /C/);
  assert.match(kinds[2], /^MCCCCZ$/);
  const line = r.doc!.items[4];
  assert.equal(line.kind === "path" && line.style.fill.kind, "none", "a line has no inside to fill");
});

test("groups pass their style and transform down; the child can override", () => {
  const r = parseSvg(wrap(`<g fill="blue" stroke="red" stroke-width="3" transform="translate(10,20)"><rect width="5" height="5"/><circle r="2" fill="#00ff00" transform="scale(2)"/></g>`));
  const [a, b] = r.doc!.items;
  assert.ok(a.kind === "path" && b.kind === "path");
  assert.deepEqual(a.matrix, [1, 0, 0, 1, 10, 20]);
  assert.deepEqual(b.matrix, [2, 0, 0, 2, 10, 20]);
  assert.deepEqual(a.style.fill, { kind: "color", css: "#0000ff", alpha: 1 });
  assert.deepEqual(b.style.fill, { kind: "color", css: "#00ff00", alpha: 1 });
  assert.equal(a.style.strokeWidth, 3);
});

test("transform lists apply right to left; rotate about a point; unknown ones are reported", () => {
  const m = multiply([1, 0, 0, 1, 10, 0], [2, 0, 0, 2, 0, 0]);
  assert.deepEqual(m, [2, 0, 0, 2, 10, 0]); // scale first, then move
  const r = parseSvg(wrap(`<rect width="1" height="1" transform="rotate(90 10 10)"/>`));
  const rect = r.doc!.items[0];
  assert.ok(rect.kind === "path");
  const [a, b, c, d, e, f] = rect.matrix.map((v) => Math.round(v * 1e6) / 1e6);
  assert.deepEqual([a, b, c, d, e, f], [0, 1, -1, 0, 20, 0]);
  assert.ok(codes(wrap(`<rect width="1" height="1" transform="wobble(3)"/>`)).includes("warning:svg-left-out"));
});

test("style=\"\" and presentation attributes are both read; the style attribute wins", () => {
  const r = parseSvg(wrap(`<rect width="5" height="5" fill="red" style="fill:#00f; stroke: black; stroke-width: 2; opacity:.5; stroke-dasharray: 4 2"/>`));
  const item = r.doc!.items[0];
  assert.ok(item.kind === "path");
  assert.deepEqual(item.style.fill, { kind: "color", css: "#0000ff", alpha: 1 });
  assert.equal(item.style.strokeWidth, 2);
  assert.equal(item.style.opacity, 0.5);
  assert.deepEqual(item.style.dash, [4, 2]);
});

test("gradients: stops, units and href inheritance", () => {
  const r = parseSvg(wrap(`<defs><linearGradient id="a" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#f00"/><stop offset="100%" stop-color="#00f" stop-opacity=".5"/></linearGradient><radialGradient id="b" href="#a" cx="50%" cy="50%" r="50%"/></defs><rect width="100" height="50" fill="url(#a)"/><circle cx="50" cy="50" r="40" fill="url(#b)"/>`));
  assert.equal(r.issues.length, 0, JSON.stringify(r.issues));
  const a = r.doc!.gradients.a;
  assert.equal(a.type, "linear");
  assert.equal(a.box, true);
  assert.deepEqual(a.stops.map((s) => [s.offset, s.css, s.alpha]), [[0, "#ff0000", 1], [1, "#0000ff", 0.5]]);
  const b = r.doc!.gradients.b;
  assert.equal(b.type, "radial");
  assert.equal(b.stops.length, 2, "stops come from the gradient it points at");
  assert.deepEqual(b.coords, [0.5, 0.5, 0.5, 0]);
  const missing = parseSvg(wrap(`<rect width="5" height="5" fill="url(#nope)"/>`));
  assert.ok(missing.issues.some((i) => i.code === "svg-bad-gradient"));
});

test("text: collected with its position, size and anchor", () => {
  const r = parseSvg(wrap(`<text x="50" y="60" font-size="12" font-family="Georgia, serif" font-weight="bold" text-anchor="middle" fill="#123456">Hello <tspan>big</tspan> &amp; world</text>`));
  const t = r.doc!.items[0];
  assert.ok(t.kind === "text");
  assert.equal(t.text, "Hello big & world");
  assert.equal(t.style.fontSize, 12);
  assert.equal(t.style.fontFamily, "serif");
  assert.equal(t.style.bold, true);
  assert.equal(t.style.anchor, "middle");
  assert.deepEqual([t.x, t.y], [50, 60]);
});

test("nothing active survives: scripts, links, images, <use>, <style>, filters and event attributes are left out", () => {
  const text = wrap(`<script>alert(1)</script><image href="https://evil.example/x.png"/><use href="#a"/><style>.a{fill:red}</style><mask id="f"/><foreignObject><div/></foreignObject><a href="javascript:alert(1)"><rect width="5" height="5" onclick="x()" class="a"/></a>`);
  const r = parseSvg(text);
  assert.equal(r.doc!.items.length, 1, "only the plain rectangle is kept");
  const kinds = r.issues.map((i) => i.message).join("\n");
  for (const name of ["script", "image", "use", "style", "mask", "foreignObject"]) assert.match(kinds, new RegExp(`<${name}>`), name);
  // nothing in the result carries the link, the handler or the address
  assert.doesNotMatch(JSON.stringify(r.doc), /evil|javascript|onclick|alert/);
});

test("a DOCTYPE is skipped and its entities are never expanded", () => {
  const r = parseSvg(`<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY a "AAAAAAAAAAAAAAAAAAAA"><!ENTITY b "&a;&a;&a;&a;">]><svg viewBox="0 0 10 10"><text x="1" y="5">&b;</text></svg>`);
  const t = r.doc!.items[0];
  assert.ok(t.kind === "text");
  assert.equal(t.text, "&b;");
});

test("malformed or hostile text gives a clear error and never throws", () => {
  const bad: Array<[string, string]> = [
    ["", "svg-empty"],
    ["   ", "svg-empty"],
    ["<html><body/></html>", "svg-no-root"],
    ["<svg><rect></svg>", "svg-not-xml"],
    ["<svg><rect width='1'/>", "svg-not-xml"],
    ["<svg><!-- never closed </svg>", "svg-not-xml"],
    ["<svg a=\"1><rect/></svg>", "svg-not-xml"],
    ["just words", "svg-not-xml"],
    ["<svg/><svg/>", "svg-not-xml"],
    ["x".repeat(SVG_LIMITS.maxChars + 1), "svg-too-long"],
    [`<svg>${"<g>".repeat(SVG_LIMITS.maxDepth + 4)}${"</g>".repeat(SVG_LIMITS.maxDepth + 4)}</svg>`, "svg-not-xml"],
    [`<svg>${"<rect width='1' height='1'/>".repeat(SVG_LIMITS.maxElements + 5)}</svg>`, "svg-not-xml"],
  ];
  for (const [text, code] of bad) {
    const r = parseSvg(text);
    assert.equal(r.doc, undefined, text.slice(0, 30));
    assert.equal(r.issues[0].severity, "error");
    assert.equal(r.issues[0].code, code, text.slice(0, 30));
    assert.ok(r.issues[0].fix.length > 0);
  }
  // not text at all
  assert.equal(parseSvg(undefined as unknown as string).issues[0].code, "svg-empty");
});

test("too many path segments is refused", () => {
  const d = "M0 0" + " L1 1".repeat(SVG_LIMITS.maxSegments + 10);
  const r = parseSvg(wrap(`<path d="${d}"/>`));
  assert.ok(r.doc === undefined || r.issues.some((i) => i.code === "svg-too-complex" || i.code === "svg-bad-path"));
});

test("size: viewBox, else width and height, else 100 by 100 with a warning", () => {
  assert.deepEqual([parseSvg(`<svg viewBox="10 20 300 150"><rect width="1" height="1"/></svg>`).doc!].map((d) => [d.minX, d.minY, d.width, d.height])[0], [10, 20, 300, 150]);
  assert.deepEqual([parseSvg(`<svg width="64" height="32"><rect width="1" height="1"/></svg>`).doc!].map((d) => [d.width, d.height])[0], [64, 32]);
  const none = parseSvg(`<svg><rect width="1" height="1"/></svg>`);
  assert.deepEqual([none.doc!.width, none.doc!.height], [100, 100]);
  assert.ok(none.issues.some((i) => i.code === "svg-no-size"));
});

test("fitSvg keeps the shape and centres it", () => {
  assert.deepEqual(fitSvg({ minX: 0, minY: 0, width: 100, height: 50 }, 200, 200), { scale: 2, x: 0, y: 50 });
  assert.deepEqual(fitSvg({ minX: 10, minY: 10, width: 100, height: 100 }, 100, 100), { scale: 1, x: -10, y: -10 });
});

test("parseSvgCached hands back the same result for the same text", () => {
  const text = wrap(`<rect width="5" height="5"/>`);
  assert.equal(parseSvgCached(text), parseSvgCached(text));
});

// ---- the scene format ----------------------------------------------------------------------------

const RED_DOT = `<svg viewBox="0 0 100 50"><circle cx="50" cy="25" r="20" fill="#e4572e"/></svg>`;

test("svg is a layer type", () => {
  assert.ok((LAYER_TYPES as readonly string[]).includes("svg"));
});

test("an svg layer with only its drawing fills the picture, centred, without stretching", () => {
  const r = validateScene({ version: "1.1", settings: { width: 1000, height: 1000 }, layers: [{ id: "pic", type: "svg", svg: RED_DOT }] });
  assert.equal(r.ok, true, JSON.stringify(r.issues));
  const l = r.scene!.layers[0];
  assert.deepEqual(l.position, [500, 500]);
  assert.deepEqual(l.size, [1000, 500]);
  assert.equal(l.svg, RED_DOT);
});

test("an svg layer with a size fits inside it; with a position it goes there", () => {
  const r = validateScene({ version: "1.1", layers: [{ id: "pic", type: "svg", svg: RED_DOT, position: [100, 200], size: [300, 300] }] });
  assert.equal(r.ok, true);
  assert.deepEqual(r.scene!.layers[0].position, [100, 200]);
  assert.deepEqual(r.scene!.layers[0].size, [300, 300]);
});

test("a missing or broken drawing is an error that says what to do; a left-out feature is only a warning", () => {
  const none = validateScene({ version: "1.1", layers: [{ id: "pic", type: "svg" }] });
  assert.equal(none.ok, false);
  assert.equal(none.issues[0].code, "missing-field");
  assert.equal(none.issues[0].path, "$.layers[0].svg");
  const broken = validateScene({ version: "1.1", layers: [{ id: "pic", type: "svg", svg: "<svg><rect></svg>" }] });
  assert.equal(broken.ok, false);
  assert.equal(broken.issues[0].code, "svg-not-xml");
  assert.equal(broken.issues[0].path, "$.layers[0].svg");
  assert.match(broken.issues[0].fix, /closed/);
  const filtered = validateScene({ version: "1.1", layers: [{ id: "pic", type: "svg", svg: wrap(`<mask id="f"/><rect width="9" height="9"/>`) }] });
  assert.equal(filtered.ok, true);
  assert.ok(filtered.issues.some((i) => i.severity === "warning" && i.code === "svg-left-out"));
  const tooLong = validateScene({ version: "1.1", layers: [{ id: "pic", type: "svg", svg: "x".repeat(SVG_LIMITS.maxChars + 1) }] });
  assert.equal(tooLong.ok, false);
});

test("`svg` on a layer of another type is ignored with a warning", () => {
  const r = validateScene({ version: "1.1", layers: [{ id: "box", type: "rect", svg: RED_DOT }] });
  assert.equal(r.ok, true);
  assert.equal(r.scene!.layers[0].svg, undefined);
  assert.ok(r.issues.some((i) => i.code === "svg-ignored"));
});

test("depth must be 0 to 1", () => {
  assert.equal(validateScene({ version: "1.1", layers: [{ id: "a", type: "rect", depth: 0.5 }] }).ok, true);
  assert.equal(validateScene({ version: "1.1", layers: [{ id: "a", type: "rect", depth: 2 }] }).ok, false);
  assert.equal(validateScene({ version: "1.1", layers: [{ id: "a", type: "rect", depth: "far" }] }).ok, false);
  assert.equal(validateScene({ version: "1.1", layers: [{ id: "a", type: "rect" }] }).scene!.layers[0].depth, undefined);
});

// ---- drawing -------------------------------------------------------------------------------------

/** A canvas stand-in that records every call and every property it is given. */
function recorder() {
  const log: string[] = [];
  const state: Record<string, unknown> = { globalAlpha: 1, font: "10px sans-serif" };
  const stack: Record<string, unknown>[] = [];
  const round = (v: unknown): unknown => (typeof v === "number" ? Math.round(v * 1e4) / 1e4 : Array.isArray(v) ? v.map(round).join(",") : typeof v === "object" ? (v as { tag?: string })?.tag ?? "[obj]" : v);
  const ctx = new Proxy({} as Record<string, unknown>, {
    get(_t, name: string) {
      if (name === "save") return () => { stack.push({ ...state }); log.push("save"); };
      if (name === "restore") return () => { Object.assign(state, stack.pop()); log.push("restore"); };
      if (name === "measureText") return (t: string) => ({ width: t.length * 10 });
      if (name === "createLinearGradient" || name === "createRadialGradient") {
        return (...a: number[]) => {
          const tag = `${name === "createLinearGradient" ? "linear" : "radial"}(${a.map(round).join(",")})`;
          log.push(tag);
          return { tag, addColorStop: (o: number, c: string) => log.push(`stop(${o},${c})`) };
        };
      }
      if (name in state) return state[name];
      return (...a: unknown[]) => { log.push(`${name}(${a.map(round).join(",")})`); };
    },
    set(_t, name: string, v) {
      state[name] = v;
      log.push(`${name}=${round(v)}`);
      return true;
    },
  });
  return { ctx: ctx as unknown as Ctx2D, log };
}

const sceneOf = (json: object): Scene => {
  const r = parseScene(JSON.stringify(json));
  assert.ok(r.ok && r.scene, JSON.stringify(r.issues));
  return r.scene!;
};
const frame = { width: 1000, height: 1000 };
const noImages = { images: new Map() };

test("drawing an svg layer: fitted transform, clip to the viewBox, shapes with their colours and opacity", () => {
  const scene = sceneOf({ version: "1.1", settings: { width: 1000, height: 1000 }, layers: [{ id: "pic", type: "svg", opacity: 0.8, svg: `<svg viewBox="0 0 100 50"><rect x="0" y="0" width="100" height="50" fill="#102030" fill-opacity=".5"/><circle cx="50" cy="25" r="10" fill="none" stroke="#ff0000" stroke-width="4" stroke-linecap="round" stroke-dasharray="3 1"/></svg>` }] });
  const { ctx, log } = recorder();
  drawLayers(ctx, frameStateAt(scene, 0).layers, "front", frame, noImages);
  const text = log.join("\n");
  assert.match(text, /translate\(500,500\)/, "the layer is placed at its centre");
  assert.match(text, /transform\(10,0,0,10,-500,-250\)/, "the 100 by 50 picture is scaled ×10 to fill the 1000 wide box, centred");
  assert.match(text, /rect\(0,0,100,50\)\nclip\(\)/);
  assert.match(text, /fillStyle=#102030/);
  assert.match(text, /globalAlpha=0\.4\n/, "layer opacity 0.8 × fill opacity 0.5");
  assert.match(text, /strokeStyle=#ff0000/);
  assert.match(text, /lineWidth=4/);
  assert.match(text, /lineCap=round/);
  assert.match(text, /setLineDash\(3,1\)/);
  assert.match(text, /bezierCurveTo/);
  // it never drew a fill for the circle ("none")
  assert.equal((text.match(/fill\(/g) ?? []).length, 1);
});

test("gradient fills are drawn under a transform that maps the unit square onto the shape", () => {
  const scene = sceneOf({ version: "1.1", settings: { width: 1000, height: 1000 }, layers: [{ id: "pic", type: "svg", svg: `<svg viewBox="0 0 100 100"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/></linearGradient></defs><rect x="10" y="20" width="40" height="60" fill="url(#g)"/></svg>` }] });
  const { ctx, log } = recorder();
  drawLayers(ctx, frameStateAt(scene, 0).layers, "front", frame, noImages);
  const text = log.join("\n");
  assert.match(text, /transform\(40,0,0,60,10,20\)/);
  assert.match(text, /linear\(0,0,0,1\)/);
  assert.match(text, /stop\(0,rgba\(255,0,0,1\)\)/);
  assert.match(text, /stop\(1,rgba\(0,0,255,1\)\)/);
});

test("svg text is drawn with its anchor and baseline", () => {
  const scene = sceneOf({ version: "1.1", settings: { width: 1000, height: 1000 }, layers: [{ id: "pic", type: "svg", svg: `<svg viewBox="0 0 100 100"><text x="50" y="60" text-anchor="middle" font-size="20" fill="#ffffff">Hi</text></svg>` }] });
  const { ctx, log } = recorder();
  drawLayers(ctx, frameStateAt(scene, 0).layers, "front", frame, noImages);
  const text = log.join("\n");
  assert.match(text, /textAlign=center/);
  assert.match(text, /textBaseline=alphabetic/);
  assert.match(text, /fillText\(Hi,50,60\)/);
});

// ---- 2.5D parallax -------------------------------------------------------------------------------

test("depth: a layer slides against the camera, the nearer the more; a layer with no depth is pinned", () => {
  const scene = sceneOf({
    version: "1.1",
    settings: { width: 1000, height: 1000, duration: 4 },
    camera: { position: [0, 0, 10], lookAt: [0, 0, 0] },
    layers: [
      { id: "near", type: "rect", position: [500, 500], depth: 0 },
      { id: "mid", type: "rect", position: [500, 500], depth: 0.5 },
      { id: "far", type: "rect", position: [500, 500], depth: 1 },
      { id: "pinned", type: "rect", position: [500, 500] },
    ],
    animations: [{ target: "camera", property: "position", keyframes: [{ time: 0, value: [0, 0, 10] }, { time: 2, value: [2, 1, 10] }] }],
  });
  const at = (frameNo: number) => Object.fromEntries(frameStateAt(scene, frameNo).layers.map((l) => [l.id, l.position]));
  const start = at(0);
  for (const id of ["near", "mid", "far", "pinned"]) assert.deepEqual(start[id], [500, 500], `${id} starts where it was put`);
  const fps = scene.settings.fps;
  const end = at(2 * fps);
  assert.deepEqual(end.near.map((v) => Math.round(v * 1e6) / 1e6), [500 - 2 * 100, 500 + 1 * 100], "2 m right, 1 m up: left 200 px, down 100 px for the nearest layer");
  assert.deepEqual(end.mid.map((v) => Math.round(v * 1e6) / 1e6), [400, 550], "half as far");
  assert.deepEqual(end.far, [500, 500]);
  assert.deepEqual(end.pinned, [500, 500]);
});

test("depth parallax is deterministic: the same frame always gives the same shift", () => {
  const scene = sceneOf({
    version: "1.1",
    layers: [{ id: "a", type: "rect", position: [10, 10], depth: 0.25 }],
    animations: [{ target: "camera", property: "position", keyframes: [{ time: 0, value: [0, 0, 8] }, { time: 3, value: [3, 0, 8] }] }],
  });
  assert.deepEqual(frameStateAt(scene, 50).layers[0].position, frameStateAt(scene, 50).layers[0].position);
});

test("clip-path, pattern fills and soft filters are read, without warnings", () => {
  const r = parseSvg(wrap(`<defs><clipPath id="c"><circle cx="50" cy="50" r="20"/></clipPath><pattern id="p" patternUnits="userSpaceOnUse" width="6" height="6"><circle cx="3" cy="3" r="1"/></pattern><filter id="s"><feDropShadow dx="3" dy="4" stdDeviation="2" flood-opacity="0.5"/></filter></defs><g clip-path="url(#c)" transform="translate(5 0)"><rect width="90" height="90" fill="url(#p)" filter="url(#s)"/></g>`));
  assert.deepEqual(r.issues, []);
  const [rect] = r.doc!.items;
  assert.equal(rect.clips?.length, 1);
  assert.equal(rect.clips![0].paths[0].matrix[4], 5, "the clip follows the group that asked for it");
  assert.equal(rect.shadow?.dy, 4);
  assert.equal(r.doc!.patterns?.p.items.length, 1);
});

test("clips and patterns that point at themselves end quickly", () => {
  const many = `<rect width="9" height="9" clip-path="url(#c)" fill="url(#a)"/>`.repeat(40);
  const r = parseSvg(wrap(`<clipPath id="c">${many}</clipPath><pattern id="a" width="1" height="1"><rect width="1" height="1" fill="url(#a)"/></pattern><rect width="50" height="50" clip-path="url(#c)" fill="url(#a)"/>`));
  assert.equal(r.doc!.items.length, 1);
  assert.equal(r.doc!.items[0].clips![0].paths.length, 40);
});
