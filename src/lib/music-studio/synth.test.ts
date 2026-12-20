import test from "node:test";
import assert from "node:assert/strict";
import {
  adsrGainAt,
  DEFAULT_ADSR,
  defaultPattern,
  midiToFrequency,
  noteName,
  oscillatorSample,
  patternDurationSeconds,
  renderDrumHit,
  renderPattern,
  renderSynthNote,
  validatePattern,
  type DrumVoice,
  type Waveform,
} from "./synth.ts";

const SAMPLE_RATE = 44100;

function peak(samples: Float32Array): number {
  let max = 0;
  for (const sample of samples) max = Math.max(max, Math.abs(sample));
  return max;
}

test("midiToFrequency and noteName", () => {
  assert.equal(midiToFrequency(69), 440);
  assert.ok(Math.abs(midiToFrequency(60) - 261.6256) < 0.001);
  assert.ok(Math.abs(midiToFrequency(81) - 880) < 1e-9);
  assert.equal(noteName(60), "C4");
  assert.equal(noteName(61), "C#4");
  assert.equal(noteName(69), "A4");
  assert.equal(noteName(59), "B3");
  assert.equal(noteName(72), "C5");
  assert.equal(noteName(36), "C2");
});

test("adsrGainAt follows attack, decay, sustain, and release", () => {
  const adsr = { attackSeconds: 0.1, decaySeconds: 0.2, sustainLevel: 0.5, releaseSeconds: 0.3 };
  assert.equal(adsrGainAt(adsr, -1, null), 0);
  assert.equal(adsrGainAt(adsr, 0, null), 0);
  assert.ok(Math.abs(adsrGainAt(adsr, 0.05, null) - 0.5) < 1e-9);
  assert.ok(Math.abs(adsrGainAt(adsr, 0.1, null) - 1) < 1e-9);
  assert.ok(Math.abs(adsrGainAt(adsr, 0.2, null) - 0.75) < 1e-9);
  assert.ok(Math.abs(adsrGainAt(adsr, 0.3, null) - 0.5) < 1e-9);
  assert.equal(adsrGainAt(adsr, 10, null), 0.5);
  // Release from sustain.
  assert.ok(Math.abs(adsrGainAt(adsr, 1.15, 1) - 0.25) < 1e-9);
  assert.equal(adsrGainAt(adsr, 1.3, 1), 0);
  assert.equal(adsrGainAt(adsr, 5, 1), 0);
  // Release mid-attack starts from the partial level, no jump.
  assert.ok(Math.abs(adsrGainAt(adsr, 0.05, 0.05) - 0.5) < 1e-9);
  assert.ok(Math.abs(adsrGainAt(adsr, 0.2, 0.05) - 0.25) < 1e-9);
  // Sustain clamping and zero-time guards.
  assert.equal(adsrGainAt({ ...adsr, sustainLevel: 2 }, 10, null), 1);
  assert.equal(adsrGainAt({ attackSeconds: 0, decaySeconds: 0, sustainLevel: 0.5, releaseSeconds: 0 }, 0.01, null), 0.5);
  assert.ok(DEFAULT_ADSR.attackSeconds > 0 && DEFAULT_ADSR.sustainLevel > 0 && DEFAULT_ADSR.sustainLevel < 1);
});

test("oscillatorSample stays in -1..1 with expected shapes", () => {
  const waves: Waveform[] = ["sine", "triangle", "square", "sawtooth"];
  for (const wave of waves) {
    for (let i = 0; i < 1000; i += 1) {
      const sample = oscillatorSample(wave, i / 97 - 3);
      assert.ok(sample >= -1 && sample <= 1, `${wave} at ${i}: ${sample}`);
    }
  }
  assert.equal(oscillatorSample("sine", 0), 0);
  assert.ok(Math.abs(oscillatorSample("sine", 0.25) - 1) < 1e-12);
  assert.equal(oscillatorSample("triangle", 0), 0);
  assert.equal(oscillatorSample("triangle", 0.25), 1);
  assert.equal(oscillatorSample("triangle", 0.75), -1);
  assert.equal(oscillatorSample("square", 0.1), 1);
  assert.equal(oscillatorSample("square", 0.6), -1);
  assert.equal(oscillatorSample("sawtooth", 0), -1);
  assert.ok(Math.abs(oscillatorSample("sawtooth", 0.5)) < 1e-12);
  // Phase wraps by whole cycles.
  assert.equal(oscillatorSample("sawtooth", 3.25), oscillatorSample("sawtooth", 0.25));
});

test("renderSynthNote length, peak ceiling, and non-silence", () => {
  const note = renderSynthNote({ midi: 69, durationSeconds: 0.5, sampleRate: SAMPLE_RATE });
  assert.equal(note.length, Math.round(0.5 * SAMPLE_RATE));
  assert.ok(peak(note) > 0.5, "audible");
  assert.ok(peak(note) <= 0.8 + 1e-6, "default velocity ceiling");
  // Envelope completes inside the buffer: tail is (near) silent.
  assert.ok(Math.abs(note[note.length - 1]) < 0.01);

  const quiet = renderSynthNote({ midi: 60, durationSeconds: 0.25, sampleRate: SAMPLE_RATE, waveform: "square", velocity: 0.3 });
  assert.ok(peak(quiet) <= 0.3 + 1e-6 && peak(quiet) > 0.2);

  assert.equal(renderSynthNote({ midi: 60, durationSeconds: 0, sampleRate: SAMPLE_RATE }).length, 0);
  assert.equal(renderSynthNote({ midi: 60, durationSeconds: 1, sampleRate: 0 }).length, 0);
});

