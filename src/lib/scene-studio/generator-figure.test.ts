import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BODY, FIGURE_CLIPS, FIGURE_FACING, FIGURE_HAIR, FIGURE_MOUTHS, FIGURE_STYLES, FIGURE_VIEWS, blinkAt, capsule, figureHeight, hull, layoutFigure, liftFor, skeletonFor, standingHeight, talkAt } from "./generator-figure.ts";
import type { FigureLook, Skeleton, V3 } from "./generator-figure.ts";
import { CLIP_NAMES, CLIP_PERIOD, poseFor } from "./character-poses.ts";
import type { Pose } from "./character-poses.ts";
import { drawGenerator } from "./generators.ts";
import type { GeneratorContext } from "./generators.ts";
import type { DrawOp } from "./generator-draw.ts";
import { GENERATORS, getGenerator, resolveGeneratorParams } from "./registry.ts";
import type { ParamValue } from "./types.ts";

const C: GeneratorContext = { width: 1280, height: 720, time: 10, seed: 7, ink: "#111111", line: 3 };
const draw = (params: Record<string, ParamValue> = {}, c: Partial<GeneratorContext> = {}) => drawGenerator("figure", params, { ...C, ...c });
const allFinite = (v: unknown): boolean => (typeof v === "number" ? Number.isFinite(v) : Array.isArray(v) ? v.every(allFinite) : v !== null && typeof v === "object" ? Object.values(v).every(allFinite) : true);
const dist = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const TIMES = [0, 0.11, 0.37, 0.5, 0.83, 1.2, 2.05, 3.3];
const STANDING = CLIP_NAMES.filter((c) => c !== "Swim" && c !== "Fall");

/** Every coordinate the ops draw at: [x, y] pairs. */
function points(ops: readonly DrawOp[]): [number, number][] {
  const out: [number, number][] = [];
  for (const op of ops) {
    if (op.op === "path") for (let i = 0; i + 1 < op.points.length; i += 2) out.push([op.points[i] as number, op.points[i + 1] as number]);
    else if (op.op === "ellipse") out.push([op.cx - op.rx, op.cy - op.ry], [op.cx + op.rx, op.cy + op.ry]);
    else if (op.op === "rect") out.push([op.x, op.y], [op.x + op.w, op.y + op.h]);
  }
  return out;
}

// ---- the body is the 3D character's body ----------------------------------------------------------------------------------------

test("the figure's proportions are the ones buildCharacter uses (the numbers cannot drift apart)", () => {
  const source = readFileSync(new URL("./babylon-builders.ts", import.meta.url), "utf8");
  const n = (v: number) => String(+v.toFixed(4));
  const expected = [
    `hips.position.y = ${n(BODY.hips)} * H`,
    `hip.position.x = ${n(BODY.hipSide)} * H * side`,
    `knee.position.y = -${n(BODY.thigh)} * H`,
    `limb(hip, \`\${o.id}-thigh\`, ${n(BODY.shin)} * H`, // thigh capsule length 0.26 (its end sits 0.25 down, the knee joint)
    `foot.position.set(0, -${n(BODY.shin)} * H, ${n((BODY.foot[0] + BODY.foot[1]) / 2)} * H)`,
    `depth: ${n(BODY.foot[1] - BODY.foot[0])} * H`,
    `height: ${n(2 * BODY.footHalfHeight)} * H`,
    `shoulder.position.set(${n(BODY.shoulderSide)} * H * side, ${n(BODY.shoulderUp)} * H, 0)`,
    `elbow.position.y = -${n(BODY.arm)} * H`,
    `\`\${o.id}-forearm\`, ${n(BODY.forearm)} * H`,
    `head.position.y = ${n(BODY.head)} * H`,
    `diameter: ${n(2 * BODY.headRadius)} * H`,
    `skull.position.y = ${n(BODY.headBottom + BODY.headRadius)} * H`,
  ];
  for (const piece of expected) assert.ok(source.includes(piece), `babylon-builders.ts no longer contains "${piece}": the 3D character and the drawn figure have drifted apart`);
  near(figureHeight(1), 0.5 + 0.37 - 0.02 + 0.14);
  near(standingHeight(1), figureHeight(1) + 0.01 + 0.02); // the soles are 0.03 below the character's origin
});

