import type { CategoryId, ToolMeta } from "@/types/tool";
import { CATEGORY_MAP } from "@/data/categories";
import { isToolUnderProduction } from "@/lib/production-notice";
import { toolDocumentationSummary } from "@/lib/tool-documentation";
import { developerStudioForLegacySlug } from "@/lib/developer-studios-catalog";
import { ACCESSIBILITY_STUDIOS } from "@/lib/accessibility-studios";
import { ACCESSIBILITY_HUB_CONTENT, ACCESSIBILITY_STUDIO_CONTENT } from "@/lib/accessibility-discovery";
import { isGenericWorkflowPlaceholder } from "@/lib/generic-workflow-policy.mjs";
import { VIDEO_CATEGORY_CONTENT, getVideoTier, isVideoIndexable, videoCanonicalPath, videoToolFaqs, videoToolSeoDescription, videoToolSeoTitle } from "@/lib/video-discovery";

export const SITE_ORIGIN = "https://envtools.store";
export const OFFICIAL_BRAND_DESCRIPTION = "enV is a marketplace of workspaces and online tools for any kind of work — technical, creative, business, everyday, and more. From development and design to audio, video, files, and data, it brings thousands of focused tools together in one simple, searchable place—available on web, Android, and iOS—with many tools processing your work directly on your device.";
export const OFFICIAL_BRAND_SLOGAN = "All the tools and workspaces in one place.";
export const DEFAULT_SITE_DESCRIPTION = "enV is a marketplace of workspaces and tools for any kind of work — development, design, audio, video, files, data, and more—available on web, Android, and iOS.";
export const DEFAULT_SOCIAL_IMAGE = SITE_ORIGIN + "/og.jpg";

export function absoluteSiteUrl(path: string): string {
  const normalized = path.startsWith("/") ? path : "/" + path;
  return SITE_ORIGIN + normalized;
}

export function cleanMetaDescription(value: string, maxLength = 160): string {
  const normalized = value.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) return normalized;
  const shortened = normalized.slice(0, maxLength - 1);
  const lastSpace = shortened.lastIndexOf(" ");
  return (lastSpace > Math.floor(maxLength * 0.7) ? shortened.slice(0, lastSpace) : shortened).trimEnd() + "…";
}

export type SeoPageOptions = {
  title: string;
  description: string;
  path: string;
  image?: string;
  imageAlt?: string;
  imageWidth?: number;
  imageHeight?: number;
  type?: "website" | "article";
  robots?: string;
  structuredData?: Record<string, unknown>;
};

export function webmasterVerificationMeta() {
  const google = import.meta.env?.VITE_GOOGLE_SITE_VERIFICATION?.trim() ?? "";
  // Bing's owner-supplied verification marker is public and kept as a safe default.
  // A Vercel build-time override remains available for future token rotation.
  const bing = (import.meta.env?.VITE_BING_SITE_VERIFICATION ?? "").trim() || "F9CC14A44C78E51949714A761FF2CEC0";
  return [
    ...(google ? [{ name: "google-site-verification", content: google }] : []),
    ...(bing ? [{ name: "msvalidate.01", content: bing }] : []),
  ];
}

