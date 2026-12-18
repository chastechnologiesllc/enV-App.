import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

async function source(path) {
  return readFile(new URL(path, import.meta.url), "utf8");
}

test("Web music downloader uses the shared inspect and download API", async () => {
  const engine = await source("../src/components/engines/music-downloader-engine.tsx");
  const client = await source("../src/lib/media/url-media.ts");
  assert.match(engine, /inspectUrlMedia\(/);
  assert.match(engine, /downloadUrlMedia\(/);
  assert.match(client, /endpoint: "\/api\/backend\/url-media"/);
  assert.match(client, /credentials: "same-origin"/);
  assert.doesNotMatch(client, /VITE_URL_MEDIA_PROCESSOR_URL|https:\/\/env-q3mq\.onrender\.com/);
  const route = await source("../server/routes/api/backend/url-media/[action].post.ts");
  assert.match(route, /const configured = backendConfig\(\)\.urlMedia/);
  assert.match(route, /const gateway = "https:\/\/env-q3mq\.onrender\.com\/api\/backend\/url-media"/);
  assert.match(route, /!configured \|\|/);
  assert.match(route, /proxyRequest\(event\.req, joinUrl\(upstream, action\)/);
  assert.match(client, /includePlaylist: options\.includePlaylist/);
  const policy = await source("../src/lib/media/music-downloader-policy.ts");
  const catalog = await source("../src/lib/catalog-data.ts");
  assert.match(policy, /export function validateMusicSourceUrl/);
  assert.match(policy, /MUSIC_PROVIDER_PAGE_DOMAINS/);
  assert.match(catalog, /supported public song, album and playlist pages/);
});

test("Android music downloader resolves supported public pages through the shared API", async () => {
  const native = await source("../apps/android/app/src/main/java/com/chastech/env/NativeMusicDownloader.kt");
  assert.match(native, /BuildConfig\.ENV_API_BASE_URL/);
  assert.match(native, /musicSupportedProviderPage/);
  assert.match(native, /resolveProviderMusicPage/);
  assert.match(native, /\/api\/backend\/url-media\/info/);
  assert.match(native, /\/api\/backend\/url-media\/download/);
  assert.match(native, /MUSIC_TRACK_LIMIT/);
  assert.match(native, /MUSIC_BATCH_LIMIT/);
});

test("iOS music downloader resolves supported public pages using the configured API origin", async () => {
  const native = await source("../apps/ios/enV/ToolViews.swift");
  assert.match(native, /ENV_API_BASE_URL/);
  assert.match(native, /nativeMusicProviderPageDomains/);
  assert.match(native, /nativeMusicResolve\(/);
  assert.match(native, /nativeMusicDownload\(/);
  assert.match(native, /nativeMusicAPIError/);
  assert.match(native, /!\["true", "false", "null"\]\.contains\(trimmed\.lowercased\(\)\)/);
  assert.doesNotMatch(native, /private let nativeMusicAPIEndpoint = URL\(string: "https:\/\/env-q3mq\.onrender\.com\/api\/backend\/url-media"\)!/);
});

test("provider failures have shared actionable diagnostics and are bundled into Render", async () => {
  const processor = await source("../scripts/url-media-processor.mjs");
  const errors = await source("../scripts/media/provider-errors.mjs");
  const docker = await source("../processor/Dockerfile");
  assert.match(processor, /classifyProviderFailure\(provider, detail/);
  assert.match(errors, /Audiomack returned an empty or invalid JSON response from its track resolver/);
  assert.match(errors, /SOURCE_CHALLENGE/);
  assert.match(processor, /classifyProviderFailure\(provider, detail/);
  assert.match(errors, /RATE_LIMITED/);
  assert.match(errors, /AUTH_REQUIRED/);
  assert.match(docker, /COPY scripts\/media\/provider-errors\.mjs/);
  assert.match(docker, /node --check scripts\/media\/provider-errors\.mjs/);
});

test("native catalog and active README describe supported public music links consistently", async () => {
  const web = await source("../src/lib/registry.ts");
  const android = await source("../apps/android/app/src/main/java/com/chastech/env/data/CatalogModels.kt");
  const ios = await source("../apps/ios/enV/CatalogCore.swift");
  for (const text of [web, android, ios]) {
    assert.match(text, /supported public music pages|supported public song, album and playlist pages|supported public music pages/i);
  }
  // The repository's generated documentation directory was retired. Keep this
  // contract check anchored to the active README rather than a deleted file.
  const readme = await source("../README.md");
  assert.match(readme, /registered public-provider host allowlist/i);
  assert.match(readme, /50 items/i);
  assert.doesNotMatch(readme, /currently defines provider adapters for YouTube, TikTok, Facebook, Instagram, and X and uses `yt-dlp` only when the deployment explicitly provides that executable/i);
});

test("collection downloads first preview ten tracks with an expandable list on all three clients", async () => {
  const web = await source("../src/components/engines/music-downloader-engine.tsx");
  const android = await source("../apps/android/app/src/main/java/com/chastech/env/NativeMusicDownloader.kt");
  const ios = await source("../apps/ios/enV/ToolViews.swift");
  assert.match(web, /PREVIEW_PAGE_SIZE = 10/);
  assert.match(web, /async function previewOnline\(/);
  assert.match(web, /async function downloadPreview\(trackIndex/);
  assert.match(web, /downloadPreview\(index\)/);
  assert.match(web, /See more \(/);
  assert.match(web, /Download ZIP \(/);
  assert.match(android, /resolveProviderMusicPage\(source, musicPageIsCollection\(source\.url\)\)/);
  assert.match(android, /previewTracks\.take\(if \(showAllPreview\) previewTracks\.size else 10\)/);
  assert.match(android, /ZipOutputStream\(/);
  assert.match(android, /MediaStore\.Downloads\.EXTERNAL_CONTENT_URI/);
  assert.match(ios, /private func startMusicPreview\(/);
  assert.match(ios, /previewTracks\.prefix\(showAllPreview \? previewTracks\.count : 10\)/);
  assert.match(ios, /NativeMusicArchive\.create\(files: saved, at: archive\)/);
  assert.match(ios, /ShareLink\(item: zipExportURL\)/);
});

test("transient-only music download recovery is implemented natively and on Web", async () => {
  const web = await source("../src/components/engines/music-downloader-engine.tsx");
  const android = await source("../apps/android/app/src/main/java/com/chastech/env/NativeMusicDownloader.kt");
  const ios = await source("../apps/ios/enV/ToolViews.swift");
  const client = await source("../src/lib/media/url-media.ts");
  assert.match(web, /downloadMusicWithSingleRetry/);
  assert.match(web, /Retry unavailable tracks and rebuild ZIP/);
  assert.match(web, /failed-downloads\.txt/);
  assert.match(android, /downloadProviderMusicTrackWithRetry/);
  assert.match(android, /failed-downloads\.txt/);
  assert.match(ios, /nativeMusicDownloadWithRetry/);
  assert.match(client, /urlMediaFailure/);
});

test("all three clients use a shared multi-engine processor with Internet Archive and aria2c", async () => {
  const processor = await source("../scripts/url-media-processor.mjs");
  const archive = await source("../scripts/media/archive-org.mjs");
  const alternative = await source("../scripts/media/transfer-alternatives.mjs");
  const android = await source("../apps/android/app/src/main/java/com/chastech/env/NativeMusicDownloader.kt");
  const ios = await source("../apps/ios/enV/ToolViews.swift");
  assert.match(processor, /inspectArchiveItem/);
  assert.match(processor, /aria2YtdlpArgs/);
  assert.match(archive, /parseArchiveAudioItem/);
  assert.match(alternative, /shouldTryAria2Transfer/);
  assert.match(android, /\/api\/backend\/url-media\/info/);
  assert.match(ios, /nativeMusicResolve/);
});

test("single-track Audiomack HTML metadata is separate from album extraction", async () => {
  const processor = await source("../scripts/url-media-processor.mjs");
  const parser = await source("../scripts/media/audiomack-song-page.mjs");
  assert.match(parser, /isAudiomackSongUrl/);
  assert.match(processor, /inspectAudiomackSongPage/);
  assert.match(processor, /inspectCollection = Boolean\(includePlaylist\)/);
});

test("single songs use single-track discovery and direct download across all clients", async () => {
  const web = await source("../src/components/engines/music-downloader-engine.tsx");
  const android = await source("../apps/android/app/src/main/java/com/chastech/env/NativeMusicDownloader.kt");
  const ios = await source("../apps/ios/enV/ToolViews.swift");
  assert.match(web, /includePlaylist: isLikelyMusicCollectionUrl\(entry\.url\)/);
  assert.match(web, /preview\.tracks\.length === 1 \? 0 : undefined/);
  assert.match(web, /"Download song"/);
  assert.match(android, /resolveProviderMusicPage\(source, musicPageIsCollection\(source\.url\)\)/);
  assert.match(android, /downloadSelectedMusic\(previewTracks\.toList\(\), previewTracks\.size > 1\)/);
  assert.match(ios, /"includePlaylist": nativeMusicCollectionPage\(source\.url\)/);
  assert.match(ios, /startOnlineDownloads\(only: previewTracks\.count == 1 \? previewTracks\.first : nil\)/);
});

test("Web ZIP retries preserve completed tracks and create archives off the UI thread", async () => {
  const web = await source("../src/components/engines/music-downloader-engine.tsx");
  assert.match(web, /completedRef = useRef<Map<number, DownloadResult>>/);
  assert.match(web, /completed\.set\(index, track\)/);
  assert.match(web, /savedInOrder = preview\.tracks\.flatMap/);
  assert.match(web, /!completed\.has\(i\)/);
  assert.match(web, /previousFailures\.delete\(index\)/);
  assert.match(web, /await buildArchive\(title, savedInOrder, failures\)/);
  assert.match(web, /zip\(files, \{ level: 0 \},/);
  assert.doesNotMatch(web, /zipSync\(/);
});

test("shared worker streams checked files and verifies audio-only outputs", async () => {
  const processor = await source("../scripts/url-media-processor.mjs");
  assert.match(processor, /await pipeline\(createReadStream\(chosen\.file\), res/);
  assert.match(processor, /verifyDownloadedMedia\(chosen\.file, maxBytes, controller\.signal, plan\.kind === "audio"\)/);
  assert.match(processor, /requireAudio && !streams\.some/);
  assert.match(processor, /res\.on\("close"/);
  assert.match(processor, /JOB_TIMEOUT: The extractor exceeded its processing deadline/);
  assert.doesNotMatch(processor, /await fs\.readFile\(chosen\.file\)/);
});

test("Web media stream enforces per-track byte limits and refuses HTML errors", async () => {
  const client = await source("../src/lib/media/url-media.ts");
  assert.match(client, /requestedLimit = Number\(request\.maxBytes\)/);
  assert.match(client, /if \(bytes > maxBytes\)/);
  assert.match(client, /await reader\.cancel\(\)/);
  assert.match(client, /media service returned a page or an error response/i);
});

test("all three music clients compact repeated batch errors without masking track failures", async () => {
  const web = await source("../src/components/engines/music-downloader-engine.tsx");
  const android = await source("../apps/android/app/src/main/java/com/chastech/env/NativeMusicDownloader.kt");
  const ios = await source("../apps/ios/enV/ToolViews.swift");
  const backend = await source("./media/provider-errors.mjs");
  assert.match(web, /summarizeMusicDownloadFailures\(failedEntries\)/);
  assert.match(web, /See affected tracks \(/);
  assert.match(web, /const failures = failedEntries\.map/);
  assert.doesNotMatch(web, /failures\.slice\(0, 5\)\.join/);
  assert.match(android, /nativeMusicFailureSummary\(failures\)/);
  assert.doesNotMatch(android, /failures\.take\(3\)\.joinToString/);
  assert.match(ios, /nativeMusicFailureSummary\(outcome\.failures\)/);
  assert.doesNotMatch(ios, /outcome\.failures\.prefix\(3\)\.joined/);
  assert.match(backend, /Audiomack's audio resolver did not return a downloadable file/);
});
