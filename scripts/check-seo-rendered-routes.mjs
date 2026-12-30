#!/usr/bin/env node

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { CATEGORIES } from "../src/data/categories.ts";
import { BLOG_ARTICLES } from "../src/data/blog-articles.ts";
import { getSearchableTools, getToolsByCategory, toolPath } from "../src/lib/registry.ts";
import { isIndexableTool, canonicalSeoTools, canonicalToolPath, toolSeoTitle, toolSeoDescription, toolGuideSeoTitle } from "../src/lib/seo-metadata.ts";
import { VIDEO_CATEGORY_CONTENT, VIDEO_PLATFORM_PRESETS, assertVideoDiscoveryCoverage, videoDiscoveryPolicy } from "../src/lib/video-discovery.ts";
import { toolDocumentationPath } from "../src/lib/tool-documentation.ts";
import { isToolUnderProduction } from "../src/lib/production-notice.ts";

const baseUrl = new URL(process.env.SEO_AUDIT_BASE_URL ?? "http://127.0.0.1:8080");
const routes = [
  { path: "/", kind: "indexable", schema: "WebSite", homepageDiscovery: true, expectedTitle: "enV", expectedDescription: "enV is a marketplace of workspaces and tools for any kind of work — development, design, audio, video, files, data, and more—available on web, Android, and iOS." },
  { path: "/tools", kind: "indexable", schema: "CollectionPage", categoryDirectory: true },
  { path: "/community", kind: "indexable", schema: "CollectionPage" },
  { path: "/tools/developer/json-studio", kind: "indexable", schema: "SoftwareApplication" },
  { path: "/blog/tool-json-studio", kind: "indexable", schema: "TechArticle" },
  { path: "/blog/tool-json-formatter", kind: "indexable", schema: "TechArticle", aboutUrl: "https://envtools.store/tools/developer/json-studio", aboutName: "JSON Studio" },
  { path: "/about", kind: "indexable", schema: "AboutPage" },
  { path: "/pricing", kind: "indexable", schema: "WebPage" },
  { path: "/help", kind: "indexable", schema: "CollectionPage" },
  { path: "/contact", kind: "indexable", schema: "ContactPage" },
  { path: "/privacy", kind: "indexable", schema: "WebPage" },
  { path: "/terms", kind: "indexable", schema: "WebPage" },
  { path: "/disclaimer", kind: "indexable", schema: "WebPage" },
  { path: "/responsible-use", kind: "indexable", schema: "WebPage" },
  { path: "/platform/android", kind: "indexable", schema: "WebPage" },
  { path: "/platform/ios", kind: "indexable", schema: "WebPage" },
  { path: "/token-guide", kind: "indexable", schema: "WebPage" },
  { path: "/tools/calculators", kind: "indexable", schema: "CollectionPage" },
  { path: "/tools/developer", kind: "indexable", schema: "CollectionPage" },
  { path: "/tools/business", kind: "indexable", schema: "CollectionPage" },
  { path: "/blog", kind: "indexable", schema: "CollectionPage" },
  { path: "/blog/a-more-private-way-to-use-online-tools", kind: "indexable", schema: "Article" },
  { path: "/search?q=json", kind: "noindex" },
  { path: "/wallet", kind: "noindex" },
  { path: "/updates", kind: "noindex" },
  { path: "/3d-game-studio", kind: "noindex" },
  { path: "/this-route-does-not-exist-seo-audit", kind: "noindex", expectedStatus: 404 },
  { path: "/tools/developer/this-tool-does-not-exist-seo-audit", kind: "noindex", expectedStatus: 404 },
  { path: "/tools/unknown-category-seo-audit", kind: "noindex", expectedStatus: 404 },
];

const routeMap = new Map(routes.map((route) => [route.path, route]));
const seoCandidateMap = new Map(getSearchableTools().map((tool) => [tool.id, tool]));
for (const tool of getToolsByCategory("accessibility")) seoCandidateMap.set(tool.id, tool);
const canonicalSeoRecords = canonicalSeoTools([...seoCandidateMap.values()]);
const canonicalToolPages = canonicalSeoRecords.filter((tool) =>
  tool.category !== "developer" || tool.tags.includes("developer-studio")
);

function addTitleCollisionRoutes(tools, titleForTool, routeForTool, schema) {
  const groups = new Map();
  for (const tool of tools) {
    const key = titleForTool(tool);
    const group = groups.get(key) ?? [];
    group.push(tool);
    groups.set(key, group);
  }
  let added = 0;
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    for (const tool of group) {
      const route = routeForTool(tool);
      routeMap.set(route.path, {
        ...route,
        kind: "indexable",
        schema,
        expectedTitle: titleForTool(tool, tools),
        titleCollision: true,
      });
      added += 1;
    }
  }
  return added;
}

