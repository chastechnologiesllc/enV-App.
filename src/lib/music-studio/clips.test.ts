import test from "node:test";
import assert from "node:assert/strict";
import {
  canRedo,
  canUndo,
  clampClip,
  clipEndSeconds,
  createHistory,
  dbToGain,
  duplicateClip,
  eqBandParams,
  fadeGainAt,
  gainToDb,
  makeClip,
  measureLoudness,
  moveClip,
  panGains,
  pushHistory,
  redoHistory,
  renderPlanDurationSeconds,
  softLimitSample,
  sortClips,
  splitClip,
  trimClip,
  undoHistory,
} from "./clips.ts";
import type { Clip } from "./clips.ts";

function approx(actual: number, expected: number, epsilon = 1e-9, message?: string): void {
  assert.ok(Math.abs(actual - expected) <= epsilon, message ?? `${actual} should be within ${epsilon} of ${expected}`);
}

function baseClip(overrides: Partial<Clip> = {}): Clip {
  return {
    id: "clip-a",
    sourceId: "source-1",
    startSeconds: 2,
    offsetSeconds: 1,
    durationSeconds: 4,
    fadeInSeconds: 0,
    fadeOutSeconds: 0,
    gainDb: 0,
    ...overrides,
  };
}

test("makeClip fills defaults, generates unique ids and keeps a supplied id", () => {
  const clip = makeClip({ sourceId: "src", durationSeconds: 3 });
  assert.equal(clip.sourceId, "src");
  assert.equal(clip.durationSeconds, 3);
  assert.deepEqual(
    [clip.startSeconds, clip.offsetSeconds, clip.fadeInSeconds, clip.fadeOutSeconds, clip.gainDb],
    [0, 0, 0, 0, 0],
  );
  assert.ok(clip.id.length > 0);
  assert.notEqual(makeClip({ sourceId: "src", durationSeconds: 3 }).id, clip.id);
  assert.equal(makeClip({ id: "fixed", sourceId: "src", durationSeconds: 1, startSeconds: 5 }).id, "fixed");
  assert.equal(makeClip({ id: "fixed", sourceId: "src", durationSeconds: 1, startSeconds: 5 }).startSeconds, 5);
});

test("clampClip enforces timeline, source, fade and gain bounds immutably", () => {
  const wild = baseClip({
    startSeconds: -3,
    offsetSeconds: -1,
    durationSeconds: 20,
    fadeInSeconds: 9,
    fadeOutSeconds: 3,
    gainDb: 40,
  });
  const clamped = clampClip(wild, 10);
  assert.equal(clamped.startSeconds, 0);
  assert.equal(clamped.offsetSeconds, 0);
  assert.equal(clamped.durationSeconds, 10, "duration trimmed to the source end");
  approx(clamped.fadeInSeconds, 7.5);
  approx(clamped.fadeOutSeconds, 2.5);
  approx(clamped.fadeInSeconds + clamped.fadeOutSeconds, clamped.durationSeconds);
  assert.equal(clamped.gainDb, 12);
  // Input untouched.
  assert.equal(wild.startSeconds, -3);
  assert.equal(wild.durationSeconds, 20);
  assert.notEqual(clamped, wild);

  assert.equal(clampClip(baseClip({ gainDb: -99 }), 10).gainDb, -24);
  assert.equal(clampClip(baseClip({ fadeInSeconds: -2, fadeOutSeconds: -1 }), 10).fadeInSeconds, 0);
  assert.equal(clampClip(baseClip({ fadeInSeconds: -2, fadeOutSeconds: -1 }), 10).fadeOutSeconds, 0);
});