export function seoPageHead(options: SeoPageOptions) {
  const url = absoluteSiteUrl(options.path);
  const image = options.image ?? DEFAULT_SOCIAL_IMAGE;
  const imageAlt = options.imageAlt?.trim() || "enV practical tools and product information preview";
  const description = cleanMetaDescription(options.description);
  const type = options.type ?? "website";
  const imagePath = image.split("?")[0].split("#")[0].toLowerCase();
  const imageType = imagePath.endsWith(".jpg") || imagePath.endsWith(".jpeg")
    ? "image/jpeg"
    : imagePath.endsWith(".webp") ? "image/webp" : "image/png";
  // Structured data can include public user-generated content (e.g. comments).
  // Escape HTML-significant characters and JavaScript line separators so content
  // cannot terminate the JSON-LD script element when the HTML is rendered.
  const structuredDataJson = options.structuredData
    ? JSON.stringify(options.structuredData)
        .replace(/</g, "\\u003c")
        .replace(/>/g, "\\u003e")
        .replace(/&/g, "\\u0026")
        .replace(/\u2028/g, "\\u2028")
        .replace(/\u2029/g, "\\u2029")
    : null;
  return {
    meta: [
      { title: options.title },
      { name: "description", content: description },
      { name: "robots", content: options.robots ?? "index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1" },
      { property: "og:type", content: type },
      { property: "og:site_name", content: "enV" },
      { property: "og:title", content: options.title },
      { property: "og:description", content: description },
      { property: "og:url", content: url },
      { property: "og:image", content: image },
      { property: "og:image:secure_url", content: image },
      { property: "og:image:type", content: imageType },
      { property: "og:image:alt", content: imageAlt },
      ...(options.imageWidth && options.imageHeight ? [
        { property: "og:image:width", content: String(options.imageWidth) },
        { property: "og:image:height", content: String(options.imageHeight) },
      ] : []),
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:site", content: "@envtoolz" },
      { name: "twitter:title", content: options.title },
      { name: "twitter:description", content: description },
      { name: "twitter:image", content: image },
      { name: "twitter:image:alt", content: imageAlt },
    ],
    links: [{ rel: "canonical", href: url }],
    scripts: structuredDataJson
      ? [{ type: "application/ld+json", children: structuredDataJson }]
      : [],
  };
}

const EN_V_ENTITY_IDS = {
  organization: SITE_ORIGIN + "/#organization",
  brand: SITE_ORIGIN + "/#brand",
  website: SITE_ORIGIN + "/#website",
};

export function brandSchema() {
  return {
    "@type": "Brand",
    "@id": EN_V_ENTITY_IDS.brand,
    name: "enV",
    description: OFFICIAL_BRAND_DESCRIPTION,
    disambiguatingDescription: "The enV marketplace of workspaces and online tools at envtools.store, developed and operated by chAs Technologies LLC.",
    url: SITE_ORIGIN,
    logo: absoluteSiteUrl("/env-brand-mark-transparent.webp"),
    slogan: OFFICIAL_BRAND_SLOGAN,
    sameAs: [
      "https://x.com/envtoolz",
      "https://www.instagram.com/envtools.store/",
      "https://www.tiktok.com/@envtools.store",
      "https://www.youtube.com/@envtoolz",
    ],
  };
}

export function organizationSchema() {
  return {
    "@type": "Organization",
    "@id": EN_V_ENTITY_IDS.organization,
    name: "chAs Technologies LLC",
    legalName: "chAs Technologies LLC",
    description: "chAs Technologies LLC develops and operates enV.",
    url: SITE_ORIGIN,
    logo: absoluteSiteUrl("/chas-technologies-logo-transparent.webp"),
    sameAs: [
      "https://x.com/chAstechllc",
      "https://www.instagram.com/chastechnologiesllc/",
      "https://www.tiktok.com/@chastechnologiesllc",
      "https://www.linkedin.com/in/chas-technologies-llc",
      "https://www.youtube.com/@chAsTechnologiesLLC",
      "https://whatsapp.com/channel/0029Vb8F1WH0QeacnxL5sN2L",
    ],
    brand: { "@id": EN_V_ENTITY_IDS.brand },
  };
}

export function websiteSchema() {
  return {
    "@context": "https://schema.org",
    "@graph": [
      organizationSchema(),
      brandSchema(),
      {
        "@type": "WebSite",
        "@id": EN_V_ENTITY_IDS.website,
        name: "enV",
        description: OFFICIAL_BRAND_DESCRIPTION,
        url: SITE_ORIGIN,
        inLanguage: "en",
        publisher: { "@id": EN_V_ENTITY_IDS.organization },
        about: { "@id": EN_V_ENTITY_IDS.brand },
        potentialAction: {
          "@type": "SearchAction",
          target: SITE_ORIGIN + "/search?q={search_term_string}",
          "query-input": "required name=search_term_string",
        },
      },
    ],
  };
}

function withBreadcrumbs(entity: Record<string, unknown>, crumbs: Array<{ name: string; path: string }>) {
  return {
    "@context": "https://schema.org",
    "@graph": [
      entity,
      {
        "@type": "BreadcrumbList",
        itemListElement: crumbs.map((crumb, index) => ({
          "@type": "ListItem",
          position: index + 1,
          name: crumb.name,
          item: absoluteSiteUrl(crumb.path),
        })),
      },
    ],
  };
}

