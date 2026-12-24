/**
 * Browser side of "animal" layers: draws every picture a scene needs before the video is made, and keeps them so the
 * same animal is not drawn twice.
 */
import type { Quality, Scene, SceneLayer } from "@/lib/scene-studio/types";
import { renderSprite, spriteCount, spriteIndex } from "@/lib/scene-studio/kits/sprite";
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
  /** The picture name for an animal layer at this time in the scene. */
  assetFor(layerId: string, time: number): string;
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
  const info = new Map<string, { count: number; pose?: string; start: number }>();
  const total = layers.reduce((sum, l) => sum + spriteCount(specOf(l)), 0);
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
    for (const layer of layers) {
      const spec = specOf(layer);
      const [w, h] = layer.size;
      const fit = Math.min(scale, LONGEST[quality] / Math.max(w, h));
      const width = Math.max(32, Math.round(w * fit));
      const height = Math.max(32, Math.round(h * fit));
      const count = spriteCount(spec);
      info.set(layer.id, { count, pose: layer.pose, start: layer.start });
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
        images.set(`animal:${layer.id}:${index}`, bitmap);
        onProgress?.(++done, total);
      }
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
    assetFor(layerId, time) {
      const layer = info.get(layerId);
      return layer
        ? `animal:${layerId}:${spriteIndex(layer.count, layer.pose, time - layer.start)}`
        : "";
    },
  };
}
