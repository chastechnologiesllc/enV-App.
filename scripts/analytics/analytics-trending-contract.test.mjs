import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

const analyticsServer = source("src/lib/analytics/analytics.server.ts");
const renderGateway = source("processor/server.mjs");
const trendingRoute = source("server/routes/api/analytics/trending.get.ts");
const home = source("src/routes/index.tsx");
const homeTrendingLoader = source("src/lib/analytics/trending.functions.ts");
const dashboard = source("src/routes/userbehavior.tsx");
const android = source("apps/android/app/src/main/java/com/chastech/env/MainActivity.kt");
const androidClient = source("apps/android/app/src/main/java/com/chastech/env/NativeTrendingToolsClient.kt");
const ios = source("apps/ios/enV/ContentViews.swift");

test("public Trending ranks exact 30-day shared views plus deduplicated consented tool starts", () => {
  assert.ok(analyticsServer.includes("export async function getPublicTrendingTools()"));
  const publicResult = analyticsServer.slice(
    analyticsServer.indexOf("export async function getPublicTrendingTools"),
    analyticsServer.indexOf("export async function runAnalyticsRetention"),
  );
  for (const token of [
    "tool_community_daily_view_snapshots", "tool_community_views",
    "snapshot_day >= current_date - 29", "view_date >= current_date - 29",
    "s.snapshot_day = v.view_date", "s.tool_id = v.tool_id",
    "product_analytics_daily_snapshots", "product_analytics_events",
    "received_at >= current_date - 29", "received_at < current_date + interval '1 day'",
    "s.snapshot_day = e.received_at::date", "s.platform = e.platform",
    "s.tool_id = e.tool_id", "s.event_name = e.event_name",
    "tool_started", "tool_completed",
    "sum(views + starts)::bigint as total_usage",
    "order by total_usage desc, starts desc, completed desc, views desc, last_activity desc, tool_id asc",
    "windowDays: 30", 'return empty("unavailable")',
    "PUBLIC_TRENDING_TOOL_LIMIT * 3", "activeToolIds.has(id)",
  ]) assert.ok(publicResult.includes(token), "Trending query must include " + token);
  assert.ok(!publicResult.includes("where starts > 0"), "a single real view or start must be eligible");
  assert.ok(!publicResult.includes("ANALYTICS_ENABLED"), "public views must not depend on opt-in product analytics");
  assert.ok(!publicResult.includes("activity_score") && !publicResult.includes("exp("), "ranking must use exact counts without weighted scores");
  assert.ok(!publicResult.includes("anonymous_subject_digest") && !publicResult.includes("session_digest") && !publicResult.includes("select user_id"), "public feed must not expose identities or sessions");
});
test("the native Render gateway forwards the canonical application host", () => {
  assert.ok(renderGateway.includes('headers.set("origin", APPLICATION_API_ORIGIN);'));
  assert.ok(renderGateway.includes('headers.set("x-forwarded-host", new URL(APPLICATION_API_ORIGIN).host);'));
});

test("the public endpoint is read-only, same-origin for browsers and safely cacheable", () => {
  assert.match(trendingRoute, /request\.method !== "GET"/);
  assert.match(trendingRoute, /isSameOriginRequest\(request\)/);
  assert.match(trendingRoute, /getPublicTrendingTools\(\)/);
  assert.match(trendingRoute, /s-maxage=30, stale-while-revalidate=60/);
});

