import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import {
  ACCESSIBILITY_HUB_CLUSTERS,
  ACCESSIBILITY_HUB_CONTENT,
  ACCESSIBILITY_STUDIO_CONTENT,
  ACCESSIBILITY_STUDIO_PEERS,
  accessibilityPeerStudioIds,
} from "./accessibility-discovery.ts";
import { ACCESSIBILITY_STUDIO_GUIDES, accessibilityStudioGuideForId } from "./accessibility-studio-guides.ts";
import { getToolsByCategory } from "./registry.ts";
import { accessibilityHubSchema, accessibilityStudioSchema, canonicalToolPath } from "./seo-metadata.ts";

const expectedStudioIds = [
  "contrast-checker",
  "alt-text-checker",
  "focus-state-checker",
  "text-readability-checker",
  "aria-checker",
  "motion-checker",
  "keyboard-navigation-checker",
  "form-checker",
];

test("Accessibility discovery content covers the eight canonical Studios exactly once", () => {
  assert.deepEqual(Object.keys(ACCESSIBILITY_STUDIO_CONTENT).sort(), [...expectedStudioIds].sort());
  const clusterIds = ACCESSIBILITY_HUB_CLUSTERS.flatMap((cluster) => [...cluster.studioIds]);
  assert.equal(clusterIds.length, 8);
  assert.deepEqual([...clusterIds].sort(), [...expectedStudioIds].sort());
  assert.equal(new Set(clusterIds).size, 8);
  assert.equal(ACCESSIBILITY_HUB_CLUSTERS.length, 4);
});

test("each canonical Studio has distinct, concise search metadata and a self-contained answer", () => {
  const titles = new Set<string>();
  for (const [id, copy] of Object.entries(ACCESSIBILITY_STUDIO_CONTENT)) {
    assert.ok(copy.seoTitle.length >= 50 && copy.seoTitle.length <= 60, id + " SEO title must be 50–60 characters as specified by the research brief");
    assert.ok(!titles.has(copy.seoTitle), id + " must not share a canonical page title");
    titles.add(copy.seoTitle);
    assert.ok(copy.seoDescription.length <= 160, id + " meta description should be bounded");
    const words = copy.answer.trim().split(/\s+/).length;
    assert.ok(words >= 40 && words <= 70, id + " direct answer should remain concise and independently useful");
    assert.ok(copy.capabilities.length >= 3);
    const featureWords = copy.capabilities.reduce((sum, feature) => sum + feature.trim().split(/\s+/).filter(Boolean).length, 0);
    assert.ok(featureWords >= 100 && featureWords <= 200, id + " verified feature details must total 100–200 words");
    assert.ok(copy.criteria.length > 0);
    assert.ok(copy.faqs.length >= 2);
  }
});

test("hub metadata and Text Studio scoring match the research and implemented controls", () => {
  const wordCount = (value: string) => value.trim().split(/\s+/).filter(Boolean).length;
  assert.ok(ACCESSIBILITY_HUB_CONTENT.title.length >= 50 && ACCESSIBILITY_HUB_CONTENT.title.length <= 60);
  assert.ok(wordCount(ACCESSIBILITY_HUB_CONTENT.intro) >= 60 && wordCount(ACCESSIBILITY_HUB_CONTENT.intro) <= 90);
  const textCopy = ACCESSIBILITY_STUDIO_CONTENT["text-readability-checker"];
  const textGuide = accessibilityStudioGuideForId("text-readability-checker");
  assert.match(textCopy.answer, /Gunning Fog/i);
  assert.ok(textCopy.capabilities.some((item) => /Gunning Fog/i.test(item)));
  assert.ok(textCopy.capabilities.some((item) => /fluid font-size scale CSS/i.test(item)));
  assert.ok(textCopy.capabilities.some((item) => /line-height scale CSS/i.test(item)));
  assert.ok(textCopy.capabilities.some((item) => /px and rem font sizes using an editable root size/i.test(item)));
  assert.ok(textCopy.capabilities.some((item) => /compare two English drafts side by side/i.test(item)));
  assert.ok(textGuide?.howTo.some((step) => /root font size in px/i.test(step)));
  assert.ok(textGuide?.howTo.some((step) => /320 CSS pixels/i.test(step)));
  assert.ok(textGuide?.examples.some((example) => /1rem/.test(example.input) && /16px/.test(example.expectedOutput) && /1rem/.test(example.expectedOutput)));
  assert.ok(textCopy.capabilities.some((item) => /1\.4\.12|text-spacing values/i.test(item)));
  assert.ok(textGuide?.howTo.some((step) => /Gunning Fog/i.test(step)));
  assert.ok(textGuide?.howTo.some((step) => /fluid font-size scale CSS/i.test(step) && /line-height scale CSS/i.test(step)));
  assert.ok(textGuide?.howTo.some((step) => /SC 1\.4\.12/i.test(step)));
  assert.ok(textGuide?.limitations.includes("syllable heuristic"));
  assert.ok(textGuide?.faqs.some((faq) => /Gunning Fog/i.test(faq.question)));
});

