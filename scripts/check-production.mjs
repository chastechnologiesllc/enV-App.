/**
 * Production-readiness static audit. Intentionally dependency-free so CI can
 * run before node_modules is installed.
 */
import { readFileSync, existsSync } from "node:fs";
import { parseGeneratedCatalog } from "./catalog-reader.mjs";
import { applyGenericWorkflowPolicy, isGenericWorkflowPlaceholder } from "../src/lib/generic-workflow-policy.mjs";

const root = new URL("../", import.meta.url);
const text = (path) => readFileSync(new URL(path, root), "utf8");
const errors = [];
const warnings = [];

const tools = applyGenericWorkflowPolicy(parseGeneratedCatalog(text("src/data/catalog.ts")));
const ids = new Set();
const slugs = new Set();
const engineTypes = new Set([
  "calculator", "converter", "text", "generator", "codec", "color", "qr", "barcode", "image",
  "cssgen", "developer", "mime", "security", "mockup", "post", "device", "datetime", "seo",
  "creator", "business", "audio", "network", "file-converter", "document", "pdf", "ai", "video",
  "url-media", "url-media-info", "custom", "document-backend",
]);

for (const tool of tools) {
  if (!tool.id || ids.has(tool.id)) errors.push(`Duplicate tool id: ${tool.id || "<missing>"}`);
  ids.add(tool.id);
  if (!tool.slug || slugs.has(tool.slug)) errors.push(`Duplicate tool slug: ${tool.slug || "<missing>"}`);
  slugs.add(tool.slug);
  if (!tool.engine?.type || !engineTypes.has(tool.engine.type)) errors.push(`${tool.id}: unknown engine type`);
  if (tool.status === "active" && tool.engine?.type === "custom" && tool.category !== "mockups") {
    const supported = new Set([
      "productivity", "personal", "communication", "streaming", "marketing", "accessibility", "screenshots", "events", "celebrations", "food", "travel", "photography", "social", "gaming", "webdesign", "career", "ecommerce", "relationships", "interactive", "education", "network", "security",
    ]);
    const plannedLocalCategories = new Set(["events", "celebrations", "food", "travel", "photography", "video"]);
    const explicitCustomDispatchers = new Set([
      "image-comparison-tool", "image-screenshot-tool", "image-print-layout-helper", "transcription", "audio-to-text", "audio-to-subtitles", "video-to-text", "video-to-subtitles",
    ]);
    const isPlannedLocal = typeof tool.engine?.id === "string" && tool.engine.id.startsWith("planned-local:");
    if (!supported.has(tool.category) && !plannedLocalCategories.has(tool.category) && !explicitCustomDispatchers.has(tool.id) && !isPlannedLocal) {
      errors.push(`${tool.id}: active custom tool has no dispatcher category`);
    }
  }
  if (isGenericWorkflowPlaceholder(tool) && tool.status !== "planned") {
    errors.push(`${tool.id}: generic workflow placeholder must remain planned and non-indexable`);
  }
  if (tool.status === "active" && tool.requiresBackend && tool.clientSide) {
    errors.push(`${tool.id}: active tool cannot simultaneously require a backend and claim clientSide`);
  }
}

const pkg = JSON.parse(text("package.json"));
if (pkg.engines?.node !== "22.x") errors.push("package.json: production Node engine is not pinned to 22.x");
if (!pkg.scripts?.build) errors.push("package.json: missing build script");
if (!pkg.scripts?.test) errors.push("package.json: missing test script");
if (!pkg.scripts?.lint) errors.push("package.json: missing lint script");
if (!pkg.scripts?.typecheck) errors.push("package.json: missing typecheck script");
if (!pkg.scripts?.verify) errors.push("package.json: missing verify script");
if (!existsSync(new URL(".github/workflows/production-check.yml", root))) errors.push("CI workflow .github/workflows/production-check.yml is missing");
if (!existsSync(new URL("scripts/check-vercel-deployment.mjs", root))) errors.push("Vercel deployment smoke script is missing");

const vercel = JSON.parse(text("vercel.json"));
if (vercel.buildCommand !== "npm run build") errors.push("vercel.json: buildCommand must remain npm run build");
if (!vercel.installCommand?.startsWith("npm ci")) errors.push("vercel.json: installCommand must use npm ci");
const deploymentEnabled = vercel.git?.deploymentEnabled;
if (deploymentEnabled !== true) {
  errors.push("vercel.json: Git deployments must be enabled so main-branch pushes trigger Vercel production builds");
}

