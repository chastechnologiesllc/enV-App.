import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { getToolsByCategory } from "../src/lib/registry.ts";
import {
  VIDEO_TIER_A_IDS,
  VIDEO_TIER_B_IDS,
  assertVideoDiscoveryCoverage,
  videoDiscoveryPolicy,
  videoToolClusters,
  videoToolDirectAnswer,
  videoRelatedToolIds,
  videoToolFaqs,
  videoToolGuideSteps,
  VIDEO_CATEGORY_CONTENT,
  VIDEO_PLATFORM_PRESETS,
  VIDEO_PLATFORM_REFERENCE_DATA,
} from "../src/lib/video-discovery.ts";
import { buildSeoArtifacts } from "./generate-seo-artifacts.mjs";
import { toolSeoDescription, toolSeoTitle } from "../src/lib/seo-metadata.ts";
import { resolveInventoryRoutePath } from "./generate-discovery-inventory.mjs";

test("Video discovery reconciles all 138 records into 18 Tier A, 28 Tier B and 92 Tier C", () => {
  const videoTools = getToolsByCategory("video");
  assert.equal(videoTools.length, 138);
  assertVideoDiscoveryCoverage(videoTools);
  assert.equal(VIDEO_TIER_A_IDS.length, 18);
  assert.equal(VIDEO_TIER_B_IDS.length, 28);
  assert.equal(videoTools.filter((tool) => videoDiscoveryPolicy(tool.id).tier === "C").length, 92);
  assert.equal(videoTools.filter((tool) => videoDiscoveryPolicy(tool.id).indexable).length, 46);
});

test("all 138 registry entries are grouped into the nine research intent clusters without duplication", () => {
  const videoTools = getToolsByCategory("video");
  const clusters = videoToolClusters(videoTools);
  assert.equal(clusters.length, 9);
  assert.deepEqual(clusters.map((cluster) => cluster.tools.length), [6, 5, 10, 5, 12, 11, 7, 8, 74]);
  const clusteredIds = clusters.flatMap((cluster) => cluster.tools.map((tool) => tool.id));
  assert.equal(clusteredIds.length, 138);
  assert.equal(new Set(clusteredIds).size, 138, "a video tool must belong to exactly one cluster");
  assert.deepEqual(new Set(clusteredIds), new Set(videoTools.map((tool) => tool.id)));
});

test("Tier A/B pages have bounded direct answers and unique search metadata", () => {
  const videoTools = getToolsByCategory("video");
  const indexed = videoTools.filter((tool) => videoDiscoveryPolicy(tool.id).indexable);
  const titles = new Set();
  for (const tool of indexed) {
    const answerWords = videoToolDirectAnswer(tool).trim().split(/\s+/).length;
    assert.ok(answerWords >= 40 && answerWords <= 70, tool.id + " direct answer must be 40–70 words (received " + answerWords + ").");
    const title = toolSeoTitle(tool, indexed);
    const description = toolSeoDescription(tool, indexed);
    assert.ok(title.length <= 65, tool.id + " SEO title exceeds 65 characters.");
    assert.ok(description.length >= 40 && description.length <= 170, tool.id + " meta description is outside the expected range.");
    assert.ok(!titles.has(title), "Indexed Video tool titles must be unique: " + title);
    titles.add(title);
  }
  const hubWords = VIDEO_CATEGORY_CONTENT.directAnswer.trim().split(/\s+/).length;
  assert.ok(hubWords >= 40 && hubWords <= 70, "Video hub direct answer must be 40–70 words.");
});