// Render every page participating in a truncated-title collision. This gives
// real SSR coverage to the title disambiguation logic without fetching the
// entire, rapidly growing catalogue on every CI run.
const toolCollisionRoutes = addTitleCollisionRoutes(
  canonicalToolPages,
  toolSeoTitle,
  (tool) => ({ path: canonicalToolPath(tool) }),
  "SoftwareApplication",
);
const guideCollisionRoutes = addTitleCollisionRoutes(
  canonicalSeoRecords,
  toolGuideSeoTitle,
  (tool) => ({ path: "/blog/tool-" + tool.id }),
  "TechArticle",
);
// Generate live coverage from the catalogue so new categories, representative
// canonical tools and their usage guides automatically enter this rendered audit.
for (const category of CATEGORIES) {
  const publicTools = canonicalSeoTools(getToolsByCategory(category.id).filter(isIndexableTool));
  const categoryPath = "/tools/" + category.id;
  routeMap.set(categoryPath, {
    path: categoryPath,
    kind: publicTools.length > 0 ? "indexable" : "noindex",
    ...(publicTools.length > 0 ? { schema: "CollectionPage" } : {}),
    ...(category.id === "developer" ? { developerDirectory: true } : {}),
  });
  const sampleTool = publicTools[0];
  if (sampleTool) {
    const sampleToolPath = toolPath(sampleTool);
    routeMap.set(sampleToolPath, {
      ...(routeMap.get(sampleToolPath) ?? {}),
      path: sampleToolPath,
      kind: "indexable",
      schema: "SoftwareApplication",
    });
    const guidePath = "/blog/tool-" + sampleTool.id;
    routeMap.set(guidePath, {
      ...(routeMap.get(guidePath) ?? {}),
      path: guidePath,
      kind: "indexable",
      schema: "TechArticle",
    });
  }
}

const videoRuntimeTools = getToolsByCategory("video");
assertVideoDiscoveryCoverage(videoRuntimeTools);
routeMap.set("/tools/video", {
  path: "/tools/video",
  kind: "indexable",
  schema: "CollectionPage",
  expectedTitle: VIDEO_CATEGORY_CONTENT.title,
  expectedDescription: VIDEO_CATEGORY_CONTENT.description,
  videoHub: true,
});
for (const tool of videoRuntimeTools) {
  const policy = videoDiscoveryPolicy(tool.id);
  if (policy.canonicalKind === "redirect") continue;
  const path = toolPath(tool);
  const canonicalUrl = "https://envtools.store" + policy.canonicalPath;
  routeMap.set(path, {
    path,
    kind: policy.indexable ? "indexable" : "noindex",
    ...(policy.indexable ? { schema: "WebApplication" } : {}),
    ...(policy.indexable ? {
      expectedTitle: toolSeoTitle(tool, canonicalToolPages),
      expectedDescription: toolSeoDescription(tool, canonicalToolPages),
    } : {}),
    expectedCanonical: canonicalUrl,
    videoTier: policy.tier,
    videoTool: true,
  });
}
for (const article of BLOG_ARTICLES) {
  const articlePath = "/blog/" + article.slug;
  routeMap.set(articlePath, { path: articlePath, kind: "indexable", schema: "Article" });
}
const underProductionTool = getSearchableTools().find(isToolUnderProduction);
if (underProductionTool) {
  const path = toolPath(underProductionTool);
  routeMap.set(path, { path, kind: "noindex" });
}
const renderedRoutes = [...routeMap.values()];

function decodeHtmlEntities(value) {
  return value
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
}