export function pageSchema(name: string, description: string, path: string, type = "WebPage") {
  const url = absoluteSiteUrl(path);
  return withBreadcrumbs({
    "@type": type,
    "@id": url + "#webpage",
    name,
    description: cleanMetaDescription(description, 300),
    url,
    isPartOf: { "@id": EN_V_ENTITY_IDS.website },
    about: { "@id": EN_V_ENTITY_IDS.brand },
    publisher: { "@id": EN_V_ENTITY_IDS.organization },
    inLanguage: "en",
  }, path === "/"
    ? [{ name, path }]
    : [{ name: "Home", path: "/" }, { name, path }]);
}

export function toolSearchIntentTerms(tool: ToolMeta): string[] {
  const category = CATEGORY_MAP[tool.category as CategoryId]?.name ?? tool.category;
  const taskDescription = String(tool.description ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.!?]+$/, "")
    .slice(0, 140)
    .trim();
  const operation = "op" in tool.engine && tool.engine.op
    ? String(tool.engine.op).replace(/[-_]+/g, " ").trim()
    : "";
  // Seed each tool's structured discovery with its own catalogue task, not
  // only a category label. The description and operation are source metadata,
  // not a claim that runtime behavior has been independently verified.
  const terms = [...new Set([
    tool.name,
    tool.name + " online",
    "enV " + tool.name,
    "how to use " + tool.name,
    "what is " + tool.name,
    taskDescription,
    operation ? tool.name + " " + operation : "",
    category + " tool",
    "enV " + category.toLowerCase() + " tools",
    ...tool.keywords,
    ...tool.tags,
  ].map((value) => value.replace(/\s+/g, " ").trim()).filter(Boolean))];

  // Reserve a guaranteed slot for the bounded task phrase. Keep it ahead of
  // the supplemental keyword/tag tail so a long tag list cannot crowd it out.
  const normalizedTaskDescription = taskDescription.replace(/\s+/g, " ").trim();
  if (normalizedTaskDescription && !terms.includes(normalizedTaskDescription)) {
    terms.splice(Math.min(5, terms.length), 0, normalizedTaskDescription);
  }
  return terms.slice(0, 24);
}

type SeoCollisionKey = (tool: ToolMeta) => string;
type SeoCollisionIndex = Map<string, Map<string, number>>;

// Peer lists are immutable after construction during SEO generation. Cache one
// deterministic collision index per peer-list/key-function pair so rendering
// thousands of public pages does not rescan the complete tool catalogue per page.
const seoCollisionIndexes = new WeakMap<readonly ToolMeta[], Map<SeoCollisionKey, SeoCollisionIndex>>();

function seoCollisionIndex(peers: readonly ToolMeta[], keyFor: SeoCollisionKey): SeoCollisionIndex {
  let indexesByKey = seoCollisionIndexes.get(peers);
  if (!indexesByKey) {
    indexesByKey = new Map();
    seoCollisionIndexes.set(peers, indexesByKey);
  }
  const cached = indexesByKey.get(keyFor);
  if (cached) return cached;

  const groups = new Map<string, ToolMeta[]>();
  for (const candidate of peers) {
    const key = keyFor(candidate);
    const group = groups.get(key);
    if (group) group.push(candidate);
    else groups.set(key, [candidate]);
  }

  const index: SeoCollisionIndex = new Map();
  for (const [key, group] of groups) {
    group.sort((a, b) => canonicalToolPath(a).localeCompare(canonicalToolPath(b)) || a.id.localeCompare(b.id));
    const positions = new Map<string, number>();
    group.forEach((candidate, position) => positions.set(candidate.id, position + 1));
    index.set(key, positions);
  }
  indexesByKey.set(keyFor, index);
  return index;
}