test("the figure uses the very clips of the 3D character", () => {
  assert.deepEqual([...FIGURE_CLIPS], CLIP_NAMES);
  const clip = getGenerator("figure")!.params.find((p) => p.name === "clip")!;
  assert.deepEqual([...((clip as { choices?: readonly string[] }).choices ?? [])], CLIP_NAMES);
});

test("bone lengths never change: every clip, many moments, both head sizes", () => {
  for (const clip of CLIP_NAMES) {
    for (let t = 0; t < 4; t += 0.173) {
      for (const hs of [1, 1.4, 2]) {
        const s = skeletonFor(poseFor(clip, t), hs);
        for (const leg of s.legs) {
          near(dist(leg.root, leg.mid), BODY.thigh, 1e-9);
          near(dist(leg.mid, leg.end), BODY.shin, 1e-9);
        }
        for (const arm of s.arms) {
          near(dist(arm.root, arm.mid), BODY.arm, 1e-9);
          near(dist(arm.mid, arm.end), BODY.forearm, 1e-9);
        }
        near(s.headRadius, BODY.headRadius * hs);
        near(dist(s.hips, s.legs[0].root), BODY.hipSide, 1e-9);
        near(dist(s.legs[0].root, s.legs[1].root), 2 * BODY.hipSide, 1e-9);
      }
    }
  }
});

const rest = (): Pose => ({ ...poseFor("Idle", 0), hipL: 0, hipR: 0, kneeL: 0, kneeR: 0, shoulderL: 0, shoulderR: 0, armOutL: 0, armOutR: 0, elbowL: 0, elbowR: 0, spinePitch: 0, bodyPitch: 0, bodyY: 0, headNod: 0, headTurn: 0 });

test("directions mean what the 3D character's do: forward is +z, a bent knee goes back, a bent elbow comes forward", () => {
  const s0 = skeletonFor(rest(), 1.4);
  near(s0.legs[0].end[2], 0, 1e-12);
  near(s0.legs[0].end[1], BODY.hips - BODY.thigh - BODY.shin, 1e-12);
  const hip = skeletonFor({ ...rest(), hipL: 0.6 }, 1.4);
  assert.ok(hip.legs[0].end[2] > 0.2, "a positive hip swings the leg forward");
  near(hip.legs[1].end[2], 0, 1e-12); // the other leg stays
  const knee = skeletonFor({ ...rest(), kneeL: 1 }, 1.4);
  assert.ok(knee.legs[0].end[2] < -0.1, "a positive knee bends the shin backward");
  const shoulder = skeletonFor({ ...rest(), shoulderR: 0.8 }, 1.4);
  assert.ok(shoulder.arms[1].end[2] > 0.15, "a positive shoulder swings the arm forward");
  const elbow = skeletonFor({ ...rest(), elbowL: 1 }, 1.4);
  assert.ok(elbow.arms[0].end[2] > 0.1, "a positive elbow brings the forearm forward");
  const out = skeletonFor({ ...rest(), armOutL: 0.7, armOutR: 0.7 }, 1.4);
  assert.ok(out.arms[0].end[0] > s0.arms[0].end[0] + 0.1 && out.arms[1].end[0] < s0.arms[1].end[0] - 0.1, "armOut raises both arms away from the body");
  assert.ok(s0.arms[0].root[0] > 0 && s0.legs[0].root[0] > 0, "left is the +x side");
  const lean = skeletonFor({ ...rest(), spinePitch: 0.4 }, 1.4);
  assert.ok(lean.neckBase[2] > 0.1 && lean.arms[0].root[2] > 0, "a positive spine pitch leans the upper body forward");
  assert.ok(Math.abs(lean.hips[2]) < 1e-12 && Math.abs(lean.legs[0].end[2]) < 1e-12, "the legs stay under the hips");
  const nod = skeletonFor({ ...rest(), headNod: 0.5 }, 1.4);
  assert.ok(nod.headCentre[2] > s0.headCentre[2], "a positive nod puts the head forward");
  const dive = skeletonFor({ ...rest(), bodyPitch: 1.2 }, 1.4);
  assert.ok(dive.headCentre[2] > 0.3 && dive.headCentre[1] < s0.headCentre[1], "a positive body pitch tips the figure face down");
});