function attribute(tag, name) {
  const match = tag.match(new RegExp("\\b" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)')", "i"));
  return decodeHtmlEntities(match?.[1] ?? match?.[2] ?? "");
}
function metaContent(head, key, value) {
  const tags = [...head.matchAll(/<meta\b[^>]*>/gi)].map((match) => match[0]);
  const tag = tags.find((item) => attribute(item, key).toLowerCase() === value.toLowerCase());
  return tag ? attribute(tag, "content") : "";
}

const failures = [];
const report = [];
for (const route of renderedRoutes) {
  const url = new URL(route.path, baseUrl);
  let response;
  let html = "";
  try {
    response = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(20_000) });
    html = await response.text();
  } catch (error) {
    failures.push(route.path + ": request failed: " + String(error));
    continue;
  }

  const head = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1] ?? "";
  const title = decodeHtmlEntities(head.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/<[^>]+>/g, "").trim() ?? "");
  const description = metaContent(head, "name", "description");
  const robots = metaContent(head, "name", "robots").toLowerCase();
  const buildSha = metaContent(head, "name", "env-build-sha");
  if (!buildSha || buildSha === "local") failures.push(route.path + ": missing Vercel/GitHub build SHA metadata.");
  if (process.env.GITHUB_SHA && buildSha !== process.env.GITHUB_SHA) {
    failures.push(route.path + ": rendered build SHA does not match the GitHub commit (expected " + process.env.GITHUB_SHA + ", received " + buildSha + ")");
  }
  const ogSiteName = metaContent(head, "property", "og:site_name");
  const ogTitle = metaContent(head, "property", "og:title");
  const ogDescription = metaContent(head, "property", "og:description");
  const twitterSite = metaContent(head, "name", "twitter:site");
  const ogUrl = metaContent(head, "property", "og:url");
  const ogImage = metaContent(head, "property", "og:image");
  const twitterCard = metaContent(head, "name", "twitter:card");
  const twitterTitle = metaContent(head, "name", "twitter:title");
  const twitterDescription = metaContent(head, "name", "twitter:description");
  const twitterImage = metaContent(head, "name", "twitter:image");
  const ogImageAlt = metaContent(head, "property", "og:image:alt");
  if (route.homepageDiscovery) {
    const homepageH1Tag = html.match(/<h1\b[^>]*>[\s\S]*?<\/h1>/i)?.[0] ?? "";
    const homepageH1 = decodeHtmlEntities(homepageH1Tag.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim());
    const homepageH1Class = homepageH1Tag.match(/\bclass=["']([^"']*)["']/i)?.[1] ?? "";
    const homepageH1IsHidden =
      /\bsr-only\b|\bhidden\b|\binvisible\b/i.test(homepageH1Class) ||
      /\baria-hidden=["']true["']/i.test(homepageH1Tag);
    if (homepageH1 !== "enV" || !homepageH1IsHidden || !/\bsr-only\b/i.test(homepageH1Class)) {
      failures.push(route.path + ": expected a screen-reader-only brand heading without visible tagline copy.");
    }
    const homepageBody = html.slice(Math.max(0, html.toLowerCase().indexOf("<body")));
    if (homepageBody.includes("enV — One Platform for Tools of Every Scale")) {
      failures.push(route.path + ": platform tagline must not be visible in the rendered homepage.");
    }
    if (/<nav\b[^>]*aria-label=["']Explore enV["']/i.test(homepageBody)) {
      failures.push(route.path + ": removed homepage discovery navigation is still rendered.");
    }
    for (const label of ["Browse enV tools", "enV social media tools", "enV community"]) {
      if (homepageBody.includes(label)) failures.push(route.path + ": removed homepage hero link is still rendered: " + label);
    }
    const removedIntro = "Browse practical online calculators, unit converters, developer utilities, image and audio tools, and productivity workspaces across Web, Android, and iOS.";
    if (homepageBody.includes(removedIntro)) failures.push(route.path + ": removed homepage introductory copy is still rendered.");
    const footerHtml = html.match(/<footer\b[\s\S]*?<\/footer>/i)?.[0] ?? "";
    if (!footerHtml) failures.push(route.path + ": homepage footer is missing.");
    const footerLinkLabels = [...footerHtml.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)]
      .map((match) => decodeHtmlEntities(match[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim()));
    const removedFooterLabels = ["All tools", "Public discussions", "About enV", "Contact", "Pricing"];
    for (const label of removedFooterLabels) {
      if (footerLinkLabels.includes(label)) failures.push(route.path + ": removed Explore footer link is still rendered: " + label);
    }
    if (/<nav\b[^>]*aria-label=["']Explore["'][^>]*>/i.test(footerHtml)) {
      failures.push(route.path + ": removed Explore footer navigation is still rendered.");
    }
  }

  if (route.developerDirectory) {
    const indexHtml = html.match(/<details\b[^>]*id=["']developer-legacy-route-index["'][^>]*>([\s\S]*?)<\/details>/i)?.[1] ?? "";
    const hrefs = new Set([...indexHtml.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>/gi)].map((match) => match[1]));
    const legacyTools = getToolsByCategory("developer").filter((tool) => !tool.tags.includes("developer-studio"));
    if (legacyTools.length !== 475) failures.push(route.path + ": expected 475 legacy Developer utilities, found " + legacyTools.length);
    for (const tool of legacyTools) {
      const toolUrl = toolPath(tool);
      const guideUrl = toolDocumentationPath(tool);
      if (!hrefs.has(toolUrl)) failures.push(route.path + ": Developer utility route is not server-rendered as a crawlable link: " + toolUrl);
      if (!hrefs.has(guideUrl)) failures.push(route.path + ": Developer utility guide is not server-rendered as a crawlable link: " + guideUrl);
    }
  }


  if (route.videoHub) {
    const hrefs = [...html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>/gi)].map((match) => match[1]);
    const expectedInitialVideoCards = videoRuntimeTools
      .slice()
      .sort((a, b) => b.popularity - a.popularity || a.name.localeCompare(b.name))
      .slice(0, 6);
    const renderedVideoPaths = new Set(hrefs.filter((href) => href.startsWith("/tools/video/")));
    for (const tool of expectedInitialVideoCards) {
      if (!renderedVideoPaths.has(toolPath(tool))) failures.push(route.path + ": missing shared Video category card " + tool.id);
    }
    if (!html.includes("See more tools")) failures.push(route.path + ": missing the shared Video category See more control.");
    if (html.includes('id="video-tools-search"')) failures.push(route.path + ": the Video category must not render a separate search directory.");
    const visibleBody = html.slice(Math.max(0, html.toLowerCase().indexOf("<body")));
    const videoCategory = CATEGORIES.find((category) => category.id === "video");
    if (!videoCategory || !visibleBody.includes(videoCategory.description) || !visibleBody.includes(videoCategory.blurb)) {
      failures.push(route.path + ": Video category heading must use the standard category description and blurb.");
    }
    for (const hiddenCopy of [
      "Find the right video tool",
      "Flagship video tools",
      "Supporting video utilities",
      "Video export presets by platform",
      "Processing and privacy",
      "Browse all video tools by task cluster",
      "Related enV tools",
      "Video tools: common questions",
      "Platform upload and encoding references",
      "Before you start",
      "Processing disclosure",
    ]) {
      if (visibleBody.includes(hiddenCopy)) failures.push(route.path + ": visible SEO explainer copy must be hidden: " + hiddenCopy);
    }
    for (const preset of VIDEO_PLATFORM_PRESETS) {
      const tool = videoRuntimeTools.find((candidate) => candidate.slug === preset.slug || candidate.id === preset.slug);
      if (!tool) failures.push(route.path + ": missing registered " + preset.name + " preset record " + preset.slug);
    }
  }
  if (route.categoryDirectory) {
    const hrefs = [...html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>/gi)]
      .map((match) => match[1]);
    const categoryLinks = [...new Set(hrefs.filter((href) => /^\/tools\/[a-z0-9-]+\/?$/i.test(href)))];
    if (categoryLinks.length < 20) {
      failures.push(route.path + ": category directory must expose crawlable links to public category landing pages; found " + categoryLinks.length);
    }
  }

  const canonicals = [...head.matchAll(/<link\b[^>]*>/gi)]
    .map((match) => match[0])
    .filter((tag) => attribute(tag, "rel").toLowerCase().split(/\s+/).includes("canonical"));
  const canonical = canonicals[0] ? attribute(canonicals[0], "href") : "";
  if (route.videoTool) {
    const visibleBody = html.slice(Math.max(0, html.toLowerCase().indexOf("<body")));
    for (const hiddenCopy of ["How to use ", "Before you start", "Processing path:", "Processing disclosure", "Common questions about ", "Caption accessibility"]) {
      if (visibleBody.includes(hiddenCopy)) failures.push(route.path + ": Video tool page must not render SEO discovery copy: " + hiddenCopy);
    }
    if (!visibleBody.includes("What this tool does") || !visibleBody.includes("Read the full guide")) {
      failures.push(route.path + ": Video tool page must retain the shared tool description and full-guide link.");
    }
  }


  if (route.expectedCanonical) {
    if (canonicals.length !== 1) failures.push(route.path + ": expected exactly one canonical link for its Video discovery policy, found " + canonicals.length);
    if (canonical !== route.expectedCanonical) {
      failures.push(route.path + ": Video discovery canonical mismatch (expected " + route.expectedCanonical + ", received " + canonical + ")");
    }
  }
  const jsonLd = [...head.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)]
    .map((match) => match[1]);
  if (route.homepageDiscovery) {
    const structuredDocuments = jsonLd.flatMap((source) => {
      try { return [JSON.parse(source)]; } catch { return []; }
    });
    const websiteDocument = structuredDocuments.find((document) => Array.isArray(document["@graph"]));
    const graph = websiteDocument?.["@graph"] ?? [];
    const websiteNode = graph.find((node) => node["@type"] === "WebSite");
    const organizationNode = graph.find((node) => node["@type"] === "Organization");
    const brandNode = graph.find((node) => node["@type"] === "Brand");
    if (websiteNode?.name !== "enV") failures.push(route.path + ": WebSite structured data must identify the canonical site as enV.");
    if (websiteNode?.alternateName !== undefined) failures.push(route.path + ": WebSite structured data must not publish unrelated alternate product names.");
    if (brandNode?.slogan !== "All the tools and workspaces in one place.") failures.push(route.path + ": Brand structured data must use the official enV slogan.");
    if (brandNode?.description !== "enV is a marketplace of workspaces and online tools for any kind of work — technical, creative, business, everyday, and more. From development and design to audio, video, files, and data, it brings thousands of focused tools together in one simple, searchable place—available on web, Android, and iOS—with many tools processing your work directly on your device.") failures.push(route.path + ": Brand structured data must use the official enV definition.");
    if (websiteNode?.description !== "enV is a marketplace of workspaces and online tools for any kind of work — technical, creative, business, everyday, and more. From development and design to audio, video, files, and data, it brings thousands of focused tools together in one simple, searchable place—available on web, Android, and iOS—with many tools processing your work directly on your device.") failures.push(route.path + ": WebSite structured data must use the official enV definition.");
    if (!organizationNode?.["@id"] || websiteNode?.publisher?.["@id"] !== organizationNode["@id"]) failures.push(route.path + ": WebSite publisher must reference the stable Organization entity.");
    if (!brandNode?.["@id"] || brandNode.name !== "enV" || websiteNode?.about?.["@id"] !== brandNode["@id"]) failures.push(route.path + ": WebSite must reference the separate canonical enV Brand entity.");
    if (organizationNode?.brand?.["@id"] !== brandNode?.["@id"]) failures.push(route.path + ": Organization must link to the same canonical Brand entity.");
  }
  const hasSchema = jsonLd.some((source) =>
    source.includes('"@type":"' + (route.schema ?? "UNKNOWN") + '"')
    || source.includes('"@type": "' + (route.schema ?? "UNKNOWN") + '"')
  );
  const hasCanonicalAbout = !route.aboutUrl || jsonLd.some((source) =>
    source.includes('"@type":"SoftwareApplication"')
    && source.includes('"url":"' + route.aboutUrl + '"')
    && source.includes('"name":"' + route.aboutName + '"')
  );

  const expectedStatus = route.expectedStatus ?? 200;
  if (response.status !== expectedStatus) failures.push(route.path + ": expected HTTP " + expectedStatus + ", received " + response.status);
  // Search-title quality is required for indexable pages. noindex interaction routes and 404 fixtures are validated by their status and robots policy below.
  if (route.kind === "indexable" && (!title || (!route.homepageDiscovery && title.length < 8))) failures.push(route.path + ": missing or unhelpful title");
  if (route.expectedTitle && title !== route.expectedTitle) {
    failures.push(route.path + ": rendered title does not match the canonical peer-aware title (expected " + JSON.stringify(route.expectedTitle) + ", received " + JSON.stringify(title) + ")");
  }
  if (route.expectedDescription && description !== route.expectedDescription) {
    failures.push(route.path + ": rendered description does not match the canonical enV platform description (expected " + JSON.stringify(route.expectedDescription) + ", received " + JSON.stringify(description) + ")");
  }
  if (route.path === "/tools/social") {
    if (title !== "Social media tools | enV") failures.push(route.path + ": expected a clear enV Social Media search title.");
    if (!description.includes("enV social media tools")) failures.push(route.path + ": meta description must associate enV with its social media tools.");
    if (!html.includes("Prepare social media images and draft captions, bios, hashtags and profile or post content")) failures.push(route.path + ": visible category introduction must explain the real social-media workflows.");
  }
  if (route.kind === "indexable" && title.length > 65) failures.push(route.path + ": SEO title exceeds 65 characters (" + title.length + ")");
  if (route.kind === "indexable") {
    if (!description || description.length < 40 || description.length > 170) {
      failures.push(route.path + ": missing or out-of-range meta description (" + description.length + ")");
    }
    if (!robots || robots.includes("noindex")) failures.push(route.path + ": indexable page is marked noindex");
    if (canonicals.length !== 1) failures.push(route.path + ": expected exactly one canonical link, found " + canonicals.length);
    if (canonical && canonical !== new URL(route.path, "https://envtools.store").href) {
      failures.push(route.path + ": incorrect canonical URL: " + canonical);
    }
    if (!hasSchema) failures.push(route.path + ": expected JSON-LD schema type " + route.schema);
    if (!hasCanonicalAbout) failures.push(route.path + ": guide must reference the canonical parent SoftwareApplication URL");
    if (ogSiteName !== "enV") failures.push(route.path + ": Open Graph site name must be exactly enV");
    if (twitterSite !== "@envtoolz") failures.push(route.path + ": Twitter site handle must match the official enV account");
    if (!ogTitle || ogTitle !== title) failures.push(route.path + ": Open Graph title must match the page title");
    if (!ogDescription || ogDescription !== description) failures.push(route.path + ": Open Graph description must match the page description");
    if (!ogUrl || ogUrl !== canonical) failures.push(route.path + ": Open Graph URL must match the canonical URL");
    if (!ogImage || !ogImage.startsWith("https://envtools.store/")) failures.push(route.path + ": Open Graph image must use the canonical host");
    if (!ogImageAlt.trim()) failures.push(route.path + ": Open Graph image must have descriptive alt text");
    if (twitterCard !== "summary_large_image") failures.push(route.path + ": Twitter card must use summary_large_image");
    if (twitterTitle !== title) failures.push(route.path + ": Twitter title must match the page title");
    if (twitterDescription !== description) failures.push(route.path + ": Twitter description must match the page description");
    if (twitterImage !== ogImage) failures.push(route.path + ": Twitter image must match the Open Graph image");
  } else if (!robots.includes("noindex")) {
    failures.push(route.path + ": private or interaction-only route must be marked noindex");
  }

  report.push({
    path: route.path,
    status: response.status,
    title,
    descriptionLength: description.length,
    robots,
    buildSha,
    canonical,
    ogTitle,
    ogUrl,
    ogImage,
    ogImageAlt,
    twitterCard,
    schema: hasSchema ? route.schema : null,
  });
}


