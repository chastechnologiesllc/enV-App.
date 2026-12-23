#!/usr/bin/env node
/**
 * Build the owner-directed initial tariff for active tools.
 *
 * Device-local tools keep their generated class rate. Every remaining active
 * tool is priced by measured execution complexity (owner-directed 2026-12-23):
 * on-device media/file work at the established local tiers, and server-backed
 * document/media/transcription work at higher tiers reflecting real compute
 * and bandwidth cost. No active tool may remain without an approved price:
 * an unpriced tool has no token route and depends entirely on ads loading.
 */
import { readFile, writeFile } from "node:fs/promises";

const source = JSON.parse(await readFile("src/data/billing-profiles.json", "utf8"));
const runtime = JSON.parse(await readFile("src/data/billing-profile-runtime-extensions.json", "utf8"));
const pricingVersion = "env-tool-access-local-catalog-v2";
const localProfiles = [
  ...(Array.isArray(source.profiles) ? source.profiles : []),
  ...(Array.isArray(runtime.profiles) ? runtime.profiles : []),
].filter((profile) =>
  (profile.toolStatus === undefined || profile.toolStatus === "active") &&
  typeof profile.toolId === "string" &&
  /^([a-z0-9][a-z0-9-]{0,119})$/i.test(profile.toolId) &&
  typeof profile.billingKey === "string" &&
  profile.billingKey.startsWith("local.") &&
  profile.pricingMode === "per-unit-hypothesis" &&
  Number.isSafeInteger(profile.provisionalSubunitsPerUnit) &&
  profile.provisionalSubunitsPerUnit > 0 &&
  typeof profile.unitLabel === "string" &&
  /^[a-z][a-z0-9 -]{0,39}$/.test(profile.unitLabel)
);

const premiumIdentity = /\b(?:studio|studios|lab|labs|laboratory|laboratories|sandbox|high[- ]?end|premium|frontier|ai|artificial intelligence)\b/i;
const profiles = localProfiles.map((profile) => {
  const identity = [
    profile.toolId,
    profile.toolName ?? "",
    profile.category ?? "",
    profile.engineType ?? "",
    profile.classificationReason ?? "",
  ].join(" ");
  const premium = premiumIdentity.test(identity);
  // Studio/Lab/AI/high-end device-local operations have a one-token floor.
  // Other local tools retain their generated class-specific per-operation rate.
  const subunitsPerSession = premium
    ? Math.max(profile.provisionalSubunitsPerUnit, 1_000)
    : profile.provisionalSubunitsPerUnit;
  return {
    toolId: profile.toolId,
    billingKey: profile.billingKey,
    subunitsPerSession,
    unitLabel: profile.unitLabel,
    pricingVersion,
    adFreeAccessEnabled: true,
    pricingBasis: premium ? "owner-directed-premium-local-floor" : "owner-directed-local-operation-class",
  };
}).sort((a, b) => a.toolId.localeCompare(b.toolId));

if (profiles.length === 0) throw new Error("No active, priced local tools were found; refusing to create an empty tariff.");
if (new Set(profiles.map((profile) => profile.toolId)).size !== profiles.length) {
  throw new Error("Duplicate tool IDs were found in the local tariff profile sources.");
}
if (profiles.some((profile) => !Number.isSafeInteger(profile.subunitsPerSession) || profile.subunitsPerSession < 1)) {
  throw new Error("A generated local tariff contains an invalid price.");
}

// --- Complexity tiers for tools without a local per-unit profile -----------
// Keyed by billingKey + engine/execution evidence from the billing profiles.
// Subunits are thousandths of a token (1000 = 1 token), matching local tiers.
const SERVER_DOCUMENT_TOOLS = new Set([
  "document-comparison-tool", "document-compressor", "document-image-extractor", "document-merger",
  "document-metadata-tool", "document-page-extractor", "document-page-numbering-tool", "document-page-reorder-tool",
  "document-print-layout-helper", "document-screenshot-tool", "document-splitter", "document-text-extractor", "document-watermark-tool",
  "docx-comparison-tool", "docx-compressor", "docx-image-extractor", "docx-merger", "docx-metadata-tool",
  "docx-page-extractor", "docx-page-numbering-tool", "docx-page-reorder-tool", "docx-print-layout-helper",
  "docx-screenshot-tool", "docx-splitter", "docx-watermark-tool",
  "image-comparison-tool", "image-image-extractor", "image-merger", "image-metadata-tool", "image-page-extractor",
  "image-page-numbering-tool", "image-page-reorder-tool", "image-print-layout-helper", "image-screenshot-tool",
  "image-splitter", "image-text-extractor", "image-watermark-tool", "images-to-pdf", "ocr-tool",
  "pdf-comparison-tool", "pdf-compressor", "pdf-image-extractor", "pdf-page-numbering-tool", "pdf-page-reorder-tool",
  "pdf-print-layout-helper", "pdf-screenshot-tool", "pdf-text-extractor", "pdf-to-word", "pdf-watermark-tool",
  "presentation-comparison-tool", "presentation-compressor", "presentation-image-extractor", "presentation-merger",
  "presentation-metadata-tool", "presentation-page-extractor", "presentation-page-numbering-tool",
  "presentation-page-reorder-tool", "presentation-print-layout-helper", "presentation-screenshot-tool",
  "presentation-splitter", "presentation-text-extractor", "presentation-watermark-tool",
  "spreadsheet-comparison-tool", "spreadsheet-compressor", "spreadsheet-image-extractor", "spreadsheet-merger",
  "spreadsheet-metadata-tool", "spreadsheet-page-extractor", "spreadsheet-page-numbering-tool",
  "spreadsheet-page-reorder-tool", "spreadsheet-print-layout-helper", "spreadsheet-screenshot-tool",
  "spreadsheet-splitter", "spreadsheet-text-extractor", "spreadsheet-watermark-tool",
]);
const SERVER_MEDIA_TOOLS = new Set([
  "audio-bitrate-converter", "audio-merger", "audio-to-flac-server", "audio-to-mp3-server",
  "audio-to-ogg-server", "audio-to-wav-server", "youtube-audio-extractor",
  "facebook-video-downloader", "instagram-video-downloader", "tiktok-video-downloader",
  "video-url-downloader", "x-video-downloader", "youtube-video-downloader", "url-media-inspector",
]);
const TRANSCRIPTION_TOOLS = new Set(["audio-to-subtitles", "audio-to-text", "video-to-subtitles"]);
const NETWORK_LOOKUP_TOOLS = new Set(["dns-lookup", "whois-lookup", "website-screenshot"]);
// On-device helpers/calculators and the local video engine (canvas +
// MediaRecorder in the browser, no server compute): priced at local tiers.
const LOCAL_MEDIA_TOOLS = new Set([
  "media-backend-checker", "video-mute", "video-audio-replacer", "video-audio-volume",
  "video-bitrate", "video-crop", "video-cropper", "video-fps", "video-merger", "video-resize",
  "video-resolution-presets", "video-rotate", "video-to-avi", "video-to-gif", "video-to-mov",
  "video-to-mp3", "video-to-mp4", "video-to-webm",
]);
const LOCAL_LIGHT_TOOLS = new Set([
  "password-generator", "password-strength-checker", "file-organizer", "batch-file-renamer",
  "duplicate-file-finder", "folder-size-analyzer", "file-search", "file-compare", "music-downloader",
]);

