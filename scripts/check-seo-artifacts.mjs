import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSeoArtifacts, buildSitemapArtifacts } from "./generate-seo-artifacts.mjs";
import { buildIndexNowKeyArtifact, urlsFromXml } from "./indexnow-utils.mjs";
import { SEO_CANONICAL_ORIGIN, SEO_REDIRECT_HOSTS } from "./seo-domain-policy.mjs";
import { getAllTools, getSearchableTools, getToolByPath, getToolsByCategory } from "../src/lib/registry.ts";
import { developerModeForLegacySlug, developerStudioForLegacySlug } from "../src/lib/developer-studios-catalog.ts";
import { businessStudioAnchorSlug } from "../src/lib/business-studios-catalog.ts";
import { toolTaskGuidanceSource } from "../src/lib/tool-documentation.ts";
import { ACCESSIBILITY_STUDIO_CONTENT } from "../src/lib/accessibility-discovery.ts";
import { VIDEO_TIER_A_IDS, VIDEO_TIER_B_IDS, assertVideoDiscoveryCoverage, videoDiscoveryPolicy } from "../src/lib/video-discovery.ts";
import { isIndexableTool, toolSeoDescription, toolGuideSeoDescription, toolSeoTitle, toolGuideSeoTitle, toolSearchIntentTerms, categorySeoTitle, categoryRouteSeoTitle, articleSeoTitle, canonicalToolPath, canonicalToolName, categorySchema, technicalArticleSchema, toolSchema, videoToolSchema, videoCategorySchema, organizationSchema, websiteSchema, boundedToolSeoTitle, createCanonicalSeoToolResolver, webmasterVerificationMeta, DEFAULT_SITE_DESCRIPTION, OFFICIAL_BRAND_DESCRIPTION, OFFICIAL_BRAND_SLOGAN } from "@/lib/seo-metadata";

const nativeInventory = JSON.parse(readFileSync(new URL("../apps/shared/native-engine-inventory.json", import.meta.url), "utf8"));
const toolPathForAccessibility = (tool) => "/tools/accessibility/" + tool.slug;
const result = buildSeoArtifacts();

// The inventory generator and rendered route heads use this indexed resolver.
// Verify canonical identity directly, then exercise the expansion-fingerprint alias path.
const resolveCanonicalSeoTool = createCanonicalSeoToolResolver(result.guideTools);
for (const tool of result.guideTools.slice(0, 40)) {
  assert.equal(
    resolveCanonicalSeoTool(tool)?.id,
    tool.id,
    "Each canonical public guide candidate must resolve to itself: " + tool.id,
  );
}
const expansionCanonicalFixture = {
  ...result.tools[0],
  id: "synthetic-expansion-canonical",
  slug: "synthetic-expansion-canonical",
  name: "Synthetic product relation",
  description: "Calculate a product relation from two input values.",
  category: "calculators",
  status: "active",
  engine: { type: "calculator", formula: "exp-product-synthetic-product-relation" },
};
const expansionAliasFixture = {
  ...expansionCanonicalFixture,
  id: "synthetic-expansion-legacy-alias",
  slug: "synthetic-expansion-legacy-alias",
};
const expansionResolver = createCanonicalSeoToolResolver([expansionCanonicalFixture]);
assert.equal(
  expansionResolver(expansionAliasFixture)?.id,
  expansionCanonicalFixture.id,
  "A generated expansion variant must resolve to its matching canonical formula page.",
);
assert.equal(
  expansionResolver({ ...expansionAliasFixture, description: "A different calculation." }),
  undefined,
  "A different generated description must not be incorrectly consolidated.",
);