async function auditToolSocialCardRoutes() {
  const candidates = canonicalToolPages.filter(isIndexableTool);
  const firstTool = candidates[0];
  const secondTool = candidates.find((tool) => tool.id !== firstTool?.id);
  if (!firstTool || !secondTool) {
    failures.push("Tool social-card audit requires at least two canonical indexable tool records.");
    return;
  }
  if (!underProductionTool) {
    failures.push("Tool social-card audit requires a registered non-indexable tool to verify share previews outside the sitemap.");
    return;
  }

  async function fetchCard(kind, tool, label) {
    const url = new URL("/og/" + kind + "/" + encodeURIComponent(tool.id) + "?v=7", baseUrl);
    try {
      const response = await fetch(url, {
        redirect: "follow",
        headers: { accept: "image/png" },
        signal: AbortSignal.timeout(20_000),
      });
      const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
      const cacheControl = response.headers.get("cache-control")?.toLowerCase() ?? "";
      const nosniff = response.headers.get("x-content-type-options")?.toLowerCase() ?? "";
      const bytes = Buffer.from(await response.arrayBuffer());
      const responseBody = response.status === 200 ? "" : bytes.toString("utf8").slice(0, 500);
      const prefix = [137, 80, 78, 71, 13, 10, 26, 10];
      const validSignature = bytes.length >= 24 && prefix.every((value, index) => bytes[index] === value);
      const width = validSignature ? bytes.readUInt32BE(16) : 0;
      const height = validSignature ? bytes.readUInt32BE(20) : 0;
      const hash = createHash("sha256").update(bytes).digest("hex");

      if (response.status !== 200) failures.push(label + ": expected HTTP 200, received " + response.status + "; response body: " + responseBody);
      if (!contentType.includes("image/png")) failures.push(label + ": expected image/png, received " + contentType);
      if (bytes.length < 1_024) failures.push(label + ": PNG response is unexpectedly small or empty (" + bytes.length + " bytes)");
      if (!validSignature) failures.push(label + ": response does not contain a valid PNG signature and IHDR header");
      if (width !== 1200 || height !== 630) failures.push(label + ": expected 1200x630 PNG, received " + width + "x" + height);
      if (!cacheControl.includes("s-maxage=86400")) failures.push(label + ": shared-cache policy is missing the one-day s-maxage");
      if (nosniff !== "nosniff") failures.push(label + ": X-Content-Type-Options must be nosniff");

      const result = {
        path: url.pathname + url.search,
        status: response.status,
        contentType,
        contentLength: bytes.length,
        width,
        height,
        sha256: hash,
        cacheControl,
        nosniff,
      };
      report.push({ kind: "tool-social-card", label, toolId: tool.id, ...result });
      return response.status === 200 && contentType.includes("image/png") && validSignature && width === 1200 && height === 630
        ? result
        : null;
    } catch (error) {
      failures.push(label + ": social-card request failed: " + String(error));
      return null;
    }
  }

  const toolCard = await fetchCard("tools", firstTool, "first canonical tool card");
  const secondToolCard = await fetchCard("tools", secondTool, "second canonical tool card");
  const guideCard = await fetchCard("guides", firstTool, "canonical tool guide card");
  const noindexCard = await fetchCard("tools", underProductionTool, "registered non-indexable tool card");

  if (toolCard && secondToolCard && toolCard.sha256 === secondToolCard.sha256) {
    failures.push("Different tools returned identical social-card PNG bytes.");
  }
  if (toolCard && guideCard && toolCard.sha256 !== guideCard.sha256) {
    failures.push("A tool page and its guide must return the same icon-only social-card PNG bytes.");
  }
  if (!noindexCard) {
    failures.push("A registered non-indexable tool must still serve its own share preview.");
  }

  for (const [path, expectedKind] of [
    ["/og/tools/this-tool-does-not-exist-seo-audit?v=7", "unknown tool ID"],
    ["/og/articles/this-tool-does-not-exist-seo-audit?v=7", "unsupported card kind"],
  ]) {
    try {
      const response = await fetch(new URL(path, baseUrl), {
        redirect: "follow",
        signal: AbortSignal.timeout(20_000),
      });
      if (response.status !== 404) failures.push("Social-card route for " + expectedKind + " must return HTTP 404, received " + response.status);
      report.push({ kind: "tool-social-card-negative", path, status: response.status });
    } catch (error) {
      failures.push("Social-card negative route check for " + expectedKind + " failed: " + String(error));
    }
  }
}

