#!/usr/bin/env node
/** Dependency-free regression audit for the requested Account/Wallet and screenshot-scoped overflow menu. */
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
const errors = [];
const read = path => { try { return readFileSync(resolve(path), "utf8"); } catch { errors.push(`Missing file: ${path}`); return ""; } };
const requireText = (path, fragments, label = path) => {
  const source = read(path);
  for (const item of fragments) if (!source.includes(item)) errors.push(`${label} is missing ${item}`);
  return source;
};

const footer = requireText("src/components/layout/footer.tsx", ["<footer", "chAs Technologies LLC", "<Logo />", "Privacy", "Terms", "Disclaimer", "Responsible use"], "Web footer");
if (["Token guide", "Help center", "Blog & guides", "Product", "Resources"].some(item => footer.includes(item))) errors.push("Product and Resources groups must be moved out of the web footer.");
const header = requireText("src/components/layout/header.tsx", ["/account", "/wallet", "/about", "/tools", "/pricing", "/token-guide", "/help", "/blog", "/contact", "/report-bugs", "/suggest-tool", 'title: "Product"', 'title: "Resources"'], "Web overflow menu");
const webMenu = header.match(/<details\b[^>]*className="group relative"[^>]*>[\s\S]*?<\/details>/)?.[0] ?? "";
for (const removed of ["Explore enV", "Product, help, and account links", 'to="/agent"', "AI Agent", "Search tools", "Sign in", "Create account", "/privacy", "/terms", "/disclaimer", "/responsible-use"]) {
  if (webMenu.includes(removed)) errors.push(`Web overflow menu still contains removed item: ${removed}`);
}
if (!webMenu.includes('to="/account"') || !webMenu.includes('to="/wallet"')) errors.push("Account must appear before Wallet at the top of the overflow menu.");
const mobileViewPosition = webMenu.indexOf("Mobile view");
const tabletViewPosition = webMenu.indexOf("Tablet view");
const desktopViewPosition = webMenu.indexOf("Desktop view");
if (!(mobileViewPosition >= 0 && mobileViewPosition < tabletViewPosition && tabletViewPosition < desktopViewPosition)) errors.push("View modes must be ordered Mobile, Tablet, then Desktop.");
if (webMenu.includes("Select an active mode again") || webMenu.includes("overflow-y-auto") || webMenu.includes("max-h-")) errors.push("Overflow card must not include its removed reset hint or internal vertical scrolling.");
if (!header.includes('document.addEventListener("pointerdown", closeFromOutside)')) errors.push("Overflow menu must close after an outside click.");
if (!webMenu.includes("fixed right-3") || !webMenu.includes("w-[15.5rem]") || !webMenu.includes("max-w-[calc(100vw_-_5rem)]")) errors.push("Overflow card must remain right-aligned and compact on mobile instead of spanning nearly the whole screen.");
const viewModeBlock = webMenu.slice(webMenu.indexOf('aria-label="View mode"'), webMenu.indexOf("</section>", webMenu.indexOf('aria-label="View mode"')));
if (webMenu.includes("Automatic view") || webMenu.includes('chooseViewMode("auto")')) errors.push("Device detection must remain the default, not a selectable fourth view mode.");
if (viewModeBlock.split('<button type="button"').length - 1 !== 3) errors.push("The overflow menu must expose exactly three selectable view modes.");
if (!viewModeBlock.includes("<Smartphone size={16}") || !viewModeBlock.includes("<Tablet size={16}") || !viewModeBlock.includes("<Monitor size={16}")) errors.push("Mobile, tablet, and desktop views must have distinct device icons.");
if ((viewModeBlock.match(/className=\{MENU_VIEW_ITEM_CLASS\}/g) ?? []).length !== 3 || !header.includes('const MENU_VIEW_ITEM_CLASS = `${MENU_ITEM_BASE_CLASS} justify-start gap-2.5`;') || (viewModeBlock.match(/className="flex min-w-0 flex-1 items-center gap-2.5"/g) ?? []).length !== 3) errors.push("Mobile, tablet, and desktop icons must have consistent small spacing before their labels, matching Settings and Help & feedback.");
if (!webMenu.includes("text-accent") || !header.includes("MENU_ITEM_CLASS")) errors.push("Overflow section headings and all menu rows must use the shared visual styles.");
for (const [label, iconMarkup] of [
  ["Account", '<UserRound size={16}'], ["Wallet", '<Wallet size={16}'],
  ["Settings", '<SettingsIcon size={16}'], ["Help & feedback", '<MessageCircle size={16}'],
]) {
  if (!webMenu.includes(iconMarkup)) errors.push("Overflow item is missing its icon: " + label);
}
for (const [label, iconName] of [
  ["About", "Info"], ["Tools", "Wrench"], ["Pricing", "CreditCard"],
  ["Token guide", "Coins"], ["Help center", "LifeBuoy"], ["Blog & guides", "BookOpen"], ["Contact", "Mail"],
  ["Report bugs", "Bug"], ["Suggest a tool", "Lightbulb"],
]) {
  if (!header.includes('label: "' + label + '", icon: ' + iconName)) errors.push("Overflow link data is missing the expected icon for " + label);
}

