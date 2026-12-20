import fs from "node:fs";
import { parseGeneratedCatalog } from "./catalog-reader.mjs";
import { getToolsByCategory } from "../src/lib/registry.ts";
import {
  VIDEO_TIER_A_IDS,
  VIDEO_TIER_B_IDS,
  assertVideoDiscoveryCoverage,
  videoDiscoveryPolicy,
} from "../src/lib/video-discovery.ts";

const root = new URL("../", import.meta.url);
const sourceCatalog = parseGeneratedCatalog(fs.readFileSync(new URL("src/data/catalog.ts", root), "utf8"));
const sourceVideoTools = sourceCatalog.filter((tool) => tool.category === "video");
const tools = getToolsByCategory("video").slice().sort((a, b) => a.id.localeCompare(b.id));
const date = new Date().toISOString().slice(0, 10);
assertVideoDiscoveryCoverage(tools);

const sourceIds = new Set(sourceVideoTools.map((tool) => tool.id));
const runtimeOnly = tools.filter((tool) => !sourceIds.has(tool.id));
const runtimeIds = new Set(tools.map((tool) => tool.id));
const missingRuntime = sourceVideoTools.filter((tool) => !runtimeIds.has(tool.id));
if (missingRuntime.length) throw new Error("Video runtime registry is missing source IDs: " + missingRuntime.map((tool) => tool.id).join(", "));
if (runtimeOnly.length !== 1 || runtimeOnly[0].id !== "scene-studio") {
  throw new Error("Expected Scene Studio to be the single runtime-injected Video record; found " + runtimeOnly.map((tool) => tool.id).join(", "));
}

function location(tool) {
  if (tool.engine?.type === "url-media" || tool.engine?.type === "url-media-info") return "src/components/engines/url-media-engine.tsx + scripts/url-media-processor.mjs";
  if (tool.engine?.type === "video") return "src/components/engines/video-engine.tsx + scripts/media-processor.mjs";
  if (tool.engine?.type === "calculator") return "src/components/engines/calculator-engine.tsx + src/lib/engines/regular-calculators.ts";
  if (tool.id === "video-to-text") return "src/components/engines/local-whisper-video-to-text-engine.tsx + apps/android + apps/ios native Whisper";
  return "custom:" + (tool.engine?.id || "unknown");
}

function status(tool) {
  if (tool.status === "planned") return "PLANNED";
  // Active catalogue state is not evidence of a verified end-to-end output.
  return "PARTIAL";
}

function runtimeLabel(tool) {
  if (tool.engine?.type === "url-media" || tool.engine?.type === "url-media-info") return "enV media service";
  if (tool.id === "video-to-text") return "browser + native device-local";
  if (tool.clientSide && !tool.requiresBackend) return "browser/local";
  if (tool.requiresBackend) return "server processor";
  return "mixed / runtime-dependent";
}

const counts = {};
const tiers = { A: 0, B: 0, C: 0 };
for (const tool of tools) {
  counts[status(tool)] = (counts[status(tool)] || 0) + 1;
  tiers[videoDiscoveryPolicy(tool.id).tier] += 1;
}