test("every standing clip keeps its lowest sole exactly on the ground", () => {
  for (const clip of STANDING) {
    for (const t of TIMES) {
      const s = skeletonFor(poseFor(clip, t), 1.4);
      const lift = liftFor(clip, s, 1.4);
      const soles = s.legs.flatMap((l) => [l.end, l.toe, l.heel]).map((p) => p[1] + lift - BODY.footHalfHeight);
      near(Math.min(...soles), 0, 1e-9);
      assert.ok(soles.every((y) => y >= -1e-9), `${clip} t=${t}: a foot is under the ground`);
    }
  }
});

test("a clip's pose repeats after its period, so a loop has no jump", () => {
  for (const clip of CLIP_NAMES) {
    const period = CLIP_PERIOD[clip] ?? 0;
    if (period <= 0) continue;
    for (const t of [0, 0.21, 0.6]) {
      const a = skeletonFor(poseFor(clip, t), 1.4);
      const b = skeletonFor(poseFor(clip, t + period), 1.4);
      for (const [p, q] of [[a.hips, b.hips], [a.headCentre, b.headCentre], [a.legs[0].end, b.legs[0].end], [a.legs[1].toe, b.legs[1].toe], [a.arms[0].end, b.arms[0].end], [a.arms[1].end, b.arms[1].end]] as [V3, V3][]) assert.ok(dist(p, q) < 1e-9, `${clip} does not repeat after ${period}s`);
    }
  }
});

// ---- views ---------------------------------------------------------------------------------------------------------------------------

const lookOf = (over: Partial<FigureLook> = {}): FigureLook => ({ clip: "Walk", time: 0.3, headScale: 1.4, yaw: 80, facing: 1, style: "cartoon", skin: "#e0b48f", hair: "short", hairColor: "#2b2118", shirt: "#3f7fd9", pants: "#37474f", dress: "none", mouth: "smile", blink: 0, talk: 0, ...over });

test("facing right walks to the right, facing left to the left; a front view shows both shoulders, a side view hides one behind the other", () => {
  for (const facing of [1, -1] as const) {
    const lay = layoutFigure(lookOf({ facing, yaw: 90 }), 1280, 720, 0.7, 0.5);
    const toeAhead = lay.project(lay.skeleton.legs[0].toe)[0] - lay.project(lay.skeleton.legs[0].heel)[0];
    assert.ok(facing * toeAhead > 0, `facing ${facing}: the toe must be ahead of the heel`);
  }
  const shoulderSpan = (yaw: number) => {
    const lay = layoutFigure(lookOf({ clip: "Idle", time: 0, yaw }), 1280, 720, 0.7, 0.5);
    return Math.abs(lay.project(lay.skeleton.arms[0].root)[0] - lay.project(lay.skeleton.arms[1].root)[0]);
  };
  const widthAt0 = shoulderSpan(0);
  near(widthAt0, (0.25 * 720 * 0.7) / standingHeight(1.4), 1e-6); // front view: the full width between the shoulders
  assert.ok(shoulderSpan(90) < widthAt0 * 0.2, "side view: shoulders nearly on top of each other");
  assert.ok(shoulderSpan(38) > shoulderSpan(90) && shoulderSpan(38) < widthAt0, "three-quarter is between");
});

test("seen from the side the shoulder on the viewer's side is the nearer one (depth grows toward the viewer)", () => {
  const depths = (facing: 1 | -1) => {
    const lay = layoutFigure(lookOf({ clip: "Idle", time: 0, yaw: 90, facing }), 1280, 720, 0.7, 0.5);
    return lay.skeleton.arms.map((a) => lay.project(a.root)[2]) as [number, number];
  };
  const right = depths(1);
  assert.ok(right[0] > right[1], "facing right shows the character's left side");
  const left = depths(-1);
  assert.ok(left[0] < left[1], "facing left shows the character's right side");
});

test("in profile the head turns back toward the viewer, so a cartoon in profile still shows its face", () => {
  const faceDepth = (yaw: number) => {
    const lay = layoutFigure(lookOf({ clip: "Idle", time: 0, yaw, facing: 1 }), 1280, 720, 0.7, 0.5);
    const s = lay.skeleton;
    const R = s.headRadius;
    const centre = lay.project(s.headCentre)[2];
    const nose = lay.project(s.head([0, BODY.headBottom + R, R]))[2]; // the point of the head's own front
    return (nose - centre) / R;
  };
  assert.ok(faceDepth(0) > 0.99, "from the front the face looks at the viewer");
  assert.ok(faceDepth(90) > 0.3, `in profile the face still shows (${faceDepth(90).toFixed(2)})`);
  assert.ok(faceDepth(90) < faceDepth(38) && faceDepth(38) < faceDepth(0));
});

