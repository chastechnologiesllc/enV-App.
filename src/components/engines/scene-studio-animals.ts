/**
 * Browser side of "animal" layers: draws every picture a scene needs before the video is made, and keeps them so the
 * same animal is not drawn twice.
 */
import type { Quality, Scene, SceneLayer } from "@/lib/scene-studio/types";
import type { LayerState } from "@/lib/scene-studio/frame-state";
import { renderSprite, spriteCount, spriteIndex, travellingSpec } from "@/lib/scene-studio/kits/sprite";
import type { AnimalSpec } from "@/lib/scene-studio/kits/sprite";

/** Longest side of an animal picture: larger is sharper and slower to draw. */
const LONGEST: Record<Quality, number> = { low: 360, medium: 540, high: 720 };
const KEPT = 72;
const kept = new Map<string, ImageBitmap>();

const specOf = (layer: AnimalSpec): AnimalSpec => ({
  animal: layer.animal,
  variant: layer.variant,
  coat: layer.coat,
  pose: layer.pose,
  look: layer.look,
  turn: layer.turn,
});

function startWorker() {
  if (typeof Worker === "undefined") return null;
  try {
    return new Worker(new URL("../../lib/scene-studio/kits/sprite.worker.ts", import.meta.url), {
      type: "module",
      name: "env-scene-animals",
    });
  } catch {
    return null;
  }
}

export interface AnimalPictures {
  images: ReadonlyMap<string, ImageBitmap>;
  /** The picture for an animal layer at this time: walking while it travels, and facing the way it goes. */
  layerAt(layer: LayerState, time: number): LayerState;
}

export async function drawAnimals(
  scene: Scene,
  scale: number,
  quality: Quality,
  onProgress?: (done: number, total: number) => void,
  signal?: AbortSignal,
): Promise<AnimalPictures> {
  const layers = scene.layers.filter(
    (l): l is SceneLayer & { animal: string } => l.type === "animal" && !!l.animal,
  );
  const images = new Map<string, ImageBitmap>();
  interface Cycle { count: number; pose?: string; prefix: string }
  const info = new Map<string, { still: Cycle; moving?: Cycle; start: number; turned: boolean }>();
  // an animal with a moving position needs its walking (or swimming, flying) pictures as well
  const sets = layers.map((layer) => {
    const spec = specOf(layer);
    const moves = !!layer.physics || scene.animations.some((a) => a.target === layer.id && a.property === "position");
    const offGround = layer.position[1] < scene.settings.height * 0.6;
    return { layer, spec, moving: moves ? travellingSpec(spec, offGround) : undefined };
  });
  const total = sets.reduce((sum, s) => sum + spriteCount(s.spec) + (s.moving ? spriteCount(s.moving) : 0), 0);
  let done = 0;
  let worker = layers.length > 0 ? startWorker() : null;
  let jobs = 0;

  const draw = (
    spec: AnimalSpec,
    width: number,
    height: number,
    index: number,
  ): Promise<Uint8ClampedArray> => {
    const here = () => renderSprite(spec, width, height, index).rgba;
    const running = worker;
    if (!running) return new Promise((resolve) => setTimeout(() => resolve(here()), 0));
    return new Promise((resolve, reject) => {
      const id = ++jobs;
      const stop = () => reject(new DOMException("Stopped", "AbortError"));
      signal?.addEventListener("abort", stop, { once: true });
      running.onmessage = ({ data }) => {
        if (data.id !== id) return;
        signal?.removeEventListener("abort", stop);
        if (data.error) reject(new Error(data.error));
        else resolve(data.rgba);
      };
      // a browser that cannot run this worker draws on the page instead
      running.onerror = () => {
        signal?.removeEventListener("abort", stop);
        running.terminate();
        worker = null;
        resolve(here());
      };
      running.postMessage({ id, spec, width, height, index });
    });
  };

  try {
    for (const { layer, spec, moving } of sets) {
      const [w, h] = layer.size;
      const fit = Math.min(scale, LONGEST[quality] / Math.max(w, h));
      const width = Math.max(32, Math.round(w * fit));
      const height = Math.max(32, Math.round(h * fit));
      const drawSet = async (spec: AnimalSpec, prefix: string): Promise<Cycle> => {
        const count = spriteCount(spec);
        for (let index = 0; index < count; index++) {
          if (signal?.aborted) throw new DOMException("Stopped", "AbortError");
          const key = JSON.stringify([spec, width, height, index]);
          let bitmap = kept.get(key);
          if (!bitmap) {
            const rgba = await draw(spec, width, height, index);
            bitmap = await createImageBitmap(
              new ImageData(new Uint8ClampedArray(rgba), width, height),
            );
            kept.set(key, bitmap);
          }
          images.set(`${prefix}:${index}`, bitmap);
          onProgress?.(++done, total);
        }
        return { count, pose: spec.pose, prefix };
      };
      info.set(layer.id, {
        still: await drawSet(spec, `animal:${layer.id}`),
        ...(moving ? { moving: await drawSet(moving, `animal-moving:${layer.id}`) } : {}),
        start: layer.start,
        // a turn the scene chose is kept as it is
        turned: layer.turn !== undefined,
      });
    }
  } finally {
    worker?.terminate();
    for (const key of kept.keys()) {
      if (kept.size <= KEPT) break;
      if (![...images.values()].includes(kept.get(key)!)) kept.delete(key);
    }
  }

  return {
    images,
    layerAt(layer, time) {
      const found = info.get(layer.id);
      if (!found) return { ...layer, type: "image", asset: "" };
      const travel = layer.travel;
      const walking = travel && found.moving && travel.speed >= 12 ? found.moving : undefined;
      let asset: string;
      if (walking) {
        // one cycle for about a third of the animal's width, so the feet keep pace with the ground
        const cycle = Math.max(1, Math.abs(layer.size[0] * layer.scale[0]) * 0.35);
        const index = Math.floor((travel!.travelled / cycle) * walking.count) % walking.count;
        asset = `${walking.prefix}:${index}`;
      } else {
        const cycle = found.still;
        asset = `${cycle.prefix}:${spriteIndex(cycle.count, cycle.pose, time - found.start)}`;
      }
      const flip = !found.turned && travel?.heading === -1;
      return { ...layer, type: "image", asset, ...(flip ? { scale: [-layer.scale[0], layer.scale[1]] } : {}) };
    },
  };
}
