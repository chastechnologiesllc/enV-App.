import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useToolExecutionTelemetry } from "@/components/tools/tool-execution-context";
import { ArrowUp, Captions, Check, ChevronLeft, Copy, Download, FolderOpen, Image as ImageIcon, Maximize2, Mic, Pause, Play, Plus, Save, Sparkles, Trash2, Upload, Volume2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { libraryLookup } from "@/lib/scene-studio/assets";
import type { AssetManifest } from "@/lib/scene-studio/assets";
import { ALLOWED_EXTENSIONS, BUNDLE_LIMITS, checkLooseFile, readBundle } from "@/lib/scene-studio/bundle";
import { extractPdfTextLocally } from "@/lib/a-book/pdf-reader";
import { docxToText } from "@/lib/documents/local-document";
import { attachUploadedMediaToScene } from "@/lib/scene-studio/input-context";
import { forgetRecentProject, listRecentProjects, loadRecentProject, rememberRecentProject } from "@/lib/scene-studio/recent-projects";
import type { RecentSceneProject } from "@/lib/scene-studio/recent-projects";
import { deflateRaw, inflateRaw } from "@/lib/scene-studio/bundle-streams";
import { captionGroups, toSrt } from "@/lib/scene-studio/captions";
import { directScene } from "@/lib/scene-studio/director";
import { withSimReference } from "@/lib/scene-studio/physics-session";
import { openProject, saveProject } from "@/lib/scene-studio/project";
import { buildCombinedAiInstructions, buildFixRequest } from "@/lib/scene-studio/prompt";
import { listBlobZip, MEDIA_ZIP_LIMITS, readBlobZipEntry, writeBlobZip } from "@/lib/scene-studio/blob-zip";
import { arrangePackage, isArrangerTextFile } from "@/lib/scene-studio/media-package";
import { chooseSceneFile, documentTextFiles, readPackageScene, referenceBlock, withoutReferences } from "@/lib/scene-studio/package-scene";
import type { PackageFile } from "@/lib/scene-studio/media-package";
import { guessMediaKind, naturalCompare, sceneUsesMedia } from "@/lib/scene-studio/media-refs";
import { DEPTH_MOVES, RESTYLE_NAMES, type DepthMove, type MediaInfoMap, type RestyleName } from "@/lib/scene-studio/media-types";
import { requestedDepth, storyDepth, withStoryDepth } from "@/lib/scene-studio/depth-request";
import { requestedLook, storyLook, withStoryLook } from "@/lib/scene-studio/restyle-words";
import { LIMITS } from "@/lib/scene-studio/constants";
import { noticesFromFlash } from "@/lib/scene-studio/notice-groups";
import { subscribeModelDownloads } from "@/lib/scene-studio/asset-catalog";
import type { ModelDownloadProgress } from "@/lib/scene-studio/asset-catalog";
import type { Notice } from "@/lib/scene-studio/notice-groups";
import { effectiveMedia } from "@/lib/scene-studio/sequence-plan";
import { getSceneStudioSound, sceneStudioSoundByFile, sceneStudioSoundLabel, sceneStudioSoundTrackId } from "@/lib/scene-studio/sound-library";
import type { SceneStudioSoundEntry } from "@/lib/scene-studio/sound-library";
import { analyseScene, downloadName, EXAMPLE_SCENES, extraNotes, fileSizeLabel, issueSummary, timeLabel } from "@/lib/scene-studio/studio-session";
import type { SceneAnalysis } from "@/lib/scene-studio/studio-session";
import { cleanSceneJsonText, isJsonDocumentText, isSceneJsonText, looksLikeJsonText, normalizeSceneJsonText } from "@/lib/scene-studio/validate";
import type { Quality } from "@/lib/scene-studio/types";
import { viewerCheck, viewerSummary } from "@/lib/scene-studio/viewer-lint";
import assetManifestJson from "../../../apps/shared/scene-studio/asset-manifest.json";
import type { VoiceController, VoiceState } from "@/lib/scene-studio/voice-controller";
import { exportSceneVideo } from "./scene-studio-runtime";
import { probeAll } from "./scene-studio-probe";
import { MediaStrip } from "./scene-studio-strip";
import { NOTICE_BAR_SLOT_REM, NoticeBar } from "./scene-studio-notices";
import type { StripItem } from "./scene-studio-strip";
import type { Probed } from "./scene-studio-probe";
import type { MediaBlobs } from "./scene-studio-media";
import type { VoiceEngine } from "@/lib/scene-studio/voice";
import type { VideoExportResult } from "./scene-studio-runtime";
import { playbackOf, useSimulation } from "./scene-studio-physics";
import type { SimulationState } from "./scene-studio-physics";
import { useVoiceController, VoiceControls, testVoicePlayback } from "./scene-studio-voice";
import { SoundLibraryPicker } from "./scene-studio-sounds";

const manifest = assetManifestJson as unknown as AssetManifest;
const library = libraryLookup(manifest);

type Message = { kind: "ok" | "problem"; text: string };

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

function saveBytes(bytes: Uint8Array | Blob, fileName: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

  
const extensionOf = (name: string): string => {
  const base = name.slice(name.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : "";
};

const mediaMime = (name: string): string => {
  const ext = extensionOf(name);
  const types: Record<string, string> = {
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp",
    gif: "image/gif", bmp: "image/bmp", avif: "image/avif",
    mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm",
    wav: "audio/wav", mp3: "audio/mpeg", ogg: "audio/ogg", m4a: "audio/mp4",
    aac: "audio/aac", flac: "audio/flac", opus: "audio/ogg", pdf: "application/pdf",
  };
  return types[ext] ?? "application/octet-stream";
};

async function makeVideoPoster(name: string, bytes: Uint8Array): Promise<{ name: string; bytes: Uint8Array } | null> {
  const sourceUrl = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mediaMime(name) }));
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "metadata";
  const waitFor = (eventName: "loadedmetadata" | "seeked"): Promise<void> => new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => reject(new Error("Video frame extraction timed out.")), 12000);
    const done = () => { window.clearTimeout(timeout); resolve(); };
    const fail = () => { window.clearTimeout(timeout); reject(new Error("The video frame could not be decoded.")); };
    video.addEventListener(eventName, done, { once: true });
    video.addEventListener("error", fail, { once: true });
  });
  try {
    video.src = sourceUrl;
    const metadata = waitFor("loadedmetadata");
    video.load();
    await metadata;
    if (!(video.videoWidth > 0 && video.videoHeight > 0)) return null;
    if (Number.isFinite(video.duration) && video.duration > 0.2) {
      const seek = waitFor("seeked");
      video.currentTime = Math.min(1, video.duration / 4);
      await seek;
    }
    const scale = Math.min(1, 1280 / video.videoWidth, 1280 / video.videoHeight);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const poster = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!poster) return null;
    const stem = name.replace(/\.[^.]+$/, "");
    return { name: stem + "-frame.png", bytes: new Uint8Array(await poster.arrayBuffer()) };
  } catch {
    return null;
  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(sourceUrl);
  }
}


/** A phone with 4 GB of memory or less (the browser rounds this down, so an unknown device counts as roomy). */
const lowMemoryDevice = (): boolean => typeof navigator !== "undefined" && ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <= 4;

/** The most the added photos, clips and sounds may weigh together. They are kept as files, not in memory, so this is a storage limit. */
const MEDIA_TOTAL_BYTES = 6 * 1024 * 1024 * 1024;
const TEXT_EXTENSIONS = ["txt", "md", "csv", "tsv", "json", "xml", "yaml", "yml", "css", "js", "ts", "sql", "log", "ini", "toml", "sh"];
const isMediaName = (name: string): boolean => guessMediaKind(name) !== undefined;

const PICKABLE = ".glb,.png,.jpg,.jpeg,.webp,.gif,.bmp,.avif,.hdr,.wav,.mp3,.ogg,.m4a,.aac,.flac,.opus,.txt,.md,.csv,.tsv,.json,.jsonc,.json5,.xml,.yaml,.yml,.css,.js,.ts,.sql,.log,.ini,.toml,.sh,.pdf,.docx,.mp4,.mov,.m4v,.webm,.zip";

// ---- video build ------------------------------------------------------------------------------

const VIDEO_BUILD_STAGES = [
  "Checking that this device can make the video",
  "Preparing the voice and sound",
  "Getting the scene ready",
  "Making the video",
] as const;

type VoiceBuildProgress = {
  phase: "speech";
  completed: number;
  total: number;
  label: string;
};

/** The drawn looks by the names people know them by, for the + menu. */
const LOOK_LABELS: Record<Exclude<RestyleName, "none">, string> = {
  cartoon: "Cartoon",
  anime: "Anime",
  flat: "2D flat colour",
  comic: "Comic",
  watercolour: "Watercolour",
  oil: "Oil painting",
  popart: "Pop art",
  pixel: "Pixel art",
  neon: "Neon",
  chalk: "Chalkboard",
  pencil: "Pencil",
  ink: "Ink",
  line: "1D line art",
};

/** The 2.5D camera moves, for the + menu. */
const DEPTH_LABELS: Record<Exclude<DepthMove, "none">, string> = {
  orbit: "Orbit",
  sway: "Side to side",
  push: "Push in",
  rise: "Rise",
};