function compactSeoDescriptionId(id: string): string {
  if (id.length <= 88) return id;

  // Keep unusually long stable IDs distinct without allowing them to consume
  // the entire search snippet. Two independent 32-bit rolling hashes provide a
  // compact, deterministic suffix; the canonical URL still retains the full ID.
  let firstHash = 2166136261;
  let secondHash = 0x9e3779b9;
  for (let index = 0; index < id.length; index += 1) {
    const character = id.charCodeAt(index);
    firstHash = Math.imul(firstHash ^ character, 16777619) >>> 0;
    secondHash = Math.imul(secondHash ^ character, 2246822519) >>> 0;
  }
  const suffix = "-" + firstHash.toString(36) + secondHash.toString(36);
  return id.slice(0, 88 - suffix.length) + suffix;
}

function uniqueToolDescription(base: string, tool: ToolMeta, peers: readonly ToolMeta[], baseFor: (candidate: ToolMeta) => string): string {
  const collisions = seoCollisionIndex(peers, baseFor).get(base);
  if (!collisions || collisions.size <= 1) return base;

  // Generated catalogue records can share the same engine-family summary and even
  // the same display name. Keep the visible task first, then add a compact stable
  // ID only for colliding pages so every canonical URL has its own accurate description.
  const task = String(tool.description ?? "").replace(/\s+/g, " ").trim()
    || tool.engine.type + ("op" in tool.engine ? " " + String(tool.engine.op) : "");
  const descriptionId = compactSeoDescriptionId(tool.id);
  const taskBudget = Math.max(1, 160 - 45 - " · Task: ".length - " · ".length - descriptionId.length);
  const taskSummary = cleanMetaDescription(task || tool.name, Math.min(38, taskBudget));
  const discriminator = " · Task: " + taskSummary + " · " + descriptionId;
  const baseBudget = 160 - discriminator.length;
  return cleanMetaDescription(base, baseBudget) + discriminator;
}

function toolSeoDescriptionBase(tool: ToolMeta): string {
  if (tool.category === "video") return cleanMetaDescription(videoToolSeoDescription(tool), 160);
  return cleanMetaDescription(toolDocumentationSummary(tool), 160);
}

function toolGuideSeoDescriptionBase(tool: ToolMeta): string {
  return cleanMetaDescription("How to use " + tool.name + ": " + toolDocumentationSummary(tool), 160);
}

export function toolSeoDescription(tool: ToolMeta, peers: readonly ToolMeta[] = [tool]): string {
  const base = toolSeoDescriptionBase(tool);
  return uniqueToolDescription(base, tool, peers, toolSeoDescriptionBase);
}

export function toolGuideSeoDescription(tool: ToolMeta, peers: readonly ToolMeta[] = [tool]): string {
  const base = toolGuideSeoDescriptionBase(tool);
  return uniqueToolDescription(base, tool, peers, toolGuideSeoDescriptionBase);
}

function boundedSeoTitle(name: string, suffix: string, maxTitleLength = 65): string {
  const rawName = name.trim();
  const maxNameLength = Math.max(12, maxTitleLength - suffix.length);
  const displayName = rawName.length > maxNameLength
    ? rawName.slice(0, maxNameLength - 1).trimEnd() + "…"
    : rawName;
  return displayName + suffix;
}

export function articleSeoTitle(title: string): string {
  return boundedSeoTitle(title, " | enV");
}

export function categorySeoTitle(name: string): string {
  return boundedSeoTitle(name, " | enV");
}

/** Resolve the exact page title for a public category route. */
export function categoryRouteSeoTitle(categoryId: string, name: string): string {
  if (categoryId === "video") return VIDEO_CATEGORY_CONTENT.title;
  if (categoryId === "accessibility") return ACCESSIBILITY_HUB_CONTENT.title;
  return categorySeoTitle(categoryId === "social" ? "Social media tools" : name);
}

export function boundedToolSeoTitle(name: string, suffix: string, maxTitleLength = 65): string {
  const rawName = name.trim();
  // Generated formula tools carry the important differentiator after "Solve for".
  // Preserve that semantic target at the end instead of truncating it away.
  const solveFor = rawName.match(/^(.*?)(\s+[—–-]\s+Solve for\s+.+)$/i);
  if (solveFor) {
    const prefix = solveFor[1].trim();
    const differentiator = solveFor[2].trimStart();
    const prefixBudget = maxTitleLength - suffix.length - differentiator.length - 1;
    if (prefixBudget >= 12) {
      const shortPrefix = prefix.length > prefixBudget
        ? prefix.slice(0, prefixBudget - 1).trimEnd() + "…"
        : prefix;
      return shortPrefix + " " + differentiator + suffix;
    }
  }
  return boundedSeoTitle(rawName, suffix, maxTitleLength);
}

