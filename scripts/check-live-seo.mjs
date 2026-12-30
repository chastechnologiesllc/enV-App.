#!/usr/bin/env node

import { SEO_CANONICAL_ORIGIN, SEO_REDIRECT_HOSTS } from "./seo-domain-policy.mjs";
import { DEPLOYMENT_WAIT_TIMEOUT_MS, waitForHomepageDeployment as waitForMatchingHomepageDeployment } from "./live-seo-deployment-wait.mjs";

const ORIGIN = SEO_CANONICAL_ORIGIN;
const EXPECTED_HOMEPAGE_TITLE = "enV";
const EXPECTED_HOMEPAGE_DESCRIPTION = "enV is a marketplace of workspaces and tools for any kind of work — development, design, audio, video, files, data, and more—available on web, Android, and iOS.";
const EXPECTED_BUILD_SHA = process.env.GITHUB_SHA?.trim() ?? "";
const USER_AGENT = "enV-production-seo-smoke/1.0";
const failures = [];
const checked = [];
const privatePaths = [
  "/account", "/agent", "/assistant", "/favorites", "/feedback", "/forgot-password",
  "/help-feedback", "/history", "/login", "/pair-native", "/report-bugs", "/reset-password",
  "/search", "/settings", "/signup", "/suggest-tool", "/token-dashboard", "/tokens",
  "/updates", "/userbehavior", "/wallet", "/3d-game-studio",
];

function assert(condition, message) {
  if (!condition) failures.push(message);
}

function attribute(tag, name) {
  const match = tag.match(new RegExp("\\b" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)')", "i"));
  return match?.[1] ?? match?.[2] ?? "";
}

function metaContent(head, key, value) {
  const tags = [...head.matchAll(/<meta\b[^>]*>/gi)].map((match) => match[0]);
  const tag = tags.find((item) => attribute(item, key).toLowerCase() === value.toLowerCase());
  return tag ? attribute(tag, "content") : "";
}

function xmlDecode(value) {
  return value
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", "\"")
    .replaceAll("&apos;", "'");
}

async function get(url, label, requestUserAgent = USER_AGENT) {
  let lastError;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const response = await fetch(url, {
        redirect: "follow",
        headers: { "user-agent": requestUserAgent },
        signal: AbortSignal.timeout(30_000),
      });
      if (response.status >= 500 && attempt < 4) {
        await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
        continue;
      }
      return response;
    } catch (error) {
      lastError = error;
      if (attempt < 4) await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
    }
  }
  throw new Error(label + ": request failed after retries: " + String(lastError));
}

