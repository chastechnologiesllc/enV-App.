import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { test } from "node:test";

test("generated SEO discovery artifacts satisfy platform indexing and AI crawler policy", () => {
  let output = "";
  try {
    output = execFileSync(process.execPath, [
      "--experimental-strip-types",
      "--import",
      "./scripts/register-ts-alias.mjs",
      "scripts/check-seo-artifacts.mjs",
    ], { cwd: process.cwd(), encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    if (error.stdout) process.stdout.write(String(error.stdout));
    if (error.stderr) process.stderr.write(String(error.stderr));
    throw error;
  }
  assert.match(output, /SEO artifact checks passed/);
});


function jpegDimensions(bytes) {
  const startOfFrameMarkers = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    while (bytes[offset] === 0xff) offset += 1;
    const marker = bytes[offset];
    offset += 1;
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > bytes.length) break;
    const segmentLength = bytes.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > bytes.length) break;
    if (startOfFrameMarkers.has(marker)) {
      return {
        height: bytes.readUInt16BE(offset + 3),
        width: bytes.readUInt16BE(offset + 5),
      };
    }
    offset += segmentLength;
  }
  return null;
}

test("homepage shares the official, compact enV brand card with complete image metadata", () => {
  const artwork = readFileSync(new URL("../public/og.jpg", import.meta.url));
  const cards = readFileSync(new URL("../src/lib/seo-social-cards.ts", import.meta.url), "utf8");
  const metadata = readFileSync(new URL("../src/lib/seo-metadata.ts", import.meta.url), "utf8");
  const generator = readFileSync(new URL("./social-card-images.mjs", import.meta.url), "utf8");

  assert.deepEqual([...artwork.subarray(0, 3)], [0xff, 0xd8, 0xff], "the public brand asset must be a real JPEG");
  assert.ok(artwork.length > 0 && artwork.length < 600 * 1024, "the share image must remain under WhatsApp's 600 KB guidance");
  assert.deepEqual(jpegDimensions(artwork), { width: 1200, height: 630 }, "the public card must use the 1200×630 large-preview dimensions");
  assert.ok(cards.includes('image: SITE_ORIGIN + "/og.jpg"'), "the homepage must reference the official public enV brand artwork");
  assert.ok(!cards.includes("/og/cards/home.png"), "the homepage must not return the generic generated terminal card");
  assert.match(metadata, /og:image:secure_url/);
  assert.match(metadata, /og:image:type/);
  assert.match(metadata, /twitter:image:alt/);
  assert.ok(!generator.includes("public/og/cards/home.png"), "the build must not regenerate the rejected homepage card");
  assert.ok(generator.includes("ALL THE TOOLS AND WORKSPACES IN ONE PLACE."), "generated social cards must use the official enV slogan.");
  assert.ok(!generator.includes("PRACTICAL TOOLS ACROSS WEB AND MOBILE"), "generated social cards must not retain the retired slogan.");
});


test("the complete guide directory is included in the public SEO route contract", () => {
  const generator = readFileSync(new URL("./generate-seo-artifacts.mjs", import.meta.url), "utf8");
  const offline = readFileSync(new URL("./validate-seo-offline.mjs", import.meta.url), "utf8");
  const rendered = readFileSync(new URL("./audit-full-public-discovery.mjs", import.meta.url), "utf8");
  const directory = readFileSync(new URL("../src/routes/blog.all-guides.tsx", import.meta.url), "utf8");
  const blogIndex = readFileSync(new URL("../src/routes/blog.index.tsx", import.meta.url), "utf8");

  assert.ok(generator.includes('"/blog/all-guides"'), "the SEO sitemap generator must publish the guide directory");
  assert.ok(offline.includes('u === "/blog/all-guides"'), "the offline SEO validator must classify the guide directory");
  assert.ok(rendered.includes('["/blog/all-guides", "CollectionPage"]'), "the rendered-route audit must validate the directory schema");
  assert.ok(directory.includes('href={"/blog/tool-" + tool.id}'), "the directory must render a direct HTML link for every canonical guide");
  assert.ok(blogIndex.includes('to="/blog/all-guides"'), "the Blog index must link to the complete guide directory");
});


