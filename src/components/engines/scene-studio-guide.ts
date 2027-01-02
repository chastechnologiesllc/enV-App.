/**
 * Browser-only half of the drawn looks: before the video is made, looks at each photo and at moments of each clip that a
 * drawn look will redraw, and notes where the people and faces are and how the tone should be corrected
 * (lib/scene-studio/swap-guide.ts holds it). The detectors are closed before the video is drawn, so a small phone never
 * holds them together with the rest. If they cannot run, the looks are still drawn, only without face details.
 */
import { abortError, withTimeout } from "@/lib/scene-studio/bounded-wait";
import type { SequencePlan } from "@/lib/scene-studio/sequence-plan";
import { FACE_DETECTOR, PERSON_DETECTOR } from "@/lib/scene-studio/swap-model";
import type { DetectorSpec } from "@/lib/scene-studio/swap-model";
import { FACE_POINTS, GuideStore, autoHaze, autoLevels, fromCut, guideRequests, headCuts } from "@/lib/scene-studio/swap-guide";
import type { GuideRequest } from "@/lib/scene-studio/swap-guide";

/** Moments of a clip looked at each second, and the most in all (the places in between are blended). */
// often enough to follow quick hands and heads; the totals cover the same length of video as ten a second did
const RATE = 15;
const MOST = 2250;
const LOW_MOST = 750;
/** The longer side of the picture the detectors are given. */
const LONG_SIDE = 768;
const LOW_LONG_SIDE = 512;
/** A closer cut of the picture is enlarged to this before the face finder looks at it. */
const CUT_PIXELS = 384;
/** The longer side of the person mask that is kept. */
const MASK_SIDE = 256;
/** The longer side of the copies the tone correction is worked out from. */
const TONE_SIDE = 96;
const SCRIPT_TIMEOUT_MS = 30_000;
const LOAD_TIMEOUT_MS = 180_000;
const READ_TIMEOUT_MS = 45_000;
const SEEK_TIMEOUT_MS = 10_000;

interface Detector {
  setOptions(options: Record<string, unknown>): void;
  onResults(listener: (results: unknown) => void): void;
  initialize?(): Promise<void>;
  send(input: { image: HTMLCanvasElement }): Promise<void>;
  reset?(): void;
  close(): Promise<void>;
}
type DetectorConstructor = new (config: { locateFile(file: string): string }) => Detector;

const globalOf = (name: string): DetectorConstructor | undefined => (globalThis as unknown as Record<string, DetectorConstructor | undefined>)[name];

function loadScript(spec: DetectorSpec): Promise<void> {
  if (globalOf(spec.global)) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    const fail = () => {
      clearTimeout(timer);
      script.remove();
      reject(new Error("the download failed: check the connection"));
    };
    const timer = setTimeout(fail, SCRIPT_TIMEOUT_MS);
    script.src = spec.base + spec.script;
    script.crossOrigin = "anonymous";
    script.integrity = spec.integrity;
    script.onerror = fail;
    script.onload = () => {
      clearTimeout(timer);
      if (globalOf(spec.global)) resolve();
      else reject(new Error("it did not start on this browser"));
    };
    document.head.appendChild(script);
  });
}

interface Open {
  /** Gives the detector one picture and returns what it answered. */
  read(picture: HTMLCanvasElement): Promise<unknown>;
  reset(): void;
  close(): void;
}

async function open(spec: DetectorSpec, options: Record<string, unknown>): Promise<Open> {
  await loadScript(spec);
  const Made = globalOf(spec.global)!;
  const detector = new Made({ locateFile: (file) => spec.base + file });
  const close = () => {
    void detector.close().catch(() => {});
  };
  let latest: unknown = null;
  try {
    detector.setOptions(options);
    detector.onResults((results) => {
      latest = results;
    });
    if (detector.initialize) await withTimeout(detector.initialize(), LOAD_TIMEOUT_MS, "it took too long to load: check the connection");
  } catch (error) {
    close();
    throw error;
  }
  let started = false;
  return {
    async read(picture) {
      latest = null;
      // the first picture also waits for the model itself to arrive
      await withTimeout(detector.send({ image: picture }), started ? READ_TIMEOUT_MS : LOAD_TIMEOUT_MS, "it stopped answering on this device");
      started = true;
      return latest;
    },
    reset: () => detector.reset?.(),
    close,
  };
}

