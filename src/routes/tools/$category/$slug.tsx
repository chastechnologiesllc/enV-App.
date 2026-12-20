import { createFileRoute, Navigate, notFound } from "@tanstack/react-router";
import { AppShell } from "@/components/layout/app-shell";
import { ToolViewAnalytics } from "@/components/tools/tool-view-analytics";
import { ToolShell } from "@/components/tools/tool-shell";
import { ToolEngine } from "@/components/tools/tool-engine";
import { AccessibilityStudioDiscovery } from "@/components/tools/accessibility-discovery";
import { VideoToolDiscovery } from "@/components/tools/video-category-discovery";
import { ACCESSIBILITY_STUDIO_CONTENT } from "@/lib/accessibility-discovery";
import { accessibilityKindFromToolId, accessibilityStudioForKind, accessibilityModeFromToolId, accessibilityRedirectModeFromToolId, accessibilityOperationFromToolId } from "@/lib/accessibility-studios";
import { preloadToolEngine } from "@/lib/tool-engine-preload";
import { prepareOfflineToolPackage } from "@/lib/offline/tool-package-client";
import { getToolByPath, getToolById, getSearchableTools, getToolsByCategory } from "@/lib/registry";
import { businessStudioAnchorSlug, businessStudioDefaultMode, businessStudioModeAllowed } from "@/lib/business-studios-catalog";
import { developerActionForLegacySlug, developerModeForLegacySlug, developerStudioForLegacySlug } from "@/lib/developer-studios-catalog";
import { isToolUnderProduction } from "@/lib/production-notice";
import { UnderProductionPage } from "@/components/tools/under-production";
import { CATEGORY_MAP } from "@/data/categories";
import { SITE_ORIGIN, seoPageHead, toolSchema, accessibilityStudioSchema, toolSeoTitle, toolSeoDescription, isIndexableTool, canonicalSeoTools, createCanonicalSeoToolResolver, canonicalToolPath, videoToolSchema } from "@/lib/seo-metadata";
import { toolSocialCard } from "@/lib/seo-social-cards";
import { videoDiscoveryPolicy, videoToolSeoDescription } from "@/lib/video-discovery";

const seoToolCandidateMap = new Map(getSearchableTools().map((tool) => [tool.id, tool]));
for (const tool of getToolsByCategory("accessibility")) seoToolCandidateMap.set(tool.id, tool);
const CANONICAL_SEO_TOOL_PAGES = canonicalSeoTools([...seoToolCandidateMap.values()])
  .filter((tool) => tool.category !== "developer" || tool.tags.includes("developer-studio"));
const resolveCanonicalSeoTool = createCanonicalSeoToolResolver(CANONICAL_SEO_TOOL_PAGES);

