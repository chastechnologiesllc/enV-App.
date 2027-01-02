/**
 * Browser-only loading of a media sequence's pictures, clips and sounds with a small, steady memory use.
 *
 * - Pictures are decoded at about the size of the frame (never the camera's size), only when their beat is near, and
 *   let go again, so 200 photos cost about as much memory as 6.
 * - A clip is one detached <video> element while its beat is alive; each frame is copied into a canvas the size of the
 *   frame. Exporting waits for every seek, so the video is exact; previewing never waits.
 * - Sounds are decoded one file at a time while the export mixes them, and released.
 * - A beat with a `restyle` gets a redrawn copy of its picture or clip frame (scene-studio-restyle.ts), kept only while it
 *   is on screen. What the detectors found in it (scene-studio-guide.ts) is used when there is a `guide`.
 * - A beat with a `depth` (2.5D) gets a moved copy of that picture for each frame (scene-studio-depth.ts).
 *
 * The planning (what, when, how long) is in src/lib/scene-studio/sequence-plan.ts; the sizes and choices are in
 * media-budget.ts; the geometry is in compose2d.ts. This file only touches the browser.
 */
import type { Drawable } from "@/lib/scene-studio/compose2d";
import { cameraAt, depthViewKey } from "@/lib/scene-studio/depth-plan";
import type { DepthStore } from "@/lib/scene-studio/depth-plan";
import { imageSizeOf } from "@/lib/scene-studio/image-size";
import { DEFAULT_PIXEL_BUDGET_MP, LOW_MEMORY_PIXEL_BUDGET_MP, fitDecodeSize, megapixels, neededKeys, pickEvictions } from "@/lib/scene-studio/media-budget";
import { isRestyled, planRestyle, restyleKey, restyleStamp, restyleUniforms } from "@/lib/scene-studio/restyle-plan";
import { autoHaze, autoLevels, faceBox, guidePicture } from "@/lib/scene-studio/swap-guide";
import type { Guide, GuideStore, Haze, Levels } from "@/lib/scene-studio/swap-guide";
import { drawAt, duckEnvelope, mixClipInto } from "@/lib/scene-studio/sequence-plan";
import type { MediaDraw, SequenceAudioClip, SequencePlan } from "@/lib/scene-studio/sequence-plan";
import type { Quality } from "@/lib/scene-studio/types";
import { Restyler } from "./scene-studio-restyle";
import { lineWeightsNow, loadLineWeights } from "./scene-studio-lines";
import { fetchSceneStudioSound, sceneStudioSoundByFile } from "@/lib/scene-studio/sound-library";
import { DepthWarper } from "./scene-studio-depth";

/** Where the file bytes come from: loose files the person picked, or slices of a zip. Never copies. */
export interface MediaBlobs {
  get(name: string): Blob | undefined;
}

export interface MediaLoaderOptions {
  blobs: MediaBlobs;
  plan: SequencePlan;
  frame: { width: number; height: number };
  /** A phone with little memory: hold fewer decoded pictures. */
  lowMemory?: boolean;
  /** Seconds ahead of the current time to have pictures ready. */
  lookahead?: number;
  /** Frames per second and scene seed: the hand-drawn wobble of a restyle is redrawn by frame number. */
  fps?: number;
  seed?: number;
  /** A low setting draws a restyle more simply. */
  quality?: Quality;
  /** The depth maps for the 2.5D camera, worked out before the video is made. */
  depth?: DepthStore;
  /** Where the people and faces are in the pictures a drawn look redraws, worked out before the video is made. */
  guide?: GuideStore;
}

type Held = { drawable: Drawable; megapixels: number; lastNeeded: number };

/** The longer side of the small picture that tells the drawing where people and faces are. */
const GUIDE_SIDE = 480;

const SEEK_TIMEOUT_MS = 2500;

const newCanvas = (w: number, h: number): HTMLCanvasElement => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
};

const closeDrawable = (d: Drawable): void => {
  (d as unknown as { close?: () => void }).close?.();
};