async function auditStaticDiscoveryFiles() {
  const assets = [
    { path: "/robots.txt", required: ["User-agent: OAI-SearchBot", "User-agent: GPTBot", "User-agent: Google-Extended", "User-agent: DuckDuckBot", "User-agent: DuckAssistBot", "User-agent: CCBot", "User-agent: Amzn-SearchBot", "User-agent: MistralAI-Index", "User-agent: MistralAI-Training", "Sitemap: https://envtools.store/sitemap.xml"] },
    { path: "/sitemap.xml", required: [] },
    { path: "/llms.txt", required: ["# enV", "## Public tool categories", "## Canonical public tool pages", "## All public tool guides", "## Product articles", "https://envtools.store/tools/developer/json-studio", "https://envtools.store/blog/a-more-private-way-to-use-online-tools"] },
    { path: "/og.jpg", image: true },
  ];
  for (const asset of assets) {
    try {
      const response = await fetch(new URL(asset.path, baseUrl), {
        redirect: "follow",
        signal: AbortSignal.timeout(20_000),
      });
      const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
      if (!response.ok) failures.push(asset.path + ": HTTP " + response.status);
      if (asset.image) {
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (!contentType.startsWith("image/")) failures.push(asset.path + ": expected an image content type, received " + contentType);
        if (bytes.length < 1_024) failures.push(asset.path + ": social preview image is unexpectedly small or empty");
        report.push({ path: asset.path, status: response.status, contentType, contentLength: bytes.length });
        continue;
      }
      const body = await response.text();
      if (!body.trim() || body.trimStart().startsWith("<!doctype html")) {
        failures.push(asset.path + ": expected a static discovery file, not an HTML fallback");
      }
      if (asset.path === "/sitemap.xml" && !/(application|text)\/xml/.test(contentType)) {
        failures.push("/sitemap.xml: expected an XML content type, received " + contentType);
      }
      for (const phrase of asset.required) {
        if (!body.includes(phrase)) failures.push(asset.path + ": missing required content " + phrase);
      }
      if (asset.path === "/robots.txt" && !body.includes("Disallow: /api/")) {
        failures.push("/robots.txt: API routes must remain excluded from crawler access");
      }
      if (asset.path === "/sitemap.xml") {
        const sitemapBodies = [];
        if (body.includes("<sitemapindex")) {
          const shardUrls = [...body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
          if (shardUrls.length < 2) failures.push("/sitemap.xml: sitemap index must reference multiple shards");
          for (const shardUrl of shardUrls) {
            if (!shardUrl.startsWith("https://envtools.store/")) {
              failures.push("/sitemap.xml: shard URL must use the canonical host: " + shardUrl);
              continue;
            }
            try {
              const parsedShardUrl = new URL(shardUrl);
              const localShardUrl = new URL(parsedShardUrl.pathname + parsedShardUrl.search, baseUrl);
              const shardResponse = await fetch(localShardUrl, {
                redirect: "follow",
                signal: AbortSignal.timeout(20_000),
              });
              const shardBody = await shardResponse.text();
              if (!shardResponse.ok) failures.push(shardUrl + ": HTTP " + shardResponse.status);
              if (!shardBody.includes("<urlset")) failures.push(shardUrl + ": expected a sitemap urlset");
              sitemapBodies.push(shardBody);
            } catch (error) {
              failures.push(shardUrl + ": request failed: " + String(error));
            }
          }
        } else if (body.includes("<urlset")) {
          sitemapBodies.push(body);
        } else {
          failures.push("/sitemap.xml: expected either a urlset or sitemapindex document");
        }

        const locations = sitemapBodies.flatMap((sitemapBody) =>
          [...sitemapBody.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1])
        );
        if (locations.length < 20) failures.push("/sitemap.xml: expected the platform and public tool route inventory");
        if (new Set(locations).size !== locations.length) failures.push("/sitemap.xml: duplicate canonical URL entries");
        if (locations.some((url) => !url.startsWith("https://envtools.store/") && url !== "https://envtools.store")) {
          failures.push("/sitemap.xml: every URL must use the canonical https://envtools.store host");
        }
        for (const privatePath of ["/wallet", "/account", "/settings", "/login", "/search", "/updates", "/3d-game-studio"]) {
          if (locations.some((url) => url === "https://envtools.store" + privatePath || url.startsWith("https://envtools.store" + privatePath + "/"))) {
            failures.push("/sitemap.xml: private or interaction-only route must not be listed: " + privatePath);
          }
        }
      }
      report.push({ path: asset.path, status: response.status, contentLength: body.length });
    } catch (error) {
      failures.push(asset.path + ": request failed: " + String(error));
    }
  }
}