function toolGuideSeoSuffix(tool: ToolMeta): string {
  // Formula guides must keep the distinct "Solve for" target visible. The
  // shorter suffix leaves room for both the tool identity and that target.
  return /[—–-]\s*Solve for\s+/i.test(tool.name) ? " guide | enV" : " documentation | enV";
}

function toolGuideSeoTitleBase(candidate: ToolMeta): string {
  return boundedToolSeoTitle(candidate.name, toolGuideSeoSuffix(candidate));
}

export function toolGuideSeoTitle(tool: ToolMeta, peers: readonly ToolMeta[] = [tool]): string {
  const suffix = toolGuideSeoSuffix(tool);
  const baseTitle = toolGuideSeoTitleBase(tool);
  const collisions = seoCollisionIndex(peers, toolGuideSeoTitleBase).get(baseTitle);
  if (!collisions || collisions.size <= 1) return baseTitle;
  const position = collisions.get(tool.id) ?? 0;
  return boundedToolSeoTitle(tool.name, " (" + position + "/" + collisions.size + ")" + suffix);
}

export function canonicalToolPath(tool: ToolMeta): string {
  if (tool.category === "video") return videoCanonicalPath(tool);
  if (tool.id === "break-even-calculator") return "/tools/business/finance-studio";
  const accessibilityStudio = ACCESSIBILITY_STUDIOS.find((studio) => studio.id === tool.id);
  if (accessibilityStudio && (tool.category !== "accessibility" || tool.slug !== accessibilityStudio.slug)) {
    return "/tools/accessibility/" + accessibilityStudio.slug;
  }
  if (tool.category === "developer" && !tool.tags.includes("developer-studio")) {
    const studio = developerStudioForLegacySlug(tool.slug);
    return "/tools/developer/" + studio.slug;
  }
  return "/tools/" + tool.category + "/" + tool.slug;
}

export function canonicalToolName(tool: ToolMeta): string {
  if (tool.id === "break-even-calculator") return "Finance Metrics Studio";
  const accessibilityStudio = ACCESSIBILITY_STUDIOS.find((studio) => studio.id === tool.id);
  if (accessibilityStudio && (tool.category !== "accessibility" || tool.slug !== accessibilityStudio.slug)) {
    return accessibilityStudio.name;
  }
  if (tool.category === "developer" && !tool.tags.includes("developer-studio")) {
    return developerStudioForLegacySlug(tool.slug).name;
  }
  return tool.name;
}

function toolSeoTitleBase(candidate: ToolMeta): string {
  if (candidate.category === "video") return videoToolSeoTitle(candidate);
  const accessibilityTitle = candidate.category === "accessibility"
    ? ACCESSIBILITY_STUDIO_CONTENT[candidate.id]?.seoTitle
    : undefined;
  return accessibilityTitle ?? boundedToolSeoTitle(candidate.name, " Online | enV");
}

export function toolSeoTitle(tool: ToolMeta, peers: readonly ToolMeta[] = [tool]): string {
  const baseTitle = toolSeoTitleBase(tool);
  const collisions = seoCollisionIndex(peers, toolSeoTitleBase).get(baseTitle);
  if (!collisions || collisions.size <= 1) return baseTitle;
  const position = collisions.get(tool.id) ?? 0;
  return boundedToolSeoTitle(tool.name, " (" + position + "/" + collisions.size + ") | enV");
}