interface ActiveVideo {
  element: HTMLVideoElement;
  url: string;
  canvas: HTMLCanvasElement;
  /** Seconds of the file whose frame is in `canvas`. */
  shown: number;
  ready: boolean;
}

export class MediaLoader {
  /** The decoded pictures and clip frames by file name: hand this to the 2D painter as `assets.images`. */
  readonly images = new Map<string, Drawable>();
  /** Files that could not be opened (the painter shows a labelled placeholder for them). */
  readonly missing = new Set<string>();
  /** Plain-words problems for the person. */
  readonly notes: string[] = [];
  private readonly opts: MediaLoaderOptions;
  private readonly held = new Map<string, Held>();
  private readonly inFlight = new Map<string, Promise<void>>();
  private readonly videos = new Map<string, ActiveVideo>();
  private readonly videoKeys: ReadonlySet<string>;
  private tick = 0;
  private disposed = false;
  private restyler: Restyler | null = null;
  /** The redrawn copies of the pictures on screen, by restyle key; `stamp` says what they show. */
  private readonly redrawn = new Map<string, { canvas: HTMLCanvasElement; stamp: string }>();
  private warper: DepthWarper | null = null;
  /** The 2.5D copies of the pictures on screen, by depth view key. */
  private readonly moved = new Map<string, { canvas: HTMLCanvasElement; stamp: string }>();
  /** The guide pictures of what is on screen, and the tone correction of files the detectors did not look at. */
  private readonly guidePictures = new Map<string, { stamp: string; data: Uint8ClampedArray; width: number; height: number }>();
  private readonly tones = new Map<string, { levels: Levels; haze: Haze }>();
  private readonly versions = new WeakMap<object, number>();
  private nextVersion = 1;
  private readonly said = new Set<string>();

  constructor(options: MediaLoaderOptions) {
    this.opts = options;
    this.videoKeys = new Set(options.plan.beats.filter((b) => b.kind === "video" && b.media).map((b) => b.media!.file));
  }

  /** Make ready what the moment `time` shows. `export` waits for every picture and every clip frame; `preview` waits only for pictures that are showing and not yet decoded. */
  async prepare(time: number, mode: "preview" | "export"): Promise<void> {
    if (this.disposed) return;
    const { plan, frame } = this.opts;
    const { now, soon } = neededKeys(plan, time, frame, this.opts.lookahead ?? 4);
    const draws = drawAt(plan, time, frame).draws;
    this.tick++;
    const showing: Promise<void>[] = [];
    const ahead: Promise<void>[] = [];
    for (const key of now) if (!this.videoKeys.has(key)) showing.push(this.ensureImage(key));
    for (const key of soon) if (!this.videoKeys.has(key)) ahead.push(this.ensureImage(key));
    const clipKeys = new Set<string>();
    for (const d of draws) {
      if (d.kind !== "video") continue;
      clipKeys.add(d.key);
      showing.push(this.ensureClipFrame(d.key, d.mediaTime ?? 0, mode));
    }
    // a drawn look's lines come from the line finder, whose numbers are fetched the first time one is shown
    const linesWanted = !lineWeightsNow() && draws.some((d) => d.kind !== "card" && isRestyled(d.restyle) && d.restyle.style !== "oil");
    if (linesWanted) showing.push(this.fetchLines());
    await Promise.all(mode === "export" ? [...showing, ...ahead] : showing);
    for (const key of now) {
      const held = this.held.get(key);
      if (held) held.lastNeeded = this.tick;
    }
    for (const key of soon) {
      const held = this.held.get(key);
      if (held) held.lastNeeded = Math.max(held.lastNeeded, this.tick - 0.5);
    }
    this.evict(new Set(now));
    this.releaseClips(clipKeys);
    this.redraw(draws, time);
    this.move(draws);
  }

  // ---- restyle ----------------------------------------------------------------------------------------------

  private say(note: string): void {
    if (this.said.has(note)) return;
    this.said.add(note);
    this.notes.push(note);
  }