test("clampClip scales overlapping fades proportionally and rescues out-of-source offsets", () => {
  const scaled = clampClip(baseClip({ durationSeconds: 2, fadeInSeconds: 3, fadeOutSeconds: 1 }), 10);
  approx(scaled.fadeInSeconds, 1.5);
  approx(scaled.fadeOutSeconds, 0.5);

  // Offset past the source end: pulled back so a minimum clip still fits.
  const rescued = clampClip(baseClip({ offsetSeconds: 50, durationSeconds: 4 }), 10);
  approx(rescued.offsetSeconds, 9.99);
  approx(rescued.durationSeconds, 0.01);
  assert.ok(rescued.offsetSeconds + rescued.durationSeconds <= 10 + 1e-12);

  // Zero/negative duration gets the minimum; a source shorter than the minimum wins.
  approx(clampClip(baseClip({ offsetSeconds: 0, durationSeconds: 0 }), 10).durationSeconds, 0.01);
  approx(clampClip(baseClip({ offsetSeconds: 0, durationSeconds: 5 }), 0.004).durationSeconds, 0.004);

  // Already-valid clips pass through value-identical.
  const valid = baseClip({ fadeInSeconds: 0.5, fadeOutSeconds: 0.5, gainDb: -6 });
  assert.deepEqual(clampClip(valid, 10), valid);
});

test("trimClip start edge moves start and offset together, keeping the end fixed", () => {
  const clip = baseClip(); // start 2, offset 1, duration 4, end 6
  const trimmed = trimClip(clip, "start", 1.5, 10);
  assert.equal(trimmed.startSeconds, 3.5);
  assert.equal(trimmed.offsetSeconds, 2.5);
  assert.equal(trimmed.durationSeconds, 2.5);
  assert.equal(clipEndSeconds(trimmed), 6);
  assert.equal(clip.startSeconds, 2, "input not mutated");

  const extended = trimClip(clip, "start", -0.5, 10);
  assert.equal(extended.startSeconds, 1.5);
  assert.equal(extended.offsetSeconds, 0.5);
  assert.equal(extended.durationSeconds, 4.5);
  assert.equal(clipEndSeconds(extended), 6);
});

test("trimClip start edge respects minimum duration, timeline zero and source zero", () => {
  const clip = baseClip(); // start 2, offset 1, duration 4
  const maxTrim = trimClip(clip, "start", 100, 10);
  approx(maxTrim.durationSeconds, 0.05, 1e-12);
  approx(clipEndSeconds(maxTrim), 6, 1e-12);

  // Extending backwards is limited by the smaller of start (2) and offset (1): offset hits 0 first.
  const maxExtend = trimClip(clip, "start", -100, 10);
  assert.equal(maxExtend.offsetSeconds, 0);
  assert.equal(maxExtend.startSeconds, 1);
  assert.equal(maxExtend.durationSeconds, 5);

  // When start is the tighter bound, the clip lands on timeline zero.
  const atZero = trimClip(baseClip({ startSeconds: 0.25, offsetSeconds: 3 }), "start", -100, 10);
  assert.equal(atZero.startSeconds, 0);
  assert.equal(atZero.offsetSeconds, 2.75);
});

test("trimClip end edge changes duration within minimum and source bounds", () => {
  const clip = baseClip(); // offset 1, duration 4, source 10 -> max duration 9
  assert.equal(trimClip(clip, "end", 2, 10).durationSeconds, 6);
  assert.equal(trimClip(clip, "end", -1, 10).durationSeconds, 3);
  assert.equal(trimClip(clip, "end", 100, 10).durationSeconds, 9);
  approx(trimClip(clip, "end", -100, 10).durationSeconds, 0.05, 1e-12);
  const trimmed = trimClip(clip, "end", 2, 10);
  assert.equal(trimmed.startSeconds, clip.startSeconds);
  assert.equal(trimmed.offsetSeconds, clip.offsetSeconds);

  // Shrinking below the fade sum re-normalizes fades.
  const faded = trimClip(baseClip({ fadeInSeconds: 2, fadeOutSeconds: 2 }), "end", -3, 10);
  assert.equal(faded.durationSeconds, 1);
  approx(faded.fadeInSeconds, 0.5);
  approx(faded.fadeOutSeconds, 0.5);
});

