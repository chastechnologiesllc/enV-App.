/**
 * Which solid each kind of object counts as in the physics simulation. The solver only knows spheres and boxes, so
 * other shapes are approximated by the nearest of the two, and the person is told in plain words when that happens.
 *
 * Sizes follow exactly what the renderer draws (babylon-builders.ts): a shape's `size` is its extent in metres, the
 * object's `scale` multiplies it, and some props (crate, house, rock) do not have their origin at their centre, so
 * each result carries the offset from the object's origin to the centre of its solid, in the object's own axes with
 * the scale already applied.
 */
import type { ShapeSpec } from "./physics-solver.ts";
import type { PHYSICS_BODIES } from "./constants.ts";
import type { SceneObject, Vec3 } from "./types.ts";
import { resolveHumanLook } from "./body-look.ts";
import { TUNE_KEYS, personBox } from "./body-tune.ts";
import assetMetrics from "../../../apps/shared/scene-studio/asset-metrics.json" with { type: "json" };

/** The volume of a solid in cubic metres: what the solver multiplies by the density to get a mass. */
export function shapeVolume(shape: ShapeSpec): number {
  return shape.type === "sphere" ? (4 / 3) * Math.PI * shape.radius ** 3 : 8 * shape.half[0] * shape.half[1] * shape.half[2];
}

export type PhysicsBodyKind = (typeof PHYSICS_BODIES)[number];

export interface PhysicsShape {
  shape: ShapeSpec;
  /** From the object's origin to the solid's centre, in the object's own axes. */
  offset: Vec3;
  /** Set when the solid is only an approximation of what is drawn. */
  approximation?: string;
  /** The body's weight in kilograms when it is known better than volume times density tells (a person's box is not full of flesh). */
  massKg?: number;
}

export type ShapeResult = ({ ok: true } & PhysicsShape) | { ok: false; reason: string };

/** The object types that can take part in the simulation: every solid built-in, every catalogue model and every kit. */
export const PHYSICS_TYPES = ["box", "sphere", "cylinder", "cone", "capsule", "torus", "plane", "crate", "house", "rock", "road", "character", "asset", "tree", "bush", "car", "streetlamp", "pipe", "text", "billboard", "scatter"] as const;

/** Measured size (metres, at the model's own scale) and base height of every catalogue model. */
const METRICS = (assetMetrics as unknown as { assets: Record<string, { size: Vec3; base: number }> }).assets;

/** The measured solid of a catalogue model, scaled the way the renderer scales it (`fitHeight` wins, then `size`, then own scale). */
export function catalogueShape(assetId: string | undefined, fitHeight: number, scale: Vec3): PhysicsShape | undefined {
  const metric = assetId ? METRICS[assetId] : undefined;
  if (!metric || !(metric.size[1] > 1e-6)) return undefined;
  const k = fitHeight > 0 ? fitHeight / metric.size[1] : 1;
  const extent: Vec3 = [metric.size[0] * k * Math.abs(scale[0]), metric.size[1] * k * Math.abs(scale[1]), metric.size[2] * k * Math.abs(scale[2])];
  if (!extent.every((e) => e > 1e-6 && Number.isFinite(e))) return undefined;
  return {
    shape: { type: "box", half: [extent[0] / 2, extent[1] / 2, extent[2] / 2] },
    offset: [0, extent[1] / 2 - metric.base * k * Math.abs(scale[1]), 0],
    approximation: "A catalogue model is simulated as the box measured from its own file, so hollows and overhangs are solid.",
  };
}

/** How thick the invisible slab behind a static floor or wall is, so fast things cannot tunnel through it. */
const SLAB_THICKNESS = 2;
/** The thickness of a sheet that moves (rare). */
const SHEET_THICKNESS = 0.02;

const sizeOr = (o: Pick<SceneObject, "size">, fallback: Vec3): Vec3 => o.size ?? fallback;
const mean = (v: Vec3): number => (v[0] + v[1] + v[2]) / 3;
const numberParam = (o: Pick<SceneObject, "params">, name: string, fallback: number): number => {
  const v = o.params[name];
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
};

