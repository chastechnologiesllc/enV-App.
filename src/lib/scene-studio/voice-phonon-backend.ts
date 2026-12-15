/**
 * Browser speech backend for Phonon 31m. The official `phonon-tts` 0.8.4 runtime is vendored under
 * public/models/voice/phonon-tts-0.8.4/ and loaded from enV's own origin on demand; it starts its own module worker,
 * which runs the Rust/WebAssembly model and keeps the downloaded model and voice files in the browser's Cache Storage.
 * Dialogue text is synthesized in that worker and is never sent to a speech API. The model files come from the pinned
 * Hugging Face commits in voice-phonon.ts.
 *
 * Reliability rules:
 *  - Start-up has a total limit and a no-progress limit; on either, the worker is terminated, never left running.
 *  - Each line has a time limit that grows with its length; on a timeout the worker is closed and the controller
 *    rebuilds it on the next try.
 *  - A cancelled line is an AbortError, never half a line: `phonon-tts` resolves a cancelled request with the audio
 *    made so far, so this file checks the cancellation itself.
 *  - It runs on the CPU, single-threaded, with q8 weights: the build that loads on every browser with WebAssembly SIMD.
 *    (WebGPU and wasm threads are faster on some devices but stall or need cross-origin isolation on others.)
 *
 * Phonon has no per-line speed and no word timing, so speed is applied by voice-stretch.ts and the caption words are
 * lined up with the audio by voice-align.ts. Mouth shapes are then estimated from those words downstream.
 */
import type { BackendSynthesis, BackendSynthesisRequest, SpeechBackend } from "./voice-engine.ts";
import {
  DEFAULT_PHONON_VOICE,
  DEFAULT_SCENE_PHONON_VOICES,
  PHONON_EXPECTED_DOWNLOAD_BYTES,
  PHONON_MODEL_SOURCE,
  PHONON_RUNTIME_BASE,
  phononVoiceUrls,
} from "./voice-phonon.ts";
import { probeVoiceRuntime, voiceBlocker } from "./voice-capability.ts";
import type { VoiceProbe } from "./voice-capability.ts";
import { timeStretch } from "./voice-stretch.ts";
import { alignWordsToAudio } from "./voice-align.ts";

/** The first install downloads about 66 MB; allow a slow phone connection 15 minutes in all. */
export const PHONON_LOAD_TIMEOUT_MS = 15 * 60_000;
/** Stop only after five full minutes with no download or start-up progress. */
export const PHONON_LOAD_STALL_TIMEOUT_MS = 5 * 60_000;
/** The short check phrase includes the first compile of the model and the first fetch of a voice. */
export const PHONON_WARMUP_TIMEOUT_MS = 120_000;
export const SYNTHESIS_TIMEOUT_MIN_MS = 60_000;
/** Prevent malformed or unusually long lines from holding a scene build indefinitely. */
export const SYNTHESIS_TIMEOUT_MAX_MS = 180_000;

/** A line's time limit: one minute, plus 120 ms per character, up to three minutes (voice.ts budgets the scene the same way). */
export function synthesisTimeoutForText(text: string): number {
  const characters = typeof text === "string" ? text.trim().length : 0;
  return Math.min(SYNTHESIS_TIMEOUT_MAX_MS, Math.max(SYNTHESIS_TIMEOUT_MIN_MS, SYNTHESIS_TIMEOUT_MIN_MS + characters * 120));
}

/** The parts of a `PhononTTS` instance this file uses (phonon-tts 0.8.4, index.d.ts). */
export interface PhononInstance {
  sampleRate: number;
  device?: string;
  synth(text: string, options?: { voice?: string; temperature?: number; signal?: AbortSignal }): Promise<Float32Array>;
  dispose(): void;
}

export interface PhononModelSpec {
  weights: Record<string, string>;
  tokenizer: string;
  config: string;
  voices?: Record<string, string>;
  defaultVoice?: string;
  [key: string]: unknown;
}