test("the figure stands on the line at the lower part of the picture and is the requested share of its height", () => {
  for (const scale of [0.3, 0.7, 1]) {
    const lay = layoutFigure(lookOf({ clip: "Idle", time: 0 }), 1280, 720, scale, 0.5);
    near(lay.ground, 360 + (720 * scale) / 2, 1e-9);
    // from the sole to the top of the head: exactly the share asked for
    const s = lay.skeleton;
    const top = lay.project([0, s.headCentre[1] + s.headRadius, 0])[1];
    near(lay.ground - top, 720 * scale, 1e-6);
    for (const leg of s.legs) near(lay.project([0, leg.end[1] - BODY.footHalfHeight, 0])[1], lay.ground, 1e-6);
  }
});

// ---- blinking and talking ---------------------------------------------------------------------------------------------------------

test("blinking: 0 to 1, a brief shut-eye every 3.4 s, a different moment for each scene seed", () => {
  let shut = 0;
  const N = 6800;
  for (let i = 0; i < N; i++) {
    const b = blinkAt(i * 0.01, 7);
    assert.ok(b >= 0 && b <= 1);
    if (b > 0.5) shut++;
  }
  assert.ok(shut / N > 0.01 && shut / N < 0.06, `closed ${(100 * shut) / N}% of the time`);
  assert.equal(blinkAt(1.234, 7), blinkAt(1.234, 7));
  const inBlink = [...Array(340).keys()].map((i) => i * 0.01).find((t) => blinkAt(t, 7) > 0.5) as number;
  assert.ok(inBlink !== undefined);
  for (const k of [1, 2, 5]) near(blinkAt(inBlink, 7), blinkAt(inBlink + 3.4 * k, 7), 1e-9);
  const phases = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((seed) => [...Array(340).keys()].find((i) => blinkAt(i * 0.01, seed) > 0.99)));
  assert.ok(phases.size >= 4, "seeds blink at different moments");
  assert.equal(blinkAt(-5, 7) >= 0, true, "negative time is fine");
});

test("talking: the mouth opens and shuts in phrases, with pauses", () => {
  let open = 0;
  let paused = 0;
  for (let i = 0; i < 4000; i++) {
    const v = talkAt(i * 0.005);
    assert.ok(v >= 0 && v <= 0.9 + 1e-9);
    if (v > 0.5) open++;
    if (v < 0.001) paused++;
  }
  assert.ok(open > 100 && paused > 400);
});

// ---- the drawing ---------------------------------------------------------------------------------------------------------------------

test("a talking figure's mouth moves with the time while its pose stays put; a closed mouth does not", () => {
  const times = [...Array(400).keys()].map((i) => i * 0.01);
  const open = times.find((t) => talkAt(t) > 0.7 && blinkAt(t, 7) === 0) as number;
  const shut = times.find((t) => talkAt(t) === 0 && blinkAt(t, 7) === 0) as number;
  assert.ok(open !== undefined && shut !== undefined);
  const still = (mouth: string, t: number) => JSON.stringify(draw({ clip: "Talk", speed: 0, mouth }, { time: t }).ops); // speed 0: the pose cannot change, only the mouth
  assert.notEqual(still("talking", open), still("talking", shut));
  assert.equal(still("closed", open), still("closed", shut));
  assert.equal(still("auto", open), still("talking", open), "a Talk clip talks by itself");
  assert.notEqual(still("smile", open), still("talking", open));
});

test("with its default settings the figure draws a person inside the picture, for every clip and many moments", () => {
  for (const clip of CLIP_NAMES) {
    for (const t of TIMES.slice(1)) {
      const { ops, notes } = draw({ clip }, { time: t });
      assert.deepEqual(notes, []);
      assert.ok(ops.length > 20, `${clip} t=${t}`);
      assert.ok(allFinite(ops), `${clip} t=${t}`);
      for (const [x, y] of points(ops)) assert.ok(x >= 0 && x <= 1280 && y >= 0 && y <= 720, `${clip} t=${t}: a point at ${x.toFixed(0)},${y.toFixed(0)} is outside the picture`);
    }
  }
});