async function checkStaticAssets() {
  const robotsResponse = await get(ORIGIN + "/robots.txt", "robots.txt");
  const robots = await robotsResponse.text();
  assert(robotsResponse.status === 200, "robots.txt returned HTTP " + robotsResponse.status);
  assert(!robots.trimStart().startsWith("<!doctype html"), "robots.txt returned an HTML fallback instead of crawler rules");
  for (const agent of ["Googlebot", "Google-Extended", "Bingbot", "DuckDuckBot", "DuckAssistBot", "ExaSearchBot", "ExaSearchBot-Images", "CCBot", "OAI-SearchBot", "ChatGPT-User", "Claude-SearchBot", "Claude-User", "PerplexityBot", "Perplexity-User", "Applebot", "Amzn-SearchBot", "Amzn-User", "MistralAI-Index", "MistralAI-User"]) {
    const rule = new RegExp("User-agent:\\s*" + agent + "\\s*\\nAllow:\\s*/\\s*\\nDisallow:\\s*/api/", "i");
    assert(rule.test(robots), "robots.txt does not explicitly allow public pages and block API routes for " + agent);
  }
  for (const agent of ["GPTBot", "ClaudeBot", "Applebot-Extended", "Amazonbot", "MistralAI-Training"]) {
    const rule = new RegExp("User-agent:\\s*" + agent + "\\s*\\nDisallow:\\s*/(?:\\s|$)", "i");
    assert(rule.test(robots), "robots.txt no longer applies the configured disallow policy to " + agent);
  }
  assert(robots.includes("Sitemap: " + ORIGIN + "/sitemap.xml"), "robots.txt does not reference the canonical sitemap URL");
  checked.push({ path: "/robots.txt", status: robotsResponse.status, bytes: Buffer.byteLength(robots) });

  const llmsResponse = await get(ORIGIN + "/llms.txt", "llms.txt");
  const llms = await llmsResponse.text();
  assert(llmsResponse.status === 200, "llms.txt returned HTTP " + llmsResponse.status);
  assert(!llms.trimStart().startsWith("<!doctype html"), "llms.txt returned an HTML fallback instead of discovery text");
  for (const section of [
    "# enV", "## Primary pages", "## Public tool categories",
    "## Canonical public tool pages", "## All public tool guides",
    "## Product articles", "## Official brand identity", "## Accuracy",
  ]) assert(llms.includes(section), "llms.txt is missing required section: " + section);
  for (const phrase of [
    "- Official product name: enV.",
    "- Official slogan: All the tools and workspaces in one place.",
    "- Canonical website: " + ORIGIN + ".",
  ]) assert(llms.includes(phrase), "llms.txt is missing official enV brand identity: " + phrase);
  assert(!llms.includes("Search names such as"), "llms.txt must not publish unrelated product-name aliases.");
  assert(llms.includes(ORIGIN + "/sitemap.xml"), "llms.txt does not reference the canonical sitemap");
  checked.push({ path: "/llms.txt", status: llmsResponse.status, bytes: Buffer.byteLength(llms) });

  const sitemapResponse = await get(ORIGIN + "/sitemap.xml", "sitemap.xml");
  const sitemap = await sitemapResponse.text();
  const sitemapType = sitemapResponse.headers.get("content-type")?.toLowerCase() ?? "";
  assert(sitemapResponse.status === 200, "sitemap.xml returned HTTP " + sitemapResponse.status);
  assert(/(?:application|text)\/xml/.test(sitemapType), "sitemap.xml has unexpected content type: " + sitemapType);
  const sitemapBodies = [];
  if (sitemap.includes("<sitemapindex")) {
    const shardUrls = [...sitemap.matchAll(/<loc>([\s\S]*?)<\/loc>/g)].map((match) => xmlDecode(match[1].trim()));
    assert(shardUrls.length >= 2, "sitemap index must point to at least two shards");
    for (const shardUrl of shardUrls) {
      assert(shardUrl.startsWith(ORIGIN + "/"), "sitemap shard URL is not on the canonical host: " + shardUrl);
      if (!shardUrl.startsWith(ORIGIN + "/")) continue;
      const shardResponse = await get(shardUrl, "sitemap shard " + shardUrl);
      const shardBody = await shardResponse.text();
      assert(shardResponse.status === 200, "sitemap shard returned HTTP " + shardResponse.status + ": " + shardUrl);
      assert(shardBody.includes("<urlset"), "sitemap shard is not a urlset: " + shardUrl);
      sitemapBodies.push(shardBody);
    }
  } else if (sitemap.includes("<urlset")) {
    sitemapBodies.push(sitemap);
  } else {
    failures.push("sitemap.xml is neither a urlset nor a sitemap index");
  }
  const locations = sitemapBodies.flatMap((body) =>
    [...body.matchAll(/<loc>([\s\S]*?)<\/loc>/g)].map((match) => xmlDecode(match[1].trim()))
  );
  assert(locations.length >= 20, "sitemap contains fewer than 20 public URLs (" + locations.length + ")");
  assert(new Set(locations).size === locations.length, "sitemap contains duplicate canonical URLs");
  for (const url of locations) {
    assert(url.startsWith(ORIGIN + "/") || url === ORIGIN, "sitemap contains a non-canonical host URL: " + url);
  }
  for (const path of [
    "/", "/tools", "/about", "/pricing", "/blog", "/contact", "/help",
    "/privacy", "/terms", "/disclaimer", "/responsible-use",
    "/platform/android", "/platform/ios", "/token-guide",
  ]) assert(locations.includes(ORIGIN + path), "sitemap is missing a required public page: " + path);
  for (const path of privatePaths) {
    if (locations.some((url) => url === ORIGIN + path || url.startsWith(ORIGIN + path + "/"))) {
      failures.push("sitemap includes a private or interaction-only route: " + path);
    }
  }
  checked.push({ path: "/sitemap.xml", status: sitemapResponse.status, urlCount: locations.length, shards: sitemapBodies.length });
}

