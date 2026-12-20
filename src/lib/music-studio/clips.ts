/**
 * Pure clip-editing and mixer math for the enV Music Studio DAW layer.
 *
 * Everything here is deterministic, dependency-free and immutable: functions
 * return new objects and never mutate their inputs, so the UI can keep clip
 * lists in undo history and the offline renderer can consume the same values
 * the timeline shows. No Web Audio types are referenced; the coordinator maps
 * these numbers onto AudioBufferSourceNode / GainNode / BiquadFilterNode
 * parameters (and OfflineAudioContext for export).
 *
 * Time model: all times are seconds. A clip occupies the timeline interval
 * [startSeconds, startSeconds + durationSeconds) and plays the source
 * interval [offsetSeconds, offsetSeconds + durationSeconds).
 */

export type Clip = {
  id: string;
  sourceId: string;
  /** Timeline position of the clip's first sample. */
  startSeconds: number;
  /** Position inside the source buffer where playback begins. */
  offsetSeconds: number;
  durationSeconds: number;
  fadeInSeconds: number;
  fadeOutSeconds: number;
  /** Per-clip gain trim, clamped to -24..+12 dB by clampClip. */
  gainDb: number;
};

export type EqSettings = { lowDb: number; midDb: number; highDb: number };

export type History<T> = { past: T[]; present: T; future: T[] };

const MIN_CLIP_DURATION_SECONDS = 0.01;
const MIN_TRIM_DURATION_SECONDS = 0.05;
const SPLIT_MARGIN_SECONDS = 0.02;
const MIN_GAIN_DB = -24;
const MAX_GAIN_DB = 12;
const MAX_EQ_DB = 15;
const DB_FLOOR = -60;
const CLIP_THRESHOLD = 0.999;
const DEFAULT_HISTORY_CAP = 50;

let idCounter = 0;

function generateId(): string {
  const cryptoObject = globalThis.crypto;
  if (cryptoObject && typeof cryptoObject.randomUUID === "function") return cryptoObject.randomUUID();
  idCounter += 1;
  return `clip-${Date.now().toString(36)}-${idCounter.toString(36)}-${Math.floor(Math.random() * 0xffffffff).toString(36)}`;
}

/** Finite value or fallback; keeps NaN/Infinity from poisoning clip math. */
function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Scale fades down proportionally (preserving their ratio) when their sum
 * exceeds the clip duration, so fade-in and fade-out never overlap past the
 * clip body. Negative / non-finite fades become 0.
 */
function normalizeFades(durationSeconds: number, fadeInSeconds: number, fadeOutSeconds: number): { fadeInSeconds: number; fadeOutSeconds: number } {
  let fadeIn = Math.max(0, finiteOr(fadeInSeconds, 0));
  let fadeOut = Math.max(0, finiteOr(fadeOutSeconds, 0));
  const total = fadeIn + fadeOut;
  if (total > durationSeconds && total > 0) {
    const scale = Math.max(0, durationSeconds) / total;
    fadeIn *= scale;
    fadeOut *= scale;
  }
  return { fadeInSeconds: fadeIn, fadeOutSeconds: fadeOut };
}

/**
 * Create a clip from the two required fields; everything else defaults to 0
 * and an id is generated unless one is supplied. Values are stored as given —
 * pass the result through clampClip once the source duration is known.
 */
export function makeClip(partial: Partial<Clip> & { sourceId: string; durationSeconds: number }): Clip {
  return {
    id: partial.id ?? generateId(),
    sourceId: partial.sourceId,
    startSeconds: partial.startSeconds ?? 0,
    offsetSeconds: partial.offsetSeconds ?? 0,
    durationSeconds: partial.durationSeconds,
    fadeInSeconds: partial.fadeInSeconds ?? 0,
    fadeOutSeconds: partial.fadeOutSeconds ?? 0,
    gainDb: partial.gainDb ?? 0,
  };
}

/**
 * Bring a clip inside every invariant, returning a new clip:
 * start >= 0, offset >= 0, duration >= 0.01 (unless the source itself is
 * shorter, in which case the source bound wins), offset + duration <=
 * sourceDurationSeconds (duration is trimmed; if the offset alone leaves less
 * than the minimum duration, the offset is pulled back), fades >= 0 with
 * fadeIn + fadeOut <= duration (scaled down proportionally), and gainDb
 * clamped to -24..+12. Non-finite fields fall back to safe values.
 */
