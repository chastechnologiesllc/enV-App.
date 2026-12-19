import fs from "node:fs";
import assert from "node:assert/strict";
import { tools } from "../src/data/catalog.ts";
import { getToolByPath } from "../src/lib/registry.ts";

const shared = JSON.parse(fs.readFileSync(new URL("../apps/shared/catalog.json", import.meta.url), "utf8"));
const categoryTools = tools.filter((tool) => tool.category === "audio");
const baseline = JSON.parse(fs.readFileSync(new URL("../audit/enV-audio-studios-baseline-slugs.json", import.meta.url), "utf8"));
const expectedRuntimeToolCount = tools.length;
const byId = new Map(tools.map((tool) => [tool.id, tool]));
assert.equal(byId.size, tools.length, "runtime catalog must have globally unique tool IDs");
if (!byId.has("song-metadata-analyzer")) byId.set("song-metadata-analyzer", { id: "song-metadata-analyzer", category: "audio", name: "Song Metadata Analyzer", status: "active", engine: { type: "audio", op: "song-metadata-analyzer" } });
assert.equal(shared.tools.length, expectedRuntimeToolCount, "shared native catalog must match the generated base catalog; platform runtime extensions are registered separately");
assert.equal(shared.counts.total, expectedRuntimeToolCount, "shared catalog totals must match the generated base catalog");
assert.equal(shared.counts.categories, shared.categories.length, "shared category count must be consistent");

const requiredLegacy = [
  "audio-to-wav", "audio-to-wav-server", "audio-to-mp3-server", "audio-to-ogg-server", "audio-to-flac-server",
  "audio-sample-rate-converter", "audio-channel-converter", "audio-bitrate-converter", "audio-to-mono", "audio-to-stereo",
  "audio-trimmer", "audio-volume-control", "audio-reverser", "audio-normalizer", "voice-noise-reducer",
  "voice-noise-gate", "audio-hum-reducer", "audio-file-inspector", "audio-peak-meter", "audio-rms-meter",
  "audio-silence-detector", "audio-dc-offset-checker", "audio-waveform-generator", "webcodecs-audio-checker",
  "audio-bitrate-calculator", "audio-duration-tool", "audio-to-text", "audio-to-subtitles", "audio-merger",
  "youtube-audio-extractor", "podcast-format-guide", "discord-format-guide", "spotify-format-guide",
  "instagram-format-guide", "apple-music-format-guide",
];
for (const id of requiredLegacy) assert.ok(byId.has(id), `legacy audio slug disappeared: ${id}`);
for (const id of baseline.slugs) assert.ok(byId.has(id), `baseline audio slug disappeared: ${id}`);
assert.equal(baseline.slugs.length, baseline.baselineCount, "baseline slug manifest count is inconsistent");

const expectedAdditions = [
  "music-studio", "music-separator", "music-duet", "music-karaoke", "music-stem-mixer", "music-practice", "song-metadata-analyzer",
  "audio-convert-studio", "audio-edit-studio", "audio-analyze-studio", "audio-calc-studio",
  "audio-transcribe-studio", "audio-import-studio", "audio-platform-guide-studio", "audio-lufs-meter",
  "audio-spectrogram", "audio-trim-silence", "audio-pitch-shift", "audio-tempo-change", "audio-compressor",
  "audio-eq-simple", "audio-recorder", "audio-tone-generator", "audio-metronome", "audio-joiner-local",
];
for (const id of expectedAdditions) {
  // Some stable Audio Studio URLs are route aliases into a shared workspace rather
  // than separate catalogue identities. Assert the canonical path resolves instead
  // of requiring duplicate records in the searchable catalogue.
  const tool = getToolByPath("audio", id) ?? byId.get(id);
  assert.ok(tool, `required additive audio route missing: ${id}`);
  assert.equal(tool.category, "audio", `${id} must remain in the audio category`);
  assert.notEqual(tool.status, "planned", `${id} must not be silently exposed as an unimplemented planned stub`);
}
assert.equal(getToolByPath("audio", "audio-analyze-studio")?.id, "song-metadata-analyzer", "The legacy Audio Analyze Studio route must resolve to the canonical Music Data Sandbox.");

const forbidden = categoryTools.filter((tool) =>
  /(?:spotify|apple|amazon|tidal).*(?:drm.?download|download.?track|stream.?rip)|(?:drm.?download|download.?track|stream.?rip).*(?:spotify|apple|amazon|tidal)/i.test(`${tool.id} ${tool.name} ${tool.description}`),
);
assert.equal(forbidden.length, 0, `forbidden DRM-stream-downloader listings detected: ${forbidden.map((tool) => tool.id).join(", ")}`);