test("a grid of every choice gives finite numbers and something to draw", () => {
  let n = 0;
  for (const clip of ["Walk", "Wave", "Sit", "Swim"]) for (const view of FIGURE_VIEWS) for (const style of FIGURE_STYLES) for (const hair of FIGURE_HAIR) for (const mouth of FIGURE_MOUTHS) for (const facing of FIGURE_FACING) {
    const { ops } = draw({ clip, view, style, hair, mouth, facing }, { time: 0.9 });
    assert.ok(ops.length > 5 && allFinite(ops), `${clip}/${view}/${style}/${hair}/${mouth}/${facing}`);
    n++;
  }
  assert.equal(n, 4 * 4 * 2 * 6 * 5 * 2);
  const extreme = draw({ clip: "Run", head: 99, scale: 99, x: -5, speed: 99 }, { time: 1e6 });
  assert.ok(extreme.ops.length > 5 && allFinite(extreme.ops), "clamped extreme settings");
  const small = draw({ scale: 0.0001, head: -4 }, { width: 8, height: 8 });
  assert.ok(small.ops.length > 5 && allFinite(small.ops));
});

test("a dress or skirt is drawn in its own colour, over bare legs; a bad value draws trousers", () => {
  const fills = (ops: readonly DrawOp[]) => ops.flatMap((o) => (o.op === "text" ? [] : [o.fill])).filter((c): c is string => typeof c === "string").map((c) => c.toLowerCase());
  const base = { clip: "Idle", shirt: "#ec7ab0", pants: "#37474f", skin: "#e0b48f" };
  const trousers = fills(draw({ ...base, dress: "none" }).ops);
  assert.ok(trousers.includes("#37474f"), "trousers colour is drawn when there is no dress");
  const dress = fills(draw({ ...base, dress: "dress" }).ops);
  assert.ok(!dress.includes("#37474f"), "the legs under a dress are not trouser coloured");
  assert.ok(dress.filter((c) => c === "#ec7ab0").length > fills(draw({ ...base, dress: "none" }).ops).filter((c) => c === "#ec7ab0").length, "the dress adds shirt-coloured area");
  const skirt = fills(draw({ ...base, dress: "skirt" }).ops);
  assert.ok(skirt.includes("#37474f"), "a skirt is the pants colour");
  assert.deepEqual(draw({ ...base, dress: "tutu" }).ops, draw({ ...base, dress: "none" }).ops);
  for (const dressKind of ["dress", "skirt"]) for (const clip of ["Walk", "Sit", "Wave", "Run"]) for (const view of FIGURE_VIEWS) {
    const { ops } = draw({ ...base, dress: dressKind, clip, view }, { time: 0.7 });
    assert.ok(ops.length > 5 && allFinite(ops), `${dressKind}/${clip}/${view}`);
  }
});

test("unknown choices and colours fall back to the defaults instead of breaking", () => {
  const given = resolveGeneratorParams("figure", { clip: "Dance", view: "above", style: "oil", hair: "mohawk", mouth: "grin", facing: "up", skin: "peach", shirt: "red", hairColor: "#12", pants: 7 as unknown as string });
  const defaults = resolveGeneratorParams("figure", {});
  assert.deepEqual(given, defaults);
  assert.equal(defaults.clip, "Idle");
  assert.equal(defaults.skin, "#e0b48f");
  assert.deepEqual(draw({ clip: "Dance", hair: "mohawk" }).ops, draw({}).ops);
});

test("the colours asked for are the colours drawn", () => {
  const colours = (ops: readonly DrawOp[]) => new Set(ops.flatMap((o) => (o.op === "text" ? [] : [o.fill, o.stroke])).filter((c): c is string => typeof c === "string").map((c) => c.toLowerCase()));
  const base = colours(draw({ clip: "Idle" }).ops);
  const custom = colours(draw({ clip: "Idle", skin: "#8d5a3b", shirt: "#d94f3f", pants: "#223344", hairColor: "#ffd34d" }).ops);
  for (const c of ["#8d5a3b", "#d94f3f", "#223344", "#ffd34d"]) assert.ok(custom.has(c), `${c} is drawn`);
  for (const c of ["#e0b48f", "#3f7fd9", "#37474f", "#2b2118"]) {
    assert.ok(base.has(c), `${c} is drawn by default`);
    assert.ok(!custom.has(c), `${c} is not drawn once replaced`);
  }
});