async function checkCanonicalHosts() {
  for (const host of SEO_REDIRECT_HOSTS) {
    const aliasUrl = "https://" + host + "/robots.txt";
    let initial;
    try {
      initial = await fetch(aliasUrl, {
        redirect: "manual",
        headers: { "user-agent": USER_AGENT },
        signal: AbortSignal.timeout(30_000),
      });
    } catch (error) {
      failures.push("canonical host alias " + host + " could not be reached: " + String(error));
      continue;
    }
    const location = initial.headers.get("location") ?? "";
    const redirectProvider = {
      server: initial.headers.get("server") ?? "",
      via: initial.headers.get("via") ?? "",
      vercelId: initial.headers.get("x-vercel-id") ?? "",
      cloudflareRay: initial.headers.get("cf-ray") ?? "",
    };
    const providerSummary = JSON.stringify(redirectProvider);
    assert([301, 308].includes(initial.status), host + " should return a permanent redirect (301/308), received " + initial.status + " from " + providerSummary);
    if (location) {
      let destination;
      try {
        destination = new URL(location, aliasUrl);
      } catch {
        failures.push(host + " returned an invalid redirect Location: " + location + " from " + providerSummary);
        continue;
      }
      assert(destination.origin === ORIGIN, host + " redirects to a non-canonical host: " + destination.origin + " (Location=" + location + "; provider=" + providerSummary + ")");
      assert(destination.pathname === "/robots.txt", host + " does not preserve the requested path in its canonical redirect (Location=" + location + ")");
    } else {
      failures.push(host + " did not provide a redirect Location header (provider=" + providerSummary + ")");
    }
    try {
      const finalResponse = await get(aliasUrl, "canonical host alias " + host);
      assert(finalResponse.url === ORIGIN + "/robots.txt", host + " did not resolve directly to the canonical host (first Location: " + location + "; final URL: " + finalResponse.url + "; provider=" + providerSummary + ")");
      checked.push({ path: "https://" + host + "/robots.txt", status: initial.status, firstRedirect: location, finalUrl: finalResponse.url, ...redirectProvider });
    } catch (error) {
      failures.push(String(error));
    }
  }
}

