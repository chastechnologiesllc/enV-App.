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

/** The object types that can take part in the simulation. */
export const PHYSICS_TYPES = ["box", "sphere", "cylinder", "cone", "capsule", "torus", "plane", "crate", "house", "rock", "road", "character"] as const;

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

export function physicsShapeFor(o: Pick<SceneObject, "type" | "size" | "scale" | "params">, body: PhysicsBodyKind): ShapeResult {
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
    default:
      return { ok: false, reason: `is a "${o.type}", which cannot take part in physics yet (it can: ${PHYSICS_TYPES.join(", ")})` };
  }
}
