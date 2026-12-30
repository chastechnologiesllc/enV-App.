/**
 * Browser-only glue for the Scene Studio screen: paints a complete frame (3D picture + layers + captions) and turns
 * a scene into an MP4. The preview and the export use the same `FramePainter`, so what you see is what you export.
 *
 * Everything with real logic lives in src/lib/scene-studio and is tested there; this file needs WebGL, canvas,
 * WebCodecs and Web Audio, so it is not run by the Node tests.
 */
import { captionGroups } from "@/lib/scene-studio/captions";
import type { CaptionGroup, SpokenLine } from "@/lib/scene-studio/captions";
import { composeFrame } from "@/lib/scene-studio/compose2d";
import type { Drawable } from "@/lib/scene-studio/compose2d";
import { SceneRenderer, webglAvailable } from "@/lib/scene-studio/babylon-renderer";
import { checkExportSupport, avcCodecString, bitrateFor, exportMp4Blob, makeWebCodecsAdapters } from "@/lib/scene-studio/export-video";
import type { FrameSource } from "@/lib/scene-studio/export-video";
import { createFrameSampler } from "@/lib/scene-studio/frame-state";
import type { FrameState } from "@/lib/scene-studio/frame-state";
import { LOW_MEMORY_PHONE_ASSET_PROFILE, ReusableAssetCache } from "@/lib/scene-studio/asset-cache";
import { fetchSceneStudioAsset, takeModelDownloadProblems } from "@/lib/scene-studio/asset-catalog";
import { fetchSceneStudioSound, resolveLibrarySound } from "@/lib/scene-studio/sound-library";
import { abortable, abortError, withTimeout, withTimeoutOr } from "@/lib/scene-studio/bounded-wait";
import { planLook } from "@/lib/scene-studio/look-plan";
import { estimateVisemes, mouthsAt, speakerForObject } from "@/lib/scene-studio/lip-sync";
import type { MouthTrack } from "@/lib/scene-studio/lip-sync";
import type { ObjectPlan } from "@/lib/scene-studio/object-plan";
import type { SimPlayback } from "@/lib/scene-studio/sim-file";
import { drawAt } from "@/lib/scene-studio/sequence-plan";
import type { DepthStore } from "@/lib/scene-studio/depth-plan";
import type { SequencePlan } from "@/lib/scene-studio/sequence-plan";
import type { Quality, Scene } from "@/lib/scene-studio/types";
import { addMixSource, assertCompleteSpeechAudio, assertRequiredAudioMix, buildSpeechTimeline, hasSound, mouthTrackFor, normalizeMix, SilentVoiceEngine } from "@/lib/scene-studio/voice";
import type { VoiceEngine } from "@/lib/scene-studio/voice";
import { prepareDepth } from "./scene-studio-depth";
import { prepareGuides } from "./scene-studio-guide";
import type { GuideStore } from "@/lib/scene-studio/swap-guide";
import { drawAnimals } from "./scene-studio-animals";
import type { AnimalPictures } from "./scene-studio-animals";
import { MediaLoader, mixSequenceAudio } from "./scene-studio-media";
import type { MediaBlobs } from "./scene-studio-media";

export interface PainterOptions {
  scene: Scene;
  plans: readonly ObjectPlan[];
  /** Files the person added, by name. */
  files: ReadonlyMap<string, Uint8Array>;
  /** Size in pixels of the picture this painter makes. Use the scene's own size for a video. */
  width: number;
  height: number;
  quality: Quality;
  /** Dialogue with its (estimated or spoken) timing. */
  lines: readonly SpokenLine[];
  /** Mouth shapes per speaker. Omit to estimate them from `lines`, so even a silent preview moves the mouth. */
  mouths?: MouthTrack;
  /** The baked physics for this scene (see physics-session.ts). Omit when nothing in the scene falls. */
  sim?: SimPlayback;
  /** A media sequence (photos, clips, captions) and where its files are. Both, or neither. */
  plan?: SequencePlan;
  blobs?: MediaBlobs;
  /** A phone with little memory: hold fewer decoded pictures. */
  lowMemory?: boolean;
  /** Cancels model downloads, image decoding and renderer preparation for this build. */
  signal?: AbortSignal;
  /** Depth maps for the sequence's 2.5D camera (see scene-studio-depth.ts). */
  depth?: DepthStore;
  /** Where the people and faces are, for the drawn looks. */
  guide?: GuideStore;
  onAnimals?(done: number, total: number): void;
}