export const Route = createFileRoute("/tools/$category/$slug")({
  loader: async ({ params }) => {
    const { category, slug } = params;
    // Keep known legacy entry points routable; all unknown tool URLs are true 404s.
    if (category === "developer" && slug === "artboard-studio") return { communityFeed: null };
    if ((category === "business" || category === "calculators") && slug === "break-even-calculator") return { communityFeed: null };
    const anchorSlug = category === "business" ? businessStudioAnchorSlug(slug) : undefined;
    const matchedTool = getToolByPath(category, slug) ?? (anchorSlug ? getToolByPath("business", anchorSlug) : undefined);
    if (!matchedTool) throw notFound();
    if (matchedTool.category === "accessibility") {
      const studio = accessibilityStudioForKind(accessibilityKindFromToolId(matchedTool.id));
      const canonicalStudioTool = studio ? getToolById(studio.id) : undefined;
      if (canonicalStudioTool && (canonicalStudioTool.id !== matchedTool.id || category !== "accessibility" || slug !== studio?.slug)) {
        await preloadToolEngine(canonicalStudioTool).catch(() => undefined);
        return { communityFeed: null };
      }
    }
    if (isToolUnderProduction(matchedTool) || !isIndexableTool(matchedTool)) return { communityFeed: null };
    // Legacy developer URLs redirect to their consolidated Studio; do not preload
    // the compatibility engine that will never be rendered.
    if (category === "developer" && !matchedTool.tags.includes("developer-studio")) return { communityFeed: null };

    // In offline mode, open this tool's saved UI package before requesting
    // its engine chunk. Use the requested destination params because
    // window.location may still represent the previously committed route.
    if (typeof window !== "undefined" && !navigator.onLine) {
      await prepareOfflineToolPackage({
        toolId: matchedTool.id,
        pathname: `/tools/${category}/${slug}`,
      }).catch(() => undefined);
    }

    // Resolve the selected engine before the route is committed. There is no
    // loading route or overlay: the current platform stays visible and the new
    // page plus its actual tool interface appear together when this is ready.
    await preloadToolEngine(matchedTool).catch(() => undefined);

    // Engagement loads in ToolCommunityPanel after the tool interface mounts.
    // It is independent of the engine and never blocks navigation.
    return { communityFeed: null };
  },
  validateSearch: (search: Record<string, unknown>) => ({ mode: typeof search.mode === "string" ? search.mode : undefined, action: search.action === "decode" || search.action === "encode" ? search.action as "decode" | "encode" : undefined, op: typeof search.op === "string" ? search.op : undefined }),
  head: ({ params }) => {
    const category = params.category;
    const slug = params.slug;
    if (category === "developer" && slug === "artboard-studio") {
      return { meta: [{ title: "Studio workspace | enV" }, { name: "robots", content: "noindex,follow" }] };
    }
    const anchorSlug = category === "business" ? businessStudioAnchorSlug(slug) : undefined;
    const matchedTool = getToolByPath(category, slug) ?? (anchorSlug ? getToolByPath("business", anchorSlug) : undefined);
    if (!matchedTool) return { meta: [{ title: "Tool not found | enV" }, { name: "robots", content: "noindex,follow" }] };
    if ((category === "business" || category === "calculators") && slug === "break-even-calculator") {
      return seoPageHead({
        title: "Break-Even Calculator | enV",
        description: matchedTool.description,
        path: canonicalToolPath(matchedTool),
        robots: "noindex,follow",
        ...toolSocialCard(matchedTool, CANONICAL_SEO_TOOL_PAGES, "tools"),
      });
    }
    let tool = matchedTool;
    // Business Studio URLs resolve through their registered anchor tool, but the
    // Studio URL itself is the canonical public route—not the legacy anchor slug.
    let canonicalPath = category === "business" && anchorSlug
      ? "/tools/business/" + slug
      : "/tools/" + tool.category + "/" + tool.slug;
    if (category === "developer" && !tool.tags.includes("developer-studio")) {
      const studio = developerStudioForLegacySlug(slug);
      const studioTool = getToolById(studio.id);
      if (studioTool) {
        tool = studioTool;
        canonicalPath = "/tools/" + studioTool.category + "/" + studioTool.slug;
      }
    }
    if (tool.category === "accessibility") {
      const studio = accessibilityStudioForKind(accessibilityKindFromToolId(tool.id));
      const canonicalStudioTool = studio ? getToolById(studio.id) : undefined;
      if (canonicalStudioTool && (canonicalStudioTool.id !== tool.id || category !== "accessibility" || slug !== studio?.slug)) {
        return seoPageHead({
          title: ACCESSIBILITY_STUDIO_CONTENT[canonicalStudioTool.id]?.seoTitle ?? toolSeoTitle(canonicalStudioTool, CANONICAL_SEO_TOOL_PAGES),
          description: ACCESSIBILITY_STUDIO_CONTENT[canonicalStudioTool.id]?.seoDescription ?? toolSeoDescription(canonicalStudioTool, CANONICAL_SEO_TOOL_PAGES),
          path: canonicalToolPath(canonicalStudioTool),
          robots: "noindex,follow",
          ...toolSocialCard(canonicalStudioTool, CANONICAL_SEO_TOOL_PAGES, "tools"),
          structuredData: accessibilityStudioSchema(canonicalStudioTool),
        });
      }
    }
    if (tool.category === "video") {
      const videoPolicy = videoDiscoveryPolicy(tool.id);
      if (!videoPolicy.indexable) {
        const canonicalHead = seoPageHead({
          title: tool.name + " | enV",
          description: videoToolSeoDescription(tool),
          path: videoPolicy.canonicalPath,
          robots: "noindex,follow",
          ...toolSocialCard(tool, CANONICAL_SEO_TOOL_PAGES, "tools"),
        });
        return {
          ...canonicalHead,
          links: [{ rel: "canonical", href: SITE_ORIGIN + videoPolicy.canonicalPath }],
        };
      }
    }
    if (!isIndexableTool(tool)) {
      return seoPageHead({
        title: tool.name + " | enV",
        description: tool.description,
        path: canonicalPath,
        robots: "noindex,follow",
        ...toolSocialCard(tool, CANONICAL_SEO_TOOL_PAGES, "tools"),
      });
    }
    const canonicalSeoTool = resolveCanonicalSeoTool(tool);
    if (!canonicalSeoTool) {
      return seoPageHead({
        title: tool.name + " | enV",
        description: tool.description,
        path: canonicalPath,
        robots: "noindex,follow",
        ...toolSocialCard(tool, CANONICAL_SEO_TOOL_PAGES, "tools"),
      });
    }
    if (canonicalSeoTool.id !== tool.id) {
      const head = seoPageHead({
        title: tool.name + " | enV",
        description: tool.description,
        path: canonicalPath,
        robots: "noindex,follow",
        ...toolSocialCard(tool, CANONICAL_SEO_TOOL_PAGES, "tools"),
      });
      return {
        ...head,
        links: [{ rel: "canonical", href: SITE_ORIGIN + canonicalToolPath(canonicalSeoTool) }],
      };
    }
    return seoPageHead({
      title: tool.category === "accessibility"
        ? ACCESSIBILITY_STUDIO_CONTENT[tool.id]?.seoTitle ?? toolSeoTitle(tool, CANONICAL_SEO_TOOL_PAGES)
        : toolSeoTitle(tool, CANONICAL_SEO_TOOL_PAGES),
      description: tool.category === "accessibility"
        ? ACCESSIBILITY_STUDIO_CONTENT[tool.id]?.seoDescription ?? toolSeoDescription(tool, CANONICAL_SEO_TOOL_PAGES)
        : toolSeoDescription(tool, CANONICAL_SEO_TOOL_PAGES),
      path: canonicalPath,
      ...toolSocialCard(tool, CANONICAL_SEO_TOOL_PAGES, "tools"),
      structuredData: tool.category === "accessibility"
        ? accessibilityStudioSchema(tool)
        : tool.category === "video"
          ? videoToolSchema(tool)
          : toolSchema(tool)
    });
  },
  component: Tool,
});