async function checkCrawlerAccess() {
  // This verifies HTTP delivery under crawler User-Agent request paths only.
  // It does not authenticate a genuine crawler or replace provider IP validation.
  const agents = [
    ["Googlebot", "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"],
    ["Bingbot", "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)"],
    ["DuckDuckBot", "DuckDuckBot/1.1; (+http://duckduckgo.com/duckduckbot.html)"],
    ["DuckAssistBot", "DuckAssistBot/1.2; (+http://duckduckgo.com/duckassistbot.html)"],
    ["ExaSearchBot", "Mozilla/5.0 (compatible; ExaSearchBot/1.0; +https://crawler.exa.ai/)"],
    ["CCBot", "CCBot/2.0 (https://commoncrawl.org/faq/)"],
    ["OAI-SearchBot", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.4; +https://openai.com/searchbot"],
    ["ChatGPT-User", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot"],
    ["Claude-SearchBot", "Claude-SearchBot/1.0"],
    ["Claude-User", "Claude-User/1.0"],
    ["PerplexityBot", "PerplexityBot/1.0"],
    ["Perplexity-User", "Perplexity-User/1.0"],
    ["Applebot", "Mozilla/5.0 (Applebot/0.1; +http://www.apple.com/go/applebot)"],
    ["Amzn-SearchBot", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Amzn-SearchBot/0.1) Chrome/120.0.0.0 Safari/537.36"],
    ["Amzn-User", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Amzn-User/0.1) Chrome/120.0.0.0 Safari/537.36"],
    ["MistralAI-Index", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; MistralAI-Index/1.0; +https://docs.mistral.ai/robots)"],
    ["MistralAI-User", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; MistralAI-User/1.0; +https://docs.mistral.ai/robots)"],
  ];
  const paths = ["/", "/tools", "/tools/developer/json-studio"];
  for (const [agent, userAgent] of agents) {
    for (const path of paths) {
      try {
        const response = await get(ORIGIN + path, agent + " " + path, userAgent);
        const html = await response.text();
        const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
        assert(response.status === 200, agent + " received HTTP " + response.status + " for " + path);
        assert(contentType.includes("text/html"), agent + " received a non-HTML response for " + path + ": " + contentType);
        const lower = html.toLowerCase();
        const headStart = lower.indexOf("<head");
        const headEnd = lower.indexOf("</head>", headStart);
        const head = headStart >= 0 && headEnd > headStart ? html.slice(headStart, headEnd) : "";
        const titleStart = head.toLowerCase().indexOf("<title");
        const titleContentStart = titleStart >= 0 ? head.indexOf(">", titleStart) + 1 : -1;
        const titleEnd = titleContentStart > 0 ? head.toLowerCase().indexOf("</title>", titleContentStart) : -1;
        const title = titleEnd > titleContentStart ? head.slice(titleContentStart, titleEnd).replace(/<[^>]+>/g, "").trim() : "";
        const buildSha = metaContent(head, "name", "env-build-sha");
        assert(Boolean(title), agent + " received HTML without a page title for " + path);
        if (EXPECTED_BUILD_SHA) assert(buildSha === EXPECTED_BUILD_SHA, agent + " received a stale deployment for " + path + " (build SHA " + buildSha + ")");
        assert(!/challenge-platform|cf-chl-|just a moment/i.test(html), agent + " received a bot challenge page for " + path);
        checked.push({ path, crawlerUserAgent: agent, status: response.status, title, buildSha, contentType });
      } catch (error) {
        failures.push(agent + " could not fetch " + path + ": " + String(error));
      }
    }
  }
}

async function waitForHomepageDeployment() {
  // A Git push starts the production smoke and Vercel build in parallel.
  // Match the exact commit before checking redirects or page metadata so the
  // smoke cannot accidentally certify the previous production deployment.
  const result = await waitForMatchingHomepageDeployment({
    origin: ORIGIN,
    expectedTitle: EXPECTED_HOMEPAGE_TITLE,
    expectedSha: EXPECTED_BUILD_SHA,
    fetchImpl: (url, options) => fetch(url, options),
    requestHeaders: { "user-agent": USER_AGENT },
  });
  if (result.matched) {
    checked.push({
      path: "/",
      status: result.last.status,
      title: result.last.title,
      buildSha: result.last.buildSha,
      deploymentVersionConfirmed: true,
      waitAttempts: result.attempts,
      waitDurationMs: result.elapsedMs,
    });
    return true;
  }
  failures.push(
    "production did not serve the current homepage build within "
    + Math.round(DEPLOYMENT_WAIT_TIMEOUT_MS / 60_000) + " minutes (expected title="
    + JSON.stringify(EXPECTED_HOMEPAGE_TITLE) + ", last response=" + JSON.stringify(result.last) + ")"
  );
  return false;
}

async function checkRenderedRoute(path, schema) {
  const response = await get(ORIGIN + path, path);
  const html = await response.text();
  assert(response.status === 200, path + " returned HTTP " + response.status);
  const head = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1] ?? "";
  const title = head.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/<[^>]+>/g, "").trim() ?? "";
  const description = metaContent(head, "name", "description");
  const robots = metaContent(head, "name", "robots").toLowerCase();
  const buildSha = metaContent(head, "name", "env-build-sha");
  assert(Boolean(buildSha) && buildSha !== "local", path + " is missing build SHA metadata");
  if (EXPECTED_BUILD_SHA) assert(buildSha === EXPECTED_BUILD_SHA, path + " is not serving the current GitHub commit (expected " + EXPECTED_BUILD_SHA + ", received " + buildSha + ")");
  const canonicalTags = [...head.matchAll(/<link\b[^>]*>/gi)]
    .map((match) => match[0])
    .filter((tag) => attribute(tag, "rel").toLowerCase().split(/\s+/).includes("canonical"));
  const canonical = canonicalTags[0] ? attribute(canonicalTags[0], "href") : "";
  const ogTitle = metaContent(head, "property", "og:title");
  const ogUrl = metaContent(head, "property", "og:url");
  const ogImage = metaContent(head, "property", "og:image");
  const ogImageAlt = metaContent(head, "property", "og:image:alt");
  const ogImageWidth = metaContent(head, "property", "og:image:width");
  const ogImageHeight = metaContent(head, "property", "og:image:height");
  const twitterImage = metaContent(head, "name", "twitter:image");
  const twitterImageAlt = metaContent(head, "name", "twitter:image:alt");
  const twitterTitle = metaContent(head, "name", "twitter:title");
  const jsonLd = [...head.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)]
    .map((match) => match[1]);

  const isCanonicalHomepageTitle = path === "/" && title === EXPECTED_HOMEPAGE_TITLE;
  assert((isCanonicalHomepageTitle || title.length >= 8) && title.length <= 65,
    path + " title is missing or exceeds 65 characters (" + title.length + ")");
  if (path === "/") {
    assert(title === EXPECTED_HOMEPAGE_TITLE, "Homepage title must use the canonical enV product identity: " + title);
    assert(description === EXPECTED_HOMEPAGE_DESCRIPTION, "Homepage description must accurately identify enV and the platform's supported product areas.");
  }
  assert(description.length >= 40 && description.length <= 170, path + " has an invalid description length (" + description.length + ")");
  assert(robots && !robots.includes("noindex"), path + " should be indexable but has robots=" + robots);
  assert(canonicalTags.length === 1, path + " should have exactly one canonical link (found " + canonicalTags.length + ")");
  assert(canonical === ORIGIN + path, path + " has incorrect canonical URL: " + canonical);
  assert(ogTitle === title, path + " Open Graph title does not match its page title");
  assert(ogUrl === canonical, path + " Open Graph URL does not match its canonical URL");
  assert(twitterTitle === title, path + " Twitter title does not match its page title");
  const expectedImagePrefixes = [ORIGIN + "/og/cards/", ORIGIN + "/og/tools/", ORIGIN + "/og/guides/"];
  const homepageImage = path === "/" && ogImage === ORIGIN + "/og.jpg";
  assert(homepageImage || expectedImagePrefixes.some((prefix) => ogImage.startsWith(prefix)),
    path + " social image must use official enV artwork or a generated per-page card: " + ogImage);
  assert(twitterImage === ogImage, path + " Twitter image does not match the Open Graph image");
  assert(Boolean(ogImageAlt) && ogImageAlt.length >= 12, path + " is missing descriptive Open Graph image alternative text");
  assert(twitterImageAlt === ogImageAlt, path + " Twitter image alternative text does not match Open Graph");
  assert(ogImageWidth === "1200" && ogImageHeight === "630", path + " social image dimensions must be 1200 by 630");
  const imageResponse = await get(ogImage, path + " social image");
  const imageBytes = Buffer.from(await imageResponse.arrayBuffer());
  const imageContentType = imageResponse.headers.get("content-type")?.toLowerCase() ?? "";
  assert(imageResponse.status === 200, path + " social image returned HTTP " + imageResponse.status);
  if (homepageImage) {
    assert(imageContentType.includes("image/jpeg"), path + " official enV artwork has unexpected content type " + imageContentType);
    assert(imageBytes.length > 1_024 && imageBytes[0] === 0xff && imageBytes[1] === 0xd8 && imageBytes[2] === 0xff,
      path + " official enV artwork is not a valid JPEG");
  } else {
    assert(imageContentType.includes("image/png"), path + " social card has unexpected content type " + imageContentType);
    assert(imageBytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), path + " social card is not a valid PNG");
    assert(imageBytes.readUInt32BE(16) === 1200 && imageBytes.readUInt32BE(20) === 630, path + " social card bytes do not match the declared 1200x630 dimensions");
  }
  assert(jsonLd.some((json) => json.includes('"@type":"' + schema + '"') || json.includes('"@type": "' + schema + '"')),
    path + " is missing JSON-LD schema type " + schema);
  if (path === "/tools/files/zip-any-file") {
    assert(html.includes("Zip any file"), "Zip any file route does not render its tool name");
    assert(html.includes("Compress") && html.includes("Extract"), "Zip any file route is missing compression or extraction controls");
    assert(!html.includes("Private and on-device"), "Zip any file Web controls must not duplicate the privacy explanation; the browser audit enforces the same presentation contract");
    assert(!html.includes('id="under-production-title"') && !html.includes('id="under-production-direct-title"'), "Zip any file is incorrectly blocked by the production notice");
  }
  checked.push({ path, status: response.status, title, canonical, schema, buildSha, socialImage: ogImage, socialImageBytes: imageBytes.length });
}