test("hub metadata, content brief, and schema contract match the Video research", async () => {
  const { videoToolSchema, videoCategorySchema } = await import("../src/lib/seo-metadata.ts");
  assert.equal(VIDEO_CATEGORY_CONTENT.faqs.length, 4);
  assert.ok(VIDEO_CATEGORY_CONTENT.title.length <= 65);
  assert.ok(VIDEO_CATEGORY_CONTENT.description.length <= 160);
  assert.ok(VIDEO_CATEGORY_CONTENT.intro.trim().split(/\s+/).length >= 50);
  assert.ok(VIDEO_CATEGORY_CONTENT.directAnswer.trim().split(/\s+/).length >= 40);
  const videos = getToolsByCategory("video");
  const videoText = videos.find((tool) => tool.id === "video-to-text");
  const videoCrop = videos.find((tool) => tool.id === "video-crop");
  assert.ok(videoText && videoCrop);
  const tierASchema = JSON.stringify(videoToolSchema(videoText));
  assert.ok(tierASchema.includes('"applicationCategory":"MultimediaApplication"'));
  assert.ok(tierASchema.includes('"operatingSystem":"Any (Web Browser)"'));
  assert.ok(tierASchema.includes('"@type":"BreadcrumbList"'));
  assert.ok(tierASchema.includes('"@type":"FAQPage"'));
  const youtubePreset = videos.find((tool) => tool.id === "youtube-export-preset");
  assert.ok(youtubePreset);
  const tierBSchema = JSON.stringify(videoToolSchema(youtubePreset));
  assert.ok(tierBSchema.includes('"@type":"BreadcrumbList"'));
  assert.ok(!tierBSchema.includes('"@type":"FAQPage"'), "FAQPage markup is reserved for selected Tier A pages.");
  const hubSchema = JSON.stringify(videoCategorySchema(VIDEO_CATEGORY_CONTENT.description, videos.filter((tool) => videoDiscoveryPolicy(tool.id).indexable)));
  assert.ok(hubSchema.includes('"@type":"CollectionPage"'));
  assert.ok(hubSchema.includes('"@type":"BreadcrumbList"'));
  assert.ok(hubSchema.includes('"@type":"FAQPage"'));
});

test("platform preset references include source-linked Discord, YouTube SDR/HDR and Twitch examples", () => {
  const discord = VIDEO_PLATFORM_REFERENCE_DATA.find((item) => item.id === "discord");
  const youtube = VIDEO_PLATFORM_REFERENCE_DATA.find((item) => item.id === "youtube");
  const twitch = VIDEO_PLATFORM_REFERENCE_DATA.find((item) => item.id === "twitch");
  assert.deepEqual(discord?.rows, [
    ["Non-Nitro", "20 MB"],
    ["Nitro Basic", "50 MB"],
    ["Nitro", "Up to 1 GB"],
  ]);
  assert.ok(discord?.note.includes("experimenting with upload limits"));
  assert.equal(discord?.sourceUrl, "https://support.discord.com/hc/en-us/articles/25444343291031-File-Attachments-FAQ");
  assert.ok(youtube?.rows.some((row) => row[0] === "1080p" && row[1] === "8 Mbps" && row[2] === "12 Mbps" && row[3] === "10 Mbps" && row[4] === "15 Mbps"));
  assert.ok(youtube?.rows.some((row) => row[0] === "2160p / 4K" && row[1] === "35–45 Mbps" && row[2] === "53–68 Mbps"));
  assert.equal(youtube?.sourceUrl, "https://support.google.com/youtube/answer/1722171");
  assert.ok(twitch?.rows.some((row) => row[0] === "1080p60" && row[1] === "6,000 kbps" && row[2] === "CBR"));
  assert.equal(twitch?.sourceUrl, "https://help.twitch.tv/s/article/broadcasting-guidelines");
});

test("every indexed video page exposes two or three workflow-adjacent video links", () => {
  const videoTools = getToolsByCategory("video");
  const indexed = videoTools.filter((tool) => videoDiscoveryPolicy(tool.id).indexable);
  for (const tool of indexed) {
    const related = videoRelatedToolIds(tool.id);
    assert.ok(related.length >= 2 && related.length <= 3, tool.id + " must expose two or three related workflow links.");
    for (const id of related) {
      const peer = videoTools.find((candidate) => candidate.id === id);
      assert.ok(peer && videoDiscoveryPolicy(peer.id).indexable, tool.id + " has an invalid or non-indexed cross-link: " + id);
    }
  }
  const source = readFileSync(new URL("../src/components/tools/tool-shell.tsx", import.meta.url), "utf8");
  assert.ok(source.includes("videoRelatedToolIds(tool.id)"), "The live ToolShell must render the selected Video cross-links.");
});

