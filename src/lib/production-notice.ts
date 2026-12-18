import type { CategoryId, ToolMeta } from "@/types/tool";

/** Categories that are currently available and must remain directly accessible. */
export const PRODUCTION_EXEMPT_CATEGORIES = new Set<CategoryId>([
  "accessibility",
  "ai",
  "audio",
  "business",
  "calculators",
  "career",
  "communication",
  "celebrations",
  "converters",
  "creators",
  "datetime",
  "design",
  "developer",
  "ecommerce",
  "education",
  "events",
  "files",
  "fitness",
  "gaming",
  "image",
  "interactive",
  "marketing",
  "network",
  "personal",
  "productivity",
  "qr",
  "random",
  "relationships",
  "security",
  "seo",
  "social",
  "streaming",
  "testdata",
  "text",
  "video",
  "webdesign",
]);

/** Individually implemented tools may be available without opening their entire category. */
export const PRODUCTION_EXEMPT_TOOL_IDS = new Set(["a-book", "zip-any-file", "camera-studio", "pdf-merger", "pdf-metadata-viewer", "pdf-page-extractor", "pdf-splitter", "pdf-rotator"]);

/** Named experiences withheld until their production release, even inside an otherwise released category. */
export const PRODUCTION_RESTRICTED_TOOL_IDS = new Set(["smartphone-prototype-lab", "the-world-lab"]);

/** Explicit tool restrictions take precedence over category and individual-tool release exceptions. */
export function isToolUnderProduction(tool: Pick<ToolMeta, "id" | "category">): boolean {
  return PRODUCTION_RESTRICTED_TOOL_IDS.has(tool.id) ||
    (!PRODUCTION_EXEMPT_TOOL_IDS.has(tool.id) && !PRODUCTION_EXEMPT_CATEGORIES.has(tool.category));
}