test("Exa search and image crawlers are included in generated policy and live checks", () => {
  const generator = readFileSync(new URL("./generate-seo-artifacts.mjs", import.meta.url), "utf8");
  const liveCheck = readFileSync(new URL("./check-live-seo.mjs", import.meta.url), "utf8");
  const artifactCheck = readFileSync(new URL("./check-seo-artifacts.mjs", import.meta.url), "utf8");
  const policy = readFileSync(new URL("../public/robots.txt", import.meta.url), "utf8");
  for (const agent of ["ExaSearchBot", "ExaSearchBot-Images"]) {
    assert.ok(generator.includes('"User-agent: ' + agent + '"'), agent + " must be part of the generated robots policy");
    assert.ok(liveCheck.includes('"' + agent + '"'), agent + " must be covered by the live smoke matrix");
    assert.ok(artifactCheck.includes(agent), agent + " must be asserted by the artifact checks");
    const rule = new RegExp("User-agent:\\s*" + agent + "\\s*\\nAllow:\\s*/\\s*\\nDisallow:\\s*/api/", "i");
    assert.ok(rule.test(policy), agent + " must be present in the committed robots file");
  }
});

test("category pages and the full discovery crawl share one route-title rule", () => {
  const metadata = readFileSync(new URL("../src/lib/seo-metadata.ts", import.meta.url), "utf8");
  const categoryRoute = readFileSync(new URL("../src/routes/tools/$category/index.tsx", import.meta.url), "utf8");
  const renderedAudit = readFileSync(new URL("./audit-full-public-discovery.mjs", import.meta.url), "utf8");
  assert.ok(metadata.includes("export function categoryRouteSeoTitle(categoryId: string, name: string): string"));
  assert.ok(categoryRoute.includes("title: categoryRouteSeoTitle(meta.id, meta.name)"));
  assert.ok(renderedAudit.includes("expectedTitle: categoryRouteSeoTitle(category.id, category.name)"));
});


test("calculator exercise families stay usable but do not enter SEO discovery", () => {
  const output = execFileSync(process.execPath, [
    "--experimental-strip-types",
    "--import",
    "./scripts/register-ts-alias.mjs",
    "--input-type=module",
    "-e",
    `import { getAllTools, getSearchableTools } from "./src/lib/registry.ts";
     import { buildSeoArtifacts } from "./scripts/generate-seo-artifacts.mjs";
     import { isCalculatorExerciseTool, isIndexableTool } from "./src/lib/seo-metadata.ts";
     const tools = [...new Map([...getAllTools(), ...getSearchableTools()].map((tool) => [tool.id, tool])).values()];
     const exercises = tools.filter(isCalculatorExerciseTool);
     if (exercises.length === 0 || exercises.some((tool) => isIndexableTool(tool))) process.exit(2);
     const artifacts = buildSeoArtifacts();
     const published = new Set([...artifacts.tools, ...artifacts.guideTools].map((tool) => tool.id));
     if (exercises.some((tool) => published.has(tool.id))) process.exit(3);
     console.log(JSON.stringify({ exerciseCount: exercises.length, publicToolCount: artifacts.tools.length, guideCount: artifacts.guideTools.length }));`,
  ], { cwd: process.cwd(), encoding: "utf8" });
  assert.match(output, /"exerciseCount":\d+/);
});