test("Video hub keeps its SEO metadata while using the shared category-card presentation", () => {
  const videoTools = getToolsByCategory("video");
  const route = readFileSync(new URL("../src/routes/tools/$category/index.tsx", import.meta.url), "utf8");
  const toolCard = readFileSync(new URL("../src/components/tools/tool-card.tsx", import.meta.url), "utf8");
  assert.equal(VIDEO_PLATFORM_PRESETS.length, 10);
  for (const preset of VIDEO_PLATFORM_PRESETS) {
    const tool = videoTools.find((candidate) => candidate.slug === preset.slug || candidate.id === preset.slug);
    assert.ok(tool, preset.name + " must remain in the SEO/discovery source data.");
  }
  assert.ok(route.includes("VIDEO_CATEGORY_CONTENT.description"), "Video SEO metadata must remain in the route head.");
  assert.doesNotMatch(route, /VideoCategoryDiscovery|VIDEO_CATEGORY_VISIBLE_DESCRIPTION/);
  assert.match(route, /<ToolCard key={tool\.id} tool={tool} \/>/);
  assert.ok(route.includes("meta?.name ?? category"), "Video must use its normal category name.");
  assert.ok(route.includes('meta?.description ?? "Tools in this category."'), "Video must use the shared category description.");
  assert.ok(route.includes("meta?.blurb"), "Video must show the shared category blurb.");
  assert.ok(toolCard.includes("group flex flex-col rounded-xl bg-surface p-4"), "Video cards must inherit the common ToolCard surface.");
  assert.ok(toolCard.includes('<ToolAppIcon tool={tool} className="size-9" />'));
  assert.ok(toolCard.includes("offlineAwareToolDescription(tool)"));
});

test("all eight PDF media/runtime diagnostics hide the video upload control", () => {
  const engine = readFileSync(new URL("../src/components/engines/video-engine.tsx", import.meta.url), "utf8");
  const start = engine.indexOf("const usesVideoFile =");
  const end = engine.indexOf(";", start);
  assert.ok(start >= 0 && end > start, "The VideoEngine file-input policy must exist.");
  const policy = engine.slice(start, end);
  for (const id of [
    "media-capability-checker",
    "media-runtime-inspector",
    "ffmpeg-runtime-checker",
    "media-backend-checker",
    "webcodecs-video-checker",
    "mediarecorder-support-checker",
    "video-codec-support-checker",
    "media-worker-support-checker",
  ]) {
    assert.ok(policy.includes('"' + id + '"'), id + " must not request a video upload.");
  }
});

test("browser diagnostic tools require no uploaded media in their guide or FAQ copy", () => {
  const checker = getToolsByCategory("video").find((tool) => tool.id === "mediarecorder-support-checker");
  assert.ok(checker);
  assert.match(videoToolFaqs(checker)[1].answer, /No video or audio file is required/);
  assert.ok(videoToolGuideSteps(checker)[0].includes("No video or audio file is required"));
  const backendChecker = getToolsByCategory("video").find((tool) => tool.id === "media-backend-checker");
  assert.ok(backendChecker);
  assert.match(videoToolFaqs(backendChecker)[0].answer, /does not upload a video/i);
  assert.match(videoToolFaqs(backendChecker)[0].answer, /processor readiness/);
});

test("Video Compressor exposes the generated browser WebM as a downloadable file", () => {
  const engine = readFileSync(new URL("../src/components/engines/video-engine.tsx", import.meta.url), "utf8");
  const start = engine.indexOf('} else if (op === "video-compressor") {');
  const end = engine.indexOf('} else if (op === "video-merger") {', start + 1);
  assert.ok(start >= 0 && end > start, "Video Compressor branch must exist.");
  assert.ok(engine.slice(start, end).includes("downloadBlob(blob,"), "The compressed WebM result must be offered as a download.");
});