test("splitClip splits interior points, advancing offset and handing fades to the outer edges", () => {
  const clip = baseClip({ fadeInSeconds: 0.5, fadeOutSeconds: 0.75, gainDb: -3 }); // start 2, offset 1, end 6
  const result = splitClip(clip, 4.5, () => "clip-b");
  assert.ok(result);
  const [left, right] = result;
  assert.equal(left.id, "clip-a", "left half keeps the original id");
  assert.equal(left.startSeconds, 2);
  assert.equal(left.offsetSeconds, 1);
  assert.equal(left.durationSeconds, 2.5);
  assert.equal(left.fadeInSeconds, 0.5);
  assert.equal(left.fadeOutSeconds, 0);

  assert.equal(right.id, "clip-b");
  assert.equal(right.startSeconds, 4.5);
  assert.equal(right.offsetSeconds, 3.5);
  assert.equal(right.durationSeconds, 1.5);
  assert.equal(right.fadeInSeconds, 0);
  assert.equal(right.fadeOutSeconds, 0.75);
  assert.equal(right.gainDb, -3);
  assert.equal(right.sourceId, clip.sourceId);
  assert.equal(clip.durationSeconds, 4, "input not mutated");

  // Without makeId the right half still gets a fresh, distinct id.
  const auto = splitClip(clip, 4);
  assert.ok(auto);
  assert.notEqual(auto[1].id, clip.id);
  assert.ok(auto[1].id.length > 0);
});

test("splitClip returns null outside the interior margin", () => {
  const clip = baseClip(); // [2, 6)
  for (const at of [0, 1.99, 2, 2.01, 2.02, 5.98, 5.99, 6, 10, Number.NaN]) {
    assert.equal(splitClip(clip, at), null, `split at ${at} should be null`);
  }
  assert.ok(splitClip(clip, 2.03));
  assert.ok(splitClip(clip, 5.97));
});

test("duplicateClip places the copy after the original end plus gap, with a new id", () => {
  const clip = baseClip(); // end 6
  const copy = duplicateClip(clip);
  assert.equal(copy.startSeconds, 6);
  assert.notEqual(copy.id, clip.id);
  assert.equal(copy.offsetSeconds, clip.offsetSeconds);
  assert.equal(copy.durationSeconds, clip.durationSeconds);

  assert.equal(duplicateClip(clip, 0.5, () => "copy-id").startSeconds, 6.5);
  assert.equal(duplicateClip(clip, 0.5, () => "copy-id").id, "copy-id");
  assert.equal(duplicateClip(clip, -2).startSeconds, 6, "negative gap counts as 0");
  assert.equal(clip.startSeconds, 2, "input not mutated");
});

test("moveClip clamps the start to zero and clipEndSeconds adds duration", () => {
  const clip = baseClip();
  assert.equal(clipEndSeconds(clip), 6);
  assert.equal(moveClip(clip, 10).startSeconds, 10);
  assert.equal(moveClip(clip, -5).startSeconds, 0);
  assert.equal(clip.startSeconds, 2, "input not mutated");
});

test("fadeGainAt is 0 outside, linear through fades and 1 in the body", () => {
  const clip = baseClip({ fadeInSeconds: 1, fadeOutSeconds: 2 }); // start 2, end 6
  assert.equal(fadeGainAt(clip, 1.999), 0);
  assert.equal(fadeGainAt(clip, 2), 0, "fade-in starts at silence");
  approx(fadeGainAt(clip, 2.5), 0.5);
  assert.equal(fadeGainAt(clip, 3), 1);
  assert.equal(fadeGainAt(clip, 4), 1, "fade-out begins at full gain");
  approx(fadeGainAt(clip, 5), 0.5);
  approx(fadeGainAt(clip, 5.9), 0.05);
  assert.equal(fadeGainAt(clip, 6), 0, "end is exclusive");
  assert.equal(fadeGainAt(clip, 7), 0);

  const unfaded = baseClip();
  assert.equal(fadeGainAt(unfaded, 2), 1, "no fade-in means full gain at the start");
  assert.equal(fadeGainAt(unfaded, 5.999), 1);
});

test("dbToGain and gainToDb convert and round-trip with a -60 dB floor", () => {
  assert.equal(dbToGain(0), 1);
  approx(dbToGain(-6.020599913279624), 0.5, 1e-12);
  approx(dbToGain(20), 10, 1e-12);
  assert.equal(dbToGain(-Infinity), 0);

  assert.equal(gainToDb(1), 0);
  approx(gainToDb(0.5), -6.020599913279624, 1e-12);
  approx(gainToDb(10), 20, 1e-12);
  assert.equal(gainToDb(0), -60);
  assert.equal(gainToDb(-1), -60);
  assert.equal(gainToDb(1e-9), -60, "below the floor clamps to -60");
  approx(gainToDb(dbToGain(-13.5)), -13.5, 1e-12);
});