test("Accessibility discovery metadata stays separate from the product UI", () => {
  const generator = readFileSync(new URL("./generate-seo-artifacts.mjs", import.meta.url), "utf8");
  const seoCheck = readFileSync(new URL("./check-seo-artifacts.mjs", import.meta.url), "utf8");
  const metadata = readFileSync(new URL("../src/lib/seo-metadata.ts", import.meta.url), "utf8");
  const hubRoute = readFileSync(new URL("../src/routes/tools/$category/index.tsx", import.meta.url), "utf8");
  const toolRoute = readFileSync(new URL("../src/routes/tools/$category/$slug.tsx", import.meta.url), "utf8");
  const toolShell = readFileSync(new URL("../src/components/tools/tool-shell.tsx", import.meta.url), "utf8");
  const content = readFileSync(new URL("../src/lib/accessibility-discovery.ts", import.meta.url), "utf8");
  const blogRoute = readFileSync(new URL("../src/routes/blog.$slug.tsx", import.meta.url), "utf8");
  const blogArticles = readFileSync(new URL("../src/data/blog-articles.ts", import.meta.url), "utf8");
  const allGuides = readFileSync(new URL("../src/routes/blog.all-guides.tsx", import.meta.url), "utf8");
  const studioGuide = readFileSync(new URL("../src/components/blog/accessibility-studio-guide.tsx", import.meta.url), "utf8");
  const categoryData = readFileSync(new URL("../src/data/categories.ts", import.meta.url), "utf8");
  const robots = readFileSync(new URL("../public/robots.txt", import.meta.url), "utf8");
  const sitemap = readFileSync(new URL("../public/sitemap-accessibility.xml", import.meta.url), "utf8");

  assert.ok(generator.includes('"public/sitemap-accessibility.xml", "accessibilitySitemap"'));
  assert.ok(generator.includes('const accessibilityTools = tools.filter((tool) => tool.category === "accessibility")'));
  assert.ok(generator.includes('"/tools/accessibility"'));
  assert.ok(generator.includes('"/sitemap-accessibility.xml"'));
  assert.ok(robots.includes("Sitemap: https://envtools.store/sitemap-accessibility.xml"));
  assert.equal((sitemap.match(/<url>/g) ?? []).length, 9);
  assert.ok(!sitemap.includes("-generator") && !sitemap.includes("-helper"));
  assert.ok(hubRoute.includes("ACCESSIBILITY_HUB_CONTENT.description"), "Accessibility search description must remain in route metadata.");
  assert.ok(hubRoute.includes("accessibilityHubSchema(description, publicTools)"), "Accessibility CollectionPage metadata must remain enabled.");
  assert.ok(!hubRoute.includes("AccessibilityCategoryDiscovery") && !hubRoute.includes("AiCategoryDiscovery"), "Accessibility and AI categories must use the standard tool-card UI without discovery panels.");
  assert.ok(!hubRoute.includes("components/tools/accessibility-discovery") && !hubRoute.includes("components/tools/ai-category-discovery"), "Category routes must not import long-form discovery panels.");
  assert.ok(hubRoute.includes('<h1 className="text-3xl font-bold text-accent">{meta?.name ?? category}</h1>'), "Accessibility and AI must use the normal category name.");
  assert.ok(hubRoute.includes('<p className="mt-1 block text-sm leading-6 text-muted max-w-3xl">{meta?.description ?? "Tools in this category."}</p>'), "Accessibility and AI category descriptions must be visible like other categories.");
  assert.ok(hubRoute.includes('{meta?.blurb ? <p className="mt-2 text-sm font-medium text-accent">{meta.blurb}</p> : null}'), "Accessibility and AI category blurbs must use the shared visible header.");
  assert.ok(hubRoute.includes('<ToolCard key={tool.id} tool={tool} />'), "Accessibility and AI must retain the shared enV tool cards.");
  assert.ok(!hubRoute.includes("Accessibility Testing & WCAG 2.2 Studios"), "Accessibility must use the standard category title.");
  assert.ok(hubRoute.includes('<p className="mt-1 block text-sm leading-6 text-muted max-w-3xl">{meta?.description ?? "Tools in this category."}</p>'), "Video must use the shared category description in its visible header.");
  assert.ok(hubRoute.includes("VIDEO_CATEGORY_CONTENT.description"), "The full Video SEO description must remain available to page metadata.");

  assert.ok(hubRoute.includes('meta.description + " Browse available "'), "AI category description must remain available to search metadata.");
  assert.ok(hubRoute.includes('categorySchema(meta.name + " tools", description, "/tools/" + params.category, publicTools.slice(0, 6))'), "AI category CollectionPage structured data must remain enabled.");
  assert.ok(!toolRoute.includes("AccessibilityStudioDiscovery"), "Individual Accessibility Studio pages must not mount the SEO guide panel.");
  assert.ok(toolRoute.includes("ACCESSIBILITY_STUDIO_CONTENT[tool.id]?.seoDescription"), "Canonical Studio descriptions must remain in search metadata.");
  assert.ok(toolRoute.includes("robots: " + '"noindex,follow"'));
  assert.ok(metadata.includes('featureList: ACCESSIBILITY_STUDIO_CONTENT[tool.id].capabilities'), "Verified Studio capabilities must remain in SoftwareApplication metadata.");
  assert.ok(!metadata.includes('appendFaqPageSchema(toolSchema(tool), faqs)'), "Hidden Studio FAQs must not be published as visible-page structured data.");
  assert.ok(!metadata.includes('appendFaqPageSchema(base, ACCESSIBILITY_HUB_CONTENT.faqs)'), "Hidden hub FAQs must not be published as visible-page structured data.");
  assert.match(content, /APCA is (?:an additional perceptual measure; it is not|supplementary perceptual guidance, not) a WCAG 2.2 success criterion/);
  assert.ok(toolRoute.includes("mode ?? accessibilityRedirectModeFromToolId(slug)") && toolRoute.includes("op ?? accessibilityOperationFromToolId(slug)"), "Legacy accessibility routes must preserve the selected mode and operation when they resolve to the canonical Studio.");
  assert.ok(toolRoute.includes("accessibilityRedirectModeFromToolId(slug)"), "Color-vision and other legacy aliases must preserve the intended workflow mode when redirecting to a canonical Studio.");
  assert.ok(seoCheck.includes("expectedAccessibilitySitemapUrls"));
  const fullAudit = readFileSync(new URL("./audit-full-public-discovery.mjs", import.meta.url), "utf8");
  assert.ok(fullAudit.includes('["public/sitemap-accessibility.xml", artifacts.accessibilitySitemap]'), "The rendered discovery crawl must verify the dedicated sitemap file.");
  assert.ok(fullAudit.includes("ACCESSIBILITY_STUDIO_CONTENT[tool.id]?.seoDescription"), "Rendered discovery audit must expect the canonical Studio description.");

  assert.ok(toolShell.includes("const discoveryDescription = offlineAwareToolDescription(tool);"), "Accessibility and AI product summaries must use the regular offline-aware tool description.");
  assert.ok(!toolShell.includes("AccessibilityStudioDiscovery") && !toolShell.includes("components/tools/accessibility-discovery"), "Individual Accessibility tool pages must not mount the long-form discovery panel.");
  assert.ok(!toolShell.includes("AiCategoryDiscovery") && !toolShell.includes("components/tools/ai-category-discovery"), "Individual AI tool pages must not mount category explainer content.");
  assert.ok(blogArticles.includes('slug: "accessibility-studios-guide"'), "The Accessibility category discovery copy must have a dedicated guide.");
  assert.ok(blogArticles.includes('slug: "ai-micro-tools-guide"'), "The AI category description must have a dedicated guide.");
  assert.ok(blogArticles.includes("ACCESSIBILITY_HUB_CONTENT.intro") && blogArticles.includes("ACCESSIBILITY_HUB_CONTENT.faqs"), "The Accessibility overview and FAQs must be retained in the category guide.");
  assert.ok(blogArticles.includes("ACCESSIBILITY_HUB_CLUSTERS") && blogArticles.includes("accessibilityStudioLinks"), "All Accessibility Studio clusters must link to their full guide and tool.");
  assert.ok(blogArticles.includes("aiCategory?.description") && blogArticles.includes("aiCategory?.blurb"), "The AI category's description and blurb must be preserved in the guide.");
  assert.ok(content.includes("ACCESSIBILITY_HUB_CONTENT") && content.includes("ACCESSIBILITY_HUB_CLUSTERS") && content.includes("ACCESSIBILITY_STUDIO_CONTENT"), "The underlying Accessibility discovery data must remain intact.");
  assert.ok(categoryData.includes('id: "ai"'), "The AI category registry entry must remain intact.");
  assert.ok(allGuides.includes('article.kind === "category-guide"'), "The all-guides directory must surface category guides.");
  assert.ok(blogRoute.includes("AccessibilityStudioGuide tool={tool}"), "Each Accessibility Studio reference must render on its Blogs & Guides page.");
  assert.ok(blogRoute.includes('slug: "ai-micro-tools-guide"'), "AI user guides must link to the AI category guide.");
  assert.ok(blogRoute.includes("withFaqPageSchema(schema, visibleFaqs)"), "Accessibility FAQ structured data must follow the FAQ content to visible guide pages.");
  assert.ok(blogRoute.includes("section.faqs ?? []"), "Category-guide FAQ schema must use the same FAQs as the rendered article.");
  for (const field of ["copy.answer", "guide.intro", "guide.howTo", "copy.capabilities", "copy.criteria", "guide.useCases", "guide.examples", "guide.limitations", "guide.privacy", "copy.faqs", "guide.faqs"]) {
    assert.ok(studioGuide.includes(field), "The Accessibility Studio guide must retain " + field + ".");
  }

});
