#!/usr/bin/env node
import http from "node:http";
import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";
import { createReadStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import net from "node:net";
import { PROVIDERS, createProviderRequestArgs } from "./media/provider-registry.mjs";
import { classifyMediaUrl, providerRequestMatches } from "./media/url-routing.mjs";
import { parseDownloadOptions, buildDownloadPlan, planToYtdlpArgs, withoutThumbnail, mimeForOutput, publicFileName, AUDIO_OUTPUT_EXTENSIONS, VIDEO_OUTPUT_EXTENSIONS } from "./media/download-plan.mjs";
import { createYoutubeLadder, shouldAdvanceYoutubeAttempt, chooseYoutubeError, isYoutubeProvider } from "./media/youtube-strategy.mjs";
import { createEgressGuard } from "./media/egress-guard.mjs";
import { startYtdlpAutoUpdate } from "./media/ytdlp-updater.mjs";
import { createMediaJobAdmission } from "./media/processor-admission.mjs";
import { assertPublicHostname } from "./media/url-security.mjs";
import { parseYtDlpJson } from "./media/yt-dlp-output.mjs";
import { parseAudiomackAlbumPage } from "./media/audiomack-page-parser.mjs";
import { isAudiomackSongUrl, parseAudiomackSongPage } from "./media/audiomack-song-page.mjs";
import { classifyProcessorLaunchFailure, classifyProviderFailure } from "./media/provider-errors.mjs";
import { shouldTryGenericExtractor, genericExtractorArgs } from "./media/extraction-strategy.mjs";
import { extractExplicitPublicAudioLinks, probeExplicitPublicAudioLink, isPublicMediaCollectionPage } from "./media/public-download-links.mjs";
import { archiveMetadataUrl, isArchiveItemPage, parseArchiveAudioItem } from "./media/archive-org.mjs";
import { shouldTryAria2Transfer, aria2YtdlpArgs } from "./media/transfer-alternatives.mjs";

const HOST = process.env.URL_MEDIA_HOST || "0.0.0.0";
const PORT = Number(process.env.URL_MEDIA_PORT || 8790);
const YTDLP_BIN = process.env.YTDLP_BIN || "yt-dlp";
const AUDIOMACK_YTDLP_BIN = process.env.AUDIOMACK_YTDLP_BIN || YTDLP_BIN;
const FFPROBE_BIN = process.env.FFPROBE_BIN || "ffprobe";
const ALLOWED_ORIGIN = process.env.URL_MEDIA_ALLOWED_ORIGIN || "*";
const MAX_OUTPUT_BYTES = Number(process.env.URL_MEDIA_MAX_OUTPUT_BYTES || 500 * 1024 * 1024);
const MAX_DURATION_SECONDS = Number(process.env.URL_MEDIA_MAX_DURATION_SECONDS || 2 * 60 * 60);
const DOWNLOAD_TIMEOUT_MS = Number(process.env.URL_MEDIA_TIMEOUT_MS || 10 * 60 * 1000);
const MAX_YTDLP_STDOUT_CHARS = Number(process.env.URL_MEDIA_MAX_YTDLP_STDOUT_CHARS || 8 * 1024 * 1024);
// Unregistered sites ("web") go through yt-dlp's full extractor set. Set to "false" to
// return to registered providers and direct file links only.
const UNIVERSAL_ENABLED = process.env.URL_MEDIA_UNIVERSAL !== "false";
const BROWSER_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
// yt-dlp + FFmpeg + the JavaScript challenge solver are memory heavy; small hosts need a cap.
const downloadAdmission = createMediaJobAdmission(Number(process.env.URL_MEDIA_MAX_CONCURRENT_DOWNLOADS || 2));
const inspectAdmission = createMediaJobAdmission(Number(process.env.URL_MEDIA_MAX_CONCURRENT_INSPECTIONS || 3));
const youtubeLadder = createYoutubeLadder();
const POT_PORT = Number(process.env.BGUTIL_POT_PORT || 4416);

let downloaderVersion = "";
let impersonationDisabled = false;
let egressGuardPromise = null;

/** Local proxy that only reaches public addresses; started on first use of the "web" route. */
function ensureEgressGuard() {
  egressGuardPromise ||= createEgressGuard({
    onBlock: (host) => console.warn(`[url-media] egress guard refused a non-public destination host=${String(host).slice(0, 80)}`),
  }).listen().then(({ url }) => url).catch((error) => { egressGuardPromise = null; throw error; });
  return egressGuardPromise;
}

function tcpOpen(host, port, timeoutMs = 300) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const done = (value) => { socket.destroy(); resolve(value); };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

async function cleanJobDir(dir) {
  for (const name of await fs.readdir(dir).catch(() => [])) await fs.rm(path.join(dir, name), { recursive: true, force: true }).catch(() => undefined);
}

/**
 * Per-request provider options. A cookies file is copied into the job directory first:
 * yt-dlp rewrites its cookie jar on exit, and concurrent jobs must not race on, or change,
 * the operator's original file.
 */
async function providerRequestArgsForJob(provider, cwd) {
  const egressProxyUrl = provider === "web" ? await ensureEgressGuard() : "";
  const args = createProviderRequestArgs(provider, process.env, { egressProxyUrl, impersonate: !impersonationDisabled });
  const index = args.indexOf("--cookies");
  if (index >= 0) {
    const copy = path.join(cwd, ".provider-cookies.txt");
    try {
      await fs.copyFile(args[index + 1], copy);
      args[index + 1] = copy;
    } catch {
      console.warn(`[url-media] provider=${provider} cookies file is not readable; continuing anonymously`);
      args.splice(index, 2);
    }
  }
  return args;
}

function json(res, status, body) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": ALLOWED_ORIGIN, "access-control-allow-methods": "GET,POST,OPTIONS", "access-control-allow-headers": "content-type" });
  res.end(JSON.stringify(body));
}

function safeName(value, fallback = "download.bin") {
  const base = path.basename(String(value || fallback)).replace(/[^a-zA-Z0-9._-]/g, "_");
  return base || fallback;
}