test("each hair style draws something of its own; bald draws no hair; the cap and the bun differ from short hair", () => {
  const MAGENTA = "#ff00ff";
  type Shape = Exclude<DrawOp, { op: "text" }>;
  const hairOps = (hair: string) => draw({ clip: "Idle", hair, hairColor: MAGENTA }).ops.filter((o): o is Shape => o.op !== "text" && (o.fill?.toLowerCase() === MAGENTA || o.stroke?.toLowerCase() === MAGENTA));
  assert.ok(hairOps("bald").every((o) => o.fill === undefined), "a bald head has no hair-coloured shape (only the eyebrows keep the colour)");
  assert.ok(hairOps("short").some((o) => o.fill !== undefined));
  const shapes = new Map<string, string>();
  for (const hair of ["short", "long", "afro", "bun", "cap"]) {
    const ops = hairOps(hair);
    if (hair !== "cap") assert.ok(ops.length > 0, `${hair} has hair-coloured shapes`);
    shapes.set(hair, JSON.stringify(draw({ clip: "Idle", hair, hairColor: MAGENTA }).ops));
  }
  assert.equal(new Set([...shapes.values(), JSON.stringify(draw({ clip: "Idle", hair: "bald", hairColor: MAGENTA }).ops)]).size, 6, "six different pictures");
  // an afro is bigger than the head it sits on
  const widest = (hair: string) => Math.max(...hairOps(hair).flatMap((o) => (o.op === "ellipse" ? [o.rx] : o.op === "path" ? [(Math.max(...o.points.filter((_, i) => i % 2 === 0)) - Math.min(...o.points.filter((_, i) => i % 2 === 0))) / 2] : [])));
  assert.ok(widest("afro") > widest("short") * 1.2);
});

test("the chair appears only for Sit, and only when asked for", () => {
  const sig = (p: Record<string, ParamValue>) => JSON.stringify(draw(p, { time: 1 }).ops);
  assert.notEqual(sig({ clip: "Sit" }), sig({ clip: "Sit", chair: false }));
  assert.ok(draw({ clip: "Sit" }, { time: 1 }).ops.length > draw({ clip: "Sit", chair: false }, { time: 1 }).ops.length + 3);
  for (const clip of CLIP_NAMES.filter((c) => c !== "Sit")) assert.equal(sig({ clip }), sig({ clip, chair: false }), `${clip} has no chair`);
  const stick = (chair: boolean) => draw({ clip: "Sit", style: "stick", chair }, { time: 1 }).ops.length;
  assert.equal(stick(true), stick(false) + 4, "a stick chair is four lines: seat, back and two legs");
});

test("the ground line appears under the figure and can be turned off", () => {
  const withGround = draw({ clip: "Idle" }, { time: 1 }).ops;
  const without = draw({ clip: "Idle", ground: false }, { time: 1 }).ops;
  assert.equal(withGround.length, without.length + 1);
  const shadow = withGround[0] as Extract<DrawOp, { op: "ellipse" }>;
  assert.equal(shadow.op, "ellipse");
  assert.ok((shadow.alpha ?? 1) < 0.3, "the shadow is faint");
  const line = draw({ clip: "Idle", style: "stick" }, { time: 1 }).ops[0] as Extract<DrawOp, { op: "path" }>;
  assert.equal(line.op, "path");
  assert.equal(line.points[1], line.points[3], "the ground line is level");
});

test("the line look draws only strokes (fills do not exist there), as a stick figure", () => {
  for (const clip of CLIP_NAMES) {
    for (const t of [0.3, 1.1]) {
      const { ops } = draw({ clip }, { time: t, outlineOnly: true });
      assert.ok(ops.length > 5, clip);
      for (const op of ops) if (op.op !== "text") assert.ok(op.stroke !== undefined, `${clip}: ${op.op} has no stroke, so it would be invisible in the line look`);
    }
  }
  const stick = draw({ clip: "Walk", style: "stick" }, { time: 0.4 }).ops;
  const lined = draw({ clip: "Walk" }, { time: 0.4, outlineOnly: true }).ops;
  assert.deepEqual(lined, stick, "the line look is the stick figure");
  assert.ok(draw({ clip: "Walk" }, { time: 0.4 }).ops.length > stick.length, "the cartoon has more parts than the stick figure");
});