test("panGains follows the equal-power law and clamps pan", () => {
  const center = panGains(0);
  approx(center.left, Math.SQRT1_2, 1e-12);
  approx(center.right, Math.SQRT1_2, 1e-12);

  const left = panGains(-1);
  approx(left.left, 1, 1e-12);
  approx(left.right, 0, 1e-12);
  const right = panGains(1);
  approx(right.left, 0, 1e-12);
  approx(right.right, 1, 1e-12);

  for (const pan of [-1, -0.5, -0.25, 0, 0.3, 0.75, 1]) {
    const gains = panGains(pan);
    approx(gains.left * gains.left + gains.right * gains.right, 1, 1e-12, `constant power at pan ${pan}`);
  }
  assert.deepEqual(panGains(-5), panGains(-1));
  assert.deepEqual(panGains(5), panGains(1));
  assert.ok(panGains(-0.5).left > panGains(-0.5).right);
  assert.ok(panGains(0.5).right > panGains(0.5).left);
});

test("eqBandParams returns the three bands with gains clamped to +/-15 dB", () => {
  assert.deepEqual(eqBandParams({ lowDb: 3, midDb: -2, highDb: 6 }), [
    { type: "lowshelf", frequency: 200, gainDb: 3, Q: Math.SQRT1_2 },
    { type: "peaking", frequency: 1000, gainDb: -2, Q: 0.9 },
    { type: "highshelf", frequency: 4000, gainDb: 6, Q: Math.SQRT1_2 },
  ]);
  const clamped = eqBandParams({ lowDb: 100, midDb: -100, highDb: Number.NaN });
  assert.deepEqual(clamped.map((band) => band.gainDb), [15, -15, 0]);
});

test("softLimitSample is odd, monotonic, near-linear for small signals and bounded by the ceiling", () => {
  assert.equal(softLimitSample(0), 0);
  for (const x of [0.1, 0.5, 1, 3, 50]) {
    approx(softLimitSample(-x), -softLimitSample(x), 1e-15, `odd symmetry at ${x}`);
  }
  let previous = -Infinity;
  for (let x = -5; x <= 5; x += 0.05) {
    const y = softLimitSample(x);
    assert.ok(y > previous, `strictly increasing at ${x}`);
    assert.ok(Math.abs(y) < 0.98, `below ceiling at ${x}`);
    previous = y;
  }
  assert.ok(softLimitSample(1000) < 0.98, "even huge inputs stay strictly below the ceiling");
  assert.ok(softLimitSample(1000) > 0.979, "and approach it");
  approx(softLimitSample(0.01), 0.01, 1e-5, "near-linear near zero");
  approx(softLimitSample(0.1), 0.1, 1e-3);
  assert.ok(softLimitSample(0.98) < 0.98 && softLimitSample(0.98) > 0.7, "compresses at the ceiling");

  assert.ok(Math.abs(softLimitSample(10, 0.5)) < 0.5, "custom ceiling respected");
  assert.ok(Math.abs(softLimitSample(10, 0)) < 0.98, "invalid ceiling falls back to 0.98");
});

test("measureLoudness reports peak, RMS and clipping for a known signal", () => {
  // 0.5-amplitude sine, 10 full cycles of 100 samples; the peak sample is hit exactly.
  const sine = new Float32Array(1000);
  for (let i = 0; i < sine.length; i += 1) sine[i] = 0.5 * Math.sin((2 * Math.PI * i) / 100);
  const sineStats = measureLoudness([sine]);
  approx(sineStats.peak, 0.5, 1e-6);
  approx(sineStats.rms, 0.5 / Math.SQRT2, 1e-6);
  approx(sineStats.peakDb, gainToDb(0.5), 1e-4);
  approx(sineStats.rmsDb, gainToDb(0.5 / Math.SQRT2), 1e-4);
  assert.equal(sineStats.clippedSamples, 0);

  const clipped = measureLoudness([new Float32Array([1, -1, 0.999, -0.999, 0.5, 0])]);
  assert.equal(clipped.clippedSamples, 4);
  assert.equal(clipped.peak, 1);
  assert.equal(clipped.peakDb, 0);

  // Channels are combined: peak is the max across channels, RMS over all samples.
  const stereo = measureLoudness([new Float32Array([0.25, -0.25]), new Float32Array([0.75, -0.75])]);
  assert.equal(stereo.peak, 0.75);
  approx(stereo.rms, Math.sqrt((2 * 0.0625 + 2 * 0.5625) / 4), 1e-12);
});