interface PhononModule {
  PhononTTS?: { load(options: Record<string, unknown>): Promise<PhononInstance> };
}

interface PhononHubModule {
  resolveHubModel?: (source: string, options?: { cache?: boolean }) => Promise<PhononModelSpec>;
}

type WorkerLike = { terminate(): void };
type WorkerConstructor = new (...args: never[]) => WorkerLike;

export interface PhononBackendConfig {
  /** Where the vendored runtime is served; PHONON_RUNTIME_BASE by default. */
  base?: string;
  /** Loads a module by URL; a dynamic import by default. Tests pass fakes. */
  importModule?: (url: string) => Promise<unknown>;
  /** Where `Worker` lives (globalThis by default), so the worker the runtime starts can be terminated on a stall. */
  scope?: { Worker?: unknown };
  loadTimeoutMs?: number;
  loadStallTimeoutMs?: number;
  warmupTimeoutMs?: number;
  /** A fixed limit per line instead of one that grows with its length. */
  synthesisTimeoutMs?: number;
  /** What this browser can do, asked before anything is downloaded. In a browser it is the real check; elsewhere (tests) there is none. */
  probe?: () => VoiceProbe | null;
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const minutes = (ms: number) => {
  const value = Math.max(1, Math.ceil(ms / 60_000));
  return `${value} minute${value === 1 ? "" : "s"}`;
};
const abortError = (): Error => {
  const error = new Error("Voice preparation was cancelled.");
  error.name = "AbortError";
  return error;
};

/** Overall download progress, 0 to 0.99, from `phonon-tts`'s per-file progress (a file's total can be unknown). */
export function createPhononProgress(onProgress: (fraction: number) => void, expectedBytes = PHONON_EXPECTED_DOWNLOAD_BYTES) {
  const files = new Map<string, { loaded: number; total: number | null }>();
  let best = 0;
  return (p: { file?: unknown; loaded?: unknown; total?: unknown; cached?: unknown }) => {
    const file = typeof p?.file === "string" ? p.file : "";
    const loaded = typeof p?.loaded === "number" && Number.isFinite(p.loaded) && p.loaded >= 0 ? p.loaded : 0;
    const total = typeof p?.total === "number" && Number.isFinite(p.total) && p.total > 0 ? p.total : null;
    files.set(file, { loaded: total !== null ? Math.min(loaded, total) : loaded, total });
    let sumLoaded = 0;
    let sumTotal = 0;
    for (const f of files.values()) {
      sumLoaded += f.loaded;
      sumTotal += f.total ?? f.loaded;
    }
    const fraction = Math.min(0.99, sumLoaded / Math.max(sumTotal, expectedBytes, 1));
    if (fraction > best) {
      best = fraction;
      onProgress(best);
    }
  };
}

/**
 * Start `PhononTTS.load` and catch the module worker it creates. The runtime creates its worker synchronously inside
 * `load` (before its first `await`) when given a model spec object, so a stalled start-up can terminate that worker;
 * the instance itself only exists once start-up succeeds.
 */
export function loadCapturingWorker(
  start: () => Promise<PhononInstance>,
  scope: { Worker?: unknown },
): { pending: Promise<PhononInstance>; worker: () => WorkerLike | null } {
  const Original = scope.Worker as WorkerConstructor | undefined;
  let captured: WorkerLike | null = null;
  if (typeof Original === "function") {
    scope.Worker = class extends Original {
      constructor(...args: never[]) {
        super(...args);
        // eslint-disable-next-line @typescript-eslint/no-this-alias -- the worker object itself is what is kept
        captured = this;
      }
    };
  }
  let pending: Promise<PhononInstance>;
  try {
    pending = start();
  } catch (e) {
    pending = Promise.reject(e);
  } finally {
    if (typeof Original === "function") scope.Worker = Original;
  }
  return { pending, worker: () => captured };
}

export function createPhononBackend(config: PhononBackendConfig = {}): SpeechBackend {
  const base = (config.base ?? PHONON_RUNTIME_BASE).replace(/\/*$/, "/");
  const importModule = config.importModule ?? ((url: string) => import(/* @vite-ignore */ url));
  const scope = config.scope ?? (globalThis as unknown as { Worker?: unknown });
  const abs = (path: string) => new URL(base + path, (globalThis as { location?: { href: string } }).location?.href ?? "http://localhost/").href;
  const catalogue = phononVoiceUrls();
  let tts: PhononInstance | null = null;