test("Web Home shows Trending without helper copy or advertising placements", () => {
  assert.match(home, /fetch\("\/api\/analytics\/trending"/);
  assert.match(home, /getToolById\(id\)/);
  assert.match(home, /loadHomeTrendingTools/);
  assert.match(home, /title="Trending tools"/);
  assert.match(home, /tools\.map\(\(tool, index\) => <ToolCard key=\{tool\.id\} tool=\{tool\} className=\{index >= 6 \? "hidden sm:flex" : ""\} \/>\)/, "Web mobile Trending shows six cards while tablet and desktop retain the full set");
  assert.doesNotMatch(home, /prefsHydrated|aria-busy=\{!prefsHydrated\}/, "Personal shortcuts must not be hidden while preferences hydrate");
  assert.match(home, /h-\[112px\] min-h-\[112px\] w-full max-w-3xl shrink-0/);
  assert.doesNotMatch(home, /daily rotating|Ranked by actual tool starts/);
  assert.doesNotMatch(home, /Adsterra|AdSlot|AdSensePageUnit|getPopularTools/);
  assert.match(homeTrendingLoader, /getPublicTrendingTools\(\)/);
  assert.doesNotMatch(homeTrendingLoader, /getActiveTools|Math\.random|randomCrossCategoryTools|mode:\s*"discovery"/);
  assert.ok(home.includes('window.setInterval(refreshWhenVisible, 60 * 1000)'));
  assert.match(home, /setTrendingTools\(ranked\)/);
  assert.doesNotMatch(home, /hasLiveTrendingData|Keep the random discovery set|if \(ranked\.length > 0\)/);
});

test("the private User Behavior dashboard lists every opened tool and reports its actual activity", () => {
  const summaryStart = analyticsServer.indexOf("export async function getAnalyticsSummary");
  const summaryEnd = analyticsServer.indexOf("export async function getAnalyticsToolSummary", summaryStart);
  const summary = analyticsServer.slice(summaryStart, summaryEnd);
  assert.match(summary, /count\(\*\) filter\(where event_name='tool_started'\)::bigint starts/);
  assert.match(summary, /group by tool_id order by views desc,starts desc,completed desc,tool_id asc/);
  assert.doesNotMatch(summary, /limit 25/);
  assert.match(dashboard, /type ToolActivity = \{/);
  assert.match(dashboard, /views: number;/);
  assert.match(dashboard, /starts: number;/);
  assert.match(dashboard, /\["Tool", "Views", "Starts", "Completed", "Failures"/);
  assert.match(dashboard, /\{row\.views\.toLocaleString\(\)\} views/);
  assert.match(dashboard, /Views and execution trend/);
});

test("Android consumes the shared real-usage order without adding Trending helper copy", () => {
  const homeSource = android.split("private fun HomeScreen(")[1]?.split("@Composable\nprivate fun MostUsedToolsTray")[0] ?? "";
  assert.ok(homeSource.length > 0);
  assert.match(homeSource, /NativeTrendingToolsClient\.fetchFeed\(\)/);
  assert.match(homeSource, /trendingIds\.mapNotNull/);
  assert.match(homeSource, /mutableStateOf\(emptyList<String>\(\)\)/);
  assert.match(homeSource, /feed\.mode == "analytics"/);
  assert.doesNotMatch(android, /randomCrossCategoryTrendingTools|Math\.random\(\)/);
  assert.match(android, /!it\.isUnderProduction\(\)/);
  assert.ok(android.includes('catalog.accessibilityDiscoveryTools() + catalog.developerStudioTools()'));
  assert.match(homeSource, /trending\.take\(if \(screenWidth >= 640\) 12 else 6\)\.chunked\(homeColumns\)/, "Android phone Trending shows six cards while tablet and desktop retain twelve");
  assert.match(homeSource, /feed\.toolIds\.filter/);
  assert.ok(homeSource.includes('kotlinx.coroutines.delay(60 * 1000L)'));
  assert.match(homeSource, /SectionTitle\("Trending tools"/);
  assert.doesNotMatch(homeSource, /A daily rotating selection|Ranked by actual tool starts|trendingMode/);
  assert.doesNotMatch(homeSource, /sortedByDescending \{ it\.popularity \}/);
  assert.match(androidClient, /https:\/\//);
  assert.match(androidClient, /api\/analytics\/trending/);
  assert.match(androidClient, /data\.optString\("mode"\)/);
  assert.match(androidClient, /seen\.take\(500\)/);
});

test("iOS consumes the shared real-usage order without adding Trending helper copy", () => {
  const homeSource = ios.split("struct HomeView: View")[1]?.split("private struct ResponsiveToolGrid")[0] ?? "";
  assert.ok(homeSource.length > 0);
  assert.match(homeSource, /NativeTrendingToolsClient\.fetchFeed\(\)/);
  assert.match(homeSource, /trendingToolIDs\.compactMap/);
  assert.match(homeSource, /feed\.mode == "analytics"/);
  assert.doesNotMatch(homeSource, /fallbackTrendingToolIDs|randomCrossCategoryTrendingTools|\.shuffled\(\)/);
  assert.doesNotMatch(ios, /randomCrossCategoryTrendingTools/);
  assert.match(homeSource, /trendingToolIDs = feed\.toolIDs\.filter/);
  assert.ok(homeSource.includes('store.catalog.accessibilityDiscoveryTools() + store.catalog.developerStudioTools()'));
  assert.ok(homeSource.includes('Task.sleep(nanoseconds: 60_000_000_000)'));
  assert.match(homeSource, /\.prefix\(horizontalSizeClass == \.regular \? 12 : 6\)/, "iOS compact phones show six Trending cards while regular-width iPad layouts retain twelve");
  assert.match(ios, /private var visibleLimit: Int \{ Int\.max \}/);
  assert.match(homeSource, /Trending tools/);
  assert.doesNotMatch(homeSource, /A daily rotating selection|Ranked by actual tool starts|trendingMode/);
  assert.doesNotMatch(homeSource, /store\.catalog\.webSearch\("", limit: Int\.max/);
  const clientSource = ios.slice(ios.indexOf("private enum NativeTrendingToolsClient"), ios.indexOf("struct HomeView: View"));
  assert.match(clientSource, /payload\["mode"\]/);
  assert.match(clientSource, /prefix\(500\)/);
});