  private async fetchLines(): Promise<void> {
    if (!(await loadLineWeights())) this.say("The line finder could not be loaded, so the lines were worked out the simpler way.");
  }

  /** A number that changes when a picture or clip canvas is replaced by another. */
  private versionOf(drawable: object): number {
    let v = this.versions.get(drawable);
    if (v === undefined) this.versions.set(drawable, (v = this.nextVersion++));
    return v;
  }

  /** Redraws what is on screen in its restyle, only when what it shows has changed, and lets the other copies go. */
  private redraw(draws: readonly MediaDraw[], time: number): void {
    if (this.disposed) return;
    const wanted = new Set<string>();
    const frameNumber = Math.round(time * (this.opts.fps ?? 30));
    const seed = this.opts.seed ?? 0;
    for (const d of draws) {
      if (d.kind === "card" || !isRestyled(d.restyle) || d.restyle.style === "none") continue;
      const source = this.images.get(d.key);
      if (!source || !(source.width > 0) || !(source.height > 0)) continue; // not loaded: the painter shows its placeholder
      const key = restyleKey(d.key, d.restyle);
      wanted.add(key);
      const plan = planRestyle({ ...d.restyle, style: d.restyle.style }, source, this.opts.quality);
      for (const note of plan.notes) this.say(note);
      const version = d.kind === "video" ? `${this.versionOf(source)}@${this.videos.get(d.key)?.shown ?? 0}` : `${this.versionOf(source)}`;
      const found = this.opts.guide?.at(d.key, d.kind === "video" ? d.mediaTime ?? 0 : 0);
      const stamp = `${restyleStamp(plan, version, frameNumber, seed)}|${found?.stamp ?? ""}`;
      const held = this.redrawn.get(key);
      if (held && held.stamp === stamp) continue;
      const canvas = held?.canvas ?? newCanvas(source.width, source.height);
      this.restyler ??= new Restyler();
      const picture = source as unknown as CanvasImageSource & { width: number; height: number };
      const faceWidth = found ? Math.max(0, ...found.faces.map((face) => faceBox(face).width)) * source.width : 0;
      const tone = found ?? this.toneOf(d.key, picture);
      const uniforms = restyleUniforms(plan, source, frameNumber, seed, { levels: tone?.levels, haze: tone?.haze, faceWidth });
      const sight = found ? { guide: this.guideOf(key, found, source), faces: found.faces, face: plan.face } : {};
      const drawn = this.restyler.render(picture, uniforms, canvas, d.kind === "video" ? { ...sight, clip: { key, time: d.mediaTime ?? 0 } } : sight);
      if (drawn) {
        this.redrawn.set(key, { canvas, stamp });
        this.images.set(key, canvas as unknown as Drawable);
      } else {
        wanted.delete(key);
        this.say("A drawn look could not be applied on this device, so the picture is shown as it is.");
      }
    }
    for (const key of [...this.redrawn.keys()]) {
      if (wanted.has(key)) continue;
      this.redrawn.delete(key);
      this.guidePictures.delete(key);
      this.images.delete(key);
    }
    if (this.restyler?.slow) this.say("This device has no WebGL for the drawn look, so it was drawn a slower, softer way.");
  }

  /** The guide for one moment as a small picture, remade only when what was found changes. */
  private guideOf(key: string, found: Guide, size: { width: number; height: number }): { data: Uint8ClampedArray; width: number; height: number } {
    const k = Math.min(1, GUIDE_SIDE / Math.max(size.width, size.height));
    const width = Math.max(1, Math.round(size.width * k));
    const height = Math.max(1, Math.round(size.height * k));
    const stamp = `${found.stamp}|${width}x${height}`;
    let held = this.guidePictures.get(key);
    if (!held || held.stamp !== stamp) this.guidePictures.set(key, (held = { stamp, data: guidePicture(found, width, height), width, height }));
    return held;
  }