if (!header.includes('label: "Report bugs", icon: Bug') || !header.includes('label: "Suggest a tool", icon: Lightbulb')) errors.push("Overflow menu must expose Report bugs and Suggest a tool through the shared menu link configuration.");
for (const item of ["Mobile view", "Tablet view", "Desktop view", "Settings", "Help & feedback"]) {
  if (!webMenu.includes(item)) errors.push("Web overflow menu is missing requested item: " + item);
}
for (const path of ["src/routes/settings.tsx", "src/routes/help-feedback.tsx", "src/routes/report-bugs.tsx", "src/routes/suggest-tool.tsx", "src/components/feedback/feedback-request-page.tsx"]) {
  if (!existsSync(resolve(path))) errors.push("Missing requested settings/support feature: " + path);
}
const settingsPage = requireText("src/routes/settings.tsx", ['createFileRoute("/settings")', "themePreference", "setThemePreference", "setViewMode", "Reset appearance and display mode"], "Settings page");
const viewOptionsStart = settingsPage.indexOf("const viewOptions:");
const viewOptionsEnd = settingsPage.indexOf("\n];", viewOptionsStart);
const viewOptionsBlock = viewOptionsStart >= 0 && viewOptionsEnd > viewOptionsStart ? settingsPage.slice(viewOptionsStart, viewOptionsEnd) : "";
const viewChoicePositions = ["mobile", "tablet", "desktop"].map((mode) => viewOptionsBlock.indexOf('value: "' + mode + '"'));
if (viewChoicePositions.some((position) => position < 0) || !(viewChoicePositions[0] < viewChoicePositions[1] && viewChoicePositions[1] < viewChoicePositions[2]) || viewOptionsBlock.includes("Automatic") || viewOptionsBlock.includes('value: "auto"')) errors.push("Settings must offer only Mobile, Tablet and Desktop view choices, in that order.");
if (!settingsPage.includes("const viewMode = usePrefs((state) => state.viewMode)") || !settingsPage.includes("const selected = viewMode === option.value")) errors.push("Settings must show the detected or manually selected effective device mode.");
const feedbackPage = requireText("src/routes/help-feedback.tsx", ['createFileRoute("/help-feedback")', "mailto:envtoolkit@gmail.com", "Nothing is sent until you review", "required", "maxLength={3000}"], "Help and feedback page");
const focusedFeedbackPages = requireText("src/components/feedback/feedback-request-page.tsx", ["Report bugs", "Suggest a tool", "mailto:envtoolkit@gmail.com", "Nothing is sent until you review it", "maxLength={3000}"], "Report bugs and suggest a tool pages");
requireText("src/routes/report-bugs.tsx", ['createFileRoute("/report-bugs")', 'kind="bug"'], "Report bugs route");
requireText("src/routes/suggest-tool.tsx", ['createFileRoute("/suggest-tool")', 'kind="suggestion"'], "Suggest a tool route");
const preferences = requireText("src/lib/storage.ts", ["env:view-mode:v2", "LEGACY_VIEW_MODE_KEY", "themePreference", "setThemePreference", "setViewMode", "applyViewMode", "viewModePreference", 'viewMode: "mobile"'], "Persistent display preferences");
const viewModePolicy = requireText("src/lib/view-mode.ts", ['ViewMode = "mobile" | "tablet" | "desktop"', 'ViewModePreference = ViewMode | "auto"', "detectDefaultViewMode", "VIEW_MODE_BOOTSTRAP_SCRIPT", 'env:view-mode:v2', 'env:view-mode"', "legacyPreference", 'validPreference && preference !== "auto" ? preference : detected'], "Automatic device-class detection, legacy migration and first-paint bootstrap");
const rootRoute = requireText("src/routes/__root.tsx", ["INITIAL_THEME_SCRIPT", 'localStorage.getItem("env:theme")', "prefers-color-scheme: dark", 'classList.toggle("dark", dark)', "VIEW_MODE_BOOTSTRAP_SCRIPT"], "Root theme and view-mode initialization");
const appShell = requireText("src/components/layout/app-shell.tsx", ["env-app-shell", "useHydratePrefs"], "Device-width app shell");
const displayStyles = requireText("src/styles.css", ['html[data-env-view-mode="mobile"] .env-app-shell', 'html[data-env-view-mode="tablet"] .env-app-shell', 'html[data-env-view-mode="desktop"] .env-app-shell'], "Mobile, tablet and desktop app widths");
const themeBootstrapPosition = rootRoute.indexOf("<script dangerouslySetInnerHTML");
const headContentPosition = rootRoute.indexOf("<HeadContent />");
if (themeBootstrapPosition < 0 || headContentPosition < 0 || themeBootstrapPosition > headContentPosition) errors.push("Saved/system theme must be applied before HeadContent loads the stylesheet.");
const viewBootstrapPosition = rootRoute.indexOf("__html: VIEW_MODE_BOOTSTRAP_SCRIPT");
if (viewBootstrapPosition < 0 || headContentPosition < 0 || viewBootstrapPosition < headContentPosition) errors.push("Saved or detected device view must be applied after the viewport meta is present and before the body can paint.");
if (!viewModePolicy.includes("Android") || !viewModePolicy.includes("MacIntel")) errors.push("Automatic view detection must recognize Android tablets and iPadOS desktop-class user agents.");
if (appShell.includes("widthClass") || appShell.includes("viewMode ===")) errors.push("The first AppShell render must not impose a mobile-only width before saved device preferences hydrate.");
if (!displayStyles.includes('html[data-env-view-mode="mobile"]') || !displayStyles.includes('html[data-env-view-mode="tablet"]') || !displayStyles.includes('html[data-env-view-mode="desktop"]')) errors.push("The global app shell must provide distinct widths for all three device classes.");
if (!settingsPage.includes('value: "system"')) errors.push("Settings must support following the operating-system theme.");
if (!feedbackPage.includes("email app opens")) errors.push("Help & feedback must disclose that feedback is prepared in the user\'s email app.");
if (!preferences.includes("viewport.content = DEFAULT_VIEWPORT")) errors.push("Mobile view must restore the responsive viewport.");