  const close = (instance: PhononInstance) => {
    if (tts === instance) tts = null;
    try {
      instance.dispose();
    } catch {
      // The worker is gone either way.
    }
  };

  return {
    async load(onProgress) {
      // A browser that cannot run the model (no WebAssembly SIMD, no module workers) is told so now, not after a 66 MB download.
      const probed = config.probe ? config.probe() : typeof (globalThis as { document?: unknown }).document === "undefined" ? null : probeVoiceRuntime();
      const blocker = probed ? voiceBlocker(probed) : null;
      if (blocker) throw new Error(blocker);
      let mod: PhononModule;
      let hub: PhononHubModule;
      try {
        [mod, hub] = (await Promise.all([importModule(abs("index.js")), importModule(abs("hub.js"))])) as [PhononModule, PhononHubModule];
      } catch (e) {
        throw new Error(`the Phonon speech runtime could not be loaded (${errorText(e)}). Check the connection and retry.`);
      }
      const PhononTTS = mod?.PhononTTS;
      if (typeof PhononTTS?.load !== "function" || typeof hub?.resolveHubModel !== "function") {
        throw new Error("the vendored Phonon runtime does not export PhononTTS.load and resolveHubModel.");
      }
      const resolveHubModel = hub.resolveHubModel;
      const totalMs = Math.max(1, config.loadTimeoutMs ?? PHONON_LOAD_TIMEOUT_MS);
      const stallMs = Math.max(1, config.loadStallTimeoutMs ?? PHONON_LOAD_STALL_TIMEOUT_MS);
      let lastStep = "looking up the model files";
      let totalTimer: ReturnType<typeof setTimeout> | undefined;
      let stallTimer: ReturnType<typeof setTimeout> | undefined;
      let fail: (error: Error) => void = () => undefined;
      const limits = new Promise<never>((_, reject) => { fail = reject; });
      const resetStall = () => {
        if (stallTimer !== undefined) clearTimeout(stallTimer);
        stallTimer = setTimeout(
          () => fail(new Error(`The speech model made no download or start-up progress for ${minutes(stallMs)} (last step: ${lastStep}). Check the connection and retry.`)),
          stallMs,
        );
      };
      totalTimer = setTimeout(
        () => fail(new Error(`Voice model start-up exceeded its ${minutes(totalMs)} total limit (last step: ${lastStep}). Check the connection and retry.`)),
        totalMs,
      );
      resetStall();
      const progress = createPhononProgress(onProgress);
      let started: ReturnType<typeof loadCapturingWorker> | null = null;
      try {
        const spec = await Promise.race([resolveHubModel(PHONON_MODEL_SOURCE, { cache: true }), limits]);
        if (!spec || typeof spec !== "object" || !spec.weights?.q8) throw new Error("the model listing has no q8 weights.");
        // The catalogue voices are pinned to one commit of gradium/phonon-voices and keyed by enV's voice ids.
        const model: PhononModelSpec = { ...spec, voices: { ...(spec.voices ?? {}), ...catalogue }, defaultVoice: DEFAULT_PHONON_VOICE };
        lastStep = "downloading the model";
        resetStall();
        started = loadCapturingWorker(() => PhononTTS.load({
          lang: "en",
          quant: "q8",
          model,
          voices: [...DEFAULT_SCENE_PHONON_VOICES],
          cache: true,
          device: "cpu",
          // The single-threaded build: wasm threads need a cross-origin isolated page, which enV is not.
          threads: 1,
          workerUrl: abs("worker.js"),
          onProgress: (p: { file?: unknown; loaded?: unknown; total?: unknown; cached?: unknown }) => {
            resetStall();
            if (typeof p?.file === "string" && p.file.length > 0) lastStep = `downloading ${p.file.split("/").pop()}`;
            progress(p);
          },
        }), scope);
        const instance = await Promise.race([started.pending, limits]);
        if (!instance || typeof instance.synth !== "function" || !(instance.sampleRate > 0)) {
          if (instance && typeof instance.dispose === "function") instance.dispose();
          throw new Error("the Phonon runtime started without a usable speech model.");
        }
        tts = instance;
        onProgress(1);
      } catch (e) {
        if (started) {
          // Terminate the worker of a stalled start-up, and close an instance that arrives after the limit.
          try {
            started.worker()?.terminate();
          } catch {
            // Already gone.
          }
          started.pending.then((late) => late.dispose(), () => undefined);
        }
        throw new Error(`the speech model could not start (${errorText(e)}).`);
      } finally {
        if (totalTimer !== undefined) clearTimeout(totalTimer);
        if (stallTimer !== undefined) clearTimeout(stallTimer);
        totalTimer = undefined;
      }
    },

    async synthesize(req: BackendSynthesisRequest, signal?: AbortSignal): Promise<BackendSynthesis> {
      const instance = tts;
      if (!instance) throw new Error("the voice has not been started");
      if (!Object.hasOwn(catalogue, req.voice)) throw new Error(`The voice "${req.voice}" is not available in the Phonon voice catalogue.`);
      if (signal?.aborted) throw abortError();
      const isWarmup = req.text.trim() === "Ready.";
      const timeoutMs = Math.max(1, isWarmup
        ? config.warmupTimeoutMs ?? PHONON_WARMUP_TIMEOUT_MS
        : config.synthesisTimeoutMs ?? synthesisTimeoutForText(req.text));
      const cancel = new AbortController();
      const samples = await new Promise<Float32Array>((resolve, reject) => {
        let settled = false;
        const finish = (error: Error | null, value?: Float32Array) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          signal?.removeEventListener("abort", onAbort);
          if (error) reject(error);
          else resolve(value as Float32Array);
        };
        const onAbort = () => {
          // Phonon stops the line between steps and keeps the worker; the partial audio is discarded.
          cancel.abort();
          finish(abortError());
        };
        const timer = setTimeout(() => {
          const error = new Error(`The speech worker did not finish synthesizing this dialogue within ${Math.ceil(timeoutMs / 1000)} seconds.`);
          error.name = "TimeoutError";
          cancel.abort();
          // A line past its limit may mean a stuck worker: close it so it cannot hold up the next scene.
          close(instance);
          finish(error);
        }, timeoutMs);
        signal?.addEventListener("abort", onAbort, { once: true });
        instance.synth(req.text, { voice: req.voice, signal: cancel.signal }).then(
          (pcm) => finish(cancel.signal.aborted ? abortError() : null, pcm),
          (e) => finish(e instanceof Error ? e : new Error(errorText(e))),
        );
      });
      if (!(samples instanceof Float32Array)) throw new Error("The Phonon voice returned no audio samples.");
      const sampleRate = instance.sampleRate;
      const audio = Math.abs(req.speed - 1) >= 0.01 ? timeStretch(samples, sampleRate, req.speed) : samples;
      const timing = alignWordsToAudio(req.text, audio, sampleRate);
      return timing ? { samples: audio, sampleRate, ...timing } : { samples: audio, sampleRate };
    },

    dispose() {
      const instance = tts;
      tts = null;
      if (instance) close(instance);
    },
  };
}

/**
 * What the screen passes to the voice controller. Always the CPU path, whatever the browser offers: some mobile
 * browsers report a WebGPU adapter that then stalls, and the CPU build is the one that runs everywhere.
 */
export const phononVoiceBackendFactory = async (preferredRuntime: "webgpu" | "wasm" = "wasm"): Promise<SpeechBackend> => {
  void preferredRuntime;
  return createPhononBackend();
};