  /** The tone correction of a file nobody looked at beforehand (a preview): worked out once, so a clip never pulses. */
  private toneOf(file: string, source: CanvasImageSource & { width: number; height: number }): { levels: Levels; haze: Haze } | undefined {
    const known = this.tones.get(file);
    if (known) return known;
    const k = Math.min(1, 96 / Math.max(source.width, source.height));
    const small = newCanvas(Math.max(1, Math.round(source.width * k)), Math.max(1, Math.round(source.height * k)));
    const ctx = small.getContext("2d", { willReadFrequently: true });
    if (!ctx) return undefined;
    ctx.drawImage(source, 0, 0, small.width, small.height);
    const pixels = ctx.getImageData(0, 0, small.width, small.height).data;
    const levels = autoLevels([pixels]);
    const tone = { levels, haze: autoHaze([pixels], small.width, levels) };
    this.tones.set(file, tone);
    return tone;
  }

  // ---- 2.5D -------------------------------------------------------------------------------------------------

  /** Moves the camera over each picture that asks for it and has depth, after any drawn look has been applied. */
  private move(draws: readonly MediaDraw[]): void {
    if (this.disposed) return;
    const wanted = new Set<string>();
    for (const d of draws) {
      if (d.kind === "card" || !d.depth) continue;
      const base = d.restyle ? restyleKey(d.key, d.restyle) : d.key;
      const source = this.images.get(base) ?? this.images.get(d.key);
      if (!source || !(source.width > 0) || !(source.height > 0)) continue;
      const map = this.opts.depth?.at(d.key, d.kind === "video" ? d.mediaTime ?? 0 : 0);
      if (!map) continue;
      const key = depthViewKey(base, d.depth, d.beat);
      const camera = cameraAt(d.depth, d.progress ?? 0, source.width / source.height);
      const picture = this.redrawn.get(base)?.stamp ?? (d.kind === "video" ? `${this.versionOf(source)}@${this.videos.get(d.key)?.shown ?? 0}` : `${this.versionOf(source)}`);
      const stamp = `${picture}|${map.stamp}|${camera.x},${camera.y},${camera.zoom},${camera.over}`;
      const held = this.moved.get(key);
      if (held && held.stamp === stamp) {
        wanted.add(key);
        continue;
      }
      const canvas = held?.canvas ?? newCanvas(source.width, source.height);
      this.warper ??= new DepthWarper();
      if (this.warper.render(source as unknown as CanvasImageSource & { width: number; height: number }, map, camera, canvas)) {
        wanted.add(key);
        this.moved.set(key, { canvas, stamp });
        this.images.set(key, canvas as unknown as Drawable);
      } else {
        this.say("The 2.5D camera could not be drawn on this device, so the picture stays still.");
      }
    }
    for (const key of [...this.moved.keys()]) {
      if (wanted.has(key)) continue;
      this.moved.delete(key);
      this.images.delete(key);
    }
    if (this.warper?.slow) this.say("This device has no WebGL for the 2.5D camera, so it was drawn a slower, softer way.");
  }

  private budget(): number {
    return this.opts.lowMemory ? LOW_MEMORY_PIXEL_BUDGET_MP : DEFAULT_PIXEL_BUDGET_MP;
  }

  private evict(keep: ReadonlySet<string>): void {
    const gone = pickEvictions([...this.held].map(([key, h]) => ({ key, megapixels: h.megapixels, lastNeeded: h.lastNeeded })), keep, this.budget());
    for (const key of gone) {
      const h = this.held.get(key);
      if (!h) continue;
      this.held.delete(key);
      this.images.delete(key);
      closeDrawable(h.drawable);
    }
  }

  // ---- pictures ---------------------------------------------------------------------------------------------

