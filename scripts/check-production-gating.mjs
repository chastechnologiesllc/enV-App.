import assert from "node:assert/strict";
import fs from "node:fs";
const catalogSource = fs.readFileSync(new URL("../src/data/catalog.ts", import.meta.url), "utf8");
const catalogMatch = catalogSource.match(/const catalogJson = \[([\s\S]*?)\]\.join\(""\);/);
assert.ok(catalogMatch, "catalog JSON literal is present");
const tools = JSON.parse(JSON.parse(`[${catalogMatch[1]}]`).join(""));

const expectedWebExempt = ["accessibility", "ai", "audio", "business", "calculators", "career", "communication", "celebrations", "converters", "creators", "datetime", "design", "developer", "ecommerce", "education", "events", "files", "fitness", "gaming", "image", "interactive", "marketing", "network", "personal", "productivity", "qr", "random", "relationships", "security", "seo", "social", "streaming", "testdata", "text", "video", "webdesign"];
const expectedNativeExempt = ["accessibility", "ai", "audio", "business", "calculators", "career", "celebrations", "communication", "converters", "creators", "datetime", "design", "developer", "ecommerce", "education", "events", "files", "fitness", "gaming", "image", "interactive", "marketing", "network", "personal", "productivity", "qr", "random", "relationships", "security", "seo", "social", "streaming", "testdata", "text", "video", "webdesign"]
const webPolicy = fs.readFileSync(new URL("../src/lib/production-notice.ts", import.meta.url), "utf8");
const android = fs.readFileSync(new URL("../apps/android/app/src/main/java/com/chastech/env/MainActivity.kt", import.meta.url), "utf8");
const ios = fs.readFileSync(new URL("../apps/ios/enV/CatalogCore.swift", import.meta.url), "utf8");
const webRegistry = fs.readFileSync(new URL("../src/lib/registry.ts", import.meta.url), "utf8");
const androidCatalog = fs.readFileSync(new URL("../apps/android/app/src/main/java/com/chastech/env/data/CatalogModels.kt", import.meta.url), "utf8");
const iosCatalog = fs.readFileSync(new URL("../apps/ios/enV/CatalogCore.swift", import.meta.url), "utf8");
const webCard = fs.readFileSync(new URL("../src/components/tools/tool-card.tsx", import.meta.url), "utf8");
const webSearch = fs.readFileSync(new URL("../src/components/tools/search-box.tsx", import.meta.url), "utf8");
const webHome = fs.readFileSync(new URL("../src/routes/index.tsx", import.meta.url), "utf8");
const webToolShell = fs.readFileSync(new URL("../src/components/tools/tool-shell.tsx", import.meta.url), "utf8");
const webRoute = fs.readFileSync(new URL("../src/routes/tools/$category/$slug.tsx", import.meta.url), "utf8");
const iosCards = fs.readFileSync(new URL("../apps/ios/enV/ContentViews.swift", import.meta.url), "utf8");
const iosDestinations = fs.readFileSync(new URL("../apps/ios/enV/AssistantChat.swift", import.meta.url), "utf8");

function quotedValues(source, pattern, description) {
  const match = source.match(pattern);
  assert.ok(match, `${description}: policy declaration found`);
  return [...match[1].matchAll(/"([^"]+)"/g)].map((item) => item[1]);
}

const webExempt = quotedValues(webPolicy, /PRODUCTION_EXEMPT_CATEGORIES\s*=\s*new Set<CategoryId>\(\[([\s\S]*?)\]\)/, "Web");
const androidExempt = quotedValues(android, /productionExemptCategories\s*=\s*setOf\(([^)]*)\)/, "Android");
const iosExempt = quotedValues(ios, /!\[([^\]]+)\]\.contains\(category\.lowercased\(\)\)/, "iOS");
const webToolExempt = quotedValues(webPolicy, /PRODUCTION_EXEMPT_TOOL_IDS\s*=\s*new Set\(\[([\s\S]*?)\]\)/, "Web tool");
const androidToolExempt = quotedValues(android, /productionExemptToolIds\s*=\s*setOf\(([^)]*)\)/, "Android tool");
const iosToolExempt = quotedValues(ios, /!\[([^\]]+)\]\.contains\(id\.lowercased\(\)\)/, "iOS tool");
const expectedRestrictedToolIds = ["smartphone-prototype-lab", "the-world-lab"];
const webRestrictedToolIds = quotedValues(webPolicy, /PRODUCTION_RESTRICTED_TOOL_IDS\s*=\s*new Set\(\[([^\]]*)\]\)/, "Web restricted tool");
const androidRestrictedToolIds = quotedValues(android, /productionRestrictedToolIds\s*=\s*setOf\(([^)]*)\)/, "Android restricted tool");
const iosRestrictedToolIds = quotedValues(ios, /productionRestrictedToolIds:\s*Set<String>\s*=\s*\[([^\]]*)\]/, "iOS restricted tool");
assert.deepEqual(webRestrictedToolIds, expectedRestrictedToolIds, "Web explicitly restricts unreleased workspaces");
assert.deepEqual(androidRestrictedToolIds, expectedRestrictedToolIds, "Android explicitly restricts unreleased workspaces");
assert.deepEqual(iosRestrictedToolIds, expectedRestrictedToolIds, "iOS explicitly restricts unreleased workspaces");

