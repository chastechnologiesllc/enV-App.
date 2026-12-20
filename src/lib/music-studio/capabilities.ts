/**
 * Device capability detection and adaptive quality policy for Music Studio.
 *
 * Pure and dependency-free: every browser API access is guarded, so importing
 * this module in Node (tests, SSR) is safe and detection simply reports the
 * signals as unknown/absent there.
 *
 * The profile chosen here drives *monitoring and editing* quality only
 * (waveform resolution, voice counts, analyser size, separation chunking).
 * The export/render path must ignore runtime quality degradation entirely —
 * an exported file is always rendered at full quality.
 */

export type DeviceProfile = "low" | "balanced" | "high";

export type CapabilitySignals = {
  hardwareConcurrency: number | null;
  deviceMemoryGb: number | null;
  audioWorklet: boolean;
  webWorker: boolean;
  webAssembly: boolean;
  sharedArrayBuffer: boolean;
  crossOriginIsolated: boolean;
  webGpu: boolean;
  mediaRecorder: boolean;
  indexedDb: boolean;
  opfs: boolean;
  touch: boolean;
  mobile: boolean;
  saveData: boolean;
  effectiveType: string | null;
  storageQuotaBytes: number | null;
  storageUsageBytes: number | null;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && (typeof value === "object" || typeof value === "function")
    ? (value as Record<string, unknown>)
    : null;
}

function positiveNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

const MOBILE_UA = /Android|iPhone|iPad|iPod|Mobile/i;

/**
 * Detect capability signals. With no argument, reads from `globalThis`
 * (browser globals). Tests may pass a fake global of the shape
 * `{ navigator?, window?, crossOriginIsolated?, SharedArrayBuffer?,
 * WebAssembly?, Worker?, indexedDB? }`.
 *
 * Never throws; anything unknown is reported as `null`/`false`.
 * `storageQuotaBytes`/`storageUsageBytes` are always `null` here because
 * `navigator.storage.estimate()` is async — callers that need them should
 * fill them in before calling {@link shouldWarnLargeDownload}.
 */
export function detectCapabilities(env?: unknown): CapabilitySignals {
  const signals: CapabilitySignals = {
    hardwareConcurrency: null,
    deviceMemoryGb: null,
    audioWorklet: false,
    webWorker: false,
    webAssembly: false,
    sharedArrayBuffer: false,
    crossOriginIsolated: false,
    webGpu: false,
    mediaRecorder: false,
    indexedDb: false,
    opfs: false,
    touch: false,
    mobile: false,
    saveData: false,
    effectiveType: null,
    storageQuotaBytes: null,
    storageUsageBytes: null,
  };
  try {
    const root = asRecord(env === undefined ? globalThis : env);
    if (!root) return signals;
    const nav = asRecord(root.navigator);
    const win = asRecord(root.window);

    if (nav) {
      signals.hardwareConcurrency = positiveNumber(nav.hardwareConcurrency);
      signals.deviceMemoryGb = positiveNumber(nav.deviceMemory);
      signals.webGpu = nav.gpu != null;
      const storage = asRecord(nav.storage);
      signals.opfs = typeof storage?.getDirectory === "function";
      signals.touch = (positiveNumber(nav.maxTouchPoints) ?? 0) > 0;
      const uaData = asRecord(nav.userAgentData);
      if (typeof uaData?.mobile === "boolean") {
        signals.mobile = uaData.mobile;
      } else if (typeof nav.userAgent === "string") {
        signals.mobile = MOBILE_UA.test(nav.userAgent);
      }
      const connection = asRecord(nav.connection);
      if (connection) {
        signals.saveData = connection.saveData === true;
        signals.effectiveType = typeof connection.effectiveType === "string" ? connection.effectiveType : null;
      }
    }

    if (win) {
      // Presence check only: reading `prototype.audioWorklet` would invoke
      // the getter with the prototype as `this` and throw in some browsers.
      const audioContext = asRecord(win.AudioContext ?? win.webkitAudioContext);
      const prototype = asRecord(audioContext?.prototype);
      signals.audioWorklet = prototype !== null && "audioWorklet" in prototype;
      signals.mediaRecorder = typeof win.MediaRecorder === "function";
      if (!signals.touch) signals.touch = "ontouchstart" in win;
    }

    signals.webWorker = typeof root.Worker === "function" || typeof win?.Worker === "function";
    signals.webAssembly = root.WebAssembly != null || win?.WebAssembly != null;
    signals.sharedArrayBuffer = typeof root.SharedArrayBuffer === "function";
    signals.crossOriginIsolated = root.crossOriginIsolated === true || win?.crossOriginIsolated === true;
    signals.indexedDb = root.indexedDB != null || win?.indexedDB != null;
  } catch {
    // Detection must never break startup; return whatever was gathered.
  }
  return signals;
}