export function physicsShapeFor(o: Pick<SceneObject, "type" | "size" | "scale" | "params" | "asset" | "text">, body: PhysicsBodyKind): ShapeResult {
  const abs = (v: Vec3): Vec3 => [Math.abs(v[0]), Math.abs(v[1]), Math.abs(v[2])];
  const scale = abs(o.scale);
  const grow = (s: Vec3): Vec3 => [s[0] * scale[0], s[1] * scale[1], s[2] * scale[2]];
  const box = (extent: Vec3, offset: Vec3 = [0, 0, 0], approximation?: string): ShapeResult => {
    if (!extent.every((e) => e > 1e-6 && Number.isFinite(e))) return { ok: false, reason: "has no size to collide with" };
    return { ok: true, shape: { type: "box", half: [extent[0] / 2, extent[1] / 2, extent[2] / 2] }, offset, ...(approximation ? { approximation } : {}) };
  };

  switch (o.type) {
    case "box":
      return box(grow(sizeOr(o, [1, 1, 1])));
    case "sphere": {
      const e = grow(sizeOr(o, [1, 1, 1]));
      if (!e.every((x) => x > 1e-6)) return { ok: false, reason: "has no size to collide with" };
      const uneven = Math.max(...e) / Math.min(...e) > 1.1;
      return { ok: true, shape: { type: "sphere", radius: mean(e) / 2 }, offset: [0, 0, 0], ...(uneven ? { approximation: "A squashed sphere is simulated as a ball of its average size." } : {}) };
    }
    case "cylinder":
    case "cone":
    case "capsule":
    case "torus": {
      const name = o.type === "cylinder" ? "A cylinder" : o.type === "cone" ? "A cone" : o.type === "capsule" ? "A capsule" : "A ring";
      return box(grow(sizeOr(o, [1, 1, 1])), [0, 0, 0], `${name} is simulated as a box of the same size, so it will not roll.`);
    }
    case "plane": {
      const e = grow(sizeOr(o, [1, 1, 1]));
      // a plane faces +Z: a static one is a slab behind its surface, so things resting on the face are held up
      if (body === "dynamic") return box([e[0], e[1], SHEET_THICKNESS], [0, 0, 0], "A plane that moves is simulated as a thin sheet.");
      return box([e[0], e[1], SLAB_THICKNESS], [0, 0, -SLAB_THICKNESS / 2]);
    }
    case "crate": {
      const e = grow(sizeOr(o, [1, 1, 1]));
      return box(e, [0, e[1] / 2, 0]);
    }
    case "house": {
      const s = sizeOr(o, [6, 3, 6]);
      const height = 3 * numberParam(o, "floors", 1) * scale[1];
      return box([s[0] * scale[0], height, s[2] * scale[2]], [0, height / 2, 0]);
    }
    case "rock": {
      const s = sizeOr(o, [1, 0.8, 1]);
      const e = grow(s);
      if (!e.every((x) => x > 1e-6)) return { ok: false, reason: "has no size to collide with" };
      return { ok: true, shape: { type: "sphere", radius: mean(e) / 2 }, offset: [0, s[1] * 0.3 * scale[1], 0], approximation: "A rock is simulated as a ball." };
    }
    case "road": {
      const width = numberParam(o, "width", 6) * scale[0];
      const length = numberParam(o, "length", 50) * scale[2];
      if (body === "dynamic") return { ok: false, reason: "is a road, which cannot move" };
      return box([width, SLAB_THICKNESS, length], [0, -SLAB_THICKNESS / 2, 0]);
    }
    case "character": {
      // The person's box follows the same numbers that shape the drawn body (height, age, build and every body adjustment), so a
      // giant is a big heavy box and a girl with long legs a taller one.
      const text = (name: string): string | undefined => (typeof o.params[name] === "string" ? (o.params[name] as string) : undefined);
      const tune: Partial<Record<(typeof TUNE_KEYS)[number], number>> = {};
      for (const key of TUNE_KEYS) tune[key] = numberParam(o, key, 1);
      const look = resolveHumanLook({ height: numberParam(o, "height", 1.75) * scale[1], age: text("age"), build: text("build"), shape: text("shape"), tune });
      const person = personBox(look.height, look.preset, look.tune);
      if (!(person.height > 1e-6 && person.width > 1e-6 && person.depth > 1e-6)) return { ok: false, reason: "has no size to collide with" };
      return {
        ok: true,
        shape: { type: "box", half: [person.width / 2, person.height / 2, person.depth / 2] },
        offset: [0, person.height / 2, 0],
        massKg: person.massKg,
        approximation: "A person is simulated as one box around the body; its size and weight follow the height, build and every body adjustment, but it does not bend like a ragdoll.",
      };
    }
    case "asset": {
      // A catalogue model collides with the box measured from its own GLB. An uploaded model has no measured
      // metrics here, so it falls back to its authored size (or a person-sized stand-in) instead of passing through.
      const measured = catalogueShape(o.asset, numberParam(o, "fitHeight", 0), scale);
      if (measured) return { ok: true, ...measured };
      const e = grow(sizeOr(o, [0.8, 1.8, 0.8]));
      return box(e, [0, e[1] / 2, 0], "This model has no measured size, so it is simulated as a box of its authored size.");
    }
    case "tree": {
      // A catalogue tree model when one is named, else the built-in tree: a trunk-thick box up the middle,
      // widened a little for the crown so things land in the branches instead of falling through them.
      const height = numberParam(o, "height", 5) * scale[1];
      const measured = catalogueShape(o.asset, height, scale);
      if (measured) return { ok: true, ...measured };
      const crown = height * 0.42;
      return box([crown * scale[0], height, crown * scale[2]], [0, height / 2, 0], "A tree is simulated as one box for trunk and crown together.");
    }
    case "bush": {
      const e = grow(sizeOr(o, [1.2, 0.9, 1.2]));
      return box(e, [0, e[1] / 2, 0]);
    }
    case "car": {
      const bodyKind = typeof o.params.body === "string" ? o.params.body : "sedan";
      const length = bodyKind === "suv" ? 4.7 : bodyKind === "truck" ? 5.4 : 4.4;
      const height = bodyKind === "suv" ? 1.85 : 1.55;
      return box([1.9 * scale[0], height * scale[1], length * scale[2]], [0, (height * scale[1]) / 2, 0], "A car is simulated as one box around the body and cabin.");
    }
    case "streetlamp": {
      const height = numberParam(o, "height", 5) * scale[1];
      return box([0.24 * scale[0], height, 0.24 * scale[2]], [0, height / 2, 0], "A street lamp is simulated as its pole; the arm and bulb do not collide.");
    }
    case "pipe": {
      const radius = numberParam(o, "radius", 1);
      const length = numberParam(o, "length", 10);
      return box([radius * 2 * scale[0], radius * 2 * scale[1], length * scale[2]], [0, 0, 0], "A pipe is simulated as a solid box, so nothing can travel through its hollow.");
    }
    case "text": {
      const height = numberParam(o, "height", 1) * scale[1];
      const width = Math.max(0.4, (o.text?.length ?? 4) * height * 0.62) * scale[0];
      return box([width, height, Math.max(0.08, numberParam(o, "depth", 0.1)) * scale[2]], [0, height / 2, 0]);
    }
    case "billboard": {
      const e = grow(sizeOr(o, [2, 1.2, 1]));
      return box([e[0], e[1], 0.08], [0, 0, 0], "A billboard is simulated as a thin sheet facing the camera's starting direction.");
    }
    case "scatter":
      // Expanded into one static body per placed model by the planner; never a single body of its own.
      return { ok: false, reason: "is a scatter kit, whose placed models each get their own collider" };
    default:
      return { ok: false, reason: `is a "${o.type}", which cannot take part in physics yet (it can: ${PHYSICS_TYPES.join(", ")})` };
  }
}