assert.deepEqual(webExempt, expectedWebExempt, "Web production policy must expose the implemented Web-ready categories");
assert.deepEqual(androidExempt, expectedNativeExempt, "Android production policy exposes the implemented native categories");
assert.deepEqual(iosExempt, expectedNativeExempt, "iOS production policy exposes the implemented native categories");
const expectedToolExempt = ["a-book", "zip-any-file", "camera-studio", "pdf-merger", "pdf-metadata-viewer", "pdf-page-extractor", "pdf-splitter", "pdf-rotator"];
assert.deepEqual(webToolExempt, expectedToolExempt, "Web exposes only implemented tool-specific exceptions");
assert.deepEqual(androidToolExempt, expectedToolExempt, "Android exposes only implemented tool-specific exceptions");
assert.deepEqual(iosToolExempt, expectedToolExempt, "iOS exposes only implemented tool-specific exceptions");
for (const id of expectedToolExempt.slice(3)) assert.ok(tools.some((tool) => tool.id === id), `catalog contains released document operation: ${id}`);
assert.ok(webRegistry.includes('id: "a-book"'), "Web registry includes A book");
assert.ok(webRegistry.includes('id: "camera-studio"'), "Web registry includes Camera Studio");
assert.ok(androidCatalog.includes('id = "a-book"'), "Android catalog extension includes A book");
assert.ok(androidCatalog.includes('id = "camera-studio"'), "Android catalog extension includes Camera Studio");
assert.ok(iosCatalog.includes('id: "a-book"'), "iOS catalog extension includes A book");
assert.ok(iosCatalog.includes('id: "camera-studio"'), "iOS catalog extension includes Camera Studio");

assert.ok(Array.isArray(tools) && tools.length > 0, "catalog tools load");
const categories = new Set(tools.map((tool) => tool.category));
for (const category of expectedWebExempt) assert.ok(categories.has(category), `catalog contains web-ready category: ${category}`);
const restricted = tools.filter((tool) => !expectedWebExempt.includes(tool.category));
assert.ok(restricted.length > 0, "catalog has tools outside the web-ready categories");
assert.ok(webCard.includes("isToolUnderProduction(tool)"), "Web cards apply production policy");
assert.ok(webSearch.includes("isToolUnderProduction(tool)"), "Web search suggestions apply production policy");
assert.ok(webSearch.includes("suggestions.map((tool, index)") && webSearch.includes('role="option"'), "Web search suggestions expose accessible lightweight tool suggestions");
assert.ok(webHome.includes("isToolUnderProduction(tool)") && webHome.includes("UnderProductionDialog"), "Web most-used shortcuts label and intercept restricted tools");
assert.ok(webToolShell.includes("isToolUnderProduction(r)") && webToolShell.includes("UnderProductionDialog"), "Web related-tool links label and intercept restricted tools");
assert.ok(webRoute.includes("if (isToolUnderProduction(tool))"), "Web direct tool URLs cannot enter restricted engines");
assert.ok(!webRoute.includes("preloadWorldLabWorkspace") && !webRoute.includes("<WorldLabEntry"), "World Lab must pass through the shared production route gate");
const webToolsIndex = fs.readFileSync(new URL("../src/routes/tools/index.tsx", import.meta.url), "utf8");
const developerStudios = fs.readFileSync(new URL("../src/lib/developer-studios-catalog.ts", import.meta.url), "utf8");
assert.doesNotMatch(webToolsIndex, /Filter and sort|SlidersHorizontal|SELECT_CLASS/, "All Tools must not render the removed filter/sort panel");
assert.ok(webToolsIndex.includes("HIDDEN_FROM_ALL_TOOLS"), "All Tools filters the unreleased workspace cards");
assert.ok(webToolsIndex.includes("excludedToolIds={ALL_TOOLS_HIDDEN_IDS_VALUES}"), "All Tools autocomplete excludes the unreleased workspace suggestions");
for (const id of expectedRestrictedToolIds) {
  assert.ok(webToolsIndex.includes(id), `All Tools excludes the restricted entry by id: ${id}`);
  assert.ok(webRegistry.includes(`id: "${id}"`) || developerStudios.includes(`id: "${id}"`), `Web registry retains the gated route: ${id}`);
}
assert.ok(android.includes("candidate?.isUnderProduction() == true") && android.includes("AlertDialog("), "Android entry points show a native modal before opening restricted tools");
assert.ok(android.includes('Text("Under production"') && android.includes('if (tool.isUnderProduction()) Text("Under production"'), "Android card and search surfaces are labeled");
assert.ok(ios.includes("var isUnderProduction: Bool") && iosCards.includes("if tool.isUnderProduction") && iosDestinations.includes("ToolDestinationView(tool: $0)"), "iOS cards and destinations apply production policy");

console.log(`Production-gating audit PASS: ${tools.length} base catalog tools scanned; Web/Android/iOS expose ${expectedWebExempt.length} implemented categories plus the A book tool-only exception; ${restricted.length} other base-catalog tools remain category-gated.`);