test("Video guides describe the real editing and subtitle controls", () => {
  const tools = getToolsByCategory("video");
  const byId = (id) => tools.find((tool) => tool.id === id);
  const trimmer = byId("video-trimmer");
  const crop = byId("video-crop");
  const subtitle = byId("video-to-subtitles");
  assert.ok(trimmer && crop && subtitle);
  assert.ok(videoToolGuideSteps(trimmer).some((step) => step.includes("start and end positions")));
  assert.ok(videoToolGuideSteps(crop).some((step) => step.includes("X and Y offsets")));
  assert.ok(videoToolGuideSteps(subtitle).some((step) => step.includes("SRT file")));
});

test("Video SEO copy stays in metadata while Video tools use shared detail sections", () => {
  const tools = getToolsByCategory("video");
  const transcription = tools.find((tool) => tool.id === "video-to-text");
  const compressor = tools.find((tool) => tool.id === "video-compressor");
  assert.ok(transcription && compressor);
  assert.ok(videoToolGuideSteps(transcription).some((step) => step.includes("Whisper Base")));
  assert.ok(videoToolFaqs(transcription).some((faq) => faq.answer.includes("multilingual Whisper Base Q5_1 model")));
  assert.ok(videoToolGuideSteps(compressor).some((step) => step.includes("bitrate automatically")));
  const seoSource = readFileSync(new URL("../src/lib/video-discovery.ts", import.meta.url), "utf8");
  const page = readFileSync(new URL("../src/components/tools/video-category-discovery.tsx", import.meta.url), "utf8");
  const toolRoute = readFileSync(new URL("../src/routes/tools/$category/$slug.tsx", import.meta.url), "utf8");
  const shell = readFileSync(new URL("../src/components/tools/tool-shell.tsx", import.meta.url), "utf8");
  assert.ok(seoSource.includes("multilingual Whisper Base Q5_1 model"), "The source SEO description must be retained.");
  assert.ok(seoSource.includes("one-time model download requires an internet connection"), "The source FAQ answer must be retained.");
  assert.doesNotMatch(page, /videoToolDirectAnswer|videoToolGuideSteps|videoToolFaqs|Processing and privacy|Video tools: common questions|How to use/);
  assert.doesNotMatch(toolRoute, /VideoToolDiscovery/);
  assert.doesNotMatch(shell, /tool\.category !== "video"/, "Video pages must not hide the standard tool description section.");
  assert.match(shell, /aria-labelledby="tool-guide-heading"/, "Video pages must render the shared tool description section.");
  assert.match(shell, /href=\{toolDocumentationPath\(tool\)\}/, "Video pages must expose the shared full-guide link.");
  assert.match(shell, /const curated = videoRelatedToolIds\(tool\.id\)/, "Reviewed Video cross-links must remain first in recommendations.");
  assert.match(shell, /const shared = getRelatedTools\(tool, Number\.MAX_SAFE_INTEGER\)/, "Video recommendations must also include the shared related-tools system.");
  assert.doesNotMatch(shell, /tool\.category !== "celebrations" && tool\.category !== "video"/, "Video related cards must show their descriptions.");
});

test("Video hub uses shared cards and progressive See more for all 138 registered tools", () => {
  const videoTools = getToolsByCategory("video");
  const route = readFileSync(new URL("../src/routes/tools/$category/index.tsx", import.meta.url), "utf8");
  assert.equal(videoTools.length, 138);
  assert.ok(route.includes("visibleLegacyTools = legacyTools.slice(0, visibleCount)"));
  assert.ok(route.includes("<ToolCard key={tool.id} tool={tool} />"));
  assert.ok(route.includes("visibleCount < legacyTools.length"));
  assert.ok(route.includes("count + 6"));
  assert.doesNotMatch(route, /VideoCategoryDiscovery|video-tools-search|VIDEO_CATEGORY_VISIBLE_DESCRIPTION/);
});

test("browser diagnostics consolidate into the MediaRecorder support checker as specified by the PDF", () => {
  for (const id of [
    "ffmpeg-runtime-checker",
    "media-backend-checker",
    "media-capability-checker",
    "media-worker-support-checker",
  ]) {
    assert.equal(videoDiscoveryPolicy(id).canonicalPath, "/tools/video/mediarecorder-support-checker", id);
  }
});

