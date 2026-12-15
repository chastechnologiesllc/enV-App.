/**
 * The voice on/off switch, its download progress and the person's voice choice, without any screen code.
 * The Scene Studio screen is a thin view over this class, so every rule here is tested in Node.
 *
 * The speech model (Phonon 31m) downloads on first use. Its runtime is served by enV and its model and voice files are
 * fetched from pinned Hugging Face commits; the dialogue text is synthesized in the browser worker and is not sent to a
 * speech API.
 */
import { LocalVoiceEngine } from "./voice-engine.ts";
import { hasWasmSimd } from "./voice-capability.ts";
import type { SpeechBackend, VoiceProfile } from "./voice-engine.ts";
import { PHONON_PROFILE } from "./voice-phonon.ts";
import type { SpeakRequest, SpokenAudio, VoiceEngine } from "./voice.ts";
import type { SpokenLine } from "./captions.ts";
import type { VoiceSetting } from "./types.ts";

export type VoiceStatus = "off" | "unsupported" | "not-installed" | "installing" | "ready" | "failed";

export interface VoiceState {
  status: VoiceStatus;
  /** 0 to 1 while installing, 1 when ready, else 0. */
  fraction: number;
  /** Plain words for the person. */
  message: string;
}

export interface VoicePreference {
  enabled: boolean;
  /** "auto" gives each speaker a different voice; otherwise a catalogue voice id used for every speaker without one of their own. */
  voice: string;
  /** True once the model has loaded on this device at least once (so it comes from the browser cache next time). */
  installed: boolean;
  /** True only after the installed default passes the in-browser playback test. */
  tested?: boolean;
  /** Voice embeddings that were downloaded and verified on this device. */
  installedVoices?: string[];
}

export const VOICE_PREFERENCE_KEY = "enV.sceneStudio.voice.v3";
/** Settings saved by the earlier Kokoro voice. Removed, not migrated: Phonon is a new download with its own voices. */
export const LEGACY_VOICE_PREFERENCE_KEYS: readonly string[] = ["enV.sceneStudio.voice.v1", "enV.sceneStudio.voice.v2"];
/** Cache Storage names the earlier Kokoro voice filled (its runtime, ONNX model and voice packs, about 125 MB). */
export const LEGACY_VOICE_CACHE_PREFIX = "enV-voice-";

/**
 * Free what the earlier Kokoro voice left on this device: its saved settings and its cached model files. Phonon keeps
 * its own files under another cache name ("phonon-tts-v1"), which this never touches. Never throws.
 */
export async function clearLegacyVoiceData(
  storage: Pick<Storage, "removeItem"> | null | undefined,
  cacheStorage: Pick<CacheStorage, "keys" | "delete"> | null | undefined,
): Promise<string[]> {
  for (const key of LEGACY_VOICE_PREFERENCE_KEYS) {
    try {
      storage?.removeItem(key);
    } catch {
      // Storage can be blocked; nothing to free then.
    }
  }
  const removed: string[] = [];
  try {
    for (const name of (await cacheStorage?.keys()) ?? []) {
      if (name.startsWith(LEGACY_VOICE_CACHE_PREFIX) && (await cacheStorage!.delete(name))) removed.push(name);
    }
  } catch {
    // Cache Storage can be unavailable (private windows, insecure pages).
  }
  return removed;
}
export const DEFAULT_VOICE_PREFERENCE: VoicePreference = { enabled: true, voice: "auto", installed: false, tested: false, installedVoices: [] };

