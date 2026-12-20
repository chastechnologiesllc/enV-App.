import test from "node:test";
import assert from "node:assert/strict";
import {
  detectCapabilities,
  formatBytes,
  profileSettings,
  RuntimeAdapter,
  scoreCapabilities,
  selectProfile,
  shouldWarnLargeDownload,
  type CapabilitySignals,
} from "./capabilities.ts";

function signals(overrides: Partial<CapabilitySignals> = {}): CapabilitySignals {
  return {
    hardwareConcurrency: 4,
    deviceMemoryGb: 8,
    audioWorklet: true,
    webWorker: true,
    webAssembly: true,
    sharedArrayBuffer: false,
    crossOriginIsolated: false,
    webGpu: false,
    mediaRecorder: true,
    indexedDb: true,
    opfs: false,
    touch: false,
    mobile: false,
    saveData: false,
    effectiveType: "4g",
    storageQuotaBytes: null,
    storageUsageBytes: null,
    ...overrides,
  };
}

test("detectCapabilities reads a fake browser global and never throws", () => {
  const fake = {
    navigator: {
      hardwareConcurrency: 8,
      deviceMemory: 16,
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
      maxTouchPoints: 0,
      gpu: {},
      storage: { getDirectory: async () => ({}) },
      connection: { saveData: false, effectiveType: "4g" },
    },
    window: {
      AudioContext: class { },
      MediaRecorder: class { },
    },
    crossOriginIsolated: true,
    SharedArrayBuffer: class { },
    WebAssembly: {},
    Worker: class { },
    indexedDB: {},
  };
  // Simulate AudioWorklet support on the prototype.
  Object.defineProperty(fake.window.AudioContext.prototype, "audioWorklet", { value: {} });

  const s = detectCapabilities(fake);
  assert.equal(s.hardwareConcurrency, 8);
  assert.equal(s.deviceMemoryGb, 16);
  assert.equal(s.audioWorklet, true);
  assert.equal(s.webWorker, true);
  assert.equal(s.webAssembly, true);
  assert.equal(s.sharedArrayBuffer, true);
  assert.equal(s.crossOriginIsolated, true);
  assert.equal(s.webGpu, true);
  assert.equal(s.mediaRecorder, true);
  assert.equal(s.indexedDb, true);
  assert.equal(s.opfs, true);
  assert.equal(s.touch, false);
  assert.equal(s.mobile, false);
  assert.equal(s.saveData, false);
  assert.equal(s.effectiveType, "4g");
  assert.equal(s.storageQuotaBytes, null);

  const mobile = detectCapabilities({
    navigator: { hardwareConcurrency: 8, deviceMemory: 4, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)", maxTouchPoints: 5, connection: { saveData: true, effectiveType: "3g" } },
    window: {},
  });
  assert.equal(mobile.mobile, true);
  assert.equal(mobile.touch, true);
  assert.equal(mobile.saveData, true);
  assert.equal(mobile.effectiveType, "3g");
  assert.equal(mobile.audioWorklet, false);

  // userAgentData wins over the UA string.
  const uaData = detectCapabilities({ navigator: { userAgent: "Android", userAgentData: { mobile: false } } });
  assert.equal(uaData.mobile, false);

  // Garbage input and the real (Node) global both yield safe defaults.
  for (const env of [null, 42, "nope", {}, { navigator: null, window: 7 }]) {
    const detected = detectCapabilities(env);
    assert.equal(detected.hardwareConcurrency, null);
    assert.equal(detected.audioWorklet, false);
    assert.equal(detected.mobile, false);
  }
  const nodeSignals = detectCapabilities();
  assert.equal(nodeSignals.audioWorklet, false);
  assert.equal(nodeSignals.mobile, false);
});

test("selectProfile matrix, including missing signals on desktop", () => {
  // low
  assert.equal(selectProfile(signals({ deviceMemoryGb: 2 })), "low");
  assert.equal(selectProfile(signals({ deviceMemoryGb: 1, hardwareConcurrency: 16 })), "low");
  assert.equal(selectProfile(signals({ hardwareConcurrency: 2 })), "low");
  assert.equal(selectProfile(signals({ mobile: true, deviceMemoryGb: 4, hardwareConcurrency: 8 })), "low");
  // high
  assert.equal(selectProfile(signals({ hardwareConcurrency: 8, deviceMemoryGb: 8 })), "high");
  assert.equal(selectProfile(signals({ hardwareConcurrency: 16, deviceMemoryGb: 32 })), "high");
  // Missing memory must not force low (or block high) on desktop.
  assert.equal(selectProfile(signals({ hardwareConcurrency: 8, deviceMemoryGb: null })), "high");
  assert.equal(selectProfile(signals({ hardwareConcurrency: null, deviceMemoryGb: null })), "balanced");
  // balanced: no worklet, mid cores, or mid memory
  assert.equal(selectProfile(signals({ hardwareConcurrency: 16, deviceMemoryGb: 16, audioWorklet: false })), "balanced");
  assert.equal(selectProfile(signals({ hardwareConcurrency: 4, deviceMemoryGb: 16 })), "balanced");
  assert.equal(selectProfile(signals({ hardwareConcurrency: 8, deviceMemoryGb: 4 })), "balanced");
  assert.equal(selectProfile(signals({ mobile: true, deviceMemoryGb: 6, hardwareConcurrency: 6 })), "balanced");
});