const canvasOf = (width: number, height: number): CanvasRenderingContext2D => {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("this browser cannot draw pictures on a canvas");
  return ctx;
};

const sized = (width: number, height: number, side: number): { width: number; height: number } => {
  const k = Math.min(1, side / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
};

/** One photo, or the asked moments of one clip, one at a time, on a canvas the size the detectors are given. */
async function eachPicture(blob: Blob, request: GuideRequest, side: number, signal: AbortSignal | undefined, each: (time: number, picture: HTMLCanvasElement) => Promise<void>): Promise<void> {
  if (request.kind === "image") {
    const bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });
    const to = sized(bitmap.width, bitmap.height, side);
    const ctx = canvasOf(to.width, to.height);
    ctx.drawImage(bitmap, 0, 0, to.width, to.height);
    bitmap.close();
    await each(0, ctx.canvas);
    return;
  }
  const element = document.createElement("video");
  element.muted = true;
  element.playsInline = true;
  element.preload = "auto";
  const url = URL.createObjectURL(blob);
  const once = (type: string, ms: number, start: () => void) =>
    new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        element.removeEventListener(type, done);
        element.removeEventListener("error", done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      element.addEventListener(type, done);
      element.addEventListener("error", done);
      start();
    });
  try {
    await once("loadeddata", 6000, () => {
      element.src = url;
    });
    if (!(element.videoWidth > 0)) throw new Error("this browser cannot open the clip");
    const to = sized(element.videoWidth, element.videoHeight, side);
    const ctx = canvasOf(to.width, to.height);
    for (const time of request.times) {
      if (signal?.aborted) throw abortError();
      const wanted = Math.max(0, Math.min(time, Number.isFinite(element.duration) ? element.duration - 0.02 : time));
      await once("seeked", SEEK_TIMEOUT_MS, () => {
        element.currentTime = wanted;
      });
      ctx.drawImage(element, 0, 0, to.width, to.height);
      await each(time, ctx.canvas);
    }
  } finally {
    element.removeAttribute("src");
    element.load();
    URL.revokeObjectURL(url);
  }
}

/** The faces the detector found, each as x, y pairs in fractions of the picture. */
function facesFrom(results: unknown): Float32Array[] {
  const found = (results as { multiFaceLandmarks?: Array<Array<{ x: number; y: number }>> } | null)?.multiFaceLandmarks ?? [];
  return found
    .filter((points) => points.length >= FACE_POINTS)
    .map((points) => {
      const face = new Float32Array(FACE_POINTS * 2);
      for (let i = 0; i < FACE_POINTS; i++) {
        face[i * 2] = points[i].x;
        face[i * 2 + 1] = points[i].y;
      }
      return face;
    });
}

/** Looks again, closer up, at heads that have no face yet, and returns the faces found there. */
async function closerLook(faces: Open, picture: HTMLCanvasElement, ctx: CanvasRenderingContext2D, mask: Uint8Array, maskWidth: number, maskHeight: number, found: readonly Float32Array[], most: number): Promise<Float32Array[]> {
  const cuts = headCuts(mask, maskWidth, maskHeight, found, most);
  const out: Float32Array[] = [];
  // The finder looks for new faces in every picture it is given (until it holds `most`), so nothing has to be cleared
  // between cuts; clearing it costs about a second each time.
  for (const cut of cuts) {
    ctx.drawImage(picture, cut.x * picture.width, cut.y * picture.height, cut.width * picture.width, cut.height * picture.height, 0, 0, CUT_PIXELS, CUT_PIXELS);
    for (const face of facesFrom(await faces.read(ctx.canvas))) out.push(fromCut(face, cut));
  }
  return out;
}

/** The person mask, shrunk to one byte a cell. */
function maskFrom(results: unknown, ctx: CanvasRenderingContext2D): Uint8Array | null {
  const mask = (results as { segmentationMask?: CanvasImageSource } | null)?.segmentationMask;
  if (!mask) return null;
  const { width, height } = ctx.canvas;
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(mask, 0, 0, width, height);
  const data = ctx.getImageData(0, 0, width, height).data;
  // the confidence is in the see-through channel; some browsers give it as red instead
  let channel = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 250) {
    channel = 3;
    break;
  }
  const out = new Uint8Array(width * height);
  for (let i = 0; i < out.length; i++) out[i] = data[i * 4 + channel];
  return out;
}