/** Shares bytes among objects in one renderer without retaining a cancelled loader for a later retry. */
const filesAsBytes = (files: ReadonlyMap<string, Uint8Array>, signal?: AbortSignal) => {
  const cache = new ReusableAssetCache(async (name) => files.get(name) ?? await fetchSceneStudioAsset(name, signal), LOW_MEMORY_PHONE_ASSET_PROFILE);
  return {
    get: async (name: string) => {
      if (signal?.aborted) throw abortError();
      const bytes = await abortable(cache.get(name), signal);
      if (signal?.aborted) throw abortError();
      return bytes;
    },
  };
};

/** Draws any frame of a scene, in any order, into its own canvas. */
export class FramePainter {
  readonly canvas: HTMLCanvasElement;
  /** Plain-words things the person should know that came up while building the picture. */
  readonly notes: string[] = [];
  private readonly ctx: CanvasRenderingContext2D;
  private readonly sampler: ReturnType<typeof createFrameSampler>;
  private readonly groups: CaptionGroup[];
  private readonly mouths: MouthTrack;
  private readonly images = new Map<string, Drawable>();
  /** Layer pictures and the sequence's pictures together, by file name: what the 2D painter reads. */
  private readonly allImages = new Map<string, Drawable>();
  private loader: MediaLoader | null = null;
  private animals: AnimalPictures | null = null;
  private renderer: SceneRenderer | null = null;
  private readonly options: PainterOptions;
  /** The scene as the 2D painter sees it: a paper look puts its paper colour where the background colour was. */
  private readonly composed: Scene;

  private constructor(options: PainterOptions) {
    this.options = options;
    const background = planLook(options.scene.look, { width: options.width, height: options.height }, options.scene.settings.background, options.quality).background;
    this.composed = background === options.scene.settings.background ? options.scene : { ...options.scene, settings: { ...options.scene.settings, background } };
    this.canvas = document.createElement("canvas");
    this.canvas.width = options.width;
    this.canvas.height = options.height;
    const ctx = this.canvas.getContext("2d");
    if (!ctx) throw new Error("This browser cannot draw pictures on a canvas.");
    this.ctx = ctx;
    this.sampler = createFrameSampler(options.scene, { sim: options.sim });
    this.groups = captionGroups(options.lines, options.scene.captions.wordsPerGroup);
    this.mouths = options.mouths ?? estimateVisemes(options.lines);
  }

  static async create(options: PainterOptions): Promise<FramePainter> {
    const painter = new FramePainter(options);
    try {
      await abortable(painter.setup(), options.signal, () => painter.dispose());
    } catch (error) {
      painter.dispose();
      throw error;
    }
    return painter;
  }

