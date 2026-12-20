import { AudioConvertWorkspace } from "@/components/engines/audio-convert-workspace";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Activity, ArrowRight, AudioLines, Captions, CheckCircle2, FileAudio, Gauge, Headphones, Info, Mic, Music2, Radio, Scissors, SlidersHorizontal, Sparkles, Upload, Waves, Zap } from "lucide-react";
import { strToU8, zipSync } from "fflate";
import { Button } from "@/components/ui/button";
import { IconButton, Sheet, ToolBody, ToolFrame, ToolGrid, ToolTile, TopBar } from "@/components/engines/music-ui";
import { FileDropzone } from "@/components/tools/file-dropzone";
import { ErrorBanner } from "@/components/tools/error-banner";
import { downloadBlob } from "@/lib/utils";
import { isSupportedDemucsStemTensorDims } from "@/lib/engines/audio-studio";
import { deleteStoredMusicTake, deleteStoredMusicTakes, listStoredMusicTakes, musicSourceKey, saveStoredMusicTake, type StoredMusicTake } from "@/lib/engines/audio-music-storage";
import { deleteAudioSession, loadAudioSessionFile, saveAudioSessionFile } from "@/lib/engines/audio-session-storage";
import { connectVocalPreset, getVocalPreset, VOCAL_PRESETS, type VocalPresetId, type VocalProcessingOptions } from "@/lib/engines/vocal-presets";
import { createVoiceChain, DEFAULT_VOICE_CHAIN_CONFIG, normalizeVoiceChainConfig, prefetchLiveStudioWorklets, type VoiceChain, type VoiceChainConfig, type VoiceChainMeters } from "@/lib/live-studio/voice-chain";
import { getStudioPreset, resolveStudioPreset } from "@/lib/live-studio/studio-presets";
import { encodeWav, startPcmCapture, trimLeadingFrames, type PcmCapture } from "@/lib/live-studio/wav";
import { AutoPitchPanel, NoiseCleanupPanel, StudioPresetPicker } from "@/components/engines/live-studio-panels";
import { separateSegmented } from "@/lib/music-studio/segmented-separator";
import { createStretchPlayer, prefetchStretchWorklet, type StretchPlayer } from "@/lib/music-studio/stretch-player";
import { renderStretched } from "@/lib/music-studio/stretch-render";
import { ensureModel, type ModelProgress, type ModelSource } from "@/lib/music-studio/model-store";
import { streamingSeparationLimitSeconds, streamingSeparationWorkingSetBytes } from "@/lib/music-studio/separation-limits";
import { analyzeTrack as analyzeTrackLocally, type TrackAnalysis } from "@/lib/music-studio/analysis/analyze-track";
import { fitsMetronome, pickMelodySource, tempoIsClear } from "@/lib/music-studio/analysis/analysis-view";
import { AnalysisCanceledError } from "@/lib/music-studio/analysis/dsp";
import { SongAnalysisPanel } from "@/components/engines/song-analysis-panel";
import { CapabilityPanel, InstrumentPanel, ProjectPanel, musicProjectStore, patternFromProject, useDeviceProfile, type AutosaveStatus } from "@/components/engines/music-studio-workbench";
import { createProject, type MusicProject, type TrackSettings } from "@/lib/music-studio/project";
import { createDebouncedAutosaver } from "@/lib/music-studio/project-store";
import { clampClip, dbToGain, eqBandParams, measureLoudness, splitClip, type Clip } from "@/lib/music-studio/clips";
import { profileSettings, shouldWarnLargeDownload } from "@/lib/music-studio/capabilities";
import { defaultPattern, type StepPattern } from "@/lib/music-studio/synth";

/** Takes larger than this fall back to the compressed recording so browser storage is not exhausted. */
const MAX_LOSSLESS_TAKE_BYTES = 60 * 1024 * 1024;

type StudioMode = "arrangement" | "edit" | "pads" | "separate" | "mixer" | "practice" | "duet" | "karaoke";
const MUSIC_STUDIO_TABS = [
  { label: "Arrangement", slug: "music-studio", key: "arrangement", Icon: Waves },
  { label: "Waveform editor", slug: "audio-edit-studio", key: "edit", Icon: AudioLines },
  { label: "Performance pads", slug: "music-practice", key: "pads", Icon: Radio },
  { label: "Split stems", slug: "music-separator", key: "separate", Icon: Scissors },
  { label: "Mix stems", slug: "music-stem-mixer", key: "mixer", Icon: SlidersHorizontal },
  { label: "Practice", slug: "music-practice", key: "practice", Icon: Headphones },
  { label: "Record vocals", slug: "music-duet", key: "duet", Icon: Mic },
  { label: "Karaoke", slug: "music-karaoke", key: "karaoke", Icon: Music2 },
] as const;
/** Everyday tasks first; the three DAW-style tools are grouped last under "Advanced". */
const STUDIO_TAB_ORDER = ["separate", "practice", "mixer", "duet", "karaoke", "arrangement", "edit", "pads"] as const;
const ADVANCED_TAB_KEYS: readonly string[] = ["arrangement", "edit", "pads"];
type StudioSheet = "analysis" | "noise" | "tune" | "styles" | "monitor" | "info";
type StemTrack = { id: string; name: string; buffer: AudioBuffer; volume: number; muted: boolean; solo: boolean; pan?: number; eqLowDb?: number; eqMidDb?: number; eqHighDb?: number; clip?: Omit<Clip, "id" | "sourceId"> };
/** Effective clip for a track: stored edit, or the whole buffer at timeline zero. */
function trackClip(track: StemTrack): Clip {
  return clampClip({ id: track.id, sourceId: track.id, startSeconds: 0, offsetSeconds: 0, durationSeconds: track.buffer.duration, fadeInSeconds: 0, fadeOutSeconds: 0, gainDb: 0, ...(track.clip ?? {}) }, track.buffer.duration);
}
function trackSettings(track: StemTrack): TrackSettings {
  const clip = trackClip(track);
  return { id: track.id, name: track.name, volume: track.volume, muted: track.muted, solo: track.solo, pan: track.pan ?? 0, eqLowDb: track.eqLowDb ?? 0, eqMidDb: track.eqMidDb ?? 0, eqHighDb: track.eqHighDb ?? 0, clips: [{ ...clip }] };
}
type VocalTake = { id: string; name: string; blob: Blob; startAt: number; url: string; sourceKey: string; savedLocally: boolean };
type LiveMixerState = { context: AudioContext; player: StretchPlayer; trackIds: string[] };

type MixerTrackLike = { volume: number; muted: boolean; solo: boolean };

/** Fader gains with the usual solo rule: when any track is soloed, everything else is silent. */
function mixerGains(list: ReadonlyArray<MixerTrackLike>): number[] {
  const anySolo = list.some((track) => track.solo);
  return list.map((track) => (track.muted || (anySolo && !track.solo) ? 0 : track.volume / 100));
}
type OrtRuntime = { Tensor: new (type: string, data: Float32Array, dims: number[]) => unknown; InferenceSession: { create: (source: Uint8Array, options?: Record<string, unknown>) => Promise<{ inputNames: string[]; outputNames: string[]; run: (inputs: Record<string, unknown>) => Promise<Record<string, { data: Float32Array; dims?: number[] }>> }> }; env: { wasm: { wasmPaths?: string; numThreads?: number; proxy?: boolean }; webgpu?: { powerPreference?: string } } };

const MODEL_PUBLIC_URL = "https://huggingface.co/StemSplitio/htdemucs-onnx/resolve/main/htdemucs_fp16weights.onnx";
const ORT_CDN_URL = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/";
/** Self-hosted copies (see scripts/fetch-separation-assets.mjs) are tried first so separation works offline and without third parties. */
const ORT_BASE_URLS = ["/ort/", ORT_CDN_URL];
const configuredModelUrl = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env?.VITE_SEPARATION_MODEL_URL;
const DEMUCS_MODEL: ModelSource = {
  id: "htdemucs-fp16",
  version: "1",
  urls: [...(configuredModelUrl ? [configuredModelUrl] : []), "/models/htdemucs_fp16weights.onnx", MODEL_PUBLIC_URL],
  sizeBytes: null,
  sha256: null,
  label: "HT-Demucs 4-stem (fp16 weights)",
  license: "MIT (Demucs). Check the ONNX export's own terms before redistributing.",
};
const MODEL_SAMPLE_RATE = 44100;
const MODEL_DOWNLOAD_ESTIMATE_BYTES = 166_000_000; // Approximate FP16 model size; the progress label marks estimates.
const CHUNK_SAMPLES = Math.round(7.8 * MODEL_SAMPLE_RATE);
const CHUNK_OVERLAP = Math.floor(CHUNK_SAMPLES / 4);
const STEM_NAMES = ["Drums", "Bass", "Other", "Vocals"];
let runtimePromise: Promise<OrtRuntime> | null = null;
let sessionPromise: Promise<Awaited<ReturnType<OrtRuntime["InferenceSession"]["create"]>>> | null = null;

function contextConstructor() {
  return window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
}

async function decodeAudio(blob: Blob): Promise<AudioBuffer> {
  const Ctx = contextConstructor();
  if (!Ctx) throw new Error("This browser does not support Web Audio.");
  const context = new Ctx();
  try { return await context.decodeAudioData(await blob.arrayBuffer()); }
  finally { await context.close().catch(() => undefined); }
}

function audioBufferToWav(buffer: AudioBuffer): Blob {
  const channels = Math.min(2, Math.max(1, buffer.numberOfChannels));
  const frames = buffer.length;
  const bytes = 44 + frames * channels * 2;
  const array = new ArrayBuffer(bytes);
  const view = new DataView(array);
  const writeString = (offset: number, value: string) => { for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i)); };
  writeString(0, "RIFF"); view.setUint32(4, bytes - 8, true); writeString(8, "WAVE"); writeString(12, "fmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, channels, true); view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * channels * 2, true); view.setUint16(32, channels * 2, true); view.setUint16(34, 16, true); writeString(36, "data"); view.setUint32(40, bytes - 44, true);
  let offset = 44;
  for (let i = 0; i < frames; i++) for (let c = 0; c < channels; c++) {
    const sample = Math.max(-1, Math.min(1, buffer.getChannelData(Math.min(c, buffer.numberOfChannels - 1))[i]));
    view.setInt16(offset, sample < 0 ? sample * 32768 : sample * 32767, true); offset += 2;
  }
  return new Blob([array], { type: "audio/wav" });
}

async function getOrtRuntime(): Promise<OrtRuntime> {
  if (!runtimePromise) {
    runtimePromise = (async () => {
      // Load a browser backend only after the user explicitly starts separation.
      // ONNX Runtime documents a dedicated WebGPU entry point; use the WASM build
      // directly when WebGPU is unavailable, and retain a WASM import fallback if
      // the WebGPU bundle itself cannot load on this browser. A self-hosted copy is
      // preferred; the public CDN is the fallback.
      const hasWebGpu = Boolean((navigator as Navigator & { gpu?: unknown }).gpu);
      let runtime: OrtRuntime | null = null;
      let loadedFrom = "";
      let lastError: unknown = null;
      for (const base of ORT_BASE_URLS) {
        const candidates = hasWebGpu ? ["ort.webgpu.min.mjs", "ort.wasm.min.mjs"] : ["ort.wasm.min.mjs"];
        for (const file of candidates) {
          try {
            runtime = await import(/* @vite-ignore */ `${base}${file}`) as OrtRuntime;
            loadedFrom = base;
            break;
          } catch (error) { lastError = error; }
        }
        if (runtime) break;
      }
      if (!runtime) throw (lastError instanceof Error ? lastError : new Error("Could not load the on-device separation runtime."));
      runtime.env.wasm.wasmPaths = loadedFrom;
      runtime.env.wasm.numThreads = window.crossOriginIsolated ? Math.max(1, Math.min(4, navigator.hardwareConcurrency || 2)) : 1;
      if (runtime.env.webgpu) runtime.env.webgpu.powerPreference = "high-performance";
      return runtime;
    })().catch((error) => { runtimePromise = null; throw error; });
  }
  return runtimePromise;
}