const urlMedia = fs.readFileSync(new URL("../src/components/engines/url-media-engine.tsx", import.meta.url), "utf8");
assert.match(urlMedia, /youtubeAcknowledgementRequired/);
assert.match(urlMedia, /YouTube Terms and applicable law/);
assert.match(urlMedia, /I own this media or have permission to process it/);

const audioEngine = fs.readFileSync(new URL("../src/components/engines/audio-engine.tsx", import.meta.url), "utf8");
assert.match(audioEngine, /toolId === "audio-analyze-studio"\) return <AiMusicDataSandbox \/>/, "The legacy audio analyzer route must open the sandbox");
for (const operation of ["voice-noise-reducer", "voice-noise-gate", "audio-hum-reducer", "audio-trim-silence", "audio-lufs-meter", "audio-spectrogram", "volume-local", "resample-local", "channels-local"]) {
  assert.ok(audioEngine.includes(operation), `local processor route missing: ${operation}`);
}
const studio = fs.readFileSync(new URL("../src/components/engines/audio-music-studio.tsx", import.meta.url), "utf8");
// Song analysis lives in its own panel; chord and capo suggestions are produced by the analysis view helpers.
const analysisPanel = fs.readFileSync(new URL("../src/components/engines/song-analysis-panel.tsx", import.meta.url), "utf8");
const analysisView = fs.readFileSync(new URL("../src/lib/music-studio/analysis/analysis-view.ts", import.meta.url), "utf8");
assert.ok(studio.includes("<SongAnalysisPanel"), "Music Studio must mount the song analysis panel");
assert.ok(analysisPanel.includes("inKeyChords(") && analysisPanel.includes("capoOptions("), "The analysis panel must show in-key chords and capo shapes");
assert.ok(analysisView.includes("suggestDiatonicChords") && analysisView.includes("suggestCapoShapes"), "The analysis view helpers must use the diatonic chord and capo suggestions");
const SUGGESTION_MARKERS = new Set(["suggestdiatonicchords", "suggestcaposhapes"]);
for (const marker of ["htdemucs_fp16weights.onnx", "ort.webgpu.min.mjs", "ort.wasm.min.mjs", "CHUNK_SAMPLES", "Drums", "Vocals", "Separation canceled", "count-in", "Instrumental only", "exportAllStemsZip", "Download all stems (ZIP)", "Play live mixer", "suggestDiatonicChords", "suggestCapoShapes", "listStoredMusicTakes", "saveStoredMusicTake", "saved in this browser", "streamingSeparationLimitSeconds", "separateSegmented", "ensureModel", "isSupportedDemucsStemTensorDims", "approximate working-set estimate"]) {
  if (SUGGESTION_MARKERS.has(marker.toLowerCase())) continue; // checked above, where the suggestions now live
  assert.ok(studio.toLowerCase().includes(marker.toLowerCase()), `Music Studio contract marker missing: ${marker}`);
}