  private async setup(): Promise<void> {
    const { scene, plans, files, width, height, quality, plan, blobs } = this.options;
    if (this.options.signal?.aborted) throw abortError();
    if (plan && blobs && plan.beats.length > 0) this.loader = new MediaLoader({ blobs, plan, frame: { width, height }, lowMemory: this.options.lowMemory, fps: scene.settings.fps, seed: scene.settings.seed, quality, depth: this.options.depth, guide: this.options.guide });
    // pictures used by 2D layers
    for (const layer of scene.layers) {
      if (this.options.signal?.aborted) throw abortError();
      if (layer.type !== "image" || !layer.asset || this.images.has(layer.asset)) continue;
      const bytes = files.get(layer.asset);
      const stored = bytes ? undefined : this.options.blobs?.get(layer.asset);
      if (!bytes && !stored) continue;
      try {
        const bitmap = await abortable(
          createImageBitmap(stored ?? new Blob([bytes as BlobPart]), stored ? { imageOrientation: "from-image" } : undefined),
          this.options.signal,
          (late) => late.close(),
        );
        this.images.set(layer.asset, bitmap);
      } catch {
        if (this.options.signal?.aborted) throw abortError();
        this.notes.push(`The picture "${layer.asset}" could not be opened, so its layer is left empty.`);
      }
    }
    if (this.options.signal?.aborted) throw abortError();
    if (scene.layers.some((layer) => layer.type === "animal")) {
      this.animals = await drawAnimals(scene, width / scene.settings.width, quality, this.options.onAnimals, this.options.signal);
      for (const [name, image] of this.animals.images) this.images.set(name, image);
    }
    if (scene.objects.length === 0) return;
    // a sequence on the back plane is drawn by the 2D painter behind the 3D picture, so that picture must be see-through
    const behind = scene.layers.some((l) => l.plane === "back") || (plan !== undefined && plan.beats.length > 0 && plan.plane === "back");
    if (!webglAvailable()) {
      this.notes.push("This browser cannot draw 3D (WebGL is switched off or missing), so only the flat layers and captions are shown.");
      return;
    }
    takeModelDownloadProblems(); // anything left over from an earlier build is not about this one
    this.renderer = await SceneRenderer.create({ scene, plans, assets: filesAsBytes(files, this.options.signal), width, height, quality, transparent: behind, signal: this.options.signal });
    await this.renderer.prepare(this.sampler(0));
    if (this.options.signal?.aborted) throw abortError();
    const downloadProblems = takeModelDownloadProblems();
    if (downloadProblems.length > 0) this.notes.push("3D models could not be downloaded (" + downloadProblems.join("; ") + "), so simpler shapes were used in their place. Check the connection and build again to get the full models.");
    // The user-facing canvas is a 2D composite (3D picture + layers + captions).
    // Record diagnostics from the separate Babylon canvas that actually renders the 3D objects.
    const glCanvas = this.renderer.canvas;
    const gl = glCanvas.getContext("webgl2") ?? glCanvas.getContext("webgl");
    this.canvas.dataset.scene3dRenderer = "babylon";
    this.canvas.dataset.scene3dCanvasWidth = String(glCanvas.width);
    this.canvas.dataset.scene3dCanvasHeight = String(glCanvas.height);
    this.canvas.dataset.scene3dWebglVersion = gl ? String(gl.getParameter(gl.VERSION)) : "";
    this.canvas.dataset.scene3dWebglContextLost = String(gl ? gl.isContextLost() : true);
    this.notes.push(...this.renderer.notes); // after the first frame, so a generator's own notes (a formula it could not read) are included
  }

  /** Gets the sequence's pictures and clip frames ready for frame number `frame`. Call it before `paint` (a scene without a sequence needs nothing). */
  async prepare(frame: number, mode: "preview" | "export" = "export"): Promise<void> {
    if (this.options.signal?.aborted) throw abortError();
    const loader = this.loader;
    if (!loader) return;
    await abortable(loader.prepare(frame / this.options.scene.settings.fps, mode), this.options.signal);
    if (this.options.signal?.aborted) throw abortError();
    this.allImages.clear();
    for (const [name, image] of this.images) this.allImages.set(name, image);
    for (const [name, image] of loader.images) this.allImages.set(name, image);
    for (const note of loader.notes.splice(0)) if (!this.notes.includes(note)) this.notes.push(note);
  }