export function clampClip(clip: Clip, sourceDurationSeconds: number): Clip {
  const sourceDuration = Math.max(0, finiteOr(sourceDurationSeconds, 0));
  let offsetSeconds = clamp(finiteOr(clip.offsetSeconds, 0), 0, sourceDuration);
  let durationSeconds = Math.max(MIN_CLIP_DURATION_SECONDS, finiteOr(clip.durationSeconds, MIN_CLIP_DURATION_SECONDS));
  if (offsetSeconds + durationSeconds > sourceDuration) {
    durationSeconds = sourceDuration - offsetSeconds;
    if (durationSeconds < MIN_CLIP_DURATION_SECONDS) {
      offsetSeconds = Math.max(0, sourceDuration - MIN_CLIP_DURATION_SECONDS);
      durationSeconds = sourceDuration - offsetSeconds;
    }
  }
  const fades = normalizeFades(durationSeconds, clip.fadeInSeconds, clip.fadeOutSeconds);
  return {
    ...clip,
    startSeconds: Math.max(0, finiteOr(clip.startSeconds, 0)),
    offsetSeconds,
    durationSeconds,
    fadeInSeconds: fades.fadeInSeconds,
    fadeOutSeconds: fades.fadeOutSeconds,
    gainDb: clamp(finiteOr(clip.gainDb, 0), MIN_GAIN_DB, MAX_GAIN_DB),
  };
}

/**
 * Trim one edge by deltaSeconds (positive delta moves the edge later).
 * The "start" edge moves startSeconds and offsetSeconds together so the clip
 * end stays fixed on the timeline; the "end" edge changes durationSeconds
 * only. Both respect the 0.05 s minimum duration, start/offset >= 0 and the
 * source end. Fades are re-normalized if the clip shrank below their sum.
 */
export function trimClip(clip: Clip, edge: "start" | "end", deltaSeconds: number, sourceDurationSeconds: number): Clip {
  const delta = finiteOr(deltaSeconds, 0);
  const sourceDuration = Math.max(0, finiteOr(sourceDurationSeconds, 0));
  if (edge === "start") {
    // Earliest the start edge can go is bounded by both timeline 0 and source 0;
    // latest is bounded by the minimum duration (0 if already at/below it, so a
    // short clip can still be extended backwards but never shrunk further).
    const minDelta = -Math.min(clip.startSeconds, clip.offsetSeconds);
    const maxDelta = Math.max(0, clip.durationSeconds - MIN_TRIM_DURATION_SECONDS);
    const applied = clamp(delta, minDelta, maxDelta);
    const durationSeconds = clip.durationSeconds - applied;
    const fades = normalizeFades(durationSeconds, clip.fadeInSeconds, clip.fadeOutSeconds);
    return {
      ...clip,
      startSeconds: clip.startSeconds + applied,
      offsetSeconds: clip.offsetSeconds + applied,
      durationSeconds,
      fadeInSeconds: fades.fadeInSeconds,
      fadeOutSeconds: fades.fadeOutSeconds,
    };
  }
  const maxDuration = Math.max(0, sourceDuration - clip.offsetSeconds);
  const durationSeconds = clamp(clip.durationSeconds + delta, Math.min(MIN_TRIM_DURATION_SECONDS, maxDuration), maxDuration);
  const fades = normalizeFades(durationSeconds, clip.fadeInSeconds, clip.fadeOutSeconds);
  return {
    ...clip,
    durationSeconds,
    fadeInSeconds: fades.fadeInSeconds,
    fadeOutSeconds: fades.fadeOutSeconds,
  };
}

/**
 * Split a clip at a timeline position. Returns null unless the split point is
 * strictly inside the clip with more than 0.02 s on both sides. The left half
 * keeps the original id and fade-in (clamped to its new duration) with
 * fadeOut 0; the right half gets a fresh id (or makeId()), starts at the
 * split point with the offset advanced accordingly, fadeIn 0 and the original
 * fade-out (clamped to its new duration). Gain and source are inherited.
 */
export function splitClip(clip: Clip, atSeconds: number, makeId?: () => string): [Clip, Clip] | null {
  const endSeconds = clipEndSeconds(clip);
  if (!Number.isFinite(atSeconds)) return null;
  // Epsilon keeps float dust (e.g. 2.02 - 2 = 0.020000000000000018) from
  // letting an exactly-at-the-margin split through.
  if (atSeconds - clip.startSeconds <= SPLIT_MARGIN_SECONDS + 1e-9) return null;
  if (endSeconds - atSeconds <= SPLIT_MARGIN_SECONDS + 1e-9) return null;
  const leftDuration = atSeconds - clip.startSeconds;
  const rightDuration = endSeconds - atSeconds;
  const left: Clip = {
    ...clip,
    durationSeconds: leftDuration,
    fadeInSeconds: Math.min(Math.max(0, finiteOr(clip.fadeInSeconds, 0)), leftDuration),
    fadeOutSeconds: 0,
  };
  const right: Clip = {
    ...clip,
    id: makeId ? makeId() : generateId(),
    startSeconds: atSeconds,
    offsetSeconds: clip.offsetSeconds + leftDuration,
    durationSeconds: rightDuration,
    fadeInSeconds: 0,
    fadeOutSeconds: Math.min(Math.max(0, finiteOr(clip.fadeOutSeconds, 0)), rightDuration),
  };
  return [left, right];
}