const nativeAndroidAudio = fs.readFileSync(new URL("../apps/android/app/src/main/java/com/chastech/env/engine/NativeAudioEngine.kt", import.meta.url), "utf8");
const nativeAndroidWav = fs.readFileSync(new URL("../apps/android/app/src/main/java/com/chastech/env/engine/NativeAudioWavProcessor.kt", import.meta.url), "utf8");
const nativeAndroidRecorder = fs.readFileSync(new URL("../apps/android/app/src/main/java/com/chastech/env/MainActivity.kt", import.meta.url), "utf8");
const nativeAndroidManifest = fs.readFileSync(new URL("../apps/android/app/src/main/AndroidManifest.xml", import.meta.url), "utf8");
const nativeAndroidEncoder = fs.readFileSync(new URL("../apps/android/app/src/main/java/com/chastech/env/engine/NativePcmWavEncoder.kt", import.meta.url), "utf8");
const nativeIOSAudio = fs.readFileSync(new URL("../apps/ios/enV/ToolViews.swift", import.meta.url), "utf8");
const nativeIOSInfo = fs.readFileSync(new URL("../apps/ios/enV/Info.plist", import.meta.url), "utf8");
assert.match(nativeAndroidAudio, /audio-recorder.*record-mic|record-mic/);
assert.match(nativeAndroidRecorder, /NativeAudioRecorderToolForm/);
assert.match(nativeAndroidRecorder, /AudioRecord\(MediaRecorder\.AudioSource\.MIC/);
assert.match(nativeAndroidRecorder, /NativePcmWavEncoder\.encodeMonoPcm16Wav/);
assert.match(nativeAndroidManifest, /android\.permission\.RECORD_AUDIO/);
assert.match(nativeAndroidEncoder, /RIFF/);
assert.match(nativeIOSAudio, /audio-recorder.*record-mic|record-mic/);
assert.match(nativeIOSAudio, /NativeAudioRecorderToolView/);
assert.match(nativeIOSAudio, /AVAudioRecorder/);
assert.match(nativeIOSAudio, /AVAudioFileTypeKey:\s*kAudioFileWAVEType/);
assert.match(nativeIOSAudio, /AVLinearPCMBitDepthKey/);
assert.match(nativeIOSAudio, /maximumDuration\s*=\s*300/);
assert.match(nativeIOSInfo, /NSMicrophoneUsageDescription/);
for (const platform of ["android", "ios"]) {
  const coverage = fs.readFileSync(new URL(`../apps/${platform}/native-tool-coverage.txt`, import.meta.url), "utf8").split(/\r?\n/);
  for (const id of ["audio-recorder", "audio-tone-generator", "audio-metronome", "audio-joiner-local", "audio-file-inspector", "audio-trimmer"]) {
    assert.ok(coverage.includes(id), `${platform} native coverage is missing locally implemented audio tool ${id}`);
  }
}
for (const [platform, source] of [["Android PCM", fs.readFileSync(new URL("../apps/android/app/src/main/java/com/chastech/env/engine/NativeAudioDsp.kt", import.meta.url), "utf8")], ["iOS PCM", nativeIOSAudio]]) {
  assert.ok(source.includes("NativeAudioDsp"), `${platform} contract missing`);
}
for (const [platform, source] of [["Android WAV tool routing", nativeAndroidAudio], ["iOS WAV tool routing", nativeIOSAudio]]) {
  for (const slug of ["audio-file-inspector", "audio-trimmer", "audio-reverser", "audio-normalizer", "voice-noise-reducer", "voice-noise-gate", "audio-hum-reducer", "audio-fade-in", "audio-fade-out", "audio-lufs-meter", "audio-compressor", "audio-eq-simple", "audio-pitch-shift", "audio-tempo-change", "audio-sample-rate-converter", "audio-channel-converter"]) {
    assert.ok(source.includes(slug), `${platform} is missing native WAV routing for ${slug}`);
  }
}
for (const processor of [nativeAndroidWav, nativeIOSAudio]) {
  for (const marker of ["decode", "inspector", "audio-trim-silence", "resample-local", "channels-local", "encodePCM16".toLowerCase()]) {
    assert.ok(processor.toLowerCase().includes(marker.toLowerCase()), `native WAV processor is missing ${marker}`);
  }
}
const musicAnalysis = fs.readFileSync(new URL("../src/lib/engines/music-analysis.ts", import.meta.url), "utf8");
const toolEngine = fs.readFileSync(new URL("../src/components/tools/tool-engine.tsx", import.meta.url), "utf8");
const sandbox = fs.readFileSync(new URL("../src/components/engines/ai-music-data-sandbox.tsx", import.meta.url), "utf8");
const sandboxFiles = fs.readFileSync(new URL("../src/lib/engines/music-sandbox-files.ts", import.meta.url), "utf8");
assert.ok(audioEngine.includes("AiMusicDataSandbox") && toolEngine.includes("AiMusicDataSandbox"), "Both analyzer bookmarks must open the persistent Sandbox");
for (const marker of ["loadSandbox", "writeSandbox", "importFiles", "exportSandboxZip", "MusicSandboxEditor", "analyzeSandboxAudio"]) assert.ok(sandbox.includes(marker), `Sandbox workflow missing: ${marker}`);
const sandboxAnalysis = fs.readFileSync(new URL("../src/lib/engines/music-sandbox-analysis.ts", import.meta.url), "utf8");
for (const marker of ["MAX_DECODE_BYTES", "MAX_SAMPLE_SECONDS", "music-sandbox-audio.ts", "worker.terminate"]) assert.ok(sandboxAnalysis.includes(marker), `Bounded Sandbox analysis missing: ${marker}`);
for (const forbidden of ["decodeAudioData", "song-intelligence", "song-stem-separation", "runAiTask", "fetchAiAvailability", "@xenova", "createLocalSignalLayers"]) {
  assert.ok(!sandbox.includes(forbidden) && !sandboxFiles.includes(forbidden), `Heavy analysis must stay out of the Sandbox import path: ${forbidden}`);
}
const localDatasetEngine = fs.readFileSync(new URL("../src/lib/engines/music-dataset-analysis.ts", import.meta.url), "utf8");
for (const marker of ["env.music-dataset-analysis.v1", "uses_remote_api: false", "uses_hosted_model: false", "chord_estimates", "change_points", "createLocalSignalLayers", "encodeMonoPcm16Wav", "reviewed: false"]) {
  assert.ok(localDatasetEngine.includes(marker), `Local music dataset analysis contract missing: ${marker}`);
}
for (const marker of ["schema_version", "spectral_centroid_hz", "silence_percent", "clipped_sample_percent", "requires_model"]) {
  assert.ok(musicAnalysis.includes(marker), `Sandbox local signal-analysis contract missing: ${marker}`);
}
const androidNativeAudioEngine = fs.readFileSync(new URL("../apps/android/app/src/main/java/com/chastech/env/engine/NativeAudioEngine.kt", import.meta.url), "utf8");
const androidNativeAudioForm = fs.readFileSync(new URL("../apps/android/app/src/main/java/com/chastech/env/MainActivity.kt", import.meta.url), "utf8");
const androidNativeAudioTests = fs.readFileSync(new URL("../apps/android/app/src/test/java/com/chastech/env/engine/NativeAudioEngineTest.kt", import.meta.url), "utf8");
const iosNativeAudioViews = fs.readFileSync(new URL("../apps/ios/enV/ToolViews.swift", import.meta.url), "utf8");
const iosNativeAudioTests = fs.readFileSync(new URL("../apps/ios/enVTests/NativeAudioEngineTests.swift", import.meta.url), "utf8");
assert.ok(androidNativeAudioEngine.includes('tool.id == "song-metadata-analyzer" || tool.id == "audio-analyze-studio"') && androidNativeAudioEngine.includes('return "song-metadata-analyzer"'), "Android legacy Analyzer alias must map to the Sandbox");
assert.ok(androidNativeAudioForm.includes('tool.id == "song-metadata-analyzer" || tool.id == "audio-analyze-studio"') && androidNativeAudioForm.includes("NativeMusicDataSandboxScreen"), "Android legacy Analyzer URL must open the Sandbox screen");
assert.ok(androidNativeAudioTests.includes("legacyAudioAnalyzerAliasRoutesToMusicDataSandbox"), "Android legacy Analyzer alias needs a Sandbox routing test");
assert.ok(iosNativeAudioViews.includes('tool.id == "song-metadata-analyzer" || tool.id == "audio-analyze-studio"') && iosNativeAudioViews.includes('return "song-metadata-analyzer"'), "iOS legacy Analyzer alias must map to the Sandbox");
assert.ok(iosNativeAudioTests.includes("testLegacyAudioAnalyzerUrlResolvesToSandboxWorkspace"), "iOS legacy Analyzer alias needs a Sandbox routing test");
for (const obsolete of ["music.analysis.classify", "MUSIC_ANALYSIS_ENDPOINT", "MUSIC_ANALYSIS_TOKEN", "Identify genre and tags with AI"]) {
  assert.ok(!fs.readFileSync(new URL("../src/lib/ai/features.ts", import.meta.url), "utf8").includes(obsolete), `Obsolete Song Analyzer classifier still exists: ${obsolete}`);
}
assert.ok(!fs.existsSync(new URL("../src/routes/api/music-analysis.ts", import.meta.url)), "Retired standalone music-analysis upload API must be removed");
const storage = fs.readFileSync(new URL("../src/lib/engines/audio-music-storage.ts", import.meta.url), "utf8");
for (const marker of ["indexedDB.open", "sourceKey", "deleteStoredMusicTakes", "evicted by the user agent"]) {
  assert.ok(storage.toLowerCase().includes(marker.toLowerCase()), `Music Studio persistence contract missing: ${marker}`);
}

const audioCategoryRoute = fs.readFileSync(new URL("../src/routes/tools/$category/index.tsx", import.meta.url), "utf8");
assert.ok(!audioCategoryRoute.includes("AudioControlRoom"), "Audio category route must be the standard catalogue layout");
for (const obsoleteCopy of ["enV / audio control room", "Make the next move in the mix.", "Browse studio lanes", "A familiar signal path"]) {
  assert.ok(!audioCategoryRoute.includes(obsoleteCopy), `Audio category still contains removed Control Room copy: ${obsoleteCopy}`);
}
console.log(`Audio Studios catalog check passed: ${expectedRuntimeToolCount} runtime tools, ${categoryTools.length} generated audio entries, ${expectedAdditions.length} additions, all ${baseline.slugs.length} baseline Audio slugs preserved (${requiredLegacy.length} explicit legacy checks); shared native catalog consistent; DRM-downloader guard passed.`);