let md = "# enV Video Category — 138-Record Implementation and Discovery Audit\n\n";
md += "Audit date: " + date + "\n\n";
md += "This file is generated from the live Web runtime registry, not only the base source catalogue. The source catalogue contains 137 Video rows; Scene Studio is injected by the runtime registry, giving 138 total Video records. No record is removed from the catalogue or hub.\n\n";
md += "## Discovery reconciliation\n\n";
md += "| Record class | Count | Public indexing |\n|---|---:|---|\n";
md += "| Tier A flagship | " + tiers.A + " | Indexed, self-canonical |\n";
md += "| Tier B supporting | " + tiers.B + " | Indexed, self-canonical |\n";
md += "| Tier C consolidated / hub-only | " + tiers.C + " | Noindex,follow with documented canonical or self target |\n";
md += "| Video category hub | 1 | Indexed at /tools/video |\n";
md += "| Total runtime Video records | **" + tools.length + "** | **0 dropped** |\n\n";
md += "Runtime-injected records: " + runtimeOnly.map((tool) => "`" + tool.id + "`").join(", ") + ".\n\n";
md += "The sitemap contract is one Video hub URL plus 46 canonical Tier A/B tool URLs. The duplicate video-cropper alias is an HTTP 301 to video-crop. Scene Studio remains routable but noindex until its capabilities and page copy are audited.\n\n";
md += "## Implementation status\n\n";
md += "| Status | Count |\n|---|---:|\n";
for (const key of ["COMPLETE", "PARTIAL", "BLOCKED", "PLANNED", "UNSUPPORTED"]) md += "| " + key + " | " + (counts[key] || 0) + " |\n";
md += "\nNo individual video feature is marked COMPLETE by this SEO audit. That requires operation-specific, real-output and accessibility acceptance evidence beyond the catalogue and route checks.\n\n";
md += "## Shared implementation surfaces\n\n";
for (const path of [
  "src/lib/video-discovery.ts",
  "src/components/tools/video-category-discovery.tsx",
  "src/routes/tools/$category/index.tsx",
  "src/routes/tools/$category/$slug.tsx",
  "src/lib/seo-metadata.ts",
  "scripts/generate-seo-artifacts.mjs",
  "scripts/check-seo-artifacts.mjs",
  "scripts/check-seo-rendered-routes.mjs",
  "scripts/video-discovery.test.mjs",
  "src/components/engines/video-engine.tsx",
  "scripts/media-processor.mjs",
  "src/components/engines/local-whisper-video-to-text-engine.tsx",
]) md += "- `" + path + "`\n";
md += "\n## All 138 registry records\n\n";
md += "| Tool ID | Name | Tier | Indexing | Canonical target | Execution path | Implementation | Status | Verification gap |\n";
md += "|---|---|---:|---|---|---|---|---|---|\n";
for (const tool of tools) {
  const policy = videoDiscoveryPolicy(tool.id);
  const canonical = policy.canonicalPath.replaceAll("|", "\\|");
  const limitation = policy.tier === "C"
    ? policy.reason
    : tool.engine?.type === "url-media" || tool.engine?.type === "url-media-info"
      ? "Provider-by-provider live acceptance on authorized public fixtures remains required."
      : tool.requiresBackend
        ? "Requires controlled end-to-end media fixtures against the configured processor."
        : "Requires operation-specific real-output and browser/device acceptance coverage.";
  md += "| `" + tool.id + "` | " + tool.name.replace(/\|/g, "/") + " | " + policy.tier + " | "
    + (policy.indexable ? "Index" : "Noindex,follow") + " | `" + canonical + "` | " + runtimeLabel(tool)
    + " | `" + location(tool) + "` | " + status(tool) + " | " + limitation.replace(/\|/g, "/") + " |\n";
}

md += "\n## Processing and privacy notes\n\n";
md += "- Browser-local inspection and capture tools must not be described as proof that every video operation is local.\n";
md += "- FFmpeg-backed editing/conversion workflows send the selected media to the configured enV processing endpoint.\n";
md += "- URL-based media tools rely on the enV media service and remain limited to supported public media the user is authorized to access.\n";
md += "- Video to Text uses the pinned multilingual Whisper Base Q5_1 model locally on web, Android and iOS. The selected video is not uploaded for transcription; initial model installation requires a network connection.\n";
md += "- Scene Studio stays noindex until its real controls, outputs and processing path have been verified against its visible interface.\n\n";
md += "## Release-gate gaps\n\n";
md += "1. Run the full build, typecheck, SEO artifact tests, Video discovery tests and rendered-route audit in CI.\n";
md += "2. Verify the 301 redirect and HTTP 200 access for the hub and all 46 indexed pages on the deployed preview.\n";
md += "3. Run provider-by-provider live checks only with authorized public fixtures; do not bypass authentication, DRM or anti-bot controls.\n";
md += "4. Complete real-device visual, keyboard and assistive-technology checks for the hub and tool interfaces.\n";
md += "5. Verify crawler access and indexing in Search Console/Bing after deployment; robots.txt and sitemap publication do not guarantee indexing.\n";

fs.mkdirSync(new URL("docs/", root), { recursive: true });
fs.writeFileSync(new URL("docs/video-138-tool-audit.md", root), md);
process.stdout.write("Generated 138-record Video audit: Tier A " + tiers.A + ", Tier B " + tiers.B + ", Tier C " + tiers.C + "; no dropped records.\n");