async function runYtdlp(args, cwd, signal, provider, includePlaylist = false) {
  const requestArgs = await providerRequestArgsForJob(provider, cwd);
  return new Promise((resolve, reject) => {
    const playlistMode = includePlaylist ? "--yes-playlist" : "--no-playlist";
    const extractorBinary = provider === "audiomack" ? AUDIOMACK_YTDLP_BIN : YTDLP_BIN;
    const child = spawn(extractorBinary, ["--ignore-config", playlistMode, "--restrict-filenames", "--js-runtimes", "node", "--retries", "3", "--fragment-retries", "3", "--extractor-retries", "2", "--socket-timeout", "25", ...requestArgs, ...args], { cwd, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = ""; let stderr = "";
    let stdoutExceeded = false;
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill("SIGTERM"); }, DOWNLOAD_TIMEOUT_MS);
    const abort = () => child.kill("SIGTERM");
    signal?.addEventListener("abort", abort, { once: true });
    child.stdout.on("data", (c) => {
      const chunk = c.toString();
      if (stdout.length + chunk.length > MAX_YTDLP_STDOUT_CHARS) {
        stdoutExceeded = true;
        child.kill("SIGTERM");
        return;
      }
      stdout += chunk;
    });
    child.stderr.on("data", (c) => { stderr += c.toString(); if (stderr.length > 12000) stderr = stderr.slice(-12000); });
    child.on("error", (error) => { clearTimeout(timer); signal?.removeEventListener("abort", abort); reject(classifyProcessorLaunchFailure(error)); });
    child.on("close", (code) => {
      clearTimeout(timer); signal?.removeEventListener("abort", abort);
      if (signal?.aborted) return reject(new Error("Download cancelled."));
      if (timedOut) return reject(new Error("JOB_TIMEOUT: The extractor exceeded its processing deadline."));
      if (stdoutExceeded) return reject(new Error("PROVIDER_ERROR: The media provider returned too much metadata."));
      if (code !== 0) {
        const detail = stderr.trim().slice(-1200);
        // Keep authentication, bot challenges, rate limits, and provider errors
        // in one classifier so "sign in to confirm you're not a bot" is not
        // incorrectly surfaced as a mandatory user login.
        return reject(classifyProviderFailure(provider, detail || `Media downloader exited with code ${code}.`));
      }
      resolve({ stdout, stderr });
    });
  });
}

async function runYtdlpWithGenericFallbackOnce(args, cwd, signal, provider, includePlaylist = false) {
  try {
    return await runYtdlp(args, cwd, signal, provider, includePlaylist);
  } catch (error) {
    // YouTube has no HTML5-media fallback; its own client ladder (below) is the recovery path.
    if (isYoutubeProvider(provider) || !shouldTryGenericExtractor(error, includePlaylist) || signal?.aborted) throw error;
    console.warn(`[url-media] provider=${provider} extractor metadata failed; trying generic public HTML media extraction once`);
    try {
      return await runYtdlp(genericExtractorArgs(args), cwd, signal, provider, false);
    } catch {
      // Preserve the original provider-specific diagnostic instead of hiding
      // it under the less-specific generic HTML extractor's final error.
      throw error;
    }
  }
}

async function runYtdlpWithGenericFallback(args, cwd, signal, provider, includePlaylist = false) {
  if (isYoutubeProvider(provider)) {
    // Walk yt-dlp's own player-client sets (the last one that worked goes first). Bot
    // challenges, 403s and missing formats can differ per client; access gates never are retried.
    const failures = [];
    for (const attempt of youtubeLadder.attempts()) {
      if (signal?.aborted) throw new Error("Download cancelled.");
      try {
        const result = await runYtdlpWithGenericFallbackOnce([...attempt.args, ...args], cwd, signal, provider, includePlaylist);
        youtubeLadder.succeeded(attempt.id);
        return result;
      } catch (error) {
        failures.push(error);
        if (signal?.aborted || !shouldAdvanceYoutubeAttempt(error)) throw chooseYoutubeError(failures);
        console.warn(`[url-media] provider=youtube clients=${attempt.id} failed (${String(error?.message || "").split(":")[0]}); trying the next client set`);
        await cleanJobDir(cwd);
      }
    }
    throw chooseYoutubeError(failures);
  }
  try {
    return await runYtdlpWithGenericFallbackOnce(args, cwd, signal, provider, includePlaylist);
  } catch (error) {
    // curl-cffi impersonation is best-effort. If this build cannot provide the target
    // (yt-dlp/curl_cffi version skew), stop using it and run the same request once
    // without, for every provider — TikTok and Instagram hit this too, not just web.
    if (!impersonationDisabled && !signal?.aborted && /impersonat/i.test(String(error?.message || ""))) {
      impersonationDisabled = true;
      console.warn("[url-media] browser impersonation is unavailable; continuing without it");
      return runYtdlpWithGenericFallbackOnce(args, cwd, signal, provider, includePlaylist);
    }
    throw error;
  }
}

function runFfprobe(file, signal) {
  return new Promise((resolve, reject) => {
    const child = spawn(FFPROBE_BIN, ["-v", "error", "-show_entries", "format=duration,size:stream=codec_type", "-of", "json", file], { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = ""; let stderr = "";
    const timer = setTimeout(() => child.kill("SIGTERM"), DOWNLOAD_TIMEOUT_MS);
    const abort = () => child.kill("SIGTERM");
    signal?.addEventListener("abort", abort, { once: true });
    child.stdout.on("data", (chunk) => { stdout += chunk.toString(); if (stdout.length > 20000) stdout = stdout.slice(-20000); });
    child.stderr.on("data", (chunk) => { stderr += chunk.toString(); if (stderr.length > 4000) stderr = stderr.slice(-4000); });
    child.on("error", (error) => { clearTimeout(timer); signal?.removeEventListener("abort", abort); reject(error); });
    child.on("close", (code) => {
      clearTimeout(timer); signal?.removeEventListener("abort", abort);
      if (signal?.aborted) return reject(new Error("Download cancelled."));
      if (code !== 0) return reject(new Error(`OUTPUT_VERIFICATION_FAILED: ffprobe rejected the downloaded media. ${stderr.trim().slice(-800)}`));
      try { resolve(JSON.parse(stdout)); } catch { reject(new Error("OUTPUT_VERIFICATION_FAILED: ffprobe returned invalid verification data.")); }
    });
  });
}

async function verifyDownloadedMedia(file, expectedMaxBytes, signal, requireAudio = false) {
  const stat = await fs.stat(file);
  if (!stat.isFile() || stat.size <= 0) throw new Error("OUTPUT_VERIFICATION_FAILED: The downloaded result is empty.");
  if (stat.size > expectedMaxBytes) throw new Error("FILE_TOO_LARGE: The downloaded result exceeds the configured limit.");
  const probe = await runFfprobe(file, signal);
  const streams = Array.isArray(probe?.streams) ? probe.streams : [];
  if (!streams.some((stream) => stream.codec_type === "audio" || stream.codec_type === "video")) {
    throw new Error("OUTPUT_VERIFICATION_FAILED: The downloaded file has no playable audio or video stream.");
  }
  if (requireAudio && !streams.some((stream) => stream.codec_type === "audio")) {
    throw new Error("OUTPUT_VERIFICATION_FAILED: The downloaded file does not contain an audio stream.");
  }
  const duration = Number(probe?.format?.duration);
  if (Number.isFinite(duration) && duration > MAX_DURATION_SECONDS) throw new Error("DURATION_TOO_LONG: The downloaded media exceeds the configured duration limit.");
  return stat;
}

let downloaderReadinessPromise;

async function commandExists() {
  // Probe the binary once per running process. Re-spawning Python-backed yt-dlp
  // on every health request can make the gateway's readiness deadline expire.
  if (downloaderReadinessPromise) return downloaderReadinessPromise;

  const probe = new Promise((resolve) => {
    let child;
    let settled = false;
    let timer;
    const finish = (ready, reason) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (!ready) {
        console.error(`[url-media] Downloader readiness probe failed: ${reason}. Check YTDLP_BIN and downloader dependencies.`);
      }
      resolve(ready);
    };

    timer = setTimeout(() => {
      child?.kill("SIGTERM");
      finish(false, "timed out after 5 seconds");
    }, 5000);

    try {
      child = spawn(YTDLP_BIN, ["--version"], { cwd: os.tmpdir(), stdio: ["ignore", "pipe", "ignore"] });
      let versionText = "";
      child.stdout?.on("data", (chunk) => { versionText = (versionText + chunk.toString()).slice(0, 64); });
      child.once("close", () => { downloaderVersion = versionText.trim().split(/\s+/)[0] || downloaderVersion; });
      child.once("error", (error) => finish(false, String(error?.code || error?.name || "spawn error")));
      child.once("close", (code, signal) => finish(
        code === 0,
        `exit=${code ?? "null"}, signal=${signal ?? "none"}`,
      ));
    } catch (error) {
      finish(false, String(error?.code || error?.name || "spawn error"));
    }
  });

  downloaderReadinessPromise = probe.then((ready) => {
    // A failed probe must be retryable after a transient resource/launch issue.
    if (!ready) downloaderReadinessPromise = null;
    return ready;
  });
  return downloaderReadinessPromise;
}
async function readJson(req) {
  let body = "";
  for await (const chunk of req) { body += chunk; if (body.length > 128 * 1024) throw new Error("Request body is too large."); }
  return JSON.parse(body || "{}");
}

/**
 * provider is "generic" for direct media files, a registered provider id, or "web" for any
 * other public page (see media/url-routing.mjs). `directAudio` is kept for the existing
 * call sites and now means "the path itself names a media file".
 */
function providerForUrl(raw) {
  const routed = classifyMediaUrl(raw, { universal: UNIVERSAL_ENABLED });
  return { url: routed.url, provider: routed.provider, directAudio: routed.directAudio, route: routed.route };
}

function directMediaMime(type) {
  return /^(?:audio|video)\//.test(type) || (/^image\//.test(type) && type !== "image/svg+xml");
}

/**
 * A cheap HEAD request to tell "this extension-less URL is itself a media file" (signed CDN
 * links, redirectors) from "this is a web page to extract from". Never throws except when
 * the caller aborted.
 */
async function sniffDirectMedia(url, signal) {
  const timeout = AbortSignal.timeout(Number(process.env.URL_MEDIA_SNIFF_TIMEOUT_MS || 8000));
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    const { response } = await fetchPublic(url.toString(), { method: "HEAD", headers: { accept: "*/*", "user-agent": BROWSER_UA } }, combined);
    const type = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    await response.body?.cancel().catch(() => undefined);
    return response.ok && directMediaMime(type);
  } catch (error) {
    if (signal?.aborted) throw error;
    return false;
  }
}