for (const path of ["src/routes/account.tsx", "src/routes/wallet.tsx", "src/routes/login.tsx", "src/routes/signup.tsx", "src/routes/forgot-password.tsx", "src/routes/reset-password.tsx", "src/routes/api/auth/$.ts", "src/routes/agent.tsx", "src/routes/token-dashboard.tsx", "src/routes/token-guide.tsx", "src/components/billing/token-dashboard.tsx", "server/routes/api/billing/token-usage.get.ts", "src/lib/billing/token-usage.server.ts"]) if (!existsSync(resolve(path))) errors.push(`Missing route: ${path}`);
const account = requireText("src/routes/account.tsx", [
  'createFileRoute("/account")',
  "component: Account",
  "useCurrentUserState()",
  "const loadAccountProfile = createServerFn({ method: \"GET\" }).handler",
  "legacyAccountProfileServerFunction = loadAccountProfile",
  'if (!activeUser) return <AuthPage mode="sign-in" />',
  "setSessionTimedOut",
  "setTimeout(() => setSessionTimedOut(true), 10_000)",
  "if (sessionError || sessionTimedOut)",
  "Profile details",
  "coverInput",
  "avatarInput",
  "authClient.updateUser({ name })",
  'authClient.changeEmail({ newEmail, callbackURL: "/account" })',
  'to: "/wallet" as const',
  'to: "/token-dashboard" as const',
  'to: "/settings" as const',
  "bg-red-600",
  "signOut",
], "Session-aware editable Account profile");
if (account.includes('loader: () => loadAccountProfile()')) errors.push("New account visits must not wait on the backward-compatible server-function endpoint.");
for (const removed of ["Loading your profile", "Good to see you", "enV · Profile", "Welcome to your personal enV space", "Account status", "Your enV shortcuts", "Jump straight to the things you use most", "Need to leave?"]) {
  if (account.includes(removed)) errors.push("Account profile still contains removed text: " + removed);
}
if (!account.includes("profileImageUrl") || !account.includes("initials")) errors.push("The Account profile must show the available profile photo or a derived initials avatar.");
if (!account.includes('aria-label="Edit name"') || !account.includes('aria-label="Edit email"')) errors.push("Name and email must each have an edit control.");
if (!account.includes('aria-label="Change cover photo"') || !account.includes('aria-label="Change profile photo"')) errors.push("The cover and avatar must each have a camera upload control.");
if (account.includes('capture="environment"') || account.includes('capture="user"')) errors.push("Profile image controls must open the platform picker instead of forcing camera capture.");
if (!account.includes("ArrowRight") || !account.includes("account-shortcut-arrow") || !account.includes("account-shortcut-title")) errors.push("Account shortcut controls must expose the mobile arrow and device-aware centered title.");
if (!displayStyles.includes(".account-shortcut-arrow") || !displayStyles.includes('html[data-env-view-mode="mobile"] .env-app-shell .account-shortcut-arrow')) errors.push("Account shortcut arrows must be hidden in tablet/desktop mode and visible only in mobile mode.");
if (!account.includes("truncate whitespace-nowrap") || account.includes('block break-all text-sm font-medium')) errors.push("Profile name and email values must stay on one line and truncate rather than wrap.");
if (!account.includes("text-fg")) errors.push("Shortcut icons must follow the active theme's foreground colour.");
if (!existsSync(resolve("server/routes/api/account/profile-media.ts"))) errors.push("Missing authenticated profile media upload endpoint.");
if (!existsSync(resolve("migrations/0021_account_profile_media.sql"))) errors.push("Missing account profile media migration.");
const tokenDashboard = requireText("src/components/billing/token-dashboard.tsx", ["Welcome to your token dashboard"], "Token dashboard");
if (tokenDashboard.includes("Sign in to load your real enV balance") || tokenDashboard.includes(">Sign in</Link>")) errors.push("Token dashboard must not show the redundant sign-in prompt card.");
if (!tokenDashboard.includes('wallet ? tokenLabel(wallet.availableTokens) : "—"')) errors.push("Token dashboard must not show a fabricated zero balance when account data is unavailable.");
if (!tokenDashboard.includes('loadState === "loading" ? null')) errors.push("Token dashboard must not render a textual loading placeholder while the first request is pending.");
const wallet = requireText("src/routes/wallet.tsx", ['createFileRoute("/wallet")', "Tag enV on your videos", "Refer a friend"], "Wallet page");
if (!wallet.includes("Total enV balance") && !wallet.includes("Total balance")) errors.push("Wallet page is missing its visible balance label.");
for (const item of ['const isWalletPage = pathname === "/wallet"', '<h1 className="text-xl font-semibold tracking-tight text-fg sm:text-2xl">Wallet</h1>', 'aria-label="Notifications"', 'aria-label="Profile and account"']) {
  if (!header.includes(item)) errors.push(`Wallet shared header is missing ${item}`);
}
const authPage = requireText("src/components/auth/auth-page.tsx", ['type="email"', 'autoComplete={isSignUp ? "new-password" : "current-password"}', "Confirm password", "EyeOff", "Sign in with Google", "Sign in with Apple", "Forgot password?", '"/signup"'], "Sign-in/sign-up page");
if (authPage.includes("Authentication is disabled until production")) errors.push("Sign-in/sign-up UI still displays the configuration warning.");
const tokenPage = requireText("src/routes/token-guide.tsx", ["Token guide", "Tool-by-tool token explanations", "Balance & history"], "Token guide");
for (const removed of ["Preview only", "Prices are not charged in this preview", "All generated rates are provisional", "Purchases and automatic token deductions are disabled"]) if (tokenPage.includes(removed)) errors.push(`Token guide still contains placeholder wording: ${removed}`);
const home = requireText("src/routes/index.tsx", ['to="/tokens" aria-label="Open token dashboard"', "AI Agent", "Total token"], "Home token dashboard link");
const auth = requireText("src/lib/auth/server.ts", ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "sendVerificationEmail", "sendResetPassword", "socialProviders", "googleConfigured", "appleConfigured"], "Server auth wiring");
requireText("src/lib/auth/client.ts", ["VITE_AUTH_ENABLED", "VITE_AUTH_EMAIL_ENABLED"], "Auth client gates");