/**
 * Copy a clip with a fresh id, placed immediately after the original ends
 * plus gapSeconds (default 0; negative/non-finite gaps count as 0).
 */
export function duplicateClip(clip: Clip, gapSeconds = 0, makeId?: () => string): Clip {
  const gap = Math.max(0, finiteOr(gapSeconds, 0));
  return {
    ...clip,
    id: makeId ? makeId() : generateId(),
    startSeconds: clipEndSeconds(clip) + gap,
  };
}

/** Move a clip to a new timeline start, clamped to >= 0. */
export function moveClip(clip: Clip, startSeconds: number): Clip {
  return { ...clip, startSeconds: Math.max(0, finiteOr(startSeconds, 0)) };
}

/** Timeline position where the clip ends (exclusive). */
export function clipEndSeconds(clip: Clip): number {
  return clip.startSeconds + clip.durationSeconds;
}

/**
 * Fade multiplier (0..1) at a timeline position: 0 outside
 * [startSeconds, endSeconds), ramping linearly during fade-in and fade-out,
 * 1 in the body. The ramps are linear (constant slope), not equal-power —
 * simple and predictable for single-clip fades; note a linear crossfade
 * between two clips dips ~3 dB at the midpoint, so overlapping crossfades
 * that must hold constant power need an equal-power curve at render time.
 * When fades overlap (only possible on an unclamped clip) the smaller
 * multiplier wins. Does not include the clip's gainDb.
 */
export function fadeGainAt(clip: Clip, timelineSeconds: number): number {
  const endSeconds = clipEndSeconds(clip);
  if (!Number.isFinite(timelineSeconds) || timelineSeconds < clip.startSeconds || timelineSeconds >= endSeconds) return 0;
  const position = timelineSeconds - clip.startSeconds;
  const remaining = endSeconds - timelineSeconds;
  let gain = 1;
  if (clip.fadeInSeconds > 0 && position < clip.fadeInSeconds) gain = Math.min(gain, position / clip.fadeInSeconds);
  if (clip.fadeOutSeconds > 0 && remaining < clip.fadeOutSeconds) gain = Math.min(gain, remaining / clip.fadeOutSeconds);
  return clamp(gain, 0, 1);
}

/** Decibels to linear gain: 10^(dB/20). -Infinity dB gives 0. */
export function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}

/** Linear gain to decibels, floored at -60 dB (silence and below). */
export function gainToDb(gain: number): number {
  if (!(gain > 0)) return DB_FLOOR;
  return Math.max(DB_FLOOR, 20 * Math.log10(gain));
}

/**
 * Equal-power stereo pan law. Pan is clamped to -1 (hard left) .. +1 (hard
 * right); center (0) gives left = right = ~0.7071, and left^2 + right^2 = 1
 * everywhere so perceived loudness stays constant across the sweep.
 */
export function panGains(pan: number): { left: number; right: number } {
  const clampedPan = clamp(finiteOr(pan, 0), -1, 1);
  const angle = ((clampedPan + 1) * Math.PI) / 4;
  return { left: Math.cos(angle), right: Math.sin(angle) };
}

/**
 * Biquad parameters for a 3-band EQ: 200 Hz low shelf, 1000 Hz peaking
 * (Q 0.9), 4000 Hz high shelf (shelf Q 0.7071). Band gains are clamped to
 * -15..+15 dB; non-finite gains count as 0. The coordinator copies type /
 * frequency / gain / Q onto BiquadFilterNodes.
 */
export function eqBandParams(eq: EqSettings): Array<{ type: "lowshelf" | "peaking" | "highshelf"; frequency: number; gainDb: number; Q: number }> {
  const bandGain = (db: number): number => clamp(finiteOr(db, 0), -MAX_EQ_DB, MAX_EQ_DB);
  return [
    { type: "lowshelf", frequency: 200, gainDb: bandGain(eq.lowDb), Q: Math.SQRT1_2 },
    { type: "peaking", frequency: 1000, gainDb: bandGain(eq.midDb), Q: 0.9 },
    { type: "highshelf", frequency: 4000, gainDb: bandGain(eq.highDb), Q: Math.SQRT1_2 },
  ];
}