const PUBLIC_ERROR_MESSAGES = {
  INVALID_URL: "Enter a valid public HTTP or HTTPS URL.",
  UNSUPPORTED_SOURCE: "This media source is not supported yet.",
  SOURCE_UNAVAILABLE: "We couldn’t reach this source. Check the URL and try again later.",
  PRIVATE_CONTENT: "This content is private. enV can process only content that is publicly accessible.",
  AUTH_REQUIRED: "This source requires sign-in. Use publicly accessible content or configure supported provider access.",
  SOURCE_CHALLENGE: "The source is challenging or blocking the processor request. This does not necessarily mean sign-in is required; retry later.",
  DOWNLOAD_NOT_PERMITTED: "This source does not permit downloading through enV.",
  NO_DOWNLOADABLE_FORMAT: "No downloadable format is available for this content.",
  FORMAT_UNAVAILABLE: "The selected media format is unavailable for this source.",
  MANIFEST_PARSE_FAILED: "We couldn’t read the media details from this source. Try again later.",
  SEGMENT_FAILED: "A media segment could not be downloaded. Please try again.",
  RANGE_UNSUPPORTED: "This source does not support resuming a partial download. Start the download again.",
  RESUME_INVALID: "The saved download state is no longer valid. Start the download again.",
  NETWORK_TIMEOUT: "The source took too long to respond. Please try again.",
  RATE_LIMITED: "The source is receiving too many requests. Try again later.",
  PROVIDER_ERROR: "The media source could not complete this request. Check the URL and try again.",
  PROCESSOR_UNAVAILABLE: "The media processing service is temporarily unavailable. Please try again later.",
  FFMPEG_UNAVAILABLE: "Media conversion is temporarily unavailable. Please try again later.",
  FFMPEG_FAILED: "We couldn’t convert this media. Try another supported format.",
  DISK_FULL: "The processing service is temporarily out of space. Please try again later.",
  FILE_TOO_LARGE: "This media exceeds the supported file-size limit.",
  DURATION_TOO_LONG: "This media exceeds the supported duration limit.",
  JOB_TIMEOUT: "This media task took too long. Try a shorter file or try again later.",
  SERVER_CAPACITY: "The media service is busy. Please try again shortly.",
  OUTPUT_VERIFICATION_FAILED: "We couldn’t verify the downloaded file. Please try again.",
  REQUEST_TOO_LARGE: "This request is too large. Reduce the request size and try again.",
  INVALID_REQUEST_BODY: "The request could not be read. Check the submitted details and try again.",
};
function errorPayload(error) {
  const message = error instanceof Error ? error.message : String(error);
  const known = [
    "INVALID_URL", "UNSUPPORTED_SOURCE", "SOURCE_UNAVAILABLE", "PRIVATE_CONTENT",
    "AUTH_REQUIRED", "SOURCE_CHALLENGE", "DOWNLOAD_NOT_PERMITTED", "NO_DOWNLOADABLE_FORMAT",
    "FORMAT_UNAVAILABLE", "MANIFEST_PARSE_FAILED", "SEGMENT_FAILED",
    "RANGE_UNSUPPORTED", "RESUME_INVALID", "NETWORK_TIMEOUT", "RATE_LIMITED",
    "PROVIDER_ERROR", "PROCESSOR_UNAVAILABLE", "FFMPEG_UNAVAILABLE", "FFMPEG_FAILED", "DISK_FULL",
    "FILE_TOO_LARGE", "DURATION_TOO_LONG", "JOB_TIMEOUT", "SERVER_CAPACITY",
    "OUTPUT_VERIFICATION_FAILED", "REQUEST_TOO_LARGE", "INVALID_REQUEST_BODY",
  ];
  const prefixedCode = known.find((item) => message.startsWith(`${item}:`));
  const code = prefixedCode ||
    (/request body is too large/i.test(message) ? "REQUEST_TOO_LARGE" :
      error instanceof SyntaxError ? "INVALID_REQUEST_BODY" : "PROVIDER_ERROR");
  const retryable = ["SOURCE_UNAVAILABLE", "SOURCE_CHALLENGE", "NETWORK_TIMEOUT", "RATE_LIMITED", "SERVER_CAPACITY", "PROCESSOR_UNAVAILABLE", "SEGMENT_FAILED"].includes(code);
  const safeMessage = message.replace(/https?:\/\/\S+/g, "[source URL]").replace(/[\r\n\t]+/g, " ").slice(0, 900);
  const audiomackAlbumFailure = code === "SOURCE_UNAVAILABLE" && /^SOURCE_UNAVAILABLE: Audiomack's collection resolver could not enumerate its tracks/i.test(safeMessage);
  const explicitDetail = safeMessage.match(/^[A-Z_]+:\s*(.+)$/);
  const detailCodes = new Set(["INVALID_REQUEST_BODY", "INVALID_URL", "UNSUPPORTED_SOURCE", "SOURCE_UNAVAILABLE", "AUTH_REQUIRED", "SOURCE_CHALLENGE", "DOWNLOAD_NOT_PERMITTED", "NO_DOWNLOADABLE_FORMAT", "NETWORK_TIMEOUT", "RATE_LIMITED", "PROVIDER_ERROR"]);
  const publicMessage = audiomackAlbumFailure
    ? safeMessage.replace(/^SOURCE_UNAVAILABLE:\s*/i, "")
    : detailCodes.has(code) && explicitDetail
      ? explicitDetail[1]
      : PUBLIC_ERROR_MESSAGES[code] || PUBLIC_ERROR_MESSAGES.PROVIDER_ERROR;
  return { code, message: publicMessage, retryable };
}

