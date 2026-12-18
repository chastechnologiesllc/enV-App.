import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { createHeadInjector, injectSiteMetadata, isDocumentPath, ogHeadTags, publicAppHost, snapshotOgIdentity } from "./site-meta-shared.mjs";
import { siteMetaPlugin, SITE_IDENTITY_ID } from "./site-meta-plugin.mjs";

const PROJECT_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
function workspace({ card = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), "env-site-meta-"));
  mkdirSync(join(root, "src/lib/og"), { recursive: true });
  mkdirSync(join(root, "public"), { recursive: true });
  writeFileSync(join(root, "src/lib/og/site.json"), JSON.stringify({ title: "enV — Browser Toolkit", shortName: "enV", card: "custom", color: "#0d9f8a" }));
  if (card) writeFileSync(join(root, "public/og.jpg"), "image");
  return root;
}

test("route-specific Open Graph and Twitter metadata is preserved over site-wide defaults", () => {
  const root = workspace();
  try {
    const html = '<!doctype html><html><head><title>Tool page</title><link rel="canonical" href="https://envtools.store/tools/developer/json-studio"><meta property="og:title" content="Generic enV title"><meta property="og:title" content="JSON Formatter | Developer Tool | enV"><meta property="og:description" content="Format JSON online with readable output."><meta name="twitter:title" content="JSON Formatter | enV"></head><body>Tool</body></html>';
    const result = injectSiteMetadata(html, { host: "envtools.store", cwd: root });
    assert.equal((result.match(/property="og:title"/g) ?? []).length, 1);
    assert.ok(result.includes('property="og:title" content="JSON Formatter | Developer Tool | enV"'));
    assert.ok(result.includes('property="og:description" content="Format JSON online with readable output."'));
    assert.ok(result.includes('name="twitter:title" content="JSON Formatter | enV"'));
    assert.ok(result.includes('property="og:image"'));
    assert.ok(result.includes('name="twitter:card"'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("host validation accepts Vercel/custom domains and rejects untrusted host syntax", () => {
  assert.equal(publicAppHost("env-toolkit.vercel.app:443"), "env-toolkit.vercel.app");
  assert.equal(publicAppHost("tools.example.com"), "tools.example.com");
  for (const invalid of ["localhost:8080", "127.0.0.1", "https://example.com", "evil.example.com/path", "bad host.com"]) {
    assert.equal(publicAppHost(invalid), "", invalid);
  }
});

test("browser chrome metadata follows the active light or dark theme", () => {
  const root = readFileSync(join(PROJECT_ROOT, "src/routes/__root.tsx"), "utf8");
  const theme = readFileSync(join(PROJECT_ROOT, "src/hooks/use-theme.ts"), "utf8");
  assert.match(root, /name: "theme-color", content: "#ffffff"/);
  assert.match(theme, /dark \? "#000000" : "#ffffff"/);
});

test("All Tools preserves query URL state, category ordering, and progressive expansion", () => {
  const tools = readFileSync(join(PROJECT_ROOT, "src/routes/tools/index.tsx"), "utf8");
  assert.match(tools, /flex items-center gap-4/);
  assert.match(tools, /w-\\[52vw\\] shrink-0 max-w-\\[18rem\\]/);
  assert.match(tools, /validateSearch: \\(search: Record<string, unknown>\\) => \\({ q: decodeDiscoveryState\\(search\\)\\.q }\\)/);
  assert.match(tools, /const \\{ q: query = "" } = Route\\.useSearch\\(\\)/);
  assert.match(tools, /<SearchBox[\\s\\S]*?value=\\{query\\}[\\s\\S]*?onEnter=\\{updateQuery\\}/);
  assert.match(tools, /searchToolResultsCached\\(all, query, all\\.length, \\{ includeReasons: false \\}\\)/);
  assert.match(tools, /search: \\{ q: value \\}/);
  assert.match(tools, /replace: true/);
  assert.match(tools, /setVisibleByCategory\\(\\{\\}\\)/);
  assert.match(tools, /orderCategoriesForDiscovery\\(CATEGORIES\\)/);
  assert.match(tools, /title: "All enV Tools \\| Workspaces, Studios & Everyday Tools"/);
  assert.match(tools, /Explore enV's full tools platform: development, design, business, commerce, creative media and productivity workspaces, plus focused everyday tools\\./);
  assert.doesNotMatch(tools, /Calculators, Converters and Utilities \\| enV|Find calculators, converters/);

  const categorySource = readFileSync(join(PROJECT_ROOT, "src/data/categories.ts"), "utf8");
  const categoryOrder = categorySource.match(/export const CATEGORY_DISCOVERY_ORDER: CategoryId\\[\\] = \\[([\\s\\S]*?)\\];/)?.[1] ?? "";
  const orderedIds = [...categoryOrder.matchAll(/"([a-z-]+)"/g)].map((match) => match[1]);
  const categoryIds = [...categorySource.matchAll(/\\bid:\\s*"([a-z-]+)"/g)].map((match) => match[1]);
  assert.equal(orderedIds.length, 43, "All 43 catalogue categories must have an explicit discovery position.");
  assert.equal(new Set(orderedIds).size, orderedIds.length, "The category discovery order must not contain duplicate IDs.");
  assert.deepEqual([...orderedIds].sort(), [...categoryIds].sort(), "Every category must appear exactly once in the discovery order.");
  assert.ok(orderedIds.indexOf("developer") < orderedIds.indexOf("calculators"), "Developer workspaces must appear before calculators in the All Tools directory.");
  assert.ok(orderedIds.indexOf("business") < orderedIds.indexOf("converters"), "Business workflows must appear before converters in the All Tools directory.");
  assert.ok(orderedIds.indexOf("audio") < orderedIds.indexOf("calculators"), "Creative media categories must appear before everyday utilities.");
  assert.match(categorySource, /function orderCategoriesForDiscovery/);

  assert.match(tools, /INITIAL_TOOLS_PER_CATEGORY = 3/);
  assert.match(tools, /MORE_TOOLS_PER_CLICK = 6/);
  assert.match(tools, /See more tools/);
  assert.match(tools, /ChevronDown/);
  assert.match(tools, /text-lg font-bold text-accent/);
  assert.match(tools, /flex justify-end/);
  assert.match(tools, /text-accent/);
  assert.match(tools, /visibleByCategory\\[category\\.id\\] \\?\\? INITIAL_TOOLS_PER_CATEGORY/);
  assert.match(tools, /Math\\.min\\(visibleCount \\+ MORE_TOOLS_PER_CLICK, categoryMatches\\.length\\)/);
  assert.doesNotMatch(tools, /PAGE_SIZE|Showing \\\\d+–|Page \\\\{safePage\\\\}/);
});
test("tool detail Save action stays in the title row and the description wraps below it on compact screens", () => {
  const shell = readFileSync(join(PROJECT_ROOT, "src/components/tools/tool-shell.tsx"), "utf8");
  assert.ok(shell.includes('mt-6 grid grid-cols-[auto_minmax(0,1fr)_auto] grid-rows-[auto_auto]'), "responsive grid title/save row must be present");
  assert.ok(shell.includes('className="col-start-3 row-start-1 shrink-0"'), "Save must stay in the first row");
  assert.ok(shell.includes("col-start-2 col-span-2 row-start-2 text-sm leading-6 text-muted sm:hidden"), "mobile description must occupy the row beneath Save");
  assert.ok(shell.includes("Read the full guide") && shell.includes("toolDocumentationPath(tool)"), "the full-guide link must remain after inline guide content");
});

test("tool cards use distinct app-icon tiles while category cards retain theme-aware icons", () => {
  const toolCard = readFileSync(join(PROJECT_ROOT, "src/components/tools/tool-card.tsx"), "utf8");
  const categoryCard = readFileSync(join(PROJECT_ROOT, "src/components/tools/category-card.tsx"), "utf8");
  assert.match(toolCard, /ToolAppIcon tool=\{tool\}/);
  assert.match(toolCard, /ArrowRight/);
  assert.match(toolCard, /text-black[^"]*dark:text-white/);
  assert.ok(toolCard.indexOf('className="mt-auto flex justify-end pt-3"') > toolCard.indexOf("tool.description"), "Tool arrow should sit at the bottom-right after the description");
  assert.match(categoryCard, /toolIcon\(category\.icon\)/);
  assert.match(categoryCard, /ArrowRight/);
  assert.match(categoryCard, /text-black dark:text-white/);
});

test("Home search shows fast indexed suggestions and opens full results only on explicit action", () => {
  const home = readFileSync(join(PROJECT_ROOT, "src/routes/index.tsx"), "utf8");
  const searchBox = readFileSync(join(PROJECT_ROOT, "src/components/tools/search-box.tsx"), "utf8");
  const brand = readFileSync(join(PROJECT_ROOT, "src/components/brand/logo.tsx"), "utf8");
  assert.match(home, /<SearchBox[\s\S]*?onValueChange=\{\(value\) => \{ queryRef\.current = value; \}\}[\s\S]*?onEnter=\{openSearchResults\}/);
  assert.doesNotMatch(home, /const \[query, setQuery\] = useState/);
  assert.match(home, /openSearchResults\(queryRef\.current\)/);
  assert.match(home, /hidePlaceholderOnFocus/);
  assert.match(home, /to: "\/search", search: \{ q: searchQuery\.trim\(\) \}/);
  assert.doesNotMatch(home, /navigate\(\{ to: "\/tools"/);
  assert.match(home, /<ToolCard key=\{tool\.id\} tool=\{tool\}/);
  assert.doesNotMatch(home, /hidden md:flex/);
  assert.match(home, /leading=\{<Logo size="search"/);
  assert.match(brand, /search: "h-9 w-14"/);
  assert.match(searchBox, /const externallyControlled = value !== undefined && onValueChange !== undefined/);
  assert.match(searchBox, /if \(!externallyControlled\) setInner\(next\)/);
  assert.match(searchBox, /onValueChange\?\.\(next\)/);
  assert.match(searchBox, /setQ\(e\.target\.value\)/);
  assert.match(searchBox, /\}, 80\);/);
  assert.match(searchBox, /const searchable = useMemo\(\(\) => getSearchableTools\(\), \[\]\)/);
  assert.match(searchBox, /prepareToolSuggestions\(searchable\)/);
  assert.match(searchBox, /suggestTools\(searchable, q, 8\)/);
  assert.match(searchBox, /suggestions\.map\(\(tool, index\)/);
  assert.match(searchBox, /role="combobox"/);
  assert.match(searchBox, /role="listbox"/);
  assert.match(searchBox, /role="option"/);
  assert.match(searchBox, /Search all tools for/);
  assert.doesNotMatch(searchBox, /searchToolResults\s*\(|searchTools\s*\(/);
  assert.match(searchBox, /placeholder=\{hidePlaceholderOnFocus && focused \? "" : placeholder\}/);
  assert.match(searchBox, /setFocused\(true\);\s*setOpen\(true\);/);
  assert.match(searchBox, /Search all tools for/);
  assert.match(searchBox, /nav\(\{ to: "\/search", search: \{ q: trimmed \} \}\)/);
  assert.match(searchBox, /if \(value !== undefined && !externallyControlled\) setInner\(value\)/);
});

test("AI Agent uses the secured backend task, while overflow navigation prioritizes Account and Wallet", () => {
  const home = readFileSync(join(PROJECT_ROOT, "src/routes/index.tsx"), "utf8");
  const header = readFileSync(join(PROJECT_ROOT, "src/components/layout/header.tsx"), "utf8");
  const assistant = readFileSync(join(PROJECT_ROOT, "src/routes/assistant.tsx"), "utf8");
  const task = readFileSync(join(PROJECT_ROOT, "src/lib/ai/server/tasks/assistant.ts"), "utf8");
  const registry = readFileSync(join(PROJECT_ROOT, "src/lib/ai/server/tasks/index.ts"), "utf8");
  assert.match(home, /<Link to="\/agent"[^>]*>AI Agent<\/Link>/);
  assert.match(header, /to="\/account"[\s\S]*?<span>Account<\/span><\/Link>/);
  assert.match(header, /to="\/wallet"[\s\S]*?<span>Wallet<\/span><\/Link>/);
  assert.match(header, /title: "Product"/);
  assert.match(header, /title: "Resources"/);
  assert.doesNotMatch(header, /Explore enV|AI Agent|Search tools|Sign in|Create account/);
  assert.match(assistant, /runAiTask\("assistant\.chat", request/);
  assert.match(assistant, /searchTools\(getActiveTools\(\), query, 8\)/);
  assert.match(assistant, /recommendedToolIds/);
  assert.match(assistant, /<ToolCard key=\{tool\.id\} tool=\{tool\}/);
  assert.match(assistant, /Describe your goal or ask about enV tools/);
  assert.match(assistant, /fetchAiAvailability\(\)/, "The AI Agent must query current backend task availability");
  assert.match(assistant, /tasks\["assistant\.chat"\] === true/, "The AI Agent must require its own task to be routable");
  assert.match(assistant, /availability !== "available"/, "The composer must remain disabled when the backend cannot serve the agent");
  assert.match(assistant, /AI Agent is temporarily unavailable/, "The unavailable agent state must be explained to users");
  assert.doesNotMatch(assistant, /I understand my message|AI responses can be inaccurate|planning, writing, and everyday work/);
  assert.match(task, /id: "assistant\.chat"/);
  assert.match(task, /privacy: "sensitive"/);
  assert.match(task, /BRAND_FACTS/);
  assert.match(task, /recommendedToolIds/);
  assert.match(task, /allowed\.has\(id\)/);
  assert.match(task, /redactSecrets/);
  assert.match(task, /wrapUntrusted/);
  assert.match(registry, /assistantChatTask/);
});

test("company pages use the supplied brand, distinct contact emails, and transparent token pricing", () => {
  const about = readFileSync(join(PROJECT_ROOT, "src/routes/about.tsx"), "utf8");
  const contact = readFileSync(join(PROJECT_ROOT, "src/routes/contact.tsx"), "utf8");
  const pricing = readFileSync(join(PROJECT_ROOT, "src/routes/pricing.tsx"), "utf8");
  const footer = readFileSync(join(PROJECT_ROOT, "src/components/layout/footer.tsx"), "utf8");
  assert.match(about, /chas-technologies-logo-transparent\.webp/);
  assert.match(about, /chas-technologies-logo-dark\.webp/);
  assert.match(about, /chAs Technologies LLC/);
  assert.match(about, /registered in Delaware, USA/);
  assert.match(contact, /logo-home-transparent\.png/);
  assert.match(contact, /logo-home-dark\.png/);
  assert.match(contact, /chas-technologies-logo-transparent\.webp/);
  assert.match(contact, /chas-technologies-logo-dark\.webp/);
  assert.match(contact, /mailto:envtoolkit@gmail\.com/);
  assert.match(contact, /mailto:chastechnologiesllc@gmail\.com/);
  assert.match(pricing, /Before a metered operation/);
  assert.match(pricing, /Rates depend on the operation and measured work/);
  assert.match(pricing, /Rates depend on the operation and measured work/);
  assert.match(pricing, /Open Wallet/);
  assert.match(pricing, /Explore token guide/);
  assert.match(footer, /chAs Technologies LLC · enV/);
});

test("Web information routes contain complete company, privacy, terms, disclaimer, and responsible-use content", () => {
  const privacy = readFileSync(join(PROJECT_ROOT, "src/routes/privacy.tsx"), "utf8");
  const terms = readFileSync(join(PROJECT_ROOT, "src/routes/terms.tsx"), "utf8");
  const disclaimer = readFileSync(join(PROJECT_ROOT, "src/routes/disclaimer.tsx"), "utf8");
  const responsibleUse = readFileSync(join(PROJECT_ROOT, "src/routes/responsible-use.tsx"), "utf8");
  const pricing = readFileSync(join(PROJECT_ROOT, "src/routes/pricing.tsx"), "utf8");
  for (const section of ["Information stored on your device", "Connected tools and service providers", "Cookies, sessions, and account requests", "Payments and tokens"]) {
    assert.ok(privacy.includes(section), `Privacy page is missing ${section}`);
  }
  assert.match(privacy, /Groq, OpenRouter, and Google Gemini/);
  assert.match(privacy, /aged 13 or older/);
  assert.match(privacy, /chAs Technologies LLC/);
  for (const section of ["Using enV", "Accounts and contact exchange", "Your content and tool results", "Availability and changes", "Tokens and pricing", "Disclaimer and limits"]) {
    assert.ok(terms.includes(section), `Terms page is missing ${section}`);
  }
  assert.match(disclaimer, /Not professional advice/);
  assert.match(disclaimer, /Verify every result/);
  assert.match(responsibleUse, /Do not use enV to/);
  assert.match(responsibleUse, /aged 13 or older/);
  assert.match(responsibleUse, /Reporting a concern/);
  assert.match(terms, /at least 13 years old/);
  assert.match(terms, /The Pricing page explains the token conversion reference/);
  assert.match(terms, /Before any purchase is confirmed, the applicable price, currency, taxes, payment method, refund terms, expiry rules/);
  assert.match(terms, /Token accounting and usage records are governed by the wallet ledger/);
  assert.match(pricing, /Token conversion reference/);
  assert.match(pricing, /Before a metered operation/);
  assert.match(privacy, /registered in Delaware, USA/);
  assert.match(terms, /Governing Law and Venue/);
  assert.match(terms, /governed by the laws of the State of Delaware, United States/);
  assert.match(terms, /courts located in Delaware/);
});

test("web brand lockups use the canonical light and dark assets in the home hero", () => {
  const logo = readFileSync(join(PROJECT_ROOT, "src/components/brand/logo.tsx"), "utf8");
  const header = readFileSync(join(PROJECT_ROOT, "src/components/layout/header.tsx"), "utf8");
  const shell = readFileSync(join(PROJECT_ROOT, "src/components/layout/app-shell.tsx"), "utf8");
  const home = readFileSync(join(PROJECT_ROOT, "src/routes/index.tsx"), "utf8");
  const footer = readFileSync(join(PROJECT_ROOT, "src/components/layout/footer.tsx"), "utf8");
  assert.match(logo, /logo-header-transparent\.png/);
  assert.match(logo, /logo-header-dark\.png/);
  assert.match(logo, /logo-home-transparent\.png/);
  assert.match(logo, /logo-home-dark\.png/);
  assert.match(logo, /hero: "h-\[56px\] w-\[142px\] sm:h-\[64px\] sm:w-\[163px\]"/);
  assert.doesNotMatch(logo, /<svg/);
  assert.match(header, /aria-label="Home"/);
  assert.match(home, /<Logo size="hero"\s*\/>/);
  assert.match(home, /pt-1/);
  assert.match(home, /sm:pt-1/);
  assert.match(home, /className="mt-4 max-w-3xl sm:mt-5"/);
  assert.match(home, /containerClassName="flex h-16 w-full items-center gap-4 rounded-full border border-border-strong bg-surface px-4/);
  assert.match(home, /sm:h-\[72px\] sm:gap-4 sm:px-5/);
  assert.match(home, /inputClassName="[^\"]*text-left/);
  assert.doesNotMatch(home, /pl-\[76px\]/);
  assert.match(home, /sm:mt-5/);
  assert.match(home, /loadHomeTrendingTools\(\)/);
  assert.match(home, /fetch\("\/api\/analytics\/trending"/);
  assert.doesNotMatch(home, /index >= 6 \? "hidden md:flex"/);
  assert.match(home, /text-xl font-semibold text-accent sm:text-2xl/);
  assert.match(home, /AI Agent/);
  assert.match(home, /<Link to="\/tokens" aria-label="Open token dashboard"[^>]*>Total token<\/Link>/);
  assert.doesNotMatch(home, /Total token\s*=\s*\d+/, "Home must not display a fabricated token balance");
  assert.match(home, /to="\/tokens" aria-label="Open token dashboard"/);
  assert.match(home, /mt-4 grid w-\[84%\] max-w-\[40rem\] grid-cols-2 gap-2/);
  assert.match(home, /items-center justify-center rounded-xl/);
  assert.match(home, /text-center text-\[11\.1px\]/);
  assert.match(home, /MostUsedToolsTray tools=\{mostUsedTools\}/);
  assert.match(home, /Your most-used tools/);
  assert.match(home, /personal-tools-scroll snap-x snap-mandatory/);
  assert.doesNotMatch(home, /prefsHydrated|aria-busy=\{!prefsHydrated\}/, "Personal shortcuts must render with the homepage rather than wait for preferences hydration");
  assert.match(home, /h-\[112px\] min-h-\[112px\] w-full max-w-3xl shrink-0/);
  const tokenShortcutIndex = home.indexOf('<Link to="/tokens" aria-label="Open token dashboard"');
  const personalToolsIndex = home.indexOf("<MostUsedToolsTray");
  const mainToolFeedIndex = home.indexOf('<ToolSection title="Trending tools"');
  assert.ok(tokenShortcutIndex >= 0 && tokenShortcutIndex < personalToolsIndex && personalToolsIndex < mainToolFeedIndex, "Home should place the Token Dashboard shortcut and personal tools before the main tool feed");
  assert.match(home, /md:grid-cols-3/);
  assert.doesNotMatch(home, /Explore all tools/);
  assert.doesNotMatch(shell, /MobileNav/);
  assert.match(footer, /<Logo\s*\/>/);
});

test("share metadata is generated from the project card without third-party defaults", () => {
  const root = workspace();
  const tags = ogHeadTags({ host: "env-toolkit.vercel.app", site: { title: "enV", description: "Browser tools", card: "custom" }, cwd: root }).join("\n");
  assert.match(tags, /https:\/\/env-toolkit\.vercel\.app\/og\.jpg/);
  assert.match(tags, /Browser tools/);
  assert.doesNotMatch(tags, /\.app\.me|extensions\.js/);
  const noCard = ogHeadTags({ host: "env-toolkit.vercel.app", site: { title: "enV" }, cwd: workspace({ card: false }) }).join("\n");
  assert.doesNotMatch(noCard, /og:image/);
  assert.deepEqual(snapshotOgIdentity(root).site.card, "custom");
});

test("head injection escapes values, removes stale share tags, and is idempotent", () => {
  const root = workspace();
  const input = '<!doctype html><html><head><title>enV</title><meta property="og:title" content="old"><meta name="description" content="Keep me"></head><body>ok</body></html>';
  const once = injectSiteMetadata(input, { host: "env-toolkit.vercel.app", cwd: root, site: { title: 'enV "safe"', card: "custom" } });
  assert.match(once, /content="enV &quot;safe&quot;"/);
  assert.match(once, /content="Keep me"/);
  assert.equal((once.match(/property="og:title"/g) ?? []).length, 1);
  const twice = injectSiteMetadata(once, { host: "env-toolkit.vercel.app", cwd: root, site: { title: 'enV "safe"', card: "custom" } });
  assert.equal((twice.match(/property="og:title"/g) ?? []).length, 1);
  assert.doesNotMatch(twice, /manifest\\.webmanifest|apple-touch-icon|apple-mobile-web-app/);
});

test("streaming injector handles a head close split across chunks", () => {
  const root = workspace();
  const injector = createHeadInjector({ host: "env-toolkit.vercel.app", cwd: root, site: { title: "enV", card: "custom" } });
  const outputs = [
    ...injector.push(Buffer.from("<html><head><title>enV</title></he")),
    ...injector.push(Buffer.from("ad><body>content")),
    ...injector.flush(),
  ];
  const html = Buffer.concat(outputs).toString();
  assert.match(html, /\/og\.jpg/);
  assert.doesNotMatch(html, /manifest\\.webmanifest|apple-touch-icon|apple-mobile-web-app/);
  assert.match(html, /<body>content/);
});


test("site metadata plugin exposes identity and preserves share metadata", () => {
  const root = workspace();
  const plugin = siteMetaPlugin();
  plugin.configResolved({ root });
  assert.equal(plugin.name, "env:site-meta");
  assert.equal(plugin.resolveId(SITE_IDENTITY_ID), "\0" + SITE_IDENTITY_ID);
  assert.match(plugin.load("\0" + SITE_IDENTITY_ID), /siteIdentity/);
  assert.equal(isDocumentPath("/tools/color-picker"), true);
  assert.equal(isDocumentPath("/api/auth/session"), false);
  const transformed = plugin.transformIndexHtml("<html><head></head><body></body></html>");
  assert.match(transformed, /property="og:title"/);
  assert.doesNotMatch(transformed, /manifest\\.webmanifest|apple-touch-icon|apple-mobile-web-app/);
  rmSync(root, { recursive: true, force: true });
});
