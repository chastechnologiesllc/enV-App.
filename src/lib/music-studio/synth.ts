/**
 * Pure, dependency-free synthesis primitives for Music Studio: oscillators,
 * an ADSR envelope, synthesized drum voices, and a 16th-note step sequencer
 * that renders to PCM. No Web Audio dependency, so everything here is
 * testable in Node and reusable for offline export rendering.
 *
 * Rendering is deterministic — noise comes from a seeded PRNG, never
 * `Math.random` — so the same pattern always renders sample-identical audio.
 */

export function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

/** Scientific pitch notation, e.g. 60 → "C4", 61 → "C#4", 69 → "A4". */
export function noteName(midi: number): string {
  const rounded = Math.round(midi);
  return `${NOTE_NAMES[((rounded % 12) + 12) % 12]}${Math.floor(rounded / 12) - 1}`;
}

export type Adsr = {
  attackSeconds: number;
  decaySeconds: number;
  sustainLevel: number;
  releaseSeconds: number;
};

export const DEFAULT_ADSR: Adsr = {
  attackSeconds: 0.01,
  decaySeconds: 0.1,
  sustainLevel: 0.7,
  releaseSeconds: 0.15,
};

/**
 * Envelope gain (0–1) at time `tSeconds` for a note started at t=0.
 * Attack ramps 0→1, decay falls to the sustain level, sustain holds until
 * `noteOffSeconds` (null = held indefinitely), then release falls linearly
 * to 0 — from whatever level the envelope had reached at note-off, so a
 * note released mid-attack doesn't jump. Sustain is clamped to 0–1 and each
 * stage is at least 1 ms to avoid division by zero / clicks.
 */
export function adsrGainAt(adsr: Adsr, tSeconds: number, noteOffSeconds: number | null): number {
  if (!Number.isFinite(tSeconds) || tSeconds < 0) return 0;
  const attack = Math.max(0.001, adsr.attackSeconds || 0);
  const decay = Math.max(0.001, adsr.decaySeconds || 0);
  const release = Math.max(0.001, adsr.releaseSeconds || 0);
  const sustain = Math.max(0, Math.min(1, adsr.sustainLevel || 0));

  const heldGain = (t: number): number => {
    if (t < attack) return t / attack;
    if (t < attack + decay) return 1 - (1 - sustain) * ((t - attack) / decay);
    return sustain;
  };

  if (noteOffSeconds === null || tSeconds < noteOffSeconds) return heldGain(tSeconds);
  const releaseElapsed = tSeconds - noteOffSeconds;
  if (releaseElapsed >= release) return 0;
  return heldGain(Math.max(0, noteOffSeconds)) * (1 - releaseElapsed / release);
}

export type Waveform = "sine" | "triangle" | "square" | "sawtooth";

/**
 * One oscillator sample at `phase` cycles (any real number), output −1..1.
 * Square and sawtooth are naive (no band-limiting), so they alias at high
 * pitches — acceptable for a step-sequencer sketchpad; use sine/triangle
 * for high notes if aliasing is audible.
 */
export function oscillatorSample(wave: Waveform, phase: number): number {
  const frac = phase - Math.floor(phase);
  switch (wave) {
    case "triangle":
      if (frac < 0.25) return 4 * frac;
      if (frac < 0.75) return 2 - 4 * frac;
      return 4 * frac - 4;
    case "square":
      return frac < 0.5 ? 1 : -1;
    case "sawtooth":
      return 2 * frac - 1;
    default:
      return Math.sin(2 * Math.PI * frac);
  }
}

function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
}

/**
 * Render a mono synth note to PCM. Note-off is placed at
 * `durationSeconds − release` so the envelope completes inside the buffer.
 * Peak amplitude never exceeds `velocity` (default 0.8).
 */
export function renderSynthNote(opts: {
  midi: number;
  durationSeconds: number;
  sampleRate: number;
  waveform?: Waveform;
  adsr?: Adsr;
  velocity?: number;
}): Float32Array {
  const { durationSeconds, sampleRate } = opts;
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0 || !Number.isFinite(sampleRate) || sampleRate <= 0) {
    return new Float32Array(0);
  }
  const baseAdsr = opts.adsr ?? DEFAULT_ADSR;
  const velocity = clamp01(opts.velocity ?? 0.8);
  const frequency = midiToFrequency(opts.midi);
  // Cap the release at half the note so short notes (e.g. one 16th step,
  // shorter than the default release) still sound and finish in-buffer.
  const release = Math.min(Math.max(0.001, baseAdsr.releaseSeconds || 0), durationSeconds / 2);
  const adsr: Adsr = { ...baseAdsr, releaseSeconds: release };
  const noteOff = durationSeconds - release;
  const length = Math.round(durationSeconds * sampleRate);
  const out = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    const t = i / sampleRate;
    out[i] = oscillatorSample(opts.waveform ?? "sine", frequency * t) * adsrGainAt(adsr, t, noteOff) * velocity;
  }
  return out;
}