async function auditVideoDuplicateRedirect() {
  const config = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
  const rule = (config.redirects ?? []).find((item) => item.source === "/tools/video/video-cropper");
  if (!rule || rule.destination !== "/tools/video/video-crop" || rule.statusCode !== 301) {
    failures.push("video-cropper must have an explicit HTTP 301 redirect to /tools/video/video-crop in vercel.json.");
  }
  if (!process.env.SEO_AUDIT_BASE_URL) return;
  const host = baseUrl.hostname.toLowerCase();
  const isLocalPreview = host === "127.0.0.1" || host === "0.0.0.0" || host === "localhost" || host === "::1" || host === "[::1]" || host.endsWith(".localhost");
  if (isLocalPreview) {
    // Nitro/Vite preview does not apply Vercel edge redirects. The explicit
    // vercel.json rule is checked above; probe HTTP behavior on deployed hosts.
    report.push({
      path: "/tools/video/video-cropper",
      kind: "permanent-redirect",
      configuredStatusCode: rule?.statusCode ?? null,
      location: rule?.destination ?? "",
      liveProbe: "skipped for local preview; Vercel redirect config validated",
    });
    return;
  }
  try {
    const response = await fetch(new URL("/tools/video/video-cropper", baseUrl), {
      redirect: "manual",
      signal: AbortSignal.timeout(20_000),
    });
    const location = response.headers.get("location") ?? "";
    if (response.status !== 301) failures.push("video-cropper: expected live HTTP 301, received " + response.status);
    if (!location.endsWith("/tools/video/video-crop")) failures.push("video-cropper: redirect target is not the canonical crop page (" + location + ")");
    report.push({ path: "/tools/video/video-cropper", kind: "permanent-redirect", status: response.status, location });
  } catch (error) {
    failures.push("video-cropper redirect request failed: " + String(error));
  }
}

await auditVideoDuplicateRedirect();
await auditToolSocialCardRoutes();
await auditStaticDiscoveryFiles();
process.stdout.write(JSON.stringify({ checked: report.length, report, failures }, null, 2) + "\n");
if (failures.length) {
  process.stderr.write("Rendered SEO audit failed with " + failures.length + " issue(s):\n" + failures.map((item) => "- " + item).join("\n") + "\n");
  process.exit(1);
}
process.stdout.write("PASS: rendered metadata, canonicals, structured data, noindex policies, robots.txt, sitemap.xml, llms.txt and live tool/guide social-card PNG delivery (" + toolCollisionRoutes + " tool collision routes, " + guideCollisionRoutes + " guide collision routes).\n");