test("it draws in over the draw time, with nothing at the start and the full picture at the end", () => {
  assert.deepEqual(draw({ draw: 2 }, { time: 0 }).ops, []);
  const alphaMax = (t: number) => Math.max(...draw({ draw: 2 }, { time: t }).ops.map((o) => o.alpha ?? 1));
  assert.ok(alphaMax(0.5) > 0 && alphaMax(0.5) < alphaMax(1) && alphaMax(1) < alphaMax(2) + 1e-9);
  near(alphaMax(2), 1, 1e-9);
  const alphas = (t: number) => [...new Set(draw({ draw: 2 }, { time: t }).ops.map((o) => o.alpha ?? 1))].sort();
  assert.deepEqual(alphas(2), alphas(50), "fully drawn is fully drawn");
  assert.ok(draw({ draw: 2 }, { time: 0.01 }).ops.every((o) => (o.alpha ?? 1) < 0.1), "just started: nearly invisible");
});

test("the same scene gives the same picture every time; the seed only moves the blink; speed plays the clip faster", () => {
  const a = JSON.stringify(draw({ clip: "Walk" }, { time: 0.77 }).ops);
  assert.equal(a, JSON.stringify(draw({ clip: "Walk" }, { time: 0.77 }).ops));
  // only the blink depends on the seed: at a moment one seed blinks and another does not the pictures differ, elsewhere they are the same
  const blinking = [...Array(340).keys()].map((i) => i * 0.01).find((t) => blinkAt(t, 1) > 0.9 && blinkAt(t, 2) === 0) as number;
  assert.ok(blinking !== undefined);
  assert.notEqual(JSON.stringify(draw({ clip: "Walk" }, { time: blinking, seed: 1 }).ops), JSON.stringify(draw({ clip: "Walk" }, { time: blinking, seed: 2 }).ops));
  const both = [...Array(340).keys()].map((i) => i * 0.01).find((t) => blinkAt(t, 1) === 0 && blinkAt(t, 2) === 0) as number;
  assert.equal(JSON.stringify(draw({ clip: "Walk" }, { time: both, seed: 1 }).ops), JSON.stringify(draw({ clip: "Walk" }, { time: both, seed: 2 }).ops));
  const slow = skeletonFor(poseFor("Walk", 0.6), 1.4);
  const fast = skeletonFor(poseFor("Walk", 0.3 * 2), 1.4);
  assert.ok(dist(slow.legs[0].end, fast.legs[0].end) < 1e-12);
  const viaSpeed = draw({ clip: "Walk", speed: 2, mouth: "closed" }, { time: 0.3, seed: 3 }).ops;
  const viaTime = draw({ clip: "Walk", speed: 1, mouth: "closed" }, { time: 0.6, seed: 3 }).ops;
  assert.equal(JSON.stringify(viaSpeed.filter((o) => o.op === "path" && o.closed !== true)), JSON.stringify(viaTime.filter((o) => o.op === "path" && o.closed !== true)), "the limbs move the same at double speed in half the time");
});

test("registered: a drawn generator for 1D and 2D with every setting listed once", () => {
  const spec = GENERATORS.find((g) => g.name === "figure")!;
  assert.ok(spec.ready);
  const names = spec.params.map((p) => p.name);
  assert.equal(new Set(names).size, names.length);
  for (const required of ["clip", "view", "facing", "style", "skin", "hair", "hairColor", "shirt", "pants", "mouth", "head", "scale", "x", "speed", "ground", "chair", "start", "draw"]) assert.ok(names.includes(required), required);
});

// ---- the helpers ----------------------------------------------------------------------------------------------------------------------