/** Reads a saved preference, refusing anything that is not exactly the expected shape. Never throws. */
export function parseVoicePreference(raw: string | null | undefined, profile: VoiceProfile = PHONON_PROFILE): VoicePreference {
  if (!raw) return DEFAULT_VOICE_PREFERENCE;
  try {
    const v: unknown = JSON.parse(raw);
    if (typeof v !== "object" || v === null || Array.isArray(v)) return DEFAULT_VOICE_PREFERENCE;
    const o = v as Record<string, unknown>;
    const voice = typeof o.voice === "string" && (o.voice === "auto" || profile.voices.some((k) => k.id === o.voice)) ? o.voice : "auto";
    const installed = o.installed === true;
    const savedVoices = Array.isArray(o.installedVoices)
      ? o.installedVoices.filter((id): id is string => typeof id === "string" && profile.voices.some((k) => k.id === id))
      : [];
    return {
      enabled: o.enabled === true,
      voice,
      installed,
      tested: o.tested === true && installed,
      installedVoices: [...new Set([...savedVoices, ...(installed ? profile.startupVoices : [])])],
    };
  } catch {
    return DEFAULT_VOICE_PREFERENCE;
  }
}

export const serializeVoicePreference = (p: VoicePreference, profile: VoiceProfile = PHONON_PROFILE): string => JSON.stringify({
  enabled: p.enabled,
  voice: p.voice,
  installed: p.installed,
  tested: p.tested === true,
  installedVoices: [...new Set((p.installedVoices ?? []).filter((id) => profile.voices.some((k) => k.id === id)))],
});

export interface VoiceEnvironment {
  secureContext?: boolean;
  hasWorker?: boolean;
  hasWebAssembly?: boolean;
  hasWebGpu?: boolean;
  /** WebAssembly SIMD, which the model needs. Left out when it cannot be tested, which never blocks. */
  hasSimd?: boolean;
}

export type VoiceSupport = { ok: true; path: "webgpu" | "wasm" } | { ok: false; reason: string };

/** Total time a scene may spend preloading its selected speaker voices. */
export const SCENE_VOICE_SETUP_BUDGET_MS = 60_000;

/** Can this browser run the speech model at all, and on which path (graphics chip when available, otherwise the processor)? */
export function voiceSupport(env: VoiceEnvironment): VoiceSupport {
  if (!env.secureContext) return { ok: false, reason: "The voice needs a secure page (https, or localhost while testing)." };
  if (!env.hasWorker) return { ok: false, reason: "This browser cannot run background workers, which the voice needs." };
  if (!env.hasWebAssembly) return { ok: false, reason: "This browser cannot run WebAssembly, which the voice needs." };
  if (env.hasSimd === false) return { ok: false, reason: "This browser cannot run the voice: it lacks WebAssembly SIMD. Update the browser (Chrome 91 or newer, Safari 16.4 or newer, Firefox 89 or newer) or use a newer phone." };
  // Phonon runs on its quantized WASM (processor) build everywhere: some phones expose a WebGPU
  // adapter that then stalls, and the processor build is the one that loads on every browser.
  return { ok: true, path: "wasm" };
}

/** The answer to "what is this browser?" taken from the real globals. Browser-only; Node tests pass their own. */
export function detectVoiceEnvironment(g: Record<string, unknown> = globalThis as unknown as Record<string, unknown>): VoiceEnvironment {
  const nav = g.navigator as { gpu?: unknown } | undefined;
  return {
    secureContext: g.isSecureContext === true,
    hasWorker: typeof g.Worker === "function",
    hasWebAssembly: typeof g.WebAssembly === "object" && g.WebAssembly !== null,
    hasWebGpu: !!nav && typeof nav === "object" && "gpu" in nav && nav.gpu != null,
    hasSimd: hasWasmSimd(g),
  };
}

/** Uses the person's chosen voice for every line whose scene voice is "default"; lines with their own voice keep it. */
export function withDefaultVoice(engine: VoiceEngine, voice: string): VoiceEngine {
  if (voice === "auto") return engine;
  return {
    id: engine.id,
    note: engine.note,
    speak: (req: SpeakRequest): Promise<SpokenAudio | null> => engine.speak(req.voice === "default" ? { ...req, voice } : req),
    report: engine.report ? () => engine.report!() : undefined,
  };
}