/**
 * Tanh soft limiter for one sample: ceiling * tanh(x / ceiling), with the
 * ceiling defaulting to 0.98 (invalid ceilings fall back to 0.98). Odd
 * symmetric, softLimitSample(0) = 0, slope 1 at the origin so small signals
 * pass through near-linearly, monotonic, and |output| stays strictly below
 * the ceiling (a final guard counters floating-point tanh saturating to
 * exactly 1 for huge inputs).
 */
export function softLimitSample(x: number, ceiling = 0.98): number {
  const limit = Number.isFinite(ceiling) && ceiling > 0 ? ceiling : 0.98;
  if (Number.isNaN(x)) return 0;
  const cap = limit * (1 - 1e-12);
  return clamp(limit * Math.tanh(x / limit), -cap, cap);
}

/**
 * Peak / RMS loudness over all channels combined. clippedSamples counts
 * samples with |x| >= 0.999. peakDb and rmsDb are floored at -60 dB, so
 * empty or silent input reports zeros with -60 dB rather than -Infinity.
 * Non-finite samples are skipped entirely.
 */
export function measureLoudness(channels: readonly Float32Array[]): { peak: number; peakDb: number; rms: number; rmsDb: number; clippedSamples: number } {
  let peak = 0;
  let sumSquares = 0;
  let sampleCount = 0;
  let clippedSamples = 0;
  for (const channel of channels) {
    for (let i = 0; i < channel.length; i += 1) {
      const sample = channel[i];
      if (!Number.isFinite(sample)) continue;
      const magnitude = Math.abs(sample);
      if (magnitude > peak) peak = magnitude;
      if (magnitude >= CLIP_THRESHOLD) clippedSamples += 1;
      sumSquares += sample * sample;
      sampleCount += 1;
    }
  }
  const rms = sampleCount > 0 ? Math.sqrt(sumSquares / sampleCount) : 0;
  return { peak, peakDb: gainToDb(peak), rms, rmsDb: gainToDb(rms), clippedSamples };
}

/** Start a history whose present is the given state, with nothing to undo/redo. */
export function createHistory<T>(present: T): History<T> {
  return { past: [], present, future: [] };
}

/**
 * Record a new present: the old present moves onto the past stack, the redo
 * (future) branch is cleared, and the past stack is capped at `cap` entries
 * (default 50, oldest dropped first; cap 0 keeps no undo steps).
 */
export function pushHistory<T>(history: History<T>, next: T, cap = DEFAULT_HISTORY_CAP): History<T> {
  const limit = Number.isFinite(cap) ? Math.max(0, Math.floor(cap)) : DEFAULT_HISTORY_CAP;
  const past = [...history.past, history.present];
  return {
    past: limit === 0 ? [] : past.slice(-limit),
    present: next,
    future: [],
  };
}

/** Step back one state; a no-op (same history returned) when there is no past. */
export function undoHistory<T>(history: History<T>): History<T> {
  if (history.past.length === 0) return history;
  return {
    past: history.past.slice(0, -1),
    present: history.past[history.past.length - 1],
    future: [history.present, ...history.future],
  };
}

/** Step forward one state; a no-op (same history returned) when there is no future. */
export function redoHistory<T>(history: History<T>): History<T> {
  if (history.future.length === 0) return history;
  return {
    past: [...history.past, history.present],
    present: history.future[0],
    future: history.future.slice(1),
  };
}

export function canUndo<T>(history: History<T>): boolean {
  return history.past.length > 0;
}

export function canRedo<T>(history: History<T>): boolean {
  return history.future.length > 0;
}

/**
 * Length of an offline render covering every clip: the latest clip end, or 0
 * when there are no clips. The coordinator may add reverb/tail padding.
 */
export function renderPlanDurationSeconds(clips: readonly Clip[]): number {
  let duration = 0;
  for (const clip of clips) duration = Math.max(duration, clipEndSeconds(clip));
  return duration;
}

/** New array sorted by startSeconds, ties broken by id. Input is not mutated. */
export function sortClips(clips: readonly Clip[]): Clip[] {
  return [...clips].sort((a, b) => {
    if (a.startSeconds !== b.startSeconds) return a.startSeconds - b.startSeconds;
    if (a.id < b.id) return -1;
    if (a.id > b.id) return 1;
    return 0;
  });
}
