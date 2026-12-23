#!/usr/bin/env node
/**
 * Browser-level regression test for the public "Read the full guide" links.
 * It follows a real catalogue link and confirms the matching guide route renders.
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const baseUrl = new URL(process.env.BLOG_GUIDE_BASE_URL || "http://127.0.0.1:8080");

const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
const browser = await chromium.launch({
  headless: true,
  ...(executablePath ? { executablePath } : {}),
});
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  const indexResponse = await page.goto(new URL("/blog", baseUrl).href, {
    waitUntil: "domcontentloaded",
    timeout: 30_000,
  });
  assert.equal(indexResponse?.status(), 200, "The Blogs & Guides index must load successfully.");
  for (const categoryGuidePath of ["/blog/accessibility-studios-guide", "/blog/ai-micro-tools-guide"]) {
    assert.equal(
      await page.locator('a[href="' + categoryGuidePath + '"]').count(),
      1,
      "The Blogs & Guides index must directly link to category guide " + categoryGuidePath,
    );
  }
  assert.equal(
    await page.locator("details > summary").filter({ hasText: /browse all/i }).count(),
    0,
    "The Blogs & Guides index must not render a duplicate Browse all accordion.",
  );
  const sitemapResponse = await page.request.get(new URL("/sitemap.xml", baseUrl).href, { timeout: 30_000 });
  assert.equal(sitemapResponse.status(), 200, "The public sitemap must load so every category route can be checked.");
  const sitemapXml = await sitemapResponse.text();
  const categoryPaths = [...sitemapXml.matchAll(/<loc>https?:\/\/[^<]+(\/tools\/[a-z0-9-]+\/?)<\/loc>/gi)]
    .map((match) => match[1].replace(/\/$/, ""))
    .filter((path, index, all) => path !== "/tools" && all.indexOf(path) === index)
    .sort();
  assert.ok(categoryPaths.length >= 20, `Expected the sitemap to expose the category routes; found ${categoryPaths.length}.`);
  for (const categoryPath of categoryPaths) {
    const categoryResponse = await page.goto(new URL(categoryPath, baseUrl).href, {
      waitUntil: "domcontentloaded",
      timeout: 30_000,
    });
    assert.equal(categoryResponse?.status(), 200, `The ${categoryPath} category must load successfully.`);
    if (categoryPath === "/tools/accessibility" || categoryPath === "/tools/ai") {
      const visiblePageText = await page.locator("body").innerText();
      const categoryCopy = categoryPath === "/tools/accessibility"
        ? {
            name: "Accessibility",
            description: "Review websites, documents and interfaces for common accessibility issues, then use practical checks to improve readability and access.",
            blurb: "Check contrast, labels and keyboard access.",
            expectedAfterMore: 8,
          }
        : {
            name: "AI micro-tools",
            description: "Draft and refine short text such as titles, bios, captions and prompts. Each tool explains whether it uses local templates or optional AI assistance.",
            blurb: "Draft and improve short-form content.",
            expectedAfterMore: 12,
          };
      assert.equal(await page.getByRole("heading", { level: 1, name: categoryCopy.name, exact: true }).count(), 1, "The " + categoryCopy.name + " category must use its normal category heading.");
      assert.ok(visiblePageText.includes(categoryCopy.description), "The " + categoryCopy.name + " category description must be visible.");
      assert.ok(visiblePageText.includes(categoryCopy.blurb), "The " + categoryCopy.name + " category summary must be visible.");
      assert.ok(!visiblePageText.includes("Accessibility guides, Studio descriptions and WCAG references"), "The Accessibility overview panel must not render on the category interface.");
      assert.ok(!visiblePageText.includes("About enV AI micro-tools"), "The AI explainer panel must not render on the category interface.");
      const categoryCards = page.locator("main a.group.flex.flex-col.rounded-xl");
      assert.equal(await categoryCards.count(), 6, "The " + categoryCopy.name + " category must use the shared six-card first view.");
      const seeMore = page.getByRole("button", { name: /see more tools/i });
      assert.equal(await seeMore.count(), 1, "The " + categoryCopy.name + " category must use the shared See more control.");
      await seeMore.click();
      assert.equal(await categoryCards.count(), categoryCopy.expectedAfterMore, "The " + categoryCopy.name + " category See more control must reveal the next batch of shared cards.");
    }
    assert.equal(
      await page.locator("details > summary").filter({ hasText: /browse all/i }).count(),
      0,
      `${categoryPath} must not render a duplicate Browse all accordion.`,
    );
    if (categoryPath === "/tools/video") {
      assert.equal(await page.locator("#video-tools-search").count(), 0, "The Video category must not use a separate search-directory layout.");
      const videoCards = page.locator("main a.group.flex.flex-col.rounded-xl");
      assert.equal(await videoCards.count(), 6, "The Video category must begin with the shared six-card category grid.");
      const seeMore = page.getByRole("button", { name: /see more tools/i });
      assert.equal(await seeMore.count(), 1, "The Video category must use the shared See more control.");
      await seeMore.click();
      assert.equal(await videoCards.count(), 12, "See more must reveal the next six Video tool cards.");
      for (const hiddenCopy of ["Find the right video tool", "Processing and privacy", "Video export presets by platform", "Browse all video tools by task cluster", "Video tools: common questions"]) {
        assert.equal(await page.getByText(hiddenCopy, { exact: true }).count(), 0, "Video hub must not display SEO explainer copy: " + hiddenCopy);
      }
    }
  }
  const restoredBlogResponse = await page.goto(new URL("/blog", baseUrl).href, {
    waitUntil: "domcontentloaded",
    timeout: 30_000,
  });
  assert.equal(restoredBlogResponse?.status(), 200, "The Blogs & Guides index must reload after category checks.");
  assert.equal(
    await page.getByRole("button", { name: /load more guides/i }).count(),
    1,
    "The Blogs & Guides index must retain its existing Load more guides control.",
  );

  await page.getByRole("link", { name: "All tool guides", exact: true }).waitFor({ state: "visible" });
  for (const articlePath of [
    "/blog/a-more-private-way-to-use-online-tools",
    "/blog/designing-tools-that-feel-simple",
    "/blog/how-env-tokens-are-designed-to-work",
    "/blog/offline-tools-and-wallet-safety",
  ]) {
    assert.equal(
      await page.locator('a[href="' + articlePath + '"]').count(),
      1,
      "The default Blogs & Guides page must provide a direct internal link to " + articlePath,
    );
  }

  const directoryResponse = await page.goto(new URL("/blog/all-guides", baseUrl).href, {
    waitUntil: "domcontentloaded",
    timeout: 30_000,
  });
  assert.equal(directoryResponse?.status(), 200, "The complete guide directory must return HTTP 200.");
  await page.getByRole("heading", { name: "All enV guides", exact: true }).waitFor({ timeout: 15_000 });
  for (const categoryGuidePath of ["/blog/accessibility-studios-guide", "/blog/ai-micro-tools-guide"]) {
    assert.equal(
      await page.locator('a[href="' + categoryGuidePath + '"]').count(),
      1,
      "The All enV Guides directory must include category guide " + categoryGuidePath,
    );
  }
  const directoryLinks = page.locator('a[href^="/blog/tool-"]');
  assert.ok(
    await directoryLinks.count() >= 5_000,
    "The crawlable directory must link to the full canonical guide catalogue, not only the first visible page.",
  );
  for (const guidePath of [
    "/blog/tool-apple-music-caption-generator",
    "/blog/tool-ascii-formatter",
    "/blog/tool-base64-converter",
  ]) {
    assert.equal(
      await page.locator('a[href="' + guidePath + '"]').count(),
      1,
      "The all-guides directory must expose a direct internal link to " + guidePath,
    );
  }

  for (const categoryGuide of [
    { path: "/blog/accessibility-studios-guide", heading: "Accessibility Studios: a practical WCAG 2.2 guide", section: "Eight focused Studios for practical accessibility work" },
    { path: "/blog/ai-micro-tools-guide", heading: "enV AI micro-tools: what they do and how to choose them", section: "What the AI micro-tools cover" },
  ]) {
    const categoryGuideResponse = await page.goto(new URL(categoryGuide.path, baseUrl).href, {
      waitUntil: "domcontentloaded",
      timeout: 30_000,
    });
    assert.equal(categoryGuideResponse?.status(), 200, "Category guide must return HTTP 200: " + categoryGuide.path);
    await page.getByRole("heading", { name: categoryGuide.heading, exact: true }).waitFor({ timeout: 15_000 });
    await page.getByRole("heading", { name: categoryGuide.section, exact: true }).waitFor({ timeout: 15_000 });
  }

  for (const studioId of [
    "contrast-checker",
    "alt-text-checker",
    "focus-state-checker",
    "text-readability-checker",
    "aria-checker",
    "motion-checker",
    "keyboard-navigation-checker",
    "form-checker",
  ]) {
    const studioGuidePath = "/blog/tool-" + studioId;
    const studioGuideResponse = await page.goto(new URL(studioGuidePath, baseUrl).href, {
      waitUntil: "domcontentloaded",
      timeout: 30_000,
    });
    assert.equal(studioGuideResponse?.status(), 200, "Accessibility Studio guide must return HTTP 200: " + studioGuidePath);
    await page.getByRole("heading", { name: "Relevant WCAG 2.2 success criteria", exact: true }).waitFor({ timeout: 15_000 });
    await page.getByRole("heading", { name: "Practical use cases", exact: true }).waitFor({ timeout: 15_000 });
    await page.getByRole("heading", { name: "Common questions", exact: true }).waitFor({ timeout: 15_000 });
  }

  const accessibilityToolPage = await page.goto(new URL("/tools/accessibility/color-contrast-studio", baseUrl).href, {
    waitUntil: "domcontentloaded",
    timeout: 30_000,
  });
  assert.equal(accessibilityToolPage?.status(), 200, "The Accessibility Studio tool page must return HTTP 200.");
  const accessibilityToolPageText = await page.locator("body").innerText();
  assert.ok(!accessibilityToolPageText.includes("Accessibility reference and Studio guidance"), "The detailed Studio reference must not appear on the tool interface.");

  const aiCategoryResponse = await page.goto(new URL("/tools/ai", baseUrl).href, {
    waitUntil: "domcontentloaded",
    timeout: 30_000,
  });
  assert.equal(aiCategoryResponse?.status(), 200, "The AI category must return HTTP 200.");
  const aiToolHref = await page.locator('a[href^="/tools/ai/"]').first().getAttribute("href");
  assert.ok(aiToolHref, "The AI category must expose at least one individual tool link.");
  const aiToolResponse = await page.goto(new URL(aiToolHref, baseUrl).href, {
    waitUntil: "domcontentloaded",
    timeout: 30_000,
  });
  assert.equal(aiToolResponse?.status(), 200, "An individual AI tool page must return HTTP 200.");
  const aiToolPageText = await page.locator("body").innerText();
  assert.ok(!aiToolPageText.includes("About enV AI micro-tools"), "The AI category explainer must not appear on individual AI tool interfaces.");
  assert.ok(!aiToolPageText.includes("Explore the AI category guide"), "The AI user-guide navigation must stay on Blogs & Guides pages, not tool interfaces.");

  const sceneStudioResponse = await page.goto(new URL("/tools/video/scene-studio", baseUrl).href, {
    waitUntil: "domcontentloaded",
    timeout: 30_000,
  });
  assert.equal(sceneStudioResponse?.status(), 200, "Scene Studio must return HTTP 200.");
  await page.getByRole("heading", { name: "What this tool does", exact: true }).waitFor({ timeout: 15_000 });
  assert.ok((await page.locator("body").innerText()).includes("Make animated scenes from a prompt or JSON."), "Scene Studio must show its shared tool description.");
  const sceneGuide = page.getByRole("link", { name: /read the full guide/i });
  assert.equal(await sceneGuide.count(), 1, "Scene Studio must expose the shared full-guide link.");
  assert.equal(await sceneGuide.getAttribute("href"), "/blog/tool-scene-studio", "Scene Studio must link to its own complete guide.");
  const relatedHeading = page.getByRole("heading", { name: "Related tools", exact: true });
  await relatedHeading.waitFor({ timeout: 15_000 });
  const relatedSection = page.locator("section").filter({ has: relatedHeading });
  const sceneRelatedCards = relatedSection.locator('a[href^="/tools/video/"]');
  assert.ok(await sceneRelatedCards.count() >= 3, "Scene Studio must restore its related-tool recommendations.");
  const firstRelatedCardDescription = sceneRelatedCards.first().locator("span.mt-1.block.text-xs.text-muted");
  assert.equal(await firstRelatedCardDescription.count(), 1, "Video related-tool cards must include the shared description text.");

  const backToBlog = await page.goto(new URL("/blog", baseUrl).href, {
    waitUntil: "domcontentloaded",
    timeout: 30_000,
  });
  assert.equal(backToBlog?.status(), 200, "The Blogs & Guides index must reload after the directory check.");

  async function assertFiltersShareOneRow(width, label) {
    await page.setViewportSize({ width, height: 844 });
    const category = page.locator('select[aria-label="Filter by category"]');
    const status = page.locator('select[aria-label="Filter by status"]');
    await category.waitFor({ state: "visible" });
    await status.waitFor({ state: "visible" });
    const [categoryBox, statusBox] = await Promise.all([category.boundingBox(), status.boundingBox()]);
    assert.ok(categoryBox && statusBox, `${label}: both filters must have a visible layout box.`);
    assert.ok(Math.abs(categoryBox.y - statusBox.y) < 2, `${label}: category and status filters must stay on the same row.`);
    const customArrows = await page.locator(
      'label:has(select[aria-label="Filter by category"]) svg, label:has(select[aria-label="Filter by status"]) svg',
    ).count();
    assert.equal(customArrows, 0, `${label}: use the native dropdown arrow without a duplicate custom chevron.`);
  }

  await assertFiltersShareOneRow(390, "Mobile");
  await assertFiltersShareOneRow(1280, "Desktop");
  await page.setViewportSize({ width: 390, height: 844 });

  const guideLink = page
    .locator('a[href^="/blog/tool-"]')
    .filter({ hasText: /Read the full guide/i })
    .first();
  await guideLink.waitFor({ state: "visible", timeout: 15_000 });
  assert.equal(
    await page.getByText("math matrix determinant", { exact: true }).count(),
    0,
    "Tool cards must not show a raw keyword-fragment description.",
  );

  const href = await guideLink.getAttribute("href");
  assert.ok(href, "A visible guide entry must expose a destination URL.");
  assert.match(href, /^\/blog\/tool-[a-z0-9-]+$/i, "The guide link must target an individual tool reference.");
  const targetUrl = new URL(href, baseUrl);

  // Open the same guide in a clean tab too. This separates a bad route render
  // from any issue specific to tapping the link on the catalogue page.
  const directPage = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const directResponse = await directPage.goto(targetUrl.href, {
    waitUntil: "domcontentloaded",
    timeout: 30_000,
  });
  const directProbe = {
    status: directResponse?.status() ?? null,
    url: directPage.url(),
    title: await directPage.title().catch(() => ""),
    headings: await directPage.locator("h1, h2, h3").allInnerTexts().catch(() => []),
    visibleBody: (await directPage.locator("body").innerText().catch(() => "")).slice(0, 1_000),
  };
  console.log("Direct URL guide probe:", JSON.stringify(directProbe));
  assert.equal(directResponse?.status(), 200, `The direct guide route must return HTTP 200: ${href}`);
  await directPage.getByRole("heading", { name: /documentation and usage guide/i }).waitFor({ timeout: 15_000 });
  assert.equal(
    await directPage.getByRole("link", { name: "All documentation", exact: true }).count(),
    0,
    "An individual tool guide must not repeat the All documentation navigation already provided by its breadcrumb.",
  );
  assert.equal(
    await directPage.getByRole("link", { name: "Blogs & Guides", exact: true }).count(),
    1,
    "The individual guide must retain its Blogs & Guides breadcrumb.",
  );
  assert.equal(
    await directPage.getByText("math matrix determinant", { exact: true }).count(),
    0,
    "Tool guide content must not display a raw keyword-fragment description.",
  );
  assert.equal(
    await directPage.getByText(
      "Use 2×2 Matrix Determinant Calculator to calculate results from the values you enter. Confirm the field labels, units, and assumptions, then check the output before relying on it.",
      { exact: true },
    ).count(),
    1,
    "The guide summary must be clear without being repeated verbatim in the body.",
  );
  await directPage.getByRole("heading", { name: "When to use this tool" }).waitFor({ timeout: 15_000 });
  await directPage.getByRole("heading", { name: "Troubleshooting" }).waitFor({ timeout: 15_000 });
  await directPage.close();

  // TanStack Router performs an in-app navigation here. A browser document-navigation
  // response is not guaranteed, so assert the URL and rendered destination instead;
  // directPage above independently verifies the same URL returns HTTP 200 on refresh.
  // Surface the actual rendered destination when this regression test catches a
  // route that changes the URL but renders an error or the wrong page.
  const diagnostics = async () => ({
    requestedHref: href,
    finalUrl: page.url(),
    title: await page.title().catch(() => ""),
    headings: await page.locator("h1, h2, h3").allInnerTexts().catch(() => []),
    visibleBody: (await page.locator("body").innerText().catch(() => "")).slice(0, 2_500),
    pageErrors,
  });
  try {
    const guideUrlPromise = page.waitForFunction(
      ({ origin, pathname }) => window.location.origin === origin && window.location.pathname === pathname,
      { origin: targetUrl.origin, pathname: targetUrl.pathname },
      { timeout: 20_000 },
    );
    await guideLink.click();
    await guideUrlPromise;
    await page.getByRole("heading", { name: /documentation and usage guide/i }).waitFor({ timeout: 15_000 });
    await page.getByRole("heading", { name: "When to use this tool" }).waitFor({ timeout: 15_000 });
    await page.getByRole("heading", { name: "Troubleshooting" }).waitFor({ timeout: 15_000 });
    assert.equal(await page.getByText("Tool not found.", { exact: true }).count(), 0, "A listed tool must not open the not-found state.");
    assert.deepEqual(pageErrors, [], "Opening a guide must not trigger a client-side page error.");
  } catch (error) {
    console.error("Guide navigation diagnostics:", JSON.stringify(await diagnostics(), null, 2));
    throw error;
  }

  console.log(`PASS: Read the full guide navigated to ${href} and rendered the complete tool guide.`);

  // The article listing must also be addressable directly and remain correct on refresh.
  const directArticleIndex = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const directArticleIndexResponse = await directArticleIndex.goto(new URL("/blog?view=articles", baseUrl).href, {
    waitUntil: "domcontentloaded",
    timeout: 30_000,
  });
  assert.equal(directArticleIndexResponse?.status(), 200, "The direct article-listing URL must return HTTP 200.");
  await directArticleIndex.getByRole("heading", { name: "Articles & category guides", exact: true }).waitFor({ timeout: 15_000 });
  await directArticleIndex.close();

  // Verify article detail URLs both load directly and open through the visible action.
  // Return through the guide's in-app navigation so the next interaction follows
  // the same hydrated client-side journey a reader uses.
  await page.getByRole("link", { name: "Blogs & Guides", exact: true }).click();
  await page.waitForFunction(
    ({ origin }) => window.location.origin === origin
      && window.location.pathname.replace(/\/$/, "") === "/blog"
      && window.location.search === "",
    { origin: baseUrl.origin },
    { timeout: 15_000 },
  );
  // The articles listing's direct URL was independently probed above for HTTP 200.
  // The visible action uses TanStack client navigation, so validate its URL state
  // rather than waiting for a document-navigation response that is not emitted.
  // A transient bottom toast or the sticky mobile header can briefly cover the
  // link after the guide page returns. Activate the link in the DOM; the URL
  // and rendered heading assertions below still verify the real navigation.
  await page.getByRole("link", { name: "Browse articles and guides", exact: true }).evaluate((element) => element.click());
  await page.waitForFunction(
    ({ origin }) => window.location.origin === origin
      && window.location.pathname.replace(/\/$/, "") === "/blog"
      && new URLSearchParams(window.location.search).get("view") === "articles",
    { origin: baseUrl.origin },
    { timeout: 15_000 },
  );
  await page.getByRole("heading", { name: "Articles & category guides", exact: true }).waitFor({ timeout: 15_000 });
  const articleLink = page.getByRole("link", { name: /Read article/i }).first();
  await articleLink.waitFor({ state: "visible", timeout: 15_000 });
  const articleHref = await articleLink.getAttribute("href");
  assert.ok(articleHref, "A published article must expose a destination URL.");
  assert.match(articleHref, /^\/blog\/[a-z0-9-]+$/i, "The article action must target an individual article URL.");
  assert.doesNotMatch(articleHref, /^\/blog\/tool-/, "Article actions must not point to a tool guide.");
  assert.equal(await page.getByText(/\b\d+\s*min(?:ute)?s?\s+read\b/i).count(), 0, "Article cards must not show estimated reading time.");

  const articleUrl = new URL(articleHref, baseUrl);
  const directArticlePage = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const directArticleResponse = await directArticlePage.goto(articleUrl.href, {
    waitUntil: "domcontentloaded",
    timeout: 30_000,
  });
  assert.equal(directArticleResponse?.status(), 200, `The direct article route must return HTTP 200: ${articleHref}`);
  await directArticlePage.getByRole("heading", {
    name: "A privacy-first approach to everyday online tools",
    exact: true,
  }).waitFor({ timeout: 15_000 });
  assert.equal(await directArticlePage.getByText(/\b\d+\s*min(?:ute)?s?\s+read\b/i).count(), 0, "Article detail pages must not show estimated reading time.");
  await directArticlePage.close();

  // The card exposes a normal crawlable href. Confirm it resolves to the
  // same canonical article URL that was opened successfully in a fresh page above.
  const renderedArticleHref = await articleLink.evaluate((element) => (element instanceof HTMLAnchorElement ? element.href : ""));
  assert.equal(renderedArticleHref, articleUrl.href, "The visible Read article link must resolve to the verified canonical article URL.");
  assert.deepEqual(pageErrors, [], "Browsing the tool guide and article listing must not trigger client-side page errors.");
  console.log(`PASS: Read article exposes crawlable URL ${articleHref}; the target returned HTTP 200 and rendered the article page.`);
} finally {
  await browser.close();
}