async function getModelSession(
  signal: AbortSignal,
  onProgress: (value: number, detail?: string) => void,
  canceled: () => boolean,
): Promise<Awaited<ReturnType<OrtRuntime["InferenceSession"]["create"]>>> {
  if (sessionPromise) return sessionPromise;
  sessionPromise = (async () => {
    const runtime = await getOrtRuntime();
    const result = await ensureModel(DEMUCS_MODEL, {
      signal,
      onProgress: (progress: ModelProgress) => {
        if (canceled()) return;
        if (progress.phase === "checking") onProgress(1, "Checking for the stem model on this device…");
        else if (progress.phase === "verifying") onProgress(2, "Verifying the stored model…");
        else if (progress.phase === "ready") onProgress(15, `Model ready${progress.persisted ? " and kept on this device for offline use" : ""} (${(progress.receivedBytes / 1_000_000).toFixed(1)} MB).`);
        else {
          const expected = progress.totalBytes ?? MODEL_DOWNLOAD_ESTIMATE_BYTES;
          const percent = Math.min(15, Math.max(2, Math.round(progress.receivedBytes / expected * 15)));
          const sizeText = progress.totalBytes ? `${(progress.totalBytes / 1_000_000).toFixed(1)} MB total` : "about 166 MB estimated";
          const resumed = progress.resumedFrom > 0 ? ` Resumed from ${(progress.resumedFrom / 1_000_000).toFixed(1)} MB.` : "";
          onProgress(percent, `Downloading local model… ${(progress.receivedBytes / 1_000_000).toFixed(1)} MB received (${sizeText}).${resumed}`);
        }
      },
    });
    const bytes = result.bytes;
    if (canceled()) throw new Error("Separation canceled.");
    onProgress(18);
    const hasWebGpu = Boolean((navigator as Navigator & { gpu?: unknown }).gpu && runtime.env.webgpu);
    if (hasWebGpu) {
      try {
        return await runtime.InferenceSession.create(bytes, { executionProviders: ["webgpu", "wasm"], graphOptimizationLevel: "all" });
      } catch {
        // Some GPUs expose WebGPU but fail when compiling a particular operator.
        // Retry in WASM so that a provider mismatch isn't a dead end.
        return await runtime.InferenceSession.create(bytes, { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
      }
    }
    return await runtime.InferenceSession.create(bytes, { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
  })();
  try { return await sessionPromise; }
  catch (error) { sessionPromise = null; throw error; }
}

async function modelReady(
  signal: AbortSignal,
  onProgress: (value: number, detail?: string) => void,
  canceled: () => boolean,
): Promise<Awaited<ReturnType<OrtRuntime["InferenceSession"]["create"]>>> {
  try { return await getModelSession(signal, onProgress, canceled); }
  catch (error) {
    // Clear a failed/aborted request so the next explicit attempt can retry.
    sessionPromise = null;
    throw error;
  }
}

async function separateWithDemucs(
  input: AudioBuffer,
  signal: AbortSignal,
  onProgress: (value: number, detail?: string) => void,
  canceled: () => boolean,
): Promise<AudioBuffer[]> {
  const navigatorWithMemory = navigator as Navigator & { deviceMemory?: number; userAgentData?: { mobile?: boolean } };
  const isMobile = navigatorWithMemory.userAgentData?.mobile ?? /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  const maxSeconds = streamingSeparationLimitSeconds(navigatorWithMemory.deviceMemory, isMobile, 4);
  if (input.duration > maxSeconds) {
    const estimateGb = streamingSeparationWorkingSetBytes(maxSeconds) / 1_000_000_000;
    throw new Error(`This browser is currently limited to ${maxSeconds} seconds per separation based on reported device memory (about ${estimateGb.toFixed(2)} GB estimated working set, before extra runtime/driver allocations). Trim the track or try a higher-memory device.`);
  }
  const Ctx = contextConstructor();
  if (!Ctx) throw new Error("This browser does not support Web Audio.");
  let stereo: AudioBuffer = input;
  if (input.sampleRate !== MODEL_SAMPLE_RATE || input.numberOfChannels !== 2) {
    const frames = Math.max(1, Math.ceil(input.duration * MODEL_SAMPLE_RATE));
    const offline = new OfflineAudioContext(2, frames, MODEL_SAMPLE_RATE);
    const source = offline.createBufferSource(); source.buffer = input;
    source.connect(offline.destination); source.start();
    stereo = await offline.startRendering();
  }
  if (stereo.length > MODEL_SAMPLE_RATE * maxSeconds) throw new Error(`The resampled track exceeds this browser's ${maxSeconds}-second local model limit. Trim it and retry.`);
  const left = stereo.getChannelData(0), right = stereo.getChannelData(1);
  const runtime = await getOrtRuntime();
  const session = await modelReady(signal, onProgress, canceled);
  const outputNames = session.outputNames;
  const outputName = outputNames.find((name) => name.toLowerCase().includes("stem")) ?? outputNames[0];
  if (!outputName) throw new Error("The separation model did not expose a stems output.");
  const inputName = session.inputNames.find((name) => name.toLowerCase().includes("mix")) ?? session.inputNames[0];
  if (!inputName) throw new Error("The separation model did not expose an audio input.");
  const total = stereo.length;
  // Finished stems are written straight into their final buffers while the track streams through the model one
  // segment at a time, so memory no longer holds whole-song accumulators or a second copy of every stem.
  const context = new Ctx();
  try {
    const stems = Array.from({ length: 4 }, () => context.createBuffer(2, total, MODEL_SAMPLE_RATE));
    const channelData = stems.map((buffer) => [buffer.getChannelData(0), buffer.getChannelData(1)] as const);
    await separateSegmented({
      channels: [left, right],
      segmentSamples: CHUNK_SAMPLES,
      overlapSamples: CHUNK_OVERLAP,
      stemCount: 4,
      isCanceled: () => signal.aborted || canceled(),
      onProgress: (fraction) => onProgress(18 + Math.round(fraction * 82)),
      runSegment: async (planar) => {
        const result = await session.run({ [inputName]: new runtime.Tensor("float32", planar, [1, 2, CHUNK_SAMPLES]) });
        const output = result[outputName];
        if (!output?.data || output.data.length < 4 * 2 * CHUNK_SAMPLES || !isSupportedDemucsStemTensorDims(output.dims, CHUNK_SAMPLES)) {
          throw new Error(`The loaded model returned an unsupported stem tensor (${output?.dims?.join("×") ?? "shape unavailable"}); separation stopped instead of exporting broken audio.`);
        }
        // Demucs output order: drums, bass, other, vocals.
        return output.data as Float32Array;
      },
      emit: (stem, channel, start, data) => { channelData[stem]![channel]!.set(data, start); },
    });
    return stems;
  } finally { await context.close().catch(() => undefined); }
}

function makeId() { return `${Date.now()}-${Math.random().toString(16).slice(2)}`; }

function updateAudioSessionQuery(sessionId: string | null) {
  if (typeof window === "undefined") return;
  const current = new URL(window.location.href);
  if (sessionId) current.searchParams.set("audioSessionId", sessionId);
  else current.searchParams.delete("audioSessionId");
  window.history.replaceState(null, "", `${current.pathname}${current.search}${current.hash}`);
}


function currentLiveMixerPosition(live: LiveMixerState | null): number | null {
  return live ? live.player.getPosition() : null;
}

const AUDIO_FILE_HANDOFF_SLUGS = new Set([
  "audio-to-wav", "audio-to-wav-server", "audio-to-mp3-server", "audio-to-ogg-server", "audio-to-flac-server",
  "audio-sample-rate-converter", "audio-channel-converter", "audio-bitrate-converter", "audio-to-mono", "audio-to-stereo",
  "audio-trimmer", "audio-fade-in", "audio-fade-out", "audio-volume-control", "audio-reverser", "audio-normalizer",
  "voice-noise-reducer", "voice-noise-gate", "audio-hum-reducer", "audio-trim-silence", "audio-pitch-shift", "audio-tempo-change",
  "audio-compressor", "audio-eq-simple", "audio-file-inspector", "audio-peak-meter", "audio-rms-meter", "audio-silence-detector",
  "audio-dc-offset-checker", "audio-waveform-generator", "audio-lufs-meter", "audio-spectrogram", "webcodecs-audio-checker",
  "audio-to-text", "audio-to-subtitles", "audio-joiner-local", "audio-joiner", "audio-merger", "music-studio", "music-separator",
  "music-duet", "music-karaoke", "music-stem-mixer", "music-practice",
]);

const STUDIO_LINKS: Array<{ title: string; href: string; text: string }> = [
  { title: "Audio Convert Studio", href: "/tools/audio/audio-convert-studio", text: "WAV conversion, channels, rate and format workflows." },
  { title: "Audio Edit Studio", href: "/tools/audio/audio-edit-studio", text: "Trim, fades, normalize, noise and tonal cleanup." },
  { title: "Audio Analyze Studio", href: "/tools/audio/audio-analyze-studio", text: "Inspect files, levels, silence, waveform, LUFS estimate and spectrogram." },
  { title: "Audio Calc Studio", href: "/tools/audio/audio-calc-studio", text: "Estimate file size, bitrate and practice timing." },
  { title: "Audio Transcribe Studio", href: "/tools/audio/audio-transcribe-studio", text: "Transcription and timed subtitle jobs, when STT is configured." },
  { title: "Audio Import Studio", href: "/tools/audio/audio-import-studio", text: "Bring in local files or record a take in the browser." },
  { title: "Audio Platform Guide Studio", href: "/tools/audio/audio-platform-guide-studio", text: "Podcast, Discord, Spotify, Instagram and Apple Music delivery guidance." },
];

export function AudioStudioGuide({ studio = "platform", initialPlatform }: { studio?: string; initialPlatform?: string }) {
  const [platform, setPlatform] = useState(initialPlatform ?? "podcast");
  const [file, setFile] = useState<File | null>(null);
  const [audioUrl, setAudioUrl] = useState("");
  const [fileMeta, setFileMeta] = useState<{ duration: string; rate: string; channels: string } | null>(null);
  const [waveform, setWaveform] = useState<number[]>([]);
  const [metaError, setMetaError] = useState("");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [persistenceNotice, setPersistenceNotice] = useState("");
  const sourceLoadSequenceRef = useRef(0);
  const pickerRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => () => { if (audioUrl) URL.revokeObjectURL(audioUrl); }, [audioUrl]);
  const workspaces: Record<string, { title: string; eyebrow: string; subtitle: string; icon: typeof AudioLines; accent: string; actions: Array<{ title: string; slug: string; detail: string; icon: typeof AudioLines; badge?: string }> }> = {
    convert: { title: "Convert Studio", eyebrow: "AUDIO WORKSPACE / 01", subtitle: "Convert formats, sample rates and channel layouts from one focused workspace.", icon: AudioLines, accent: "from-sky-500/15 via-cyan-500/5 to-transparent", actions: [
      { title: "Convert to WAV", slug: "audio-to-wav", detail: "Local PCM export", icon: FileAudio, badge: "LOCAL" }, { title: "Convert format", slug: "audio-to-mp3-server", detail: "MP3, OGG or FLAC via configured media processor", icon: ArrowRight, badge: "SERVER" }, { title: "Sample rate", slug: "audio-sample-rate-converter", detail: "Resample for your delivery workflow", icon: Activity }, { title: "Channels", slug: "audio-channel-converter", detail: "Mono and stereo conversion", icon: SlidersHorizontal }, { title: "Bitrate", slug: "audio-bitrate-converter", detail: "Adjust compressed output bitrate", icon: Gauge },
    ] },
    edit: { title: "Edit Studio", eyebrow: "AUDIO WORKSPACE / 02", subtitle: "Shape a recording with practical edits and cleanup tools. Keep the original untouched.", icon: Scissors, accent: "from-violet-500/15 via-fuchsia-500/5 to-transparent", actions: [
      { title: "Trim & cut", slug: "audio-trimmer", detail: "Choose a precise start and end", icon: Scissors, badge: "START HERE" }, { title: "Fade in / out", slug: "audio-fade-in", detail: "Smooth the beginning or ending", icon: Waves }, { title: "Clean voice", slug: "voice-noise-reducer", detail: "Reduce steady background noise", icon: Activity }, { title: "Remove hum", slug: "audio-hum-reducer", detail: "Target 50 Hz or 60 Hz hum", icon: Radio }, { title: "EQ & compression", slug: "audio-eq-simple", detail: "Tone shaping and dynamics", icon: SlidersHorizontal }, { title: "Normalize", slug: "audio-normalizer", detail: "Set a safer peak level", icon: Gauge },
    ] },
    analyze: { title: "Analyze Studio", eyebrow: "AUDIO WORKSPACE / 03", subtitle: "Inspect levels, structure and spectral content before making changes.", icon: Activity, accent: "from-emerald-500/15 via-teal-500/5 to-transparent", actions: [
      { title: "File inspector", slug: "audio-file-inspector", detail: "Duration, channels, frames and sample rate", icon: FileAudio, badge: "OVERVIEW" }, { title: "Peak & RMS", slug: "audio-peak-meter", detail: "Measure signal level and headroom", icon: Gauge }, { title: "Silence detector", slug: "audio-silence-detector", detail: "Find quiet regions and gaps", icon: Waves }, { title: "Waveform image", slug: "audio-waveform-generator", detail: "Export a visual waveform", icon: AudioLines }, { title: "Spectrogram", slug: "audio-spectrogram", detail: "Inspect frequency energy over time", icon: Activity }, { title: "Loudness estimate", slug: "audio-lufs-meter", detail: "RMS-based estimate, not LUFS certification", icon: Radio },
    ] },
    calc: { title: "Audio Calculator", eyebrow: "AUDIO WORKSPACE / 04", subtitle: "Plan delivery size, bitrate and duration with fast, transparent calculations.", icon: Gauge, accent: "from-amber-500/15 via-orange-500/5 to-transparent", actions: [
      { title: "Bitrate ↔ size", slug: "audio-bitrate-calculator", detail: "Solve for bitrate or estimated file size", icon: Gauge, badge: "POPULAR" }, { title: "File size", slug: "audio-file-size-calculator", detail: "Compare compressed and PCM estimates", icon: FileAudio }, { title: "Duration", slug: "audio-duration-tool", detail: "Calculate audio runtime", icon: Activity },
    ] },
    transcribe: { title: "Transcription Studio", eyebrow: "AUDIO WORKSPACE / 05", subtitle: "Turn speech into text or subtitle files when the transcription service is configured.", icon: Captions, accent: "from-blue-500/15 via-indigo-500/5 to-transparent", actions: [
      { title: "Audio to text", slug: "audio-to-text", detail: "Generate an editable transcript", icon: Captions, badge: "STT SERVICE" }, { title: "Audio to subtitles", slug: "audio-to-subtitles", detail: "Create timed subtitle output", icon: FileAudio, badge: "STT SERVICE" },
    ] },
    import: { title: "Record & Import", eyebrow: "AUDIO WORKSPACE / 06", subtitle: "Bring in a local recording, capture a take, or generate utility audio.", icon: Mic, accent: "from-rose-500/15 via-pink-500/5 to-transparent", actions: [
      { title: "Record audio", slug: "audio-recorder", detail: "Capture microphone audio to WAV", icon: Mic, badge: "LOCAL" }, { title: "Join recordings", slug: "audio-joiner-local", detail: "Arrange files and export one WAV", icon: AudioLines }, { title: "Tone generator", slug: "audio-tone-generator", detail: "Create a test tone or noise", icon: Radio }, { title: "Metronome", slug: "audio-metronome", detail: "Set tempo and generate click tracks", icon: Activity }, { title: "Music Studio", slug: "music-studio", detail: "Separate stems, practice and record a duet", icon: Music2, badge: "FLAGSHIP" },
    ] },
    platform: { title: "Delivery Guide", eyebrow: "AUDIO WORKSPACE / 07", subtitle: "Pick a destination to view practical export references, then open the relevant tool.", icon: Headphones, accent: "from-cyan-500/15 via-blue-500/5 to-transparent", actions: [
      { title: "Prepare a master", slug: "audio-file-inspector", detail: "Check your source before delivery", icon: FileAudio }, { title: "Measure levels", slug: "audio-lufs-meter", detail: "Compare an approximate loudness reading", icon: Gauge }, { title: "Convert format", slug: "audio-to-wav", detail: "Create a local WAV master", icon: AudioLines },
    ] },
  };
  const w = workspaces[studio] ?? workspaces.platform;
  const Icon = w.icon;
  const presets: Record<string, { format: string; sample: string; loudness: string; bitrate: string; note: string }> = {
    podcast: { format: "MP3/AAC for publishing · WAV master", sample: "44.1 or 48 kHz", loudness: "−16 LUFS stereo / −19 LUFS mono are common targets", bitrate: "128–192 kbps stereo is common", note: "Check your hosting provider's current requirements." },
    discord: { format: "Opus in voice workflows", sample: "44.1 or 48 kHz source", loudness: "No universal upload target", bitrate: "Depends on channel and call settings", note: "Call quality is also controlled by codec and network conditions." },
    spotify: { format: "Lossless delivery master when requested", sample: "Preserve the production master; 44.1 kHz is common", loudness: "−14 LUFS is a playback-normalization reference, not a mastering mandate", bitrate: "Keep a lossless master", note: "Confirm distributor delivery requirements." },
    instagram: { format: "AAC in common video workflows", sample: "44.1 or 48 kHz source", loudness: "No universal creator-side target", bitrate: "Keep a high-quality source", note: "The platform may re-encode video and audio." },
    "apple-music": { format: "WAV/PCM or distributor-requested lossless format", sample: "Preserve the native master resolution where supported", loudness: "No universal delivery LUFS target", bitrate: "Avoid unnecessary lossy conversion", note: "Requirements depend on distributor and asset type." },
    youtube: { format: "AAC, Opus or PCM depending on video pipeline", sample: "48 kHz is practical for video workflows", loudness: "Playback normalization varies; avoid clipping", bitrate: "Keep high-quality source audio", note: "These are workflow hints, not acceptance guarantees." },
    tiktok: { format: "AAC commonly embedded in video", sample: "44.1 or 48 kHz source", loudness: "No universal creator-side target", bitrate: "Keep a high-quality source", note: "Review the final upload on-device." },
    twitch: { format: "AAC in common streaming pipelines", sample: "44.1 or 48 kHz source", loudness: "Avoid clipping; use a consistent mix", bitrate: "Set by streaming encoder/profile", note: "Monitor the actual stream output." },
  };
  const preset = presets[platform] ?? presets.podcast;
  const onPickFile = useCallback(async (picked?: File, existingSessionId?: string) => {
    const sequence = ++sourceLoadSequenceRef.current;
    const next = picked ?? null;
    const routeSessionId = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("audioSessionId") : null;
    const previousSessionId = sessionId ?? (!existingSessionId ? routeSessionId : null);
    setFile(next); setFileMeta(null); setWaveform([]); setMetaError(""); setSessionId(null); setPersistenceNotice("");
    if (previousSessionId && previousSessionId !== existingSessionId) {
      try { await deleteAudioSession(previousSessionId); }
      catch { if (sequence === sourceLoadSequenceRef.current) setPersistenceNotice("The previous saved handoff could not be removed from local browser storage."); }
      if (sequence !== sourceLoadSequenceRef.current) return;
    }
    if (!existingSessionId && routeSessionId) updateAudioSessionQuery(null);
    setAudioUrl(next ? URL.createObjectURL(next) : "");
    if (!next) return;
    if (next.size > 250 * 1024 * 1024) {
      setMetaError("This dashboard preview and cross-tool handoff support files up to 250 MB. Select a shorter file for the browser workflow.");
      setPersistenceNotice("The file was not copied into browser storage.");
      return;
    }
    if (existingSessionId) {
      setSessionId(existingSessionId);
      setPersistenceNotice("Restored from the existing local browser session. Storage can still be cleared or evicted.");
    } else {
      try {
        const saved = await saveAudioSessionFile(next);
        if (sequence !== sourceLoadSequenceRef.current) { void deleteAudioSession(saved.id).catch(() => undefined); return; }
        setSessionId(saved.id);
        updateAudioSessionQuery(saved.id);
        setPersistenceNotice("Saved locally for up to 7 days for cross-tool handoff. The source ID only works in this browser. Browser storage can still be cleared or evicted.");
      } catch (cause) {
        if (sequence !== sourceLoadSequenceRef.current) return;
        setPersistenceNotice(`Preview is available, but cross-tool handoff could not be saved locally: ${cause instanceof Error ? cause.message : "browser storage unavailable"}. You can still select the file directly inside a tool.`);
      }
    }
    try {
      const Ctx = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) throw new Error("Audio preview is not supported in this browser.");
      const ctx = new Ctx();
      try {
        const decoded = await ctx.decodeAudioData(await next.arrayBuffer());
        if (sequence !== sourceLoadSequenceRef.current) return;
        setFileMeta({ duration: `${Math.floor(decoded.duration / 60)}:${String(Math.floor(decoded.duration % 60)).padStart(2, "0")}`, rate: `${(decoded.sampleRate / 1000).toFixed(1)} kHz`, channels: decoded.numberOfChannels === 1 ? "Mono" : `${decoded.numberOfChannels} channels` });
        const samples = decoded.getChannelData(0); const bars = 96; const peaks: number[] = [];
        for (let b = 0; b < bars; b++) { const from = Math.floor(b * samples.length / bars); const to = Math.max(from + 1, Math.floor((b + 1) * samples.length / bars)); let peak = 0; for (let i = from; i < Math.min(to, samples.length); i++) peak = Math.max(peak, Math.abs(samples[i])); peaks.push(Math.max(0.035, peak)); }
        setWaveform(peaks);
      } finally { await ctx.close().catch(() => undefined); }
    } catch (e) {
      if (sequence === sourceLoadSequenceRef.current) setMetaError(e instanceof Error ? e.message : "Could not inspect this file in the browser.");
    }
  }, [sessionId]);
  const toolUrl = (slug: string) => {
    const base = `/tools/audio/${slug}`;
    return sessionId && file && AUDIO_FILE_HANDOFF_SLUGS.has(slug) ? `${base}?audioSessionId=${encodeURIComponent(sessionId)}` : base;
  };
  const onPickFileRef = useRef(onPickFile);
  onPickFileRef.current = onPickFile;
  useEffect(() => {
    if (typeof window === "undefined") return;
    const id = new URLSearchParams(window.location.search).get("audioSessionId");
    if (!id) return;
    let active = true;
    const initialSequence = sourceLoadSequenceRef.current;
    void loadAudioSessionFile(id).then(async (savedFile) => {
      if (!active || initialSequence !== sourceLoadSequenceRef.current) return;
      if (savedFile) await onPickFileRef.current(savedFile, id);
      else setPersistenceNotice("The previous local audio session is unavailable or expired. Import the file again to continue.");
    }).catch(() => {
      if (active && initialSequence === sourceLoadSequenceRef.current) setPersistenceNotice("Could not restore the local audio session. Import the file again to continue.");
    });
    return () => { active = false; };
  }, []);
  const isPlatform = studio === "platform";
  if (studio === "convert") return <AudioConvertWorkspace initialFile={file ?? undefined} />;
  if (studio === "audio-convert-studio") return <AudioConvertWorkspace initialFile={file ?? undefined} />;
  return <section className="overflow-hidden rounded-2xl border border-border bg-bg">
    <div className={`relative overflow-hidden border-b border-border bg-gradient-to-br ${w.accent} px-5 py-6 sm:px-7 sm:py-8`}>
      <div className="absolute right-4 top-3 opacity-[0.07] sm:right-8 sm:top-5"><Icon size={132} strokeWidth={1}/></div>
      <div className="relative flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl"><div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-muted"><span className="h-2 w-2 rounded-full bg-accent"/>{w.eyebrow}</div><h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">{w.title}</h2><p className="mt-2 max-w-xl text-sm text-muted sm:text-base">{w.subtitle}</p></div>
        <div className="flex flex-wrap gap-2"><a href={toolUrl("music-live-video-studio")} className="inline-flex min-h-10 items-center gap-2 rounded-full border border-accent/40 bg-accent-soft/60 px-4 text-sm font-medium transition hover:bg-accent-soft"><Music2 size={16}/> Live Video Studio <ArrowRight size={15}/></a><a href={toolUrl("music-studio")} className="inline-flex min-h-10 items-center gap-2 rounded-full border border-border bg-bg/80 px-4 text-sm font-medium transition hover:bg-surface-2"><Music2 size={16}/> Music Studio <ArrowRight size={15}/></a></div>
      </div>
      <div className="relative mt-6 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        <div className="rounded-xl border border-border/70 bg-bg/75 px-3 py-2"><span className="block text-[11px] uppercase tracking-wide text-muted">Processing</span><strong className="text-sm">{studio === "transcribe" ? "Configured service" : studio === "convert" ? "Local + server" : "Browser-first"}</strong></div>
        <div className="rounded-xl border border-border/70 bg-bg/75 px-3 py-2"><span className="block text-[11px] uppercase tracking-wide text-muted">Workspace</span><strong className="text-sm">{studio === "edit" ? "Non-destructive source" : studio === "analyze" ? "Inspect before export" : studio === "platform" ? "Delivery references" : "Ready for a file"}</strong></div>
      </div>
    </div>
    <div className="grid gap-5 p-4 sm:p-6 lg:grid-cols-[minmax(0,1fr)_280px]">
      <div className="min-w-0 space-y-5">
        {isPlatform ? <div className="rounded-xl border border-border bg-surface-2/50 p-4"><div className="mb-3 flex items-center justify-between gap-2"><h3 className="font-semibold">Destination</h3><span className="text-xs text-muted">Delivery reference</span></div><div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{[["Podcast","podcast"],["Spotify","spotify"],["Apple Music","apple-music"],["YouTube","youtube"],["Instagram","instagram"],["TikTok","tiktok"],["Twitch","twitch"],["Discord","discord"]].map(([label,value])=><button key={value} type="button" aria-pressed={platform===value} onClick={()=>setPlatform(value)} className={`min-h-11 rounded-lg border px-3 py-2 text-left text-sm transition ${platform===value?"border-accent bg-accent-soft font-semibold":"border-border bg-bg hover:bg-surface-2"}`}>{label}</button>)}</div><div className="mt-4 grid gap-2 sm:grid-cols-2">{[["Format",preset.format],["Sample rate",preset.sample],["Loudness",preset.loudness],["Bitrate",preset.bitrate]].map(([label,value])=><div key={label} className="rounded-lg border border-border bg-bg p-3"><div className="text-xs text-muted">{label}</div><div className="mt-1 text-sm font-medium">{value}</div></div>)}</div><p className="mt-3 text-xs text-muted">{preset.note} Guidance only — not a platform acceptance guarantee.</p></div> : <div className="rounded-xl border border-dashed border-border bg-surface-2/40 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-semibold">Session source</h3><p className="mt-1 text-xs text-muted">Import once, then carry the same local source into supported tools without selecting it again.</p></div><button type="button" onClick={()=>pickerRef.current?.click()} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-fg transition hover:opacity-90"><Upload size={16}/> Import audio</button></div>
          <input ref={pickerRef} className="sr-only" type="file" accept="audio/*,.wav,.mp3,.m4a,.ogg,.webm,.flac" onChange={e=>{const picked=e.target.files?.[0]; if(picked) void onPickFile(picked); e.currentTarget.value="";}}/>
          {!file ? <button type="button" onClick={()=>pickerRef.current?.click()} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();void onPickFile(e.dataTransfer.files?.[0]);}} className="mt-4 flex min-h-28 w-full flex-col items-center justify-center rounded-xl border border-border bg-bg px-4 py-5 text-center transition hover:border-accent/60 hover:bg-surface-2"><FileAudio size={27} className="mb-2 text-muted"/><span className="text-sm font-medium">Drop an audio file here or browse</span><span className="mt-1 text-xs text-muted">MP3 · WAV · M4A · OGG · FLAC (browser-supported formats)</span></button> : <div className="mt-4 rounded-xl border border-border bg-bg p-3"><div className="flex min-w-0 items-center gap-3"><div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent"><AudioLines size={22}/></div><div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold">{file.name}</div><div className="mt-1 text-xs text-muted">{fileMeta ? `${fileMeta.duration} · ${fileMeta.rate} · ${fileMeta.channels} · ${(file.size/1048576).toFixed(2)} MB` : metaError || "Reading audio metadata…"}</div></div><button type="button" onClick={()=>void onPickFile(undefined)} className="rounded-md border border-border px-3 py-2 text-xs hover:bg-surface-2">Clear</button></div>{waveform.length ? <div className="mt-4 rounded-xl border border-slate-700/50 bg-slate-950 px-2 py-3" aria-label="Audio waveform preview"><div className="flex h-16 items-center gap-[2px] overflow-hidden">{waveform.map((peak,index)=><span key={index} className="min-w-0 flex-1 rounded-full bg-cyan-300/80" style={{height:`${Math.max(7,peak*100)}%`}}/>)}</div><div className="mt-2 flex justify-between text-[10px] text-slate-400"><span>0:00</span><span>Waveform preview</span><span>{fileMeta?.duration ?? "—"}</span></div></div> : null}{audioUrl ? <audio className="dark:[color-scheme:dark] mt-3 w-full" controls preload="metadata" src={audioUrl}/> : null}<p className="mt-2 text-[11px] text-muted">{persistenceNotice || "Select a supported workflow to hand this source to its tool."} {sessionId ? "Tools restore it from local browser storage; server tools upload only when you explicitly start conversion." : "If local storage is unavailable, the destination tool will ask you to select the file again."}</p></div>}
        </div>}
        <div className="flex items-center justify-between gap-3"><div><h3 className="text-lg font-semibold">{isPlatform ? "Recommended actions" : "Choose a workflow"}</h3><p className="mt-1 text-xs text-muted">Open a focused tool with its own controls and export action.</p></div><span className="rounded-full border border-border px-3 py-1 text-xs text-muted">{w.actions.length} tools</span></div>
        <div className="grid gap-3 sm:grid-cols-2">{w.actions.map((action)=>{const ActionIcon=action.icon;return <a key={action.slug+action.title} href={toolUrl(action.slug)} className="group flex min-h-[112px] gap-3 rounded-xl border border-border bg-bg p-4 transition hover:-translate-y-0.5 hover:border-accent/50 hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-fg transition group-hover:bg-accent-soft group-hover:text-accent"><ActionIcon size={21}/></span><span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-2"><strong className="text-sm">{action.title}</strong>{action.badge?<span className="rounded-full border border-border px-2 py-0.5 text-[9px] font-bold tracking-wide text-muted">{action.badge}</span>:null}</span><span className="mt-1 block text-xs leading-relaxed text-muted">{action.detail}</span><span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-accent">Open tool <ArrowRight size={13} className="transition group-hover:translate-x-0.5"/></span></span></a>})}</div>
      </div>
      <aside className="space-y-4">
        <div className="rounded-xl border border-border p-4"><div className="flex items-center gap-2"><Sparkles size={17} className="text-accent"/><h3 className="font-semibold">Studio shortcuts</h3></div><div className="mt-3 space-y-2">{STUDIO_LINKS.filter(x=>!x.href.endsWith(`audio-${studio}-studio`)).map(item=><a key={item.href} href={sessionId && file ? `${item.href}?audioSessionId=${encodeURIComponent(sessionId)}` : item.href} className="flex min-h-10 items-center justify-between gap-2 rounded-lg px-2 text-sm transition hover:bg-surface-2"><span>{item.title.replace(" Studio","")}</span><ArrowRight size={14} className="text-muted"/></a>)}</div></div>
        <div className="rounded-xl border border-border bg-surface-2/50 p-4"><div className="flex items-center gap-2"><Zap size={17}/><h3 className="font-semibold">Session notes</h3></div>{studio === "transcribe" ? <p className="mt-2 text-xs leading-relaxed text-muted">Transcription uploads audio to the configured media endpoint. If the service is unavailable, the tool reports setup or connection status.</p> : studio === "platform" ? <p className="mt-2 text-xs leading-relaxed text-muted">Delivery requirements change by distributor, asset type and workflow. Verify official specifications before final export.</p> : studio === "analyze" ? <p className="mt-2 text-xs leading-relaxed text-muted">Peak and RMS are measured from decoded samples. The loudness tool is an estimate, not BS.1770/EBU R128 certification.</p> : studio === "import" ? <p className="mt-2 text-xs leading-relaxed text-muted">Use audio you own or have permission to process. enV does not download DRM-protected streaming tracks.</p> : <p className="mt-2 text-xs leading-relaxed text-muted">Local tools process supported audio in your browser. Server conversion is labeled before upload. Export creates a separate output file.</p>}</div>
      </aside>
    </div>
  </section>;
}