export function toolSchema(tool: ToolMeta) {
  const category = CATEGORY_MAP[tool.category as CategoryId];
  const path = canonicalToolPath(tool);
  return withBreadcrumbs({
    "@type": "SoftwareApplication",
    "@id": absoluteSiteUrl(path) + "#softwareapplication",
    name: tool.name,
    description: tool.category === "accessibility"
      ? ACCESSIBILITY_STUDIO_CONTENT[tool.id]?.seoDescription ?? tool.description
      : tool.description,
    applicationCategory: tool.category === "accessibility" ? "DeveloperApplication" : category?.name ?? tool.category,
    applicationSubCategory: tool.category === "accessibility" ? "Accessibility" : category?.name ?? tool.category,
    ...(tool.category === "accessibility" && ACCESSIBILITY_STUDIO_CONTENT[tool.id]
      ? { featureList: ACCESSIBILITY_STUDIO_CONTENT[tool.id].capabilities }
      : {}),
    keywords: toolSearchIntentTerms(tool).join(", "),
    operatingSystem: tool.category === "accessibility" ? "Web browser" : "Any modern web browser",
    url: absoluteSiteUrl(path),
    isPartOf: { "@type": "WebSite", name: "enV", url: SITE_ORIGIN },
    provider: organizationSchema(),
  }, [
    { name: "Home", path: "/" },
    { name: "Tools", path: "/tools" },
    { name: category?.name ?? tool.category, path: "/tools/" + tool.category },
    { name: tool.name, path },
  ]);
}

export function videoCategorySchema(description: string, tools: readonly ToolMeta[]) {
  const base = categorySchema("Video tools and editors", description, "/tools/video", tools);
  return appendFaqPageSchema(base, VIDEO_CATEGORY_CONTENT.faqs);
}

export function videoToolSchema(tool: ToolMeta) {
  // FAQPage is intentionally limited to the Tier A pages selected for full answer coverage.
  const selectedFaqs = getVideoTier(tool) === "A" ? videoToolFaqs(tool) : [];
  const path = canonicalToolPath(tool);
  const pageUrl = absoluteSiteUrl(path);
  const base = toolSchema(tool);
  const graph = (base["@graph"] ?? []).map((entry) => {
    if (!entry || typeof entry !== "object") return entry;
    const node = entry as Record<string, unknown>;
    if (node["@type"] !== "SoftwareApplication") return node;
    return {
      ...node,
      "@type": "WebApplication",
      "@id": pageUrl + "#webapplication",
      name: tool.name,
      description: videoToolSeoDescription(tool),
      applicationCategory: "MultimediaApplication",
      operatingSystem: "Any (Web Browser)",
      browserRequirements: "A modern browser with the media capabilities required by this tool.",
      url: pageUrl,
    };
  });
  return appendFaqPageSchema({ "@context": "https://schema.org", "@graph": graph }, selectedFaqs);
}

export function categorySchema(name: string, description: string, path: string, tools: readonly ToolMeta[]) {
  return withBreadcrumbs({
    "@type": "CollectionPage",
    name,
    description: cleanMetaDescription(description, 300),
    url: absoluteSiteUrl(path),
    isPartOf: { "@type": "WebSite", name: "enV", url: SITE_ORIGIN },
    mainEntity: {
      "@type": "ItemList",
      itemListElement: tools.map((tool, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: canonicalToolName(tool),
        url: absoluteSiteUrl(canonicalToolPath(tool)),
      })),
    },
  }, [
    { name: "Home", path: "/" },
    { name: "Tools", path: "/tools" },
    { name, path },
  ]);
}

function appendFaqPageSchema(
  schema: { "@context"?: string; "@graph"?: unknown[] },
  faqs: readonly { question: string; answer: string }[],
) {
  if (!faqs.length) return schema;
  return {
    "@context": "https://schema.org",
    "@graph": [
      ...(Array.isArray(schema["@graph"]) ? schema["@graph"] : []),
      {
        "@type": "FAQPage",
        mainEntity: faqs.map((faq) => ({
          "@type": "Question",
          name: faq.question,
          acceptedAnswer: { "@type": "Answer", text: faq.answer },
        })),
      },
    ],
  };
}

/**
 * Attach FAQ structured data only to a page that visibly renders the same
 * questions and answers. Call this from the corresponding Blogs & Guides page,
 * not from the focused tool interface when the FAQs live in its guide.
 */
export function withFaqPageSchema(
  schema: { "@context"?: string; "@graph"?: unknown[] },
  faqs: readonly { question: string; answer: string }[],
) {
  return appendFaqPageSchema(schema, faqs);
}

