/**
 * Reads a scene's `physics` fields and decides what the simulation will contain, in plain words: which objects are
 * bodies, which water objects act as fluid, and what could not be honoured (with a ready-to-paste fix for each).
 * The baker (physics-bake.ts) and the scene checker (registry.ts) both use this, so what the checker promises is
 * exactly what the baker does.
 */
import { DEFAULT_PHYSICS_MATERIAL } from "./constants.ts";
import { isKnownMaterial } from "./physics-materials.ts";
import { PHYSICS_TYPES, catalogueShape, physicsShapeFor } from "./physics-shapes.ts";
import type { PhysicsBodyKind, PhysicsShape } from "./physics-shapes.ts";
import { planScatter } from "./scatter-plan.ts";
import { getKit, isKitName } from "./scenery-assets.ts";
import { sha256Hex } from "./sha256.ts";
import type { Scene, SceneIssue, Vec3, Vec4 } from "./types.ts";

/** Bumped whenever the solver changes what a given scene bakes to, so older baked files are known to be out of date. */
export const SOLVER_VERSION = 2;

export interface PlannedBody {
  /** Index into `scene.objects`. */
  index: number;
  id: string;
  kind: PhysicsBodyKind;
  shape: PhysicsShape;
  material: string;
  velocity: Vec3;
  /** True when the planner added this collider itself (the object named no `physics`): solid, but never falling. */
  auto?: boolean;
  /** World position override for expanded bodies (one per scatter placement); the object's own position otherwise. */
  position?: Vec3;
  /** Orientation override for expanded bodies; the object's own rotation otherwise. */
  quaternion?: Vec4;
}

/** The material a solid thing behaves as when the scene names none: a tree is wood, a road is concrete, a person is flesh. */
const NATURAL_MATERIAL: Readonly<Record<string, string>> = {
  tree: "wood", bush: "wood", crate: "wood", house: "brick", road: "concrete", rock: "stone",
  car: "steel", streetlamp: "steel", pipe: "steel", character: "human", plane: "concrete",
  asset: "wood", scatter: "wood", text: "plastic", billboard: "plastic",
};

export interface PlannedFluid {
  index: number;
  id: string;
}

export interface PhysicsPlan {
  bodies: PlannedBody[];
  fluids: PlannedFluid[];
  issues: SceneIssue[];
}

const MOVED_PROPERTIES = new Set(["position", "rotation", "quaternion", "scale"]);