function waveformPeaks(buffer: AudioBuffer | null, bars = 96): number[] {
  if (!buffer || !buffer.length) return [];
  const channel = buffer.getChannelData(0);
  const peaks: number[] = [];
  const bucket = Math.max(1, Math.floor(channel.length / bars));
  for (let start = 0; start < channel.length; start += bucket) {
    let peak = 0;
    for (let index = start; index < Math.min(channel.length, start + bucket); index++) peak = Math.max(peak, Math.abs(channel[index]));
    peaks.push(peak);
  }
  const max = Math.max(...peaks, 1e-6);
  return peaks.map((peak) => peak / max);
}

function trackTone(name: string): { border: string; fill: string; text: string } {
  const value = name.toLowerCase();
  if (value.includes("vocal")) return { border: "border-emerald-400/60", fill: "bg-emerald-400/20", text: "text-emerald-200" };
  if (value.includes("drum")) return { border: "border-amber-400/60", fill: "bg-amber-400/20", text: "text-amber-200" };
  if (value.includes("bass")) return { border: "border-violet-400/60", fill: "bg-violet-400/20", text: "text-violet-200" };
  if (value.includes("instrument")) return { border: "border-cyan-400/60", fill: "bg-cyan-400/20", text: "text-cyan-200" };
  return { border: "border-sky-400/60", fill: "bg-sky-400/20", text: "text-sky-200" };
}