function appendAccessibilityPageEntities(
  schema: { "@context"?: string; "@graph"?: unknown[] },
  name: string,
  description: string,
  path: string,
  mainEntity?: { "@id": string },
) {
  const pageUrl = absoluteSiteUrl(path);
  return {
    "@context": "https://schema.org",
    "@graph": [
      ...(Array.isArray(schema["@graph"]) ? schema["@graph"] : []),
      organizationSchema(),
      {
        "@type": "WebPage",
        "@id": pageUrl + "#webpage",
        url: pageUrl,
        name,
        description: cleanMetaDescription(description, 300),
        inLanguage: "en",
        isPartOf: { "@id": EN_V_ENTITY_IDS.website },
        publisher: { "@id": EN_V_ENTITY_IDS.organization },
        ...(mainEntity ? { mainEntity } : {}),
      },
    ],
  };
}

export function accessibilityStudioSchema(tool: ToolMeta) {
  const path = canonicalToolPath(tool);
  return appendAccessibilityPageEntities(
    toolSchema(tool),
    tool.name,
    tool.description,
    path,
    { "@id": absoluteSiteUrl(path) + "#softwareapplication" },
  );
}

export function accessibilityHubSchema(description: string, tools: readonly ToolMeta[]) {
  const path = "/tools/accessibility";
  const base = categorySchema("Accessibility Testing & WCAG 2.2 Studios", description, path, tools);
  return appendAccessibilityPageEntities(base, "Accessibility Testing & WCAG 2.2 Studios", description, path);
}

export function articleSchema(title: string, description: string, path: string, articleSection?: string) {
  return withBreadcrumbs({
    "@type": "Article",
    headline: title,
    description: cleanMetaDescription(description, 300),
    mainEntityOfPage: absoluteSiteUrl(path),
    articleSection: articleSection ?? "enV Guides",
    publisher: organizationSchema(),
    inLanguage: "en",
  }, [
    { name: "Home", path: "/" },
    { name: "Blogs & Guides", path: "/blog" },
    { name: title, path },
  ]);
}

export function technicalArticleSchema(tool: ToolMeta, description: string, path: string) {
  return withBreadcrumbs({
    "@type": "TechArticle",
    headline: tool.name + ": documentation and usage guide",
    description: cleanMetaDescription(description, 300),
    about: {
      "@type": "SoftwareApplication",
      name: canonicalToolName(tool),
      url: absoluteSiteUrl(canonicalToolPath(tool)),
      keywords: toolSearchIntentTerms(tool).join(", "),
    },
    mainEntityOfPage: absoluteSiteUrl(path),
    publisher: organizationSchema(),
    inLanguage: "en",
  }, [
    { name: "Home", path: "/" },
    { name: "Blogs & Guides", path: "/blog" },
    { name: tool.name + " guide", path },
  ]);
}

export function isIndexableTool(tool: ToolMeta): boolean {
  // Generated calculator exercises remain usable in the product, but they are
  // not distinct search landing pages. The calculator SEO strategy calls for
  // noindex,follow on these solve-for variants and exclusion from sitemaps so
  // the canonical catalogue is made up of intent-distinct tools.
  if (isCalculatorExerciseTool(tool)) return false;
  if (tool.category === "video" && !isVideoIndexable(tool)) return false;
  // The old Artboard route is a retired label; World Lab is not yet a production SEO landing page.
  if (tool.id === "artboard-studio" || tool.slug === "artboard-studio") return false;
  return !isGenericWorkflowPlaceholder(tool)
    && (tool.status === "active" || tool.status === "beta")
    && !isToolUnderProduction(tool);
}

/**
 * Identify generated calculator exercise families without relying on a fixed
 * record count. The source catalogue uses stable ID prefixes for expansion
 * families and formula prefixes for a small number of legacy solve-for rows.
 */
export function isCalculatorExerciseTool(tool: ToolMeta): boolean {
  if (tool.category !== "calculators" || tool.engine.type !== "calculator") return false;
  const formula = String(tool.engine.formula ?? "");
  return tool.id.startsWith("math-exp-")
    || tool.id.startsWith("math-exercise-")
    || formula.startsWith("exercise-");
}