test("measureLoudness floors empty and silent input at -60 dB", () => {
  for (const channels of [[], [new Float32Array(0)], [new Float32Array([0, 0, 0])]]) {
    assert.deepEqual(measureLoudness(channels), { peak: 0, peakDb: -60, rms: 0, rmsDb: -60, clippedSamples: 0 });
  }
});

test("history supports undo/redo, reports availability and never mutates", () => {
  const h0 = createHistory("a");
  assert.equal(h0.present, "a");
  assert.equal(canUndo(h0), false);
  assert.equal(canRedo(h0), false);
  assert.equal(undoHistory(h0), h0, "undo with no past is a no-op");
  assert.equal(redoHistory(h0), h0, "redo with no future is a no-op");

  const h1 = pushHistory(h0, "b");
  const h2 = pushHistory(h1, "c");
  assert.equal(h2.present, "c");
  assert.deepEqual(h2.past, ["a", "b"]);
  assert.equal(canUndo(h2), true);
  assert.equal(h0.present, "a", "earlier histories unchanged");
  assert.deepEqual(h0.past, []);

  const undone = undoHistory(h2);
  assert.equal(undone.present, "b");
  assert.deepEqual(undone.past, ["a"]);
  assert.deepEqual(undone.future, ["c"]);
  assert.equal(canRedo(undone), true);
  assert.equal(undoHistory(undone).present, "a");
  assert.equal(redoHistory(undone).present, "c");
  assert.deepEqual(redoHistory(undone).past, ["a", "b"]);
  assert.deepEqual(h2.past, ["a", "b"], "undo did not mutate its input");
});

test("pushHistory clears the redo branch and caps the past stack", () => {
  let history = createHistory(0);
  history = pushHistory(history, 1);
  history = pushHistory(history, 2);
  history = undoHistory(history);
  assert.equal(canRedo(history), true);
  history = pushHistory(history, 99);
  assert.equal(history.present, 99);
  assert.equal(canRedo(history), false, "new edit clears the redo branch");
  assert.deepEqual(history.future, []);
  assert.equal(undoHistory(history).present, 1);

  let capped = createHistory(0);
  for (let i = 1; i <= 10; i += 1) capped = pushHistory(capped, i, 3);
  assert.equal(capped.present, 10);
  assert.deepEqual(capped.past, [7, 8, 9], "oldest entries dropped beyond the cap");

  let defaultCapped = createHistory(0);
  for (let i = 1; i <= 60; i += 1) defaultCapped = pushHistory(defaultCapped, i);
  assert.equal(defaultCapped.past.length, 50, "default cap is 50");
  assert.equal(defaultCapped.past[0], 10);

  assert.deepEqual(pushHistory(createHistory("a"), "b", 0).past, [], "cap 0 keeps no undo steps");
});

test("renderPlanDurationSeconds is the latest clip end, or 0 for none", () => {
  assert.equal(renderPlanDurationSeconds([]), 0);
  assert.equal(renderPlanDurationSeconds([baseClip()]), 6);
  assert.equal(
    renderPlanDurationSeconds([
      baseClip({ id: "x", startSeconds: 0, durationSeconds: 2 }),
      baseClip({ id: "y", startSeconds: 10, durationSeconds: 1 }),
      baseClip({ id: "z", startSeconds: 3, durationSeconds: 3 }),
    ]),
    11,
  );
});

test("sortClips orders by start then id without mutating the input", () => {
  const clips = [
    baseClip({ id: "b", startSeconds: 4 }),
    baseClip({ id: "a", startSeconds: 4 }),
    baseClip({ id: "c", startSeconds: 1 }),
    baseClip({ id: "d", startSeconds: 9 }),
  ];
  const sorted = sortClips(clips);
  assert.deepEqual(sorted.map((clip) => clip.id), ["c", "a", "b", "d"]);
  assert.deepEqual(clips.map((clip) => clip.id), ["b", "a", "c", "d"], "input order preserved");
  assert.notEqual(sorted, clips);
});