/**
 * Weighted capability score, 0–100. Weights:
 * CPU cores 30 (scaled to 16), device memory 25 (scaled to 16 GB; unknown
 * memory scores a neutral 12 so missing signals don't tank desktop browsers
 * that don't expose `deviceMemory`), AudioWorklet 10, WebAssembly 8,
 * Web Worker 7, SharedArrayBuffer+cross-origin isolation 5, WebGPU 5,
 * IndexedDB 3, OPFS 3, MediaRecorder 2, mobile −8. Clamped to 0–100.
 */
export function scoreCapabilities(s: CapabilitySignals): number {
  let score = 0;
  score += s.hardwareConcurrency === null ? 10 : (Math.min(s.hardwareConcurrency, 16) / 16) * 30;
  score += s.deviceMemoryGb === null ? 12 : (Math.min(s.deviceMemoryGb, 16) / 16) * 25;
  if (s.audioWorklet) score += 10;
  if (s.webAssembly) score += 8;
  if (s.webWorker) score += 7;
  if (s.sharedArrayBuffer && s.crossOriginIsolated) score += 5;
  if (s.webGpu) score += 5;
  if (s.indexedDb) score += 3;
  if (s.opfs) score += 3;
  if (s.mediaRecorder) score += 2;
  if (s.mobile) score -= 8;
  return Math.max(0, Math.min(100, Math.round(score)));
}

/**
 * Pick a device profile. Missing signals never force `low` on desktop:
 * browsers that don't report `deviceMemory` can still reach `high` on core
 * count + AudioWorklet alone.
 *
 * - `low`: ≤2 GB reported memory, ≤2 cores, or a mobile device with ≤4 GB.
 * - `high`: ≥8 cores, memory unknown or ≥8 GB, and AudioWorklet available.
 * - otherwise `balanced`.
 */
export function selectProfile(s: CapabilitySignals): DeviceProfile {
  const memory = s.deviceMemoryGb;
  const cores = s.hardwareConcurrency;
  if ((memory !== null && memory <= 2) || (cores !== null && cores <= 2) || (s.mobile && memory !== null && memory <= 4)) {
    return "low";
  }
  if (cores !== null && cores >= 8 && (memory === null || memory >= 8) && s.audioWorklet) {
    return "high";
  }
  return "balanced";
}

export type ProfileSettings = {
  profile: DeviceProfile;
  waveformPeaks: number;
  maxConcurrentVoices: number;
  separationChunkSeconds: number;
  enableReverb: boolean;
  analyserFftSize: number;
  latencyHint: "interactive" | "balanced" | "playback";
};

export function profileSettings(profile: DeviceProfile): ProfileSettings {
  switch (profile) {
    case "low":
      return { profile, waveformPeaks: 64, maxConcurrentVoices: 8, separationChunkSeconds: 4, enableReverb: false, analyserFftSize: 512, latencyHint: "playback" };
    case "high":
      return { profile, waveformPeaks: 256, maxConcurrentVoices: 32, separationChunkSeconds: 7.8, enableReverb: true, analyserFftSize: 2048, latencyHint: "interactive" };
    default:
      return { profile: "balanced", waveformPeaks: 128, maxConcurrentVoices: 16, separationChunkSeconds: 7.8, enableReverb: true, analyserFftSize: 1024, latencyHint: "balanced" };
  }
}