  /** Paints frame number `frame` (scene time = frame / fps) onto `canvas`. */
  paint(frame: number): void {
    const { scene, width, plan } = this.options;
    const sampled = this.sampler(frame);
    const sequence = plan && plan.beats.length > 0 ? drawAt(plan, sampled.time, { width: scene.settings.width, height: scene.settings.height }) : null;
    const state = this.withMouths(sequence && sequence.layers.length > 0 ? { ...sampled, layers: [...sampled.layers, ...sequence.layers] } : sampled);
    const ctx = this.ctx;
    ctx.setTransform(width / scene.settings.width, 0, 0, width / scene.settings.width, 0, 0);
    ctx.clearRect(0, 0, scene.settings.width, scene.settings.height);
    let anchors: Record<string, { x: number; y: number }> | undefined;
    if (this.renderer) {
      this.renderer.renderFrame(state);
      if (scene.captions.enabled && scene.captions.placement === "belowSpeaker") anchors = this.renderer.anchorsFor(state);
    }
    composeFrame({
      ctx,
      scene: this.composed,
      layers: this.animals ? state.layers.map((layer) => layer.type === "animal" ? this.animals!.layerAt(layer, state.time) : layer) : state.layers,
      picture3d: this.renderer ? this.renderer.canvas : null,
      transparent3d: this.renderer !== null && (scene.layers.some((l) => l.plane === "back") || (sequence !== null && plan!.plane === "back")),
      time: state.time,
      captionGroups: this.groups,
      assets: { images: this.loader ? this.allImages : this.images },
      speakerAnchors: anchors,
      media: sequence?.draws,
    });
  }

  /** A copy of `state` in which every character that is speaking has its mouth shape for this moment. */
  private withMouths(state: FrameState): FrameState {
    if (Object.keys(this.mouths).length === 0) return state;
    const shapes = mouthsAt(this.mouths, state.time);
    return {
      ...state,
      objects: state.objects.map((o) => {
        if (o.type !== "character") return o;
        const speaker = speakerForObject(this.mouths, o.id);
        return speaker === undefined ? o : { ...o, mouth: shapes[speaker] };
      }),
      layers: state.layers.map((l) => {
        if (l.type !== "character") return l;
        const speaker = speakerForObject(this.mouths, l.id);
        return speaker === undefined ? l : { ...l, mouth: shapes[speaker] };
      }),
    };
  }

  dispose(): void {
    this.renderer?.dispose();
    this.renderer = null;
    this.loader?.dispose();
    this.loader = null;
    this.allImages.clear();
    for (const [name, image] of this.images) if (!name.startsWith("animal:")) (image as ImageBitmap).close?.();
    this.animals = null;
    this.images.clear();
  }
}

// ---- sound -----------------------------------------------------------------------------------

const SOUND_RATE = 48000;