  private ensureImage(key: string): Promise<void> {
    if (this.images.has(key) || this.missing.has(key)) return Promise.resolve();
    const running = this.inFlight.get(key);
    if (running) return running;
    const job = this.decodeImage(key).finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, job);
    return job;
  }

  private async decodeImage(key: string): Promise<void> {
    const blob = this.opts.blobs.get(key);
    if (!blob) {
      this.fail(key, `The picture "${key}" was not added, so a grey card is shown in its place.`);
      return;
    }
    try {
      let size = imageSizeOf(new Uint8Array(await blob.slice(0, 65536).arrayBuffer()));
      let drawable: Drawable;
      if (size) {
        const target = fitDecodeSize(size.width, size.height, this.opts.frame);
        const bitmap = await createImageBitmap(blob, { resizeWidth: target.width, resizeHeight: target.height, resizeQuality: "medium", imageOrientation: "from-image" });
        drawable = bitmap as unknown as Drawable;
        size = { width: bitmap.width, height: bitmap.height };
      } else {
        // a format whose header this code does not read: decode it, then keep only a frame-sized copy
        const whole = await createImageBitmap(blob, { imageOrientation: "from-image" });
        const target = fitDecodeSize(whole.width, whole.height, this.opts.frame);
        if (target.width >= whole.width) {
          drawable = whole as unknown as Drawable;
        } else {
          const canvas = newCanvas(target.width, target.height);
          canvas.getContext("2d")!.drawImage(whole, 0, 0, target.width, target.height);
          whole.close();
          drawable = canvas as unknown as Drawable;
        }
        size = { width: target.width, height: target.height };
      }
      if (this.disposed) {
        closeDrawable(drawable);
        return;
      }
      this.held.set(key, { drawable, megapixels: megapixels(size), lastNeeded: this.tick });
      this.images.set(key, drawable);
    } catch {
      this.fail(key, `The picture "${key}" could not be opened by this browser, so a grey card is shown in its place.`);
    }
  }

  private fail(key: string, note: string): void {
    if (this.missing.has(key)) return;
    this.missing.add(key);
    this.notes.push(note);
  }

  // ---- clips ------------------------------------------------------------------------------------------------

  private async ensureClipFrame(key: string, time: number, mode: "preview" | "export"): Promise<void> {
    if (this.missing.has(key)) return;
    let active = this.videos.get(key);
    if (!active) {
      const blob = this.opts.blobs.get(key);
      if (!blob) {
        this.fail(key, `The clip "${key}" was not added, so a grey card is shown in its place.`);
        return;
      }
      const element = document.createElement("video");
      element.muted = true;
      element.playsInline = true;
      element.preload = "auto";
      element.crossOrigin = "anonymous";
      const url = URL.createObjectURL(blob);
      active = { element, url, canvas: newCanvas(2, 2), shown: -1, ready: false };
      this.videos.set(key, active);
      const metadata = new Promise<boolean>((resolve) => {
        const done = (ok: boolean) => {
          element.removeEventListener("loadeddata", onData);
          element.removeEventListener("error", onError);
          resolve(ok);
        };
        const onData = () => done(true);
        const onError = () => done(false);
        element.addEventListener("loadeddata", onData);
        element.addEventListener("error", onError);
        setTimeout(() => done(element.readyState >= 2), 6000);
      });
      element.src = url;
      const ok = await metadata;
      if (!ok || element.videoWidth === 0) {
        this.dropClip(key);
        this.fail(key, `The clip "${key}" could not be opened by this browser, so a grey card is shown in its place.`);
        return;
      }
      const target = fitDecodeSize(element.videoWidth, element.videoHeight, this.opts.frame);
      active.canvas = newCanvas(target.width, target.height);
      active.ready = true;
      this.images.set(key, active.canvas as unknown as Drawable);
    }
    if (!active.ready) return;
    const wanted = Math.max(0, Math.min(time, Number.isFinite(active.element.duration) ? active.element.duration - 0.02 : time));
    if (Math.abs(active.shown - wanted) < 0.001) return;
    if (mode === "export" || active.shown < 0 || Math.abs(active.element.currentTime - wanted) > 0.5) {
      await this.seek(active.element, wanted, mode === "export" ? SEEK_TIMEOUT_MS : 400);
    }
    try {
      active.canvas.getContext("2d")!.drawImage(active.element, 0, 0, active.canvas.width, active.canvas.height);
      active.shown = wanted;
    } catch {
      /* keep the last frame */
    }
  }

  private seek(element: HTMLVideoElement, time: number, timeoutMs: number): Promise<void> {
    return new Promise((resolve) => {
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        element.removeEventListener("seeked", done);
        resolve();
      };
      element.addEventListener("seeked", done);
      setTimeout(done, timeoutMs);
      try {
        element.currentTime = time;
      } catch {
        done();
      }
    });
  }

  private dropClip(key: string): void {
    const v = this.videos.get(key);
    if (!v) return;
    try {
      v.element.pause();
      v.element.removeAttribute("src");
      v.element.load();
    } catch {
      /* already gone */
    }
    URL.revokeObjectURL(v.url);
    this.videos.delete(key);
    this.images.delete(key);
  }

  private releaseClips(keep: ReadonlySet<string>): void {
    for (const key of [...this.videos.keys()]) if (!keep.has(key)) this.dropClip(key);
  }

  dispose(): void {
    this.disposed = true;
    this.restyler?.dispose();
    this.restyler = null;
    this.redrawn.clear();
    this.guidePictures.clear();
    this.warper?.dispose();
    this.warper = null;
    this.moved.clear();
    for (const key of [...this.videos.keys()]) this.dropClip(key);
    for (const h of this.held.values()) closeDrawable(h.drawable);
    this.held.clear();
    this.images.clear();
  }

  /** How many decoded pictures and how many megapixels are held right now (for the memory note and tests). */
  stats(): { pictures: number; megapixels: number; clips: number } {
    let mp = 0;
    for (const h of this.held.values()) mp += h.megapixels;
    return { pictures: this.held.size, megapixels: mp, clips: this.videos.size };
  }
}