test("capsule: one outline that hugs both circles and has no line across it", () => {
  const poly = capsule(0, 0, 10, 0, 2, 1);
  assert.ok(poly.length >= 32 && poly.length % 2 === 0);
  const pts: [number, number][] = [];
  for (let i = 0; i < poly.length; i += 2) pts.push([poly[i] as number, poly[i + 1] as number]);
  for (const [x, y] of pts) {
    const onA = Math.abs(Math.hypot(x, y) - 2) < 1e-9;
    const onB = Math.abs(Math.hypot(x - 10, y) - 1) < 1e-9;
    assert.ok(onA || onB, `(${x},${y}) is on neither circle`);
  }
  // convex: every turn goes the same way
  let sign = 0;
  for (let i = 0; i < pts.length; i++) {
    const [a, b, c] = [pts[i], pts[(i + 1) % pts.length], pts[(i + 2) % pts.length]] as [number, number][];
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(cross) < 1e-9) continue;
    if (sign === 0) sign = Math.sign(cross);
    assert.equal(Math.sign(cross), sign, "the outline turns both ways: not convex");
  }
  assert.ok(Math.min(...pts.map((p) => p[0])) < -1.9 && Math.max(...pts.map((p) => p[0])) > 10.9);
  assert.ok(Math.max(...pts.map((p) => p[1])) <= 2 + 1e-9 && Math.min(...pts.map((p) => p[1])) >= -2 - 1e-9);
  // a point on the line between the centres is inside, so the shape is solid
  assert.ok(pts.some((p) => p[1] > 1.5) && pts.some((p) => p[1] < -1.5));
  // the two long edges are tangent to both circles: the line through each is exactly ra from one centre and rb from the other
  const long = pts.map((a, i) => [a, pts[(i + 1) % pts.length]] as [[number, number], [number, number]]).filter(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) > 5);
  assert.equal(long.length, 2);
  for (const [a, b] of long) {
    const away = (c: [number, number]) => Math.abs((b[0] - a[0]) * (a[1] - c[1]) - (a[0] - c[0]) * (b[1] - a[1])) / Math.hypot(b[0] - a[0], b[1] - a[1]);
    near(away([0, 0]), 2, 1e-9);
    near(away([10, 0]), 1, 1e-9);
  }
});

test("capsule: touching, equal and swallowed circles are still one clean outline", () => {
  const dot = capsule(5, 5, 5, 5, 3, 3);
  assert.equal(dot.length, 34);
  assert.ok(dot.every(Number.isFinite));
  const swallowed = capsule(0, 0, 1, 0, 5, 1); // the small circle is inside the big one
  for (let i = 0; i < swallowed.length; i += 2) near(Math.hypot(swallowed[i] as number, swallowed[i + 1] as number), 5, 1e-9);
  const equal = capsule(0, 0, 0, 8, 2, 2);
  assert.ok(equal.every(Number.isFinite));
  assert.ok(Math.max(...equal.filter((_, i) => i % 2 === 1)) <= 10 + 1e-9);
  const reversed = capsule(10, 0, 0, 0, 1, 2);
  assert.ok(reversed.every(Number.isFinite) && Math.max(...reversed.filter((_, i) => i % 2 === 0)) > 10.9);
});

test("hull: the corners of the smallest convex shape, in order, ignoring inside and repeated points", () => {
  const square = hull([[0, 0], [4, 0], [4, 4], [0, 4], [2, 2], [1, 3], [0, 0], [4, 4]]);
  assert.equal(square.length, 8);
  const corners = new Set<string>();
  for (let i = 0; i < square.length; i += 2) corners.add(`${square[i]},${square[i + 1]}`);
  assert.deepEqual([...corners].sort(), ["0,0", "0,4", "4,0", "4,4"]);
  assert.deepEqual(hull([[1, 2]]), [1, 2]);
  assert.deepEqual(hull([[1, 2], [3, 4]]), [1, 2, 3, 4]);
  assert.deepEqual(hull([]), []);
  const line = hull([[0, 0], [1, 1], [2, 2], [3, 3]]);
  assert.ok(line.length <= 4 && line.every(Number.isFinite), "points on one line give at most their two ends");
  const poly = hull(Array.from({ length: 50 }, (_, i) => [Math.cos(i) * (1 + (i % 3)), Math.sin(i) * (1 + (i % 3))] as [number, number]));
  let sign = 0;
  for (let i = 0; i < poly.length; i += 2) {
    const a = [poly[i], poly[i + 1]] as [number, number];
    const b = [poly[(i + 2) % poly.length], poly[(i + 3) % poly.length]] as [number, number];
    const c = [poly[(i + 4) % poly.length], poly[(i + 5) % poly.length]] as [number, number];
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(cross) < 1e-12) continue;
    if (sign === 0) sign = Math.sign(cross);
    assert.equal(Math.sign(cross), sign);
  }
});

test("the skeleton is the same object shape for every clip (nothing missing for a clip the renderer reaches)", () => {
  for (const clip of CLIP_NAMES) {
    const s: Skeleton = skeletonFor(poseFor(clip, 0.4), 1.4);
    assert.ok(allFinite([s.hips, s.waist, s.neckBase, s.headCentre, s.headRadius, s.legs, s.arms]), clip);
    assert.equal(typeof s.head, "function");
  }
});