// Accessibility Studio routing keeps legacy Design discovery aliases visible while
// retaining one stable runtime/search identity and one canonical Accessibility URL.
const designAccessibilityTools = getToolsByCategory("design").filter((tool) =>
  ["contrast-checker", "wcag-checker", "color-blindness-simulator"].includes(tool.id)
);
assert.deepEqual(
  designAccessibilityTools.map((tool) => tool.id).sort(),
  ["color-blindness-simulator", "contrast-checker", "wcag-checker"],
  "Design must retain its three curated Accessibility links after canonical Studio routing."
);
const legacyContrastTool = designAccessibilityTools.find((tool) => tool.id === "contrast-checker");
assert.ok(legacyContrastTool, "The legacy Contrast Checker card must remain available in Design.");
assert.equal(getToolByPath("design", "contrast-checker")?.category, "accessibility");
assert.equal(getToolByPath("design", "contrast-checker")?.slug, "color-contrast-studio");
assert.equal(canonicalToolPath(legacyContrastTool), "/tools/accessibility/color-contrast-studio");
assert.equal(canonicalToolName(legacyContrastTool), "Color Contrast Studio");
const contrastInventoryRows = result.runtimeInventory.filter((row) => row.id === "contrast-checker");
assert.equal(contrastInventoryRows.length, 1, "Legacy Design routing must not duplicate the runtime tool ID.");
assert.equal(contrastInventoryRows[0].tool.category, "accessibility", "The runtime inventory must retain the canonical Accessibility Studio record.");
assert.equal(contrastInventoryRows[0].tool.slug, "color-contrast-studio");
assert.ok(contrastInventoryRows[0].routes.includes("/tools/design/contrast-checker"));
assert.equal(contrastInventoryRows[0].canonicalTarget, "/tools/accessibility/color-contrast-studio");
assert.equal(buildIndexNowKeyArtifact(""), null, "An unset IndexNow key must not produce a public key file.");
assert.deepEqual(buildIndexNowKeyArtifact("a1b2c3d4-e5f6"), {
  path: "public/a1b2c3d4-e5f6.txt",
  content: "a1b2c3d4-e5f6",
});
assert.throws(() => buildIndexNowKeyArtifact("bad key"), /INDEXNOW_KEY/);
assert.throws(() => buildIndexNowKeyArtifact("x".repeat(129)), /INDEXNOW_KEY/);
if (process.env.VERCEL_ENV === "production" && process.env.INDEXNOW_KEY) {
  assert.equal(result.indexNowKeyFile.path, "public/" + process.env.INDEXNOW_KEY + ".txt");
  assert.equal(result.indexNowKeyFile.content, process.env.INDEXNOW_KEY);
} else {
  assert.equal(result.indexNowKeyFile, null, "The key verification file must not be generated for non-production builds.");
}
const inventoryCell = (value) => String(value ?? "").replace(/\s+/g, " ").replaceAll("|", "\\|").trim();
const seoMetadataSource = readFileSync(new URL("../src/lib/seo-metadata.ts", import.meta.url), "utf8");
const rootRouteSource = readFileSync(new URL("../src/routes/__root.tsx", import.meta.url), "utf8");
const homepageRouteSource = readFileSync(new URL("../src/routes/index.tsx", import.meta.url), "utf8");
const liveSeoSmokeSource = readFileSync(new URL("./check-live-seo.mjs", import.meta.url), "utf8");
const homepageHeadBlock = homepageRouteSource.match(/head:\s*\(\)\s*=>\s*seoPageHead\(\{([\s\S]*?)\n\s*\}\),/);
assert.ok(homepageHeadBlock, "The homepage must declare its own SEO head metadata.");
const homepageSeoTitle = homepageHeadBlock[1].match(/title:\s*"([^"]+)"/)?.[1];
const homepageSeoDescription = homepageHeadBlock[1].match(/description:\s*"([^"]+)"/)?.[1];
const liveSmokeTitle = liveSeoSmokeSource.match(/const EXPECTED_HOMEPAGE_TITLE = "([^"]+)";/)?.[1];
const liveSmokeDescription = liveSeoSmokeSource.match(/const EXPECTED_HOMEPAGE_DESCRIPTION = "([^"]+)";/)?.[1];
assert.ok(homepageSeoTitle && homepageSeoDescription, "The homepage SEO title and description must be explicit.");
assert.equal(liveSmokeTitle, homepageSeoTitle, "The live production SEO smoke test must track the current homepage title.");
assert.equal(liveSmokeDescription, homepageSeoDescription, "The live production SEO smoke test must track the current homepage description.");
assert.ok(!homepageSeoTitle.includes("Online Tools, Productivity & Community") && !homepageSeoDescription.includes("social media content"), "Homepage metadata must not regress to the superseded generic positioning.");
const aboutRouteSource = readFileSync(new URL("../src/routes/about.tsx", import.meta.url), "utf8");
const categoryRouteSource = readFileSync(new URL("../src/routes/tools/$category/index.tsx", import.meta.url), "utf8");
const blogIndexRouteSource = readFileSync(new URL("../src/routes/blog.index.tsx", import.meta.url), "utf8");
const bingVerificationTags = webmasterVerificationMeta().filter((tag) => tag.name === "msvalidate.01");
assert.deepEqual(
  bingVerificationTags,
  [{ name: "msvalidate.01", content: "F9CC14A44C78E51949714A761FF2CEC0" }],
  "The root-document webmaster metadata must include exactly one owner-supplied Bing verification tag."
);
const creatorCategoryLauncherSource = readFileSync(new URL("../src/components/tools/creator-category-launcher.tsx", import.meta.url), "utf8");
const termsRouteSource = readFileSync(new URL("../src/routes/terms.tsx", import.meta.url), "utf8");
const assistantPromptSource = readFileSync(new URL("../src/lib/ai/server/tasks/assistant.ts", import.meta.url), "utf8");
const catalogueGeneratorSource = readFileSync(new URL("./gen-catalog.mjs", import.meta.url), "utf8");
const toolRouteSource = readFileSync(new URL("../src/routes/tools/$category/$slug.tsx", import.meta.url), "utf8");
const guideRouteSource = readFileSync(new URL("../src/routes/blog.$slug.tsx", import.meta.url), "utf8");
const discoverySearchRouteSource = readFileSync(new URL("../src/routes/search.tsx", import.meta.url), "utf8");
const allToolsDirectorySource = readFileSync(new URL("../src/routes/tools/index.tsx", import.meta.url), "utf8");
const sharedSearchBoxSource = readFileSync(new URL("../src/components/tools/search-box.tsx", import.meta.url), "utf8");
assert.ok(discoverySearchRouteSource.includes("searchToolResultsCached"), "Search results must retain the shared ranked-search engine.");
assert.ok(discoverySearchRouteSource.includes("results.matches"), "Search UI must render ranked tool matches.");
assert.ok(discoverySearchRouteSource.includes("results.matchCount === 0"), "Search UI must preserve the empty state when no tools match.");
assert.ok(discoverySearchRouteSource.includes("Math.min(count + PAGE_SIZE, results.matchCount)"), "Search UI must preserve pagination using the structured match count.");
assert.ok(discoverySearchRouteSource.includes("includeReasons: false") && discoverySearchRouteSource.includes("map(({ tool })"), "Search results must skip internal match traces and render clean tool cards.");
assert.ok(!discoverySearchRouteSource.includes("{ tool, explanation }") && !discoverySearchRouteSource.includes("Why " + "tool.name" + " matched"), "Search results must not expose per-tool match explanations.");
assert.ok(sharedSearchBoxSource.includes("suggestTools(searchable, q, 8)"), "The shared search dropdown must use bounded lightweight autocomplete rather than full-catalogue ranking.");
assert.ok(sharedSearchBoxSource.includes("prepareToolSuggestions(searchable)") && sharedSearchBoxSource.includes("suggestionsReady"), "The autocomplete index must be prepared during idle time before typing triggers lookups.");
assert.ok(sharedSearchBoxSource.includes("externallyControlled") && sharedSearchBoxSource.includes("onValueChange?.(next)"), "SearchBox must keep draft typing local unless a caller explicitly chooses controlled input state.");
assert.ok(sharedSearchBoxSource.includes("suggestions.map((tool, index)") && sharedSearchBoxSource.includes('role="combobox"') && sharedSearchBoxSource.includes('role="listbox"') && sharedSearchBoxSource.includes('role="option"'), "The shared autocomplete dropdown must preserve accessible combobox and listbox interaction.");
assert.ok(sharedSearchBoxSource.includes("Search all tools for"), "The shared autocomplete dropdown must offer an explicit full-search action.");
assert.ok(!sharedSearchBoxSource.includes("searchToolResults(") && !sharedSearchBoxSource.includes("searchTools("), "The shared search dropdown must not execute full-catalogue ranking on every keystroke.");
assert.ok(allToolsDirectorySource.includes("searchToolResultsCached(all, query, all.length, { includeReasons: false })"), "The All tools directory must use cached ranking without materializing per-match traces.");
assert.ok(allToolsDirectorySource.includes("value={query}") && allToolsDirectorySource.includes("onEnter={updateQuery}") && !allToolsDirectorySource.includes("onValueChange={setDraft}"), "The All tools search input must keep draft keystrokes local to SearchBox and submit explicitly.");
assert.ok(allToolsDirectorySource.includes("visibleMatches.map(({ tool })") && allToolsDirectorySource.includes("<ToolCard tool={tool}"), "The All tools directory must render clean result cards from ranked matches.");
assert.ok(allToolsDirectorySource.includes("getSearchableTools()"), "The All tools directory must preserve the complete searchable catalogue, including entries carrying production notices.");
assert.doesNotMatch(allToolsDirectorySource, /Filter and sort|SlidersHorizontal|SELECT_CLASS|filter: eligibility|sortMatches\(/, "The All tools directory must not retain the removed filter/sort UI or its state.");
assert.ok(sharedSearchBoxSource.includes("suggestTools(searchable, q, 8)"), "All tools autocomplete must use the normal catalogue so gated World Lab suggestions can display the shared production dialog.");
const renderedAuditWorkflowSource = readFileSync(new URL("../.github/workflows/accessibility-phase8.yml", import.meta.url), "utf8");
const seoHeadSource = seoMetadataSource.slice(seoMetadataSource.indexOf("export function seoPageHead"), seoMetadataSource.indexOf("export function organizationSchema"));
assert.ok(rootRouteSource.includes("...webmasterVerificationMeta()"), "Search Console verification must be emitted once from the root document.");
assert.ok(rootRouteSource.includes('name: "env-build-sha", content: __ENV_BUILD_SHA__'), "Every route must expose the source revision used to build it.");
assert.doesNotMatch(seoHeadSource, /env-build-sha/, "The build revision marker must be emitted once by the root document.");
assert.ok(homepageRouteSource.includes('title: "enV"'), "Homepage title must be the app name only.");
assert.ok(homepageRouteSource.includes("description: " + JSON.stringify(DEFAULT_SITE_DESCRIPTION)), "Homepage meta description must use the official enV description.");
assert.ok(rootRouteSource.includes("DEFAULT_SITE_DESCRIPTION") && rootRouteSource.includes("content: DEFAULT_SITE_DESCRIPTION"), "The root document must use the same accurate enV platform description instead of stale generic fallback copy.");
assert.equal(DEFAULT_SITE_DESCRIPTION, "enV is a marketplace of workspaces and tools for any kind of work — development, design, audio, video, files, data, and more—available on web, Android, and iOS.", "The root metadata fallback must use the official enV meta description.");
assert.ok(aboutRouteSource.includes('title: "About enV | Workspaces and Online Tools"'), "About enV title must stay descriptive without expanding the app name.");
assert.ok(aboutRouteSource.includes(OFFICIAL_BRAND_SLOGAN), "The About page must use the official enV slogan.");
assert.ok(aboutRouteSource.includes(OFFICIAL_BRAND_DESCRIPTION), "The About page must use the approved enV definition.");
const homepageLogoIndex = homepageRouteSource.indexOf('<Logo size="hero" />');
const homepageSearchIndex = homepageRouteSource.indexOf("<SearchBox", homepageLogoIndex);
assert.ok(homepageLogoIndex >= 0 && homepageSearchIndex > homepageLogoIndex, "Homepage must keep its brand logo immediately before the tool search area.");
const homepageHeroSource = homepageRouteSource.slice(homepageLogoIndex, homepageSearchIndex);
assert.ok(homepageHeroSource.includes('<h1 className="sr-only">enV</h1>'), "The homepage must retain an accessible brand heading without displaying a tagline.");
assert.doesNotMatch(homepageHeroSource, /enV — One Platform for Tools of Every Scale/, "The platform tagline must not be rendered in the homepage hero.");
const renderedRouteAuditSource = readFileSync(new URL("./check-seo-rendered-routes.mjs", import.meta.url), "utf8");
assert.ok(renderedRouteAuditSource.includes("homepageH1IsHidden"), "The rendered homepage audit must check that the primary heading is visible.");
assert.ok(renderedRouteAuditSource.includes("screen-reader-only brand heading"), "The rendered homepage audit must preserve an accessible brand heading without visible tagline copy.");
assert.doesNotMatch(homepageHeroSource, /<p\b/, "The visible introductory paragraph must not appear between the homepage logo and search bar.");
assert.doesNotMatch(homepageHeroSource, /<nav[^>]*aria-label="Explore enV"/, "The homepage hero discovery links must not be rendered.");
for (const label of ["Browse enV tools", "enV social media tools", "enV community"]) {
  assert.doesNotMatch(homepageHeroSource, new RegExp(label), "The removed homepage hero link must stay out of the logo-to-search area: " + label);
}
const websiteGraph = websiteSchema()["@graph"];
const websiteNode = websiteGraph.find((node) => node["@type"] === "WebSite");
const organizationNode = websiteGraph.find((node) => node["@type"] === "Organization");
const brandNode = websiteGraph.find((node) => node["@type"] === "Brand");
assert.equal(websiteNode?.name, "enV", "The canonical site name must remain enV.");
assert.equal(websiteNode?.alternateName, undefined, "The WebSite entity must not publish unrelated app-name aliases.");
assert.equal(brandNode?.logo, "https://envtools.store/env-brand-mark-transparent.webp", "The enV Brand entity must identify the official enV mark rather than the parent company's logo.");
assert.equal(brandNode?.slogan, OFFICIAL_BRAND_SLOGAN, "The Brand entity must expose the official enV slogan.");
assert.equal(brandNode?.description, OFFICIAL_BRAND_DESCRIPTION, "The Brand entity must use the official enV definition.");
assert.equal(websiteNode?.description, OFFICIAL_BRAND_DESCRIPTION, "The WebSite entity must use the official enV definition.");
assert.match(String(brandNode?.disambiguatingDescription ?? ""), /marketplace of workspaces and online tools at envtools\.store/i, "The Brand entity must identify the enV marketplace accurately.");
assert.ok(websiteNode?.["@id"] && websiteNode.publisher?.["@id"] === organizationNode?.["@id"], "WebSite must reference the stable publisher Organization entity.");
assert.ok(websiteNode?.about?.["@id"] === brandNode?.["@id"] && brandNode?.name === "enV", "WebSite must reference the separate canonical enV Brand entity.");
assert.equal(organizationNode?.brand?.["@id"], brandNode?.["@id"], "Parent Organization must link to the enV Brand entity rather than duplicate it.");
assert.ok(categoryRouteSource.includes("title: categoryRouteSeoTitle(meta.id, meta.name)"), "The Social Media category must use the shared route-title rule.");
assert.equal(categoryRouteSeoTitle("social", "Social media"), "Social media tools | enV", "The Social Media category keeps its task-specific search title.");
assert.equal(categoryRouteSeoTitle("business", "Business"), "Business | enV", "Other categories retain their canonical names.");
assert.ok(categoryRouteSource.includes("Use enV social media tools to prepare images, captions, bios, hashtags and profile or post content for supported platforms."), "The Social Media category must describe its actual content-preparation workflows.");
assert.ok(categoryRouteSource.includes('id="developer-legacy-route-index"') && categoryRouteSource.includes("legacyTools.map((tool) => (") && categoryRouteSource.includes("toolDocumentationPath(tool)"), "The Developer category must expose crawlable links to all individual utility routes and guides.");
assert.ok(rootRouteSource.includes('name: "application-name", content: APP_NAME'), "The root document must expose the canonical enV application name.");
const searchableLegacyDeveloperTools = getSearchableTools().filter((tool) =>
  tool.category === "developer" && !tool.tags.includes("developer-studio")
);
const publicLegacyDeveloperTools = searchableLegacyDeveloperTools.filter(isIndexableTool);
assert.equal(searchableLegacyDeveloperTools.length, 475, "All 475 legacy Developer utilities must remain searchable.");
assert.equal(new Set(searchableLegacyDeveloperTools.map((tool) => tool.id)).size, 475, "Legacy Developer search entries must have unique stable IDs.");
assert.equal(publicLegacyDeveloperTools.length, 475, "All 475 active, indexable legacy Developer utilities must remain in the searchable catalogue.");
assert.equal(new Set(publicLegacyDeveloperTools.map((tool) => tool.id)).size, 475, "Public legacy Developer utility IDs must remain unique and stable.");
for (const legacyTool of publicLegacyDeveloperTools) {
  const routeTool = getToolByPath("developer", legacyTool.slug);
  assert.equal(routeTool?.id, legacyTool.id, "Legacy Developer directory link must resolve to the matching registered tool: " + legacyTool.id);
  const studio = developerStudioForLegacySlug(legacyTool.slug);
  const mode = developerModeForLegacySlug(studio, legacyTool.slug);
  assert.ok(studio.modes.some((candidate) => candidate.key === mode), "Legacy Developer route must resolve to a supported Studio mode: " + legacyTool.id);
}
const publicLegacyDeveloperGuides = result.guideTools.filter((tool) =>
  tool.category === "developer" && !tool.tags.includes("developer-studio")
);
assert.equal(publicLegacyDeveloperGuides.length, 475, "All 475 legacy Developer guides must remain available.");
assert.ok(categoryRouteSource.includes('const legacyTools = category === "developer" ? tools.filter((tool) => !tool.tags.includes("developer-studio")) : tools;'), "Legacy Developer utilities must remain in the standard category tool list.");
assert.ok(categoryRouteSource.includes("visibleLegacyTools.map((tool) => <ToolCard") && categoryRouteSource.includes("visibleCount < legacyTools.length") && categoryRouteSource.includes("See more tools"), "Developer utilities must use the existing paginated tool cards, not a separate Browse all directory.");
assert.ok(blogIndexRouteSource.includes("const tools = getSearchableTools();") && blogIndexRouteSource.includes('params={{ slug: "tool-" + tool.id }}') && blogIndexRouteSource.includes("Load more guides"), "The Blogs & Guides index must retain searchable, paginated links to individual tool guides.");
assert.doesNotMatch(categoryRouteSource, /Browse all|DEVELOPER_LEGACY_TOOLS|DEVELOPER_GUIDE_TOOLS/, "Category pages must not add duplicate Browse all panels.");
assert.doesNotMatch(creatorCategoryLauncherSource, /Browse all creator tool pages and guides/, "The Creator category must not add a duplicate Browse all panel.");
assert.doesNotMatch(blogIndexRouteSource, /Browse all product articles/, "The Blogs & Guides index must not add a duplicate Browse all articles panel.");
assert.doesNotMatch(guideRouteSource, /All documentation/, "Individual guides must rely on their existing Blogs & Guides breadcrumb instead of a duplicate all-documentation button.");
assert.doesNotMatch(termsRouteSource, /the enV toolkit/i, "Terms structured data must use the canonical enV product name.");
assert.doesNotMatch(assistantPromptSource, /inside enV Toolkit/i, "The AI Agent must identify itself as part of enV without expanding the platform name.");
assert.doesNotMatch(catalogueGeneratorSource, /utility for the enV toolkit/i, "Catalogue generation must not seed expanded product-name filler.");
assert.doesNotMatch(seoHeadSource, /webmasterVerificationMeta\(\)/, "Child routes must not duplicate root verification tags.");
assert.match(toolRouteSource, /toolSeoTitle\(tool, CANONICAL_SEO_TOOL_PAGES\)/, "Canonical tool route titles must use the full peer collection.");
assert.match(toolRouteSource, /CANONICAL_SEO_TOOL_PAGES\s*=\s*canonicalSeoTools\([\s\S]*?\.filter\(\(tool\)\s*=>\s*tool\.category\s*!==\s*"developer"\s*\|\|\s*tool\.tags\.includes\("developer-studio"\)\)/, "Tool-route title peers must match the canonical public-tool inventory, excluding legacy Developer aliases.");
assert.match(guideRouteSource, /toolGuideSeoTitle\(loaderData\.tool, CANONICAL_SEO_GUIDES\)/, "Canonical guide route titles must use the full guide peer collection.");
const toolDocumentationSource = readFileSync(new URL("../src/lib/tool-documentation.ts", import.meta.url), "utf8");
assert.doesNotMatch(toolDocumentationSource, /catalogue lists these related search terms for discovery/, "Raw keyword lists must not be rendered as guide copy.");
const vercelConfig = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
const canonicalRedirectHosts = new Set(
  (vercelConfig.redirects ?? []).flatMap((redirect) =>
    (redirect.has ?? []).filter((condition) => condition.type === "host").map((condition) => condition.value)
  )
);
assert.deepEqual(
  [...canonicalRedirectHosts].sort(),
  [...SEO_REDIRECT_HOSTS].sort(),
  "Vercel host redirects must match the explicit canonical-domain redirect policy."
);
assert.equal(SEO_CANONICAL_ORIGIN, "https://envtools.store", "The .store apex is the only canonical SEO origin.");
assert.ok(seoMetadataSource.includes('export const SITE_ORIGIN = "https://envtools.store";'), "SEO metadata must use the .store canonical origin.");
for (const redirect of (vercelConfig.redirects ?? []).filter((item) => (item.has ?? []).some((condition) => condition.type === "host"))) {
  assert.equal(redirect.source, "/:path*", "Canonical host redirects must preserve every requested path.");
  assert.equal(redirect.destination, SEO_CANONICAL_ORIGIN + "/:path*", "Canonical host redirects must target the .store apex.");
  assert.equal(redirect.permanent, true, "Canonical host redirects must be permanent.");
}
const liveSeoCheckerSource = readFileSync(new URL("./check-live-seo.mjs", import.meta.url), "utf8");
const zipBrowserAuditSource = readFileSync(new URL("./audit-zip-any-file-browser.mjs", import.meta.url), "utf8");
assert.ok(
  liveSeoCheckerSource.includes('assert(!html.includes("Private and on-device")'),
  "The live ZIP route smoke must not require a privacy label that the Web tool intentionally does not repeat inside its controls."
);
assert.ok(
  zipBrowserAuditSource.includes('getByText("Private and on-device", { exact: true }).count(), 0'),
  "The ZIP browser audit remains the source of truth for the Web privacy-disclosure presentation contract."
);
const seoSetupRunbookSource = readFileSync(new URL("../audit/seo-search-console-setup.md", import.meta.url), "utf8");
for (const source of [JSON.stringify(vercelConfig), liveSeoCheckerSource, seoSetupRunbookSource]) {
  assert.ok(!source.includes("envtools.site"), "Retired .site domains must not remain in SEO deployment policy.");
  assert.ok(!source.includes("en-v.vercel.app"), "Retired Vercel alias must not remain in SEO deployment policy.");
}

assert.ok(result.urls.includes("/"));
assert.ok(result.urls.includes("/tools"));
assert.ok(result.urls.includes("/about"));
assert.ok(result.urls.includes("/pricing"));
assert.ok(result.urls.includes("/blog"));
const breakEvenGuide = result.guideTools.find((tool) => tool.id === "break-even-calculator");
assert.ok(breakEvenGuide, "The Break-Even task guide must remain indexable.");
assert.ok(!result.tools.some((tool) => tool.id === "break-even-calculator"), "The legacy Break-Even redirect must not be published as a separate canonical tool page.");
assert.ok(result.urls.includes("/blog/tool-break-even-calculator"), "The Break-Even usage guide must remain in the public route manifest.");
assert.ok(!result.urls.includes("/tools/calculators/break-even-calculator"), "The client-side Break-Even compatibility redirect must not enter the sitemap.");
assert.equal(canonicalToolPath(breakEvenGuide), "/tools/business/finance-studio", "Break-Even guide schema and inventory must point to Finance Metrics Studio.");
assert.equal(canonicalToolName(breakEvenGuide), "Finance Metrics Studio", "Break-Even guide must identify its canonical Studio destination.");
assert.equal(businessStudioAnchorSlug("finance-studio"), "break-even-estimator", "Finance Metrics Studio must resolve through its registered Business anchor tool.");
assert.equal(getToolByPath("business", businessStudioAnchorSlug("finance-studio"))?.id, "break-even-estimator", "The canonical Finance Studio route must resolve to its actual registered anchor tool.");
assert.match(toolRouteSource, /category === "business" && anchorSlug[\s\S]*?\/tools\/business\/" \+ slug/, "A dynamic Business Studio URL must remain canonical after resolving its anchor tool.");
assert.match(toolRouteSource, /slug === "break-even-calculator"[\s\S]*?noindex,follow[\s\S]*?canonicalToolPath\(matchedTool\)/, "The legacy Break-Even URL must be noindex and canonicalize to Finance Metrics Studio.");
for (const path of [
  "/contact", "/help", "/privacy", "/terms", "/disclaimer",
  "/responsible-use", "/platform/android", "/platform/ios", "/token-guide"
]) assert.ok(result.urls.includes(path), "Missing public informational route " + path);
const socialCardSource = readFileSync(new URL("../src/lib/seo-social-cards.ts", import.meta.url), "utf8");
const socialCardGeneratorSource = readFileSync(new URL("./social-card-images.mjs", import.meta.url), "utf8");
assert.ok(socialCardSource.includes("toolsIndexSocialCard"), "Tools index must have a distinct social card selector.");
assert.ok(socialCardSource.includes("articleSocialCard"), "Product articles must have route-specific social card selectors.");
assert.ok(socialCardSource.includes("blogIndexSocialCard"), "Blogs & Guides index must have a dedicated social card selector.");
assert.ok(socialCardGeneratorSource.includes("public/og/cards/tools-index.png"), "Tools index social image must be generated.");
assert.ok(socialCardGeneratorSource.includes("public/og/cards/articles/"), "Article social images must be generated.");
assert.ok(socialCardGeneratorSource.includes("public/og/cards/blog-index.png"), "Blogs & Guides index social image must be generated.");
assert.ok(result.socialCards.length > result.categories.length, "Social-card artifacts must include homepage, tools index and representative routes in addition to category cards.");
for (const card of result.socialCards) {
  assert.equal(card.content.readUInt32BE(16), 1200, "Social card width must be 1200px: " + card.path);
  assert.equal(card.content.readUInt32BE(20), 630, "Social card height must be 630px: " + card.path);
  assert.equal(card.content.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", "Social card must be a valid PNG: " + card.path);
  assert.ok(card.url.startsWith("https://envtools.store/og/cards/"), "Social image URL must use the canonical host: " + card.path);
  assert.ok(card.alt && card.alt.length > 12, "Social card must have descriptive alternative text: " + card.path);
}
assert.equal(result.runtimeInventory.length, new Set(result.runtimeInventory.map((row) => row.id)).size, "Full runtime reconciliation must contain one row per stable tool ID.");
assert.ok(result.inventory.includes("Android native coverage manifest lists " + nativeInventory.androidToolIds.length + " unique tool IDs; iOS lists " + nativeInventory.iosToolIds.length + " unique tool IDs."), "Native coverage manifest totals must be included in the reconciled report.");
assert.deepEqual([...nativeInventory.androidToolIds].sort(), [...nativeInventory.iosToolIds].sort(), "Android and iOS native coverage manifests must list the same stable tool IDs.");
assert.match(result.inventory, /Android native manifest \| iOS native manifest/);
assert.match(result.inventory, /base catalogue fingerprint/);
const birthdayPageTool = result.tools.find((tool) => tool.id === "birthday-page-generator");
assert.ok(birthdayPageTool, "The source-verified Celebration Page Generator must be an indexable canonical Web tool.");
assert.ok(result.urls.includes("/tools/celebrations/birthday-page-generator"), "The Celebration Page Generator must be present in the sitemap URL inventory.");
assert.ok(result.urls.includes("/blog/tool-birthday-page-generator"), "The Celebration Page Generator usage guide must be present in the sitemap URL inventory.");
assert.ok(result.urls.includes("/tools/creators") && result.urls.includes("/tools/celebrations"), "Creator and Celebration category pages must remain discoverable.");
assert.ok(result.tools.length > 0);
assert.ok(result.guideTools.length >= result.tools.length);
assert.ok(result.eligibleToolCount > result.guideTools.length, "Duplicate generated equations must be consolidated from SEO discovery while remaining in the app catalog.");
assert.ok(result.categories.length > 0);
assert.ok(result.articles.length > 0);
assert.ok(!result.guideTools.some((tool) => tool.engine.type === "calculator" && /^exp-product-general-product-relation-\d+-[abc]$/.test(tool.engine.formula ?? "")), "Generic Input A/Input B equations must not be indexed.");
const expansionFingerprints = result.guideTools
  .filter((tool) => tool.engine.type === "calculator" && /^exp-(product|sum|ratio)-/.test(tool.engine.formula ?? ""))
  .map((tool) => [tool.category, tool.name.trim().toLocaleLowerCase(), tool.description.trim().toLocaleLowerCase()].join("|"));
assert.equal(new Set(expansionFingerprints).size, expansionFingerprints.length, "Generated equation search pages must be unique by equation and description.");
const organization = organizationSchema();
const website = websiteSchema();
const linkedEntityGraph = website["@graph"];
const brandEntity = linkedEntityGraph.find((entity) => entity["@type"] === "Brand");
const websiteEntity = linkedEntityGraph.find((entity) => entity["@type"] === "WebSite");
assert.equal(organization.name, "chAs Technologies LLC");
assert.equal(organization.legalName, "chAs Technologies LLC");
assert.ok(organization.description.includes("enV"));
assert.equal(brandEntity?.name, "enV");
assert.equal(organization.brand?.["@id"], brandEntity?.["@id"], "Organization must reference the canonical Brand entity by @id.");
assert.equal(brandEntity?.alternateName, undefined, "Search aliases belong on the WebSite entity, not the Brand entity.");
assert.ok(organization.sameAs.includes("https://x.com/chAstechllc"));
assert.ok(brandEntity?.sameAs.includes("https://x.com/envtoolz"));
assert.equal(websiteEntity?.alternateName, undefined, "The canonical WebSite schema must not publish unapproved alternate names.");
const serializedWebsite = JSON.stringify(website);
assert.ok(serializedWebsite.includes('"name":"enV"'));
assert.doesNotMatch(serializedWebsite, /enV Digital Toolkit|enV Browser Toolkit|enV by chAs Technologies LLC/);

const longTargetX = boundedToolSeoTitle("Advanced Matrix Formula Calculator — Solve for Determinant", " Online | enV");
const longTargetY = boundedToolSeoTitle("Advanced Matrix Formula Calculator — Solve for Inverse", " Online | enV");
const guideTargetX = boundedToolSeoTitle("Advanced Matrix Formula Calculator — Solve for Determinant", " documentation | enV");
const guideTargetY = boundedToolSeoTitle("Advanced Matrix Formula Calculator — Solve for Inverse", " documentation | enV");
assert.notEqual(longTargetX, longTargetY, "Long formula tool titles must preserve distinct solve-for targets.");
assert.notEqual(guideTargetX, guideTargetY, "Long formula guide titles must preserve distinct solve-for targets.");
for (const title of [longTargetX, longTargetY, guideTargetX, guideTargetY]) {
  assert.ok(title.length <= 65, "Semantic tool and guide titles must stay within the title limit.");
  assert.match(title, /Solve for (Determinant|Inverse)/, "Semantic solve-for context must survive title shortening.");
}
const publicToolTitles = result.tools.map((tool) => toolSeoTitle(tool, result.tools));
const publicToolPaths = result.tools.map(canonicalToolPath);
const publicGuideTitles = result.guideTools.map((tool) => toolGuideSeoTitle(tool, result.guideTools));
const publicToolDescriptions = result.tools.map((tool) => toolSeoDescription(tool, result.tools));

// Collision positions must remain identical when the same immutable peer list
// arrives in a different order; this protects deterministic SEO output while the
// generator uses cached per-list indexes instead of rescanning every peer per page.
function firstCollisionGroup(tools, keyFor) {
  const groups = new Map();
  for (const tool of tools) {
    const key = keyFor(tool);
    const group = groups.get(key);
    if (group) group.push(tool);
    else groups.set(key, [tool]);
  }
  return [...groups.values()].find((group) => group.length > 1) ?? [];
}
const toolTitleCollisionGroup = firstCollisionGroup(
  result.tools,
  (tool) => boundedToolSeoTitle(tool.name, " Online | enV"),
);
if (toolTitleCollisionGroup.length > 1) {
  const reorderedPeers = [...toolTitleCollisionGroup].reverse();
  for (const tool of toolTitleCollisionGroup) {
    assert.equal(
      toolSeoTitle(tool, reorderedPeers),
      toolSeoTitle(tool, toolTitleCollisionGroup),
      "Tool title collision positions must not depend on peer input order.",
    );
  }
}
const guideTitleCollisionGroup = firstCollisionGroup(
  result.guideTools,
  (tool) => boundedToolSeoTitle(
    tool.name,
    /[—–-]\s*Solve for\s+/i.test(tool.name) ? " guide | enV" : " documentation | enV",
  ),
);
if (guideTitleCollisionGroup.length > 1) {
  const reorderedPeers = [...guideTitleCollisionGroup].reverse();
  for (const tool of guideTitleCollisionGroup) {
    assert.equal(
      toolGuideSeoTitle(tool, reorderedPeers),
      toolGuideSeoTitle(tool, guideTitleCollisionGroup),
      "Guide title collision positions must not depend on peer input order.",
    );
  }
}
const toolDescriptionCollisionGroup = firstCollisionGroup(
  result.tools,
  (tool) => toolSeoDescription(tool, [tool]),
);
if (toolDescriptionCollisionGroup.length > 1) {
  const reorderedPeers = [...toolDescriptionCollisionGroup].reverse();
  for (const tool of toolDescriptionCollisionGroup) {
    assert.equal(
      toolSeoDescription(tool, reorderedPeers),
      toolSeoDescription(tool, toolDescriptionCollisionGroup),
      "Tool description collision output must not depend on peer input order.",
    );
  }
}
const guideDescriptionCollisionGroup = firstCollisionGroup(
  result.guideTools,
  (tool) => toolGuideSeoDescription(tool, [tool]),
);
const longIdTemplate = result.tools.find((tool) => tool.category !== "developer") ?? result.tools[0];
const longIdSharedPrefix = "synthetic-long-tool-id-" + "shared-segment-".repeat(8);
const longIdCollisionPeers = [
  {
    ...longIdTemplate,
    id: longIdSharedPrefix + "-variant-a",
    slug: "synthetic-long-tool-a",
  },
  {
    ...longIdTemplate,
    id: longIdSharedPrefix + "-variant-b",
    slug: "synthetic-long-tool-b",
  },
];
assert.equal(
  longIdCollisionPeers[0].id.slice(0, 88),
  longIdCollisionPeers[1].id.slice(0, 88),
  "Synthetic long IDs must share the full retained prefix so uniqueness depends on the compact hash suffix.",
);
const longIdToolDescriptions = longIdCollisionPeers.map((tool) => toolSeoDescription(tool, longIdCollisionPeers));
const longIdGuideDescriptions = longIdCollisionPeers.map((tool) => toolGuideSeoDescription(tool, longIdCollisionPeers));
for (const description of [...longIdToolDescriptions, ...longIdGuideDescriptions]) {
  assert.ok(description.length >= 45 && description.length <= 160, "Long-ID collision descriptions must stay within the 45-160 character metadata contract.");
}
assert.equal(new Set(longIdToolDescriptions).size, 2, "Long-ID tool descriptions must remain unique.");
assert.equal(new Set(longIdGuideDescriptions).size, 2, "Long-ID guide descriptions must remain unique.");
if (guideDescriptionCollisionGroup.length > 1) {
  const reorderedPeers = [...guideDescriptionCollisionGroup].reverse();
  for (const tool of guideDescriptionCollisionGroup) {
    assert.equal(
      toolGuideSeoDescription(tool, reorderedPeers),
      toolGuideSeoDescription(tool, guideDescriptionCollisionGroup),
      "Guide description collision output must not depend on peer input order.",
    );
  }
}

assert.equal(
  new Set(publicToolDescriptions).size,
  publicToolDescriptions.length,
  "Canonical public tool meta descriptions must be unique.",
);
assert.equal(new Set(publicToolTitles).size, publicToolTitles.length, "Canonical public tool SEO titles must be unique.");
assert.equal(new Set(publicToolPaths).size, publicToolPaths.length, "Canonical public tool URLs must be unique.");
assert.equal(new Set(publicGuideTitles).size, publicGuideTitles.length, "Public tool guide SEO titles must be unique.");
for (const category of result.categories) {
  const title = categorySeoTitle(category.name);
  assert.ok(title.length <= 65, "Category SEO title exceeds 65 characters for " + category.id);
  assert.ok(title.startsWith(category.name), "Category SEO title must identify " + category.id);
}
assert.ok(result.urls.some((path) => path.startsWith("/tools/") && path.split("/").length === 4));
assert.ok(result.urls.some((path) => path.startsWith("/blog/tool-")));
assert.equal(result.urls.length, new Set(result.urls).size, "Sitemap routes must be unique.");
assert.ok(result.urls.every((path) => !["/wallet", "/account", "/settings", "/login", "/search"].includes(path)));
for (const tool of result.tools) {
  const title = toolSeoTitle(tool, result.tools);
  const description = toolSeoDescription(tool, result.tools);
  const terms = toolSearchIntentTerms(tool);
  assert.ok(title.length <= 65, "SEO title exceeds 65 characters for " + tool.id);
  const identifyingName = tool.name.trim().split(/\s+/)[0].toLowerCase();
  assert.ok(title.toLowerCase().startsWith(identifyingName), "SEO title must preserve the first identifying name token: " + tool.id + " (name=" + JSON.stringify(tool.name) + ", title=" + JSON.stringify(title) + ")");
  const solveForTarget = tool.name.match(/[—–-]\s*Solve for\s+(.+)$/i)?.[1]?.trim();
  if (solveForTarget) assert.ok(title.toLowerCase().includes("solve for " + solveForTarget.toLowerCase()), "SEO title must preserve its distinct formula target: " + tool.id);
  assert.ok(title.toLowerCase().includes(identifyingName), "SEO title must contain the identifying name token: " + tool.id);
  assert.ok(description.length >= 45 && description.length <= 160, "SEO description must be 45-160 characters for " + tool.id + ": " + description);
  assert.ok(terms.length >= 3 && terms[0] === tool.name, "Search-intent seed coverage is incomplete for " + tool.id);
  assert.ok(terms.includes("enV " + tool.name), "Branded exact-tool discovery phrase is missing for " + tool.id);
  assert.ok(terms.includes("how to use " + tool.name), "Tool-specific usage query is missing for " + tool.id);
  const taskTerm = String(tool.description ?? "").replace(/\s+/g, " ").trim().replace(/[.!?]+$/, "").slice(0, 140).trim();
  if (taskTerm) assert.ok(terms.includes(taskTerm), "Catalogue task description is missing from search-intent metadata for " + tool.id);
  const applicationSchema = JSON.stringify(toolSchema(tool));
  assert.ok(applicationSchema.includes('"@type":"SoftwareApplication"'), "Missing SoftwareApplication schema for " + tool.id);
  assert.ok(applicationSchema.includes('"name":"' + canonicalToolName(tool) + '"'), "SoftwareApplication schema has the wrong canonical name for " + tool.id);
  assert.ok(applicationSchema.includes('"url":"https://envtools.store' + canonicalToolPath(tool) + '"'), "SoftwareApplication schema has the wrong canonical URL for " + tool.id);
  const schemaDescription = tool.category === "accessibility"
    ? ACCESSIBILITY_STUDIO_CONTENT[tool.id]?.seoDescription ?? tool.description
    : tool.description;
  assert.ok(applicationSchema.includes('"description":"' + schemaDescription.replaceAll('"', '\\"') + '"'), "SoftwareApplication schema must use the canonical page description for " + tool.id);
  assert.ok(applicationSchema.includes(tool.name), "SoftwareApplication schema must preserve the tool's catalogued name or search identity for " + tool.id);
  assert.ok(result.inventory.includes("https://envtools.store/tools/" + tool.category + "/" + tool.slug), "Inventory misses tool " + tool.id);
  assert.ok(result.inventory.includes("https://envtools.store/blog/tool-" + tool.id), "Inventory misses guide " + tool.id);
  assert.ok(result.inventory.includes(inventoryCell(title)), "Inventory misses SEO title for " + tool.id);
  assert.ok(result.inventory.includes(inventoryCell(description)), "Inventory misses SEO description for " + tool.id);
  assert.ok(result.inventory.includes(inventoryCell(terms.join(", ")) ), "Inventory misses search-intent terms for " + tool.id);
  assert.ok(result.inventory.includes(inventoryCell(tool.id)), "Inventory misses the stable tool ID for " + tool.id);
  const inventoryStatus = tool.status === "planned" ? "Planned" : tool.status === "beta" ? "Beta" : "Active";
  assert.ok(result.inventory.includes(inventoryCell(inventoryStatus)), "Inventory misses catalogue status for " + tool.id);
  const inventoryEngineDetails = Object.entries(tool.engine)
    .filter(([key]) => key !== "type")
    .map(([key, value]) => key + "=" + String(value));
  const inventoryEngine = tool.engine.type + (inventoryEngineDetails.length ? " (" + inventoryEngineDetails.join(", ") + ")" : "");
  assert.ok(result.inventory.includes(inventoryCell(inventoryEngine)), "Inventory misses engine operation for " + tool.id);
  const inventoryFlags = [
    tool.clientSide ? "client-side flagged" : "not marked client-side",
    tool.requiresBackend ? "backend required" : "backend not required",
    tool.requiresAuth ? "sign-in required" : "sign-in not required",
  ].join("; ");
  assert.ok(result.inventory.includes(inventoryCell(inventoryFlags)), "Inventory misses registry execution/account flags for " + tool.id);
  const taskGuidanceSource = toolTaskGuidanceSource(tool);
  const toolInventorySection = result.inventory.split("## Individual usage guide coverage")[0];
  const toolInventoryRow = toolInventorySection.split("\n").find((row) => row.startsWith("| " + tool.id + " |"));
  assert.ok(toolInventoryRow?.split(" | ").includes(taskGuidanceSource), "Tool inventory row has the wrong task-guidance source for " + tool.id);
  const route = "/tools/" + tool.category + "/" + tool.slug;
  const guide = "/blog/tool-" + tool.id;
  assert.ok(result.urls.includes(route), "Missing sitemap entry for " + tool.id);
  assert.ok(result.urls.includes(guide), "Missing guide sitemap entry for " + tool.id);
  assert.ok(result.llms.includes("https://envtools.store" + route), "Missing llms.txt tool link for " + tool.id);
  assert.ok(result.llms.includes(toolSeoDescription(tool, result.tools)), "llms.txt must retain the individual task description for " + tool.id);
  assert.ok(result.llms.includes("https://envtools.store" + guide), "Missing llms.txt guide link for " + tool.id);
}
assert.ok(renderedAuditWorkflowSource.includes("audit/seo-tool-inventory.md"), "Rendered SEO workflow must upload the generated per-tool review inventory as an artifact.");
for (const article of result.articles) {
  const title = articleSeoTitle(article.title);
  assert.ok(title.length <= 65, "Article SEO title exceeds 65 characters for " + article.slug);
  assert.ok(title.toLowerCase().startsWith(article.title.toLowerCase().slice(0, Math.min(12, article.title.length))), "Article SEO title must identify " + article.slug);
  assert.ok(result.urls.includes("/blog/" + article.slug), "Missing article sitemap entry for " + article.slug);
  assert.ok(result.llms.includes("https://envtools.store/blog/" + article.slug), "Missing article in llms.txt for " + article.slug);
}
const publicGuideDescriptions = result.guideTools.map((tool) => toolGuideSeoDescription(tool, result.guideTools));
assert.equal(
  new Set(publicGuideDescriptions).size,
  publicGuideDescriptions.length,
  "Public tool guide meta descriptions must be unique across canonical guide routes.",
);
for (const tool of result.guideTools) {
  const taskGuidanceSource = toolTaskGuidanceSource(tool);
  const guideInventorySection = result.inventory.split("## Individual usage guide coverage")[1] ?? "";
  const guideInventoryRow = guideInventorySection.split("\n").find((row) => row.startsWith("| " + tool.id + " |"));
  assert.ok(guideInventoryRow?.split(" | ").includes(taskGuidanceSource), "Guide inventory row has the wrong task-guidance source for " + tool.id);
  const guideTitle = toolGuideSeoTitle(tool, result.guideTools);
  const guideDescription = toolGuideSeoDescription(tool, result.guideTools);
  assert.ok(guideTitle.length <= 65, "Guide SEO title exceeds 65 characters for " + tool.id);
  const guideIdentifyingName = tool.name.trim().split(/\s+/)[0].toLowerCase();
  assert.ok(guideTitle.toLowerCase().startsWith(guideIdentifyingName), "Guide title must preserve the first identifying name token: " + tool.id + " (name=" + JSON.stringify(tool.name) + ", title=" + JSON.stringify(guideTitle) + ")");
  const guideSolveForTarget = tool.name.match(/[—–-]\s*Solve for\s+(.+)$/i)?.[1]?.trim();
  if (guideSolveForTarget) assert.ok(guideTitle.toLowerCase().includes("solve for " + guideSolveForTarget.toLowerCase()), "Guide title must preserve its distinct formula target: " + tool.id);
  assert.ok(guideDescription.length >= 45 && guideDescription.length <= 160, "Guide SEO description must be 45-160 characters for " + tool.id);
  assert.notEqual(guideDescription, toolSeoDescription(tool, result.tools), "Tool and guide descriptions must be distinct for " + tool.id);
  assert.ok(result.inventory.includes(inventoryCell(guideTitle)), "Inventory misses guide title for " + tool.id);
  assert.ok(result.inventory.includes(inventoryCell(guideDescription)), "Inventory misses guide description for " + tool.id);
  const guide = "/blog/tool-" + tool.id;
  const guideSchema = JSON.stringify(technicalArticleSchema(tool, guideDescription, guide));
  assert.ok(guideSchema.includes('"@type":"TechArticle"'), "Missing TechArticle schema for " + tool.id);
  assert.ok(guideSchema.includes('"name":"' + canonicalToolName(tool) + '"'), "Guide schema has the wrong canonical tool name for " + tool.id);
  assert.ok(guideSchema.includes('"url":"https://envtools.store' + canonicalToolPath(tool) + '"'), "Guide schema has the wrong canonical tool URL for " + tool.id);
  assert.ok(guideSchema.includes('"mainEntityOfPage":"https://envtools.store' + guide + '"'), "Guide schema has the wrong canonical guide URL for " + tool.id);
  assert.ok(result.urls.includes(guide), "Missing public guide sitemap entry for " + tool.id);
  assert.ok(result.llms.includes("https://envtools.store" + guide), "Missing public guide in llms.txt for " + tool.id);
  if (tool.category === "developer" && !tool.tags.includes("developer-studio")) {
    assert.ok(!result.urls.includes("/tools/developer/" + tool.slug), "Legacy Developer alias must not be listed as a canonical tool URL: " + tool.id);
    assert.notEqual(canonicalToolPath(tool), "/tools/developer/" + tool.slug, "Legacy Developer guide must not canonicalize to its retired alias route: " + tool.id);
    assert.ok(result.tools.some((studio) => canonicalToolPath(tool) === "/tools/" + studio.category + "/" + studio.slug), "Legacy Developer guide must resolve to an indexable Studio page: " + tool.id);
  }
}
assert.ok(!result.urls.includes("/tools/developer/artboard-studio"), "Retired Artboard route must not be listed in the sitemap.");
assert.ok(!result.urls.includes("/blog/tool-artboard-studio"), "Retired Artboard guide must not be listed in the sitemap.");
const legacyDeveloperTool = result.guideTools.find((tool) => tool.category === "developer" && !tool.tags.includes("developer-studio"));
if (legacyDeveloperTool) {
  const schema = categorySchema("Developer", "Developer tools", "/tools/developer", [legacyDeveloperTool]);
  const serialized = JSON.stringify(schema);
  assert.ok(serialized.includes("https://envtools.store" + canonicalToolPath(legacyDeveloperTool)), "Developer ItemList must use the Studio canonical URL.");
  assert.ok(serialized.includes('"name":"' + canonicalToolName(legacyDeveloperTool) + '"'), "Developer ItemList must display the canonical Studio name.");
  assert.ok(!serialized.includes("https://envtools.store/tools/developer/" + legacyDeveloperTool.slug), "Developer ItemList must not expose a legacy alias URL.");
  const guideSchema = JSON.stringify(technicalArticleSchema(legacyDeveloperTool, "Guide description.", "/blog/tool-" + legacyDeveloperTool.id));
  assert.ok(guideSchema.includes('"name":"' + canonicalToolName(legacyDeveloperTool) + '"'), "Legacy guide SoftwareApplication must use the canonical Studio name.");
  assert.ok(guideSchema.includes('"url":"https://envtools.store' + canonicalToolPath(legacyDeveloperTool) + '"'), "Legacy guide SoftwareApplication must use the canonical Studio URL.");
}
assert.ok(result.sitemap.includes(result.sitemapFiles.length ? "<sitemapindex" : "<urlset"));
assert.doesNotMatch(result.sitemap, /<lastmod>/, "Do not fabricate sitemap lastmod values until trustworthy per-route significant-update timestamps exist.");
for (const file of result.sitemapFiles) {
  assert.doesNotMatch(file.content, /<lastmod>/, "Sitemap shard " + file.path + " must not contain fabricated lastmod values.");
}
assert.equal(result.sitemapUrlCount, result.urls.length);
assert.ok(result.sitemapFiles.every((file) => file.count <= 40_000 && file.content.includes("<urlset")));
const largeSitemap = buildSitemapArtifacts(Array.from({ length: 80_001 }, (_, index) => "/scale-test/" + index));
assert.match(largeSitemap.sitemap, /<sitemapindex/);
assert.equal(largeSitemap.files.length, 3);
assert.deepEqual(largeSitemap.files.map((file) => file.count), [40_000, 40_000, 1]);
assert.ok(largeSitemap.files.every((file) => file.content.includes("<urlset")));
assert.match(result.inventory, /^# enV public tool SEO inventory/m);
assert.ok(result.inventory.includes("Canonical public target | Disposition / exclusion reason"), "Full reconciliation rows must separate canonical targets from exclusion reasons.");
const inventoryGeneratorSource = readFileSync(new URL("./generate-seo-artifacts.mjs", import.meta.url), "utf8");
for (const disposition of [
  "Canonical public tool page", "Consolidated generated variant; canonical tool ID:",
  "Retired legacy route", "Generic workflow fallback; not indexable until a dedicated operation replaces it",
  "Planned catalogue record", "Under-production tool; excluded from public indexing",
  "Generic Input A/Input B equation template; excluded from public indexing",
  "Legacy Developer alias; resolved to canonical Studio page", "Present in source catalogue only; not registered by Web runtime",
  "Not included in public search discovery", "Non-public catalogue status:",
]) assert.ok(inventoryGeneratorSource.includes(disposition), "The inventory generator must define disposition: " + disposition);
assert.doesNotMatch(result.inventory, /No canonical SEO record; inspect production or alias policy/, "Every non-canonical record must have a specific disposition reason.");
assert.ok(result.inventory.includes("Canonical public tool page") || result.inventory.includes("Consolidated generated variant; canonical tool ID:"), "Inventory must emit at least one explicit canonical disposition.");
assert.match(result.inventory, /\| Tool ID \| Tool \| Category \| Catalogue status \| Engine operation \| Catalogue execution\/account flags \| Task guidance source \|/);
assert.match(result.inventory, /\| Tool ID \| Usage guide \| Category \| Catalogue status \| Engine operation \| Catalogue execution\/account flags \| Task guidance source \|/);
assert.match(result.inventory, /not proof of the live runtime data path, actual local execution, platform parity or successful behavior/);
assert.match(result.inventory, /does not claim that a human has completed the source\/runtime audit for every tool/);
assert.match(result.inventory, /Search-intent terms are seeded from each tool's name/m);
assert.match(result.inventory, /This classifies only the task-specific overview, example and validation in the guide's 'When to use this tool' section/);
assert.match(result.inventory, /does not classify every guide section or prove control-level accuracy, source\/runtime verification or human editorial review/);
for (const row of result.runtimeInventory) {
  if (row.tool.category === "developer"
    && !row.tool.tags.includes("developer-studio")
    && row.canonicalTarget
    && row.routes.includes("/tools/developer/" + row.tool.slug)
    && row.canonicalTarget !== "/tools/developer/" + row.tool.slug) {
    assert.equal(row.disposition, "Legacy Developer alias; resolved to canonical Studio page",
      "Legacy Developer routes must carry an explicit canonical Studio disposition: " + row.id);
  }
}
assert.equal(result.sitemap.includes("https://envtools.store/sitemap.xml"), false);
const expectedAccessibilitySitemapUrls = [
  "https://envtools.store/tools/accessibility",
  ...getToolsByCategory("accessibility").map((tool) => "https://envtools.store" + toolPathForAccessibility(tool)),
].sort();
assert.deepEqual(urlsFromXml(result.accessibilitySitemap), expectedAccessibilitySitemapUrls,
  "The focused Accessibility sitemap must contain one hub and exactly eight canonical Studio pages.");
const videoTools = getToolsByCategory("video");
assertVideoDiscoveryCoverage(videoTools);
assert.equal(VIDEO_TIER_A_IDS.length, 18);
assert.equal(VIDEO_TIER_B_IDS.length, 28);
assert.equal(videoTools.filter((tool) => videoDiscoveryPolicy(tool.id).tier === "C").length, 92);
const mainSitemapVideoUrls = urlsFromXml(result.sitemap)
  .filter((url) => new URL(url).pathname === "/tools/video" || new URL(url).pathname.startsWith("/tools/video/"))
  .sort();
const expectedMainSitemapVideoUrls = [
  "https://envtools.store/tools/video",
  ...videoTools
    .filter((tool) => videoDiscoveryPolicy(tool.id).indexable)
    .map((tool) => "https://envtools.store/tools/video/" + tool.slug),
].sort();
assert.deepEqual(mainSitemapVideoUrls, expectedMainSitemapVideoUrls,
  "The main sitemap must contain the Video hub plus exactly 46 Tier A/B canonical tool URLs.");
assert.equal(expectedMainSitemapVideoUrls.length, 47);
assert.ok(!result.sitemap.includes("/tools/video/video-cropper"), "The duplicate cropper URL must not be listed in the sitemap.");
assert.ok(!result.sitemap.includes("/tools/video/scene-studio"), "The unaudited Scene Studio route must not be listed in the sitemap.");
assert.ok(!result.sitemap.includes("/blog/tool-scene-studio"), "The unaudited Scene Studio guide must not be listed in the sitemap.");
assert.equal(videoDiscoveryPolicy("video-cropper").canonicalPath, "/tools/video/video-crop");
assert.equal(isIndexableTool(getToolByPath("video", "scene-studio")), false);
const videoTextTool = getToolByPath("video", "video-to-text");
assert.ok(videoTextTool?.clientSide && !videoTextTool.requiresBackend, "Video to Text must retain the local, no-upload registry flags.");
const videoTextSchema = JSON.stringify(videoToolSchema(videoTextTool));
assert.ok(videoTextSchema.includes('"@type":"WebApplication"'), "Tier A/B Video tool pages must declare WebApplication structured data.");
assert.ok(videoTextSchema.includes('"@type":"FAQPage"'), "Tier A/B Video tool pages must expose FAQ structured data.");
const videoHubSchema = JSON.stringify(videoCategorySchema("Video category description.", videoTools.filter((tool) => videoDiscoveryPolicy(tool.id).indexable)));
assert.ok(videoHubSchema.includes('"@type":"CollectionPage"'), "The Video category must declare CollectionPage structured data.");
assert.ok(videoHubSchema.includes('"@type":"BreadcrumbList"'), "The Video hub must declare BreadcrumbList structured data.");
assert.ok(videoHubSchema.includes('"@type":"FAQPage"'), "The Video hub must expose visible FAQs as structured data.");

const mainSitemapAccessibilityUrls = urlsFromXml(result.sitemap)
  .filter((url) => new URL(url).pathname === "/tools/accessibility" || new URL(url).pathname.startsWith("/tools/accessibility/"))
  .sort();
assert.deepEqual(mainSitemapAccessibilityUrls, expectedAccessibilitySitemapUrls,
  "The main sitemap must expose the same eight canonical Studios and no separate action-variant pages.");
assert.equal(expectedAccessibilitySitemapUrls.length, 9);
assert.ok(!result.accessibilitySitemap.includes("-generator"), "Accessibility action variants must not be listed as sitemap landing pages.");
assert.ok(!result.accessibilitySitemap.includes("-helper"), "Accessibility helper variants must not be listed as sitemap landing pages.");
assert.ok(result.robots.includes("Sitemap: https://envtools.store/sitemap-accessibility.xml"),
  "The dedicated Accessibility sitemap must be discoverable through robots.txt.");

assert.match(result.robots, /User-agent: OAI-SearchBot\nAllow: \/\nDisallow: \/api\//);
assert.match(result.robots, /User-agent: Claude-SearchBot\nAllow: \/\nDisallow: \/api\//);
assert.match(result.robots, /User-agent: PerplexityBot\nAllow: \/\nDisallow: \/api\//);
assert.ok(result.robots.includes("User-agent: DuckDuckBot\nAllow: /\nDisallow: /api/"), "DuckDuckBot must have an explicit public discovery rule.");
assert.ok(result.robots.includes("User-agent: DuckAssistBot\nAllow: /\nDisallow: /api/"), "DuckAssistBot must be allowed for DuckDuckGo AI-assisted answer retrieval.");
assert.ok(result.robots.includes("User-agent: ExaSearchBot\nAllow: /\nDisallow: /api/"), "ExaSearchBot must be allowed to index public pages for Exa search.");
assert.ok(result.robots.includes("User-agent: ExaSearchBot-Images\nAllow: /\nDisallow: /api/"), "ExaSearchBot-Images must be allowed to discover public images.");
assert.ok(result.robots.includes("User-agent: CCBot\nAllow: /\nDisallow: /api/"), "CCBot should be explicitly crawlable for public pages.");
assert.ok(result.robots.includes("User-agent: ChatGPT-User\nAllow: /\nDisallow: /api/"), "ChatGPT-User must have an explicit public discovery rule.");
assert.ok(result.robots.includes("User-agent: Amzn-SearchBot\nAllow: /\nDisallow: /api/"), "Amzn-SearchBot must have an explicit public discovery rule.");
assert.ok(result.robots.includes("User-agent: MistralAI-Index\nAllow: /\nDisallow: /api/"), "MistralAI-Index must have an explicit public discovery rule.");
assert.ok(result.robots.includes("User-agent: Amazonbot\nDisallow: /"), "Amazonbot must remain explicitly disallowed.");
assert.ok(result.robots.includes("User-agent: MistralAI-Training\nDisallow: /"), "MistralAI-Training must remain explicitly disallowed.");
assert.ok(result.robots.includes("User-agent: Claude-User\nAllow: /\nDisallow: /api/"), "Claude-User must have an explicit user-retrieval rule.");
assert.ok(result.robots.includes("User-agent: Perplexity-User\nAllow: /\nDisallow: /api/"), "Perplexity-User must have an explicit user-retrieval rule.");
assert.ok(result.robots.includes("User-agent: Amzn-User\nAllow: /\nDisallow: /api/"), "Amzn-User must have an explicit user-retrieval rule.");
assert.ok(result.robots.includes("User-agent: MistralAI-User\nAllow: /\nDisallow: /api/"), "MistralAI-User must have an explicit user-retrieval rule.");
assert.match(result.robots, /Google-Extended is allowed to use public pages for Gemini grounding and model use/);
assert.match(result.robots, /User-agent: Googlebot\nAllow: \/\nDisallow: \/api\//);
assert.match(result.robots, /User-agent: Google-Extended\nAllow: \/\nDisallow: \/api\//);
assert.match(
  result.robots,
  /User-agent: \*\nAllow: \/\nDisallow: \/api\/\n\nUser-agent: Googlebot\nAllow: \/\nDisallow: \/api\//,
  "The wildcard rule must remain separate from provider-specific crawler rules.",
);
assert.match(result.robots, /User-agent: Applebot\nAllow: \/\nDisallow: \/api\//);
assert.match(result.robots, /User-agent: ClaudeBot\nDisallow: \//);
assert.match(result.robots, /User-agent: GPTBot\nDisallow: \//);
assert.doesNotMatch(result.robots, /User-agent: __usage_ai-training/, "Unapproved shared AI-training preferences must not be emitted.");
assert.match(result.robots, /Sitemap: https:\/\/envtools\.store\/sitemap\.xml/);

assert.match(result.llms, /^# enV/m);
assert.match(result.llms, /## Official brand identity/);
assert.ok(result.llms.includes("> " + OFFICIAL_BRAND_DESCRIPTION), "llms.txt must use the official enV marketplace definition.");
const committedLlmsIntro = readFileSync(new URL("../public/llms.txt", import.meta.url), "utf8").match(/^> .+$/m)?.[0];
const generatedLlmsIntro = result.llms.match(/^> .+$/m)?.[0];
assert.equal(committedLlmsIntro, generatedLlmsIntro, "The committed llms.txt introduction must match the current generator and platform positioning.");
assert.ok(result.llms.includes("- Official slogan: " + OFFICIAL_BRAND_SLOGAN), "llms.txt must publish the official enV slogan.");
assert.ok(!result.llms.includes("Search names such as"), "llms.txt must not publish unrelated product-name aliases.");
assert.match(result.llms, /## Public tool categories/);
assert.match(result.llms, /## Canonical public tool pages/);
assert.match(result.llms, /## All public tool guides/);
assert.match(result.llms, /## Category guides/);
assert.match(result.llms, /## Product articles/);
for (const path of [
  "/contact", "/help", "/privacy", "/terms", "/disclaimer",
  "/responsible-use", "/platform/android", "/platform/ios", "/token-guide"
]) assert.ok(result.llms.includes("https://envtools.store" + path), "Missing llms.txt informational route " + path);
assert.match(result.llms, /\/sitemap\.xml/);
assert.match(result.llms, /Do not assume a tool is available/);

process.stdout.write(
  "SEO artifact checks passed (" + result.urls.length + " public URLs, " +
  result.tools.length + " public tools, " + result.categories.length + " categories).\n"
);