test("scoreCapabilities is bounded and rewards stronger devices", () => {
  const weak = scoreCapabilities(signals({ hardwareConcurrency: 2, deviceMemoryGb: 2, audioWorklet: false, webWorker: false, webAssembly: false, mediaRecorder: false, indexedDb: false, mobile: true }));
  const strong = scoreCapabilities(signals({ hardwareConcurrency: 16, deviceMemoryGb: 16, sharedArrayBuffer: true, crossOriginIsolated: true, webGpu: true, opfs: true }));
  assert.ok(weak >= 0 && weak < 30, `weak=${weak}`);
  assert.ok(strong > 90 && strong <= 100, `strong=${strong}`);
  // Unknown signals score in the middle, not at the floor.
  const unknown = scoreCapabilities(signals({ hardwareConcurrency: null, deviceMemoryGb: null, audioWorklet: false, webWorker: false, webAssembly: false, mediaRecorder: false, indexedDb: false }));
  assert.ok(unknown > weak && unknown < strong, `unknown=${unknown}`);
});

test("profileSettings matches the documented tiers", () => {
  assert.deepEqual(profileSettings("low"), { profile: "low", waveformPeaks: 64, maxConcurrentVoices: 8, separationChunkSeconds: 4, enableReverb: false, analyserFftSize: 512, latencyHint: "playback" });
  assert.deepEqual(profileSettings("balanced"), { profile: "balanced", waveformPeaks: 128, maxConcurrentVoices: 16, separationChunkSeconds: 7.8, enableReverb: true, analyserFftSize: 1024, latencyHint: "balanced" });
  assert.deepEqual(profileSettings("high"), { profile: "high", waveformPeaks: 256, maxConcurrentVoices: 32, separationChunkSeconds: 7.8, enableReverb: true, analyserFftSize: 2048, latencyHint: "interactive" });
});

test("RuntimeAdapter ladder has hysteresis in both directions", () => {
  const adapter = new RuntimeAdapter("balanced");
  assert.equal(adapter.quality, "full");
  // One overload is not enough to step down.
  assert.equal(adapter.reportOverload(), "full");
  assert.equal(adapter.reportOverload(), "reduced");
  // Healthy reports reset the overload streak.
  assert.equal(adapter.reportOverload(), "reduced");
  assert.equal(adapter.reportHealthy(), "reduced");
  assert.equal(adapter.reportOverload(), "reduced");
  assert.equal(adapter.reportOverload(), "minimal");
  // Never below minimal.
  adapter.reportOverload();
  assert.equal(adapter.reportOverload(), "minimal");
  // Stepping up needs 5 consecutive healthy reports.
  for (let i = 0; i < 4; i += 1) assert.equal(adapter.reportHealthy(), "minimal");
  assert.equal(adapter.reportHealthy(), "reduced");
  for (let i = 0; i < 5; i += 1) adapter.reportHealthy();
  assert.equal(adapter.quality, "full");
  // Healthy reports at full stay at full.
  for (let i = 0; i < 5; i += 1) adapter.reportHealthy();
  assert.equal(adapter.quality, "full");

  // Low-profile devices start reduced; reset returns to the starting level.
  const low = new RuntimeAdapter("low");
  assert.equal(low.quality, "reduced");
  low.reportOverload();
  assert.equal(low.reportOverload(), "minimal");
  low.reset();
  assert.equal(low.quality, "reduced");
  adapter.reportOverload();
  adapter.reportOverload();
  adapter.reset();
  assert.equal(adapter.quality, "full");
});

test("shouldWarnLargeDownload covers save-data, slow links, and quota pressure", () => {
  const mb = 1024 * 1024;
  assert.deepEqual(shouldWarnLargeDownload(50 * mb, signals()), { warn: false, reason: "" });

  const saveData = shouldWarnLargeDownload(50 * mb, signals({ saveData: true }));
  assert.equal(saveData.warn, true);
  assert.match(saveData.reason, /Data Saver/);

  for (const effectiveType of ["slow-2g", "2g", "3g"]) {
    const slow = shouldWarnLargeDownload(50 * mb, signals({ effectiveType }));
    assert.equal(slow.warn, true, effectiveType);
    assert.match(slow.reason, /slow/);
  }
  assert.equal(shouldWarnLargeDownload(50 * mb, signals({ effectiveType: "4g" })).warn, false);

  // 100 MB free: 25 MB is exactly at the threshold (no warn), 26 MB warns.
  const quota = signals({ storageQuotaBytes: 200 * mb, storageUsageBytes: 100 * mb });
  assert.equal(shouldWarnLargeDownload(25 * mb, quota).warn, false);
  const tight = shouldWarnLargeDownload(26 * mb, quota);
  assert.equal(tight.warn, true);
  assert.match(tight.reason, /free storage/);
  // Unknown usage counts as zero used.
  assert.equal(shouldWarnLargeDownload(60 * mb, signals({ storageQuotaBytes: 200 * mb })).warn, true);
  assert.equal(shouldWarnLargeDownload(40 * mb, signals({ storageQuotaBytes: 200 * mb })).warn, false);

  // Degenerate sizes never warn.
  assert.equal(shouldWarnLargeDownload(0, signals({ saveData: true })).warn, false);
  assert.equal(shouldWarnLargeDownload(Number.NaN, signals({ saveData: true })).warn, false);
});

test("formatBytes renders unknown, bytes, and scaled units", () => {
  assert.equal(formatBytes(null), "—");
  assert.equal(formatBytes(Number.NaN), "—");
  assert.equal(formatBytes(0), "0 B");
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(1024), "1.0 KB");
  assert.equal(formatBytes(1536), "1.5 KB");
  assert.equal(formatBytes(5 * 1024 * 1024), "5.0 MB");
  assert.equal(formatBytes(2.5 * 1024 * 1024 * 1024), "2.5 GB");
  assert.equal(formatBytes(3 * 1024 ** 4), "3.0 TB");
});
