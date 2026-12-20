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
  VIDEO_CATEGORY_CONTENT,
  VIDEO_PLATFORM_REFERENCE_DATA,
} from "../src/lib/video-discovery.ts";
import { buildSeoArtifacts } from "./generate-seo-artifacts.mjs";
import { toolSeoDescription, toolSeoTitle } from "../src/lib/seo-metadata.ts";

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
    const answerWords = videoToolDirectAnswer(tool).trim().split(/\\s+/).length;
    assert.ok(answerWords >= 40 && answerWords <= 70, tool.id + " direct answer must be 40–70 words (received " + answerWords + ").");
    const title = toolSeoTitle(tool, indexed);
    const description = toolSeoDescription(tool, indexed);
    assert.ok(title.length <= 65, tool.id + " SEO title exceeds 65 characters.");
    assert.ok(description.length >= 40 && description.length <= 170, tool.id + " meta description is outside the expected range.");
    assert.ok(!titles.has(title), "Indexed Video tool titles must be unique: " + title);
    titles.add(title);
  }
  const hubWords = VIDEO_CATEGORY_CONTENT.directAnswer.trim().split(/\\s+/).length;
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
  const tierBSchema = JSON.stringify(videoToolSchema(videos.find((tool) => tool.id === "youtube-export-preset")));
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

test("the video hub links only the adjacent Audio, Image and Design categories", () => {
  const component = readFileSync(new URL("../src/components/tools/video-category-discovery.tsx", import.meta.url), "utf8");
  assert.ok(component.includes('href="/tools/audio"'));
  assert.ok(component.includes('href="/tools/image"'));
  assert.ok(component.includes('href="/tools/design"'));
});

test("specific Tier C tools resolve to the exact preset destination in the final PDF matrix", () => {
  assert.equal(videoDiscoveryPolicy("youtube-aspect-ratio-helper").canonicalPath, "/tools/video/youtube-export-preset");
  assert.equal(videoDiscoveryPolicy("twitch-video-size-calculator").canonicalPath, "/tools/video/twitch-export-preset");
  assert.equal(videoDiscoveryPolicy("discord-fps-calculator").canonicalPath, "/tools/video/fps-to-frames");
  assert.equal(videoDiscoveryPolicy("linkedin-subtitle-helper").canonicalPath, "/tools/video/video-to-subtitles");
  assert.equal(videoDiscoveryPolicy("video-frame-preview").canonicalPath, "/tools/video/video-frame-png");
  assert.equal(videoDiscoveryPolicy("video-grain-reducer").canonicalPath, "/tools/video/video-noise-reducer");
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