function errorStatus(code) {
  if (code === "PRIVATE_CONTENT" || code === "AUTH_REQUIRED" || code === "DOWNLOAD_NOT_PERMITTED") return 403;
  if (code === "RATE_LIMITED") return 429;
  if (["FILE_TOO_LARGE", "DURATION_TOO_LONG", "REQUEST_TOO_LARGE"].includes(code)) return 413;
  if (code === "JOB_TIMEOUT") return 504;
  if (["SOURCE_UNAVAILABLE", "SOURCE_CHALLENGE", "SERVER_CAPACITY", "NETWORK_TIMEOUT", "PROCESSOR_UNAVAILABLE"].includes(code)) return 503;
  return 400;
}

function contentDispositionFilename(headers, fallbackUrl) {
  const disposition = headers.get("content-disposition") || "";
  const match = disposition.match(/filename\*?=(?:UTF-8''|")?([^";]+)/i);
  if (match?.[1]) {
    try { return safeName(decodeURIComponent(match[1].replace(/^"|"$/g, "")), "download.bin"); } catch {}
  }
  const fromUrl = path.basename(new URL(fallbackUrl).pathname);
  return safeName(fromUrl || "download.bin", "download.bin");
}

function mediaMimeAllowed(contentType) {
  const mime = String(contentType || "").split(";")[0].trim().toLowerCase();
  // Passive images are allowed alongside audio/video; SVG is active content and stays out.
  return mime.startsWith("video/") || mime.startsWith("audio/") || (mime.startsWith("image/") && mime !== "image/svg+xml") || mime === "application/octet-stream";
}

async function fetchPublic(url, options = {}, signal) {
  let current = new URL(url);
  for (let hop = 0; hop < 6; hop += 1) {
    await assertPublicHostname(current.hostname);
    const response = await fetch(current, { ...options, redirect: "manual", signal });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) throw new Error("SOURCE_UNAVAILABLE: The media server returned an invalid redirect.");
      current = new URL(location, current);
      continue;
    }
    return { response, url: current };
  }
  throw new Error("SOURCE_UNAVAILABLE: Too many redirects.");
}

async function inspectDirectUrl(url, signal) {
  let response;
  try {
    ({ response } = await fetchPublic(url.toString(), { method: "HEAD", headers: { accept: "video/*,audio/*,image/*,application/octet-stream,*/*;q=0.5" } }, signal));
    if (response.status === 405 || response.status === 501) {
      ({ response } = await fetchPublic(url.toString(), { method: "GET", headers: { range: "bytes=0-0", accept: "video/*,audio/*,image/*,application/octet-stream,*/*;q=0.5" } }, signal));
    }
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    throw new Error(`SOURCE_UNAVAILABLE: ${error instanceof Error ? error.message : "The source could not be reached."}`);
  }
  if (!response.ok && response.status !== 206) throw new Error(`SOURCE_UNAVAILABLE: The source returned HTTP ${response.status}.`);
  const contentType = response.headers.get("content-type") || "application/octet-stream";
  if (!mediaMimeAllowed(contentType)) throw new Error("UNSUPPORTED_SOURCE: The URL does not identify a supported audio/video resource.");
  const length = Number(response.headers.get("content-length") || 0) || undefined;
  if (length && length > MAX_OUTPUT_BYTES) throw new Error("FILE_TOO_LARGE: The remote media exceeds the configured size limit.");
  const filename = contentDispositionFilename(response.headers, url.toString());
  if (response.body) await response.body.cancel().catch(() => undefined);
  return {
    provider: "generic",
    title: filename.replace(/\.[^.]+$/, "") || "Direct media",
    webpageUrl: url.toString(),
    formats: [{
      formatId: "direct",
      ext: path.extname(filename).replace(".", "") || "bin",
      filesize: length,
      note: response.headers.get("accept-ranges") === "bytes" ? "HTTP range requests supported" : "Streaming download",
    }],
  };
}

async function handleDirectDownload(req, res, url, body, signal) {
  const requestedMaxBytes = Number(body.maxBytes);
  const maxBytes = Number.isFinite(requestedMaxBytes) && requestedMaxBytes > 0
    ? Math.min(MAX_OUTPUT_BYTES, Math.floor(requestedMaxBytes))
    : MAX_OUTPUT_BYTES;
  const requestedRange = Number.isInteger(body.resumeFrom) && body.resumeFrom > 0 ? body.resumeFrom : 0;
  const headers = { accept: "video/*,audio/*,image/*,application/octet-stream,*/*;q=0.5" };
  if (requestedRange) {
    headers.range = `bytes=${requestedRange}-`;
    if (body.resumeValidator) headers["if-range"] = String(body.resumeValidator);
  }
  const { response, url: finalUrl } = await fetchPublic(url.toString(), { method: "GET", headers }, signal);
  if (!response.ok && response.status !== 206) throw new Error(`SOURCE_UNAVAILABLE: The source returned HTTP ${response.status}.`);
  const contentType = response.headers.get("content-type") || "application/octet-stream";
  if (!mediaMimeAllowed(contentType)) throw new Error("UNSUPPORTED_SOURCE: The URL does not identify a supported audio/video resource.");
  const contentLength = Number(response.headers.get("content-length") || 0) || undefined;
  if (contentLength && contentLength > maxBytes) throw new Error("FILE_TOO_LARGE: The remote media exceeds the configured size limit.");
  if (requestedRange && response.status !== 206) throw new Error("RESUME_INVALID: The server did not honor the requested byte range.");
  if (!response.body) throw new Error("SOURCE_UNAVAILABLE: The media response did not contain a body.");
  const outHeaders = {
    "content-type": contentType.split(";")[0],
    "content-disposition": `attachment; filename="${contentDispositionFilename(response.headers, finalUrl.toString())}"`,
    "cache-control": "no-store",
    "access-control-allow-origin": ALLOWED_ORIGIN,
    "accept-ranges": response.headers.get("accept-ranges") || "none",
  };
  const etag = response.headers.get("etag");
  const modified = response.headers.get("last-modified");
  if (etag) outHeaders.etag = etag;
  if (modified) outHeaders["last-modified"] = modified;
  if (contentLength) outHeaders["content-length"] = String(contentLength);
  const contentRange = response.headers.get("content-range");
  if (contentRange) outHeaders["content-range"] = contentRange;
  res.writeHead(response.status, outHeaders);
  const reader = response.body.getReader();
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      bytes += value.byteLength;
      if (bytes > maxBytes) throw new Error("FILE_TOO_LARGE: The downloaded media exceeded the configured size limit.");
      if (!res.write(Buffer.from(value))) await new Promise((resolve) => res.once("drain", resolve));
    }
    res.end();
  } catch (error) {
    try { res.destroy(); } catch {}
    throw error;
  }
}