function expansionSeoFingerprint(tool: ToolMeta): string | null {
  if (tool.engine.type !== "calculator") return null;
  const formula = tool.engine.formula ?? "";
  if (!/^exp-(product|sum|ratio)-/.test(formula)) return null;
  const normalize = (value: string) => value.replace(/\s+/g, " ").trim().toLocaleLowerCase();
  return [
    tool.category,
    tool.engine.type,
    normalize(tool.name),
    normalize(tool.description),
  ].join("|");
}

function isGenericExpansionPlaceholder(tool: ToolMeta): boolean {
  return tool.engine.type === "calculator"
    && /^exp-product-general-product-relation-\d+-[abc]$/.test(tool.engine.formula ?? "");
}

function expansionCanonicalPriority(tool: ToolMeta): number {
  if (tool.engine.type !== "calculator") return 99;
  const familyKey = (tool.engine.formula ?? "").replace(/^exp-(product|sum|ratio)-/, "");
  const prefix = familyKey.split("-")[0];
  const priorities: Record<string, number> = {
    math: 0,
    science: 1,
    engineering: 2,
    business: 3,
    advanced: 4,
    applied: 5,
    technical: 6,
    core: 7,
  };
  return priorities[prefix] ?? 20;
}

/**
 * Return one public SEO page per distinct generated equation. The underlying
 * catalog entries remain available in the app; only pages with identical
 * equation labels and descriptions are consolidated for search indexing.
 * Generic Input A/Input B placeholders are not useful standalone search pages.
 */
export function canonicalSeoTools(tools: readonly ToolMeta[]): ToolMeta[] {
  const uniqueById = new Map(tools.map((tool) => [tool.id, tool]));
  const candidates = [...uniqueById.values()]
    .filter(isIndexableTool)
    .filter((tool) => !isGenericExpansionPlaceholder(tool));
  const expansionWinners = new Map<string, ToolMeta>();

  for (const tool of candidates) {
    const fingerprint = expansionSeoFingerprint(tool);
    if (!fingerprint) continue;
    const current = expansionWinners.get(fingerprint);
    if (!current) {
      expansionWinners.set(fingerprint, tool);
      continue;
    }
    const priority = expansionCanonicalPriority(tool);
    const currentPriority = expansionCanonicalPriority(current);
    if (priority < currentPriority || (priority === currentPriority && tool.id.localeCompare(current.id) < 0)) {
      expansionWinners.set(fingerprint, tool);
    }
  }

  return candidates.filter((tool) => {
    const fingerprint = expansionSeoFingerprint(tool);
    return !fingerprint || expansionWinners.get(fingerprint)?.id === tool.id;
  });
}

export function createCanonicalSeoToolResolver(canonicalTools: readonly ToolMeta[]): (tool: ToolMeta) => ToolMeta | undefined {
  const byId = new Map<string, ToolMeta>();
  const byExpansionFingerprint = new Map<string, ToolMeta>();
  for (const candidate of canonicalTools) {
    // Preserve Array.find's original first-match behaviour for duplicate keys.
    if (!byId.has(candidate.id)) byId.set(candidate.id, candidate);
    const fingerprint = expansionSeoFingerprint(candidate);
    if (fingerprint && !byExpansionFingerprint.has(fingerprint)) {
      byExpansionFingerprint.set(fingerprint, candidate);
    }
  }

  return (tool) => {
    if (!isIndexableTool(tool) || isGenericExpansionPlaceholder(tool)) return undefined;
    const fingerprint = expansionSeoFingerprint(tool);
    return fingerprint
      ? byExpansionFingerprint.get(fingerprint)
      : byId.get(tool.id);
  };
}

const canonicalSeoResolvers = new WeakMap<readonly ToolMeta[], (tool: ToolMeta) => ToolMeta | undefined>();

export function canonicalSeoToolFor(tool: ToolMeta, canonicalTools: readonly ToolMeta[]): ToolMeta | undefined {
  // Preserve the simple legacy API without rebuilding its ID/fingerprint indexes
  // for every page request. Canonical candidate arrays are immutable per build.
  let resolve = canonicalSeoResolvers.get(canonicalTools);
  if (!resolve) {
    resolve = createCanonicalSeoToolResolver(canonicalTools);
    canonicalSeoResolvers.set(canonicalTools, resolve);
  }
  return resolve(tool);
}
