import path from "node:path";

export const PROVIDERS = {
  youtube: ["youtube.com", "m.youtube.com", "youtu.be", "music.youtube.com", "youtube-nocookie.com"],
  tiktok: ["tiktok.com", "m.tiktok.com", "vm.tiktok.com", "vt.tiktok.com"],
  facebook: ["facebook.com", "m.facebook.com", "fb.watch"],
  instagram: ["instagram.com"],
  x: ["x.com", "twitter.com"],
  audiomack: ["audiomack.com"],
  soundcloud: ["soundcloud.com", "on.soundcloud.com"],
  bandcamp: ["bandcamp.com"],
  mixcloud: ["mixcloud.com"],
  audius: ["audius.co"],
  jamendo: ["jamendo.com"],
  hearthis: ["hearthis.at"],
  bandlab: ["bandlab.com"],
  boomplay: ["boomplay.com"],
  zingmp3: ["zingmp3.vn"],
  netease: ["music.163.com"],
  "yandex-music": ["music.yandex.com", "music.yandex.ru"],
  archive: ["archive.org"],
  audioboom: ["audioboom.com"],
  reverbnation: ["reverbnation.com"],
  soundclick: ["soundclick.com"],
  spreaker: ["spreaker.com"],
  podomatic: ["podomatic.com"],
  freesound: ["freesound.org"],
};
const PROVIDER_BY_HOST = new Map(
  Object.entries(PROVIDERS).flatMap(([provider, hosts]) => hosts.map((host) => [host, provider])),
);

export function detectProvider(url) {
  const hostname = url.hostname.toLowerCase().replace(/^www\./, "");
  const exact = PROVIDER_BY_HOST.get(hostname);
  if (exact) return exact;
  for (const [provider, hosts] of Object.entries(PROVIDERS)) {
    if (hosts.some((host) => hostname.endsWith("." + host))) return provider;
  }
  return "generic";
}

function audioAdapter(format) {
  if (format === "mp3") return { formatArg: "bestaudio/best", post: ["--extract-audio", "--audio-format", "mp3", "--audio-quality", "192K"] };
  if (format === "m4a") return { formatArg: "bestaudio[ext=m4a]/bestaudio", post: [] };
  return { formatArg: "bestaudio/best", post: [] };
}

function videoAdapter(format, provider) {
  if (format === "mp4") {
    const preferred = provider === "youtube"
      ? "bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best"
      : "best[ext=mp4]/best";
    return { formatArg: preferred, post: [] };
  }
  if (format === "webm") return { formatArg: provider === "youtube" ? "bestvideo[ext=webm]+bestaudio[ext=webm]/best[ext=webm]/best" : "best[ext=webm]/best", post: [] };
  return { formatArg: "best", post: [] };
}

export function createProviderAdapter(provider, format, audioOnly) {
  if (audioOnly) {
    const adapter = audioAdapter(format);
    return { ...adapter, post: [...adapter.post, "--embed-metadata"] };
  }
  return videoAdapter(format, provider);
}

export function supportsProvider(provider) {
  return provider === "generic" || provider === "web" || Object.prototype.hasOwnProperty.call(PROVIDERS, provider);
}

/** URL_MEDIA_<PROVIDER>_... key: upper-case with every non-alphanumeric run turned into "_". */
export function providerEnvKey(provider) {
  return String(provider).toUpperCase().replace(/[^A-Z0-9]+/g, "_");
}

const PROXY_URL = /^(?:https?|socks4a?|socks5h?):\/\/[^\s/]+(?::\d+)?\/?$/i;

/** Operator-configured upstream proxy: per-provider override first, then the global one. */
/** Browser impersonation target pinned to a curl_cffi-supported Chrome (see below). */
export const IMPERSONATE_TARGET = "chrome-136";

export function providerProxyUrl(provider, env = process.env) {
  const value = (env[`URL_MEDIA_${providerEnvKey(provider)}_PROXY`] || env.URL_MEDIA_PROXY || "").trim();
  return PROXY_URL.test(value) ? value : "";
}

/**
 * yt-dlp request options for a provider. Cookies and proxies are server-side operator
 * configuration only; nothing here is derived from a client request.
 *
 * Unregistered sites use provider "web". They are fetched through `options.egressProxyUrl`
 * (the public-address guard) unless the operator routes everything through their own proxy,
 * which then resolves destinations outside this network.
 */
export function createProviderRequestArgs(provider, env = process.env, options = {}) {
  if (!provider || provider === "generic") return [];
  const cookieFile = (env[`URL_MEDIA_${providerEnvKey(provider)}_COOKIES_FILE`] || env[`URL_MEDIA_${provider.toUpperCase()}_COOKIES_FILE`])?.trim();
  const args = cookieFile ? ["--cookies", path.resolve(cookieFile)] : [];
  // Pin the impersonation target: bare "chrome" tracks the newest Chrome, which can
  // outrun the curl_cffi build in the processor ("Impersonating chrome154 is not
  // supported") and break TikTok/Instagram/web extraction entirely. chrome-136 is
  // supported by every curl_cffi release yt-dlp accepts. Instagram's extractor also
  // impersonates internally, so it needs the same pinned target passed explicitly.
  if (options.impersonate !== false && (provider === "tiktok" || provider === "instagram")) args.push("--impersonate", IMPERSONATE_TARGET);
  if (provider === "web" && options.impersonate !== false && env.URL_MEDIA_WEB_IMPERSONATE !== "false") args.push("--impersonate", IMPERSONATE_TARGET);
  const upstream = providerProxyUrl(provider, env);
  const proxy = upstream || (provider === "web" ? options.egressProxyUrl || "" : "");
  if (proxy) args.push("--proxy", proxy);
  return args;
}