function SceneBuildPanel({
  analysis,
  files,
  media,
  projectName,
  voice,
  simulation,
  autoStart,
  canStart,
  reviewStatus,
  reviewDetails,
  fileNotices,
}: {
  analysis: SceneAnalysis;
  files: ReadonlyMap<string, Uint8Array>;
  /** Loose photos, clips and sounds, kept as the files the person picked (never copied into memory). */
  media: MediaBlobs;
  projectName: string;
  voice: VoiceController | null;
  simulation: SimulationState;
  autoStart: boolean;
  canStart: boolean;
  reviewStatus: string;
  reviewDetails: string[];
  /** Notes about the person's files (not used, matched to another name, shown as a grid...). */
  fileNotices: readonly string[];
}) {
  const telemetry = useToolExecutionTelemetry();
  const scene = analysis.scene;
  const [running, setRunning] = useState<{ stage: string; done: number; total: number } | null>(null);
  const [result, setResult] = useState<(VideoExportResult & { url: string; name: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [voiceState, setVoiceState] = useState<VoiceState | null>(voice?.state ?? null);
  const [voiceProgress, setVoiceProgress] = useState<VoiceBuildProgress | null>(null);
  const [depthProgress, setDepthProgress] = useState<{ label: string; count?: string } | null>(null);
  const [playing, setPlaying] = useState(false);
  const [playhead, setPlayhead] = useState(0);
  const [duration, setDuration] = useState(scene?.settings.duration ?? analysis.frameCount / Math.max(1, scene?.settings.fps ?? 30));
  const abortRef = useRef<AbortController | null>(null);
  const resultUrl = useRef<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const autoStarted = useRef(false);
  const stageStarted = useRef(Date.now());
  const [waited, setWaited] = useState(0);
  const [models, setModels] = useState<ModelDownloadProgress>({ started: 0, finished: 0 });

  useEffect(() => {
    if (!voice) {
      setVoiceState(null);
      return;
    }
    setVoiceState(voice.state);
    return voice.subscribe(setVoiceState);
  }, [voice]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
      if (resultUrl.current) URL.revokeObjectURL(resultUrl.current);
    },
    [],
  );

  // a step that takes a while must show it is alive: seconds waited, and the 3D models as they download
  const runningStage = running?.stage ?? null;
  useEffect(() => {
    if (runningStage === null || runningStage === VIDEO_BUILD_STAGES[3]) {
      setWaited(0);
      return;
    }
    const timer = window.setInterval(() => setWaited(Math.floor((Date.now() - stageStarted.current) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [runningStage]);
  const isRunning = runningStage !== null;
  useEffect(() => {
    if (!isRunning) return;
    return subscribeModelDownloads(setModels);
  }, [isRunning]);

  const start = useCallback(async () => {
    if (!scene || !analysis.ok || simulation.status === "baking" || running) return;
    if (analysis.spokenLines.length > 0 && !voice) {
      setError("Scene Studio is still initializing its local voice controller. Try Build again in a moment.");
      telemetry?.finish("failure", "VOICE_CONTROLLER_NOT_READY");
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setError(null);
    setVoiceProgress(null);
    setDepthProgress(null);
    setResult(null);
    setPlaying(false);
    setPlayhead(0);
    setDuration(scene.settings.duration);
    if (resultUrl.current) {
      URL.revokeObjectURL(resultUrl.current);
      resultUrl.current = null;
    }
    stageStarted.current = Date.now();
    setRunning({ stage: VIDEO_BUILD_STAGES[0], done: 0, total: analysis.frameCount });
    try {
      let activeVoice: VoiceEngine | undefined;
      if (voice && analysis.spokenLines.length > 0 && voice.currentPreference.enabled) {
        // The input screen has installed and tested the model plus one default
        // voice before allowing navigation here. Never download optional voice packs
        // from inside the video-rendering phase.
        activeVoice = voice.engine();
        if (!activeVoice) {
          throw new Error(
            `The local voice engine is not ready. Return to the scene input, retry Voice setup, and build again. No silent video was exported.`,
          );
        }
        setVoiceProgress({
          phase: "speech",
          completed: 0,
          total: analysis.spokenLines.length,
          label: "Preparing spoken dialogue…",
        });
      }
      const made = await exportSceneVideo({
        scene,
        plans: analysis.plans,
        files,
        plan: analysis.sequence,
        blobs: media,
        lowMemory: lowMemoryDevice(),
        lines: analysis.spokenLines,
        voice: activeVoice,
        sim: playbackOf(simulation) ?? undefined,
        signal: controller.signal,
        onStage: (stage) => {
          stageStarted.current = Date.now();
          setRunning((state) => ({ stage, done: 0, total: state?.total ?? analysis.frameCount }));
        },
        onProgress: (done, total) => setRunning((state) => ({ stage: state?.stage ?? VIDEO_BUILD_STAGES[3], done, total })),
        onDepth: (label, count) => setDepthProgress(label ? { label, count } : null),
        onVoiceProgress: (completed, total, speaker, text) => setVoiceProgress({
          phase: "speech",
          completed,
          total,
          label: `${speaker}: ${text.slice(0, 42)}`,
        }),
      });
      const url = URL.createObjectURL(made.file);
      resultUrl.current = url;
      setResult({ ...made, url, name: downloadName(projectName, "mp4") });
      telemetry?.finish("success");
    } catch (cause) {
      if (cause instanceof Error && cause.name === "AbortError") {
        setError("Build cancelled.");
        telemetry?.finish("cancelled", "VIDEO_EXPORT_CANCELLED");
      } else {
        setError(errorText(cause));
        telemetry?.finish("failure", "VIDEO_EXPORT_FAILED");
      }
    } finally {
      voice?.releaseRuntime();
      setRunning(null);
      abortRef.current = null;
    }
  }, [analysis, files, media, projectName, running, scene, simulation, telemetry, voice]);

  useEffect(() => {
    if (!autoStart || !canStart || autoStarted.current || (analysis.spokenLines.length > 0 && !voice)) return;

    // TanStack/React development StrictMode replays mount effects as setup -> cleanup -> setup.
    // Starting the async build synchronously here lets the first (simulated) cleanup abort its
    // AbortController, while autoStarted remains true and prevents the replay from starting again.
    // Defer one task so the simulated cleanup cancels only the first scheduled start; the real
    // mounted effect then starts exactly once. A genuine unmount still cancels the pending task.
    let active = true;
    const timer = window.setTimeout(() => {
      if (!active || autoStarted.current) return;
      autoStarted.current = true;
      void start();
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [analysis.spokenLines.length, autoStart, canStart, start, voice]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const update = () => {
      setPlayhead(Number.isFinite(video.currentTime) ? video.currentTime : 0);
      setDuration(Number.isFinite(video.duration) && video.duration > 0 ? video.duration : (scene?.settings.duration ?? 0));
    };
    video.addEventListener("timeupdate", update);
    video.addEventListener("durationchange", update);
    video.addEventListener("loadedmetadata", update);
    return () => {
      video.removeEventListener("timeupdate", update);
      video.removeEventListener("durationchange", update);
      video.removeEventListener("loadedmetadata", update);
    };
  }, [result?.url, scene?.settings.duration]);

  const renderingFrames = running?.stage === VIDEO_BUILD_STAGES[3];
  const percent = result
    ? 100
    : renderingFrames && running && running.total > 0
      ? Math.min(99, Math.floor((running.done / running.total) * 100))
      : null;
  const stageLabel = running?.stage === VIDEO_BUILD_STAGES[0]
    ? "Starting"
    : running?.stage === VIDEO_BUILD_STAGES[1]
      ? "Voice"
      : running?.stage === VIDEO_BUILD_STAGES[2]
        ? "Preparing"
        : running
          ? "Rendering"
          : "Preparing";
  const downloadingModels = running?.stage === VIDEO_BUILD_STAGES[2] && models.finished < models.started;
  const waitedSuffix = waited >= 10 ? " · " + waited + " s" : "";
  const depthStage = running?.stage === VIDEO_BUILD_STAGES[2] ? depthProgress : null;
  const voiceStageDetail = running?.stage === VIDEO_BUILD_STAGES[1]
    ? voiceProgress?.label ?? "Preparing spoken dialogue…"
    : null;
  const voiceStageCount = running?.stage === VIDEO_BUILD_STAGES[1] && voiceProgress && voiceProgress.total > 0
    ? `${voiceProgress.completed}/${voiceProgress.total}`
    : voiceState?.status === "installing" && voiceState.fraction > 0
      ? `${Math.round(voiceState.fraction * 100)}%`
      : null;

  const togglePlayback = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void video.play().catch((cause: unknown) => setError(errorText(cause)));
    } else {
      video.pause();
    }
  };

  const details = [
    ...reviewDetails,
    ...(result?.notes ?? []),
    ...(result?.silent ? ["This video has no sound."] : []),
    ...(error ? [error] : []),
    ...(voice?.state.status === "failed" ? [voice.state.message] : []),
  ];
  const uniqueDetails = [...new Set(details.filter(Boolean))];
  // a photo or clip this device could not open shows as a grey card: say so where the person looks, not only in the details
  const pictureProblems = [...new Set((result?.notes ?? []).filter((note) => /^The (?:picture|clip) "/.test(note)))];
  // a 3D model that could not be downloaded changes how the scene looks (a simpler shape is used): say so, with the reason
  const modelProblems = [...new Set((result?.notes ?? []).filter((note) => /^3D models could not be downloaded/.test(note)))];
  // everything the build has to say goes in one bar under the video, above the play / export row
  const buildNotices: Notice[] = [
    ...(!result && error
      ? error === "Build cancelled."
        ? [{ kind: "note", heading: "Build cancelled", text: "Nothing was saved. Tap Retry to build again." } satisfies Notice]
        : noticesFromFlash("problem", error).map((notice): Notice => ({ ...notice, heading: "Build failed", dismissible: false }))
      : []),
    ...(voice?.state.status === "failed" ? [{ kind: "problem", heading: "Voice", text: voice.state.message } satisfies Notice] : []),
    ...pictureProblems.map((text): Notice => ({ kind: "problem", heading: "Photos or clips", text })),
    ...modelProblems.map((text): Notice => ({ kind: "problem", heading: "3D models", text })),
    ...fileNotices.map((text): Notice => ({ kind: "note", heading: "About your files", text })),
  ];

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-[var(--shadow-border)]" aria-label="Scene Studio build">
      <style>{`
        @keyframes envSceneShimmer {
          from { transform: translateX(-125%) skewX(-14deg); }
          to { transform: translateX(320%) skewX(-14deg); }
        }
        .env-scene-shimmer::after {
          content: '';
          position: absolute;
          top: -35%;
          bottom: -35%;
          left: 0;
          width: 38%;
          background: linear-gradient(90deg, transparent, rgba(255,255,255,.22), transparent);
          animation: envSceneShimmer 1.7s ease-in-out infinite;
          pointer-events: none;
        }
        @media (prefers-reduced-motion: reduce) {
          .env-scene-shimmer::after { animation: none; }
        }
      `}</style>

      <div className="relative overflow-hidden bg-black" style={scene ? { aspectRatio: String(scene.settings.width) + " / " + String(scene.settings.height) } : { aspectRatio: "16 / 9" }}>
        {result ? (
          <video
            key={result.url}
            ref={videoRef}
            src={result.url}
            playsInline
            preload="metadata"
            className="absolute inset-0 h-full w-full bg-black object-contain"
            aria-label="Scene video"
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onTimeUpdate={(event) => setPlayhead(event.currentTarget.currentTime)}
            onLoadedMetadata={(event) => {
              const value = event.currentTarget.duration;
              if (Number.isFinite(value) && value > 0) setDuration(value);
            }}
          />
        ) : (
          <div className="env-scene-shimmer absolute inset-0 overflow-hidden bg-[linear-gradient(120deg,#080b10_0%,#171d27_42%,#202b39_50%,#101722_68%,#07090d_100%)]">
            <div className="absolute inset-0 animate-pulse bg-[radial-gradient(ellipse_at_25%_25%,rgba(255,255,255,.09),transparent_45%),radial-gradient(ellipse_at_75%_80%,rgba(31,190,159,.12),transparent_46%)]" />
            <div className="absolute bottom-3 left-3 max-w-[72%] truncate rounded-full bg-black/55 px-3 py-1.5 text-xs font-medium text-white/75">
              {error ? "Failed" : voiceStageDetail ?? (depthStage?.label ?? (downloadingModels ? "Downloading 3D models…" : stageLabel)) + waitedSuffix}
            </div>
            <div
              className="absolute bottom-3 right-3 rounded-full bg-black/75 px-3 py-1.5 text-sm font-semibold tabular-nums text-white"
              role="progressbar"
              aria-label="Video build progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent ?? undefined}
            >
              {voiceStageCount ?? depthStage?.count ?? (downloadingModels ? `${models.finished}/${models.started}` : percent === null ? "Preparing" : `${percent}%`)}
            </div>
            {running && (
              <Button
                size="sm"
                variant="ghost"
                className="absolute right-3 top-3 h-10 w-10 rounded-full bg-black/45 p-0 text-white hover:bg-black/70 hover:text-white"
                aria-label="Cancel build"
                onClick={() => abortRef.current?.abort()}
              >
                <X className="size-5" />
              </Button>
            )}
            {error && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/55">
                <Button size="sm" variant="outline" onClick={() => void start()}>Retry</Button>
              </div>
            )}
          </div>
        )}
      </div>

      {buildNotices.length > 0 && (
        <div className="border-t border-border px-3 py-2 sm:px-4">
          <NoticeBar placement="above" panelClassName="max-h-[min(18rem,45vh)]" notices={buildNotices} />
        </div>
      )}

      {result && (
        <>
          <div className="flex min-h-12 items-center gap-3 border-t border-border px-3 py-2 sm:px-4">
            <Button
              size="sm"
              variant="secondary"
              className="h-10 w-10 shrink-0 rounded-full p-0"
              aria-label={playing ? "Pause video" : "Play video"}
              onClick={togglePlayback}
            >
              {playing ? <Pause className="size-5" /> : <Play className="size-5" />}
            </Button>
            <span className="text-sm tabular-nums text-muted" aria-live="off">{timeLabel(playhead)} / {timeLabel(duration)}</span>
            <div className="ml-auto">
              <Button size="sm" onClick={() => saveBytes(result.file, result.name, "video/mp4")}>
                <Download /> Export
              </Button>
            </div>
          </div>

          <div className="space-y-2 border-t border-border px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-fg">Scene review</h3>
              <span className="text-xs text-muted">{reviewStatus}</span>
            </div>
          </div>

          <details className="border-t border-border px-4 py-3 text-sm">
            <summary className="cursor-pointer select-none font-medium text-muted">Details</summary>
            {uniqueDetails.length > 0 && (
              <ul className="mt-2 space-y-2 text-xs text-muted">
                {uniqueDetails.map((detail, index) => <li key={index}>{detail}</li>)}
              </ul>
            )}
          </details>
        </>
      )}

      {!result && error && (
        <details className="border-t border-border px-4 py-3 text-sm">
          <summary className="cursor-pointer select-none font-medium text-muted">Details</summary>
          <p className="mt-2 whitespace-pre-wrap text-xs text-muted">{error}</p>
        </details>
      )}
    </section>
  );
}

// ---- the screen ------------------------------------------------------------------------------

// ---- the screen ------------------------------------------------------------------------------
// ---- the screen ------------------------------------------------------------------------------

export function SceneStudioEngine() {
  const telemetry = useToolExecutionTelemetry();
  const [text, setText] = useState("");
  /** The drawn look picked in the + menu, used when the story is next arranged. A story already in the box is changed directly. */
  const [chosenLook, setChosenLook] = useState<RestyleName | "">("");
  /** The 2.5D camera picked in the + menu, kept and applied the same way as the look. */
  const [chosenDepth, setChosenDepth] = useState<DepthMove | "">("");
  const [analysisText, setAnalysisText] = useState("");
  const [files, setFiles] = useState<ReadonlyMap<string, Uint8Array>>(() => new Map());
  const [recentProjects, setRecentProjects] = useState<RecentSceneProject[]>([]);
  const [media, setMedia] = useState<ReadonlyMap<string, Blob>>(() => new Map());
  const [mediaMeta, setMediaMeta] = useState<ReadonlyMap<string, Probed>>(() => new Map());
  const [expandedFile, setExpandedFile] = useState<string | null>(null);
  const [projectName, setProjectName] = useState("my-scene");
  const [previewQuality, setPreviewQuality] = useState<Quality>("medium");
  const [message, setMessage] = useState<Message | null>(null);
  const [copied, setCopied] = useState<"fix" | null>(null);
  const [made, setMade] = useState<{ summary: string; notes: string[] } | null>(null);
  const [view, setView] = useState<"compose" | "build">("compose");
  const [buildAttempt, setBuildAttempt] = useState(0);
  const [attachmentMenuOpen, setAttachmentMenuOpen] = useState(false);
  const [voiceMenuOpen, setVoiceMenuOpen] = useState(false);
  const [voiceCardTab, setVoiceCardTab] = useState<"voice" | "sounds">("voice");
  const [expandedPreviewOpen, setExpandedPreviewOpen] = useState(false);
  const [preparingBuild, setPreparingBuild] = useState(false);
  const [composerVoiceState, setComposerVoiceState] = useState<VoiceState | null>(null);
  const [voiceSetupStep, setVoiceSetupStep] = useState<"install" | "test" | null>(null);
  const [voiceSetupBusy, setVoiceSetupBusy] = useState(false);
  const [voiceSetupError, setVoiceSetupError] = useState<string | null>(null);
  const [voiceTestRunning, setVoiceTestRunning] = useState(false);
  const [voiceTestPassed, setVoiceTestPassed] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const projectInput = useRef<HTMLInputElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLElement | null>(null);
  // the latest values, for work that finishes later (probing files) and must not act on old ones
  const filesRef = useRef(files);
  const mediaRef = useRef(media);
  const metaRef = useRef(mediaMeta);
  const textRef = useRef(text);
  const arrangeAfterProbe = useRef(false);
  /** What went wrong while adding the files (a damaged photo, an unusable file), kept so the automatic arranging does not hide it. */
  const importNotes = useRef<string[]>([]);
  const arrangeRef = useRef<(auto: boolean) => void>(() => undefined);
  filesRef.current = files;
  mediaRef.current = media;
  metaRef.current = mediaMeta;
  textRef.current = text;
  const voiceController = useVoiceController();
  useEffect(() => {
    if (!voiceController) {
      setComposerVoiceState(null);
      return;
    }
    setComposerVoiceState(voiceController.state);
    if (!voiceController.currentPreference.tested) setVoiceSetupStep("install");
    return voiceController.subscribe(setComposerVoiceState);
  }, [voiceController]);
  // Find out what each added file is (size, length) and make a tiny picture of it, two at a time, so a hundred photos never decode together.
  useEffect(() => {
    const pending: { name: string; blob: Blob }[] = [];
    for (const [name, blob] of media) if (!metaRef.current.has(name)) pending.push({ name, blob });
    for (const [name, bytes] of files) if (isMediaName(name) && !metaRef.current.has(name)) pending.push({ name, blob: new Blob([bytes as BlobPart], { type: mediaMime(name) }) });
    if (pending.length === 0) {
      if (arrangeAfterProbe.current) {
        arrangeAfterProbe.current = false;
        arrangeRef.current(true);
      }
      return;
    }
    const controller = new AbortController();
    void probeAll(pending, {
      signal: controller.signal,
      onItem: (name, probed) => setMediaMeta((previous) => {
        const next = new Map(previous);
        const old = next.get(name);
        if (old?.thumb) URL.revokeObjectURL(old.thumb);
        next.set(name, probed);
        return next;
      }),
    }).then(() => {
      if (controller.signal.aborted || !arrangeAfterProbe.current) return;
      arrangeAfterProbe.current = false;
      arrangeRef.current(true);
    });
    return () => controller.abort();
  }, [media, files]);
  useEffect(() => () => metaRef.current.forEach((probed) => { if (probed.thumb) URL.revokeObjectURL(probed.thumb); }), []);

  useEffect(() => {
    void listRecentProjects().then(setRecentProjects).catch(() => setRecentProjects([]));
  }, []);

  useEffect(() => {
    if (!attachmentMenuOpen && !voiceMenuOpen && !expandedPreviewOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !composerRef.current?.contains(event.target)) {
        setAttachmentMenuOpen(false);
        setVoiceMenuOpen(false);
        setExpandedPreviewOpen(false);
      }
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [attachmentMenuOpen, voiceMenuOpen, expandedPreviewOpen]);

  useEffect(() => {
    const wait = text.length > 4000 ? 0 : 500;
    const timer = setTimeout(() => {
      // JSON is analysed as it is typed; natural-language prompts go to the local Director on Build.
      setAnalysisText(normalizeSceneJsonText(text) ?? "");
    }, wait);
    return () => clearTimeout(timer);
  }, [text]);

  const uploadNames = useMemo(() => new Set([...files.keys(), ...media.keys()]), [files, media]);
  const mediaInfo = useMemo<MediaInfoMap>(() => new Map([...mediaMeta].map(([name, probed]) => [name, probed.info])), [mediaMeta]);
  /** One tile for every added file, in the order the story uses them, each with the name the story calls it by ("Photo 3"). */
  const stripItems = useMemo<StripItem[]>(() => {
    const names = [...new Set([...files.keys(), ...media.keys()])];
    const callIt = new Map(effectiveMedia(undefined, names.filter(isMediaName), mediaInfo).map((m) => [m.file, m]));
    const WORD: Record<string, string> = { image: "Photo", video: "Clip", music: "Music", sound: "Sound", voice: "Voice" };
    const items = names.map((name): StripItem => {
      const called = callIt.get(name);
      const probed = mediaMeta.get(name);
      const kind = called?.kind ?? "file";
      return {
        name,
        label: called ? WORD[called.kind] + " " + called.id.slice(1) : "",
        kind,
        bytes: media.get(name)?.size ?? files.get(name)?.length ?? 0,
        ...(probed?.thumb ? { thumb: probed.thumb } : {}),
        ...(probed?.info.duration !== undefined && kind !== "image" ? { duration: probed.info.duration } : {}),
      };
    });
    // Built-in library sounds the scene names (beat sound, music bed or audio track) get a tile too, so they can be played and removed like uploads.
    const librarySounds = new Map<string, SceneStudioSoundEntry>();
    try {
      const parsed = JSON.parse(cleanSceneJsonText(text)) as { audio?: unknown; sequence?: { music?: unknown; beats?: unknown }; media?: unknown };
      const consider = (ref: unknown) => {
        if (typeof ref !== "string") return;
        const hit = getSceneStudioSound(ref) ?? sceneStudioSoundByFile(ref);
        if (hit) librarySounds.set(hit.file, hit);
      };
      if (Array.isArray(parsed.audio)) for (const t of parsed.audio as Array<Record<string, unknown>>) consider(t?.asset);
      consider(parsed.sequence?.music);
      if (Array.isArray(parsed.sequence?.beats)) for (const b of parsed.sequence.beats as Array<Record<string, unknown>>) consider(b?.sound);
      if (Array.isArray(parsed.media)) for (const m of parsed.media as Array<Record<string, unknown>>) consider(m?.file);
    } catch { /* not JSON yet: no library tiles */ }
    for (const sound of librarySounds.values()) {
      if (names.includes(sound.file)) continue;
      items.push({
        name: sound.file,
        label: sceneStudioSoundLabel(sound),
        kind: sound.kind,
        bytes: sound.bytes,
        library: true,
        ...(sound.durationSeconds !== null ? { duration: sound.durationSeconds } : {}),
      });
    }
    const group = (item: StripItem) => (item.kind === "image" || item.kind === "video" ? 0 : item.kind === "file" ? 2 : 1);
    return items.sort((a, b) => group(a) - group(b) || naturalCompare(a.name, b.name));
  }, [files, media, mediaInfo, mediaMeta, text]);
  const hasVisuals = stripItems.some((item) => item.kind === "image" || item.kind === "video");
  const mediaBlobs = useMemo<MediaBlobs>(() => ({ get: (name) => media.get(name) ?? (files.has(name) ? new Blob([files.get(name) as BlobPart], { type: mediaMime(name) }) : undefined) }), [media, files]);
  const analysis = useMemo(
    () => (analysisText.trim() === "" ? null : analyseScene(analysisText, { library, uploads: uploadNames, mediaInfo })),
    [analysisText, uploadNames, mediaInfo],
  );
  const empty: SceneAnalysis = useMemo(() => analyseScene("", { library, uploads: uploadNames, mediaInfo }), [uploadNames, mediaInfo]);
  const shown = analysis ?? empty;
  const simulation = useSimulation(shown.scene, shown.ok, files);
  const notes = extraNotes(shown);
  const scene = shown.scene;
  const hasDialogue = !!scene && scene.dialogue.length > 0;
  const viewerSim = playbackOf(simulation);
  const viewer = useMemo(
    () => (scene && shown.ok ? viewerCheck(scene, { sim: viewerSim ?? undefined }) : null),
    [scene, shown.ok, viewerSim],
  );

  const flash = (kind: Message["kind"], body: string) => setMessage({ kind, text: body });

  /** Add a built-in library sound to the scene JSON: a beat sound when a sequence is showing, else an audio track. */
  const addLibrarySound = (sound: SceneStudioSoundEntry) => {
    const note = sound.attributionRequired ? ` Added “${sceneStudioSoundLabel(sound)}”. Credit needed in your video description: ${sound.attribution.split("\n")[0]}` : ` Added “${sceneStudioSoundLabel(sound)}” (${sound.kind === "music" ? "music" : sound.kind === "voice" ? "voice" : "sound effect"}).`;
    try {
      const parsed = JSON.parse(cleanSceneJsonText(text)) as Record<string, unknown>;
      const sequence = parsed.sequence as { beats?: Array<Record<string, unknown>>; music?: unknown } | undefined;
      const beats = Array.isArray(sequence?.beats) ? sequence.beats : undefined;
      if (beats && beats.length > 0 && sound.kind !== "music") {
        const beat = beats.find((b) => b && typeof b === "object" && (b as Record<string, unknown>).sound === undefined) as Record<string, unknown> | undefined;
        if (beat) {
          beat.sound = sound.id;
          setText(JSON.stringify(parsed, null, 2) + "\n");
          flash("ok", note + " It plays with its beat.");
          return;
        }
      }
      if (sequence && sound.kind === "music" && sequence.music === undefined) {
        sequence.music = sound.id;
        setText(JSON.stringify(parsed, null, 2) + "\n");
        flash("ok", note + " It plays under the whole story.");
        return;
      }
      const audio = Array.isArray(parsed.audio) ? (parsed.audio as Array<Record<string, unknown>>) : [];
      audio.push({ id: sceneStudioSoundTrackId(sound, audio.map((t) => String((t as Record<string, unknown>)?.id ?? ""))), asset: sound.id, start: 0, volume: sound.kind === "music" ? 0.35 : 1, loop: sound.kind === "music" });
      parsed.audio = audio;
      setText(JSON.stringify(parsed, null, 2) + "\n");
      flash("ok", note);
    } catch {
      flash("problem", "Write the scene first (or build one), then add sounds. You can also name a library sound in JSON, for example \"sound/music_bgm_carefree\".");
    }
  };

  const downloadAiInstructions = () => {
    const body = buildCombinedAiInstructions({ manifest, uploads: [...uploadNames], assetQuery: text });
    saveBytes(new TextEncoder().encode(body), "scene-studio-ai-instructions.txt", "text/plain;charset=utf-8");
    flash("ok", "AI instructions downloaded as a TXT file.");
  };

  const copy = async () => {
    const body = buildFixRequest(shown.issues, text);
    const ok = await copyText(body);
    if (ok) {
      setCopied("fix");
      setTimeout(() => setCopied(null), 2500);
    } else {
      flash("problem", "Your browser blocked copying. Allow clipboard access for this site and try again.");
    }
  };

  const applyDirectorResult = (result: ReturnType<typeof directScene>) => {
    if (!result.ok) {
      setMade(null);
      flash("problem", result.notes.join(" "));
      telemetry?.finish("failure", "SCENE_DIRECTOR_FAILED");
      return false;
    }
    setText(result.text);
    setAnalysisText(result.text);
    setMade({ summary: result.summary, notes: result.notes });
    setMessage(null);
    return true;
  };

  /**
   * The files as the arranger wants them: names and what was found out about each, plus small text files (captions, scripts).
   * `typed` is the text box: words read out of a Word file or a PDF are handed over like a script.txt would be.
   */
  const packageFilesOf = (typed = ""): PackageFile[] => {
    const out: PackageFile[] = [];
    const infoOf = (name: string) => metaRef.current.get(name)?.info;
    for (const name of mediaRef.current.keys()) out.push({ name, ...(infoOf(name) ? { info: infoOf(name) } : {}) });
    for (const [name, bytes] of filesRef.current) {
      if (isMediaName(name)) out.push({ name, ...(infoOf(name) ? { info: infoOf(name) } : {}) });
      else if (TEXT_EXTENSIONS.includes(extensionOf(name)) || ["srt", "vtt"].includes(extensionOf(name))) {
        if (bytes.length > 512 * 1024) continue;
        try {
          out.push({ name, text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) });
        } catch {
          /* not text */
        }
      }
    }
    for (const document of documentTextFiles(typed)) if (!out.some((f) => f.name === document.name)) out.push(document);
    return out;
  };

  /** Lay the added files out as a story, following whatever the person wrote, and put the scene in the text box. Returns false when it did not. */
  const arrange = (auto: boolean): boolean => {
    const typed = textRef.current.trim();
    const cleaned = typed === "" ? "" : cleanSceneJsonText(typed);
    if (cleaned.startsWith("{")) {
      let blank = false;
      try {
        const parsed = JSON.parse(cleaned) as Record<string, unknown>;
        blank = !parsed.sequence && !(Array.isArray(parsed.objects) && parsed.objects.length > 0) && !(Array.isArray(parsed.layers) && parsed.layers.length > 0);
      } catch {
        blank = false;
      }
      if (!blank) {
        if (!auto) flash("problem", "The text box already holds a JSON scene. Clear it first to arrange the files as a story, or write the beats in it yourself (the AI instructions file explains how).");
        return false;
      }
    }
    const carried = auto ? importNotes.current : [];
    if (auto) importNotes.current = [];
    const result = arrangePackage({ files: packageFilesOf(typed), prompt: withoutReferences(typed.startsWith("{") ? "" : typed), ...(chosenLook ? { look: chosenLook } : {}), ...(chosenDepth ? { depth: chosenDepth } : {}) });
    if (result.counts.image + result.counts.video === 0) {
      if (!auto) flash("problem", "Add some photos or video clips first; the story is built from them.");
      else if (carried.length > 0) flash("problem", carried.join("\n"));
      return false;
    }
    setText(result.sceneText);
    setAnalysisText(result.sceneText);
    setMade({ summary: result.notes[0] ?? "Your files were arranged as a story.", notes: [...result.notes.slice(1), ...carried, ...result.problems] });
    if (carried.length + result.problems.length > 0) flash("problem", [...carried, ...result.problems].join("\n"));
    else setMessage(null);
    return true;
  };
  arrangeRef.current = arrange;

  /** Gives the file probe a moment to finish, so photo shapes and clip lengths are known when the story is planned. */
  const waitForProbes = async (): Promise<void> => {
    const wanted = (): string[] => [...mediaRef.current.keys(), ...[...filesRef.current.keys()].filter(isMediaName)].filter((name) => !metaRef.current.has(name));
    for (let i = 0; i < 50 && wanted().length > 0; i++) await new Promise((resolve) => setTimeout(resolve, 200));
  };

  const removeFile = (name: string) => {
    // A built-in library sound is not an upload: removing its tile takes it out of the scene JSON.
    const librarySound = sceneStudioSoundByFile(name);
    if (librarySound && !media.has(name) && !files.has(name)) {
      try {
        const parsed = JSON.parse(cleanSceneJsonText(text)) as Record<string, unknown>;
        const refs = new Set([librarySound.id, librarySound.file]);
        if (Array.isArray(parsed.audio)) parsed.audio = (parsed.audio as Array<Record<string, unknown>>).filter((t) => !refs.has(String(t?.asset ?? "")));
        const sequence = parsed.sequence as { music?: unknown; beats?: Array<Record<string, unknown>> } | undefined;
        if (sequence) {
          if (refs.has(String(sequence.music ?? ""))) delete sequence.music;
          if (Array.isArray(sequence.beats)) for (const b of sequence.beats) if (refs.has(String(b?.sound ?? ""))) delete b.sound;
        }
        if (Array.isArray(parsed.media)) parsed.media = (parsed.media as Array<Record<string, unknown>>).filter((m) => !refs.has(String(m?.file ?? "")));
        setText(JSON.stringify(parsed, null, 2) + "\n");
      } catch { /* scene text is not JSON: nothing to take out */ }
      if (expandedFile === name) setExpandedFile(null);
      return;
    }
    if (media.has(name)) {
      const nextMedia = new Map(media);
      nextMedia.delete(name);
      setMedia(nextMedia);
    }
    if (files.has(name)) {
      const nextFiles = new Map(files);
      nextFiles.delete(name);
      setFiles(nextFiles);
    }
    const old = mediaMeta.get(name);
    if (old?.thumb) URL.revokeObjectURL(old.thumb);
    if (old) {
      const nextMeta = new Map(mediaMeta);
      nextMeta.delete(name);
      setMediaMeta(nextMeta);
    }
    if (expandedFile === name) setExpandedFile(null);
  };

  const clearFiles = () => {
    for (const probed of mediaMeta.values()) if (probed.thumb) URL.revokeObjectURL(probed.thumb);
    setMedia(new Map());
    setFiles(new Map());
    setMediaMeta(new Map());
    setExpandedFile(null);
    setChosenLook("");
    setChosenDepth("");
  };

  const startBuild = async () => {
    if (preparingBuild) return;
    if (!voiceController) {
      flash("problem", "Scene Studio is still initializing. Try Build again in a moment.");
      return;
    }
    if (!voiceController.currentPreference.tested) {
      setVoiceSetupStep("install");
      return;
    }
    setAttachmentMenuOpen(false);
    setVoiceMenuOpen(false);
    let sceneText = text.trim();
    // an emptied box with photos or clips added is still a wish for them ("clear it, pick a look, build")
    const onlyFiles = sceneText === "" && [...uploadNames].some((name) => ["image", "video"].includes(guessMediaKind(name) ?? ""));
    if (sceneText === "" && !onlyFiles) {
      flash("problem", "Add a scene.");
      return;
    }
    await waitForProbes();
    const latestInfo: MediaInfoMap = new Map([...metaRef.current].map(([name, probed]) => [name, probed.info]));
    const normalizedScene = normalizeSceneJsonText(sceneText);
    if (normalizedScene) {
      sceneText = normalizedScene;
    } else if (isJsonDocumentText(sceneText) || looksLikeJsonText(sceneText)) {
      setAnalysisText(sceneText);
      flash("problem", isJsonDocumentText(sceneText)
        ? "This JSON is valid, but it does not contain a Scene Studio scene. Wrap the scene in a \"scene\" property or attach it as reference material."
        : "The scene JSON could not be parsed. Review the JSON diagnostics for the exact syntax location.");
      return;
    } else {
      const visual = [...uploadNames].map((name) => guessMediaKind(name)).filter((kind) => kind === "image" || kind === "video");
      if (onlyFiles || visual.length >= 2 || visual.includes("video") || (visual.length === 1 && (chosenLook || chosenDepth || requestedLook(withoutReferences(sceneText)).look || (requestedDepth(withoutReferences(sceneText)) ?? "none") !== "none"))) {
        // two or more pictures or clips (or one that is to be drawn or given depth): they are the story, laid out in file-name order and the person's own words
        const arranged = arrangePackage({ files: packageFilesOf(sceneText), prompt: withoutReferences(sceneText), ...(chosenLook ? { look: chosenLook } : {}), ...(chosenDepth ? { depth: chosenDepth } : {}) });
        setText(arranged.sceneText);
        setAnalysisText(arranged.sceneText);
        setMade({ summary: arranged.notes[0] ?? "Your files were arranged as a story.", notes: [...arranged.notes.slice(1), ...arranged.problems] });
        if (arranged.problems.length > 0) {
          flash("problem", arranged.problems.join("\n") + "\nThe story is in the text box: fix these, then build again.");
          return;
        }
        sceneText = arranged.sceneText;
      } else {
        const result = directScene(sceneText, { library, uploads: uploadNames });
        if (!applyDirectorResult(result)) return;
        sceneText = result.text;
      }
    }
    const attached = attachUploadedMediaToScene(sceneText, [...uploadNames]);
    sceneText = attached.text;
    const checked = analyseScene(sceneText, { library, uploads: uploadNames, mediaInfo: latestInfo });
    setText(sceneText);
    setAnalysisText(sceneText);
    if (attached.notes.length > 0) {
      setMade((current) => ({
        summary: current?.summary ?? "Uploaded media was added to the scene.",
        notes: [...(current?.notes ?? []), ...attached.notes],
      }));
    }
    if (!checked.ok) {
      flash("problem", "Check the scene.");
      return;
    }

    // Finish the model and default-voice preparation while the person is still on
    // the input screen. The actual video build must never download or warm voice packs.
    if (checked.spokenLines.length > 0 && voiceController?.currentPreference.enabled) {
      setPreparingBuild(true);
      try {
        const selectedVoice = voiceController.currentPreference.voice;
        await voiceController.ensureVoicePrepared(selectedVoice);
        await voiceController.prepareForScene(
          checked.spokenLines,
          checked.scene?.voices ?? {},
        );
        if (!voiceController.engine()) {
          throw new Error(voiceController.state.message || "The local voice engine did not become ready.");
        }
      } catch (cause) {
        const reason = errorText(cause);
        flash(
          "problem",
          `Voice setup must finish before the video can start: ${reason}. The scene is still in the input. Retry Voice setup or download the selected voice, then build again.`,
        );
        setVoiceMenuOpen(true);
        return;
      } finally {
        setPreparingBuild(false);
      }
    } else if (checked.spokenLines.length > 0 && !voiceController) {
      flash("problem", "Scene Studio is still initializing its voice controls. Try Build again in a moment.");
      return;
    }

    setMessage(null);
    setView("build");
    setBuildAttempt((attempt) => attempt + 1);
  };

  const installVoiceDependencies = async () => {
    if (!voiceController || voiceSetupBusy) return;
    setVoiceSetupBusy(true); setVoiceSetupError(null);
    try {
      try { if (typeof navigator.storage?.persist === "function") await navigator.storage.persist(); }
      catch { /* Cache Storage remains reusable without persistent permission. */ }
      voiceController.setEnabled(true);
      await voiceController.install();
      setVoiceTestPassed(false); setVoiceSetupStep("test");
    } catch (cause) { setVoiceSetupError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setVoiceSetupBusy(false); }
  };

  const runFirstVoiceTest = async () => {
    if (!voiceController || voiceTestRunning || voiceController.state.status !== "ready") return;
    setVoiceTestRunning(true); setVoiceSetupError(null);
    try {
      await testVoicePlayback(voiceController);
      voiceController.markTested(); setVoiceTestPassed(true);
    } catch (cause) { setVoiceSetupError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setVoiceTestRunning(false); }
  };
  const addFiles = async (picked: FileList | null) => {
    if (!picked || picked.length === 0) return;
    const next = new Map(files);
    const nextMedia = new Map(media);
    let mediaTotal = [...nextMedia.values()].reduce((sum, blob) => sum + blob.size, 0);
    let addedVisual = 0;
    let total = [...next.values()].reduce((sum, file) => sum + file.length, 0);
    const problems: string[] = [];
    const sourceBlocks: { name: string; text: string }[] = [];
    let added = 0;
    const openedScenes: { text: string; name: string }[] = [];

    const keepAsset = (name: string, bytes: Uint8Array): boolean => {
      const previous = next.get(name);
      const nextTotal = total - (previous?.length ?? 0) + bytes.length;
      if (nextTotal > BUNDLE_LIMITS.maxTotalBytes) {
        problems.push('"' + name + '" was not added: the project would be larger than ' + fileSizeLabel(BUNDLE_LIMITS.maxTotalBytes) + ".");
        return false;
      }
      total = nextTotal;
      next.set(name, bytes);
      added++;
      return true;
    };

    /** A photo, clip or sound is kept as the file the person picked (or a slice of their zip): it is never copied into memory. */
    const keepMedia = (name: string, blob: Blob): void => {
      if (nextMedia.size >= LIMITS.maxMedia && !nextMedia.has(name)) {
        problems.push('"' + name + '" was not added: a scene can use up to ' + LIMITS.maxMedia + " photos, clips and sounds.");
        return;
      }
      if (blob.size > MEDIA_ZIP_LIMITS.maxEntryBytes) {
        problems.push('"' + name + '" was not added: one file can be up to ' + fileSizeLabel(MEDIA_ZIP_LIMITS.maxEntryBytes) + ". Trim or compress that clip first.");
        return;
      }
      const nextTotal = mediaTotal - (nextMedia.get(name)?.size ?? 0) + blob.size;
      if (nextTotal > MEDIA_TOTAL_BYTES) {
        problems.push('"' + name + '" was not added: the photos, clips and sounds would weigh more than ' + fileSizeLabel(MEDIA_TOTAL_BYTES) + ".");
        return;
      }
      mediaTotal = nextTotal;
      nextMedia.set(name, blob);
      const kind = guessMediaKind(name);
      if (kind === "image" || kind === "video") addedVisual++;
      added++;
    };

    const extractReference = async (name: string, bytes: Uint8Array): Promise<void> => {
      const ext = extensionOf(name);
      try {
        let extracted = "";
        if (ext === "pdf") {
          const result = await extractPdfTextLocally(new Blob([bytes as BlobPart], { type: "application/pdf" }));
          extracted = result.text;
          if (!extracted.trim()) problems.push('"' + name + '" was attached, but it contains no selectable text. Scanned pages are kept as a file; OCR is not run automatically.');
          else if (result.truncated) problems.push('"' + name + '" was attached. Its extracted reference text was limited to ' + result.pagesProcessed + " of " + result.pageCount + " pages.");
        } else if (ext === "docx") {
          extracted = docxToText(bytes);
        } else if (["txt", "md", "csv", "tsv", "json", "jsonc", "json5", "xml", "yaml", "yml", "css", "js", "ts", "sql", "log", "ini", "toml", "sh"].includes(ext)) {
          extracted = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        }
        if (extracted.trim()) sourceBlocks.push({ name, text: extracted.slice(0, 18000) });
      } catch (cause) {
        problems.push('"' + name + '" was attached, but its text could not be extracted: ' + errorText(cause));
      }
    };

    const importArchive = async (bytes: Uint8Array, filename: string): Promise<void> => {
      const opened = await openProject(bytes, inflateRaw);
      const normalizedArchiveScene = opened.sceneText ? normalizeSceneJsonText(opened.sceneText) : null;
      if (normalizedArchiveScene) {
        for (const issue of opened.issues) problems.push(issue.message + " " + issue.fix);
        openedScenes.splice(0, openedScenes.length, { text: normalizedArchiveScene, name: (opened.name && opened.name !== "Untitled scene" ? opened.name : filename.replace(/\.zip$/i, "")) });
        // A scene that lists its own photos and clips uses a clip as a clip: a still frame cut from it would come back as an extra photo.
        const cutStills = !sceneUsesMedia(normalizedArchiveScene);
        for (const [name, data] of opened.assets) {
          if (keepAsset(name, data)) await extractReference(name, data);
          const ext = extensionOf(name);
          if (cutStills && ["mp4", "m4v", "mov", "webm"].includes(ext)) {
            const poster = await makeVideoPoster(name, data);
            if (poster) keepAsset(poster.name, poster.bytes);
          }
        }
        try {
          await rememberRecentProject(opened.name || filename, bytes);
          setRecentProjects(await listRecentProjects());
        } catch {
          problems.push("The project opened, but this browser could not add it to Recent projects.");
        }
        return;
      }

      const archive = await readBundle(bytes, inflateRaw, BUNDLE_LIMITS, { allowNoScene: true });
      if (!archive.ok) {
        for (const issue of archive.issues) problems.push(issue.message + " " + issue.fix);
        if (opened.issues.length === 0) problems.push('"' + filename + '" could not be opened as a project archive.');
        return;
      }
      // No scene inside: the arranger builds one and uses each clip as a clip, so no still frame is cut from it.
      for (const [name, data] of archive.assets) {
        if (keepAsset(name, data)) await extractReference(name, data);
      }
    };

    /** A zip of files: a saved project opens as before; a package of photos, clips and sounds is read in place, never loaded whole. */
    const importZip = async (file: File): Promise<void> => {
      const listing = await listBlobZip(file);
      const wholeOk = file.size <= BUNDLE_LIMITS.maxArchiveBytes;
      if (!listing.ok) {
        if (!wholeOk) {
          problems.push('"' + file.name + '" could not be opened: ' + listing.problem);
          return;
        }
        const problemsBefore = problems.length;
        const addedBefore = added;
        const sceneBefore = openedScenes[0];
        await importArchive(new Uint8Array(await file.arrayBuffer()), file.name);
        // the older reader only knows "not a zip"; the file list reader can tell a zip that was cut short from a wrong file
        const noneOpened = added === addedBefore && openedScenes[0] === sceneBefore;
        if (noneOpened && problems.slice(problemsBefore).some((text) => /^This file is not a zip file/.test(text))) {
          problems.splice(problemsBefore, problems.length - problemsBefore, '"' + file.name + '" could not be opened: ' + listing.problem);
        }
        return;
      }
      if (listing.entries.length === 0) {
        problems.push('"' + file.name + '" has no photos, clips or files inside.');
        return;
      }
      const cut = listing.wrapper;
      const nameOf = (entryName: string): string => (cut !== "" && entryName.startsWith(cut) ? entryName.slice(cut.length) : entryName);
      if (wholeOk && listing.entries.some((entry) => /^project\.json$/i.test(nameOf(entry.name)))) {
        await importArchive(new Uint8Array(await file.arrayBuffer()), file.name);
        return;
      }
      const sceneFiles: { name: string; data: Uint8Array; text: string }[] = [];
      const otherFiles: { name: string; data: Uint8Array }[] = [];
      for (const entry of listing.entries) {
        const name = nameOf(entry.name);
        if (name === "") continue;
        if (isMediaName(name)) {
          const read = await readBlobZipEntry(file, entry, { type: mediaMime(name) });
          if (read.ok) keepMedia(name, read.blob);
          else problems.push('"' + name + '" in "' + file.name + '" was skipped: ' + read.problem);
          continue;
        }
        const entryExt = extensionOf(name);
        if (!ALLOWED_EXTENSIONS.includes(entryExt)) {
          problems.push('"' + name + '" in "' + file.name + '" was left out because Scene Studio does not use ' + (entryExt ? "." + entryExt : "this kind of") + " files.");
          continue;
        }
        if (entry.size > BUNDLE_LIMITS.maxFileBytes) {
          problems.push('"' + name + '" in "' + file.name + '" was skipped: it is larger than ' + fileSizeLabel(BUNDLE_LIMITS.maxFileBytes) + ".");
          continue;
        }
        const read = await readBlobZipEntry(file, entry, { maxBytes: BUNDLE_LIMITS.maxFileBytes });
        if (!read.ok) {
          problems.push('"' + name + '" in "' + file.name + '" was skipped: ' + read.problem);
          continue;
        }
        const data = new Uint8Array(await read.blob.arrayBuffer());
        // the scene may be called anything (or sit in a .md file inside a code fence): find it by what is in it
        let body: string | null = null;
        if (/\.(?:json|jsonc|json5|txt|md)$/i.test(name)) {
          try {
            body = new TextDecoder("utf-8", { fatal: true }).decode(data);
          } catch {
            body = null;
          }
        }
        const found = body === null ? { kind: "other" as const } : readPackageScene(name, body);
        if (found.kind === "scene") {
          sceneFiles.push({ name, data, text: found.text });
          continue;
        }
        if (found.kind === "broken") problems.push('"' + name + '" in "' + file.name + '" ' + found.reason + ", so it was not used as the scene.");
        // a file called scene.json is never kept as a plain file: a saved project uses that name for its own scene
        if (found.kind === "broken" && /^scene\.(?:json|jsonc|json5)$/i.test(name)) continue;
        if (keepAsset(name, data)) otherFiles.push({ name, data });
      }
      const chosen = chooseSceneFile(sceneFiles.map((f) => ({ name: f.name, size: f.data.length })));
      if (chosen >= 0) {
        openedScenes.splice(0, openedScenes.length, { text: sceneFiles[chosen].text, name: file.name.replace(/\.zip$/i, "") });
        sceneFiles.forEach((other, index) => {
          if (index === chosen || /^scene\.(?:json|jsonc|json5)$/i.test(other.name)) return;
          keepAsset(other.name, other.data);
          problems.push('"' + other.name + '" in "' + file.name + '" is also a scene. "' + sceneFiles[chosen].name + '" was opened; open "' + other.name + '" on its own to use that one instead.');
        });
        return;
      }
      // no scene inside: documents, notes and prompts are read into the text box as attached reference, as when they are added one by one;
      // the arranger reads captions, scripts and subtitles from their files itself, so those are not copied there
      const allNames = listing.entries.map((entry) => nameOf(entry.name));
      for (const other of otherFiles) {
        const ext = extensionOf(other.name);
        if (["csv", "tsv"].includes(ext)) continue;
        if (["txt", "md"].includes(ext)) {
          let text: string | undefined;
          try {
            text = new TextDecoder("utf-8", { fatal: true }).decode(other.data);
          } catch {
            text = undefined;
          }
          if (text !== undefined && isArrangerTextFile({ name: other.name, text }, allNames)) continue;
        }
        await extractReference(other.name, other.data);
      }
    };

    for (const file of Array.from(picked)) {
      try {
        const lower = file.name.toLowerCase();
        if (lower.endsWith(".zip")) {
          await importZip(file);
          continue;
        }
        if (isMediaName(file.name)) {
          keepMedia(file.name, file);
          continue;
        }
        const bytes = new Uint8Array(await file.arrayBuffer());
        const jsonExtension = /\.(?:json|jsonc|json5)$/i.test(lower);
        const plainTextSceneFile = /\.(?:txt|md)$/i.test(lower);
        if (jsonExtension || plainTextSceneFile) {
          const body = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
          const candidate = body.replace(/^\uFEFF/, "").trimStart();
          const startsWithJson = /^[{\[]/.test(candidate);
          const startsWithSceneFence = /(?:^|\n)\s*(?:`{3}|~{3})(?:json5?|jsonc?)\b/i.test(candidate);
          if (jsonExtension || startsWithJson || startsWithSceneFence) {
            const normalized = normalizeSceneJsonText(body);
            if (normalized) {
              openedScenes.splice(0, openedScenes.length, { text: normalized, name: file.name.replace(/\.(?:json|jsonc|json5|txt|md)$/i, "") });
              continue;
            }
          }
        }

        const checked = checkLooseFile(file.name, bytes);
        if (!checked.ok) {
          problems.push(checked.issue.message + " " + checked.issue.fix);
          continue;
        }
        if (!keepAsset(checked.name, bytes)) continue;
        await extractReference(checked.name, bytes);
        if (["mp4", "m4v", "mov", "webm"].includes(extensionOf(checked.name))) {
          const poster = await makeVideoPoster(checked.name, bytes);
          if (poster) keepAsset(poster.name, poster.bytes);
          else problems.push('"' + checked.name + '" was saved, but this browser could not decode a still frame from it.');
        }
      } catch (cause) {
        problems.push('"' + file.name + '" could not be read: ' + errorText(cause));
      }
    }

    setFiles(next);
    if (nextMedia.size !== media.size || [...nextMedia].some(([name, blob]) => media.get(name) !== blob)) setMedia(nextMedia);
    if (openedScenes.length > 0) {
      const openedScene = openedScenes[openedScenes.length - 1];
      setText(openedScene.text);
      setAnalysisText(openedScene.text);
      setProjectName(openedScene.name);
      setMade(null);
    } else if (sourceBlocks.length > 0) {
      const context = sourceBlocks.map((item) => referenceBlock(item.name, item.text)).join("");
      setText((current) => {
        const trimmed = current.trim();
        return isSceneJsonText(trimmed) ? (normalizeSceneJsonText(trimmed) ?? trimmed) : (trimmed || "Create a scene using the attached reference material.") + context;
      });
      setAnalysisText("");
    } else if (addedVisual > 0 && textRef.current.trim() === "") {
      // photos or clips and nothing written yet: lay them out as a story as soon as their shapes and lengths are known
      arrangeAfterProbe.current = true;
      importNotes.current = [...problems];
      setAnalysisText("");
    } else if ([...next.keys(), ...nextMedia.keys()].some((name) => ["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif", "wav", "mp3", "ogg", "m4a", "aac", "flac", "opus"].includes(extensionOf(name)))) {
      const blankMediaScene = JSON.stringify({
        version: "1.1",
        settings: { width: 1080, height: 1920, fps: 30, duration: 5, background: "#101010" },
        look: { preset: "realistic", dimension: "2d" },
        layers: [],
      }, null, 2);
      setText((current) => current.trim() || blankMediaScene);
      setAnalysisText("");
    }
    if (problems.length > 0) flash("problem", problems.join("\n"));
    else if (added > 0) flash("ok", added + " " + (added === 1 ? "file" : "files") + " added to the scene input.");
    if (fileInput.current) fileInput.current.value = "";
    if (projectInput.current) projectInput.current.value = "";
    if (photoInput.current) photoInput.current.value = "";
    setAttachmentMenuOpen(false);
  };

  const openRecentProject = async (project: RecentSceneProject) => {
    try {
      const saved = await loadRecentProject(project.id);
      if (!saved) throw new Error("This saved project is no longer available in this browser.");
      const opened = await openProject(saved.bytes, inflateRaw);
      if (!opened.ok || !opened.sceneText) throw new Error(opened.issues.map((issue) => issue.message).join("\n") || "The saved project does not contain a usable scene.");
      setText(opened.sceneText);
      setAnalysisText(opened.sceneText);
      setFiles(new Map(opened.assets));
      setProjectName(opened.name && opened.name !== "Untitled scene" ? opened.name : saved.name);
      setMade(null);
      setMessage(null);
      setAttachmentMenuOpen(false);
    } catch (cause) {
      flash("problem", "The saved project could not be opened: " + errorText(cause));
    }
  };

  const removeRecentProject = async (project: RecentSceneProject) => {
    try {
      await forgetRecentProject(project.id);
      setRecentProjects(await listRecentProjects());
    } catch (cause) {
      flash("problem", "The saved project could not be removed: " + errorText(cause));
    }
  };

  const saveZip = async () => {
    try {
      let sceneText = text.trim();
      if (sceneText !== "") {
        const normalizedScene = normalizeSceneJsonText(sceneText);
        if (normalizedScene) {
          sceneText = normalizedScene;
        } else if (isJsonDocumentText(sceneText) || looksLikeJsonText(sceneText)) {
          throw new Error(isJsonDocumentText(sceneText)
            ? "This JSON is valid, but it does not contain a Scene Studio scene. Attach it as reference material or wrap the scene in a \"scene\" property."
            : "The scene JSON is malformed. Correct its syntax before saving the project.");
        } else {
          const generated = directScene(sceneText, { library, uploads: uploadNames });
          if (!generated.ok) throw new Error(generated.notes.join(" "));
          sceneText = generated.text;
          setText(sceneText);
          setAnalysisText(sceneText);
          setMade({ summary: generated.summary, notes: generated.notes });
        }
      }
      if (sceneText === "") throw new Error("Paste or describe a scene before saving a project.");
      const attached = attachUploadedMediaToScene(sceneText, [...uploadNames]);
      sceneText = attached.text;
      const baked = simulation.status === "ready" && simulation.resolution.source === "baked" ? simulation.resolution : null;
      const assets = new Map(files);
      if (baked?.file) {
        assets.set(baked.file.name, baked.file.bytes);
        sceneText = withSimReference(sceneText, baked.scene.sim ?? null);
      }
      const mediaBytes = [...media.values()].reduce((sum, blob) => sum + blob.size, 0);
      if (media.size > 0 && mediaBytes > BUNDLE_LIMITS.maxTotalBytes / 4) {
        // a lot of media: write a package (scene.json plus the files as they are, never loaded into memory) instead of a project zip
        const zip = await writeBlobZip([
          { name: "scene.json", data: new TextEncoder().encode(sceneText + "\n") },
          ...[...assets].map(([name, data]) => ({ name, data })),
          ...[...media].map(([name, data]) => ({ name, data })),
        ]);
        saveBytes(zip, downloadName(projectName, "zip"), "application/zip");
        flash("ok", "Saved as a media package (" + fileSizeLabel(zip.size) + "): add it back with the + button and the whole story opens again.");
        setAttachmentMenuOpen(false);
        return;
      }
      for (const [name, blob] of media) assets.set(name, new Uint8Array(await blob.arrayBuffer()));
      const bytes = await saveProject({ name: projectName, sceneText, assets }, deflateRaw);
      saveBytes(bytes, downloadName(projectName, "zip"), "application/zip");
      try {
        await rememberRecentProject(projectName, bytes);
        setRecentProjects(await listRecentProjects());
        flash("ok", "Project saved and added to Recent projects in this browser.");
      } catch {
        flash("ok", "Project ZIP downloaded. This browser could not cache it in Recent projects.");
      }
    } catch (cause) {
      flash("problem", "The project could not be saved: " + errorText(cause));
    }
    setAttachmentMenuOpen(false);
  };

  const saveCaptions = () => {
    const currentScene = shown.scene;
    if (!currentScene) return;
    const srt = toSrt(captionGroups(shown.spokenLines, currentScene.captions.wordsPerGroup));
    saveBytes(new TextEncoder().encode(srt), downloadName(projectName, "srt"), "text/plain");
    setAttachmentMenuOpen(false);
  };

  const chooseExample = (example: keyof typeof EXAMPLE_SCENES) => {
    const exampleText = EXAMPLE_SCENES[example];
    setText(exampleText);
    setAnalysisText(exampleText);
    setMade(null);
    setMessage(null);
    setAttachmentMenuOpen(false);
  };

  const showExpandedPreview = () => {
    setAttachmentMenuOpen(false);
    setVoiceMenuOpen(false);
    setExpandedPreviewOpen(true);
  };

  const showVoiceMenu = () => {
    setAttachmentMenuOpen(false);
    setVoiceCardTab("voice");
    setVoiceMenuOpen((open) => !open);
  };

  const showAddMenu = () => {
    setVoiceMenuOpen(false);
    setAttachmentMenuOpen((open) => !open);
  };

  // the look shown in the + menu: what the story in the box says, or what will be used when the files are arranged
  const boxScene = attachmentMenuOpen && hasVisuals ? normalizeSceneJsonText(text.trim()) : null;
  const boxLook = boxScene === null ? null : storyLook(boxScene);
  const showLookMenu = hasVisuals && (boxScene === null || boxLook !== null); // a 3D or drawn scene has no story to restyle
  const menuLook = boxLook ?? chosenLook;
  const pickLook = (look: RestyleName | "") => {
    setChosenLook(look);
    const next = boxScene === null ? null : withStoryLook(boxScene, look);
    if (next === null) return;
    setText(next);
    setAnalysisText(next);
    setMade((current) => current && { ...current, notes: current.notes.filter((note) => !note.startsWith("Drawn look:")) });
  };
  const boxDepth = boxScene === null ? null : storyDepth(boxScene);
  const menuDepth = boxDepth ?? chosenDepth;
  const pickDepthMove = (move: DepthMove | "") => {
    setChosenDepth(move);
    const next = boxScene === null ? null : withStoryDepth(boxScene, move);
    if (next === null) return;
    setText(next);
    setAnalysisText(next);
    setMade((current) => current && { ...current, notes: current.notes.filter((note) => !note.startsWith("2.5D camera:")) });
  };

  const openBuild = view === "build";
  const buildCanStart = !!scene && shown.ok && simulation.status !== "baking";
  const inputPreview = text.trim();
  const inputIsJson = looksLikeJsonText(inputPreview);

  // a photo or clip that is missing, matched to another file, or added but not shown must be seen, not buried in the details
  const fileNotices = [...new Set([
    ...(made?.notes ?? []).filter((note) => /placed behind the scene as a grid/.test(note)),
    ...shown.issues.filter((issue) => ["media-rebound", "missing-upload", "unknown-media", "unused-upload"].includes(issue.code)).map((issue) => issue.message),
  ])];
  // every message for the composer goes into one fixed-height bar under the file strip, so the card never grows when one arrives
  const composerNotices: Notice[] = [
    ...(message ? noticesFromFlash(message.kind, message.text) : []),
    ...(analysis && shown.errors > 0
      ? [{ kind: "problem", heading: "Scene JSON", text: "The scene JSON has " + shown.errors + " error(s). Open the input preview or edit the JSON before building." } satisfies Notice]
      : []),
  ];
  const composerHasNotices = composerNotices.length > 0;
  // the bar takes its slot out of the text box, so the card stays the same height with or without a message
  const textRowRem = looksLikeJsonText(text) ? 1.5 : 1.75;

  const reviewStatus = viewer
    ? viewerSummary(viewer).replace(/\.$/, "")
    : issueSummary(shown.errors, shown.warnings);
  const reviewDetails = [
    ...(made?.summary ? [made.summary] : []),
    ...(made?.notes ?? []),
    ...(viewer?.findings ?? []).map((finding) => finding.message + " " + finding.fix),
    ...(viewer?.notes ?? []),
    ...shown.issues.map((issue) => issue.message + " " + issue.fix + " " + issue.path),
    ...notes,
  ];

  return (
    <div className="mx-auto w-full max-w-5xl space-y-4">
      {openBuild ? (
        <>
          <header className="flex items-center justify-between gap-3">
            <h2 className="text-xl font-semibold tracking-tight text-fg">Scene Studio</h2>
            <Button size="sm" variant="ghost" className="h-10 w-10 p-0" aria-label="Back" onClick={() => setView("compose")}>
              <ChevronLeft className="size-5" />
            </Button>
          </header>
          <SceneBuildPanel
            key={buildAttempt}
            analysis={shown}
            files={files}
            media={mediaBlobs}
            projectName={projectName}
            voice={voiceController}
            simulation={simulation}
            autoStart
            canStart={buildCanStart}
            reviewStatus={reviewStatus}
            reviewDetails={reviewDetails}
            fileNotices={fileNotices}
          />
        </>
      ) : (
        <>
          <header className="flex items-center gap-3">
            <h2 className="text-xl font-semibold tracking-tight text-fg">Scene Studio</h2>
          </header>

          <section
            ref={composerRef}
            className="relative space-y-3 p-0"
            aria-label="Scene input"
          >
            <label className="sr-only" htmlFor="scene-studio-input">Scene input</label>
            <Textarea
              id="scene-studio-input"
              value={text}
              onChange={(event) => setText(event.target.value)}
              spellCheck={false}
              rows={13}
              maxLength={1000000}
              className={"min-h-[18rem] w-full resize-none rounded-none bg-transparent px-0 py-2 shadow-none focus-visible:ring-0 " + (looksLikeJsonText(text) ? "font-mono text-[13px] leading-6 sm:text-sm" : "text-base leading-7")}
              placeholder="Describe or paste JSON…"
              style={composerHasNotices ? { height: (13 * textRowRem + 1 - NOTICE_BAR_SLOT_REM) + "rem", minHeight: 0 } : undefined}
            />
            <MediaStrip
              items={stripItems}
              expanded={expandedFile}
              getBlob={mediaBlobs.get}
              onExpand={setExpandedFile}
              onRemove={removeFile}
              onClear={clearFiles}
              {...(hasVisuals ? { onArrange: () => { arrange(false); } } : {})}
            />
            <NoticeBar notices={composerNotices} onDismiss={() => setMessage(null)} />
            <div className="flex items-center gap-2 pt-1">
              <Button size="sm" variant="ghost" className="h-12 w-12 shrink-0 rounded-xl p-0 [&_svg]:size-5"
                aria-label="Add files, photos, examples or project settings"
                aria-expanded={attachmentMenuOpen} onClick={showAddMenu}>
                <Plus className="size-5" strokeWidth={2.4} />
              </Button>

              <div className="ml-auto flex items-center gap-1.5">
                <Button size="sm" variant="ghost" className="h-11 w-11 shrink-0 rounded-xl p-0 [&_svg]:size-5"
                  aria-label="Preview your scene text" onClick={showExpandedPreview}>
                  <Maximize2 className="size-5" strokeWidth={2.4} />
                </Button>
                <Button size="sm" variant="ghost" className="h-[46px] w-[46px] shrink-0 rounded-xl p-0 [&_svg]:size-5"
                  aria-label="Voice and built-in sounds" aria-expanded={voiceMenuOpen} onClick={showVoiceMenu}>
                  <Mic className="size-[25px]" strokeWidth={2.4} />
                </Button>
                <Button size="sm" className="h-11 w-11 shrink-0 rounded-full p-0 [&_svg]:size-5"
                  aria-label={preparingBuild ? "Preparing voices before building video" : "Build video from this scene"}
                  disabled={(text.trim() === "" && !hasVisuals) || preparingBuild} onClick={() => void startBuild()}>
                  {preparingBuild
                    ? <span className="text-[10px] font-semibold">…</span>
                    : <ArrowUp className="size-5" strokeWidth={2.4} />}
                </Button>
              </div>
            </div>

            {voiceSetupStep !== null && (
              <div data-scene-studio-popup-area="true" className="absolute inset-x-3 top-3 bottom-28 z-30 flex items-center justify-center rounded-2xl bg-black/35 p-3" role="presentation" onPointerDown={(event) => event.stopPropagation()}>
                <section role="dialog" aria-modal="true" aria-label={voiceSetupStep === "install" ? "Download all dependencies" : "Test voice"} className="max-h-full w-full max-w-md space-y-3 overflow-y-auto rounded-2xl border border-border bg-surface p-4 shadow-2xl">
                  {voiceSetupStep === "install" ? (
                    <>
                      <header><h3 className="text-base font-semibold text-fg">Download all dependencies</h3></header>
                      {(voiceSetupBusy || composerVoiceState?.status === "installing") ? (
                        <div className="space-y-2">
                          <p className="text-sm font-medium text-fg">Installing... {Math.min(99, Math.round((composerVoiceState?.fraction ?? 0) * 100))}%</p>
                          <div role="progressbar" aria-label="Installing dependencies" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(99, Math.round((composerVoiceState?.fraction ?? 0) * 100))} className="h-2 overflow-hidden rounded-full bg-surface-2">
                            <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${Math.min(99, Math.round((composerVoiceState?.fraction ?? 0) * 100))}%` }} />
                          </div>
                        </div>
                      ) : (
                        <>
                          <p className="text-sm text-muted">Install the speech model and runtime files on this device.</p>
                          {voiceSetupError && <p role="alert" className="text-xs text-danger">{voiceSetupError}</p>}
                          {composerVoiceState?.status === "unsupported" && <p role="alert" className="text-xs text-danger">{composerVoiceState.message}</p>}
                          <Button size="sm" className="h-10 w-full" disabled={!voiceController || composerVoiceState?.status === "unsupported"} onClick={() => void installVoiceDependencies()}>
                            {composerVoiceState?.status === "failed" ? "Retry" : "Install"}
                          </Button>
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      <header><h3 className="text-base font-semibold text-fg">Test voice</h3></header>
                      <p className="text-sm text-muted">Play a sample to confirm the voice works on this device.</p>
                      <Button size="sm" className="h-10 w-full" disabled={!voiceController || voiceController.state.status !== "ready" || voiceTestRunning} onClick={() => void runFirstVoiceTest()}>
                        {voiceTestRunning ? "Testing..." : voiceTestPassed ? "Play again" : "Test voice"}
                      </Button>
                      {voiceTestPassed && <p role="status" className="text-xs text-muted">Played</p>}
                      {voiceSetupError && <p role="alert" className="text-xs text-danger">{voiceSetupError}</p>}
                      <Button size="sm" variant="outline" className="h-10 w-full" disabled={!voiceTestPassed || voiceTestRunning} onClick={() => setVoiceSetupStep(null)}>Continue</Button>
                    </>
                  )}
                </section>
              </div>
            )}
            {voiceSetupStep === null && (attachmentMenuOpen || voiceMenuOpen || expandedPreviewOpen) && (
              <div
                data-scene-studio-popup-area="true"
                className="absolute inset-x-3 top-3 bottom-28 z-30 flex items-center justify-center rounded-2xl bg-black/35 p-3"
                role="presentation"
                onPointerDown={(event) => {
                  if (event.target === event.currentTarget) {
                    setAttachmentMenuOpen(false);
                    setVoiceMenuOpen(false);
                    setExpandedPreviewOpen(false);
                  }
                }}
              >
                <section role="dialog" aria-modal="true"
                  aria-label={voiceMenuOpen ? "Voice and sounds" : attachmentMenuOpen ? "Add to scene" : "Preview"}
                  className="max-h-full w-full max-w-md space-y-3 overflow-y-auto rounded-2xl border border-border bg-surface p-4 shadow-2xl">
                  <header className="flex items-center justify-between gap-3">
                    <h3 className="text-base font-semibold text-fg">{voiceMenuOpen ? "Voice & sounds" : attachmentMenuOpen ? "Add" : "Preview"}</h3>
                    <Button size="sm" variant="ghost" className="h-10 w-10 p-0" aria-label="Close menu"
                      onClick={() => { setAttachmentMenuOpen(false); setVoiceMenuOpen(false); setExpandedPreviewOpen(false); }}>
                      <X className="size-5" />
                    </Button>
                  </header>

                  {voiceMenuOpen ? (
                    <div className="space-y-3">
                      <div className="flex gap-1.5" role="tablist" aria-label="Voice and sounds">
                        <button
                          type="button" role="tab" aria-selected={voiceCardTab === "voice"}
                          onClick={() => setVoiceCardTab("voice")}
                          className={"flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-2 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent " + (voiceCardTab === "voice" ? "bg-accent text-white" : "bg-surface-2 text-muted hover:text-fg")}
                        >
                          <Mic className="size-4" aria-hidden /> Voice
                        </button>
                        <button
                          type="button" role="tab" aria-selected={voiceCardTab === "sounds"}
                          onClick={() => setVoiceCardTab("sounds")}
                          className={"flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-2 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent " + (voiceCardTab === "sounds" ? "bg-accent text-white" : "bg-surface-2 text-muted hover:text-fg")}
                        >
                          <Volume2 className="size-4" aria-hidden /> Sounds
                        </button>
                      </div>
                      {voiceCardTab === "voice" ? (
                        <VoiceControls controller={voiceController} />
                      ) : (
                        <SoundLibraryPicker onAdd={(sound) => addLibrarySound(sound)} />
                      )}
                    </div>
                  ) : attachmentMenuOpen ? (
                    <div className="space-y-1">
                      <Button size="sm" variant="ghost" className="h-10 w-full justify-start" onClick={() => fileInput.current?.click()}><Upload /> Add files</Button>
                      <Button size="sm" variant="ghost" className="h-10 w-full justify-start" onClick={() => projectInput.current?.click()}><FolderOpen /> Open project</Button>
                      {recentProjects.length > 0 && <div className="space-y-1 border-t border-border py-2"><p className="px-2 text-[11px] font-semibold uppercase tracking-wide text-muted">Recent saved projects</p>{recentProjects.map((project) => <div key={project.id} className="flex items-center gap-1"><Button size="sm" variant="ghost" className="h-9 min-w-0 flex-1 justify-start truncate text-left" onClick={() => void openRecentProject(project)}><FolderOpen className="size-4 shrink-0" /><span className="truncate">{project.name}</span></Button><Button size="sm" variant="ghost" className="h-9 w-9 shrink-0 p-0" aria-label={"Remove " + project.name + " from recent projects"} onClick={() => void removeRecentProject(project)}><X className="size-4" /></Button></div>)}</div>}
                      <Button size="sm" variant="ghost" className="h-10 w-full justify-start" onClick={() => photoInput.current?.click()}><ImageIcon /> Add photo, video or audio</Button>
                      {hasVisuals && <Button size="sm" variant="ghost" className="h-10 w-full justify-start" onClick={() => { setAttachmentMenuOpen(false); arrange(false); }}><Sparkles /> Arrange my files as a story</Button>}
                      {showLookMenu && <div className="space-y-2 border-t border-border pt-3">
                        <label className="block text-xs font-medium text-muted" htmlFor="scene-studio-look">Drawn look for photos and clips</label>
                        <Select id="scene-studio-look" className="w-full" value={menuLook === "none" ? "" : menuLook} onChange={(event) => pickLook(event.target.value as RestyleName | "")}>
                          <option value="">No drawn look</option>
                          {RESTYLE_NAMES.map((name) => name === "none" ? null : <option key={name} value={name}>{LOOK_LABELS[name]}</option>)}
                        </Select>
                      </div>}
                      {showLookMenu && <div className="space-y-2 border-t border-border pt-3">
                        <label className="block text-xs font-medium text-muted" htmlFor="scene-studio-depth">2.5D camera for photos and clips</label>
                        <Select id="scene-studio-depth" className="w-full" value={menuDepth === "none" ? "" : menuDepth} onChange={(event) => pickDepthMove(event.target.value as DepthMove | "")}>
                          <option value="">Off</option>
                          {DEPTH_MOVES.map((name) => name === "none" ? null : <option key={name} value={name}>{DEPTH_LABELS[name]}</option>)}
                        </Select>
                      </div>}
                      <div className="space-y-2 border-t border-border pt-3">
                        <label className="block text-xs font-medium text-muted" htmlFor="scene-studio-quality">Preview quality</label>
                        <Select id="scene-studio-quality" className="w-full" value={previewQuality} onChange={(event) => setPreviewQuality(event.target.value as Quality)}>
                          <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>
                        </Select>
                      </div>
                      <div className="space-y-2 border-t border-border pt-3">
                        <label className="block text-xs font-medium text-muted" htmlFor="scene-studio-project-name">Project name</label>
                        <input id="scene-studio-project-name" value={projectName} onChange={(event) => setProjectName(event.target.value)}
                          className="h-10 w-full rounded-lg bg-surface-2 px-3 text-sm text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" />
                        <Button size="sm" variant="ghost" className="h-10 w-full justify-start" disabled={text.trim() === ""} onClick={() => void saveZip()}><Save /> Save project</Button>
                        {hasDialogue && <Button size="sm" variant="ghost" className="h-10 w-full justify-start" onClick={saveCaptions}><Captions /> Save captions</Button>}
                      </div>
                      <div className="grid grid-cols-2 gap-2 border-t border-border pt-3">
                        <Button size="sm" variant="outline" className="h-10" onClick={() => chooseExample("3d")}>3D</Button>
                        <Button size="sm" variant="outline" className="h-10" onClick={() => chooseExample("2d")}>2D</Button>
                        <Button size="sm" variant="outline" className="h-10" onClick={() => chooseExample("pencil")}>Pencil</Button>
                        <Button size="sm" variant="outline" className="h-10" onClick={() => chooseExample("lesson")}>Maths</Button>
                        <Button size="sm" variant="outline" className="h-10" onClick={() => chooseExample("svg")}>SVG + depth</Button>
                      </div>
                      <div className="space-y-1 border-t border-border pt-3">
                        <Button size="sm" variant="ghost" className="h-10 w-full justify-start" onClick={downloadAiInstructions}><Download /> Download AI instructions (.txt)</Button>
                        <Button size="sm" variant="ghost" className="h-10 w-full justify-start" disabled={!analysis || shown.issues.length === 0} onClick={() => void copy()}><Copy /> {copied === "fix" ? "Copied" : "Copy fix"}</Button>
                        <Button size="sm" variant="ghost" className="h-10 w-full justify-start text-danger" disabled={text === ""} onClick={() => { setText(""); setAnalysisText(""); setMade(null); setMessage(null); setAttachmentMenuOpen(false); }}><Trash2 /> Clear</Button>
                      </div>
                    </div>
                  ) : (
                    <div className="max-h-[62vh] overflow-y-auto">
                      {inputPreview !== "" && (
                        inputIsJson
                          ? <pre className="whitespace-pre-wrap break-words rounded-xl bg-surface-2 p-3 font-mono text-xs text-fg">{inputPreview}</pre>
                          : <p className="whitespace-pre-wrap rounded-xl bg-surface-2 p-3 text-sm text-fg">{inputPreview}</p>
                      )}
                    </div>
                  )}
                </section>
              </div>
            )}
          </section>
        </>
      )}

      <input ref={fileInput} type="file" multiple hidden accept={PICKABLE} onChange={(event) => void addFiles(event.target.files)} />
      <input ref={projectInput} type="file" hidden accept=".zip,application/zip" onChange={(event) => void addFiles(event.target.files)} />
      <input ref={photoInput} type="file" multiple hidden accept="image/*,video/*,audio/*" onChange={(event) => void addFiles(event.target.files)} />


    </div>
  );
}
