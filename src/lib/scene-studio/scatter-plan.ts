/**
 * Where to put many of one kind of thing: trees round a clearing, grass across a meadow, rocks on a hillside. A seeded "dart
 * throwing": random spots are tried one at a time and kept only if they are not on top of a spot already kept, so the result looks
 * natural (no grid, no clumps stacked in each other), is the same every time for the same numbers, and never lands on the
 * things the scene keeps clear (the stage, the people, other props).
 *
 * The camera looks down −Z from +Z, so an arc of 360 is a ring all round, 180 is the far half (behind the stage), and a smaller
 * arc is a fan behind the stage. Pure and deterministic.
 */
import type { Kit } from "./scenery-assets.ts";

export interface Disc {
  x: number;
  z: number;
  r: number;
}

export interface ScatterSpec {
  kit: Pick<Kit, "models" | "height" | "spread" | "native">;
  /** How many to place at most (fewer when the area is full). */
  count: number;
  /** Nearest and farthest distance from the middle, in metres. */
  innerRadius: number;
  outerRadius: number;
  /** How much of a circle, in degrees (360 = all round), centred on straight ahead of the camera (−Z). */
  arc: number;
  seed: number;
  /** Multiplies the kit's real-world heights. */
  sizeScale: number;
  /** 0 = spread evenly over the area, 1 = crowd towards the inner edge. */
  nearBias: number;
  /** Spots to keep clear. */
  avoid?: readonly Disc[];
  /** Only spots with z between these (a strip of land beside the sea). */
  zMin?: number;
  zMax?: number;
}

export interface Placement {
  /** Index into the kit's models. */
  model: number;
  x: number;
  z: number;
  /** Turn about the vertical axis, radians. */
  yaw: number;
  /** Real-world height in metres (the model's own scale for a `native` kit, times `sizeScale`). */
  height: number;
  /** For `native` kits: the multiple of the model's own size. */
  scale: number;
}

/** A small, fast, well-spread generator: the same seed always gives the same numbers. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** How many tries per wanted item before the area is called full. */
const TRIES_PER_ITEM = 30;
/** Two items may overlap by this much of their room (crowns touch and mix in a real wood). */
const OVERLAP = 0.7;

export function planScatter(spec: ScatterSpec): Placement[] {
  const models = spec.kit.models.length;
  if (models === 0 || !(spec.count >= 1)) return [];
  const rand = mulberry32(Math.floor(spec.seed));
  const inner = Math.max(0, spec.innerRadius);
  const outer = Math.max(inner + 0.01, spec.outerRadius);
  const span = (Math.min(360, Math.max(1, spec.arc)) * Math.PI) / 180;
  const bias = Math.min(1, Math.max(0, spec.nearBias));
  const wanted = Math.min(400, Math.floor(spec.count));
  const kept: { x: number; z: number; r: number }[] = [];
  const out: Placement[] = [];
  // a shuffled order of the models, repeated, so every one shows up before any shows up twice
  let bag: number[] = [];
  const nextModel = (): number => {
    if (bag.length === 0) {
      bag = Array.from({ length: models }, (_, i) => i);
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [bag[i], bag[j]] = [bag[j] as number, bag[i] as number];
      }
    }
    return bag.pop() as number;
  };
  for (let tries = 0; out.length < wanted && tries < wanted * TRIES_PER_ITEM; tries++) {
    const u = rand();
    const r = Math.sqrt(inner * inner + (outer * outer - inner * inner) * Math.pow(u, 1 + bias * 1.2));
    const theta = (rand() - 0.5) * span;
    const x = r * Math.sin(theta);
    const z = -r * Math.cos(theta);
    if (z < (spec.zMin ?? -Infinity) || z > (spec.zMax ?? Infinity)) continue;
    const [lo, hi] = spec.kit.height;
    const height = (lo + (hi - lo) * rand()) * spec.sizeScale;
    const room = Math.max(0.05, height * spec.kit.spread);
    const model = nextModel();
    let clear = true;
    for (const d of spec.avoid ?? []) if (Math.hypot(x - d.x, z - d.z) < d.r + room * 0.5) { clear = false; break; }
    if (clear) for (const k of kept) if (Math.hypot(x - k.x, z - k.z) < (room + k.r) * OVERLAP) { clear = false; break; }
    if (!clear) {
      bag.push(model); // that model was not used: put it back so the bag still holds each once
      continue;
    }
    kept.push({ x, z, r: room });
    out.push({ model, x: Math.round(x * 1000) / 1000, z: Math.round(z * 1000) / 1000, yaw: Math.round(rand() * Math.PI * 2 * 1000) / 1000, height: Math.round(height * 1000) / 1000, scale: spec.kit.native ? Math.round((0.85 + rand() * 0.3) * spec.sizeScale * 1000) / 1000 : 1 });
  }
  return out;
}
