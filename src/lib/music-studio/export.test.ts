import test from "node:test";
import assert from "node:assert/strict";
import { encodeWav } from "../live-studio/wav.ts";
import { measureLoudness, softLimitSample } from "./clips.ts";
import { renderPattern, defaultPattern, patternDurationSeconds } from "./synth.ts";

/** Parse a WAV header independently of the encoder under test. */
function parseWav(buffer: ArrayBuffer) {
  const view = new DataView(buffer);
  const ascii = (offset: number, length: number) =>
    Array.from({ length }, (_, i) => String.fromCharCode(view.getUint8(offset + i))).join("");
  return {
    riff: ascii(0, 4),
    wave: ascii(8, 4),
    audioFormat: view.getUint16(20, true),
    channels: view.getUint16(22, true),
    sampleRate: view.getUint32(24, true),
    byteRate: view.getUint32(28, true),
    bitsPerSample: view.getUint16(34, true),
    dataBytes: view.getUint32(40, true),
  };
}

test("exported WAV header matches channels, sample rate, bit depth and duration", () => {
  const sampleRate = 48000;
  const seconds = 0.5;
  const frames = sampleRate * seconds;
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    left[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / sampleRate);
    right[i] = 0.25 * Math.sin((2 * Math.PI * 220 * i) / sampleRate);
  }
  for (const bitDepth of [16, 24] as const) {
    const wav = encodeWav([left, right], sampleRate, bitDepth);
    const header = parseWav(wav);
    assert.equal(header.riff, "RIFF");
    assert.equal(header.wave, "WAVE");
    assert.equal(header.audioFormat, 1, "PCM format");
    assert.equal(header.channels, 2);
    assert.equal(header.sampleRate, sampleRate);
    assert.equal(header.bitsPerSample, bitDepth);
    assert.equal(header.dataBytes, frames * 2 * (bitDepth / 8));
    assert.equal(header.byteRate, sampleRate * 2 * (bitDepth / 8));
    assert.equal(wav.byteLength, 44 + header.dataBytes);
    assert.equal(header.dataBytes / header.byteRate, seconds, "duration from header");
  }
});

test("sequencer pattern renders to a valid, bounded, non-silent WAV", () => {
  const pattern = defaultPattern();
  const sampleRate = 44100;
  const { left, right } = renderPattern(pattern, sampleRate);
  const expectedFrames = Math.round(patternDurationSeconds(pattern) * sampleRate);
  assert.ok(Math.abs(left.length - expectedFrames) <= sampleRate * 0.05, "render length ≈ pattern duration (+ tail)");
  const loudness = measureLoudness([left, right]);
  assert.ok(loudness.peak > 0.1, "pattern is audible");
  assert.ok(loudness.peak <= 0.98, "soft limiter ceiling respected");
  assert.equal(loudness.clippedSamples, 0);
  const wav = encodeWav([left, right], sampleRate, 24);
  const header = parseWav(wav);
  assert.equal(header.channels, 2);
  assert.equal(header.sampleRate, sampleRate);
  assert.equal(header.bitsPerSample, 24);
});

test("soft limiter keeps hot mixes below the ceiling before encoding", () => {
  const hot = new Float32Array([0, 0.5, 1, 2, 10, -3]);
  const limited = Float32Array.from(hot, (sample) => softLimitSample(sample));
  for (const sample of limited) assert.ok(Math.abs(sample) <= 0.981, "below ceiling allowing float32 rounding");
  assert.equal(measureLoudness([limited]).clippedSamples, 0);
});