const nativeAndroid = requireText("apps/android/app/src/main/java/com/chastech/env/MainActivity.kt", ['Text("Account")', 'Text("Wallet")', 'Text("PRODUCT"', 'Text("RESOURCES"', 'Text("Token guide")', 'Text("Report bugs")', 'Text("Suggest a tool")', 'informationPage = "token-guide"', 'informationPage = "report-bugs"', 'informationPage = "suggest-tool"', "FooterLegalLinks"], "Android menu/footer");
const androidMenu = nativeAndroid.split("DropdownMenu(expanded = overflowExpanded, onDismissRequest = { overflowExpanded = false })")[1]?.split("colors = TopAppBarDefaults.topAppBarColors")[0] ?? "";
for (const removed of ['Text("AI Agent")', 'Text("Sign in")', 'Text("Create account")', 'Text("Search tools")', 'Text("LEGAL")']) if (androidMenu.includes(removed)) errors.push(`Android overflow menu still contains ${removed}`);
requireText("apps/android/app/src/main/java/com/chastech/env/NativeInformationScreen.kt", ['"help" -> "Help center"', '"token-guide" -> "Token guide"', '"report-bugs" -> "Report bugs"', '"suggest-tool" -> "Suggest a tool"', 'NativeFeedbackRequestPage(isBugReport = true)', 'NativeFeedbackRequestPage(isBugReport = false)', 'Text("Continue to sign in")', 'https://envtools.store/account'], "Android Account/token/feedback pages");
if (!androidMenu.includes('Uri.parse("https://envtools.store/account")')) errors.push("Android Account must open the unified enV sign-in page directly.");