export type DrumVoice = "kick" | "snare" | "hat" | "clap";

const DRUM_DURATIONS: Record<DrumVoice, number> = { kick: 0.35, snare: 0.25, hat: 0.08, clap: 0.3 };
const DRUM_SEEDS: Record<DrumVoice, number> = { kick: 0x1a2b3c4d, snare: 0x5e6f7788, hat: 0x99aabbcc, clap: 0xddeeff00 };

/** mulberry32: tiny deterministic PRNG so drum noise is stable across renders. */
function seededNoise(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let z = state;
    z = Math.imul(z ^ (z >>> 15), z | 1);
    z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
    return (((z ^ (z >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };
}

/**
 * Render one synthesized drum hit to mono PCM: kick is a pitch-dropping
 * sine, snare is noise + a 190 Hz body tone, hat is short differenced
 * (highpass-ish) noise, clap is three quick noise bursts plus a tail.
 * Deterministic — repeated calls return identical samples. Peak amplitude
 * never exceeds `velocity` (default 0.9).
 */
export function renderDrumHit(voice: DrumVoice, sampleRate: number, velocity = 0.9): Float32Array {
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) return new Float32Array(0);
  const level = clamp01(velocity);
  const length = Math.round(DRUM_DURATIONS[voice] * sampleRate);
  const out = new Float32Array(length);
  const noise = seededNoise(DRUM_SEEDS[voice]);
  let phase = 0;
  let previousNoise = 0;
  for (let i = 0; i < length; i += 1) {
    const t = i / sampleRate;
    const white = noise();
    let sample = 0;
    switch (voice) {
      case "kick": {
        const frequency = 45 + 105 * Math.exp(-t * 30);
        phase += frequency / sampleRate;
        sample = Math.sin(2 * Math.PI * phase) * Math.exp(-t * 12);
        break;
      }
      case "snare":
        sample = white * 0.7 * Math.exp(-t * 18) + Math.sin(2 * Math.PI * 190 * t) * 0.5 * Math.exp(-t * 30);
        break;
      case "hat":
        sample = (white - previousNoise) * 0.5 * Math.exp(-t * 60);
        break;
      case "clap": {
        let amp = 0;
        for (const burstAt of [0, 0.01, 0.02]) {
          if (t >= burstAt) amp += Math.exp(-(t - burstAt) * 90);
        }
        if (t >= 0.03) amp += 0.7 * Math.exp(-(t - 0.03) * 14);
        sample = (white - previousNoise * 0.5) * 0.45 * amp;
        break;
      }
    }
    previousNoise = white;
    out[i] = sample;
  }
  // Guarantee the velocity ceiling regardless of voice-internal gains.
  let peak = 0;
  for (const sample of out) peak = Math.max(peak, Math.abs(sample));
  if (peak > level && peak > 0) {
    const scale = level / peak;
    for (let i = 0; i < length; i += 1) out[i] *= scale;
  }
  return out;
}

export type StepPattern = {
  bpm: number;
  stepsPerBar: number;
  bars: number;
  tracks: Array<{
    id: string;
    kind: "drum" | "synth";
    voice?: DrumVoice;
    midi?: number;
    waveform?: Waveform;
    steps: boolean[];
  }>;
};

/** Steps are 16th notes: one step lasts `60 / bpm / 4` seconds. */
export function patternDurationSeconds(p: StepPattern): number {
  if (!Number.isFinite(p.bpm) || p.bpm <= 0) return 0;
  return p.stepsPerBar * p.bars * (60 / p.bpm / 4);
}

const DRUM_VOICES: DrumVoice[] = ["kick", "snare", "hat", "clap"];
const WAVEFORMS: Waveform[] = ["sine", "triangle", "square", "sawtooth"];

/**
 * Validate/normalize an unknown value (e.g. a pattern loaded from project
 * persistence) into a {@link StepPattern}, or `null` if it isn't
 * structurally a pattern. BPM is clamped to 40–240, step arrays are padded
 * with `false`/truncated to `stepsPerBar * bars`, and missing optional
 * track fields get sensible defaults. Never throws, never mutates input.
 */
export function validatePattern(input: unknown): StepPattern | null {
  try {
    if (input === null || typeof input !== "object") return null;
    const raw = input as Record<string, unknown>;
    if (typeof raw.bpm !== "number" || !Number.isFinite(raw.bpm)) return null;
    if (typeof raw.stepsPerBar !== "number" || !Number.isFinite(raw.stepsPerBar)) return null;
    if (typeof raw.bars !== "number" || !Number.isFinite(raw.bars)) return null;
    if (!Array.isArray(raw.tracks)) return null;

    const stepsPerBar = Math.max(1, Math.min(64, Math.round(raw.stepsPerBar)));
    const bars = Math.max(1, Math.min(64, Math.round(raw.bars)));
    const totalSteps = stepsPerBar * bars;
    const tracks: StepPattern["tracks"] = [];

    for (let i = 0; i < raw.tracks.length; i += 1) {
      const track = raw.tracks[i] as Record<string, unknown> | null;
      if (track === null || typeof track !== "object") return null;
      if (track.kind !== "drum" && track.kind !== "synth") return null;
      if (!Array.isArray(track.steps)) return null;
      const rawSteps = track.steps as unknown[];
      const steps = Array.from({ length: totalSteps }, (_, step) => rawSteps[step] === true);
      const id = typeof track.id === "string" && track.id.length > 0 ? track.id : `track-${i + 1}`;
      if (track.kind === "drum") {
        const voice = DRUM_VOICES.includes(track.voice as DrumVoice) ? (track.voice as DrumVoice) : "kick";
        tracks.push({ id, kind: "drum", voice, steps });
      } else {
        const midi = typeof track.midi === "number" && Number.isFinite(track.midi)
          ? Math.max(0, Math.min(127, Math.round(track.midi)))
          : 60;
        const waveform = WAVEFORMS.includes(track.waveform as Waveform) ? (track.waveform as Waveform) : "sine";
        tracks.push({ id, kind: "synth", midi, waveform, steps });
      }
    }

    return { bpm: Math.max(40, Math.min(240, raw.bpm)), stepsPerBar, bars, tracks };
  } catch {
    return null;
  }
}

/**
 * Render a pattern to stereo PCM. Drum tracks are centered; synth tracks
 * alternate a slight equal-power pan by track index. The mix is soft-limited
 * with a tanh ceiling of 0.98 (unity slope at 0), so output is always
 * bounded by ±0.98. Deterministic.
 */
export function renderPattern(p: StepPattern, sampleRate: number): { left: Float32Array; right: Float32Array } {
  if (!Number.isFinite(sampleRate) || sampleRate <= 0 || !Number.isFinite(p.bpm) || p.bpm <= 0) {
    return { left: new Float32Array(0), right: new Float32Array(0) };
  }
  const stepSeconds = 60 / p.bpm / 4;
  const totalSteps = p.stepsPerBar * p.bars;
  const length = Math.round(totalSteps * stepSeconds * sampleRate);
  const left = new Float32Array(length);
  const right = new Float32Array(length);

  p.tracks.forEach((track, trackIndex) => {
    const pan = track.kind === "synth" ? (trackIndex % 2 === 0 ? -0.3 : 0.3) : 0;
    const angle = ((pan + 1) * Math.PI) / 4;
    const gainLeft = Math.cos(angle);
    const gainRight = Math.sin(angle);
    const hit = track.kind === "drum"
      ? renderDrumHit(track.voice ?? "kick", sampleRate, 0.9)
      : renderSynthNote({ midi: track.midi ?? 60, durationSeconds: stepSeconds, sampleRate, waveform: track.waveform ?? "sine", velocity: 0.7 });
    for (let step = 0; step < Math.min(totalSteps, track.steps.length); step += 1) {
      if (!track.steps[step]) continue;
      const start = Math.round(step * stepSeconds * sampleRate);
      for (let i = 0; i < hit.length && start + i < length; i += 1) {
        left[start + i] += hit[i] * gainLeft;
        right[start + i] += hit[i] * gainRight;
      }
    }
  });

  for (let i = 0; i < length; i += 1) {
    left[i] = 0.98 * Math.tanh(left[i] / 0.98);
    right[i] = 0.98 * Math.tanh(right[i] / 0.98);
  }
  return { left, right };
}

/** A one-bar starter groove at 120 BPM: four-on-the-floor kick, backbeat snare, offbeat hats, syncopated bass. */
export function defaultPattern(): StepPattern {
  const steps = (on: number[]): boolean[] => Array.from({ length: 16 }, (_, i) => on.includes(i));
  return {
    bpm: 120,
    stepsPerBar: 16,
    bars: 1,
    tracks: [
      { id: "kick", kind: "drum", voice: "kick", steps: steps([0, 4, 8, 12]) },
      { id: "snare", kind: "drum", voice: "snare", steps: steps([4, 12]) },
      { id: "hat", kind: "drum", voice: "hat", steps: steps([2, 6, 10, 14]) },
      { id: "bass", kind: "synth", midi: 36, waveform: "triangle", steps: steps([0, 3, 6, 10, 12]) },
    ],
  };
}