test("specific Tier C tools resolve to the exact preset destination in the final PDF matrix", () => {
  assert.equal(videoDiscoveryPolicy("youtube-aspect-ratio-helper").canonicalPath, "/tools/video/youtube-export-preset");
  assert.equal(videoDiscoveryPolicy("twitch-video-size-calculator").canonicalPath, "/tools/video/twitch-export-preset");
  assert.equal(videoDiscoveryPolicy("discord-fps-calculator").canonicalPath, "/tools/video/fps-to-frames");
  assert.equal(videoDiscoveryPolicy("linkedin-subtitle-helper").canonicalPath, "/tools/video/video-to-subtitles");
  assert.equal(videoDiscoveryPolicy("video-frame-preview").canonicalPath, "/tools/video/video-frame-png");
  assert.equal(videoDiscoveryPolicy("video-grain-reducer").canonicalPath, "/tools/video/video-noise-reducer");
});

test("Video platform aliases resolve to the registered platform-presets hub anchor", () => {
  const aliases = [
    "facebook-export-preset",
    "linkedin-export-preset",
    "pinterest-export-preset",
    "snapchat-export-preset",
    "x-export-preset",
    "pinterest-thumbnail-size-helper",
    "snapchat-thumbnail-size-helper",
  ];
  for (const id of aliases) {
    const policy = videoDiscoveryPolicy(id);
    assert.equal(policy.tier, "C", id + " remains consolidated rather than independently indexed.");
    assert.equal(policy.canonicalKind, "hub", id + " should canonicalize to the Video hub.");
    assert.equal(policy.canonicalPath, "/tools/video#platform-presets", id + " should keep its platform directory anchor.");
    assert.equal(resolveInventoryRoutePath(policy.canonicalPath), "category:video",
      id + " must resolve to the registered Video category page after its fragment is normalized.");
  }
  assert.equal(resolveInventoryRoutePath("/tools/not-a-category#anchor"), null);
  assert.equal(resolveInventoryRoutePath("/tools/video/video-to-text"), "video-to-text");
});

test("Tier C variants stay available but carry an explicit canonical/noindex policy", () => {
  const videoTools = getToolsByCategory("video");
  for (const tool of videoTools.filter((item) => videoDiscoveryPolicy(item.id).tier === "C")) {
    const policy = videoDiscoveryPolicy(tool.id);
    assert.equal(policy.indexable, false, tool.id + " must not be an indexed landing page");
    assert.ok(policy.canonicalPath.startsWith("/tools/video"), tool.id + " must resolve within Video discovery");
    assert.ok(policy.reason.length > 12, tool.id + " must document its consolidation reason");
  }
  assert.deepEqual(videoDiscoveryPolicy("video-cropper"), {
    tier: "C",
    indexable: false,
    canonicalPath: "/tools/video/video-crop",
    canonicalKind: "redirect",
    reason: "Duplicate cropper alias; permanently redirect to the canonical crop page",
  });
  assert.equal(videoDiscoveryPolicy("scene-studio").canonicalPath, "/tools/video/scene-studio");
  assert.equal(videoDiscoveryPolicy("scene-studio").indexable, false);
});

test("the global sitemap contains the Video hub and exactly 46 canonical Video tool URLs", () => {
  const artifacts = buildSeoArtifacts();
  const videoTools = artifacts.tools.filter((tool) => tool.category === "video");
  const videoPaths = artifacts.urls.filter((path) => path === "/tools/video" || path.startsWith("/tools/video/"));
  assert.equal(videoTools.length, 46);
  assert.equal(videoPaths.length, 47);
  assert.ok(videoPaths.includes("/tools/video"));
  assert.ok(videoPaths.includes("/tools/video/video-to-text"));
  assert.ok(videoPaths.includes("/tools/video/video-compressor"));
  assert.ok(!videoPaths.includes("/tools/video/video-cropper"));
  assert.ok(!videoPaths.includes("/tools/video/scene-studio"));
  assert.ok(!artifacts.sitemap.includes("/tools/video/video-cropper"));
  assert.ok(!artifacts.sitemap.includes("/tools/video/scene-studio"));
});