const ios = requireText("apps/ios/enV/enVApp.swift", ['Button("Account")', 'Button("Wallet")', 'Section("PRODUCT")', 'Section("RESOURCES")', 'Button("Report bugs")', 'Button("Suggest a tool")'], "iOS overflow menu");
const iosMenuStart = ios.indexOf("Menu {", ios.indexOf("ToolbarItemGroup(placement: .topBarTrailing)"));
const iosMenuEnd = ios.indexOf("} label: {", iosMenuStart);
const iosMenu = iosMenuStart >= 0 && iosMenuEnd > iosMenuStart ? ios.slice(iosMenuStart, iosMenuEnd) : "";
for (const removed of ['Button("AI Agent")', 'Button("Sign in")', 'Button("Create account")', 'Button("Search tools")', 'Section("LEGAL")']) if (iosMenu.includes(removed)) errors.push(`iOS overflow menu still contains ${removed}`);
const iosViews = requireText("apps/ios/enV/ContentViews.swift", ['HomePreviewBar(title: "Total token", action: { onInformation("token-dashboard") }', "private struct WebHomeFooter: View", 'linkGroup("Legal"', "Estimated tokens across enV tools", 'case "report-bugs": NativeFeedbackRequestView(isBugReport: true)', 'case "suggest-tool": NativeFeedbackRequestView(isBugReport: false)', 'private struct NativeFeedbackRequestView: View']);
if (/linkGroup\("Product"|linkGroup\("Resources"/.test(iosViews)) errors.push("iOS footer still renders the moved Product/Resources groups.");
if (!iosMenu.includes('https://envtools.store/account')) errors.push("iOS Account must open the unified enV sign-in page directly.");
if (!iosViews.includes('Button("Continue to sign in")') || !iosViews.includes('https://envtools.store/account')) errors.push("iOS Account entry must use the shared enV sign-in page.");

const blogLayout = requireText("src/routes/blog.tsx", [
  'createFileRoute("/blog")',
  "<Outlet />",
], "Blogs & Guides route outlet");
const blogPage = requireText("src/routes/blog.index.tsx", [
  "Blogs &amp; Guides",
  'placeholder="Search blogs, guides, and tools…"',
  "md:flex-row md:items-center md:justify-between",
  "Search blogs, guides, and tools",
  'to="/blog/$slug"',
  'params={{ slug: "tool-" + tool.id }}',
  "compareToolNames",
  "Browse articles and guides",
  "Back to tool guides",
], "Web Blogs & Guides");
if (blogLayout.includes("Outlet") && !blogLayout.includes("<Outlet />")) errors.push("Blogs & Guides parent route must render the selected index or guide child.");
if (blogPage.includes("enV knowledge centre")) errors.push("Web Blogs & Guides must not show the removed knowledge-centre badge.");
if (blogPage.includes('aria-label="Knowledge centre sections"')
  || blogPage.includes("Find documentation for a tool")
  || blogPage.includes("Search by tool name, category, keyword, or purpose.")) {
  errors.push("Web Blogs & Guides must not show the removed tab row or tool-introduction block.");
}
if (!blogPage.includes("Browse articles and guides") || !blogPage.includes("Back to tool guides")) errors.push("Blogs & Guides must preserve a simple path between tool documentation and product articles.");
if (blogPage.includes('aria-label="Knowledge centre contents"')
  || blogPage.includes("Practical instructions")
  || blogPage.includes("documented entries")
  || blogPage.includes("tools.length.toLocaleString()")
  || blogPage.includes("BLOG_ARTICLES.length.toLocaleString()")) {
  errors.push("Web Blogs & Guides must not show the removed catalogue summary cards or count badges.");
}
if (!blogPage.includes('to="/blog/$slug"') || !blogPage.includes('params={{ slug: "tool-" + tool.id }}')) errors.push("Tool catalogue entries must use typed, directly addressable guide URLs.");
if (!blogPage.includes('sensitivity: "base", numeric: true')) errors.push("Tool guides on the Blogs & Guides page must be sorted alphabetically.");
if (blogPage.includes('placeholder="Search tools and guides…')) errors.push("Web Blogs & Guides must not show a duplicate search field below the header.");
if (!blogPage.includes('md:flex-row md:items-center md:justify-between') || !blogPage.includes('md:w-[24rem] md:shrink-0')) errors.push("Blogs & Guides heading and search must share one aligned header row at desktop widths.");

const androidGradle = requireText("apps/android/app/build.gradle.kts", ['androidx.browser:browser:1.8.0'], "Android in-app browser dependency");
const androidBlogBrowser = requireText("apps/android/app/src/main/java/com/chastech/env/MainActivity.kt", [
  "CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(context, Uri.parse(\"https://envtools.store/blog\"))",
], "Android shared Blogs & Guides route");
if (androidBlogBrowser.includes("https://en-v.vercel.app/blog")) errors.push("Android Blogs & Guides must use the canonical envtools.store URL.");

const iosBlogBrowser = requireText("apps/ios/enV/enVApp.swift", [
  "import SafariServices",
  "@State private var isShowingBlogGuides = false",
  'Button("Blog & guides") { isShowingBlogGuides = true }',
  'fullScreenCover(isPresented: $isShowingBlogGuides)',
  'EnVSafariBrowser(url: url)',
  "https://envtools.store/blog",
], "iOS shared Blogs & Guides route");
if (iosBlogBrowser.includes("https://en-v.vercel.app/blog")) errors.push("iOS Blogs & Guides must use the canonical envtools.store URL.");

const toolTypes = requireText("src/types/tool.ts", ["export const CATEGORY_IDS = ["], "Tool category definitions");
const categoryDeclaration = toolTypes.match(/export const CATEGORY_IDS = \[([\s\S]*?)\] as const;/);
const declaredCategories = categoryDeclaration
  ? [...categoryDeclaration[1].matchAll(/"([a-z]+)"/g)].map(match => match[1])
  : [];
const toolDocumentation = requireText("src/lib/tool-documentation.ts", [
  "function toolSpecificGuidance(tool: ToolMeta)",
  "const CATEGORY_TASK_GUIDANCE:",
  'id: "when-to-use"',
  'heading: "When to use this tool"',
  "specific.validation",
  "steps: specific.steps ?? usageSteps(tool)",
  "function usageSteps(tool: ToolMeta)",
  'id: "troubleshooting"',
], "Full tool documentation generator");
const categoryTaskBlock = toolDocumentation.match(/const CATEGORY_TASK_GUIDANCE:[\s\S]*?= \{([\s\S]*?)\n\};/);
const documentedCategories = categoryTaskBlock
  ? [...categoryTaskBlock[1].matchAll(/^ {2}([a-z]+): \{/gm)].map(match => match[1])
  : [];
const missingCategoryGuidance = declaredCategories.filter(category => !documentedCategories.includes(category));
if (missingCategoryGuidance.length) errors.push("Full tool guides are missing tailored task guidance for categories: " + missingCategoryGuidance.join(", "));

const guideRenderer = requireText("src/routes/blog.$slug.tsx", [
  "section.steps ?",
  '<ol className="list-decimal space-y-2 pl-5 text-sm leading-6 text-muted">',
  "Read the full guide",
  "href={toolDocumentationPath(item)}",
  "getSearchableTools().find((candidate) => candidate.id === toolId)",
], "Full tool guide renderer");
if (!existsSync(resolve("scripts/check-blog-guide-navigation.mjs"))) errors.push("Missing browser regression test for Read the full guide navigation.");
if (!guideRenderer.includes("section.bullets ?")) errors.push("Tool guides must render their troubleshooting and validation lists.");
const toolShell = requireText("src/components/tools/tool-shell.tsx", ["What this tool does", "toolDocumentationPath(tool)", "Read the full guide"], "Tool purpose and guide link");
if (toolShell.includes("getToolDocumentation(tool)") || toolShell.includes("documentation.map") || !toolShell.includes("href={toolDocumentationPath(tool)}")) errors.push("Tool detail pages must show the purpose description and link to the separate guide without rendering the long guide inline.");

if (errors.length) { console.error(`Account/Wallet navigation audit failed with ${errors.length} error(s):`); for (const error of errors) console.error(`- ${error}`); process.exit(1); }
console.log("Account/Wallet navigation audit passed: Product/Resources groups, separate Wallet page, direct shared Account sign-in, password controls, Google/Apple actions, token guide, and Legal footer are present.");