test("renderDrumHit durations, determinism, and velocity ceiling", () => {
  const expected: Record<DrumVoice, number> = { kick: 0.35, snare: 0.25, hat: 0.08, clap: 0.3 };
  for (const voice of Object.keys(expected) as DrumVoice[]) {
    const hit = renderDrumHit(voice, SAMPLE_RATE);
    assert.equal(hit.length, Math.round(expected[voice] * SAMPLE_RATE), voice);
    assert.ok(peak(hit) > 0.2, `${voice} audible`);
    assert.ok(peak(hit) <= 0.9 + 1e-6, `${voice} ceiling`);
    // Deterministic: identical samples on re-render.
    assert.deepEqual(renderDrumHit(voice, SAMPLE_RATE), hit);
  }
  assert.ok(peak(renderDrumHit("kick", SAMPLE_RATE, 0.4)) <= 0.4 + 1e-6);
  assert.equal(peak(renderDrumHit("snare", SAMPLE_RATE, 0)), 0);
  // Different voices sound different.
  assert.notDeepEqual(renderDrumHit("kick", SAMPLE_RATE), renderDrumHit("hat", SAMPLE_RATE));
});

test("patternDurationSeconds treats steps as 16ths", () => {
  assert.equal(patternDurationSeconds(defaultPattern()), 2); // 16 steps at 120bpm = one 2s bar
  assert.equal(patternDurationSeconds({ bpm: 60, stepsPerBar: 16, bars: 2, tracks: [] }), 8);
  assert.equal(patternDurationSeconds({ bpm: 0, stepsPerBar: 16, bars: 1, tracks: [] }), 0);
});

test("validatePattern normalizes persisted patterns and rejects garbage", () => {
  const valid = validatePattern(defaultPattern());
  assert.deepEqual(valid, defaultPattern());

  const clamped = validatePattern({
    bpm: 999,
    stepsPerBar: 4,
    bars: 1,
    tracks: [
      { kind: "drum", steps: [true, true, true, true, true, true] },
      { id: "lead", kind: "synth", midi: 200, waveform: "bogus", steps: [true] },
    ],
  });
  assert.ok(clamped);
  assert.equal(clamped.bpm, 240);
  assert.equal(clamped.tracks[0].id, "track-1");
  assert.equal(clamped.tracks[0].voice, "kick");
  assert.deepEqual(clamped.tracks[0].steps, [true, true, true, true]); // truncated
  assert.equal(clamped.tracks[1].midi, 127);
  assert.equal(clamped.tracks[1].waveform, "sine");
  assert.deepEqual(clamped.tracks[1].steps, [true, false, false, false]); // padded

  assert.equal(validatePattern({ bpm: 10, stepsPerBar: 16, bars: 1, tracks: [] })?.bpm, 40);
  for (const garbage of [null, 42, "pattern", [], {}, { bpm: "120", stepsPerBar: 16, bars: 1, tracks: [] },
    { bpm: 120, stepsPerBar: 16, bars: 1, tracks: [{ kind: "vocal", steps: [] }] },
    { bpm: 120, stepsPerBar: 16, bars: 1, tracks: [{ kind: "drum" }] }]) {
    assert.equal(validatePattern(garbage), null);
  }
});

test("renderPattern mixes a bounded, non-silent, deterministic stereo buffer", () => {
  const pattern = defaultPattern();
  const { left, right } = renderPattern(pattern, SAMPLE_RATE);
  assert.equal(left.length, Math.round(2 * SAMPLE_RATE));
  assert.equal(right.length, left.length);
  assert.ok(peak(left) > 0.3 && peak(right) > 0.3, "audible in both channels");
  assert.ok(peak(left) <= 0.98 + 1e-6 && peak(right) <= 0.98 + 1e-6, "soft-limit ceiling");
  // Synth pan makes channels differ; render is deterministic.
  assert.notDeepEqual(left, right);
  const again = renderPattern(pattern, SAMPLE_RATE);
  assert.deepEqual(again.left, left);
  assert.deepEqual(again.right, right);

  // Empty pattern renders silence of the right length.
  const silent = renderPattern({ bpm: 120, stepsPerBar: 16, bars: 1, tracks: [] }, SAMPLE_RATE);
  assert.equal(silent.left.length, Math.round(2 * SAMPLE_RATE));
  assert.equal(peak(silent.left), 0);

  // Even a wall of simultaneous hits stays under the ceiling.
  const wall = renderPattern({
    bpm: 240, stepsPerBar: 16, bars: 1,
    tracks: Array.from({ length: 12 }, (_, i) => ({ id: `k${i}`, kind: "drum" as const, voice: "kick" as const, steps: Array(16).fill(true) })),
  }, SAMPLE_RATE);
  assert.ok(peak(wall.left) <= 0.98 + 1e-6);
});