async function main() {
  try {
    await waitForHomepageDeployment();
    await checkStaticAssets();
    await checkCanonicalHosts();
    await checkCrawlerAccess();
    for (const [path, schema] of [
      ["/", "WebSite"],
      ["/tools", "CollectionPage"],
      ["/tools/calculators", "CollectionPage"],
      ["/tools/creators", "CollectionPage"],
      ["/tools/celebrations", "CollectionPage"],
      ["/tools/celebrations/birthday-page-generator", "SoftwareApplication"],
      ["/blog/tool-birthday-page-generator", "TechArticle"],
      ["/tools/developer/json-studio", "SoftwareApplication"],
      ["/blog", "CollectionPage"],
      ["/blog/tool-json-studio", "TechArticle"],
      ["/tools/files/zip-any-file", "SoftwareApplication"],
    ]) await checkRenderedRoute(path, schema);
  } catch (error) {
    failures.push(String(error));
  }
  process.stdout.write(JSON.stringify({ origin: ORIGIN, checked: checked.length, report: checked, failures }, null, 2) + "\n");
  if (failures.length) {
    process.stderr.write("Live SEO smoke failed with " + failures.length + " issue(s):\n" + failures.map((item) => "- " + item).join("\n") + "\n");
    process.exit(1);
  }
  process.stdout.write("PASS: public production robots, sitemap, llms.txt, canonical routes, metadata and structured data.\n");
}

await main();