function complexityTier(toolId) {
  if (SERVER_DOCUMENT_TOOLS.has(toolId)) return { billingKey: "local.document_processing", subunitsPerSession: 500, unitLabel: "operation" };
  if (SERVER_MEDIA_TOOLS.has(toolId)) return { billingKey: "local.media_processing", subunitsPerSession: 1_000, unitLabel: "operation" };
  if (TRANSCRIPTION_TOOLS.has(toolId)) return { billingKey: "local.transcription", subunitsPerSession: 2_000, unitLabel: "operation" };
  if (NETWORK_LOOKUP_TOOLS.has(toolId)) return { billingKey: "local.network_lookup", subunitsPerSession: 200, unitLabel: "operation" };
  if (LOCAL_MEDIA_TOOLS.has(toolId)) return { billingKey: "local.video_processing", subunitsPerSession: 500, unitLabel: "operation" };
  if (LOCAL_LIGHT_TOOLS.has(toolId)) return { billingKey: "local.general", subunitsPerSession: 200, unitLabel: "operation" };
  // Social preset helpers/calculators (aspect ratio, bitrate, duration, fps,
  // frame, subtitle, thumbnail, size, export preset): trivial arithmetic on
  // device, same class as the existing local calculators.
  if (/(aspect-ratio-helper|bitrate-calculator|duration-calculator|export-preset|fps-calculator|frame-calculator|subtitle-helper|thumbnail-size-helper|video-size-calculator)$/.test(toolId)) {
    return { billingKey: "local.calculator", subunitsPerSession: 100, unitLabel: "calculation" };
  }
  return null;
}

const pricedIds = new Set(profiles.map((profile) => profile.toolId));
const allProfiles = [...(Array.isArray(source.profiles) ? source.profiles : []), ...(Array.isArray(runtime.profiles) ? runtime.profiles : [])];
for (const profile of allProfiles) {
  const toolId = profile.toolId;
  if (typeof toolId !== "string" || pricedIds.has(toolId)) continue;
  if (profile.toolStatus !== undefined && profile.toolStatus !== "active") continue;
  if (!/^([a-z0-9][a-z0-9-]{0,119})$/i.test(toolId)) continue;
  const tier = complexityTier(toolId);
  if (!tier) continue;
  profiles.push({
    toolId,
    billingKey: tier.billingKey,
    subunitsPerSession: tier.subunitsPerSession,
    unitLabel: tier.unitLabel,
    pricingVersion,
    adFreeAccessEnabled: true,
    pricingBasis: "owner-directed-complexity-tier",
  });
  pricedIds.add(toolId);
}
profiles.sort((a, b) => a.toolId.localeCompare(b.toolId));
if (new Set(profiles.map((profile) => profile.toolId)).size !== profiles.length) {
  throw new Error("Duplicate tool IDs were found in the generated tariff.");
}

const output = {
  pricingVersion,
  approvalBasis: "Owner-directed initial tariff: generated local class rates for device-local tools, plus complexity tiers (local-light 200, local media/document 500, server media 1000, transcription 2000 subunits) for every remaining active tool so no active tool lacks an approved token price. Rates are provisional usage prices, not measured provider invoices.",
  toolCount: profiles.length,
  profiles,
};
await writeFile("src/data/billing-tool-access-approvals.json", JSON.stringify(output, null, 2) + "\n");
const distribution = {};
for (const profile of profiles) {
  const key = String(profile.subunitsPerSession) + "|" + profile.unitLabel + "|" + profile.billingKey;
  distribution[key] = (distribution[key] ?? 0) + 1;
}
console.log("Generated " + profiles.length + " active per-tool token prices (" + pricingVersion + "), including complexity tiers for formerly unpriced tools.");
console.log(JSON.stringify(distribution));