export interface VoiceControllerOptions {
  /** Makes the model runner. Called once, on first install; may load code on demand. */
  backendFactory: (preferredRuntime: "webgpu" | "wasm") => Promise<SpeechBackend>;
  support: VoiceSupport;
  preference?: VoicePreference;
  /** Called whenever the saved preference should change, so the screen can store it. */
  onPreferenceChange?: (preference: VoicePreference) => void;
  /** The speech model's voices (catalogue, startup voices, fallbacks). Phonon when left out. */
  profile?: VoiceProfile;
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const isMissingVoiceAssetError = (e: unknown) =>
  /voice .*?(?:not found|not available)|HTTP 404|failed to fetch|fetch failed/i.test(errorText(e));
const percent = (f: number) => `${Math.round(Math.min(1, Math.max(0, f)) * 100)}%`;
function voiceAbortError(): Error {
  const error = new Error("Voice preparation was cancelled.");
  error.name = "AbortError";
  return error;
}
function waitForAbortable<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(voiceAbortError());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(voiceAbortError());
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => { signal.removeEventListener("abort", onAbort); resolve(value); },
      (error) => { signal.removeEventListener("abort", onAbort); reject(error); },
    );
  });
}

export class VoiceController {
  private readonly options: VoiceControllerOptions;
  private readonly profile: VoiceProfile;
  private preference: VoicePreference;
  private local: LocalVoiceEngine | null = null;
  private installing: Promise<void> | null = null;
  private ready = false;
  private fraction = 0;
  private failure: string | null = null;
  private readonly preparedVoices = new Set<string>();
  private readonly voiceDownloads = new Map<string, Promise<void>>();
  private readonly voiceNotes = new Map<string, string>();
  private voicePreparationQueue: Promise<void> = Promise.resolve();
  private readonly listeners = new Set<(state: VoiceState) => void>();
  private disposed = false;

  constructor(options: VoiceControllerOptions) {
    this.options = options;
    this.profile = options.profile ?? PHONON_PROFILE;
    this.preference = options.preference ?? DEFAULT_VOICE_PREFERENCE;
  }

  get state(): VoiceState {
    const { support } = this.options;
    if (!support.ok) return { status: "unsupported", fraction: 0, message: support.reason };
    if (this.installing) return {
      status: "installing",
      fraction: this.fraction,
      message: this.fraction >= 1
        ? "The speech model and default voice have downloaded. Starting the local voice engine…"
        : `Downloading the speech engine and default voice: ${percent(this.fraction)}. Other voices are downloaded only when you choose Download.`,
    };
    if (this.failure) return { status: "failed", fraction: 0, message: this.failure };
    if (!this.preference.enabled) return {
      status: "off",
      fraction: 0,
      message: this.ready
        ? "The voice is off. The installed files remain on this device."
        : "The voice is off.",
    };
    if (this.ready) return {
      status: "ready",
      fraction: 1,
      message: "The voice is ready. Speech is synthesized in this browser on the quantized WASM path.",
    };
    return {
      status: "not-installed",
      fraction: 0,
      message: this.preference.installed ? "The speech model and default voice are cached on this device and load when needed." : "Install the speech model and default voice to use spoken dialogue.",
    };
  }

  get currentPreference(): VoicePreference {
    return this.preference;
  }

  /** True when the speech runtime and default voice are ready on this device. */
  get isPrepared(): boolean {
    return this.ready;
  }

