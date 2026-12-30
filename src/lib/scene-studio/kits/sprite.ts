/**
 * Animal pictures for a scene: see-through, with the same scale and ground line in every frame of a walk or wingbeat,
 * so they can be laid on top of anything. Pure code (no DOM), so it runs in a worker and in the tests.
 */
import { resolveAnimal } from "./animals.ts";
import { buildBird } from "./bird.ts";
import { buildCat, resolveCat } from "./cat.ts";
import { SWIMMERS } from "./fishes.ts";
import { buildSwimmer } from "./swimmer.ts";
import { extent, renderCreature } from "./kit-render.ts";
import type { Creature, Look, Picture } from "./kit-render.ts";
import { buildAnimal } from "./quadruped.ts";

export interface AnimalSpec {
  animal?: string;
  variant?: string;
  coat?: string;
  pose?: string;
  look?: string;
  turn?: number;
}

/** Where the feet stand inside the picture, as a fraction of its height. */
export const GROUND = 0.93;
const CYCLE = {
  walk: { frames: 12, perSecond: 1.1 },
  fly: { frames: 10, perSecond: 1.6 },
  swim: { frames: 12, perSecond: 0.9 },
};

interface Plan {
  look: Look;
  turn: number;
  pose: "still" | "walk" | "fly" | "swim";
  /** Camera looking down, in degrees, when the animal asks for it. */
  pitch?: number;
  build(step: number): Creature & { middle?: number };
}

function planOf(spec: AnimalSpec): Plan {
  const input = Object.fromEntries(Object.entries(spec).filter(([, value]) => value !== undefined));
  const { request, notes } = resolveAnimal(input);
  if (!request) throw new Error(notes.join(" "));
  if (request.kit === "cat") {
    const cat = resolveCat(request.input).request;
    return {
      look: cat.look,
      turn: cat.turn,
      pose: cat.pose === "walk" ? "walk" : "still",
      build: (step) => buildCat({ ...cat, step }),
    };
  }
  const { look, turn } = request;
  if (request.kit === "swimmer") {
    const shape = request.shape;
    return {
      look,
      turn,
      pose: shape.pose === "swim" ? "swim" : "still",
      pitch: SWIMMERS[shape.species].view?.[1],
      build: (step) => buildSwimmer({ ...shape, step }),
    };
  }
  if (request.kit === "bird") {
    const shape = request.shape;
    const pose = shape.pose === "stand" ? "still" : shape.pose;
    return { look, turn, pose, build: (step) => buildBird({ ...shape, step }) };
  }
  const shape = request.shape;
  return {
    look,
    turn,
    pose: shape.pose === "walk" ? "walk" : "still",
    build: (step) => buildAnimal({ ...shape, step }),
  };
}

/** How many different pictures this animal needs: one when it holds still. */
export function spriteCount(spec: AnimalSpec): number {
  const { pose } = planOf(spec);
  return pose === "still" ? 1 : CYCLE[pose].frames;
}

/** Which of those pictures shows at this many seconds into the layer. */
export function spriteIndex(count: number, pose: string | undefined, seconds: number): number {
  if (count <= 1) return 0;
  const { perSecond } = /fly/.test(pose ?? "")
    ? CYCLE.fly
    : /swim/.test(pose ?? "")
      ? CYCLE.swim
      : CYCLE.walk;
  return Math.floor(Math.max(0, seconds) * perSecond * count) % count;
}

/**
 * The same animal as it should be drawn while it is being moved across the picture, or nothing when it already moves (or
 * cannot): legs walk, fish swim, and a bird well above the ground flies. A pose the scene names is left alone.
 */
export function travellingSpec(spec: AnimalSpec, offGround: boolean): AnimalSpec | undefined {
  if (spec.pose !== undefined) return undefined;
  const { request } = resolveAnimal({ animal: spec.animal, variant: spec.variant });
  if (!request) return undefined;
  const pose = request.kit === "swimmer" ? "swim" : request.kit === "bird" ? (offGround ? "fly" : undefined) : "walk";
  if (!pose) return undefined;
  const moving = { ...spec, pose };
  return spriteCount(moving) > 1 ? moving : undefined;
}

export function renderSprite(
  spec: AnimalSpec,
  width: number,
  height: number,
  index: number,
): Picture {
  const plan = planOf(spec);
  const count = plan.pose === "still" ? 1 : CYCLE[plan.pose].frames;
  const creature = plan.build(index / count);
  // one scale for the whole cycle, measured where the animal is widest (wings level, or the first step)
  const size = extent(plan.pose === "fly" ? plan.build(0.5) : plan.build(0));
  const across = (width * 0.9) / (2 * size.half);
  // things off the ground are held in the middle of the picture, so their height is measured from there
  const afloat = creature.middle !== undefined && plan.pose !== "fly";
  const pxPerCm =
    plan.pose === "fly"
      ? across
      : afloat
        ? Math.min(across, (height * 0.45) / (size.top - creature.middle!))
        : Math.min(across, (height * 0.86) / (size.top + size.half * 0.2));
  return renderCreature(creature, {
    width,
    height,
    look: plan.look,
    turn: plan.turn,
    pxPerCm,
    middle: creature.middle,
    pitch: plan.pitch,
    background: null,
    shadow: plan.pose !== "fly" && creature.middle === undefined,
  });
}
