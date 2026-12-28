import test from "node:test";
import assert from "node:assert/strict";
import { createProviderRequestArgs, providerProxyUrl, providerEnvKey, supportsProvider } from "./provider-registry.mjs";

test("existing cookie and TikTok behaviour is unchanged", () => {
  assert.deepEqual(createProviderRequestArgs("youtube", {}), []);
  assert.deepEqual(createProviderRequestArgs("tiktok", {}), ["--impersonate", "chrome-136"]);
  // Instagram's extractor impersonates internally; pin it too, and honour the off switch.
  assert.deepEqual(createProviderRequestArgs("instagram", {}), ["--impersonate", "chrome-136"]);
  assert.deepEqual(createProviderRequestArgs("instagram", {}, { impersonate: false }), []);
  assert.deepEqual(createProviderRequestArgs("tiktok", {}, { impersonate: false }), []);
  assert.deepEqual(createProviderRequestArgs("youtube", { URL_MEDIA_YOUTUBE_COOKIES_FILE: "/etc/secrets/youtube.txt" }), ["--cookies", "/etc/secrets/youtube.txt"]);
  assert.deepEqual(createProviderRequestArgs("generic", { URL_MEDIA_PROXY: "http://p:1" }), []);
});

test("an operator proxy applies per provider, falling back to the global one", () => {
  const env = { URL_MEDIA_PROXY: "http://global.proxy:3128", URL_MEDIA_YOUTUBE_PROXY: "socks5h://resi.proxy:1080" };
  assert.deepEqual(createProviderRequestArgs("youtube", env), ["--proxy", "socks5h://resi.proxy:1080"]);
  assert.deepEqual(createProviderRequestArgs("soundcloud", env), ["--proxy", "http://global.proxy:3128"]);
  assert.equal(providerProxyUrl("youtube", {}), "");
});

test("malformed proxy values are ignored rather than passed to yt-dlp", () => {
  for (const bad of ["javascript:alert(1)", "http://", "ftp://x:1", "http://a b:1", "--exec=x", "http://h:1/ --exec x"]) {
    assert.equal(providerProxyUrl("youtube", { URL_MEDIA_PROXY: bad }), "", bad);
  }
});

test("unregistered sites are fetched through the public-address guard, impersonating a browser", () => {
  assert.equal(supportsProvider("web"), true);
  const args = createProviderRequestArgs("web", {}, { egressProxyUrl: "http://127.0.0.1:9999" });
  assert.deepEqual(args, ["--impersonate", "chrome-136", "--proxy", "http://127.0.0.1:9999"]);
});

test("an operator proxy replaces the guard for unregistered sites (it resolves outside this network)", () => {
  const args = createProviderRequestArgs("web", { URL_MEDIA_PROXY: "http://resi:8080" }, { egressProxyUrl: "http://127.0.0.1:9999" });
  assert.deepEqual(args.slice(-2), ["--proxy", "http://resi:8080"]);
  assert.equal(args.includes("http://127.0.0.1:9999"), false);
});

test("impersonation can be turned off, and the guard still applies", () => {
  assert.deepEqual(createProviderRequestArgs("web", { URL_MEDIA_WEB_IMPERSONATE: "false" }, { egressProxyUrl: "http://127.0.0.1:1" }), ["--proxy", "http://127.0.0.1:1"]);
  assert.deepEqual(createProviderRequestArgs("web", {}, { impersonate: false, egressProxyUrl: "http://127.0.0.1:1" }), ["--proxy", "http://127.0.0.1:1"]);
});

test("registered providers never get the guard (only the universal route needs it)", () => {
  assert.deepEqual(createProviderRequestArgs("youtube", {}, { egressProxyUrl: "http://127.0.0.1:9999" }), []);
});

test("env keys are shell-safe for hyphenated provider ids", () => {
  assert.equal(providerEnvKey("yandex-music"), "YANDEX_MUSIC");
});