export type QualityLevel = "full" | "reduced" | "minimal";

const QUALITY_LADDER: QualityLevel[] = ["full", "reduced", "minimal"];
/** Consecutive overload reports required to step down (avoids flapping on a single spike). */
const OVERLOADS_TO_STEP_DOWN = 2;
/** Consecutive healthy reports required to step back up. */
const HEALTHY_TO_STEP_UP = 5;

/**
 * Runtime quality ladder for live monitoring/editing. Repeated overload
 * reports (e.g. audio underruns, dropped frames) step quality down
 * `full → reduced → minimal`; sustained healthy reports step it back up.
 * Hysteresis on both directions prevents oscillation. `low`-profile devices
 * start at `reduced`.
 *
 * This affects monitoring only — the export path must ignore it and always
 * render at full quality.
 */
export class RuntimeAdapter {
  private levelIndex: number;
  private readonly initialIndex: number;
  private overloadStreak = 0;
  private healthyStreak = 0;

  constructor(profile: DeviceProfile) {
    this.initialIndex = profile === "low" ? 1 : 0;
    this.levelIndex = this.initialIndex;
  }

  get quality(): QualityLevel {
    return QUALITY_LADDER[this.levelIndex];
  }

  reportOverload(): QualityLevel {
    this.healthyStreak = 0;
    this.overloadStreak += 1;
    if (this.overloadStreak >= OVERLOADS_TO_STEP_DOWN && this.levelIndex < QUALITY_LADDER.length - 1) {
      this.levelIndex += 1;
      this.overloadStreak = 0;
    }
    return this.quality;
  }

  reportHealthy(): QualityLevel {
    this.overloadStreak = 0;
    this.healthyStreak += 1;
    if (this.healthyStreak >= HEALTHY_TO_STEP_UP && this.levelIndex > 0) {
      this.levelIndex -= 1;
      this.healthyStreak = 0;
    }
    return this.quality;
  }

  reset(): void {
    this.levelIndex = this.initialIndex;
    this.overloadStreak = 0;
    this.healthyStreak = 0;
  }
}

/**
 * Decide whether to warn before a large download (e.g. a separation model):
 * Data Saver is on, the connection is 3g or slower, or the download would
 * take more than 25% of the remaining storage quota. `reason` is a
 * human-readable explanation (empty when no warning is needed).
 */
export function shouldWarnLargeDownload(bytes: number, s: CapabilitySignals): { warn: boolean; reason: string } {
  if (!Number.isFinite(bytes) || bytes <= 0) return { warn: false, reason: "" };
  const reasons: string[] = [];
  if (s.saveData) reasons.push("Data Saver is on");
  if (s.effectiveType === "slow-2g" || s.effectiveType === "2g" || s.effectiveType === "3g") {
    reasons.push(`your connection looks slow (${s.effectiveType})`);
  }
  if (s.storageQuotaBytes !== null && Number.isFinite(s.storageQuotaBytes)) {
    const freeBytes = s.storageQuotaBytes - (s.storageUsageBytes ?? 0);
    if (bytes > freeBytes * 0.25) {
      reasons.push(`this ${formatBytes(bytes)} download is large relative to your ${formatBytes(Math.max(0, freeBytes))} of free storage`);
    }
  }
  return reasons.length > 0 ? { warn: true, reason: reasons.join("; ") } : { warn: false, reason: "" };
}

/** Human-readable byte size: `—` for unknown, otherwise B/KB/MB/GB/TB at 1 decimal. */
export function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(1)} ${units[unit]}`;
}