test("Accessibility marketing copy avoids unsupported account and pricing claims", async () => {
  const tools = getToolsByCategory("accessibility");
  const copy = [
    ACCESSIBILITY_HUB_CONTENT.title,
    ACCESSIBILITY_HUB_CONTENT.description,
    ACCESSIBILITY_HUB_CONTENT.intro,
    ...ACCESSIBILITY_HUB_CONTENT.faqs.flatMap((faq) => [faq.question, faq.answer]),
    ...Object.values(ACCESSIBILITY_STUDIO_CONTENT).flatMap((studio) => [
      studio.seoTitle, studio.seoDescription, studio.answer,
      ...studio.capabilities,
      ...studio.faqs.flatMap((faq) => [faq.question, faq.answer]),
    ]),
    ...Object.values(ACCESSIBILITY_STUDIO_GUIDES).flatMap((guide) => [
      guide.intro, ...guide.howTo, ...guide.useCases,
      ...guide.examples.flatMap((example) => [example.title, example.input, example.expectedOutput, example.note]),
      guide.limitations, guide.privacy,
      ...guide.faqs.flatMap((faq) => [faq.question, faq.answer]),
    ]),
    ...tools.map((tool) => tool.description),
  ].join(" ");
  assert.doesNotMatch(copy, /\bfree\b|no account|no login|free features/i);
  assert.doesNotMatch(copy, /nothing is uploaded|nothing was uploaded|no upload/i);
  const engineSource = await readFile(new URL("../components/engines/accessibility-engine.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(engineSource, /\bfree\b|no account|no login|free features/i);
  assert.doesNotMatch(engineSource, /nothing is uploaded|nothing was uploaded|no upload/i);
  assert.match(engineSource, /function ColorVisionPaletteGenerator/);
  assert.match(engineSource, /Download CSS/);
  assert.match(engineSource, /Download JSON/);
  assert.match(engineSource, /function ColorVisionSafetyGuide/);
  assert.match(engineSource, /studioMode === "export" \? <>\s*<ColorTokenExport[\s\S]*?<ColorVisionPaletteGenerator/);
});

test("Accessibility FAQs and criteria carry explicit limitations rather than conformance claims", () => {
  assert.equal(ACCESSIBILITY_HUB_CONTENT.faqs.length, 4);
  assert.match(ACCESSIBILITY_HUB_CONTENT.faqs[0].answer, /No\./);
  assert.match(ACCESSIBILITY_STUDIO_CONTENT["contrast-checker"].answer, /not a WCAG success criterion/i);
  assert.ok(ACCESSIBILITY_STUDIO_CONTENT["contrast-checker"].capabilities.some((item) => /labelled CVD-aware starter palette/i.test(item)));
  const contrastGuide = accessibilityStudioGuideForId("contrast-checker");
  assert.ok(contrastGuide?.howTo.some((step) => /labelled starter palette/i.test(step)));
  assert.ok(ACCESSIBILITY_STUDIO_CONTENT["contrast-checker"].faqs.some((faq) => /color-vision starter palette/i.test(faq.question)));
  assert.match(ACCESSIBILITY_STUDIO_CONTENT["aria-checker"].answer, /approximation/i);
  assert.match(ACCESSIBILITY_STUDIO_CONTENT["text-readability-checker"].answer, /heuristics/i);
  assert.ok(Object.values(ACCESSIBILITY_STUDIO_CONTENT).every((copy) =>
    copy.faqs.every((faq) => faq.question.trim() && faq.answer.trim())
  ));
});

test("each Studio links to at most three relevant peer Studios", () => {
  const validIds = new Set(expectedStudioIds);
  for (const id of expectedStudioIds) {
    const peers = accessibilityPeerStudioIds(id);
    assert.ok(peers.length >= 2 && peers.length <= 3, id + " should have two or three contextual peers");
    assert.equal(new Set(peers).size, peers.length, id + " peer links should not repeat");
    assert.ok(!peers.includes(id), id + " must not link to itself");
    assert.ok(peers.every((peer) => validIds.has(peer)), id + " peer targets must be canonical Studios");
  }
  assert.equal(Object.keys(ACCESSIBILITY_STUDIO_PEERS).length, 8);
});

test("each Studio has a complete, verified research content brief", () => {
  const wordCount = (value: string) => value.trim().split(/\s+/).filter(Boolean).length;
  for (const id of expectedStudioIds) {
    const guide = accessibilityStudioGuideForId(id);
    const discovery = ACCESSIBILITY_STUDIO_CONTENT[id];
    assert.ok(guide, id + " must have its own content guide");
    assert.ok(wordCount(guide.intro) >= 50 && wordCount(guide.intro) <= 100, id + " intro must be 50–100 words");
    assert.ok(guide.howTo.length >= 4 && guide.howTo.length <= 6, id + " must have 4–6 accurate usage steps");
    const howToWords = guide.howTo.reduce((sum, step) => sum + wordCount(step), 0);
    assert.ok(howToWords >= 100 && howToWords <= 200, id + " usage steps must total 100–200 words");
    assert.ok(guide.useCases.length >= 3, id + " must cover role-specific use cases");
    const useCaseWords = guide.useCases.reduce((sum, item) => sum + wordCount(item), 0);
    assert.ok(useCaseWords >= 100 && useCaseWords <= 150, id + " use cases must total 100–150 words");
    assert.ok(guide.examples.length >= 2, id + " must provide concrete input/output examples");
    assert.ok(wordCount(guide.limitations) >= 60 && wordCount(guide.limitations) <= 120, id + " limitations must be explicit and useful");
    assert.ok(wordCount(guide.privacy) >= 40 && wordCount(guide.privacy) <= 80, id + " privacy scope must be specific");
    const faqs = [...discovery.faqs, ...guide.faqs];
    assert.ok(faqs.length >= 4 && faqs.length <= 8, id + " must render 4–8 FAQs");
    const faqWords = faqs.reduce((sum, faq) => sum + wordCount(faq.question) + wordCount(faq.answer), 0);
    assert.ok(faqWords >= 200 && faqWords <= 400, id + " FAQ content must total 200–400 words");
  }
  assert.equal(Object.keys(ACCESSIBILITY_STUDIO_GUIDES).length, 8);
});

test("every displayed WCAG criterion has an official WCAG 2.2 reference anchor", async () => {
  const componentSource = await readFile(new URL("../components/tools/accessibility-discovery.tsx", import.meta.url), "utf8");
  assert.match(componentSource, /https:\/\/www\.w3\.org\/TR\/WCAG22\/#/);
  const anchorIds = new Set([...componentSource.matchAll(/^\s*"([0-9]+\.[0-9]+\.[0-9]+)":/gm)].map((match) => match[1]));
  const referencedIds = new Set(Object.values(ACCESSIBILITY_STUDIO_CONTENT).flatMap((copy) => copy.criteria.map((criterion) => criterion.id)));
  for (const id of referencedIds) assert.ok(anchorIds.has(id), "Missing WCAG 2.2 anchor for " + id);
});

test("Accessibility structured data matches visible Studio and hub content", () => {
  const tools = getToolsByCategory("accessibility");
  assert.equal(tools.length, 8);
  for (const tool of tools) {
    const graph = accessibilityStudioSchema(tool)["@graph"] as Array<Record<string, any>>;
    const application = graph.find((node) => node["@type"] === "SoftwareApplication");
    const page = graph.find((node) => node["@type"] === "WebPage");
    const organization = graph.find((node) => node["@type"] === "Organization");
    const faq = graph.find((node) => node["@type"] === "FAQPage");
    const visibleFaqs = [...ACCESSIBILITY_STUDIO_CONTENT[tool.id].faqs, ...ACCESSIBILITY_STUDIO_GUIDES[tool.id].faqs];
    assert.ok(application, tool.id + " must retain its SoftwareApplication schema");
    assert.equal(application.applicationCategory, "DeveloperApplication");
    assert.equal(application.operatingSystem, "Web browser");
    assert.ok(Array.isArray(application.featureList) && application.featureList.length >= 3);
    assert.deepEqual(application.featureList, ACCESSIBILITY_STUDIO_CONTENT[tool.id].capabilities);
    assert.equal(application.aggregateRating, undefined, tool.id + " must not publish fabricated AggregateRating data");
    assert.equal(application.review, undefined, tool.id + " must not publish self-serving review markup");
    assert.ok(page && page.mainEntity?.["@id"] === application["@id"], tool.id + " WebPage must reference its SoftwareApplication");
    assert.ok(graph.some((node) => node["@type"] === "BreadcrumbList"), tool.id + " must have a breadcrumb graph");
    assert.ok(organization?.["@id"], tool.id + " schema must include the canonical Organization");
    assert.ok(faq && Array.isArray(faq.mainEntity), tool.id + " must publish FAQPage structured data");
    assert.equal(faq.mainEntity.length, visibleFaqs.length, tool.id + " FAQ schema must match the visible FAQ set");
    assert.deepEqual(faq.mainEntity.map((item: any) => item.name), visibleFaqs.map((item) => item.question));
  }
  const hubGraph = accessibilityHubSchema(ACCESSIBILITY_HUB_CONTENT.description, tools)["@graph"] as Array<Record<string, any>>;
  const hubFaq = hubGraph.find((node) => node["@type"] === "FAQPage");
  const hubPage = hubGraph.find((node) => node["@type"] === "WebPage");
  assert.equal(hubFaq?.mainEntity?.length, ACCESSIBILITY_HUB_CONTENT.faqs.length);
  assert.equal(hubPage?.url, "https://envtools.store/tools/accessibility");
  const hubCollection = hubGraph.find((node) => node["@type"] === "CollectionPage");
  const hubItems = hubCollection?.mainEntity?.itemListElement ?? [];
  assert.equal(hubItems.length, 8, "Accessibility hub must link to exactly eight canonical Studio pages");
  assert.deepEqual(
    hubItems.map((item: any) => item.url).sort(),
    tools.map((tool) => "https://envtools.store" + canonicalToolPath(tool)).sort(),
    "Hub ItemList must use all canonical Studio URLs",
  );
  assert.ok(hubGraph.some((node) => node["@type"] === "BreadcrumbList"));
});