export interface PrepareGuideOptions {
  plan: SequencePlan;
  blobs: { get(name: string): Blob | undefined };
  lowMemory?: boolean;
  signal?: AbortSignal;
  onProgress?: (label: string, count?: string) => void;
}

export interface PreparedGuides {
  store: GuideStore;
  notes: string[];
}

export async function prepareGuides(options: PrepareGuideOptions): Promise<PreparedGuides> {
  const { plan, blobs, signal, lowMemory, onProgress } = options;
  const store = new GuideStore();
  const notes: string[] = [];
  const requests = guideRequests(plan.beats, RATE, lowMemory ? LOW_MOST : MOST);
  if (requests.length === 0) return { store, notes };
  // oil paint does not look at who is in the picture: its files only need their tone
  const people = new Set(plan.beats.filter((b) => b.restyle && b.restyle.style !== "oil" && b.media).map((b) => b.media!.file));

  let faces: Open | null = null;
  let persons: Open | null = null;
  const stop = () => {
    faces?.close();
    persons?.close();
    faces = null;
    persons = null;
  };
  const gaveUp = (error: unknown) => {
    stop();
    const reason = error instanceof Error ? error.message : "it could not run";
    notes.push(`Faces and people could not be looked for (${reason}), so the look was drawn without face details.`);
  };
  const mostFaces = lowMemory ? 3 : 5;
  let cutContext: CanvasRenderingContext2D | null = null;
  const total = requests.reduce((sum, r) => sum + r.times.length, 0);
  let finished = 0;
  try {
    if (people.size > 0) {
      try {
        onProgress?.("Face finder, first time only…");
        // the square model: the landscape one squashes an upright phone video and misses people
        persons = await open(PERSON_DETECTOR, { modelSelection: 0, selfieMode: false });
        faces = await open(FACE_DETECTOR, { maxNumFaces: mostFaces, refineLandmarks: false, selfieMode: false, minDetectionConfidence: 0.4, minTrackingConfidence: 0.4 });
      } catch (error) {
        if (signal?.aborted) throw error;
        gaveUp(error);
      }
    }
    for (const request of requests) {
      if (signal?.aborted) throw abortError();
      const blob = blobs.get(request.file);
      if (!blob) continue; // the painter already says the file is missing
      const tones: Uint8ClampedArray[] = [];
      let toneWidth = 0;
      let maskContext: CanvasRenderingContext2D | null = null;
      let toneContext: CanvasRenderingContext2D | null = null;
      try {
        faces?.reset();
        await eachPicture(blob, request, lowMemory ? LOW_LONG_SIDE : LONG_SIDE, signal, async (time, picture) => {
          onProgress?.("Finding faces and people…", `${++finished} of ${total}`);
          const tone = sized(picture.width, picture.height, TONE_SIDE);
          toneContext ??= canvasOf(tone.width, tone.height);
          toneWidth = toneContext.canvas.width;
          toneContext.drawImage(picture, 0, 0, tone.width, tone.height);
          tones.push(toneContext.getImageData(0, 0, tone.width, tone.height).data);
          let found: Float32Array[] = [];
          let mask: Uint8Array | null = null;
          if (people.has(request.file) && faces && persons) {
            const size = sized(picture.width, picture.height, MASK_SIDE);
            maskContext ??= canvasOf(size.width, size.height);
            try {
              mask = maskFrom(await persons.read(picture), maskContext);
              found = facesFrom(await faces.read(picture));
              if (mask) {
                cutContext ??= canvasOf(CUT_PIXELS, CUT_PIXELS);
                found = found.concat(await closerLook(faces, picture, cutContext, mask, size.width, size.height, found, mostFaces - found.length));
              }
            } catch (error) {
              if (signal?.aborted) throw error;
              gaveUp(error);
            }
          }
          store.add(request.file, time, found, mask);
        });
      } catch (error) {
        if (signal?.aborted) throw error;
        notes.push(`"${request.file}" could not be looked at, so it was drawn without face details.`);
      }
      const mask = maskContext as CanvasRenderingContext2D | null;
      if (tones.length > 0) {
        const levels = autoLevels(tones);
        store.describe(request.file, { maskWidth: mask?.canvas.width ?? 0, maskHeight: mask?.canvas.height ?? 0, levels, haze: autoHaze(tones, toneWidth, levels) });
        store.finish(request.file);
      }
    }
  } finally {
    stop();
  }
  if (signal?.aborted) throw abortError();
  return { store, notes };
}