// ---- sound -------------------------------------------------------------------------------------------------------

const MAX_AUDIO_FILE_BYTES = 150 * 1024 * 1024;

async function decodeMono(blob: Blob, rate: number): Promise<Float32Array | null> {
  if (blob.size > MAX_AUDIO_FILE_BYTES) return null;
  try {
    const context = new OfflineAudioContext(1, 1, rate);
    const buffer = await context.decodeAudioData(await blob.arrayBuffer());
    const mono = new Float32Array(buffer.length);
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const channel = buffer.getChannelData(c);
      for (let i = 0; i < mono.length; i++) mono[i] += channel[i] / buffer.numberOfChannels;
    }
    return mono;
  } catch {
    return null;
  }
}

/**
 * Mix the sequence's sounds (clip sound, sound effects, recorded voices, music with ducking) into `out`. Decodes one file at
 * a time and lets it go. A file that cannot be decoded is skipped with a note; the export never stops for it.
 */
export async function mixSequenceAudio(out: Float32Array, rate: number, plan: SequencePlan, blobs: MediaBlobs, notes: string[], signal?: AbortSignal): Promise<void> {
  if (plan.audio.length === 0) return;
  const duck = plan.duck ? duckEnvelope(plan.duckRanges, plan.duration) : undefined;
  const byFile = new Map<string, SequenceAudioClip[]>();
  for (const clip of plan.audio) byFile.set(clip.file, [...(byFile.get(clip.file) ?? []), clip]);
  for (const [file, clips] of byFile) {
    if (signal?.aborted) return;
    // Uploaded files first; a built-in library sound is downloaded on demand (and cached for the session).
    let blob = blobs.get(file);
    if (!blob) {
      const librarySound = sceneStudioSoundByFile(file);
      if (librarySound) blob = (await fetchSceneStudioSound(librarySound, signal).catch(() => null)) ?? undefined;
    }
    if (!blob) {
      notes.push(`The sound "${file}" was not added, so it is left out.`);
      continue;
    }
    const samples = await decodeMono(blob, rate);
    if (!samples) {
      const clipOnly = clips.every((c) => c.role === "clip");
      notes.push(clipOnly ? `The clip "${file}" has no sound this browser can read, so it plays without sound.` : `The sound "${file}" could not be used (this browser cannot read it, or it is too large), so it is left out.`);
      continue;
    }
    for (const clip of clips) mixClipInto(out, rate, samples, rate, clip, duck);
  }
}