export function AudioMusicStudio({ mode = "separate" }: { mode?: string }) {
  const normalizedMode: StudioMode = mode.includes("audio-edit") ? "edit" : mode.includes("music-studio") && !mode.includes("separator") && !mode.includes("mixer") ? "arrangement" : mode.includes("practice") ? (mode.includes("pads") ? "pads" : "practice") : mode.includes("duet") ? "duet" : mode.includes("karaoke") ? "karaoke" : mode.includes("stem-mixer") || mode.includes("mixer") ? "mixer" : "separate";
  const [activeMode, setActiveMode] = useState<StudioMode>(normalizedMode);
  const [file, setFile] = useState<File | null>(null);
  const [isFileDragOver, setIsFileDragOver] = useState(false);
  const [handoffSessionId, setHandoffSessionId] = useState<string | null>(null);
  const handoffSessionIdRef = useRef<string | null>(null);
  const updateHandoffSessionId = (id: string | null) => { handoffSessionIdRef.current = id; setHandoffSessionId(id); };
  const [liveMixerPlaying, setLiveMixerPlaying] = useState(false);
  const [separationMode, setSeparationMode] = useState<"2" | "4">("4");
  const [sourceBuffer, setSourceBuffer] = useState<AudioBuffer | null>(null);
  const [sourceUrl, setSourceUrl] = useState("");
  const [mixUrl, setMixUrl] = useState("");
  const sourceUrlRef = useRef("");
  const mixUrlRef = useRef("");
  const [tracks, setTracks] = useState<StemTrack[]>([]);
  const [masterVolume, setMasterVolume] = useState(100);
  const [abOriginal, setAbOriginal] = useState(true);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loopEnabled, setLoopEnabled] = useState(false);
  const [loopStart, setLoopStart] = useState("10");
  const [loopEnd, setLoopEnd] = useState("20");
  const ignorePauseRef = useRef(false);
  const [tempo, setTempo] = useState(1);
  const [pitch, setPitch] = useState(0);
  const [countInBars, setCountInBars] = useState("1");
  const [metronomeBpm, setMetronomeBpm] = useState(120);
  const [metronomeOn, setMetronomeOn] = useState(false);
  const [lyrics, setLyrics] = useState("");
  const [takes, setTakes] = useState<VocalTake[]>([]);
  const [recording, setRecording] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [duetPresetId, setDuetPresetId] = useState<VocalPresetId>("pop");
  const [duetMonitorMic, setDuetMonitorMic] = useState(false);
  const [duetChain, setDuetChain] = useState<VoiceChainConfig>(() => normalizeVoiceChainConfig(DEFAULT_VOICE_CHAIN_CONFIG));
  const [duetStudioPresetId, setDuetStudioPresetId] = useState("");
  const [duetSound, setDuetSound] = useState<VocalProcessingOptions | undefined>(undefined);
  const [duetMeters, setDuetMeters] = useState<VoiceChainMeters | null>(null);
  const duetChainRef = useRef<VoiceChain | null>(null);
  const [analysis, setAnalysis] = useState<TrackAnalysis | null>(null);
  const [analysisProgress, setAnalysisProgress] = useState<number | null>(null);
  const analysisRunRef = useRef(0);
  const [sheet, setSheet] = useState<StudioSheet | null>(null);
  const closeSheet = useCallback(() => setSheet(null), []);
  const [selectedTrackId, setSelectedTrackId] = useState("original");
  const [timelineZoom, setTimelineZoom] = useState(1);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [projectName, setProjectName] = useState("Untitled project");
  const [autosaveStatus, setAutosaveStatus] = useState<AutosaveStatus>("idle");
  const [autosaveError, setAutosaveError] = useState<string | null>(null);
  const [recoveredName, setRecoveredName] = useState<string | null>(null);
  const [pattern, setPattern] = useState<StepPattern>(() => defaultPattern());
  const [exportBitDepth, setExportBitDepth] = useState<16 | 24>(24);
  const [exportSampleRate, setExportSampleRate] = useState(0); // 0 = source rate
  const [latencyOffsetMs, setLatencyOffsetMs] = useState(0);
  const [mixLoudness, setMixLoudness] = useState<string>("");
  const [arrangementPlaying, setArrangementPlaying] = useState(false);
  const pendingTrackSettingsRef = useRef<TrackSettings[]>([]);
  const projectRestoredRef = useRef(false);
  const arrangementPlaybackRef = useRef<{ context: AudioContext; sources: AudioBufferSourceNode[] } | null>(null);
  const currentSrcRef = useRef("");
  const buildProjectRef = useRef<() => MusicProject>(() => createProject({}));
  const { signals: deviceSignals, profile: deviceProfile, quality: monitorQuality } = useDeviceProfile();
  const [playheadSeconds, setPlayheadSeconds] = useState(0);
  const [trackHistory, setTrackHistory] = useState<StemTrack[][]>([]);
  const [trackFuture, setTrackFuture] = useState<StemTrack[][]>([]);
  const [activePad, setActivePad] = useState<number | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const cancelRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recorderStreamRef = useRef<MediaStream | null>(null);
  const recordingContextRef = useRef<AudioContext | null>(null);
  const stopRecordingEffectsRef = useRef<(() => void) | null>(null);
  const meterFrameRef = useRef<number | null>(null);
  const takeStartRef = useRef(0);
  const takesRef = useRef<VocalTake[]>([]);
  const sourceKeyRef = useRef("");
  const recordingSourceKeyRef = useRef("");
  const fileLoadSequenceRef = useRef(0);
  const chooseFileRef = useRef<(selected: File | undefined, existingSessionId?: string) => Promise<void>>(async () => undefined);
  const liveMixerRef = useRef<LiveMixerState | null>(null);
  const padSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const addTrackRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => { takesRef.current = takes; }, [takes]);
  useEffect(() => {
    const live = liveMixerRef.current;
    if (!live) return;
    const list: MixerTrackLike[] = tracks.length ? live.trackIds.map((id) => tracks.find((track) => track.id === id) ?? { volume: 0, muted: true, solo: false }) : [{ volume: 100, muted: false, solo: false }];
    // Speed and key are separate controls here: the stretch player changes one without touching the other.
    live.player.setGains(mixerGains(list), masterVolume / 100);
    live.player.setParams({ tempo, semitones: pitch });
  }, [tracks, masterVolume, tempo, pitch]);
  useEffect(() => { prefetchStretchWorklet(); }, []);
  useEffect(() => {
    if (!liveMixerPlaying) return;
    const timer = window.setInterval(() => {
      const live = liveMixerRef.current, audio = audioRef.current;
      if (live && audio && audio.paused) audio.currentTime = live.player.getPosition();
    }, 250);
    return () => window.clearInterval(timer);
  }, [liveMixerPlaying]);
  useEffect(() => { sourceUrlRef.current = sourceUrl; mixUrlRef.current = mixUrl; }, [sourceUrl, mixUrl]);
  useEffect(() => {
    const audio = audioRef.current;
    if (audio) {
      // The browser's own speed control keeps the key. Key shifts are played by the pitch-safe live mixer;
      // pressing play here while a key shift is set hands over to it (see handleNativePlay).
      const media = audio as HTMLAudioElement & { webkitPreservesPitch?: boolean; mozPreservesPitch?: boolean };
      audio.playbackRate = Math.max(0.25, Math.min(2, tempo));
      audio.preservesPitch = true;
      media.webkitPreservesPitch = true; media.mozPreservesPitch = true;
    }
  }, [tempo, abOriginal, mixUrl]);
  useEffect(() => () => {
    abortRef.current?.abort();
    if (meterFrameRef.current !== null) cancelAnimationFrame(meterFrameRef.current);
    recorderStreamRef.current?.getTracks().forEach((track) => track.stop());
    stopRecordingEffectsRef.current?.(); stopRecordingEffectsRef.current = null;
    const recordingContext = recordingContextRef.current; recordingContextRef.current = null;
    if (recordingContext) void recordingContext.close().catch(() => undefined);
    if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current);
    if (mixUrlRef.current) URL.revokeObjectURL(mixUrlRef.current);
    for (const take of takesRef.current) URL.revokeObjectURL(take.url);
    const arrangement = arrangementPlaybackRef.current; arrangementPlaybackRef.current = null;
    if (arrangement) { for (const source of arrangement.sources) { try { source.stop(); } catch { /* ended */ } } void arrangement.context.close().catch(() => undefined); }
    const live = liveMixerRef.current;
    liveMixerRef.current = null;
    if (live) { live.player.dispose(); void live.context.close().catch(() => undefined); }
  }, []);
  useEffect(() => {
    if (!metronomeOn) return;
    const Ctx = contextConstructor(); if (!Ctx) return;
    const context = new Ctx();
    let nextAt = context.currentTime + 0.05;
    let beatInBar = 0;
    const beatDuration = 60 / Math.max(40, Math.min(240, metronomeBpm));
    const schedule = () => {
      const isPlaying = Boolean((audioRef.current && !audioRef.current.paused) || liveMixerRef.current);
      if (!isPlaying) { nextAt = context.currentTime + 0.05; beatInBar = 0; return; }
      while (nextAt < context.currentTime + 0.12) {
        const oscillator = context.createOscillator(), gain = context.createGain();
        const accented = beatInBar === 0;
        oscillator.type = "sine"; oscillator.frequency.setValueAtTime(accented ? 1400 : 950, nextAt);
        gain.gain.setValueAtTime(0.0001, nextAt); gain.gain.exponentialRampToValueAtTime(accented ? 0.16 : 0.1, nextAt + 0.004); gain.gain.exponentialRampToValueAtTime(0.0001, nextAt + 0.035);
        oscillator.connect(gain).connect(context.destination); oscillator.start(nextAt); oscillator.stop(nextAt + 0.04);
        beatInBar = (beatInBar + 1) % 4;
        nextAt += beatDuration;
      }
    };
    const timer = window.setInterval(schedule, 25); schedule();
    return () => { window.clearInterval(timer); void context.close().catch(() => undefined); };
  }, [metronomeOn, metronomeBpm]);

  useEffect(() => { stopArrangementPlayback(); }, [activeMode]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) return;
      if (event.code === "Space") {
        event.preventDefault();
        const audio = audioRef.current;
        if (arrangementPlaybackRef.current) stopArrangementPlayback();
        else if (audio && currentSrcRef.current) { if (audio.paused) void audio.play(); else audio.pause(); }
      } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) redoTrackMix(); else undoTrackMix();
      } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void musicProjectStore().store.save(buildProjectRef.current())
          .then((project) => setStatus(`Saved “${project.name}” locally (Ctrl/Cmd+S).`))
          .catch((cause) => setError(cause instanceof Error ? cause.message : "Project save failed."));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const buildProject = useCallback((): MusicProject => createProject({
    ...(projectId ? { id: projectId } : {}),
    name: projectName.trim() || "Untitled project",
    sourceName: file?.name ?? null,
    sourceDurationSeconds: sourceBuffer?.duration ?? null,
    tempo, pitchSemitones: pitch, masterVolume,
    loop: { enabled: loopEnabled, startSeconds: Number(loopStart) || 0, endSeconds: Number(loopEnd) || 0 },
    metronomeBpm, lyrics, separationMode,
    tracks: tracks.map(trackSettings),
    synthPattern: pattern as unknown,
  }), [projectId, projectName, file, sourceBuffer, tempo, pitch, masterVolume, loopEnabled, loopStart, loopEnd, metronomeBpm, lyrics, separationMode, tracks, pattern]);

  useEffect(() => { buildProjectRef.current = buildProject; }, [buildProject]);
  const applyProject = useCallback((project: MusicProject) => {
    setProjectId(project.id); setProjectName(project.name);
    setTempo(project.tempo); setPitch(project.pitchSemitones); setMasterVolume(project.masterVolume);
    setLoopEnabled(project.loop.enabled); setLoopStart(String(project.loop.startSeconds)); setLoopEnd(String(project.loop.endSeconds));
    setMetronomeBpm(project.metronomeBpm); setLyrics(project.lyrics); setSeparationMode(project.separationMode);
    setPattern(patternFromProject(project.synthPattern));
    pendingTrackSettingsRef.current = project.tracks;
    // Apply mixer/edit settings to any tracks already loaded (matched by id, then name).
    setTracks((current) => current.map((track) => {
      const saved = project.tracks.find((entry) => entry.id === track.id) ?? project.tracks.find((entry) => entry.name === track.name);
      if (!saved) return track;
      const clip = saved.clips[0];
      return { ...track, volume: saved.volume, muted: saved.muted, solo: saved.solo, pan: saved.pan, eqLowDb: saved.eqLowDb, eqMidDb: saved.eqMidDb, eqHighDb: saved.eqHighDb, clip: clip ? { startSeconds: clip.startSeconds, offsetSeconds: clip.offsetSeconds, durationSeconds: clip.durationSeconds, fadeInSeconds: clip.fadeInSeconds, fadeOutSeconds: clip.fadeOutSeconds, gainDb: clip.gainDb } : track.clip };
    }));
    setStatus(`Opened project “${project.name}”. Settings, mixer, edits and sequencer pattern restored locally${project.sourceName ? `; re-import “${project.sourceName}” if its audio is not loaded` : ""}.`);
  }, []);

  // Crash/refresh recovery: restore the autosave once on mount.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const autosave = await musicProjectStore().store.loadAutosave();
        if (!cancelled && autosave) { applyProject(autosave); setRecoveredName(autosave.name); }
      } catch { /* recovery is best-effort; a fresh session still works */ }
      finally { projectRestoredRef.current = true; }
    })();
    return () => { cancelled = true; };
  }, [applyProject]);

  // Debounced autosave of project settings (not audio buffers) after restore.
  const autosaverRef = useRef<ReturnType<typeof createDebouncedAutosaver> | null>(null);
  useEffect(() => {
    if (!projectRestoredRef.current) return;
    if (!autosaverRef.current) {
      autosaverRef.current = createDebouncedAutosaver(musicProjectStore().store, 1200, (status, err) => {
        setAutosaveStatus(status); setAutosaveError(err ? err.message : null);
      });
    }
    autosaverRef.current.schedule(buildProject());
  }, [buildProject]);
  useEffect(() => () => { autosaverRef.current?.cancel(); }, []);

  // When stems/tracks (re)appear, re-apply restored mixer/edit settings once per track.
  useEffect(() => {
    const pending = pendingTrackSettingsRef.current;
    if (!pending.length || !tracks.length) return;
    let changed = false;
    const next = tracks.map((track) => {
      const saved = pending.find((entry) => entry.id === track.id) ?? pending.find((entry) => entry.name === track.name);
      if (!saved || (track.pan !== undefined && track.clip)) return track;
      changed = true;
      const clip = saved.clips[0];
      return { ...track, volume: saved.volume, muted: saved.muted, solo: saved.solo, pan: saved.pan, eqLowDb: saved.eqLowDb, eqMidDb: saved.eqMidDb, eqHighDb: saved.eqHighDb, clip: clip ? { startSeconds: clip.startSeconds, offsetSeconds: clip.offsetSeconds, durationSeconds: clip.durationSeconds, fadeInSeconds: clip.fadeInSeconds, fadeOutSeconds: clip.fadeOutSeconds, gainDb: clip.gainDb } : track.clip };
    });
    if (changed) setTracks(next);
  }, [tracks]);

  function stopArrangementPlayback() {
    const live = arrangementPlaybackRef.current;
    arrangementPlaybackRef.current = null;
    if (live) {
      for (const source of live.sources) { try { source.stop(); } catch { /* already ended */ } }
      void live.context.close().catch(() => undefined);
    }
    setArrangementPlaying(false);
  }

  /** Real arrangement playback: clips at their timeline offsets with fades, pan and EQ. */
  async function playArrangement() {
    const list = tracks.length ? tracks : sourceBuffer ? [{ id: "original", name: "Original source", buffer: sourceBuffer, volume: 100, muted: false, solo: false }] : [];
    if (!list.length) { setError("Import audio or render the sequencer pattern before playing the arrangement."); return; }
    stopArrangementPlayback(); stopLiveMixer(false);
    const Ctx = contextConstructor();
    if (!Ctx) { setError("This browser does not support Web Audio playback."); return; }
    const context = new Ctx({ latencyHint: profileSettings(deviceProfile).latencyHint });
    try {
      await context.resume();
      const master = context.createGain(); master.gain.value = masterVolume / 100;
      const limiter = context.createDynamicsCompressor();
      limiter.threshold.value = -1; limiter.ratio.value = 20; limiter.attack.value = 0.002; limiter.release.value = 0.2;
      master.connect(limiter).connect(context.destination);
      const anySolo = list.some((track) => track.solo);
      const sources: AudioBufferSourceNode[] = [];
      const startAt = context.currentTime + 0.06;
      let endAt = startAt;
      for (const track of list) {
        if (track.muted || (anySolo && !track.solo)) continue;
        const clip = trackClip(track);
        const source = context.createBufferSource(); source.buffer = track.buffer;
        const gain = context.createGain();
        const peak = (track.volume / 100) * dbToGain(clip.gainDb);
        const t0 = startAt + clip.startSeconds;
        gain.gain.setValueAtTime(clip.fadeInSeconds > 0 ? 0.0001 : peak, t0);
        if (clip.fadeInSeconds > 0) gain.gain.linearRampToValueAtTime(peak, t0 + clip.fadeInSeconds);
        if (clip.fadeOutSeconds > 0) {
          gain.gain.setValueAtTime(peak, Math.max(t0, t0 + clip.durationSeconds - clip.fadeOutSeconds));
          gain.gain.linearRampToValueAtTime(0.0001, t0 + clip.durationSeconds);
        }
        let node: AudioNode = source.connect(gain);
        for (const band of eqBandParams({ lowDb: track.eqLowDb ?? 0, midDb: track.eqMidDb ?? 0, highDb: track.eqHighDb ?? 0 })) {
          if (band.gainDb === 0) continue;
          const filter = context.createBiquadFilter(); filter.type = band.type; filter.frequency.value = band.frequency; filter.Q.value = band.Q; filter.gain.value = band.gainDb;
          node = node.connect(filter);
        }
        if (typeof context.createStereoPanner === "function" && (track.pan ?? 0) !== 0) {
          const panner = context.createStereoPanner(); panner.pan.value = Math.max(-1, Math.min(1, track.pan ?? 0));
          node = node.connect(panner);
        }
        node.connect(master);
        source.start(t0, clip.offsetSeconds, clip.durationSeconds);
        sources.push(source);
        endAt = Math.max(endAt, t0 + clip.durationSeconds);
      }
      arrangementPlaybackRef.current = { context, sources };
      setArrangementPlaying(true);
      setStatus("Playing arrangement with clip offsets, fades, pan and EQ. Monitoring quality adapts to this device; exports always render at full quality.");
      const timer = window.setTimeout(() => { if (arrangementPlaybackRef.current?.context === context) stopArrangementPlayback(); }, Math.max(100, (endAt - context.currentTime) * 1000 + 200));
      void timer;
    } catch (cause) {
      await context.close().catch(() => undefined);
      setError(cause instanceof Error ? cause.message : "Could not start arrangement playback.");
    }
  }

  async function renderPatternTrack(channels: { left: Float32Array; right: Float32Array }, sampleRate: number, name: string) {
    const Ctx = contextConstructor();
    if (!Ctx) throw new Error("Web Audio is unavailable to create the pattern track.");
    const context = new Ctx();
    try {
      const buffer = context.createBuffer(2, channels.left.length, sampleRate);
      buffer.copyToChannel(channels.left as Float32Array<ArrayBuffer>, 0);
      buffer.copyToChannel(channels.right as Float32Array<ArrayBuffer>, 1);
      setTracks((current) => [...current, { id: makeId(), name, buffer, volume: 100, muted: false, solo: false, pan: 0 }]);
      setSelectedTrackId(name);
    } finally { await context.close().catch(() => undefined); }
  }

  async function chooseFile(selected: File | undefined, existingSessionId?: string) {
    if (!selected) return;
    if (recording) { setError("Stop the current vocal take before changing the source file."); return; }
    const loadSequence = ++fileLoadSequenceRef.current;
    cancelRef.current = true; abortRef.current?.abort(); stopLiveMixer(false);
    setError(null); setStatus("Decoding audio locally…"); setFile(null); setSourceBuffer(null); setTracks([]); resetAnalysis(); setAbOriginal(true);
    for (const take of takesRef.current) URL.revokeObjectURL(take.url);
    takesRef.current = []; setTakes([]);
    if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current);
    if (mixUrlRef.current) URL.revokeObjectURL(mixUrlRef.current);
    sourceUrlRef.current = ""; mixUrlRef.current = ""; sourceKeyRef.current = ""; setSourceUrl(""); setMixUrl("");
    try {
      const buffer = await decodeAudio(selected);
      if (loadSequence !== fileLoadSequenceRef.current) return;
      if (buffer.duration < 0.05) throw new Error("The selected audio is too short to process.");
      let handoffNote = "";
      if (existingSessionId) {
        updateHandoffSessionId(existingSessionId);
        handoffNote = " · Source is available through a short-lived local handoff";
      } else {
        const previousHandoffId = handoffSessionIdRef.current;
        try {
          if (previousHandoffId) {
            await deleteAudioSession(previousHandoffId).catch(() => undefined);
            if (loadSequence !== fileLoadSequenceRef.current) return;
          }
          updateHandoffSessionId(null);
          updateAudioSessionQuery(null);
          const saved = await saveAudioSessionFile(selected);
          if (loadSequence !== fileLoadSequenceRef.current) { void deleteAudioSession(saved.id).catch(() => undefined); return; }
          updateHandoffSessionId(saved.id);
          updateAudioSessionQuery(saved.id);
          handoffNote = " · Source saved locally for up to 7 days for cross-mode handoff; browser storage may be cleared or evicted";
        } catch (cause) {
          if (loadSequence !== fileLoadSequenceRef.current) return;
          handoffNote = ` · Cross-mode handoff unavailable: ${cause instanceof Error ? cause.message : "local browser storage unavailable"}`;
        }
      }
      if (loadSequence !== fileLoadSequenceRef.current) return;
      const url = URL.createObjectURL(selected);
      const sourceKey = musicSourceKey(selected);
      sourceKeyRef.current = sourceKey;
      setFile(selected); setSourceBuffer(buffer); setSourceUrl(url); sourceUrlRef.current = url;
      let baseStatus = `Ready · ${buffer.duration.toFixed(2)} seconds · ${buffer.sampleRate.toLocaleString()} Hz · ${buffer.numberOfChannels} channel(s)${handoffNote}`;
      try {
        const stored = await listStoredMusicTakes(sourceKey);
        if (loadSequence !== fileLoadSequenceRef.current) { URL.revokeObjectURL(url); return; }
        const restored: VocalTake[] = stored.map((take) => ({ ...take, url: URL.createObjectURL(take.blob), savedLocally: true }));
        takesRef.current = restored; setTakes(restored);
        if (restored.length) baseStatus += ` · Restored ${restored.length} locally saved vocal take(s)`;
        else baseStatus += " · Takes you record can be saved in this browser for this source file";
      } catch {
        if (loadSequence === fileLoadSequenceRef.current) baseStatus += " · Persistent browser storage unavailable; takes will remain only in this open session";
      }
      if (loadSequence === fileLoadSequenceRef.current) setStatus(baseStatus);
    } catch (cause) { if (loadSequence === fileLoadSequenceRef.current) { setFile(null); setSourceBuffer(null); setSourceUrl(""); sourceUrlRef.current = ""; setStatus(""); setError(cause instanceof Error ? cause.message : "Could not decode this audio file in the current browser."); } }
  }

  chooseFileRef.current = chooseFile;

  useEffect(() => {
    const sessionId = new URLSearchParams(window.location.search).get("audioSessionId");
    if (!sessionId) return;
    updateHandoffSessionId(sessionId);
    const initialSequence = fileLoadSequenceRef.current;
    let active = true;
    void loadAudioSessionFile(sessionId).then(async (restored) => {
      if (!active || initialSequence !== fileLoadSequenceRef.current) return;
      if (!restored) { setError("The linked local audio session is unavailable or expired. Import the source file again."); return; }
      await chooseFileRef.current(restored, sessionId);
      if (active) setStatus((current) => current.startsWith("Ready") ? `${current} · Restored from Audio Studio local handoff` : current);
    }).catch((cause) => {
      if (active && initialSequence === fileLoadSequenceRef.current) setError(cause instanceof Error ? `Could not restore the Audio Studio source: ${cause.message}` : "Could not restore the Audio Studio source.");
    });
    return () => { active = false; };
  }, []);

  async function loadDemoTrack() {
    const Ctx = contextConstructor();
    if (!Ctx) { setError("This browser does not support Web Audio."); return; }
    const context = new Ctx();
    try {
      const sampleRate = 44100, bpm = 100, beatSeconds = 60 / bpm, duration = beatSeconds * 16;
      const buffer = context.createBuffer(2, Math.ceil(sampleRate * duration), sampleRate);
      const notes = [55, 65.41, 73.42, 65.41];
      for (let channel = 0; channel < 2; channel++) {
        const data = buffer.getChannelData(channel);
        for (let i = 0; i < data.length; i++) {
          const t = i / sampleRate, beat = Math.floor(t / beatSeconds), beatPhase = t % beatSeconds;
          const root = notes[Math.floor(beat / 4) % notes.length];
          let sample = 0.055 * Math.sin(2 * Math.PI * root * t) + 0.022 * Math.sin(2 * Math.PI * root * 2 * t);
          if (beatPhase < 0.16) sample += 0.26 * Math.sin(2 * Math.PI * (82 - 42 * (beatPhase / 0.16)) * beatPhase) * Math.exp(-beatPhase * 18);
          if ((beat % 4 === 1 || beat % 4 === 3) && beatPhase < 0.11) sample += 0.11 * Math.sin(2 * Math.PI * 185 * beatPhase) * Math.exp(-beatPhase * 25);
          const hatPhase = t % (beatSeconds / 2);
          if (hatPhase < 0.025) sample += 0.028 * Math.sin(2 * Math.PI * (5000 + 900 * Math.sin(i * 0.17)) * hatPhase) * Math.exp(-hatPhase * 100);
          data[i] = Math.max(-0.8, Math.min(0.8, sample));
        }
      }
      const file = new File([audioBufferToWav(buffer)], "enV-synthesized-demo-track.wav", { type: "audio/wav" });
      await context.close().catch(() => undefined);
      await chooseFile(file);
      setStatus("Synthesized demo groove loaded locally. Try practice loops, mixing and export; this is not a stem-separation quality benchmark.");
    } catch (cause) { await context.close().catch(() => undefined); setError(cause instanceof Error ? cause.message : "Could not create the demo track."); }
  }

  async function runSeparation() {
    if (!sourceBuffer) { setError("Choose an audio file first."); return; }
    cancelRef.current = false; const controller = new AbortController(); abortRef.current = controller;
    stopLiveMixer();
    setWorking(true); setError(null); setProgress(0);
    const downloadWarning = deviceSignals ? shouldWarnLargeDownload(MODEL_DOWNLOAD_ESTIMATE_BYTES, deviceSignals) : { warn: false, reason: "" };
    setStatus(downloadWarning.warn ? `Preparing the on-device model… ${downloadWarning.reason}` : "Preparing the on-device model…");
    try {
      const buffers = await separateWithDemucs(sourceBuffer, controller.signal, (value, detail) => { setProgress(value); setStatus(detail ?? (value < 18 ? "Downloading/caching the local stem model…" : "Separating stems on this device…")); }, () => cancelRef.current);
      let outputBuffers = buffers;
      let names = STEM_NAMES;
      if (separationMode === "2") {
        const Ctx = contextConstructor(); if (!Ctx) throw new Error("Web Audio is unavailable to assemble the instrumental stem.");
        const context = new Ctx();
        try {
          const instrumental = context.createBuffer(2, buffers[0].length, MODEL_SAMPLE_RATE);
          for (let channel = 0; channel < 2; channel++) {
            const target = instrumental.getChannelData(channel);
            for (let i = 0; i < target.length; i++) target[i] = buffers[0].getChannelData(channel)[i] + buffers[1].getChannelData(channel)[i] + buffers[2].getChannelData(channel)[i];
          }
          outputBuffers = [buffers[3], instrumental]; names = ["Vocals", "Instrumental"];
        } finally { await context.close().catch(() => undefined); }
      }
      setTracks(outputBuffers.map((buffer, index) => ({ id: names[index].toLowerCase(), name: names[index], buffer, volume: 100, muted: false, solo: false })));
      setAbOriginal(false); setMixUrl(""); setProgress(100); setStatus("Separation complete. Listen to the stems and check transitions before exporting.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Separation failed.");
      setStatus("No stems were exported because the separation job did not complete successfully.");
    } finally { setWorking(false); abortRef.current = null; }
  }

  const tracksRef = useRef<StemTrack[]>([]);
  useEffect(() => { tracksRef.current = tracks; }, [tracks]);
  function commitTracks(next: StemTrack[]) {
    setTrackHistory((history) => [...history, tracksRef.current].slice(-50));
    setTrackFuture([]);
    tracksRef.current = next;
    setTracks(next);
  }
  function updateTrack(id: string, patch: Partial<StemTrack>) {
    commitTracks(tracksRef.current.map((track) => track.id === id ? { ...track, ...patch } : track));
  }
  function undoTrackMix() {
    setTrackHistory((history) => {
      const previous = history.at(-1);
      if (!previous) return history;
      setTrackFuture((future) => [tracksRef.current, ...future].slice(0, 50));
      tracksRef.current = previous;
      setTracks(previous);
      return history.slice(0, -1);
    });
  }
  function redoTrackMix() {
    setTrackFuture((future) => {
      const next = future[0];
      if (!next) return future;
      setTrackHistory((history) => [...history, tracksRef.current].slice(-50));
      tracksRef.current = next;
      setTracks(next);
      return future.slice(1);
    });
  }
  /** Split the selected track's clip at the playhead into two tracks (non-destructive). */
  function splitSelectedTrack() {
    const track = tracksRef.current.find((entry) => entry.id === selectedTrackId);
    if (!track) { setError("Select a track in Arrangement first, then split it at the playhead."); return; }
    const parts = splitClip(trackClip(track), playheadSeconds, makeId);
    if (!parts) { setError(`Move the playhead inside “${track.name}” (not at its edges) to split it.`); return; }
    const [left, right] = parts;
    const strip = (clip: Clip) => ({ startSeconds: clip.startSeconds, offsetSeconds: clip.offsetSeconds, durationSeconds: clip.durationSeconds, fadeInSeconds: clip.fadeInSeconds, fadeOutSeconds: clip.fadeOutSeconds, gainDb: clip.gainDb });
    commitTracks(tracksRef.current.flatMap((entry) => entry.id === track.id
      ? [{ ...entry, clip: strip(left) }, { ...entry, id: makeId(), name: `${entry.name} (2)`, clip: strip(right) }]
      : [entry]));
    setStatus(`Split “${track.name}” at ${playheadSeconds.toFixed(2)}s. Undo restores the single clip.`);
  }
  function duplicateSelectedTrack() {
    const track = tracksRef.current.find((entry) => entry.id === selectedTrackId);
    if (!track) { setError("Select a track in Arrangement first to duplicate it."); return; }
    const clip = trackClip(track);
    const copy: StemTrack = { ...track, id: makeId(), name: `${track.name} copy`, clip: { startSeconds: clip.startSeconds + clip.durationSeconds, offsetSeconds: clip.offsetSeconds, durationSeconds: clip.durationSeconds, fadeInSeconds: clip.fadeInSeconds, fadeOutSeconds: clip.fadeOutSeconds, gainDb: clip.gainDb } };
    commitTracks([...tracksRef.current, copy]);
    setSelectedTrackId(copy.id);
    setStatus(`Duplicated “${track.name}” after the original clip.`);
  }
  async function addArrangementTrack(selected: File | undefined) {
    if (!selected) return;
    try {
      const buffer = await decodeAudio(selected);
      setTracks((current) => {
        const added = { id: makeId(), name: selected.name.replace(/\.[^.]+$/, "") || "Audio track", buffer, volume: 100, muted: false, solo: false };
        if (current.length || !sourceBuffer) return [...current, added];
        return [{ id: "original", name: "Original source", buffer: sourceBuffer, volume: 100, muted: false, solo: false }, added];
      });
      setStatus(`Added ${selected.name} as a local arrangement track.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not decode the added track."); }
  }
  async function triggerPad(index: number) {
    if (!sourceBuffer) { setError("Choose an audio source before triggering performance pads."); return; }
    const Ctx = contextConstructor();
    if (!Ctx) { setError("This browser does not support Web Audio performance pads."); return; }
    padSourceRef.current?.stop();
    const context = new Ctx();
    const source = context.createBufferSource();
    const gain = context.createGain();
    const start = sourceBuffer.duration * index / 8;
    const duration = Math.max(0.05, sourceBuffer.duration / 8);
    source.buffer = sourceBuffer; source.connect(gain).connect(context.destination); source.start(0, start, duration);
    padSourceRef.current = source; setActivePad(index); setStatus(`Pad ${index + 1} playing from ${start.toFixed(2)}s.`);
    source.onended = () => { if (padSourceRef.current === source) { padSourceRef.current = null; setActivePad(null); void context.close(); } };
  }

  function stopLiveMixer(updateState = true) {
    const live = liveMixerRef.current;
    liveMixerRef.current = null;
    if (live) { live.player.dispose(); void live.context.close().catch(() => undefined); }
    if (updateState) setLiveMixerPlaying(false);
  }

  async function startLiveMixer() {
    if (!sourceBuffer) { setError("Choose an audio file first."); return; }
    stopLiveMixer(false);
    const Ctx = contextConstructor();
    if (!Ctx) { setError("This browser does not support a live Web Audio mixer."); return; }
    // Run the context at the track's own sample rate when the browser allows it, so nothing needs converting.
    let context: AudioContext;
    try { context = new Ctx({ sampleRate: sourceBuffer.sampleRate }); } catch { context = new Ctx(); }
    try {
      await context.resume();
      setStatus("Loading the audio into the pitch-safe player…");
      const renderTracks = tracks.length ? tracks : [{ id: "original", name: "Original", buffer: sourceBuffer, volume: 100, muted: false, solo: false }];
      const startOffset = Math.max(0, audioRef.current?.currentTime ?? 0);
      const player = await createStretchPlayer(context, context.destination);
      await player.load(renderTracks.map((track) => track.buffer));
      player.setGains(mixerGains(renderTracks), masterVolume / 100);
      player.setParams({ tempo, semitones: pitch });
      if (loopEnabled && loopEndNumber > loopStartNumber) player.setLoop(loopStartNumber, Math.min(loopEndNumber, player.durationSeconds));
      player.seek(Math.min(startOffset, Math.max(0, player.durationSeconds - 0.05)));
      player.onEnded = () => { if (liveMixerRef.current?.context === context) stopLiveMixer(); };
      liveMixerRef.current = { context, player, trackIds: renderTracks.map((track) => track.id) };
      pauseNativeQuietly();
      player.play(); setLiveMixerPlaying(true); setAbOriginal(false);
      setStatus("Live mixer playing. Speed and key are independent: change either one while it plays. Mute, solo, faders, master volume and the A-B loop update live. This is a phase-vocoder stretcher, so very large changes sound softer than the original.");
    } catch (cause) {
      liveMixerRef.current = null;
      await context.close().catch(() => undefined);
      setError(cause instanceof Error ? cause.message : "Could not start the live mixer."); setLiveMixerPlaying(false);
    }
  }

  /** Pause the audio bar without its own pause event being mistaken for the person pressing pause. */
  function pauseNativeQuietly() {
    const audio = audioRef.current;
    if (audio && !audio.paused) { ignorePauseRef.current = true; audio.pause(); }
  }

  /**
   * The browser's own player cannot shift key. With a key shift set, pressing play on the audio bar hands over
   * to the live mixer; pressing it again while the mixer plays acts as pause, and the bar keeps the position.
   */
  function handleNativePlay() {
    const audio = audioRef.current;
    if (!audio) return;
    if (liveMixerRef.current) {
      audio.currentTime = liveMixerRef.current.player.getPosition();
      pauseNativeQuietly();
      stopLiveMixer();
      setStatus("Paused. The audio bar keeps your place.");
      return;
    }
    if (pitch !== 0 && sourceBuffer) {
      pauseNativeQuietly();
      setStatus("A key shift is set, so playback uses the pitch-safe live mixer.");
      void startLiveMixer();
    }
  }

  function handleNativePause() {
    if (ignorePauseRef.current) { ignorePauseRef.current = false; return; }
    const live = liveMixerRef.current;
    if (live && audioRef.current) { audioRef.current.currentTime = live.player.getPosition(); stopLiveMixer(); }
  }

  /** Dragging the audio bar while the mixer plays moves the mixer too. */
  function handleNativeSeeked() {
    const live = liveMixerRef.current, audio = audioRef.current;
    if (live && audio && Math.abs(audio.currentTime - live.player.getPosition()) > 0.6) live.player.seek(audio.currentTime);
  }

  async function exportAtCurrentSettings() {
    if (!sourceBuffer) { setError("Choose an audio file first."); return; }
    try {
      setError(null); setWorking(true); setProgress(0); setStatus("Rendering the mix at your speed and key on this device…");
      const renderTracks = tracks.length ? tracks : [{ id: "original", name: "Original", buffer: sourceBuffer, volume: 100, muted: false, solo: false }];
      const rendered = await renderStretched({
        buffers: renderTracks.map((track) => track.buffer), gains: mixerGains(renderTracks), master: masterVolume / 100, tempo, semitones: pitch,
        onProgress: (fraction) => setProgress(Math.round(fraction * 100)),
      });
      const blob = new Blob([encodeWav(rendered.channels, rendered.sampleRate, 24)], { type: "audio/wav" });
      downloadBlob(blob, `env-music-studio-${tempo.toFixed(2)}x-${pitch >= 0 ? "+" : ""}${pitch}st.wav`);
      setStatus(`Exported ${(rendered.channels[0].length / rendered.sampleRate).toFixed(1)} s at ${tempo.toFixed(2)}x speed and ${pitch >= 0 ? "+" : ""}${pitch} semitones (${(blob.size / 1_000_000).toFixed(2)} MB, 24-bit WAV). Rendered on this device.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not render the mix."); }
    finally { setWorking(false); }
  }

  async function exportAllStemsZip() {
    if (!tracks.length) { setError("Separate the source first so there are stems to export."); return; }
    try {
      setError(null); setStatus("Packaging the stems into one local ZIP…");
      const entries: Record<string, Uint8Array> = {};
      for (const track of tracks) {
        const filename = track.name.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "") || "stem";
        entries[`stems/${filename}.wav`] = new Uint8Array(await audioBufferToWav(track.buffer).arrayBuffer());
      }
      const totalBytes = Object.values(entries).reduce((sum, value) => sum + value.byteLength, 0);
      if (totalBytes > 140 * 1024 * 1024) throw new Error("This ZIP would exceed the 140 MB safety limit. Export individual stems instead to avoid a memory spike.");
      const manifest = [
        "enV Music Studio — Stem Export",
        `Source: ${file?.name ?? "local audio"}`,
        `Created: ${new Date().toISOString()}`,
        `Stems: ${tracks.map((track) => track.name).join(", ")}`,
        "Encoding: 16-bit PCM WAV; each stem is rendered at its model sample rate.",
        "Review transitions and separation artifacts before distribution.",
        "Local export only; no audio was uploaded by this export action.",
      ].join("\n");
      entries["README.txt"] = strToU8(manifest);
      const archive = zipSync(entries, { level: 0 });
      const archiveBytes = new Uint8Array(archive);
      const archiveBlob = new Blob([archiveBytes.buffer as ArrayBuffer], { type: "application/zip" });
      downloadBlob(archiveBlob, `env-${(file?.name ?? "music").replace(/\.[^.]+$/, "").replace(/[^a-z0-9-_]+/gi, "-")}-stems.zip`);
      setStatus(`Packaged ${tracks.length} stems and a README into one ZIP (${(archive.byteLength / 1_000_000).toFixed(1)} MB). The archive was created locally.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not package all stems into a ZIP."); setStatus("ZIP export did not complete; the individual WAV export path is still available."); }
  }

  async function sendStemToLiveVideo(track: StemTrack) {
    try {
      setError(null); setStatus(`Preparing ${track.name} for Live Video Studio locally…`);
      const fileName = `env-${track.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-stem.wav`;
      const stemFile = new File([audioBufferToWav(track.buffer)], fileName, { type: "audio/wav" });
      const saved = await saveAudioSessionFile(stemFile);
      window.location.href = `/tools/audio/music-live-video-studio?audioSessionId=${encodeURIComponent(saved.id)}`;
    } catch (cause) {
      setError(cause instanceof Error ? `Could not hand off this stem locally: ${cause.message}` : "Could not hand off this stem locally.");
    }
  }

  async function removeTake(take: VocalTake) {
    URL.revokeObjectURL(take.url);
    setTakes((current) => { const updated = current.filter((item) => item.id !== take.id); takesRef.current = updated; return updated; });
    if (take.savedLocally) {
      try { await deleteStoredMusicTake(take.id); setStatus(`Removed ${take.name} from this browser's local Music Studio storage.`); }
      catch (cause) { setError(cause instanceof Error ? `Removed from this screen, but browser storage could not be updated: ${cause.message}` : "Removed from this screen, but browser storage could not be updated."); }
    }
  }

  async function clearMusicSession() {
    fileLoadSequenceRef.current += 1;
    cancelRef.current = true; abortRef.current?.abort();
    stopLiveMixer();
    const handoffId = handoffSessionIdRef.current;
    if (handoffId) {
      try { await deleteAudioSession(handoffId); updateHandoffSessionId(null); }
      catch (cause) { setError(cause instanceof Error ? `Session cleared, but the local source handoff could not be removed: ${cause.message}` : "Session cleared, but the local source handoff could not be removed."); }
    }
    updateAudioSessionQuery(null);
    if (sourceKeyRef.current) {
      try { await deleteStoredMusicTakes(sourceKeyRef.current); }
      catch (cause) { setError(cause instanceof Error ? `Session cleared, but saved takes could not all be removed: ${cause.message}` : "Session cleared, but saved takes could not all be removed."); }
    }
    for (const take of takesRef.current) URL.revokeObjectURL(take.url);
    takesRef.current = []; setTakes([]);
    if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current);
    if (mixUrlRef.current) URL.revokeObjectURL(mixUrlRef.current);
    sourceUrlRef.current = ""; mixUrlRef.current = ""; sourceKeyRef.current = "";
    setFile(null); setSourceBuffer(null); setSourceUrl(""); setMixUrl(""); setTracks([]); setTrackHistory([]); setTrackFuture([]); resetAnalysis(); setSelectedTrackId("original"); setPlayheadSeconds(0); setStatus("Cleared this Music Studio session and saved takes for its source file."); setProgress(0);
  }

  async function renderMix(includeTakes = false, instrumentalsOnly = false): Promise<Blob> {
    if (!sourceBuffer && !tracks.length) throw new Error("Choose an audio file first.");
    const selectedTracks = tracks.length ? tracks.filter((track) => !instrumentalsOnly || track.name.toLowerCase() !== "vocals") : sourceBuffer ? [{ id: "original", name: "Original", buffer: sourceBuffer, volume: 100, muted: false, solo: false }] : [];
    const useSolo = selectedTracks.some((track) => track.solo);
    const Ctx = contextConstructor(); if (!Ctx) throw new Error("This browser does not support Web Audio.");
    const context = new Ctx();
    try {
      const decodedTakes: Array<{ buffer: AudioBuffer; startAt: number }> = [];
      if (includeTakes) for (const take of takes) decodedTakes.push({ buffer: await context.decodeAudioData(await take.blob.arrayBuffer()), startAt: take.startAt });
      const sourceRate = Math.max(...selectedTracks.map((track) => track.buffer.sampleRate), ...decodedTakes.map((take) => take.buffer.sampleRate), sourceBuffer?.sampleRate ?? 44100);
      const sampleRate = exportSampleRate > 0 ? exportSampleRate : sourceRate;
      const duration = Math.max(0.01, ...selectedTracks.map((track) => { const clip = trackClip(track); return clip.startSeconds + clip.durationSeconds; }), ...decodedTakes.map((take) => take.startAt + take.buffer.duration));
      const frames = Math.max(1, Math.ceil(duration * sampleRate));
      const offline = new OfflineAudioContext(2, frames, sampleRate);
      const master = offline.createGain(); master.gain.value = masterVolume / 100;
      const limiter = offline.createDynamicsCompressor();
      limiter.threshold.value = -1; limiter.knee.value = 0; limiter.ratio.value = 20; limiter.attack.value = 0.002; limiter.release.value = 0.2;
      master.connect(limiter).connect(offline.destination);
      for (const track of selectedTracks) {
        const isMuted = track.muted || (useSolo && !track.solo);
        if (isMuted) continue;
        const clip = trackClip(track);
        const source = offline.createBufferSource(); source.buffer = track.buffer;
        const gain = offline.createGain();
        const peak = (track.volume / 100) * dbToGain(clip.gainDb);
        gain.gain.setValueAtTime(clip.fadeInSeconds > 0 ? 0.0001 : peak, clip.startSeconds);
        if (clip.fadeInSeconds > 0) gain.gain.linearRampToValueAtTime(peak, clip.startSeconds + clip.fadeInSeconds);
        if (clip.fadeOutSeconds > 0) {
          gain.gain.setValueAtTime(peak, Math.max(clip.startSeconds, clip.startSeconds + clip.durationSeconds - clip.fadeOutSeconds));
          gain.gain.linearRampToValueAtTime(0.0001, clip.startSeconds + clip.durationSeconds);
        }
        let node: AudioNode = source.connect(gain);
        for (const band of eqBandParams({ lowDb: track.eqLowDb ?? 0, midDb: track.eqMidDb ?? 0, highDb: track.eqHighDb ?? 0 })) {
          if (band.gainDb === 0) continue;
          const filter = offline.createBiquadFilter(); filter.type = band.type; filter.frequency.value = band.frequency; filter.Q.value = band.Q; filter.gain.value = band.gainDb;
          node = node.connect(filter);
        }
        if (typeof offline.createStereoPanner === "function" && (track.pan ?? 0) !== 0) {
          const panner = offline.createStereoPanner(); panner.pan.value = Math.max(-1, Math.min(1, track.pan ?? 0));
          node = node.connect(panner);
        }
        node.connect(master);
        source.start(clip.startSeconds, clip.offsetSeconds, clip.durationSeconds);
      }
      for (const take of decodedTakes) {
        const source = offline.createBufferSource(); source.buffer = take.buffer;
        const gain = offline.createGain(); gain.gain.value = 1;
        source.connect(gain).connect(master); source.start(Math.max(0, take.startAt));
      }
      const rendered = await offline.startRendering();
      const channels = [rendered.getChannelData(0), rendered.numberOfChannels > 1 ? rendered.getChannelData(1) : rendered.getChannelData(0)];
      const loudness = measureLoudness(channels);
      setMixLoudness(`Last render: peak ${loudness.peakDb.toFixed(1)} dBFS · RMS ${loudness.rmsDb.toFixed(1)} dBFS${loudness.clippedSamples ? ` · ${loudness.clippedSamples} clipped samples (master limiter engaged)` : " · no clipping"} · ${rendered.duration.toFixed(1)}s · ${sampleRate.toLocaleString()} Hz · ${exportBitDepth}-bit WAV`);
      return new Blob([encodeWav(channels, sampleRate, exportBitDepth)], { type: "audio/wav" });
    } finally { await context.close().catch(() => undefined); }
  }

  async function previewMix(instrumentalsOnly = false) {
    try {
      setError(null); setStatus("Rendering a local preview mix…");
      const blob = await renderMix(false, instrumentalsOnly);
      if (mixUrl) URL.revokeObjectURL(mixUrl);
      setMixUrl(URL.createObjectURL(blob)); setAbOriginal(false); setStatus(instrumentalsOnly ? "Instrumental preview ready." : "Mix preview ready. Nothing was uploaded.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not render the mix."); }
  }

  async function exportMix(instrumentalsOnly = false, includeTakes = true) {
    try {
      setError(null); setStatus("Rendering WAV locally…");
      const blob = await renderMix(includeTakes, instrumentalsOnly);
      downloadBlob(blob, instrumentalsOnly ? "env-karaoke-instrumental.wav" : "env-music-studio-mix.wav");
      setStatus(`WAV export ready · ${(blob.size / 1_000_000).toFixed(2)} MB. Rendered on this device.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not export the mix."); }
  }

  function cancelSeparation() { cancelRef.current = true; abortRef.current?.abort(); setStatus("Cancel requested. Current inference chunk will finish, then processing will stop."); }

  async function startRecording() {
    let chain: VoiceChain | null = null;
    let pcm: PcmCapture | null = null;
    try {
      setError(null);
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") throw new Error("Microphone recording is not supported by this browser. Use a current browser over HTTPS or localhost.");
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const Ctx = contextConstructor();
      if (!Ctx) { stream.getTracks().forEach((track) => track.stop()); throw new Error("This browser does not support the local vocal-effects chain required for a processed take."); }
      const context = new Ctx(); await context.resume();
      const micInput = context.createMediaStreamSource(stream);
      const recordDestination = context.createMediaStreamDestination();
      const voiceBus = context.createGain();
      const config = normalizeVoiceChainConfig(duetChain);
      let cleanSource: AudioNode = micInput;
      let notice = "";
      try {
        chain = await createVoiceChain(context, config);
        micInput.connect(chain.node);
        cleanSource = chain.node;
      } catch (cause) {
        chain = null;
        if (config.noise.enabled || config.hum.enabled || config.gate.enabled || config.deEsser.enabled || config.tune.enabled) {
          notice = ` Noise reduction and AutoPitch could not start (${cause instanceof Error ? cause.message : "AudioWorklet unavailable"}), so this take uses the plain sound chain.`;
        }
      }
      duetChainRef.current = chain;
      const preset = VOCAL_PRESETS.find((item) => item.id === duetPresetId) ?? VOCAL_PRESETS[0];
      const stopEffects = connectVocalPreset(context, cleanSource, voiceBus, preset.available ? duetPresetId : "clean", duetSound);
      voiceBus.connect(recordDestination);
      // Noise reduction and AutoPitch add a fixed delay; it is removed from the take so the voice lines up with the song.
      const processingSeconds = chain ? chain.latencySeconds : 0;
      const latencyContext = context as AudioContext & { outputLatency?: number };
      const reportedOutput = Math.max(0, context.baseLatency || 0) + Math.max(0, latencyContext.outputLatency || 0);
      const compensationSeconds = processingSeconds + (reportedOutput > 0 && reportedOutput < 0.3 ? reportedOutput : 0);
      if (duetMonitorMic) {
        if (processingSeconds > 0.004) { const direct = context.createGain(); micInput.connect(direct).connect(context.destination); }
        else voiceBus.connect(context.destination);
      }
      const songPlaying = Boolean((audioRef.current && !audioRef.current.paused) || liveMixerRef.current);
      if (chain && config.noise.enabled && config.noise.learnFromPreRoll && !songPlaying) {
        setStatus("Stay quiet for 2 seconds while enV learns the noise in your room. Recording starts right after.");
        await chain.learnNoise(2);
      }
      try { pcm = await startPcmCapture(context, voiceBus, 1); } catch { pcm = null; }
      const recorder = new MediaRecorder(recordDestination.stream);
      const chunks: BlobPart[] = [];
      recorderStreamRef.current = stream; recorderRef.current = recorder;
      recordingContextRef.current = context; stopRecordingEffectsRef.current = stopEffects;
      takeStartRef.current = currentLiveMixerPosition(liveMixerRef.current) ?? audioRef.current?.currentTime ?? 0;
      recordingSourceKeyRef.current = sourceKeyRef.current;
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      recorder.onerror = () => setError("The microphone recording stopped because the browser reported an error.");
      recorder.onstop = async () => {
        const compressed = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
        let blob = compressed;
        let startAt = takeStartRef.current;
        let lossless = false;
        // Prefer the lossless capture; drop the processing delay so the voice sits exactly on the song.
        if (pcm) {
          try {
            const captured = await pcm.stop();
            const aligned = trimLeadingFrames(captured.channels, Math.round(compensationSeconds * captured.sampleRate));
            if ((aligned[0]?.length ?? 0) > captured.sampleRate * 0.1) {
              const wav = new Blob([encodeWav(aligned, captured.sampleRate, 24)], { type: "audio/wav" });
              if (wav.size <= MAX_LOSSLESS_TAKE_BYTES) { blob = wav; lossless = true; }
            }
          } catch { /* Keep the compressed take. */ }
        }
        if (!lossless) startAt = Math.max(0, startAt - compensationSeconds);
        startAt = Math.max(0, startAt - latencyOffsetMs / 1000); // user latency-calibration offset
        chain?.dispose(); duetChainRef.current = null;
        stream.getTracks().forEach((track) => track.stop());
        stopRecordingEffectsRef.current?.(); stopRecordingEffectsRef.current = null;
        const closingContext = recordingContextRef.current; recordingContextRef.current = null;
        if (closingContext) void closingContext.close().catch(() => undefined);
        if (meterFrameRef.current !== null) cancelAnimationFrame(meterFrameRef.current);
        setMicLevel(0); setRecording(false);
        if (!blob.size) { setError("The microphone produced an empty take. Check microphone permissions and try again."); return; }
        const url = URL.createObjectURL(blob);
        const id = makeId();
        const name = `Take ${takesRef.current.length + 1}`;
        const sourceKey = recordingSourceKeyRef.current;
        const take: VocalTake = { id, name, blob, startAt, url, sourceKey, savedLocally: false };
        setTakes((current) => { const updated = [...current, take]; takesRef.current = updated; return updated; });
        if (sourceKey) {
          const storedTake: StoredMusicTake = { id, name, blob, sourceKey, startAt, createdAt: Date.now() };
          void saveStoredMusicTake(storedTake).then(() => {
            setTakes((current) => { const updated = current.map((item) => item.id === id ? { ...item, savedLocally: true } : item); takesRef.current = updated; return updated; });
            setStatus(`${name} saved in this browser's local Music Studio storage${lossless ? " as a lossless 24-bit WAV" : ""}. Browser settings can still clear or evict local data; nothing was uploaded.`);
          }).catch((cause) => {
            setStatus(`${name} is available in this open session, but browser storage could not save it: ${cause instanceof Error ? cause.message : "storage unavailable"}. You can download the take before leaving.`);
          });
        } else {
          setStatus(`${name} is available in this open session only. Choose the source again and retry if you want take persistence.`);
        }
      };
      recorder.start(250); setRecording(true);
      setStatus(`Recording microphone take${config.tune.enabled && chain ? " with AutoPitch" : ""}${pcm ? " (lossless)" : ""}.${processingSeconds > 0 ? ` Processing adds ${(processingSeconds * 1000).toFixed(0)} ms, which is removed from the take.` : ""}${notice}`);
      {
        const context = recordingContextRef.current!;
        const input = context.createMediaStreamSource(stream); const analyser = context.createAnalyser(); analyser.fftSize = 1024; input.connect(analyser);
        const samples = new Uint8Array(analyser.fftSize);
        const measure = () => { analyser.getByteTimeDomainData(samples); let peak = 0; for (const value of samples) peak = Math.max(peak, Math.abs(value - 128) / 128); setMicLevel(peak); meterFrameRef.current = requestAnimationFrame(measure); };
        measure();
      }
    } catch (cause) {
      try { chain?.dispose(); } catch { /* Chain may already be disposed. */ }
      try { pcm?.dispose(); } catch { /* Capture may already be stopped. */ }
      duetChainRef.current = null;
      setError(cause instanceof Error ? cause.message : "Could not start microphone recording."); setRecording(false);
    }
  }

  function stopRecording() { recorderRef.current?.stop(); recorderRef.current = null; }

  useEffect(() => { if (activeMode === "duet") prefetchLiveStudioWorklets(); }, [activeMode]);
  useEffect(() => {
    if (!recording) { setDuetMeters(null); return; }
    const timer = window.setInterval(() => setDuetMeters(duetChainRef.current ? duetChainRef.current.getMeters() : null), 250);
    return () => window.clearInterval(timer);
  }, [recording]);

  const applyDuetStudioPreset = (id: string) => {
    const preset = getStudioPreset(id);
    if (!preset) return;
    const resolved = resolveStudioPreset(preset, duetChain);
    setDuetStudioPresetId(id);
    setDuetPresetId(resolved.presetId);
    setDuetChain(resolved.chain);
    setDuetSound({
      eqBandsDb: resolved.eqBandsDb, ...(resolved.highPassHz === null ? {} : { highPassHz: resolved.highPassHz }), ...(resolved.lowPassHz === null ? {} : { lowPassHz: resolved.lowPassHz }),
      compressorThresholdDb: resolved.compressorThresholdDb, compressorRatio: resolved.compressorRatio, outputGainDb: resolved.outputGainDb,
      reverbAmount: resolved.reverbAmount, delayAmount: resolved.delayAmount, ampCharacter: resolved.ampCharacter, ampDrive: resolved.ampDrive,
      ampBassDb: resolved.ampBassDb, ampMidDb: resolved.ampMidDb, ampTrebleDb: resolved.ampTrebleDb,
    });
    setStatus(`${preset.label} applied: sound, noise handling${resolved.chain.tune.enabled ? " and AutoPitch" : ""} are set for the next take.`);
  };

  const chooseDuetPreset = (id: VocalPresetId) => {
    setDuetPresetId(id); setDuetSound(undefined); setDuetStudioPresetId("");
    if (id === "natural-tune" || id === "hard-tune") {
      setDuetChain((current) => normalizeVoiceChainConfig({ ...current, tune: { ...current.tune, enabled: true, ...(id === "hard-tune" ? { retuneMs: 0, humanize: 0, amount: 1, maxCents: 300 } : { retuneMs: 90, humanize: 0.7, amount: 1, maxCents: 150 }) } }));
      setStatus(`${getVocalPreset(id).label} turns on AutoPitch. Choose your song's key below.`);
    }
  };

  /** Clears the result and cancels any analysis still running (new file, cleared session). */
  function resetAnalysis() { analysisRunRef.current += 1; setAnalysis(null); setAnalysisProgress(null); }

  function cancelAnalysis() {
    analysisRunRef.current += 1; setAnalysisProgress(null); setStatus("Analysis canceled.");
  }

  function seekTo(seconds: number) {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = Math.max(0, seconds); setPlayheadSeconds(audio.currentTime);
  }

  /** Vocal stem when stems exist, otherwise the whole mix; melody to MIDI follows one line at a time. */
  const melodySource = pickMelodySource(tracks, sourceBuffer);

  async function analyzeTrack() {
    if (!sourceBuffer) { setError("Choose an audio file first."); return; }
    const run = ++analysisRunRef.current, buffer = sourceBuffer;
    try {
      setError(null); setAnalysisProgress(0); setStatus("Analysing tempo, key and chords on this device…");
      const channels = Array.from({ length: buffer.numberOfChannels }, (_, index) => buffer.getChannelData(index));
      let lastPercent = -1;
      const result = await analyzeTrackLocally(channels, buffer.sampleRate, {
        yieldEvery: 128,
        isCanceled: () => analysisRunRef.current !== run,
        onProgress: (fraction) => {
          const percent = Math.round(fraction * 100);
          if (analysisRunRef.current !== run || percent === lastPercent) return;
          lastPercent = percent; setAnalysisProgress(fraction); setStatus(`Analysing song… ${percent}%`);
        },
      });
      if (analysisRunRef.current !== run) return;
      setAnalysis(result); setAnalysisProgress(null); setSheet("analysis");
      const clear = tempoIsClear(result.tempo);
      if (clear && fitsMetronome(result.tempo.bpm)) setMetronomeBpm(Math.round(result.tempo.bpm));
      setStatus(clear
        ? "Analysis complete. Tempo, key and chords are estimates, so check them by ear."
        : "Analysis complete. No clear beat was found, so the tempo is only a weak guess and the metronome was left alone. The key and chords are shown.");
    } catch (cause) {
      if (cause instanceof AnalysisCanceledError || analysisRunRef.current !== run) return;
      setAnalysisProgress(null); setError(cause instanceof Error ? cause.message : "Analysis failed.");
    }
  }

  async function startWithCountIn() {
    const audio = audioRef.current;
    if (!audio) return;
    const Ctx = contextConstructor(); if (!Ctx) { await audio.play(); return; }
    const context = new Ctx();
    try {
      await context.resume();
      const beatDuration = 60 / Math.max(40, Math.min(240, metronomeBpm));
      const count = Math.max(1, Math.min(2, Number(countInBars) || 1)) * 4;
      const startAt = context.currentTime + 0.05;
      for (let beat = 0; beat < count; beat++) {
        const oscillator = context.createOscillator(), gain = context.createGain();
        const at = startAt + beat * beatDuration;
        oscillator.frequency.setValueAtTime(beat % 4 === 0 ? 1400 : 900, at);
        gain.gain.setValueAtTime(0.0001, at); gain.gain.exponentialRampToValueAtTime(0.15, at + 0.003); gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.035);
        oscillator.connect(gain).connect(context.destination); oscillator.start(at); oscillator.stop(at + 0.04);
      }
      await new Promise((resolve) => window.setTimeout(resolve, count * beatDuration + 60));
      await audio.play().catch(() => undefined);
    } finally { await context.close().catch(() => undefined); }
  }

  const loopStartNumber = Math.max(0, Number(loopStart) || 0);
  const loopEndNumber = Math.max(0, Number(loopEnd) || 0);
  useEffect(() => {
    const live = liveMixerRef.current;
    if (!live) return;
    if (loopEnabled && loopEndNumber > loopStartNumber) live.player.setLoop(loopStartNumber, loopEndNumber); else live.player.setLoop(null, null);
  }, [loopEnabled, loopStartNumber, loopEndNumber]);
  const currentSrc = abOriginal ? sourceUrl : mixUrl || sourceUrl;
  currentSrcRef.current = currentSrc;
  const showTracks = tracks.length > 0;
  const workflowIsReady = Boolean(sourceBuffer);
  const workflowHasOutput = tracks.length > 0 || takes.length > 0 || Boolean(mixUrl);
  const activeWorkspace = MUSIC_STUDIO_TABS.find((tab) => tab.key === activeMode) ?? MUSIC_STUDIO_TABS[0];
  // The timeline, transport and editor chrome only matter for the three DAW-style tools; everyday tasks get a compact song bar.
  const dawMode = activeMode === "arrangement" || activeMode === "edit" || activeMode === "pads";
  const chooseWorkspace = (nextMode: StudioMode) => {
    setActiveMode(nextMode);
    const nextTab = MUSIC_STUDIO_TABS.find((tab) => tab.key === nextMode);
    if (nextTab && typeof window !== "undefined") {
      const next = new URL(window.location.href);
      next.pathname = `/tools/audio/${nextTab.slug}`;
      if (handoffSessionId) next.searchParams.set("audioSessionId", handoffSessionId);
      else next.searchParams.delete("audioSessionId");
      window.history.replaceState(null, "", `${next.pathname}${next.search}${next.hash}`);
    }
  };
  const sourceWave = useMemo(() => waveformPeaks(sourceBuffer, monitorQuality === "minimal" ? 48 : profileSettings(deviceProfile).waveformPeaks), [sourceBuffer, deviceProfile, monitorQuality]);
  const arrangementTracks = useMemo(() => tracks.length ? tracks : sourceBuffer ? [{ id: "original", name: "Original source", buffer: sourceBuffer, volume: 100, muted: false, solo: false }] : [], [tracks, sourceBuffer]);
  const selectedTrack = arrangementTracks.find((track) => track.id === selectedTrackId) ?? arrangementTracks[0] ?? null;
  const selectedWave = useMemo(() => waveformPeaks(selectedTrack?.buffer ?? null, monitorQuality === "minimal" ? 64 : profileSettings(deviceProfile).waveformPeaks), [selectedTrack, deviceProfile, monitorQuality]);

  return <ToolFrame labelledBy="music-studio-title">
    <TopBar id="music-studio-title" title="Music Studio">
      {file ? <>{analysisProgress !== null ? <span className="font-mono text-xs text-muted" role="status">{Math.round(analysisProgress * 100)}%</span> : null}<IconButton label={analysisProgress !== null ? "Cancel analysis" : analysis ? "Tempo and key" : "Find tempo and key"} onClick={() => (analysisProgress !== null ? cancelAnalysis() : analysis ? setSheet("analysis") : void analyzeTrack())}><Gauge size={20} /></IconButton></> : null}
      <IconButton label="Info" onClick={() => setSheet("info")}><Info size={20} /></IconButton>
    </TopBar>
    {file && !dawMode ? <div className="flex shrink-0 items-center gap-3 rounded-xl border border-border bg-surface p-2">
      <button type="button" className="grid size-12 shrink-0 place-items-center rounded-full bg-accent text-lg text-accent-fg" aria-label="Play or pause" onClick={() => { const audio = audioRef.current; if (!audio || !currentSrc) { setError("Import audio before starting transport."); return; } if (audio.paused) void audio.play(); else audio.pause(); }}>▶</button>
      <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{file.name}</p><p className="font-mono text-xs text-muted">{sourceBuffer ? `${Math.floor(playheadSeconds / 60)}:${String(Math.floor(playheadSeconds % 60)).padStart(2, "0")} / ${Math.floor(sourceBuffer.duration / 60)}:${String(Math.floor(sourceBuffer.duration % 60)).padStart(2, "0")}` : "…"}</p></div>
      {analysis ? <button type="button" className="min-h-11 shrink-0 rounded-full border border-border px-3 font-mono text-xs hover:bg-surface-2" aria-label="Tempo and key" onClick={() => setSheet("analysis")}>{tempoIsClear(analysis.tempo) ? `${Math.round(analysis.tempo.bpm)} · ` : ""}{analysis.key.label}</button> : null}
      <IconButton label="Use a different song" onClick={() => void clearMusicSession()}><Upload size={18} /></IconButton>
    </div> : null}
    <div className="shrink-0"><nav className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Music Studio workspace">{STUDIO_TAB_ORDER.map((tabKey, index) => { const { label, key, Icon } = MUSIC_STUDIO_TABS.find((tab) => tab.key === tabKey)!; const firstAdvanced = ADVANCED_TAB_KEYS[0] === key; return <Fragment key={key}>{firstAdvanced ? <span role="presentation" className="shrink-0 self-center px-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">Advanced</span> : null}<button id={`music-tab-${key}`} type="button" role="tab" aria-selected={activeMode === key} aria-controls="music-studio-workspace" onClick={() => chooseWorkspace(key)} className={`flex min-h-12 min-w-0 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-medium ${activeMode === key ? "border-accent bg-accent text-accent-fg" : "border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"}`}><Icon size={16} aria-hidden="true" /><span>{label}</span></button></Fragment>; })}</nav></div>
    <ErrorBanner message={error} />
    <ToolBody resetKey={activeMode}>
    <div hidden={!dawMode} className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0a0c10] px-3 py-2 sm:px-4">
      <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
        <button type="button" onClick={() => chooseWorkspace("arrangement")} className="grid size-9 place-items-center rounded-lg border border-slate-300 dark:border-slate-700 text-lg hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Return to Arrangement View">↩</button>
        <div className="flex min-w-0 flex-1 items-center gap-1 rounded-full bg-slate-100 dark:bg-[#1b2029] p-1 text-xs">
          <button type="button" aria-label="Arrangement" aria-pressed={activeMode === "arrangement"} onClick={() => chooseWorkspace("arrangement")} className={`min-h-11 rounded-full px-3 py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${activeMode === "arrangement" ? "bg-white text-black" : "hover:bg-slate-200 dark:hover:bg-slate-700"}`}>▥</button>
          <button type="button" aria-label="Edit clips" aria-pressed={activeMode === "edit"} onClick={() => chooseWorkspace("edit")} className={`min-h-11 rounded-full px-3 py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${activeMode === "edit" ? "bg-white text-black" : "hover:bg-slate-200 dark:hover:bg-slate-700"}`}>♩</button>
          <button type="button" aria-label="Pads and instrument" aria-pressed={activeMode === "pads"} onClick={() => chooseWorkspace("pads")} className={`min-h-11 rounded-full px-3 py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${activeMode === "pads" ? "bg-white text-black" : "hover:bg-slate-200 dark:hover:bg-slate-700"}`}>⚙</button>
        </div>
        <span className="hidden text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500 sm:block">Music Studio</span>
        <button type="button" onClick={() => void musicProjectStore().store.save(buildProject()).then((project) => { setProjectId(project.id); setStatus(`Saved “${project.name}” in this browser. Autosave also keeps a recovery copy.`); }).catch((cause) => setError(cause instanceof Error ? cause.message : "Project save failed."))} className="grid min-h-11 min-w-11 place-items-center rounded-lg border border-slate-300 dark:border-slate-700 text-lg hover:bg-slate-100 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400" aria-label="Save Music Studio project" title={`Save project (${autosaveStatus})`}>☁</button>
      </div>
      <div className="mt-2 flex items-center gap-2 text-[11px] text-slate-500"><span>{playheadSeconds.toFixed(2)}</span><span className="h-px flex-1 bg-slate-800" /><span>{sourceBuffer ? `${sourceBuffer.duration.toFixed(2)}s` : "00:00"}</span></div>
    </div>

    <div id="music-studio-import" hidden={!dawMode} className={`relative min-h-[14rem] sm:min-h-[31rem] overflow-x-auto bg-white dark:bg-black touch-pan-x ${isFileDragOver ? "ring-2 ring-cyan-300" : ""}`} onDragOver={(event) => { event.preventDefault(); setIsFileDragOver(true); }} onDragLeave={() => setIsFileDragOver(false)} onDrop={(event) => { event.preventDefault(); setIsFileDragOver(false); void chooseFile(event.dataTransfer.files?.[0]); }}>
      <div style={{ width: `${Math.round(timelineZoom * 100)}%`, minWidth: "100%" }}>
        <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] sm:grid-cols-[9.5rem_minmax(0,1fr)] border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0a0c10] text-[10px] uppercase tracking-[0.18em] text-slate-500"><div className="px-3 py-2">Tracks</div><div className="flex items-center justify-between px-3 py-2"><span>0:00</span><span>Timeline / bars</span><span>{sourceBuffer ? `${sourceBuffer.duration.toFixed(1)}s` : "—"}</span></div></div>
        <div className="relative">
          <div className="pointer-events-none absolute inset-y-0 z-20 border-l border-black/80 dark:border-white/80" style={{ left: `calc(9.5rem + ${sourceBuffer ? Math.min(100, playheadSeconds / Math.max(sourceBuffer.duration, 0.01) * 100) : 0}% * (100% - 9.5rem))` }} />
          {arrangementTracks.length ? arrangementTracks.map((track, index) => {
            const tone = trackTone(track.name); const realTrack = true; const peaks = waveformPeaks(track.buffer, 64);
            return <div key={track.id} className="grid min-h-[4.2rem] grid-cols-[6.5rem_minmax(0,1fr)] sm:grid-cols-[9.5rem_minmax(0,1fr)] border-b border-slate-200 dark:border-slate-900">
              <div className={`flex items-center gap-2 border-r border-slate-200 dark:border-slate-900 px-3 ${tone.fill}`}><span className={`grid size-7 place-items-center rounded-md ${tone.fill} ${tone.text}`}>{index === 0 ? "♩" : index === 5 ? "▥" : "•"}</span><button type="button" onClick={() => realTrack && setSelectedTrackId(track.id)} className={`min-w-0 truncate text-left text-xs font-semibold ${tone.text}`}>{track.name}</button></div>
              <button type="button" onClick={() => realTrack && setSelectedTrackId(track.id)} className={`relative flex items-center gap-[2px] overflow-hidden px-2 text-left ${tone.fill}`} aria-label={`Select ${track.name} track`}>
                {realTrack ? <div className={`flex h-12 w-full items-center gap-[2px] rounded-md border px-2 ${tone.border}`}>{peaks.map((peak, peakIndex) => <span key={peakIndex} className={`min-w-0 flex-1 rounded-full ${tone.text.replace("text-", "bg-")}`} style={{ height: `${Math.max(8, peak * 100)}%`, opacity: track.muted ? 0.25 : 0.85 }} />)}</div> : <div className={`h-12 w-[${45 + (index % 4) * 13}%] rounded-md border ${tone.border} ${tone.fill}`} />}
              </button>
            </div>;
          }) : <div className="p-8 text-center text-sm text-slate-500">No tracks yet. Import audio above, separate stems, or render the sequencer pattern in Pads &amp; instrument — real tracks will appear here.</div>}
        </div>
      </div>
    </div>

    <div hidden={!dawMode} className="border-t border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0a0c10] px-3 py-3">
      <div className="grid grid-cols-4 items-center gap-2 sm:flex">
        <label className="grid size-11 cursor-pointer place-items-center rounded-lg border border-slate-300 dark:border-slate-700 text-xl hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Add audio" aria-describedby="music-import-formats"><span>＋</span><input id="music-studio-source-picker" className="sr-only" type="file" accept="audio/*,.wav,.mp3,.m4a,.ogg,.flac,.webm" aria-describedby="music-import-formats" onChange={(event) => void chooseFile(event.target.files?.[0])} /></label><span id="music-import-formats" className="sr-only">{isFileDragOver ? "Release to import your audio file." : "Drop an audio file here or browse."} MP3 · WAV · M4A · OGG · FLAC · WebM.</span>
        <button type="button" className="grid size-11 place-items-center rounded-lg border border-slate-300 dark:border-slate-700 text-lg hover:bg-slate-100 dark:hover:bg-slate-800" onClick={undoTrackMix} disabled={!trackHistory.length} aria-label="Undo">↶</button>
        <button type="button" className="grid size-11 place-items-center rounded-lg border border-slate-300 dark:border-slate-700 text-lg hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => { if (audioRef.current) { audioRef.current.currentTime = 0; setPlayheadSeconds(0); } }} aria-label="Return to start">|◀</button>
        <button type="button" className="grid size-14 place-items-center rounded-full bg-red-600 text-xl shadow-lg shadow-red-950/20 dark:shadow-red-950/40 hover:bg-red-500" onClick={() => { const audio = audioRef.current; if (!audio || !currentSrc) { setError("Import audio before starting transport."); return; } if (audio.paused) void audio.play(); else audio.pause(); }} aria-label="Record / play transport">●</button>
        <button type="button" className="grid size-11 place-items-center rounded-lg border border-slate-300 dark:border-slate-700 text-xl hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => { if (audioRef.current && currentSrc) void audioRef.current.play(); }} aria-label="Play">▶</button>
        <button type="button" className="grid size-11 place-items-center rounded-lg border border-slate-300 dark:border-slate-700 text-lg hover:bg-slate-100 dark:hover:bg-slate-800" onClick={redoTrackMix} disabled={!trackFuture.length} aria-label="Redo">↷</button>
        <button type="button" className="grid size-11 sm:ml-auto place-items-center rounded-lg border border-slate-300 dark:border-slate-700 text-lg hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => chooseWorkspace("mixer")} aria-label="Open mixer">☷</button>
        <button type="button" className="grid size-11 place-items-center rounded-lg border border-slate-300 dark:border-slate-700 text-lg hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => chooseWorkspace("practice")} aria-label="Open metronome">♩</button>
      </div>
      <div className="mt-3 flex min-w-max items-center gap-3 overflow-x-auto text-xs text-slate-500"><span>{file?.name ?? "No source loaded"}</span><button type="button" className="rounded border border-slate-300 dark:border-slate-700 px-2 py-1 hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => void loadDemoTrack()}>Try demo groove</button><button type="button" className="rounded border border-slate-300 dark:border-slate-700 px-2 py-1 hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => (analysisProgress === null ? void analyzeTrack() : cancelAnalysis())} disabled={!sourceBuffer}>{analysisProgress === null ? "Estimate BPM / key" : "Cancel analysis"}</button><button type="button" className="rounded border border-slate-300 dark:border-slate-700 px-2 py-1 hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => void clearMusicSession()}>Clear</button><label className="flex items-center gap-2">Zoom <input type="range" min="0.5" max="3" step="0.1" value={timelineZoom} onChange={(event) => setTimelineZoom(Number(event.target.value))} aria-label="Timeline zoom" aria-valuetext={`${timelineZoom.toFixed(1)} times`} /></label></div>
      <audio ref={audioRef} src={currentSrc || undefined} preload="metadata" onPlay={handleNativePlay} onPause={handleNativePause} onSeeked={handleNativeSeeked} onTimeUpdate={(event) => setPlayheadSeconds(event.currentTarget.currentTime)} className="sr-only" aria-label="Music Studio transport audio" />
    </div>

      {!file && !dawMode ? <div className="space-y-3">
        <FileDropzone accept="audio/*,.wav,.mp3,.m4a,.ogg,.flac,.webm" label="Add song" onFiles={(selected) => { const picked = selected[0]; if (picked) void chooseFile(picked); }} />
        <button type="button" className="min-h-12 w-full rounded-xl border border-border text-sm font-medium hover:bg-surface-2" onClick={() => void loadDemoTrack()}>Demo</button>
      </div> : null}
    <p className="sr-only" role="status">{workflowIsReady ? "Audio loaded" : "No audio loaded"}{workflowHasOutput ? " · output ready to export" : ""}</p>
    <div className="grid gap-3 lg:grid-cols-2">
      <ProjectPanel projectName={projectName} onProjectNameChange={setProjectName} buildProject={buildProject} applyProject={applyProject} autosaveStatus={autosaveStatus} autosaveError={autosaveError} recoveredName={recoveredName} />
      <CapabilityPanel signals={deviceSignals} profile={deviceProfile} quality={monitorQuality} modelBytes={MODEL_DOWNLOAD_ESTIMATE_BYTES} />
    </div>
    <div id="music-studio-workspace" role="tabpanel" aria-labelledby={`music-tab-${activeMode}`} className="space-y-4">
    {activeMode === "arrangement" ? <div className="overflow-hidden rounded-xl border border-slate-700 bg-slate-950 text-slate-100 shadow-xl">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 bg-slate-900 px-3 py-2"><span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-cyan-300">Arrangement / timeline</span><span className="text-xs text-slate-400">{selectedTrack ? selectedTrack.name : ""}</span><span className="ml-auto flex flex-wrap gap-2"><Button type="button" size="sm" variant="outline" className="min-h-9 border-slate-700 bg-slate-900 text-slate-100" onClick={() => addTrackRef.current?.click()}>+ Add audio track</Button><Button type="button" size="sm" variant="outline" className="min-h-9 border-slate-700 bg-slate-900 text-slate-100" onClick={undoTrackMix} disabled={!trackHistory.length}>Undo</Button><Button type="button" size="sm" variant="outline" className="min-h-9 border-slate-700 bg-slate-900 text-slate-100" onClick={redoTrackMix} disabled={!trackFuture.length}>Redo</Button></span></div>
      <input ref={addTrackRef} className="sr-only" type="file" accept="audio/*,.wav,.mp3,.m4a,.ogg,.flac,.webm" onChange={(event) => { void addArrangementTrack(event.target.files?.[0]); event.currentTarget.value = ""; }} aria-label="Add audio arrangement track" />
      <div className="flex items-center gap-3 border-b border-slate-800 px-3 py-2 text-xs text-slate-400"><span className="w-40 shrink-0">TRACKS</span><div className="flex min-w-0 flex-1 items-center justify-between"><span>0:00</span><span>Bars / seconds · {sourceBuffer ? `${sourceBuffer.duration.toFixed(1)}s source` : "no source"}</span><span>{sourceBuffer ? `${sourceBuffer.duration.toFixed(1)}s` : "—"}</span></div></div>
      <div className="max-h-[28rem] overflow-auto"><div style={{ width: `${Math.round(timelineZoom * 100)}%`, minWidth: "100%" }}>{arrangementTracks.length ? arrangementTracks.map((track) => { const tone = trackTone(track.name); const peaks = waveformPeaks(track.buffer, 72); const selected = selectedTrack?.id === track.id; return <div key={track.id} className={`grid min-h-24 grid-cols-[7rem_minmax(0,1fr)] sm:grid-cols-[10rem_minmax(0,1fr)] border-b border-slate-800 ${selected ? "bg-white/[0.05]" : ""}`}><div className="border-r border-slate-800 p-3"><button type="button" onClick={() => setSelectedTrackId(track.id)} className={`w-full rounded-lg border px-2 py-2 text-left ${selected ? `${tone.border} ${tone.fill}` : "border-slate-800 bg-slate-900"}`} aria-pressed={selected}><span className={`block truncate text-sm font-semibold ${tone.text}`}>{track.name}</span><span className="mt-1 block text-[10px] uppercase tracking-wide text-slate-500">{track.id === "original" ? "Audio source" : "Audio region"}</span></button><div className="mt-2 flex gap-1"><button type="button" onClick={() => updateTrack(track.id, { muted: !track.muted })} className={`min-h-8 flex-1 rounded border text-[10px] ${track.muted ? "border-red-400/60 bg-red-400/15 text-red-200" : "border-slate-700 text-slate-400"}`} aria-pressed={track.muted}>M {track.muted ? "on" : "off"}</button><button type="button" onClick={() => updateTrack(track.id, { solo: !track.solo })} className={`min-h-8 flex-1 rounded border text-[10px] ${track.solo ? "border-amber-400/60 bg-amber-400/15 text-amber-200" : "border-slate-700 text-slate-400"}`} aria-pressed={track.solo}>S {track.solo ? "on" : "off"}</button></div></div><button type="button" onClick={() => setSelectedTrackId(track.id)} className={`relative overflow-hidden p-3 text-left ${selected ? "ring-1 ring-inset ring-cyan-400/60" : ""}`} aria-label={`Select ${track.name} audio region`}><div className="absolute inset-y-0 left-0 border-l border-cyan-300/70" style={{ left: `${Math.min(100, playheadSeconds / Math.max(track.buffer.duration, 0.01) * 100)}%` }} /><div className={`flex h-16 items-center gap-[2px] rounded-lg border px-2 ${tone.border} ${tone.fill}`}>{peaks.map((peak, index) => <span key={index} className={`min-w-0 flex-1 rounded-full ${tone.text.replace("text-", "bg-")}`} style={{ height: `${Math.max(8, peak * 100)}%`, opacity: track.muted ? 0.25 : 0.9 }} />)}</div><div className="mt-1 flex justify-between text-[10px] text-slate-500"><span>0:00</span><span>{track.buffer.duration.toFixed(2)} sec · {track.volume}%</span></div></button></div>; }) : <div className="p-10 text-center text-sm text-slate-400">Import an audio source to create the first arrangement region.</div>}</div></div>
      <div className="flex flex-wrap items-center gap-2 border-t border-slate-800 bg-slate-900 px-3 py-3"><Button type="button" className="min-h-11 rounded-full bg-red-600 px-5 hover:bg-red-500" onClick={() => { const audio = audioRef.current; if (!audio || !currentSrc) { setError("Import audio before starting transport."); return; } if (audio.paused) void audio.play(); else audio.pause(); }}>{audioRef.current && !audioRef.current.paused ? "Pause" : "Play"}</Button><Button type="button" variant="outline" className="min-h-11 border-slate-700 bg-slate-900 text-slate-100" onClick={() => { if (audioRef.current) { audioRef.current.currentTime = 0; setPlayheadSeconds(0); } }}>Return to start</Button><label className="ml-auto flex items-center gap-2 text-xs text-slate-400">Timeline zoom <input type="range" min="0.5" max="3" step="0.1" value={timelineZoom} onChange={(event) => setTimelineZoom(Number(event.target.value))} aria-label="Timeline zoom" /></label><span className="text-xs text-slate-400">{playheadSeconds.toFixed(2)}s</span><Button type="button" variant="outline" className="min-h-11 border-slate-700 bg-slate-900 text-slate-100" onClick={() => arrangementPlaying ? stopArrangementPlayback() : void playArrangement()}>{arrangementPlaying ? "Stop arrangement" : "Play arrangement (clips/pan/EQ)"}</Button><Button type="button" variant="outline" className="min-h-11 border-slate-700 bg-slate-900 text-slate-100" onClick={splitSelectedTrack}>Split selected at playhead</Button><Button type="button" variant="outline" className="min-h-11 border-slate-700 bg-slate-900 text-slate-100" onClick={duplicateSelectedTrack}>Duplicate selected track</Button><audio ref={audioRef} src={currentSrc || undefined} preload="metadata" onPlay={handleNativePlay} onPause={handleNativePause} onSeeked={handleNativeSeeked} onTimeUpdate={(event) => setPlayheadSeconds(event.currentTarget.currentTime)} className="sr-only" aria-label="Arrangement transport audio" /></div>
    </div> : null}

    {activeMode === "edit" ? <div className="overflow-hidden rounded-xl border border-slate-700 bg-slate-950 text-slate-100 shadow-xl">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-800 bg-slate-900 px-3 py-3"><Button type="button" variant="ghost" className="min-h-10 text-slate-200" onClick={() => chooseWorkspace("arrangement")}>← Arrangement</Button><div className="min-w-0"><p className="text-[10px] uppercase tracking-[0.18em] text-cyan-300">Track editor</p><h3 className="truncate font-semibold">{selectedTrack?.name ?? "No audio track selected"}</h3></div><span className="ml-auto text-xs text-slate-400">{selectedTrack ? `${selectedTrack.buffer.sampleRate.toLocaleString()} Hz · ${selectedTrack.buffer.numberOfChannels} ch` : "Import a source first"}</span></div>
      <div className="p-3 sm:p-5"><div className="relative overflow-x-auto rounded-lg border border-slate-800 bg-black px-2 py-6" aria-label="Actual decoded audio waveform"><div className="flex h-44 min-w-0 items-center gap-[2px]">{selectedWave.length ? selectedWave.map((peak, index) => <span key={index} className="min-w-0 flex-1 rounded-full bg-gradient-to-t from-emerald-500/60 to-cyan-300" style={{ height: `${Math.max(4, peak * 100)}%` }} />) : <span className="w-full text-center text-sm text-slate-500"></span>}</div><div className="pointer-events-none absolute inset-y-0 border-l-2 border-cyan-300" style={{ left: `${selectedTrack ? Math.min(100, playheadSeconds / Math.max(selectedTrack.buffer.duration, 0.01) * 100) : 0}%` }} /><div className="mt-3 flex min-w-0 justify-between text-[10px] text-slate-500"><span>0:00</span><span /><span>{selectedTrack?.buffer.duration.toFixed(2) ?? "—"}s</span></div></div><div className="mt-4 flex flex-wrap gap-2"><Button type="button" className="min-h-11 bg-red-600 hover:bg-red-500" onClick={() => { if (audioRef.current && currentSrc) void audioRef.current.play(); }}>Play selection</Button><Button type="button" variant="outline" className="min-h-11 border-slate-700 bg-slate-900 text-slate-100" onClick={() => { if (audioRef.current) { audioRef.current.pause(); audioRef.current.currentTime = 0; setPlayheadSeconds(0); } }}>Stop</Button><Button type="button" variant="outline" className="min-h-11 border-slate-700 bg-slate-900 text-slate-100" onClick={() => chooseWorkspace("mixer")}>Open mixer</Button><Button type="button" variant="outline" className="min-h-11 border-slate-700 bg-slate-900 text-slate-100" onClick={splitSelectedTrack}>Split at playhead ({playheadSeconds.toFixed(2)}s)</Button><Button type="button" variant="outline" className="min-h-11 border-slate-700 bg-slate-900 text-slate-100" onClick={duplicateSelectedTrack}>Duplicate track</Button><Button type="button" variant="outline" className="min-h-11 border-slate-700 bg-slate-900 text-slate-100" onClick={() => arrangementPlaying ? stopArrangementPlayback() : void playArrangement()}>{arrangementPlaying ? "Stop arrangement" : "Play arrangement"}</Button></div>
      {selectedTrack ? (() => { const clip = trackClip(selectedTrack); const patchClip = (patch: Partial<Omit<Clip, "id" | "sourceId">>) => updateTrack(selectedTrack.id, { clip: { startSeconds: clip.startSeconds, offsetSeconds: clip.offsetSeconds, durationSeconds: clip.durationSeconds, fadeInSeconds: clip.fadeInSeconds, fadeOutSeconds: clip.fadeOutSeconds, gainDb: clip.gainDb, ...patch } }); return <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Clip edit controls">
        {([["Timeline start (s)", "startSeconds", 0, Math.max(10, selectedTrack.buffer.duration), 0.1], ["Trim start / offset (s)", "offsetSeconds", 0, Math.max(0.1, selectedTrack.buffer.duration - 0.05), 0.1], ["Clip duration (s)", "durationSeconds", 0.05, selectedTrack.buffer.duration, 0.1], ["Fade in (s)", "fadeInSeconds", 0, Math.min(10, clip.durationSeconds), 0.05], ["Fade out (s)", "fadeOutSeconds", 0, Math.min(10, clip.durationSeconds), 0.05], ["Clip gain (dB)", "gainDb", -24, 12, 0.5]] as const).map(([label, key, min, max, step]) => <label key={key} className="text-xs text-slate-300">{label}: {clip[key].toFixed(2)}<input type="range" min={min} max={max} step={step} value={clip[key]} aria-label={label} aria-valuetext={`${clip[key].toFixed(2)}`} onChange={(event) => patchClip({ [key]: Number(event.target.value) })} className="mt-1 block w-full" /></label>)}
        <p className="text-xs text-slate-400 sm:col-span-2 lg:col-span-3">Edits are non-destructive, saved with the project, undoable (Ctrl/Cmd+Z), and applied to arrangement playback, mix preview and WAV export.</p>
      </div>; })() : <p className="mt-4 text-sm text-slate-400">Import audio or separate stems, select a track in Arrangement, then trim, fade and split it here.</p>}
      </div><audio ref={audioRef} src={currentSrc || undefined} preload="metadata" onPlay={handleNativePlay} onPause={handleNativePause} onSeeked={handleNativeSeeked} onTimeUpdate={(event) => setPlayheadSeconds(event.currentTarget.currentTime)} className="sr-only" aria-label="Waveform editor playback" /></div> : null}

    {activeMode === "pads" ? <div className="rounded-xl border border-slate-700 bg-slate-950 p-3 text-slate-100 shadow-xl sm:p-5">
      <div className="flex flex-wrap items-center gap-3"><div><p className="text-[10px] uppercase tracking-[0.18em] text-cyan-300">Performance mode</p><h3 className="font-semibold">Eight source pads</h3></div><Button type="button" variant="outline" className="ml-auto min-h-10 border-slate-700 bg-slate-900 text-slate-100" onClick={() => { padSourceRef.current?.stop(); setActivePad(null); }}>Stop pad</Button></div><div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">{Array.from({ length: 8 }, (_, index) => <button key={index} type="button" onClick={() => void triggerPad(index)} className={`relative aspect-square min-h-28 rounded-xl border p-3 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 ${activePad === index ? "border-white bg-cyan-300/30 shadow-[0_0_28px_rgba(34,211,238,.35)]" : index % 4 === 0 ? "border-emerald-400/60 bg-emerald-400/15" : index % 4 === 1 ? "border-cyan-400/60 bg-cyan-400/15" : index % 4 === 2 ? "border-violet-400/60 bg-violet-400/15" : "border-orange-400/60 bg-orange-400/15"}`} aria-pressed={activePad === index}><span className="block text-lg font-semibold">{String(index + 1).padStart(2, "0")}</span><span className="mt-2 block text-xs text-slate-300">{sourceBuffer ? `${(sourceBuffer.duration * index / 8).toFixed(1)}s → ${(sourceBuffer.duration * (index + 1) / 8).toFixed(1)}s` : "Load source"}</span><span className="absolute bottom-3 left-3 right-3 flex h-6 items-end gap-[2px] opacity-60">{sourceWave.slice(index * 12, index * 12 + 12).map((peak, peakIndex) => <i key={peakIndex} className="flex-1 rounded-full bg-white" style={{ height: `${Math.max(15, peak * 100)}%` }} />)}</span></button>)}</div></div> : null}

    {activeMode === "pads" ? <InstrumentPanel pattern={pattern} onPatternChange={setPattern} onRenderPatternTrack={renderPatternTrack} maxVoices={profileSettings(deviceProfile).maxConcurrentVoices} /> : null}

    {activeMode === "separate" ? <div className="space-y-4">
      <div className="flex flex-wrap gap-2"><Button type="button" className="min-h-14 flex-1 justify-center text-base" onClick={() => void runSeparation()} disabled={!sourceBuffer || working}>{working ? "Separating…" : tracks.length ? "Separate again" : separationMode === "2" ? "Separate into 2 stems" : "Separate into 4 stems"}</Button>{working ? <Button type="button" variant="outline" className="min-h-14" onClick={cancelSeparation}>Cancel</Button> : null}</div>
      {working || progress > 0 ? <div><div className="mb-1 flex justify-between text-xs"><span>{status || "Preparing…"}</span><span>{progress}%</span></div><div className="h-2 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full bg-accent transition-all" style={{ width: `${progress}%` }} /></div></div> : null}
    </div> : null}

    {activeMode === "practice" ? <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={loopEnabled} onChange={(event) => setLoopEnabled(event.target.checked)} /> Loop A–B</label></div>
      <audio ref={audioRef} controls preload="metadata" src={currentSrc || undefined} onPlay={handleNativePlay} onPause={handleNativePause} onSeeked={handleNativeSeeked} onTimeUpdate={() => { const audio = audioRef.current; if (loopEnabled && audio && loopEndNumber > loopStartNumber && audio.currentTime >= loopEndNumber) audio.currentTime = loopStartNumber; }} className="w-full" aria-label="Music Studio playback" />
      <div className="grid gap-3 sm:grid-cols-2"><label className="text-sm">Loop start (seconds)<input type="number" min="0" step="0.1" value={loopStart} onChange={(event) => setLoopStart(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-surface px-3 py-2" /></label><label className="text-sm">Loop end (seconds)<input type="number" min="0" step="0.1" value={loopEnd} onChange={(event) => setLoopEnd(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-surface px-3 py-2" /></label></div>
      <div className="grid gap-4 sm:grid-cols-2"><label className="text-sm">Tempo: {tempo.toFixed(2)}×<input type="range" min="0.5" max="1.5" step="0.05" value={tempo} onChange={(event) => setTempo(Number(event.target.value))} className="mt-2 block w-full" /></label><label className="text-sm">Pitch: {pitch > 0 ? "+" : ""}{pitch} semitones<input type="range" min="-12" max="12" step="1" value={pitch} onChange={(event) => setPitch(Number(event.target.value))} className="mt-2 block w-full" /></label></div>
      <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={!sourceBuffer || working} onClick={() => void exportAtCurrentSettings()}>Export WAV (speed/key)</Button></div>
      <div className="grid gap-3 sm:grid-cols-2"><label className="text-sm">Count-in bars<select value={countInBars} onChange={(event) => setCountInBars(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-surface px-3 py-2"><option value="1">1 bar</option><option value="2">2 bars</option></select></label><label className="text-sm">Metronome BPM<input type="number" min="40" max="240" step="1" value={metronomeBpm} onChange={(event) => setMetronomeBpm(Number(event.target.value) || 120)} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-surface px-3 py-2" /></label></div>
      <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={!sourceBuffer} onClick={() => void startWithCountIn()}>Play with count-in</Button><Button type="button" variant={metronomeOn ? "default" : "outline"} onClick={() => setMetronomeOn((current) => !current)}>{metronomeOn ? "Turn metronome off" : "Metronome on"}</Button><Button type="button" variant="outline" onClick={() => { if (abOriginal) void previewMix(); else setAbOriginal(true); }} disabled={!sourceBuffer || !tracks.length}>{abOriginal ? "A/B original / mix" : "A/B: current mix → original"}</Button><Button type="button" variant="outline" onClick={() => void previewMix()} disabled={!sourceBuffer}>Render mix preview</Button></div>
    </div> : null}

    {activeMode === "mixer" ? <div className="space-y-4">

      {showTracks ? <div className="space-y-3">{tracks.map((track) => <div key={track.id} className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center"><div><div className="flex flex-wrap items-center gap-2"><strong>{track.name}</strong><span className="text-xs text-muted">{track.buffer.duration.toFixed(2)} sec</span></div><label className="mt-2 block text-xs">Volume {track.volume}%<input className="mt-1 block w-full" type="range" min="0" max="150" step="1" value={track.volume} onChange={(event) => updateTrack(track.id, { volume: Number(event.target.value) })} /></label></div><div className="grid gap-2 sm:col-span-3 sm:grid-cols-4">
          <label className="block text-xs">Pan {(track.pan ?? 0) === 0 ? "center" : (track.pan ?? 0) < 0 ? `${Math.round(Math.abs(track.pan ?? 0) * 100)}% left` : `${Math.round((track.pan ?? 0) * 100)}% right`}<input className="mt-1 block w-full" type="range" min="-1" max="1" step="0.05" value={track.pan ?? 0} aria-label={`${track.name} pan`} aria-valuetext={(track.pan ?? 0).toFixed(2)} onChange={(event) => updateTrack(track.id, { pan: Number(event.target.value) })} /></label>
          {([["EQ low", "eqLowDb"], ["EQ mid", "eqMidDb"], ["EQ high", "eqHighDb"]] as const).map(([label, key]) => <label key={key} className="block text-xs">{label} {(track[key] ?? 0).toFixed(0)} dB<input className="mt-1 block w-full" type="range" min="-15" max="15" step="1" value={track[key] ?? 0} aria-label={`${track.name} ${label}`} aria-valuetext={`${(track[key] ?? 0).toFixed(0)} decibels`} onChange={(event) => updateTrack(track.id, { [key]: Number(event.target.value) })} /></label>)}
        </div><label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={track.muted} onChange={(event) => updateTrack(track.id, { muted: event.target.checked })} /> Mute</label><label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={track.solo} onChange={(event) => updateTrack(track.id, { solo: event.target.checked })} /> Solo</label><Button type="button" size="sm" variant="outline" onClick={() => void sendStemToLiveVideo(track)} title={`Open ${track.name} in Live Video Studio`}>Send to Live Video</Button></div>)}</div> : null}
      <label className="block text-sm">Master volume: {masterVolume}% (through a -1 dBFS limiter)<input className="mt-2 block w-full" type="range" min="0" max="125" step="1" value={masterVolume} aria-label="Master volume percent" aria-valuetext={`${masterVolume} percent`} onChange={(event) => setMasterVolume(Number(event.target.value))} /></label>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm">Export bit depth<select value={exportBitDepth} onChange={(event) => setExportBitDepth(Number(event.target.value) as 16 | 24)} className="ml-2 min-h-11 rounded-lg border border-border bg-surface px-2" aria-label="WAV export bit depth"><option value={16}>16-bit</option><option value={24}>24-bit</option></select></label>
        <label className="text-sm">Export sample rate<select value={exportSampleRate} onChange={(event) => setExportSampleRate(Number(event.target.value))} className="ml-2 min-h-11 rounded-lg border border-border bg-surface px-2" aria-label="WAV export sample rate"><option value={0}>Source rate</option><option value={44100}>44.1 kHz</option><option value={48000}>48 kHz</option></select></label>
        {mixLoudness ? <p className="text-xs text-muted" role="status">{mixLoudness}</p> : null}
      </div>
      <p className="text-xs text-muted">Pan, EQ, clip trims and fades apply to arrangement playback, rendered preview and WAV export. The live stretch mixer applies volume/mute/solo/tempo/key in real time.</p>
      <div className="flex flex-wrap gap-2"><Button type="button" variant={liveMixerPlaying ? "default" : "outline"} disabled={!sourceBuffer} onClick={() => liveMixerPlaying ? stopLiveMixer() : void startLiveMixer()}>{liveMixerPlaying ? "Stop live mixer" : "Play live mixer"}</Button><Button type="button" variant="outline" disabled={!sourceBuffer} onClick={() => void previewMix()}>Render mix preview</Button><Button type="button" disabled={!sourceBuffer} onClick={() => void exportMix(false, false)}>Export custom mix WAV</Button>{tracks.length ? <><Button type="button" variant="outline" onClick={() => void exportAllStemsZip()}>Download all stems (ZIP)</Button><Button type="button" variant="ghost" onClick={() => { for (const track of tracks) downloadBlob(audioBufferToWav(track.buffer), `env-${track.name.toLowerCase()}.wav`); }}>Export stems individually</Button></> : null}</div>
    </div> : null}

    {activeMode === "duet" ? <div className="space-y-4">
      <StudioPresetPicker selectedId={duetStudioPresetId} disabled={recording} onSelect={applyDuetStudioPreset} />
      <label className="block text-sm">Latency calibration offset: {latencyOffsetMs} ms<input type="range" min="0" max="500" step="5" value={latencyOffsetMs} aria-label="Recording latency calibration offset in milliseconds" aria-valuetext={`${latencyOffsetMs} milliseconds`} onChange={(event) => setLatencyOffsetMs(Number(event.target.value))} className="mt-1 block w-full" /><span className="text-xs text-muted">If takes land late against the backing track (common with Bluetooth), increase this; it shifts new takes earlier. Wired headphones are still recommended.</span></label>
      <div className="flex gap-2"><Button type="button" className="min-h-12 flex-1 justify-center" disabled={!sourceBuffer || recording} onClick={() => void startRecording()}>Record vocal take</Button><Button type="button" variant="outline" disabled={!recording} onClick={stopRecording}>Stop recording</Button></div>
      <div><div className="mb-1 flex justify-between text-xs"><span>Microphone peak</span><span>{Math.round(micLevel * 100)}%</span></div><div className="h-2 overflow-hidden rounded-full bg-surface-2"><div className={`h-full transition-all ${micLevel > 0.92 ? "bg-red-500" : "bg-accent"}`} style={{ width: `${Math.min(100, micLevel * 100)}%` }} /></div>{micLevel > 0.92 ? <p className="mt-1 text-xs text-red-600">Too loud</p> : null}</div>
      {takes.length ? <div className="space-y-2">{takes.map((take) => <div key={take.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3"><div><strong className="text-sm">{take.name}</strong><p className="text-xs text-muted">{take.startAt.toFixed(2)} s</p></div><div className="flex gap-2"><audio src={take.url} controls className="dark:[color-scheme:dark] max-w-[180px]" aria-label={`Playback for ${take.name}`} /><Button size="sm" variant="outline" onClick={() => downloadBlob(take.blob, `${take.name.toLowerCase().replaceAll(" ", "-")}.${take.blob.type.includes("wav") ? "wav" : take.blob.type.includes("ogg") ? "ogg" : "webm"}`)}>Save take</Button><Button size="sm" variant="ghost" onClick={() => void removeTake(take)}>Remove</Button></div></div>)}</div> : null}
      <div className="flex flex-wrap gap-2"><Button type="button" disabled={!sourceBuffer} onClick={() => void exportMix(false)}>Export duet mix WAV</Button><Button type="button" variant="outline" disabled={!sourceBuffer || working} onClick={() => void exportAtCurrentSettings()}>Export WAV (speed/key)</Button></div>
      <ToolGrid columns={4}>
        <ToolTile icon={<Waves size={22} />} label="Noise" active={duetChain.noise.enabled} onClick={() => setSheet("noise")} />
        <ToolTile icon={<Sparkles size={22} />} label="Tune" active={duetChain.tune.enabled} onClick={() => setSheet("tune")} />
        <ToolTile icon={<Music2 size={22} />} label="Styles" onClick={() => setSheet("styles")} />
        <ToolTile icon={<Headphones size={22} />} label="Monitor" active={duetMonitorMic} onClick={() => setSheet("monitor")} />
      </ToolGrid>
    </div> : null}

    {activeMode === "karaoke" ? <div className="space-y-3">

      <textarea value={lyrics} onChange={(event) => setLyrics(event.target.value)} rows={5} className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm" placeholder="Lyrics" aria-label="Karaoke lyrics" />
      {lyrics.trim() ? <div className="max-h-52 overflow-auto rounded-lg bg-surface-2 p-3 text-sm" aria-label="Karaoke lyrics with current line highlighted">{lyrics.split("\n").map((line, index, lines) => { const active = sourceBuffer ? Math.min(lines.length - 1, Math.floor(playheadSeconds / Math.max(sourceBuffer.duration, 0.01) * lines.length)) === index : false; return <p key={index} aria-current={active ? "true" : undefined} className={active ? "rounded bg-accent-soft px-1 font-semibold" : "px-1 text-muted"}>{line || "\u00a0"}</p>; })}<p className="mt-2 text-xs text-muted">Lines are highlighted evenly across the song length (no per-line timing yet) — press play and sing along.</p></div> : null}
      <div className="flex flex-wrap gap-2"><Button type="button" disabled={!tracks.length} onClick={() => void previewMix(true)}>Preview instrumental only</Button><Button type="button" disabled={!tracks.length} onClick={() => void exportMix(true, false)}>Export karaoke instrumental WAV</Button><button type="button" onClick={() => setActiveMode("separate")} className="inline-flex min-h-10 items-center rounded-lg border border-border px-3 py-2 text-sm hover:bg-surface-2">Open separator</button></div>
    </div> : null}
    </div>
    </ToolBody>
    {sheet === "analysis" && analysis ? <Sheet title="Tempo & key" onClose={closeSheet}>
      <SongAnalysisPanel analysis={analysis} fileName={file?.name} playheadSeconds={playheadSeconds} metronomeBpm={metronomeBpm} onUseTempo={(bpm) => setMetronomeBpm(Math.round(bpm))} onSeek={seekTo} melodyBuffer={melodySource?.buffer ?? null} melodyFromStem={melodySource?.fromStem ?? false} />
    </Sheet> : null}
    {sheet === "noise" ? <Sheet title="Noise" onClose={closeSheet}><NoiseCleanupPanel config={duetChain} disabled={recording} meters={duetMeters} onChange={(next) => setDuetChain(normalizeVoiceChainConfig(next))} /></Sheet> : null}
    {sheet === "tune" ? <Sheet title="Tune" onClose={closeSheet}><AutoPitchPanel config={duetChain} disabled={recording} meters={duetMeters} onChange={(next) => setDuetChain(normalizeVoiceChainConfig(next))} /></Sheet> : null}
    {sheet === "styles" ? <Sheet title="Styles" onClose={closeSheet}><div className="grid gap-3 sm:grid-cols-2">{VOCAL_PRESETS.map((preset) => <button key={preset.id} type="button" disabled={!preset.available || recording} onClick={() => chooseDuetPreset(preset.id)} aria-pressed={duetPresetId === preset.id} className={`min-h-11 rounded-lg border p-3 text-left ${duetPresetId === preset.id ? "border-accent bg-accent-soft" : "border-border hover:bg-surface-2"} ${!preset.available ? "cursor-not-allowed opacity-60" : ""}`}><strong className="block text-sm">{preset.label}</strong></button>)}</div></Sheet> : null}
    {sheet === "monitor" ? <Sheet title="Monitor" onClose={closeSheet}><label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="mt-1" checked={duetMonitorMic} disabled={recording} onChange={(event) => setDuetMonitorMic(event.target.checked)} /><span>Monitor my voice live</span></label></Sheet> : null}
    {sheet === "info" ? <Sheet title="Info" onClose={closeSheet}>
      <p className="text-sm leading-relaxed text-muted">Local ONNX model · WebGPU when available, WASM fallback · overlap-blended chunks to reduce edge discontinuities.</p>
      <p className="text-sm leading-relaxed text-muted">The first model download is approximately 166 MB and may be cached by your browser. Memory-aware duration limits are conservative: around 45–75 seconds on lower-memory phones, 1–2 minutes on many devices, and up to 4 minutes on higher-memory desktops. The approximate working-set estimate excludes extra model runtime/GPU allocations and cannot guarantee that memory pressure will not occur. The synthesized demo is only for testing practice/mixing controls, not separation quality.</p>
      <p className="text-sm leading-relaxed text-muted">Microphone audio is kept locally. Takes are saved in this browser when IndexedDB storage is available and are restored when you select the same source file again. Browser data can be cleared or evicted, so download important takes as a backup. Wired headphones are recommended to avoid feedback.</p>
      <p className="text-xs leading-relaxed text-muted">Separation model source: StemSplit Demucs ONNX browser model. Local audio is not sent to enV servers by this workflow. The downloaded runtime/model are third-party assets requested from their published CDNs; the first model download is large. Results are best-effort and should be checked before commercial use.</p>
    </Sheet> : null}

  </ToolFrame>;
}