async function readBoundedText(response, maxBytes) {
  const declaredLength = Number(response.headers.get("content-length") || 0);
  if (declaredLength > maxBytes) throw new Error("SOURCE_UNAVAILABLE: Audiomack page metadata is too large.");
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error("SOURCE_UNAVAILABLE: Audiomack page metadata exceeds the safe inspection limit.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

function isAudiomackCollectionUrl(url) {
  const parts = url.pathname.toLowerCase().split("/").filter(Boolean);
  // Audiomack publicly exposes both artist/album/slug and artist/playlist/slug.
  return parts.length >= 3 && ["album", "playlist", "playlists"].some((kind) =>
    parts[0] === kind || parts[1] === kind);
}

/**
 * Fallback shared by all registered providers: only follow a page's explicit,
 * HTTPS audio-file download link. A streaming player URL is not enough.
 * fetchPublic enforces public-DNS checks on each redirect before requesting it.
 */
async function discoverExplicitAudioDownload(url, signal) {
  if (isPublicMediaCollectionPage(url.toString())) return null;
  const { response, url: pageUrl } = await fetchPublic(url.toString(), {
    method: "GET",
    headers: { accept: "text/html,application/xhtml+xml", "user-agent": "Mozilla/5.0 (compatible; enV-Music-Downloader/1.0)" },
  }, signal);
  if (!response.ok) return null;
  const contentType = (response.headers.get("content-type") || "").toLowerCase();
  if (!contentType.includes("text/html") && !contentType.includes("application/xhtml+xml")) {
    if (response.body) await response.body.cancel().catch(() => undefined);
    return null;
  }
  const html = await readBoundedText(response, 2 * 1024 * 1024);
  // Validate actual response type: URLs for signed files may have no extension,
  // while player/HTML URLs can misleadingly be labelled "Download".
  for (const candidate of extractExplicitPublicAudioLinks(html, pageUrl.toString())) {
    try {
      const verified = await probeExplicitPublicAudioLink(candidate, fetchPublic, signal);
      if (verified) return verified;
    } catch (error) {
      if (error?.name === "AbortError") throw error;
      // Continue to another explicitly offered file, if any.
    }
  }
  return null;
}

async function inspectArchiveItem(url, signal) {
  const metadataUrl = archiveMetadataUrl(url.toString());
  if (!metadataUrl) throw new Error("UNSUPPORTED_SOURCE: This is not a supported Internet Archive item URL.");
  const { response } = await fetchPublic(metadataUrl, {
    method: "GET", headers: { accept: "application/json" },
  }, signal);
  if (!response.ok) throw new Error("SOURCE_UNAVAILABLE: Internet Archive metadata returned HTTP " + response.status + ".");
  const raw = await readBoundedText(response, 2 * 1024 * 1024);
  let payload;
  try { payload = JSON.parse(raw); }
  catch { throw new Error("SOURCE_UNAVAILABLE: Internet Archive returned invalid item metadata."); }
  const info = parseArchiveAudioItem(payload, url.toString());
  if (!info) throw new Error("NO_DOWNLOADABLE_FORMAT: This Internet Archive item does not list accessible audio files within enV's 50 MB track limit.");
  return info;
}

async function inspectAudiomackSongPage(url, signal) {
  const { response, url: finalUrl } = await fetchPublic(url.toString(), {
    method: "GET",
    headers: { accept: "text/html,application/xhtml+xml", "user-agent": "Mozilla/5.0 (compatible; enV-Music-Downloader/1.0)" },
  }, signal);
  if (!["audiomack.com", "www.audiomack.com"].includes(finalUrl.hostname.toLowerCase()) || !isAudiomackSongUrl(finalUrl.toString())) {
    throw new Error("SOURCE_UNAVAILABLE: This Audiomack song redirected to an unexpected page.");
  }
  if (!response.ok) throw new Error("SOURCE_UNAVAILABLE: Audiomack song page returned HTTP " + response.status + ".");
  const mime = (response.headers.get("content-type") || "").toLowerCase();
  if (mime && !mime.includes("text/html") && !mime.includes("application/xhtml+xml")) {
    if (response.body) await response.body.cancel().catch(() => undefined);
    throw new Error("SOURCE_UNAVAILABLE: Audiomack did not return an HTML song page.");
  }
  const html = await readBoundedText(response, 2 * 1024 * 1024);
  const metadata = parseAudiomackSongPage(html, finalUrl.toString());
  if (!metadata) throw new Error("SOURCE_UNAVAILABLE: This Audiomack song page did not contain readable public metadata.");
  return metadata;
}

async function inspectAudiomackAlbumPage(url, signal) {
  const { response, url: finalUrl } = await fetchPublic(url.toString(), {
    method: "GET",
    headers: {
      accept: "text/html,application/xhtml+xml",
      "user-agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      "accept-language": "en-US,en;q=0.9",
      "cache-control": "no-cache",
    },
  }, signal);
  const finalHost = finalUrl.hostname.toLowerCase();
  if (finalHost !== "audiomack.com" && finalHost !== "www.audiomack.com") {
    throw new Error("SOURCE_UNAVAILABLE: Audiomack redirected to an unexpected host.");
  }
  if (!response.ok) throw new Error("SOURCE_UNAVAILABLE: Audiomack returned HTTP " + response.status + " for its album page.");
  const contentType = (response.headers.get("content-type") || "").toLowerCase();
  if (contentType && !contentType.includes("text/html") && !contentType.includes("application/xhtml+xml")) {
    throw new Error("SOURCE_UNAVAILABLE: Audiomack did not return an HTML album page.");
  }
  const html = await readBoundedText(response, 8 * 1024 * 1024);
  const parsed = parseAudiomackAlbumPage(html, finalUrl.toString());
  if (!parsed.entries.length) return null;
  return {
    provider: "audiomack",
    title: parsed.title || "Audiomack collection",
    uploader: parsed.uploader,
    album: parsed.title || undefined,
    webpageUrl: finalUrl.toString(),
    isPlaylist: true,
    entries: parsed.entries,
    truncated: parsed.truncated,
    formats: [],
  };
}

async function handleInfo(req, res) {
  const body = await readJson(req);
  const { url: rawUrl, provider: requestedProvider, includePlaylist = false } = body;
  const { url, provider, directAudio } = providerForUrl(rawUrl);
  if (!providerRequestMatches(requestedProvider, provider) && !directAudio) throw new Error("INVALID_REQUEST_BODY: The selected provider does not match the supplied URL.");
  await assertPublicHostname(url.hostname);
  const controller = new AbortController();
  req.on("aborted", () => controller.abort());
  if (provider === "archive" && isArchiveItemPage(url.toString())) {
    json(res, 200, await inspectArchiveItem(url, controller.signal));
    return;
  }
  // Individual Audiomack songs are never treated as playlists, including
  // requests sent by older clients with includePlaylist=true.
  if (provider === "audiomack" && isAudiomackSongUrl(url.toString())) {
    try {
      json(res, 200, await inspectAudiomackSongPage(url, controller.signal));
      return;
    } catch (error) {
      if (error?.name === "AbortError") throw error;
      console.warn("[url-media] Audiomack single-song public metadata unavailable; trying configured extractor");
    }
  }
  if (provider === "audiomack" && includePlaylist && isAudiomackCollectionUrl(url)) {
    // Prefer the isolated, reworked Audiomack extractor to enumerate the
    // collection's real public song pages. The old primary extractor uses a
    // retired API; the bundled rework reads the current page hydration.
    // Never return signed playback URLs as downloadable track page entries.
    let extractorFailure = "";
    const collectionDir = await fs.mkdtemp(path.join(os.tmpdir(), "env-audiomack-collection-"));
    try {
      const { stdout } = await runYtdlp([
        "--dump-single-json", "--skip-download", "--no-warnings",
        "--flat-playlist", "--playlist-end", "50", url.toString(),
      ], collectionDir, controller.signal, provider, true);
      const collection = parseYtDlpJson(stdout);
      const seen = new Set();
      const tracks = [];
      for (const item of Array.isArray(collection.entries) ? collection.entries : []) {
        const raw = String(item?.webpage_url || item?.original_url || item?.url || "");
        if (!isAudiomackSongUrl(raw)) continue;
        const canonical = new URL(raw);
        canonical.search = "";
        canonical.hash = "";
        if (seen.has(canonical.href)) continue;
        seen.add(canonical.href);
        tracks.push({
          id: item.id ? String(item.id) : undefined,
          title: String(item.title || item.fulltitle || canonical.pathname.split("/").at(-1) || "Track"),
          webpageUrl: canonical.href,
          uploader: item.uploader ? String(item.uploader) : undefined,
          album: collection.title ? String(collection.title) : undefined,
          duration: typeof item.duration === "number" ? item.duration : undefined,
        });
        if (tracks.length >= 50) break;
      }
      if (tracks.length) {
        const advertisedCount = Number(collection.playlist_count || collection.n_entries || 0);
        json(res, 200, {
          provider, title: String(collection.title || "Audiomack collection"),
          uploader: collection.uploader ? String(collection.uploader) : undefined,
          album: collection.title ? String(collection.title) : undefined,
          webpageUrl: url.toString(), isPlaylist: true,
          entries: tracks,
          truncated: tracks.length >= 50 || (advertisedCount > 0 && advertisedCount > tracks.length),
          formats: [],
        });
        return;
      }
      extractorFailure = "The configured collection extractor did not enumerate public song pages.";
    } catch (error) {
      if (error?.name === "AbortError") throw error;
      extractorFailure = String(error?.message || error).replace(/https?:\/\/\S+/g, "[source URL]").replace(/[\r\n]+/g, " ").slice(0, 180);
      console.warn("[url-media] Audiomack collection extractor could not enumerate public song pages: " + extractorFailure);
    } finally {
      await fs.rm(collectionDir, { recursive: true, force: true }).catch(() => undefined);
    }
    // Secondary discovery uses only genuine song links from public HTML.
    // If either engine succeeds, preview valid entries rather than a fake song.
    try {
      const page = await inspectAudiomackAlbumPage(url, controller.signal);
      if (page?.entries?.length) {
        json(res, 200, page);
        return;
      }
    } catch (error) {
      if (error?.name === "AbortError") throw error;
      console.warn("[url-media] Audiomack HTML collection discovery failed: " + String(error?.message || error).slice(0, 180));
    }
    throw new Error("SOURCE_UNAVAILABLE: Audiomack's collection could not be enumerated from its public page or the isolated extractor. " +
      extractorFailure + " No song links were invented and no audio was downloaded.");
  }
  if (provider === "generic") {
    const info = await inspectDirectUrl(url, controller.signal);
    json(res, 200, info);
    return;
  }
  // An unregistered page might itself be a media file (signed CDN link, redirector).
  if (provider === "web" && await sniffDirectMedia(url, controller.signal)) {
    json(res, 200, await inspectDirectUrl(url, controller.signal));
    return;
  }

  const releaseInspection = inspectAdmission.tryEnter();
  if (!releaseInspection) throw new Error("SERVER_CAPACITY: The media service is busy.");
  let jobDir;
  try {
    jobDir = await fs.mkdtemp(path.join(os.tmpdir(), "env-url-info-"));
    const inspectCollection = Boolean(includePlaylist) && isPublicMediaCollectionPage(url.toString());
    const args = [
      "--dump-single-json", "--skip-download", "--no-warnings",
      ...(inspectCollection ? ["--flat-playlist", "--playlist-end", "50"] : []),
      url.toString(),
    ];
    let stdout;
    try {
      ({ stdout } = await runYtdlpWithGenericFallback(args, jobDir, controller.signal, provider, inspectCollection));
    } catch (error) {
      // The provider extractor can be outdated even when an artist offers a
      // direct file on the public song page. Use this safe, opt-in HTML fallback
      // for all supported providers, never as an album/playlist shortcut.
      const code = String(error?.message || "");
      if (/^(?:SOURCE_UNAVAILABLE|UNSUPPORTED_SOURCE|PROVIDER_ERROR|NO_DOWNLOADABLE_FORMAT):/.test(code)) {
        try {
          const publicDownload = await discoverExplicitAudioDownload(url, controller.signal);
          if (publicDownload) {
            json(res, 200, {
              provider, title: publicDownload.pathname.split("/").pop()?.replace(/\.[^.]+$/, "") || "Downloadable audio",
              webpageUrl: url.toString(), isPlaylist: false, entries: [],
              formats: [{ formatId: "direct-file", ext: path.extname(publicDownload.pathname).slice(1), note: "Artist-provided public file download" }],
            });
            return;
          }
        } catch (fallbackError) {
          if (fallbackError?.name === "AbortError") throw fallbackError;
          // Keep the original provider error when the optional fallback fails.
        }
      }
      const message = error instanceof Error ? error.message : String(error);
      throw error;
    }
    const metadata = parseYtDlpJson(stdout);
    if (metadata.duration != null && Number(metadata.duration) > MAX_DURATION_SECONDS) throw new Error("DURATION_TOO_LONG: Media exceeds the configured duration limit.");

    const rawFormats = Array.isArray(metadata.formats) ? metadata.formats : [];
    const formats = rawFormats.map((format) => ({
      formatId: String(format.format_id || ""),
      ext: String(format.ext || ""),
      resolution: format.resolution || (format.width && format.height ? `${format.width}x${format.height}` : undefined),
      fps: typeof format.fps === "number" ? format.fps : undefined,
      videoCodec: format.vcodec && format.vcodec !== "none" ? String(format.vcodec) : undefined,
      audioCodec: format.acodec && format.acodec !== "none" ? String(format.acodec) : undefined,
      filesize: Number(format.filesize || format.filesize_approx || 0) || undefined,
      note: format.format_note ? String(format.format_note) : undefined,
    })).filter((format) => format.formatId || format.ext);

    const entries = Array.isArray(metadata.entries)
      ? metadata.entries.slice(0, 50).map((entry) => {
          if (!entry || typeof entry !== "object") return null;
          const entryUrl = String(entry.webpage_url || entry.original_url || entry.url || "");
          const resolvedUrl = /^https?:\/\//i.test(entryUrl)
            ? entryUrl
            : provider === "youtube" && entry.id
              ? "https://www.youtube.com/watch?v=" + encodeURIComponent(String(entry.id))
              : entryUrl;
          return resolvedUrl ? {
            id: entry.id ? String(entry.id) : undefined,
            title: String(entry.title || entry.fulltitle || "Untitled track"),
            uploader: entry.uploader || entry.artist ? String(entry.uploader || entry.artist) : undefined,
            album: entry.album || entry.album_title ? String(entry.album || entry.album_title) : undefined,
            releaseYear: entry.release_year || entry.release_date || entry.upload_date ? String(entry.release_year || entry.release_date || entry.upload_date) : undefined,
            duration: typeof entry.duration === "number" ? entry.duration : undefined,
            thumbnail: entry.thumbnail ? String(entry.thumbnail) : undefined,
            webpageUrl: resolvedUrl,
          } : null;
        }).filter(Boolean)
      : [];
    const availableHeights = [...new Set(rawFormats
      .filter((format) => format.vcodec && format.vcodec !== "none")
      .map((format) => Number(format.height)).filter((height) => Number.isFinite(height) && height > 0))]
      .sort((a, b) => b - a).slice(0, 12);
    json(res, 200, {
      provider,
      extractor: metadata.extractor_key ? String(metadata.extractor_key) : undefined,
      availableHeights: availableHeights.length ? availableHeights : undefined,
      hasAudio: rawFormats.length ? rawFormats.some((format) => format.acodec && format.acodec !== "none") : undefined,
      id: metadata.id ? String(metadata.id) : undefined,
      title: String(metadata.title || metadata.fulltitle || metadata.album || metadata.album_title || "Untitled media"),
      uploader: metadata.uploader || metadata.artist ? String(metadata.uploader || metadata.artist) : undefined,
      album: metadata.album || metadata.album_title ? String(metadata.album || metadata.album_title) : undefined,
      releaseYear: metadata.release_year || metadata.release_date || metadata.upload_date ? String(metadata.release_year || metadata.release_date || metadata.upload_date) : undefined,
      duration: typeof metadata.duration === "number" ? metadata.duration : undefined,
      thumbnail: metadata.thumbnail ? String(metadata.thumbnail) : undefined,
      webpageUrl: metadata.webpage_url ? String(metadata.webpage_url) : url.toString(),
      isPlaylist: metadata._type === "playlist" || metadata._type === "multi_video" || entries.length > 0,
      entries,
      truncated: Array.isArray(metadata.entries) && metadata.entries.length > entries.length,
      live: Boolean(metadata.is_live),
      width: typeof metadata.width === "number" ? metadata.width : undefined,
      height: typeof metadata.height === "number" ? metadata.height : undefined,
      fps: typeof metadata.fps === "number" ? metadata.fps : undefined,
      videoCodec: metadata.vcodec && metadata.vcodec !== "none" ? String(metadata.vcodec) : undefined,
      audioCodec: metadata.acodec && metadata.acodec !== "none" ? String(metadata.acodec) : undefined,
      formats: formats.slice(0, 100),
    });
  } finally {
    releaseInspection();
    if (jobDir) await fs.rm(jobDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function handleDownload(req, res) {
  const body = await readJson(req);
  const { url: rawUrl, provider: requestedProvider } = body;
  const requestedMaxBytes = Number(body.maxBytes);
  const maxBytes = Number.isFinite(requestedMaxBytes) && requestedMaxBytes > 0
    ? Math.min(MAX_OUTPUT_BYTES, Math.floor(requestedMaxBytes))
    : MAX_OUTPUT_BYTES;
  const { url, provider, directAudio } = providerForUrl(rawUrl);
  if (!providerRequestMatches(requestedProvider, provider) && !directAudio) throw new Error("INVALID_REQUEST_BODY: The selected provider does not match the supplied URL.");
  await assertPublicHostname(url.hostname);
  const controller = new AbortController();
  req.on("aborted", () => controller.abort());
  res.on("close", () => { if (!res.writableEnded) controller.abort(); });
  if (provider === "generic") {
    await handleDirectDownload(req, res, url, body, controller.signal);
    return;
  }
  if (provider === "archive" && isArchiveItemPage(url.toString())) {
    throw new Error("INVALID_URL: Preview the Internet Archive audio collection and download its individual public audio files.");
  }
  if (provider === "audiomack" && isAudiomackCollectionUrl(url)) {
    throw new Error("INVALID_URL: Preview this Audiomack album or playlist and download its individual songs.");
  }

  // Prefer a creator-enabled public download link rather than an obsolete
  // Audiomack extractor. The link is only used after audio-response validation.
  if (provider === "audiomack" && isAudiomackSongUrl(url.toString()) && Boolean(body.audioOnly)) {
    const publicFile = await discoverExplicitAudioDownload(url, controller.signal).catch((error) => {
      if (error?.name === "AbortError") throw error;
      return null;
    });
    if (publicFile) {
      await handleDirectDownload(req, res, publicFile, body, controller.signal);
      return;
    }
  }

  // Validates format / quality / bitrate; throws INVALID_REQUEST_BODY for anything unsupported.
  const options = parseDownloadOptions(body);
  let plan = buildDownloadPlan(options);

  // An unregistered page might itself be a media file (signed CDN link, redirector).
  if (provider === "web" && await sniffDirectMedia(url, controller.signal)) {
    await handleDirectDownload(req, res, url, body, controller.signal);
    return;
  }

  const releaseDownload = downloadAdmission.tryEnter();
  if (!releaseDownload) throw new Error("SERVER_CAPACITY: The media service is busy.");
  let jobDir;
  try {
    jobDir = await fs.mkdtemp(path.join(os.tmpdir(), "env-url-media-"));
    const outputTemplate = path.join(jobDir, `${randomUUID()}-%(title).120s.%(ext)s`);
    // Live streams never end, so they are filtered out up front rather than recorded until timeout.
    const buildArgs = (activePlan) => [
      "--max-filesize", `${maxBytes}`,
      "--match-filter", `!is_live & duration <=? ${MAX_DURATION_SECONDS}`,
      ...planToYtdlpArgs(activePlan),
      "--output", outputTemplate, "--print", "after_move:filepath", url.toString(),
    ];
    let args = buildArgs(plan);
    try {
      await runYtdlpWithGenericFallback(args, jobDir, controller.signal, provider);
    } catch (initialError) {
      let error = initialError;
      // Cover-art embedding is optional polish. If only that post-processing step failed,
      // deliver the audio without artwork instead of failing the whole download.
      if (plan.thumbnailEmbedded && !controller.signal.aborted && /thumbnail|atomicparsley|mutagen|embedthumbnail/i.test(String(error?.message || ""))) {
        console.warn("[url-media] cover-art embedding failed; retrying once without artwork");
        await cleanJobDir(jobDir);
        plan = withoutThumbnail(plan);
        args = buildArgs(plan);
        try {
          await runYtdlpWithGenericFallback(args, jobDir, controller.signal, provider);
          error = null;
        } catch (retryError) { error = retryError; }
      }
      if (error && shouldTryAria2Transfer(error) && !controller.signal.aborted) {
        console.warn("[url-media] transient HTTP transfer failure; retrying once with aria2c");
        // Avoid mistaking a partial file from the first attempt for a valid result.
        await cleanJobDir(jobDir);
        try {
          await runYtdlp(aria2YtdlpArgs(args), jobDir, controller.signal, provider);
          error = null;
        } catch (retryError) { error = retryError; }
      }
      if (error) {
        const code = String(error?.message || "");
        if (!/^(?:SOURCE_UNAVAILABLE|UNSUPPORTED_SOURCE|PROVIDER_ERROR|NO_DOWNLOADABLE_FORMAT):/.test(code)) throw error;
        let publicDownload = null;
        try { publicDownload = await discoverExplicitAudioDownload(url, controller.signal); }
        catch (fallbackError) { if (fallbackError?.name === "AbortError") throw fallbackError; }
        if (!publicDownload && provider === "audiomack" && isAudiomackSongUrl(url.toString()) &&
            /^SOURCE_UNAVAILABLE: Audiomack returned an empty or invalid JSON response/.test(code)) {
          throw new Error("NO_DOWNLOADABLE_FORMAT: This Audiomack song may be publicly playable, but no artist-enabled standalone audio download was found and the existing extractor uses an obsolete metadata API. Owners can supply their original audio file or a direct permitted download URL.");
        }
        if (!publicDownload) throw error;
        await handleDirectDownload(req, res, publicDownload, body, controller.signal);
        return;
      }
    }
    const entries = await fs.readdir(jobDir, { withFileTypes: true });
    // yt-dlp can leave artwork, descriptions, metadata and transfer state in
    // the same job directory. Never accidentally export a sidecar as media.
    const candidates = [];
    let oversized = false;
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase().slice(1);
      const wanted = plan.kind === "audio" ? AUDIO_OUTPUT_EXTENSIONS.has(ext) : AUDIO_OUTPUT_EXTENSIONS.has(ext) || VIDEO_OUTPUT_EXTENSIONS.has(ext);
      if (!wanted) continue;
      const file = path.join(jobDir, entry.name);
      const stat = await fs.stat(file);
      if (stat.size > maxBytes) { oversized = true; continue; }
      candidates.push({ file, stat });
    }
    if (!candidates.length) {
      if (oversized) throw new Error("FILE_TOO_LARGE: The converted media exceeds the size limit for this download. Choose a lower quality or a more compact format.");
      throw new Error("NO_DOWNLOADABLE_FORMAT: The extractor did not produce a supported media file. Live streams and media over the duration limit are skipped.");
    }
    candidates.sort((a, b) => b.stat.size - a.stat.size);
    const chosen = candidates[0];
    await verifyDownloadedMedia(chosen.file, maxBytes, controller.signal, plan.kind === "audio");
    const ext = path.extname(chosen.file).toLowerCase().replace(".", "") || "bin";
    res.writeHead(200, {
      "content-type": mimeForOutput(ext, plan.kind),
      "content-disposition": `attachment; filename="${publicFileName(path.basename(chosen.file))}"`,
      "content-length": String(chosen.stat.size),
      "access-control-allow-origin": ALLOWED_ORIGIN,
      "cache-control": "no-store",
    });
    // Stream with backpressure instead of loading potentially hundreds of MB into RAM.
    await pipeline(createReadStream(chosen.file), res, { signal: controller.signal });
  } finally {
    releaseDownload();
    if (jobDir) await fs.rm(jobDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") { res.writeHead(204, { "access-control-allow-origin": ALLOWED_ORIGIN, "access-control-allow-methods": "GET,POST,OPTIONS", "access-control-allow-headers": "content-type" }); return res.end(); }
  if (req.method === "GET" && req.url === "/health") {
    const ready = await commandExists();
    return json(res, 200, {
      ok: true, service: "enV URL media processor", downloader: YTDLP_BIN, providers: Object.keys(PROVIDERS), ready,
      // Operational facts only: versions and on/off flags, never cookies, proxies or secrets.
      downloaderVersion: downloaderVersion || undefined,
      jsRuntime: `node ${process.version}`,
      universalSites: UNIVERSAL_ENABLED,
      youtube: {
        preferredClients: youtubeLadder.preferred || undefined,
        cookies: Boolean(process.env.URL_MEDIA_YOUTUBE_COOKIES_FILE),
        proxy: Boolean(process.env.URL_MEDIA_YOUTUBE_PROXY || process.env.URL_MEDIA_PROXY),
        poTokenProvider: process.env.BGUTIL_POT_ENABLED === "true" ? await tcpOpen("127.0.0.1", POT_PORT) : false,
      },
      activeDownloads: downloadAdmission.activeJobs,
    });
  }
  if (req.method === "POST" && req.url === "/info") {
    try { await handleInfo(req, res); } catch (error) { const failure = errorPayload(error); const requestId = randomUUID(); console.error(`[url-media] ${failure.code} requestId=${requestId} route=/info causeType=${error instanceof Error ? error.name : "UnknownError"} diagnostic=${String(error instanceof Error ? error.message : error).replace(/https?:\/\/\S+/g, "[url]").replace(/[\r\n]+/g, " ").slice(0, 320)}`); if (!res.headersSent) json(res, errorStatus(failure.code), { ok: false, error: failure.message, ...failure, requestId }); }
    return;
  }
  if (req.method === "POST" && req.url === "/download") {
    try { await handleDownload(req, res); } catch (error) { const failure = errorPayload(error); const requestId = randomUUID(); console.error(`[url-media] ${failure.code} requestId=${requestId} route=/download causeType=${error instanceof Error ? error.name : "UnknownError"} diagnostic=${String(error instanceof Error ? error.message : error).replace(/https?:\/\/\S+/g, "[url]").replace(/[\r\n]+/g, " ").slice(0, 320)}`); if (!res.headersSent) json(res, errorStatus(failure.code), { ok: false, error: failure.message, ...failure, requestId }); }
    return;
  }
  json(res, 404, { error: "Not found." });
});

server.listen(PORT, HOST, () => console.log(`enV URL media processor listening on http://${HOST}:${PORT}`));

// Site extractors (YouTube above all) break regularly. In the container image the downloader
// upgrades itself at start-up and then twice a day; the baked-in version keeps working if that fails.
startYtdlpAutoUpdate({
  enabled: process.env.YTDLP_AUTO_UPDATE === "true",
  intervalMs: Number(process.env.YTDLP_UPDATE_INTERVAL_HOURS || 12) * 60 * 60 * 1000,
  onUpdated: () => { downloaderReadinessPromise = null; void commandExists(); },
});
