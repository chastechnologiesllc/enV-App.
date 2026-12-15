import test from "node:test";
import assert from "node:assert/strict";
import { describeBrowser, hasModuleWorker, hasWasmSimd, probeVoiceRuntime, SIMD_PROBE, voiceBlocker, voiceDiagnostics, voiceWarnings } from "./voice-capability.ts";
import type { VoiceProbe } from "./voice-capability.ts";
import { detectVoiceEnvironment, voiceSupport } from "./voice-controller.ts";
import { createPhononBackend } from "./voice-phonon-backend.ts";

const good: VoiceProbe = { simd: true, moduleWorker: true, secureContext: true, audioContext: true, cacheStorage: true, memoryGb: 8, userAgent: "" };

test("the SIMD probe is a real WebAssembly module that a SIMD engine accepts and a damaged one refuses", () => {
  assert.equal(hasWasmSimd(), true, "this engine (V8) supports SIMD, so the probe must validate");
  const damaged = new Uint8Array(SIMD_PROBE);
  damaged[damaged.length - 3] = 0xff;
  assert.equal(WebAssembly.validate(damaged), false);
});

test("SIMD is reported from what the browser says, and unknown when it cannot be asked", () => {
  assert.equal(hasWasmSimd({ WebAssembly: { validate: () => false } }), false);
  assert.equal(hasWasmSimd({ WebAssembly: { validate: () => true } }), true);
  assert.equal(hasWasmSimd({ WebAssembly: { validate: () => { throw new Error("no"); } } }), false);
  assert.equal(hasWasmSimd({}), undefined);
  assert.equal(hasWasmSimd({ WebAssembly: {} }), undefined);
});

test("module workers: a browser that reads the type option has them, one that ignores it does not", () => {
  class Modern { constructor(_url: string, options?: { type?: string }) { void options?.type; } terminate() {} }
  class Old { constructor(_url: string, _options?: unknown) {} terminate() {} }
  class Refusing { constructor(_url: string, options?: { type?: string }) { void options?.type; throw new Error("blocked by policy"); } terminate() {} }
  assert.equal(hasModuleWorker({ Worker: Modern }), true);
  assert.equal(hasModuleWorker({ Worker: Old }), false);
  assert.equal(hasModuleWorker({ Worker: Refusing }), true, "a refused worker still shows the option was understood");
  assert.equal(hasModuleWorker({}), undefined);
});

test("the one thing that stops the voice is named in plain words; missing information never blocks", () => {
  assert.equal(voiceBlocker(good), null);
  assert.equal(voiceBlocker({ ...good, simd: undefined, moduleWorker: undefined }), null);
  assert.match(voiceBlocker({ ...good, secureContext: false })!, /https/);
  assert.match(voiceBlocker({ ...good, simd: false })!, /SIMD/);
  assert.match(voiceBlocker({ ...good, moduleWorker: false })!, /module workers/);
  assert.match(voiceBlocker({ ...good, audioContext: false })!, /Web Audio/);
});

test("warnings: little memory and no offline storage are noted but do not block", () => {
  assert.deepEqual(voiceWarnings(good), []);
  assert.equal(voiceWarnings({ ...good, memoryGb: 2 }).length, 1);
  assert.match(voiceWarnings({ ...good, memoryGb: 1 })[0], /1 GB/);
  assert.equal(voiceWarnings({ ...good, memoryGb: undefined }).length, 0);
  assert.equal(voiceWarnings({ ...good, cacheStorage: false }).length, 1);
  assert.equal(voiceBlocker({ ...good, memoryGb: 1, cacheStorage: false }), null);
});

test("probeVoiceRuntime reads the browser's globals", () => {
  const p = probeVoiceRuntime({
    isSecureContext: true,
    AudioContext: function AudioContext() {},
    caches: {},
    WebAssembly: { validate: () => true },
    Worker: class { constructor(_u: string, o?: { type?: string }) { void o?.type; } terminate() {} },
    navigator: { userAgent: "Mozilla/5.0 (Linux; Android 12; SM-A125F) Chrome/118.0.0.0 Mobile Safari/537.36", deviceMemory: 2 },
  });
  assert.deepEqual({ ...p, userAgent: "" }, { simd: true, moduleWorker: true, secureContext: true, audioContext: true, cacheStorage: true, memoryGb: 2, userAgent: "" });
  const bare = probeVoiceRuntime({});
  assert.equal(bare.secureContext, false);
  assert.equal(bare.simd, undefined);
  assert.equal(bare.userAgent, "");
});

test("browsers are described in a few words for a report", () => {
  assert.equal(describeBrowser("Mozilla/5.0 (Linux; Android 12; SM-A125F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/118.0.0.0 Mobile Safari/537.36"), "Chrome 118.0.0.0 on Android 12");
  assert.equal(describeBrowser("Mozilla/5.0 (iPhone; CPU iPhone OS 15_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Mobile/15E148 Safari/604.1"), "Safari 15.6 on iOS 15.7");
  assert.match(describeBrowser("Mozilla/5.0 (Linux; Android 10; SAMSUNG SM-G960F) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/14.2 Chrome/87.0.4280.141 Mobile Safari/537.36"), /Samsung/);
  assert.equal(describeBrowser(""), "unknown browser");
});

test("the report says what failed and what the device can do", () => {
  const text = voiceDiagnostics({ ...good, simd: false, memoryGb: 2, userAgent: "UA-TEXT" }, "the speech model could not start");
  assert.match(text, /Problem: the speech model could not start/);
  assert.match(text, /WebAssembly SIMD: no/);
  assert.match(text, /Module workers: yes/);
  assert.match(text, /about 2 GB/);
  assert.match(text, /User agent: UA-TEXT/);
  assert.match(voiceDiagnostics(good), /Problem: \(none reported\)/);
});

test("the voice is unavailable at once on a browser without SIMD; unknown SIMD never blocks", () => {
  assert.equal(voiceSupport({ secureContext: true, hasWorker: true, hasWebAssembly: true, hasSimd: false }).ok, false);
  assert.match((voiceSupport({ secureContext: true, hasWorker: true, hasWebAssembly: true, hasSimd: false }) as { reason: string }).reason, /SIMD/);
  assert.equal(voiceSupport({ secureContext: true, hasWorker: true, hasWebAssembly: true }).ok, true);
  assert.equal(voiceSupport({ secureContext: true, hasWorker: true, hasWebAssembly: true, hasSimd: true }).ok, true);
  assert.equal(detectVoiceEnvironment({ isSecureContext: true, Worker() {}, WebAssembly: {} } as never).hasSimd, undefined);
  assert.equal(detectVoiceEnvironment({ isSecureContext: true, Worker() {}, WebAssembly: { validate: () => false } } as never).hasSimd, false);
});

test("the speech backend refuses to download anything on a browser that cannot run the model", async () => {
  let imported = 0;
  const backend = createPhononBackend({ probe: () => ({ ...good, simd: false }), importModule: async () => { imported++; return {}; } });
  await assert.rejects(backend.load(() => undefined), /SIMD/);
  assert.equal(imported, 0, "nothing was loaded or downloaded");
  const fine = createPhononBackend({ probe: () => good, importModule: async () => { imported++; return {}; } });
  await assert.rejects(fine.load(() => undefined), /does not export/);
  assert.ok(imported > 0, "a capable browser goes on to load the runtime");
});