export function planPhysics(scene: Pick<Scene, "objects" | "animations"> & Partial<Pick<Scene, "look">>): PhysicsPlan {
  const issues: SceneIssue[] = [];
  const warn = (code: string, index: number, message: string, fix: string) => issues.push({ severity: "warning", code, path: `$.objects[${index}].physics`, message, fix });
  const bodies: PlannedBody[] = [];
  const fluids: PlannedFluid[] = [];

  const movedBy = new Map<string, string[]>();
  for (const track of scene.animations) {
    if (!MOVED_PROPERTIES.has(track.property)) continue;
    movedBy.set(track.target, [...(movedBy.get(track.target) ?? []), track.property]);
  }

  const num = (o: Scene["objects"][number], name: string, fallback: number): number => {
    const v = o.params[name];
    return typeof v === "number" && Number.isFinite(v) ? v : fallback;
  };
  /** One static collider per placed scatter model, at the same seeded spots the renderer draws (realistic look only). */
  const scatterBodies = (o: Scene["objects"][number], index: number, material: string): PlannedBody[] => {
    if (scene.look && scene.look.preset !== "realistic") return [];
    const kitName = o.params.kit;
    if (!isKitName(kitName) || kitName === "cloud" || kitName === "grass" || kitName === "flowers") return [];
    const kit = getKit(kitName);
    if (kit.models.length === 0) return [];
    const avoidRaw = Array.isArray(o.params.avoid) ? o.params.avoid : [];
    const avoid = [];
    for (let i = 0; i + 2 < avoidRaw.length; i += 3) {
      const [x, z, r] = [avoidRaw[i], avoidRaw[i + 1], avoidRaw[i + 2]];
      if (typeof x === "number" && typeof z === "number" && typeof r === "number") avoid.push({ x, z, r });
    }
    const placements = planScatter({
      kit, count: Math.max(1, Math.round(num(o, "count", 20))),
      innerRadius: num(o, "innerRadius", 8), outerRadius: num(o, "outerRadius", 60), arc: num(o, "arc", 360),
      seed: Math.floor(num(o, "seed", 1)), sizeScale: num(o, "sizeScale", 1), nearBias: num(o, "nearBias", 0.2),
      zMin: num(o, "zMin", -1000), zMax: num(o, "zMax", 1000), avoid,
    });
    return placements.map((q, n) => {
      const model = kit.models[q.model];
      const measured = model ? catalogueShape(model.id, kit.native ? 0 : q.height, [1, 1, 1]) : undefined;
      const shape: PhysicsShape = measured ?? { shape: { type: "box", half: [Math.max(0.1, q.height * kit.spread), q.height / 2, Math.max(0.1, q.height * kit.spread)] }, offset: [0, q.height / 2, 0] };
      const halfYaw = q.yaw / 2;
      return {
        index, id: `${o.id}#${n}`, kind: "static" as const, shape, material, velocity: [0, 0, 0] as Vec3, auto: true,
        position: [o.position[0] + q.x, o.position[1], o.position[2] + q.z] as Vec3,
        quaternion: [0, Math.sin(halfYaw), 0, Math.cos(halfYaw)] as Vec4,
      };
    });
  };

  scene.objects.forEach((o, index) => {
    if (o.type === "water") fluids.push({ index, id: o.id });
    if (!o.physics) return;
    if (o.type === "scatter") {
      if (o.physics.body === "dynamic") warn("physics-approximated", index, `A scatter kit cannot fall as one body ("${o.id}"); each placed model is a static collider instead.`, `Remove "physics" from "${o.id}" to keep the same colliders without the warning.`);
      bodies.push(...scatterBodies(o, index, o.physics.material));
      return;
    }
    const physics = o.physics;
    if (o.type === "water") {
      warn("physics-unsupported", index, `"${o.id}" is water, which already acts as water for the things that float in it; its "physics" field was ignored.`, `Remove "physics" from "${o.id}".`);
      return;
    }
    if (o.parent !== undefined) {
      warn("physics-with-parent", index, `"${o.id}" has a parent, and physics cannot move a child object by itself, so "${o.id}" is not simulated.`, `Remove "parent" from "${o.id}" (give it a world position), or remove its "physics".`);
      return;
    }
    const result = physicsShapeFor(o, physics.body);
    if (!result.ok) {
      warn("physics-unsupported", index, `"${o.id}" ${result.reason}, so it is not simulated.`, `Use one of these types for physics objects: ${PHYSICS_TYPES.join(", ")}.`);
      return;
    }
    if (result.approximation) warn("physics-approximated", index, `${result.approximation} ("${o.id}")`, `If the exact shape matters, build "${o.id}" from a box or a sphere.`);
    if (!isKnownMaterial(physics.material)) {
      warn("physics-unknown-material", index, `"${physics.material}" is not a known material, so "${DEFAULT_PHYSICS_MATERIAL}" is used for "${o.id}".`, `Use a material from the list in the instructions (for example wood, iron, rubber, ice, concrete, foam).`);
    }
    const moved = movedBy.get(o.id);
    if (moved && physics.body === "dynamic") {
      warn("physics-animation-conflict", index, `"${o.id}" is a falling body but also has ${[...new Set(moved)].join("/")} animation; the simulation decides where it goes, so that animation is ignored.`, `Remove the animation from "${o.id}", or set its physics body to "kinematic" if you want to move it yourself.`);
    } else if (moved && physics.body === "static") {
      warn("physics-animation-conflict", index, `"${o.id}" is a static body but has ${[...new Set(moved)].join("/")} animation; a static body is treated as fixed where it starts.`, `Set the physics body of "${o.id}" to "kinematic" so it can move and push things.`);
    }
    bodies.push({ index, id: o.id, kind: physics.body, shape: result, material: physics.material, velocity: physics.velocity });
  });

  // Full physics: once anything in the scene falls, everything solid is solid. Objects that named no
  // "physics" become colliders with their natural material (animated ones kinematic, so a moving car or
  // character pushes what it hits); catalogue models collide with their measured box and scatter kits
  // with one collider per placed model. Scenes with nothing dynamic are untouched, so authored still
  // scenes never start falling.
  if (bodies.some((b) => b.kind === "dynamic")) {
    scene.objects.forEach((o, index) => {
      if (o.physics || o.type === "water" || o.parent !== undefined || o.visible === false) return;
      if (!(PHYSICS_TYPES as readonly string[]).includes(o.type)) return;
      const material = NATURAL_MATERIAL[o.type] ?? DEFAULT_PHYSICS_MATERIAL;
      if (o.type === "scatter") {
        bodies.push(...scatterBodies(o, index, material));
        return;
      }
      const kind: PhysicsBodyKind = movedBy.has(o.id) ? "kinematic" : "static";
      const result = physicsShapeFor(o, kind);
      if (result.ok) bodies.push({ index, id: o.id, kind, shape: result, material, velocity: [0, 0, 0], auto: true });
    });
  }

  const dynamic = bodies.filter((b) => b.kind === "dynamic");
  if (dynamic.length > 0 && !bodies.some((b) => b.kind !== "dynamic")) {
    const first = dynamic[0];
    warn("physics-no-ground", first.index, `Nothing in the scene is solid ground (no static or kinematic physics body), so everything with physics will fall forever.`, `Give the floor "physics": { "body": "static" } (a plane, box or road works).`);
  }
  return { bodies, fluids: dynamic.length > 0 ? fluids : [], issues };
}

// ---- stale-file detection -----------------------------------------------------------------------------------------------------

/**
 * A fingerprint of everything that decides what the simulation produces. It is stored inside the baked file, so a
 * saved and reopened project can tell whether the file still matches the scene.
 */
export function physicsInputHash(scene: Scene): string {
  const plan = planPhysics(scene);
  const involved = new Set([...plan.bodies.map((b) => b.id), ...plan.fluids.map((f) => f.id)]);
  const numbers = (v: readonly number[] | undefined) => (v ? [...v] : null);
  const objects = plan.bodies.map((b) => {
    const o = scene.objects[b.index];
    return [b.id, o.type, numbers(o.size), numbers(o.scale), Object.entries(o.params).sort(([a], [c]) => (a < c ? -1 : 1)), numbers(b.position ?? o.position), numbers(o.rotation), o.rotationOrder, numbers(b.quaternion ?? o.quaternion), b.kind, b.material, numbers(b.velocity), b.shape.shape, numbers(b.shape.offset)];
  });
  const water = plan.fluids.map((f) => {
    const o = scene.objects[f.index];
    return [o.id, numbers(o.size), numbers(o.scale), numbers(o.position), Object.entries(o.params).sort(([a], [c]) => (a < c ? -1 : 1))];
  });
  const tracks = scene.animations.filter((t) => involved.has(t.target)).map((t) => [t.target, t.property, t.easing, t.loop, t.keyframes.map((k) => [k.time, k.value, k.easing ?? null])]);
  const text = JSON.stringify([SOLVER_VERSION, scene.settings.fps, scene.settings.duration, objects, water, tracks]);
  return sha256Hex(new TextEncoder().encode(text));
}