  subscribe(listener: (state: VoiceState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    if (this.disposed) return;
    const state = this.state;
    for (const l of [...this.listeners]) l(state);
  }

  /** A worker timeout or runtime error invalidates the prepared engine; the next retry creates a fresh worker. */
  private invalidateWorker(cause: unknown): void {
    if (!this.local) return;
    const current = this.local;
    this.local = null;
    this.ready = false;
    this.preparedVoices.clear();
    this.failure = cause instanceof Error && cause.name === "AbortError"
      ? "The voice worker was stopped. Retry voice setup before the next build."
      : errorText(cause);
    current.dispose();
    this.emit();
  }

  private save(next: VoicePreference): void {
    this.preference = next;
    this.options.onPreferenceChange?.(next);
  }

  /** Turn the voice on or off. Turning it on starts the download when the model is not on this device yet. */
  setEnabled(enabled: boolean): void {
    this.save({ ...this.preference, enabled });
    if (!enabled) this.releaseRuntime();
    this.emit();
    if (enabled && this.options.support.ok && !this.ready && !this.installing) void this.install().catch(() => undefined);
  }

  setVoice(voice: string): void {
    const valid = voice === "auto" || this.profile.voices.some((k) => k.id === voice);
    this.save({ ...this.preference, voice: valid ? voice : "auto" });
    this.emit();
  }

  /**
   * Ensure the speech runtime and the default voice are installed.
   * First-run UI calls this only after the person presses Install.
   */
  preloadVoiceCatalogue(): Promise<void> {
    return this.install();
  }

  /** Download and start the model. Many callers share one run. Rejects with plain words when it cannot. */
  install(): Promise<void> {
    if (!this.options.support.ok) return Promise.reject(new Error(this.options.support.reason));
    const preferredRuntime = this.options.support.ok ? this.options.support.path : "wasm";
    if (this.ready) return Promise.resolve();
    if (this.installing) return this.installing;
    this.failure = null;
    this.fraction = 0;
    const run = (async () => {
      await Promise.resolve(); // so `installing` below is always set before this body can finish, even if the factory throws at once
      try {
        if (!this.local) this.local = new LocalVoiceEngine(await this.options.backendFactory(preferredRuntime), { profile: this.profile });
        await this.local.prepare((f) => {
          this.fraction = f;
          this.emit();
        });
        // Ready is reported only after the installed default generates audible PCM.
        this.preparedVoices.clear();
        for (const voice of this.profile.startupVoices) this.preparedVoices.add(voice);
        this.ready = true;
        this.fraction = 1;
        const previousInstalledVoices = this.preference.installedVoices ?? [];
        const installedVoices = [...new Set([...previousInstalledVoices, ...this.profile.startupVoices])];
        if (!this.preference.installed || installedVoices.length !== previousInstalledVoices.length) {
          this.save({ ...this.preference, installed: true, installedVoices });
        }
        // If voice was switched off during installation, keep files cached but release the worker.
        if (!this.preference.enabled) {
          const current = this.local;
          this.local = null;
          this.ready = false;
          this.preparedVoices.clear();
          current?.dispose();
        }
      } catch (e) {
        this.failure = errorText(e);
        this.local?.dispose();
        this.local = null; // a retry builds a fresh engine instead of reusing a failed one
        throw e;
      } finally {
        this.installing = null;
        this.emit();
      }
    })();
    this.installing = run;
    this.emit();
    return run;
  }

  /** Persist completion of the first-run audible playback check. */
  markTested(): void {
    if (!this.ready || !this.preparedVoices.has(this.profile.startupVoices[0])) {
      throw new Error("Install and prepare the default voice before completing the voice test.");
    }
    this.save({ ...this.preference, tested: true });
    this.emit();
  }

  /**
   * Wait for a saved voice to be rehydrated after the worker is recreated. This shares
   * the same in-flight download promise as the Voice panel, avoiding a build/restore race.
   */
  async ensureVoicePrepared(voiceId: string): Promise<void> {
    if (!this.preference.enabled) throw new Error("Turn on Voice before preparing spoken dialogue.");
    if (!this.options.support.ok) throw new Error(this.options.support.reason);
    if (voiceId === "auto") {
      await this.install();
      return;
    }
    if (!this.isVoiceInstalled(voiceId)) {
      throw new Error(`The selected voice "${voiceId}" has not been downloaded. Open Voice and choose Download before building.`);
    }
    await this.downloadVoice(voiceId);
    if (!this.isVoicePrepared(voiceId)) {
      throw new Error(`The selected voice "${voiceId}" could not be prepared. Retry its download before building.`);
    }
  }

  /** True only after this worker has generated an audible sample with the selected voice. */
  isVoicePrepared(voiceId: string): boolean {
    return voiceId === "auto" || this.preparedVoices.has(voiceId);
  }

  /** True when the voice was verified on this device, even if this page has not rehydrated its worker yet. */
  isVoiceInstalled(voiceId: string): boolean {
    return voiceId === "auto" || (this.preference.installedVoices ?? []).includes(voiceId);
  }

  /**
   * Explicit user action for any catalogue voice beyond the two startup defaults.
   * Calls for the same voice share one download/warm-up; different voices are serialized
   * because the speech worker makes one voice check at a time.
   */
  downloadVoice(voiceId: string): Promise<void> {
    if (!this.profile.voices.some((voice) => voice.id === voiceId)) {
      return Promise.reject(new Error("Choose a voice from the Scene Studio voice list."));
    }
    if (this.preparedVoices.has(voiceId)) return Promise.resolve();
    const existing = this.voiceDownloads.get(voiceId);
    if (existing) return existing;

    const queued = this.voicePreparationQueue.catch(() => undefined).then(async () => {
      await this.install();
      const engine = this.local;
      if (!engine || !this.ready) throw new Error(this.failure ?? "The local voice engine is not ready.");
      try {
        await engine.prepareExactVoice(voiceId);
        this.preparedVoices.add(voiceId);
        this.voiceNotes.delete(voiceId);
        const installedVoices = this.preference.installedVoices ?? [];
        if (!installedVoices.includes(voiceId)) {
          this.save({
            ...this.preference,
            installed: true,
            installedVoices: [...installedVoices, voiceId],
          });
        }
        this.emit();
      } catch (cause) {
        // A missing optional pack does not damage the already-working default voices.
        // Invalidate only when the worker itself failed (timeout, abort, inference crash, etc.).
        if (this.local === engine && !isMissingVoiceAssetError(cause)) this.invalidateWorker(cause);
        const installedVoices = this.preference.installedVoices ?? [];
        if (isMissingVoiceAssetError(cause) && installedVoices.includes(voiceId)) {
          this.save({
            ...this.preference,
            installedVoices: installedVoices.filter((id) => id !== voiceId),
          });
          this.emit();
        }
        throw cause;
      }
    });
    this.voicePreparationQueue = queued.catch(() => undefined);
    this.voiceDownloads.set(voiceId, queued);
    void queued.finally(() => {
      if (this.voiceDownloads.get(voiceId) === queued) this.voiceDownloads.delete(voiceId);
    }).catch(() => undefined);
    return queued;
  }

  /** Before a video: get the voice ready if it is on. Never throws; a failure shows in `state` and the video is made without a voice. */
  async ensureReady(): Promise<void> {
    if (!this.options.support.ok || !this.preference.enabled || this.ready) return;
    try {
      await this.install();
    } catch {
      // the state already says why
    }
  }

  /**
   * Check and warm the scene's already-installed voice choices before dialogue synthesis.
   * This method never downloads optional catalogue voices; uninstalled prompt-specific options
   * map to the prepared gender-matched default. It is called from the input-screen preflight,
   * never from the video renderer.
   */
  async prepareForScene(
    lines: readonly SpokenLine[],
    settings: Readonly<Record<string, VoiceSetting>>,
    onProgress: (done: number, total: number, voiceId: string) => void = () => undefined,
    signal?: AbortSignal,
    maxDurationMs = SCENE_VOICE_SETUP_BUDGET_MS,
  ): Promise<void> {
    if (!this.preference.enabled) throw new Error("Turn on Voice before preparing spoken dialogue.");
    if (!this.options.support.ok) throw new Error(this.options.support.reason);
    if (signal?.aborted) throw voiceAbortError();
    await waitForAbortable(this.install(), signal);
    if (signal?.aborted) throw voiceAbortError();
    if (!this.local || !this.ready) throw new Error(this.failure ?? "The local voice engine did not become ready.");

    const local = this.local;
    const voiceIds = [...new Set(lines.map((line) => {
      const requested = settings[line.speaker]?.voice ?? "default";
      const selected = requested === "default" && this.preference.voice !== "auto"
        ? this.preference.voice
        : requested;
      const requestedId = this.profile.resolve(selected, line.speaker);
      if (this.preparedVoices.has(requestedId)) return requestedId;

      // Scene prompts that ask for another catalogue voice do not silently download
      // it during a render. Use the matching default gender until the user downloads it.
      const fallback = this.profile.fallbackFor(requestedId);
      local.usePreparedFallback(requestedId, fallback);
      if (!this.voiceNotes.has(requestedId)) {
        this.voiceNotes.set(
          requestedId,
          `The requested voice "${requestedId}" has not been downloaded. This scene used the installed default voice "${fallback}" instead. Select the voice and choose Download to use it.`,
        );
      }
      return fallback;
    }))];

    // Voice setup is sequential in the speech worker. Cap the whole scene, rather than allowing
    // several speakers to each consume a separate 20-second worker timeout.
    const setupAbort = new AbortController();
    const forwardAbort = () => setupAbort.abort();
    if (signal?.aborted) forwardAbort();
    else signal?.addEventListener("abort", forwardAbort, { once: true });
    const setupBudget = Math.max(1, Number.isFinite(maxDurationMs) ? maxDurationMs : SCENE_VOICE_SETUP_BUDGET_MS);
    let setupBudgetExpired = false;
    const setupTimer = setTimeout(() => {
      setupBudgetExpired = true;
      setupAbort.abort();
    }, setupBudget);
    try {
      await local.prepareVoices(voiceIds, onProgress, setupAbort.signal);
    } catch (cause) {
      if (this.local === local) {
        if (setupBudgetExpired) {
          const timeout = new Error(`Preparing the scene's speaker voices exceeded the ${Math.ceil(setupBudget / 1000)}-second setup budget.`);
          this.invalidateWorker(timeout);
          throw timeout;
        }
        this.invalidateWorker(cause);
      }
      if (signal?.aborted) throw voiceAbortError();
      throw cause;
    } finally {
      clearTimeout(setupTimer);
      signal?.removeEventListener("abort", forwardAbort);
    }
  }

  /** The engine to give the video maker, or undefined when the voice is off or cannot run here. */
  engine(): VoiceEngine | undefined {
    const local = this.local;
    if (!this.options.support.ok || !this.preference.enabled || !local || !this.ready) return undefined;
    const engine = withDefaultVoice(local, this.preference.voice);
    return {
      id: engine.id,
      note: engine.note,
      speak: async (request) => {
        try {
          return await engine.speak(request);
        } catch (cause) {
          if (this.local === local) this.invalidateWorker(cause);
          throw cause;
        }
      },
      report: () => [...new Set([...(engine.report?.() ?? []), ...this.voiceNotes.values()])],
    };
  }

  /** Release ONNX/WASM worker memory while keeping verified model and voice files cached. */
  releaseRuntime(): void {
    if (this.installing) return;
    const current = this.local;
    this.local = null;
    this.ready = false;
    this.fraction = 0;
    this.failure = null;
    this.preparedVoices.clear();
    this.voiceNotes.clear();
    current?.dispose();
    this.emit();
  }

  dispose(): void {
    this.disposed = true;
    this.listeners.clear();
    this.local?.dispose();
    this.local = null;
    this.ready = false;
    this.preparedVoices.clear();
    this.voiceDownloads.clear();
    this.voiceNotes.clear();
  }
}