async function decodeAudioFile(bytes: Uint8Array): Promise<Float32Array | null> {
  try {
    const context = new OfflineAudioContext(1, 1, SOUND_RATE);
    // some browsers never answer for a file they cannot read: after two minutes it counts as unreadable
    const buffer = await withTimeout(context.decodeAudioData(bytes.slice().buffer as ArrayBuffer), 120_000, "This browser did not finish reading the sound file.");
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

// ---- export ----------------------------------------------------------------------------------

export interface VideoExportOptions {
  scene: Scene;
  plans: readonly ObjectPlan[];
  files: ReadonlyMap<string, Uint8Array>;
  lines: readonly SpokenLine[];
  /** A speech engine that runs on this device. Omit for the built-in silent one (captions still work). */
  voice?: VoiceEngine;
  /** The baked physics for this scene; the preview and the video must use the same one. */
  sim?: SimPlayback;
  /** A media sequence and where its files are (loose files or slices of a zip). Both, or neither. */
  plan?: SequencePlan;
  blobs?: MediaBlobs;
  lowMemory?: boolean;
  onStage(label: string): void;
  onProgress(done: number, total: number): void;
  onVoiceProgress?(completed: number, total: number, speaker: string, text: string): void;
  /** What the 2.5D depth step, or the face finding of a drawn look, is doing; an empty label says it has finished. */
  onDepth?(label: string, count?: string): void;
  signal: AbortSignal;
}

export interface VideoExportResult {
  /** The finished MP4, kept as a Blob so a long video never has to sit in one array. */
  file: Blob;
  /** Notes for the person, in plain words. */
  notes: string[];
  /** True when the video has no sound track. */
  silent: boolean;
}

type EncoderGlobals = {
  VideoEncoder?: { isConfigSupported(config: unknown): Promise<{ supported?: boolean }> };
  AudioEncoder?: unknown;
};

export async function exportSceneVideo(options: VideoExportOptions): Promise<VideoExportResult> {
  const { scene, plans, files, signal } = options;
  const { width, height, fps, duration } = scene.settings;
  const frames = Math.round(fps * duration);
  const notes: string[] = [];
  const g = globalThis as unknown as EncoderGlobals;

  options.onStage("Checking that this device can make the video");
  let h264: boolean | null = null;
  try {
    if (g.VideoEncoder) {
      // a browser that never answers must not stop the build: "no answer" is treated as "not known"
      const result = await withTimeoutOr(g.VideoEncoder.isConfigSupported({ codec: avcCodecString(width, height, fps), width, height, bitrate: bitrateFor(scene.export.quality, width, height, fps), framerate: fps, avc: { format: "avc" } }), 10_000, null);
      h264 = result === null ? null : result.supported === true;
    }
  } catch {
    h264 = null;
  }
  const requiresAudio = (options.voice !== undefined && options.lines.length > 0) || scene.audio.length > 0;
  const support = checkExportSupport({ hasVideoEncoder: !!g.VideoEncoder, hasAudioEncoder: !!g.AudioEncoder, h264Supported: h264, width, height, frameCount: frames, requiresAudio });
  if (!support.ok) throw new Error(support.reason);
  if (support.reason) notes.push(support.reason);
  const adapters = makeWebCodecsAdapters(globalThis as unknown as Parameters<typeof makeWebCodecsAdapters>[0]);
  if (!adapters) throw new Error("This browser cannot make videos. Try Chrome, Edge or Safari 16.4 or newer.");
  if (requiresAudio && !adapters.audio) throw new Error("This browser can render the scene but cannot encode its audio track. No mute video was exported.");
  if (scene.export.format === "webm") notes.push("WebM is not available yet, so an MP4 video was made instead.");

  options.onStage("Preparing the voice and sound");
  const mixed = new Float32Array(Math.max(0, Math.ceil(duration * SOUND_RATE)));
  const silentSpeechLines = new Set<number>();
  const timeline = await buildSpeechTimeline(
    options.lines,
    scene.voices,
    options.voice ?? SilentVoiceEngine,
    SOUND_RATE,
    signal,
    (completed, total, line) => options.onVoiceProgress?.(completed, total, line.speaker, line.text),
    (clip) => {
      if (options.voice) {
        if (!hasSound(clip.audio.samples)) {
          silentSpeechLines.add(clip.lineIndex);
          notes.push(`The generated voice audio was silent for "${options.lines[clip.lineIndex]?.text.slice(0, 42) ?? "a dialogue line"}".`);
        } else {
          addMixSource(mixed, SOUND_RATE, {
            samples: clip.audio.samples,
            sampleRate: clip.audio.sampleRate,
            start: clip.start,
            volume: 1,
            loop: false,
          });
        }
      }
      // Caption timing and visemes are retained on the clip; the large PCM buffer is not.
      clip.audio.samples = new Float32Array(0);
    },
  );
  notes.push(...timeline.notes);
  if (options.voice && options.lines.length > 0) {
    const firstIssue = timeline.notes.find((note) => /could not speak|speech worker|no speech could be made|voice-generation budget/i.test(note));
    assertCompleteSpeechAudio(options.lines.length, timeline.clips.length, [...silentSpeechLines], firstIssue);
  }
  const spokenLines = timeline.lines;
  const mouths = mouthTrackFor(timeline);
  for (const track of scene.audio) {
    // Uploaded files first; a built-in library sound (by id, file name or plain words) is downloaded on demand.
    let stored = files.has(track.asset) ? undefined : options.blobs?.get(track.asset);
    if (!stored && !files.has(track.asset)) {
      const librarySound = resolveLibrarySound(track.asset);
      if (librarySound) stored = (await fetchSceneStudioSound(librarySound, signal).catch(() => null)) ?? undefined;
    }
    const bytes = files.get(track.asset) ?? (stored ? new Uint8Array(await stored.arrayBuffer()) : undefined);
    const samples = bytes ? await decodeAudioFile(bytes) : null;
    if (samples) {
      addMixSource(mixed, SOUND_RATE, { samples, sampleRate: SOUND_RATE, start: track.start, volume: track.volume, loop: track.loop });
    } else {
      notes.push(`The sound "${track.asset}" could not be used (${bytes ? "this browser cannot read it" : "it was not added"}), so it is left out.`);
    }
  }
  if (options.plan && options.blobs && options.plan.audio.length > 0) {
    if (!adapters.audio) notes.push("This browser cannot encode sound, so the music and the sound of the clips are left out of the video.");
    else await mixSequenceAudio(mixed, SOUND_RATE, options.plan, options.blobs, notes, signal);
  }
  normalizeMix(mixed);
  // Each speech clip already released its PCM immediately after being mixed.
  timeline.clips.length = 0;
  const sound = hasSound(mixed);
  assertRequiredAudioMix(requiresAudio, sound);
  if (!sound) notes.push(options.voice ? "The scene did not produce an audio track." : "The scene has no sound files and Voice is off.");

  options.onStage("Getting the scene ready");
  // 2.5D: find the depth of the photos and clips first, so the model is gone from memory before anything else loads
  let plan = options.plan;
  let depth: DepthStore | undefined;
  if (plan && options.blobs && plan.beats.some((b) => b.depth)) {
    const prepared = await abortable(prepareDepth({ plan, blobs: options.blobs, lowMemory: options.lowMemory, signal, onProgress: options.onDepth }), signal);
    plan = prepared.plan;
    depth = prepared.store;
    notes.push(...prepared.notes);
    options.onDepth?.("");
  }
  // drawn looks: find the people and faces first too, and let the detectors go before the video is drawn
  let guide: GuideStore | undefined;
  if (plan && options.blobs && plan.beats.some((b) => b.restyle)) {
    const prepared = await abortable(prepareGuides({ plan, blobs: options.blobs, lowMemory: options.lowMemory, signal, onProgress: options.onDepth }), signal);
    guide = prepared.store;
    notes.push(...prepared.notes);
    options.onDepth?.("");
  }
  // downloading the 3D models and opening the pictures can take a while on a slow connection: Cancel must still work
  const painter = await abortable(
    FramePainter.create({ scene, plans, files, width, height, quality: scene.export.quality, lines: spokenLines, mouths, sim: options.sim, plan, blobs: options.blobs, lowMemory: options.lowMemory, depth, guide, onAnimals: (done, total) => options.onStage(`Drawing the animals: ${done} of ${total}`), signal }),
    signal,
    (late) => late.dispose(),
  );
  notes.push(...painter.notes);
  try {
    await painter.prepare(0, "export");
    painter.paint(0);
    const source: FrameSource = {
      width,
      height,
      fps,
      frameCount: frames,
      renderFrame: async (frame) => {
        await painter.prepare(frame, "export");
        painter.paint(frame);
        return painter.canvas;
      },
    };
    options.onStage("Making the video");
    const file = await exportMp4Blob({
      source,
      audio: sound ? { sampleRate: SOUND_RATE, samples: mixed } : null,
      quality: scene.export.quality,
      video: adapters.video,
      audioEncoder: sound ? adapters.audio : undefined,
      onProgress: options.onProgress,
      // every frame is drawn: free the 3D view and the decoded pictures before the sound is encoded and the file is made
      onFramesDone: () => painter.dispose(),
      signal,
    });
    for (const note of painter.notes) if (!notes.includes(note)) notes.push(note); // pictures that failed to open while the video was made
    return { file, notes, silent: !sound || !adapters.audio };
  } finally {
    painter.dispose();
  }
}