function Tool() {
  const { category, slug } = Route.useParams();
  const { mode, action, op } = Route.useSearch();
  const { communityFeed } = Route.useLoaderData();
  if (category === "developer" && slug === "artboard-studio") return <Navigate to="/tools/$category/$slug" params={{ category: "developer", slug: "the-world-lab" }} search={{ mode: undefined, action: undefined, op: undefined }} replace />;
  if ((category === "business" || category === "calculators") && slug === "break-even-calculator") {
    return <Navigate to="/tools/$category/$slug" params={{ category: "business", slug: "finance-studio" }} search={{ mode: "break-even", action: undefined, op: undefined }} replace />;
  }
  const anchorSlug = category === "business" ? businessStudioAnchorSlug(slug) : undefined;
  const tool = getToolByPath(category, slug) ?? (anchorSlug ? getToolByPath("business", anchorSlug) : undefined);
  if (!tool) return <AppShell><p className="mx-auto max-w-5xl px-4 py-10">Tool not found.</p></AppShell>;
  if (tool.category === "accessibility") {
    const studio = accessibilityStudioForKind(accessibilityKindFromToolId(tool.id));
    const canonicalStudioTool = studio ? getToolById(studio.id) : undefined;
    if (studio && canonicalStudioTool && (canonicalStudioTool.id !== tool.id || category !== "accessibility" || slug !== studio.slug)) {
      return <Navigate
        to="/tools/$category/$slug"
        params={{ category: "accessibility", slug: studio.slug }}
        search={{ mode: mode ?? accessibilityRedirectModeFromToolId(slug), action: undefined, op: op ?? accessibilityOperationFromToolId(slug) }}
        replace
      />;
    }
  }
  if (category === "developer" && !tool.tags.includes("developer-studio")) {
    const studio = developerStudioForLegacySlug(slug);
    const mode = developerModeForLegacySlug(studio, slug);
    const action = developerActionForLegacySlug(studio, slug);
    const legacyEngineOp = "op" in tool.engine ? tool.engine.op : undefined;
    return <Navigate to="/tools/$category/$slug" params={{ category: "developer", slug: studio.slug }} search={{ mode, action: action === "decode" ? "decode" : undefined, op: legacyEngineOp }} replace />;
  }
  if (isToolUnderProduction(tool)) return <AppShell><UnderProductionPage toolName={tool.name} /></AppShell>;
  const studioDefaultMode = category === "business" ? businessStudioDefaultMode(slug) : undefined;
  const resolvedMode = studioDefaultMode
    ? (mode && businessStudioModeAllowed(slug, mode) ? mode : studioDefaultMode)
    : tool.category === "accessibility"
      ? (mode ?? accessibilityModeFromToolId(tool.id))
      : mode;
  return (
    <AppShell showChrome={tool.category !== "creators"}>
      <ToolViewAnalytics toolId={tool.id} />
      <ToolShell tool={tool} initialCommunityFeed={communityFeed}>
        <>
          <ToolEngine tool={tool} initialMode={resolvedMode} initialAction={action} initialOp={op} />
          {tool.category === "accessibility" ? <AccessibilityStudioDiscovery tool={tool} /> : null}
          {tool.category === "video" ? <VideoToolDiscovery tool={tool} /> : null}
        </>
      </ToolShell>
    </AppShell>
  );
}