const headers = vercel.headers ?? [];
const headerNames = new Set(headers.flatMap((h) => (h.headers ?? []).map((x) => x.key.toLowerCase())));
for (const required of ["x-content-type-options", "referrer-policy", "x-frame-options", "strict-transport-security"]) {
  if (!headerNames.has(required)) errors.push(`vercel.json: missing security header ${required}`);
}

if (!existsSync(new URL("package-lock.json", root))) errors.push("package-lock.json is missing");
if (existsSync(new URL(".env", root))) warnings.push(".env exists in the project tree; do not ship local secrets");

const env = JSON.parse(text(".enV/app-env.json"));
if (env.VITE_AUTH_ENABLED === "false") {
  warnings.push(".enV/app-env.json disables auth locally; production must explicitly set VITE_AUTH_ENABLED=true if authentication is required");
}

// Hosting split: Vercel remains the normal production build; Cloudflare is an
// isolated staging build until a deliberate, fully-tested production cutover.
const vercelVite = text("vite.config.ts");
const cloudflareVite = text("vite.config.cloudflare.ts");
const vercelEntry = text("src/server.vercel.ts");
const vercelEntryCode = vercelEntry.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const cloudflareEntry = text("src/server.ts");
const cloudflareConfig = text("cloudflare.config.ts");
const apiBase = text("src/lib/api/base.ts");
const envExample = text(".env.example");
const cloudflareWorkflow = text(".github/workflows/cloudflare-staging.yml");

if (!pkg.scripts.build.includes("vite build --config vite.config.ts") ||
    pkg.scripts.build.includes("vite.config.cloudflare") ||
    !pkg.scripts.dev.includes("vite dev --config vite.config.ts") ||
    !pkg.scripts.preview.includes("vite preview --config vite.config.ts")) {
  errors.push("package.json: the default build, dev server and preview must explicitly use the Vercel vite.config.ts");
}
if (!vercelVite.includes('preset: "vercel"')) {
  errors.push("vite.config.ts: the production Nitro preset must remain Vercel");
}
if (!vercelVite.includes('entry: "./server.vercel.ts"')) {
  errors.push("vite.config.ts: TanStack Start must use the Node-compatible src/server.vercel.ts entry");
}
if (vercelVite.includes("@cloudflare/vite-plugin") || vercelVite.includes('from "cf/config"')) {
  errors.push("vite.config.ts: Cloudflare Worker plugins/config must not leak into the Vercel production build");
}
if (!vercelEntry.includes('from "@tanstack/react-start/server-entry"') ||
    !vercelEntry.includes("createServerEntry") ||
    !vercelEntry.includes("handler.fetch(request, options)")) {
  errors.push("src/server.vercel.ts: missing the standard TanStack Node-compatible fetch entry");
}
if (vercelEntryCode.includes("HYPERDRIVE") || vercelEntryCode.includes("MODEL_WEIGHTS") ||
    vercelEntryCode.includes("env.API") || vercelEntryCode.includes("ExecutionContext")) {
  errors.push("src/server.vercel.ts: Cloudflare-only Worker bindings must not be required by Vercel");
}
if (!cloudflareConfig.includes('from "./src/server.ts"') ||
    !cloudflareVite.includes("@cloudflare/vite-plugin") ||
    !cloudflareVite.includes('config: {') ) {
  errors.push("Cloudflare staging config must retain its separate Worker entry and Vite build");
}
if (!cloudflareEntry.includes("env.HYPERDRIVE") || !cloudflareEntry.includes("env.MODEL_WEIGHTS")) {
  errors.push("src/server.ts: Cloudflare Worker entry is missing its explicit Worker binding integration");
}
if (!cloudflareWorkflow.includes("cloudflare-staging-migration") ||
    cloudflareWorkflow.includes("branches: [main]")) {
  errors.push("Cloudflare staging workflow must remain isolated from the main production branch");
}
if (!apiBase.includes("VITE_API_BASE_URL") ||
    !apiBase.includes("return `${API_BASE_URL}${route}`") ||
    !envExample.includes("VITE_API_BASE_URL=")) {
  errors.push("Web API requests must retain the same-origin default; VITE_API_BASE_URL must stay empty unless deliberately overridden");
}

if (errors.length) {
  console.error(`Production audit failed with ${errors.length} error(s).`);
  for (const e of errors) console.error(`- ${e}`);
  process.exit(1);
}
console.log(`Production audit passed: ${tools.length.toLocaleString()} tools, ${ids.size.toLocaleString()} unique ids.`);
for (const w of warnings) console.warn(`WARN: ${w}`);
