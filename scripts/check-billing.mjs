#!/usr/bin/env node
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parseFinalCatalog } from "./catalog-reader.mjs";
import { isOfflineLocalToolRecord } from "../src/lib/offline/local-operation-policy.mjs";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const migration = await read("migrations/0002_billing.sql");
const refundMigration = await read("migrations/0009_billing_refund_dispute_reconciliation.sql");
const rewardsMigration = await read("migrations/0007_wallet_rewards.sql");
const rewardsService = await read("src/lib/billing/rewards.server.ts");
const paystackService = await read("src/lib/billing/paystack.server.ts");
const paystackAmount = await read("src/lib/billing/paystack-amount.ts");
const fundingService = await read("src/lib/billing/funding.server.ts");
const fxPricing = await read("src/lib/billing/fx.server.ts");
const fxPricingTests = await read("src/lib/billing/fx.server.test.ts");
const countryRouting = await read("src/lib/billing/country-routing.ts");
const flutterwaveService = await read("src/lib/billing/flutterwave-v4.server.ts");
const flutterwaveEnvironment = await read("src/lib/billing/flutterwave-environment.ts");
const flutterwaveCoverage = await read("src/lib/billing/flutterwave-coverage.ts");
const flutterwaveSandboxScript = await read("scripts/test-flutterwave-sandbox.mjs");
const paystackSandboxScript = await read("scripts/test-paystack-sandbox.mjs");
const flutterwaveWebhook = await read("server/routes/api/billing/flutterwave/webhook.post.ts");
const flutterwaveVerify = await read("server/routes/api/billing/flutterwave/verify.get.ts");
const paystackWebhookRoute = await read("server/routes/api/billing/paystack/webhook.post.ts");
const paystackProviderConfig = await read("src/lib/billing/provider-config.ts");
const paymentMethods = await read("src/lib/billing/payment-methods.ts");
const flutterwaveErrors = await read("src/lib/billing/flutterwave-errors.ts");
const tokenDisplay = await read("src/lib/billing/token-display.ts");
const tokenDisplayTests = await read("src/lib/billing/token-display.test.ts");
const purchaseReconciliation = await read("src/lib/billing/purchase-reconciliation.server.ts");
const purchaseReconciliationRoute = await read("server/routes/api/billing/reconcile.get.ts");
const vercelConfig = JSON.parse(await read("vercel.json"));
const viteConfig = await read("vite.config.ts");
const cryptomusService = await read("src/lib/billing/cryptomus.server.ts");
const cryptomusWebhook = await read("server/routes/api/billing/cryptomus/webhook.post.ts");
const cryptomusVerifyRoute = await read("server/routes/api/billing/cryptomus/verify.post.ts");
const pairNativePage = await read("src/routes/pair-native.tsx");
const envExample = await read(".env.example");
const walletDashboard = await read("src/routes/wallet.tsx");
const homePage = await read("src/routes/index.tsx");
const tokenDashboardPage = await read("src/routes/token-dashboard.tsx");
const tokenDashboardComponent = await read("src/components/billing/token-dashboard.tsx");
const billingStyles = await read("src/styles.css");
const tokensRoute = await read("src/routes/tokens.tsx");
const tokenUsageService = await read("src/lib/billing/token-usage.server.ts");
const tokenUsageRoute = await read("server/routes/api/billing/token-usage.get.ts");
const nativeWalletRoute = await read("server/routes/api/billing/native-wallet.get.ts");
const fundingOptionsRoute = await read("server/routes/api/billing/funding-options.get.ts");
const rewardsSummaryRoute = await read("server/routes/api/billing/rewards/summary.get.ts");
const catalog = await read("src/lib/billing/catalog.ts");
const walletRoute = await read("server/routes/api/billing/wallet.get.ts");
const walletActivityRoute = await read("server/routes/api/billing/wallet-activity.get.ts");
const nativeWalletActivityRoute = await read("server/routes/api/billing/native-wallet-activity.get.ts");
const androidWalletApi = await read("apps/android/app/src/main/java/com/chastech/env/billing/OfflineWalletNativeApi.kt");
const iosWalletApi = await read("apps/ios/enV/OfflineWalletNativeAPI.swift");
const purchasesRoute = await read("server/routes/api/billing/purchases.post.ts");
const pricingPage = await read("src/routes/pricing.tsx");
const androidPricing = await read("apps/android/app/src/main/java/com/chastech/env/NativeInformationScreen.kt");
const androidToolScreens = await read("apps/android/app/src/main/java/com/chastech/env/MainActivity.kt");
const iosPricing = await read("apps/ios/enV/ContentViews.swift");
const iosToolScreens = await read("apps/ios/enV/ToolViews.swift");
const quoteRoute = await read("server/routes/api/billing/quote.post.ts");
const ledger = await read("src/lib/billing/ledger.server.ts");
const aiHandler = await read("src/lib/ai/server/handler.ts");
const aiRuntime = await read("src/lib/ai/server/runtime.ts");
const aiHandlerTests = await read("src/lib/ai/server/handler.test.ts");
const adminUsageRoute = await read("server/routes/api/billing/admin/usage.get.ts");
const backendHttp = await read("backend/http.ts");
const proxyMediaRoute = await read("server/routes/api/backend/media.post.ts");
const proxyTranscriptionRoute = await read("server/routes/api/backend/transcribe.post.ts");
const proxyScreenshotRoute = await read("server/routes/api/backend/website-screenshot.post.ts");
const localDocumentRoute = await read("server/routes/api/backend/documents.post.ts");
const localImageRoute = await read("server/routes/api/backend/images.post.ts");
const localPdfRoute = await read("server/routes/api/backend/pdf.post.ts");
const localScreenshotRoute = await read("server/routes/api/backend/screenshots.post.ts");
const localOcrRoute = await read("server/routes/api/backend/ocr.post.ts");
const localBarcodeRoute = await read("server/routes/api/backend/barcodes.post.ts");
const localNetworkRoute = await read("server/routes/api/backend/network.post.ts");
const localMockupRoute = await read("server/routes/api/backend/mockups.post.ts");
const localTemplateRoute = await read("server/routes/api/backend/tool.post.ts");
const toolShell = await read("src/components/tools/tool-shell.tsx");
const tokenGuidePage = await read("src/routes/token-guide.tsx");
const profilesText = await read("src/data/billing-profiles.json");
const profileIndexText = await read("src/data/billing-profile-index.json");
const runtimeExtensionProfileText = await read("src/data/billing-profile-runtime-extensions.json");
const nativeInventoryText = await read("apps/shared/native-engine-inventory.json");
const profiles = JSON.parse(profilesText);
const profileIndex = JSON.parse(profileIndexText);
const runtimeExtensionProfileIndex = JSON.parse(runtimeExtensionProfileText);
const nativeInventory = JSON.parse(nativeInventoryText);
const offlineEligibleToolIds = new Set(JSON.parse(await read("src/data/offline-eligible-tools.json")).profiles.map((profile) => profile.toolId));
const approvedToolAccessRegistry = JSON.parse(await read("src/data/billing-tool-access-approvals.json"));
const manuallyApprovedToolAccessIds = new Set(approvedToolAccessRegistry.profiles.map((profile) => profile.toolId));
const sharedTokenAccessRegistry = JSON.parse(await read("apps/shared/token-access-tools.json"));
const { DATETIME_TOOL_EXTENSIONS } = await import("../src/lib/datetime/catalog-tools.ts");
const { DEVELOPER_STUDIOS } = await import("../src/lib/developer-studios-catalog.ts");
const baseProfileIds = new Set(profiles.profiles.map((profile) => profile.toolId));
const runtimeExtensionProfileIds = new Set(runtimeExtensionProfileIndex.profiles.map((profile) => profile.toolId));
const profileIds = new Set([...baseProfileIds, ...runtimeExtensionProfileIds]);
const runtimeCatalog = parseFinalCatalog(await read("src/data/catalog.ts"));
const expectedRuntimeToolIds = new Set(runtimeCatalog.map((tool) => tool.id));
for (const id of nativeInventory.runtimeExtensionIds ?? []) expectedRuntimeToolIds.add(id);
for (const tool of DATETIME_TOOL_EXTENSIONS) expectedRuntimeToolIds.add(tool.id);
for (const studio of DEVELOPER_STUDIOS) expectedRuntimeToolIds.add(studio.id);

for (const table of ["billing_accounts", "billing_credit_ledger", "billing_reservations", "billing_purchase_intents", "billing_entitlements", "billing_entitlement_events", "billing_webhook_events", "billing_usage_events"]) {
  assert.match(migration, new RegExp(`create table if not exists ${table}\\b`, "i"), `missing table ${table}`);
}
assert.match(refundMigration, /recovery_debt_subunits bigint not null default 0/i, "refund reversals must persist recoverable wallet debt");
assert.match(refundMigration, /create table if not exists public\.billing_purchase_refunds/i, "refund records must be stored durably");
assert.match(refundMigration, /create table if not exists public\.billing_purchase_disputes/i, "dispute records must be stored durably");
assert.match(refundMigration, /unique \(provider, provider_refund_id\)/i, "provider refund IDs must be unique");
assert.match(refundMigration, /unique \(provider, provider_dispute_id\)/i, "provider dispute IDs must be unique");
assert.match(migration, /unique \(provider, provider_event_id\)/i, "webhook events must be idempotent");
assert.match(migration, /idempotency_key text not null unique/i, "billing mutations must have idempotency keys");
assert.match(migration, /usage_digest text not null/i, "usage events need stable idempotency digests");
assert.match(ledger, /usage, usage_digest\)/i, "usage event insert must store its measurement digest");
assert.match(ledger, /prior\.usage_digest !== usageDigest/, "usage event replays must validate their digest");
assert.match(aiHandler, /deps\.recordUsage\(capture\)/, "successful AI runs must enter the persistent usage capture hook");
assert.match(aiHandler, /Provider failures can still incur upstream cost/i, "failed AI runs must not be assumed free");
assert.match(aiRuntime, /recordUsageEvent\(/, "runtime must persist AI usage events");
assert.match(aiRuntime, /actualCostUsdMicros: null/, "model-registry cost estimates must not be mislabelled as actual provider invoices");
assert.match(aiRuntime, /billedSubunits: 0/, "shadow metering must not charge tokens before production billing is enabled");
assert.match(aiHandlerTests, /successful AI work emits a metrics-only usage event/, "AI usage capture has a metrics-only handler test");
assert.match(aiHandlerTests, /failed provider execution is recorded as unknown cost/, "failed AI requests have an unknown-cost handler test");
assert.match(adminUsageRoute, /BILLING_ADMIN_TOKEN/, "aggregate usage report must require its own server-side admin token");
assert.match(adminUsageRoute, /timingSafeEqual/, "admin token comparison must be timing-safe");
assert.match(adminUsageRoute, /actualProviderCostUsd: actualCostCount > 0 \?/, "missing invoice costs must be reported as unknown, not zero");
assert.match(adminUsageRoute, /usage->>'executionStatus' = 'failed'/, "failed tasks with unknown cost must be separately visible in operational counts");
assert.match(adminUsageRoute, /status = 'succeeded' or usage->>'executionStatus' = 'succeeded'/, "shadow-metered successful events must appear in success counts even when cost is unknown");
assert.match(backendHttp, /captureProxyUsage/, "remote processor proxy calls must capture operational usage");
assert.match(backendHttp, /outputBytes \+= chunk\.value\.byteLength/, "proxy output size must be measured from the streamed body");
assert.match(backendHttp, /signal: request\.signal/, "proxy work must respect client cancellation");
assert.match(backendHttp, /estimatedCostUsdMicros: null/, "server operation measurements must not invent cost from elapsed time or bytes");
assert.match(backendHttp, /export async function measureServerOperation/, "local gateway operations need shared shadow metering");
assert.match(proxyMediaRoute, /cloud\.video_processing/, "media processor requests must be classified");
assert.match(proxyTranscriptionRoute, /cloud\.transcription/, "transcription requests must be classified");
assert.match(proxyScreenshotRoute, /cloud\.image_processing/, "website screenshot requests must be classified");
for (const route of [localDocumentRoute, localImageRoute, localPdfRoute, localScreenshotRoute, localOcrRoute, localBarcodeRoute, localNetworkRoute, localMockupRoute, localTemplateRoute]) {
  assert.match(route, /measureServerOperation/, "local server-side processing routes must capture duration and output size");
}
assert.doesNotMatch(adminUsageRoute, /select[^;]*user_id/i, "admin aggregate report must not query user identities");
assert.match(quoteRoute, /hasActiveEntitlement\(userId, "premium"\)/, "premium access must come from server-side entitlement state");
assert.match(catalog, /TOKEN_SUBUNITS_PER_TOKEN = 1_000/);
assert.match(catalog, /realPaymentsEnabled: false/);
assert.match(walletRoute, /requireBillingUser/);
assert.match(walletRoute, /activityNextCursor/);
assert.match(walletRoute, /activityHasMore/);
assert.match(walletActivityRoute, /requireBillingUser/);
assert.match(walletActivityRoute, /getWalletActivity\(auth\.userId/);
assert.match(nativeWalletActivityRoute, /requireOfflineBillingUser/);
assert.match(nativeWalletActivityRoute, /NATIVE_PAIRING_REQUIRED/);
assert.match(nativeWalletActivityRoute, /getWalletActivity\(auth\.userId/);
assert.match(ledger, /from billing_purchase_intents p/,
  "wallet history must include persisted payment intents that have not yet produced a ledger credit");
assert.match(ledger, /l\.reference_id = p\.id or l\.idempotency_key = 'purchase:' \|\| p\.id/,
  "purchase-intent history must not duplicate a payment already represented by a ledger credit");
assert.match(ledger, /order by created_at desc, id desc/);
assert.match(ledger, /cursor_created_at/);
assert.match(ledger, /id::text/);
assert.match(ledger, /HH24:MI:SS\.US/);
assert.match(androidPricing, /"wallet" -> NativeWalletDashboard\(onOpenHistory\)/);
assert.match(androidPricing, /fun NativeInformationScreen\([\s\S]*?onOpenHistory: \(\) -> Unit/);
assert.match(ledger, /nextCursor: hasMore && lastRow/);
assert.match(walletDashboard, /wallet-activity\?/);
assert.match(walletDashboard, /Load more transactions/);
assert.match(walletDashboard, /paymentAmountLabel\(entry\)/);
assert.match(androidWalletApi, /fetchWalletHistoryPage/);
assert.match(androidPricing, /"history" -> NativeWalletHistory\(\)/);
assert.match(androidPricing, /View full transaction history/);
assert.match(androidToolScreens, /onOpenHistory = \{ informationPage = "history" \}/);
assert.match(iosWalletApi, /fetchWalletHistoryPage/);
assert.match(iosPricing, /case "history": NativeWalletHistoryView\(\)/);
assert.match(iosPricing, /View full transaction history/);
assert.match(quoteRoute, /getToolBillingProfile/);
assert.match(quoteRoute, /billingActive: false/);
assert.doesNotMatch(toolShell, /ToolTokenEstimate|draft token estimate|Checking this tool/, "tool detail screens must not show a token-estimate card");
assert.doesNotMatch(androidToolScreens, /NativeToolGuideContent/, "Android tool pages must not render the long guide inline");
assert.match(androidToolScreens, /Text\("Read the full guide"\)/, "Android tool pages must retain the separate full-guide link");
assert.match(androidToolScreens, /showDescription = !compact/, "Android mobile headers must put the description below the save row");
assert.match(androidPricing, /"token-guide" -> NativeTokenGuide\(catalog\)/, "Android overflow Token guide must open the documentary page, not the dashboard");
assert.doesNotMatch(iosToolScreens, /NativeToolGuideView|NativeToolGuideSectionView/, "iOS tool pages must not render the long guide inline");
assert.match(iosToolScreens, /Label\("Read the full guide", systemImage: "book"\)/, "iOS tool pages must retain the separate full-guide link");
assert.match(iosToolScreens, /toolHeading\(showsDescription: !compact\)/, "iOS mobile headers must put the description below the save row");
assert.match(iosPricing, /case "token-guide": NativeTokenGuideView\(tools: store\.catalog\.tools/, "iOS overflow Token guide must open the documentary page, not the dashboard");
assert.match(iosPricing, /https:\/\/envtools\.store\/api\/billing\/tool/, "iOS token guide must retrieve the profile for the selected tool");
assert.match(androidPricing, /https:\/\/envtools\.store\/api\/billing\/tool/, "Android token guide must retrieve the profile for the selected tool");
assert.doesNotMatch(toolShell, /getToolDocumentation\(tool\)|documentation\.map/, "Web tool pages must not render the long guide inline");
assert.match(toolShell, /What this tool does/, "tool purpose section must remain visible");
assert.doesNotMatch(toolShell, /section\.steps\?\.length/, "tool detail pages must not render guide steps inline");
assert.doesNotMatch(toolShell, /section\.bullets\?\.length/, "tool detail pages must not render guide lists inline");
assert.match(toolShell, /href=\{toolDocumentationPath\(tool\)\}[\s\S]*?Read the full guide/, "tool purpose section must link to the separate full guide");
assert.ok(toolShell.indexOf("Read the full guide") > toolShell.indexOf("{tool.description}"), "the guide link must follow the tool description");
assert.match(androidToolScreens, /padding\(start = if \(compact\) 56\.dp else 0\.dp\)/, "Android mobile descriptions should align beneath the tool title");
assert.match(iosToolScreens, /\.padding\(\.leading, compact \? 56 : 0\)/, "iOS mobile descriptions should align beneath the tool title");
assert.doesNotMatch(androidToolScreens, /NativeToolGuideContent/, "Android tool detail page must not render long guide content inline");
assert.doesNotMatch(iosToolScreens, /NativeToolGuideView|NativeToolGuideSectionView/, "iOS tool detail page must not render long guide content inline");
assert.match(tokenGuidePage, /createFileRoute\("\/token-guide"\)/, "the token guide must use its own route, separate from the dashboard");
assert.match(tokenGuidePage, /Estimated token guide for every enV tool/, "the overflow Token guide must identify itself as platform-wide documentation");
assert.match(tokenGuidePage, /Number\.MAX_SAFE_INTEGER/, "token guide search must cover the full catalogue");
assert.match(tokenGuidePage, /Show more tools \(/, "token guide must allow users to browse beyond the first results");
assert.match(tokenGuidePage, /token button on the home page/, "guide must direct account-usage reviews to the Home token button");
assert.equal(profiles.toolCount, runtimeCatalog.length, "generated base-catalogue profile count must match the current canonical catalogue");
assert.deepEqual([...expectedRuntimeToolIds].filter((id) => !profileIds.has(id)), [], "every base-catalogue and native runtime-extension tool must have an auditable billing profile");
assert.equal(runtimeExtensionProfileIndex.toolCount, runtimeExtensionProfileIndex.profiles.length, "runtime-extension profile count must match its header");
assert.equal(runtimeExtensionProfileIds.size, runtimeExtensionProfileIndex.profiles.length, "runtime-extension profile IDs must be unique");
const expectedExtensionIds = [...new Set([...(nativeInventory.runtimeExtensionIds ?? []), ...DATETIME_TOOL_EXTENSIONS.map((tool) => tool.id), ...DEVELOPER_STUDIOS.map((studio) => studio.id)])].filter((id) => !new Set(runtimeCatalog.map((tool) => tool.id)).has(id)).sort();
assert.deepEqual([...runtimeExtensionProfileIds].sort(), expectedExtensionIds, "supplemental billing profiles must exactly cover native runtime extensions missing from the catalogue");
assert.ok(runtimeExtensionProfileIndex.profiles.every((profile) => profile.billingKey && profile.pricingMode && profile.manualAuditRequired === true && profile.adsEligible === false && profile.priceStatus === "provisional"), "runtime extensions require explicit, provisional, ad-free billing profiles");
const allBillingProfiles = [...profiles.profiles, ...runtimeExtensionProfileIndex.profiles];
const billingProfileById = new Map(allBillingProfiles.map((profile) => [profile.toolId, profile]));
assert.equal(billingProfileById.size, allBillingProfiles.length, "base and runtime billing profiles must have unique tool IDs");
assert.equal(approvedToolAccessRegistry.toolCount, approvedToolAccessRegistry.profiles.length, "approved token tariff count must match its rows");
assert.equal(manuallyApprovedToolAccessIds.size, approvedToolAccessRegistry.profiles.length, "approved token tariff IDs must be unique");
assert.equal(sharedTokenAccessRegistry.toolCount, sharedTokenAccessRegistry.toolIds.length, "shared native token manifest count must match its IDs");
assert.equal(sharedTokenAccessRegistry.pricingVersion, approvedToolAccessRegistry.pricingVersion, "shared native token manifest and server tariffs must use the same pricing version");
assert.deepEqual([...sharedTokenAccessRegistry.toolIds].sort(), [...manuallyApprovedToolAccessIds].sort(), "Web/server and Android/iOS must use the exact same approved token-access IDs");

for (const tariff of approvedToolAccessRegistry.profiles) {
  const profile = billingProfileById.get(tariff.toolId);
  assert.ok(profile, "Approved token tariff has no billing profile: " + tariff.toolId);
  assert.ok(Number.isSafeInteger(tariff.subunitsPerSession) && tariff.subunitsPerSession > 0, "Approved token tariff must have a positive integer price: " + tariff.toolId);
  assert.equal(tariff.adFreeAccessEnabled, true, "Every approved local tariff must retain its token-funded access path: " + tariff.toolId);
  if (tariff.pricingBasis === "owner-directed-complexity-tier") {
    // Owner-directed complexity tiers (2026-12-23) are the only approvals
    // allowed on measured-provider-cost cloud profiles. They keep their own
    // local.* tier key and flat owner rate; the server validator enforces
    // the exact tier-key/profile-class pairings.
    assert.equal(profile.pricingMode, "measured-provider-cost", "Complexity-tier tariffs must sit on measured-provider-cost profiles: " + tariff.toolId);
    assert.ok(profile.billingKey.startsWith("cloud."), "Complexity-tier tariffs must sit on cloud profiles: " + tariff.toolId);
    assert.ok(tariff.billingKey.startsWith("local."), "Complexity-tier tariff must carry its local tier key: " + tariff.toolId);
  } else {
    assert.ok(profile.billingKey.startsWith("local."), "Only device/local operation profiles may receive a generated local token tariff: " + tariff.toolId);
    assert.equal(profile.billingKey, tariff.billingKey, "Approved token tariff must match the authoritative billing key: " + tariff.toolId);
  }
}
const activeLocalBillingProfiles = allBillingProfiles.filter((profile) =>
  profile.toolStatus === "active" && typeof profile.billingKey === "string" && profile.billingKey.startsWith("local."),
);
const activeProviderBillingProfiles = allBillingProfiles.filter((profile) =>
  profile.toolStatus === "active" && typeof profile.billingKey === "string" && profile.billingKey.startsWith("cloud."),
);
const unclassifiedActiveBillingProfiles = allBillingProfiles.filter((profile) =>
  profile.toolStatus === "active" &&
  !(typeof profile.billingKey === "string" && (profile.billingKey.startsWith("local.") || profile.billingKey.startsWith("cloud."))),
);
assert.deepEqual(
  activeLocalBillingProfiles.filter((profile) => !manuallyApprovedToolAccessIds.has(profile.toolId)).map((profile) => profile.toolId),
  [],
  "Every active local tool must have an approved token price before it can be unlocked.",
);
assert.deepEqual(
  activeProviderBillingProfiles.filter((profile) => !manuallyApprovedToolAccessIds.has(profile.toolId)).map((profile) => profile.toolId),
  [],
  "Every active cloud-profile tool must have an approved complexity-tier token price before it can be unlocked.",
);
for (const profile of activeProviderBillingProfiles) {
  assert.equal(profile.pricingMode, "measured-provider-cost", "Remote provider work must remain cost-measured, not guessed: " + profile.toolId);
  assert.equal(profile.adsEligible, false, "Remote provider work must remain closed to ads at the profile layer: " + profile.toolId);
  assert.equal(profile.provisionalSubunitsPerUnit, null, "Remote provider work must not inherit local per-unit rates: " + profile.toolId);
  const tariff = approvedToolAccessRegistry.profiles.find((entry) => entry.toolId === profile.toolId);
  assert.ok(tariff, "Active remote provider work must carry an approved token tariff: " + profile.toolId);
  assert.equal(tariff.pricingBasis, "owner-directed-complexity-tier", "Remote provider work may only enter the token whitelist via its complexity tier: " + profile.toolId);
}
assert.deepEqual(unclassifiedActiveBillingProfiles.map((profile) => profile.toolId), [], "Every active tool must be classified as a priced local operation or a fail-closed measured-provider operation");

const sceneStudioBillingProfile = runtimeExtensionProfileIndex.profiles.find((profile) => profile.toolId === "scene-studio");
assert.ok(sceneStudioBillingProfile, "Scene Studio must have a runtime-extension billing profile");
assert.equal(sceneStudioBillingProfile.toolStatus, "active");
assert.equal(sceneStudioBillingProfile.category, "video");
assert.ok(isOfflineLocalToolRecord({
  id: "scene-studio",
  category: "video",
  status: "active",
  clientSide: true,
  requiresBackend: false,
  requiresAuth: false,
  engine: { type: "custom", id: "scene-studio" },
}), "Scene Studio's browser editor runs locally; its native Web-only status is a separate platform classification.");
assert.equal(
  isOfflineLocalToolRecord({
    id: "video-to-mp4",
    category: "video",
    status: "active",
    clientSide: true,
    requiresBackend: false,
    requiresAuth: false,
    engine: { type: "video", op: "video-to-mp4" },
  }),
  false,
  "Server-backed video conversion must remain online-only.",
);
assert.ok(!nativeInventory.androidToolIds.includes("scene-studio") && !nativeInventory.iosToolIds.includes("scene-studio"), "Scene Studio must remain explicitly Web-only on native platforms.");
assert.equal(sceneStudioBillingProfile.executionMode, "web-local", "Scene Studio's browser-local editor must not be mislabeled as a shared native/offline execution path.");
assert.equal(sceneStudioBillingProfile.billingKey, "local.general");
assert.equal(offlineEligibleToolIds.has("scene-studio"), false, "Web-only Scene Studio must not enter the cross-platform offline wallet cohort.");
assert.equal(manuallyApprovedToolAccessIds.has("scene-studio"), true, "Web-only Scene Studio is excluded from ads but must have an online local token price.");
assert.equal(sceneStudioBillingProfile.optionalAiAssistProfile, null);
assert.equal(sceneStudioBillingProfile.adsEligible, false);
assert.equal(sceneStudioBillingProfile.manualAuditRequired, true);
const aBookBillingProfile = runtimeExtensionProfileIndex.profiles.find((profile) => profile.toolId === "a-book");
assert.ok(aBookBillingProfile, "A book must have an explicit runtime billing profile.");
assert.equal(aBookBillingProfile.executionMode, "local-device", "A book must remain a local-device operation.");
assert.equal(aBookBillingProfile.requiresBackend, false, "A book must not require a content-processing backend.");
assert.equal(aBookBillingProfile.adsEligible, false, "A book content must remain ad-free.");
assert.equal(aBookBillingProfile.premiumRequired, false, "A book's local notes and document operations must not require premium entitlement.");

assert.equal(profiles.profiles.length, profiles.toolCount, "profile count must match generated header");
assert.equal(new Set(profiles.profiles.map((profile) => profile.toolId)).size, profiles.toolCount, "tool billing profiles must have unique IDs");
assert.ok(profiles.profiles.every((profile) => profile.manualAuditRequired === true && profile.adsEligible === false && profile.priceStatus === "provisional"), "every generated row must be provisional, manually audited and ad-free");
assert.equal(profileIndex.toolCount, profiles.toolCount, "runtime index count must match full audit");
assert.equal(profileIndex.profiles.length, profiles.toolCount, "base runtime index must include every base-catalogue tool");
assert.equal(new Set(profileIndex.profiles.map((profile) => profile.toolId)).size, profileIndex.toolCount, "runtime tool profile IDs must be unique");
assert.ok(profileIndex.profiles.every((profile) => profile.billingKey && profile.pricingMode), "all runtime profiles require billing classification");
for (const [platform, ids] of [["Android", nativeInventory.androidToolIds], ["iOS", nativeInventory.iosToolIds]]) {
  assert.ok(Array.isArray(ids) && ids.length > 0, `${platform} native inventory must be present`);
  assert.equal(new Set(ids).size, ids.length, `${platform} tool IDs must be unique`);
  const missing = ids.filter((id) => !profileIds.has(id));
  assert.deepEqual(missing, [], `${platform} native tool IDs must all have billing profiles`);
}
assert.match(purchasesRoute, /initializePaystackCheckout/);
assert.match(purchasesRoute, /initializeCryptomusCheckout/);
assert.match(purchasesRoute, /legacyProvider !== "paystack" && legacyProvider !== "flutterwave" && legacyProvider !== "cryptomus"/);
assert.match(purchasesRoute, /amountUsdCents/);
assert.match(purchasesRoute, /paymentMethod === "local"/);
assert.match(purchasesRoute, /No payment was taken/);
assert.match(fundingOptionsRoute, /isCustomerPaymentMethodAvailable\(providers, "card"\)/, "Card must be exposed as a generic customer payment method");
assert.match(fundingOptionsRoute, /isCustomerPaymentMethodAvailable\(providers, "local"\)/, "Local payment must be exposed as a generic customer payment method");
assert.doesNotMatch(fundingOptionsRoute, /customerVisibleProviders/, "provider identity must not hide Flutterwave-backed generic methods");
assert.doesNotMatch(walletDashboard, /id: "flutterwave", title: "Flutterwave"/, "the wallet must not display a gateway-branded payment option");
assert.match(walletDashboard, /fundingStep === "methods"/, "wallet funding must show the simple payment-method chooser first");
assert.match(walletDashboard, /fundingStep === "details"/, "provider details must be deferred until after Continue");
assert.match(paystackProviderConfig, /PAYSTACK_PROVIDER_APPROVED === "true"/, "Paystack checkout must require explicit merchant approval");
assert.match(fundingService, /CRYPTOMUS_PROVIDER_APPROVED === "true"/, "crypto checkout must require explicit merchant approval");
assert.match(fundingService, /const cryptoPricePerTokenMinor = 1/);
assert.match(cryptomusService, /CRYPTOMUS_PAYMENT_API_KEY/);
assert.match(cryptomusService, /createHash\("md5"\)/);
assert.match(cryptomusService, /timingSafeEqual/);
assert.match(cryptomusService, /readBoundedBytes\(request, 256_000\)/,
  "Cryptomus webhook bodies must be limited while streaming");
assert.doesNotMatch(cryptomusService.slice(cryptomusService.indexOf("export async function handleCryptomusWebhook")), /request\.text\(\)/,
  "Cryptomus webhook must not buffer an unbounded body before enforcing its byte limit");
assert.match(cryptomusService, /verifyAndCreditCryptomusReference/);
assert.match(cryptomusService, /invoice\.is_final !== true/);
assert.match(cryptomusService, /invoice\.order_id !== reference/);
assert.match(cryptomusService, /invoice\.currency\?\.toUpperCase\(\) !== intent\.currency\.toUpperCase\(\)/);
assert.match(cryptomusWebhook, /CRYPTOMUS_REFUND_RECONCILIATION_REQUIRED/);
assert.match(cryptomusWebhook, /No payment was taken|could not be verified/);
assert.match(cryptomusVerifyRoute, /requireBillingUser/);
assert.match(cryptomusVerifyRoute, /intent\.user_id !== auth\.userId/);
assert.match(cryptomusVerifyRoute, /verifyAndCreditCryptomusReference/);
assert.match(walletDashboard, /api\/billing\/cryptomus\/verify/);
assert.match(walletDashboard, /The crypto payment is still processing/);
assert.match(walletDashboard, /Payment method/);
assert.match(walletDashboard, /title: "Card"/);
assert.ok(tokenDisplay.includes("minimumFractionDigits: 2") && tokenDisplay.includes("maximumFractionDigits: 3"), "enV balances must show 0.00 and preserve the ledger 0.001-token precision");
assert.ok(tokenDisplayTests.includes("zero wallet balance is displayed explicitly as 0.00"), "zero token balance formatting requires a regression test");
assert.doesNotMatch(homePage, /HomeTokenBalance|formatEnVTokenBalance|\/api\/billing\/wallet/, "Home must not fetch or display a live wallet balance");
assert.ok(homePage.includes('to="/tokens" aria-label="Open token dashboard"') && homePage.includes(">Total token</Link>"), "Home must show only the Total token label and open the Token Dashboard");
assert.match(walletDashboard, /formatEnVTokenBalance\(visibleWallet\.availableTokens\)/, "wallet primary balance must show tokens rather than the USD reference value");
assert.match(walletDashboard, /Balance unavailable/, "an unavailable wallet must not masquerade as an actual zero balance");
assert.match(walletDashboard, /grid grid-cols-1 gap-4 sm:grid-cols-\[minmax\(0,1fr\)_auto\] sm:items-center/, "wallet balance and Add funds must occupy separate responsive areas");
assert.match(walletDashboard, /env-billing-shimmer env-billing-shimmer--inverse/, "wallet balance loading must use the neutral billing shimmer");
assert.match(tokenDashboardComponent, /env-billing-shimmer env-billing-shimmer--inverse/, "token dashboard hero loading must use the neutral inverse shimmer");
assert.match(tokenDashboardComponent, /env-billing-shimmer mt-3/, "token summary loading must use the neutral billing shimmer");
assert.match(billingStyles, /\.env-billing-shimmer\s*\{[\s\S]*?color-mix\(in srgb, var\(--color-surface\)/, "billing shimmer colors must follow the active surface theme");
assert.match(tokenDashboardComponent, /formatEnVTokenBalance\(tokens\)/, "token dashboard must use the same precise token formatter");
assert.match(tokenDashboardComponent, /\}, \[refreshKey\]\)/, "token dashboard must refresh its account-scoped balance");
assert.match(walletDashboard, /walletRefreshKey/, "wallet page must refresh after delayed provider confirmation");
assert.match(walletRoute, /reconcilePendingPurchasesForUser\(auth\.userId\)/, "wallet API must reconcile recent pending purchases before reading balance");
assert.match(tokenUsageRoute, /reconcilePendingPurchasesForUser\(auth\.userId\)/, "token API must reconcile recent pending purchases before reading balance");
assert.match(nativeWalletRoute, /reconcilePendingPurchasesForUser\(auth\.userId\)/, "paired native wallet must share pending-purchase recovery");
assert.match(purchaseReconciliation, /user_id = \$1/, "purchase reconciliation must only select intents belonging to the signed-in user");
assert.match(purchaseReconciliation, /status in \('created', 'pending', 'verified', 'failed'\)/, "reconciliation must re-verify failed checkout intents so late provider-confirmed payments can settle");
assert.doesNotMatch(purchaseReconciliation, /created_at >= now\(\) - interval '30 days'/, "historical intents must not be silently excluded by a 30-day age cutoff");
assert.match(ledger, /intent\.status === "failed"/, "atomic ledger credit must accept a previously failed intent only after provider verification");
assert.match(purchaseReconciliation, /verifyAndCreditFlutterwaveReference/, "pending Flutterwave charges must be re-verified with the provider before credit");
assert.match(purchaseReconciliation, /verifyAndCreditPaystackReference/, "pending Paystack charges must be re-verified with the provider before credit");
assert.match(purchaseReconciliation, /verifyAndCreditCryptomusReference/, "pending Cryptomus invoices must be re-verified with the provider before credit");
assert.match(purchaseReconciliation, /export async function reconcilePendingPurchasesBatch/, "scheduled recovery must sweep pending payment intents across accounts");
assert.match(purchaseReconciliation, /limit \${limitParameter}/, "global payment recovery must use a bounded batch size");
assert.match(purchaseReconciliationRoute, /CRON_SECRET/, "global payment reconciliation must require the server-only scheduled-job secret");
assert.match(purchaseReconciliationRoute, /timingSafeEqual/, "scheduled-job authentication must use a timing-safe comparison");
assert.match(purchaseReconciliationRoute, /reconcilePendingPurchasesBatch\(\)/, "the scheduled route must run the shared provider-verification recovery worker");
assert.ok(vercelConfig.crons.some((cron) => cron.path === "/api/billing/reconcile" && cron.schedule === "45 3 * * *"), "all-account transaction recovery must be scheduled daily");
assert.match(viteConfig, /functionRules:\s*\{[\s\S]*?["']\/api\/billing\/reconcile["']:\s*\{\s*maxDuration:\s*240\s*\}/, "the bounded billing recovery route must have a 240-second Nitro/Vercel function timeout");
assert.match(walletDashboard, /title: "Other"/);
assert.match(walletDashboard, /fundingOptionsState\.methods\[method\]/);
assert.match(walletDashboard, /fundingOptionsReloadKey/);
assert.match(fundingOptionsRoute, /isCustomerPaymentMethodAvailable/);
assert.match(paymentMethods, /provider\.paymentMethods \?\? provider\.paymentOptions/, "V4 local-payment routing must inspect the V4 paymentMethods field");
assert.match(paymentMethods, /resolveFlutterwaveFundingMethod/, "generic Card and Local payment choices must resolve through supported V4 channels");
assert.match(walletDashboard, /resolveFlutterwaveFundingMethod\([\s\S]{0,80}method,/, "wallet checkout must not fall back to a generic provider request when a V4 channel is available");
assert.match(walletDashboard, /resolveFlutterwaveFundingMethod\([\s\S]{0,100}selectedPaymentMethod,/, "the first Continue step must use the same supported V4 channel resolver");
assert.match(walletDashboard, /Phone number \(optional\)/, "card and bank checkout must not require customer contact phone");
assert.match(walletDashboard, /Mobile-money number \(required\)/, "mobile-money must still collect the wallet's routing number");
assert.match(walletDashboard, /aria-label="Card expiry date \(MM\/YY\)"/, "card expiry must be one MM/YY input");
assert.doesNotMatch(walletDashboard, /flutterwaveExpiryMonth|flutterwaveExpiryYear/, "expiry month and year must not occupy separate inputs");
assert.match(flutterwaveService, /normalizeOptionalPhoneNumber/, "V4 customer phone handling must be optional and validated separately");
assert.match(flutterwaveService, /billing-flutterwave-charge-failed/, "failed charges must log safe processor diagnostics");
assert.match(flutterwaveService, /classifyFlutterwaveApiFailure/, "V4 upstream errors must be classified rather than hidden behind generic initialization failures");
assert.match(flutterwaveService, /countryCode: diagnosticContext\.countryCode/, "provider-error logs must retain the checkout country");
assert.match(flutterwaveService, /currency: diagnosticContext\.currency/, "provider-error logs must retain the checkout currency");
assert.match(flutterwaveService, /amount: diagnosticContext\.amount/, "provider-error logs must retain the quoted amount");
assert.match(flutterwaveService, /paymentType: diagnosticContext\.paymentType/, "provider-error logs must retain the payment rail");
assert.match(flutterwaveService, /paymentType: method\.type/, "direct-charge diagnostics must receive the selected payment rail");
assert.match(flutterwaveErrors, /FLUTTERWAVE_CARD_RESTRICTED/, "card velocity restrictions must receive a dedicated safe error");
assert.match(flutterwaveErrors, /failed attempt limit/, "restricted-card classification must require the provider's specific reason");
assert.doesNotMatch(walletDashboard, /fundingOptionsState\.flutterwave\?\.enabled === true\s*\?\s*method === "card"/, "V4 channel routing must not depend on a duplicate ready flag after generic availability has been approved");
assert.match(fxPricingTests, /1\.00 US checkout quote round-trips/, "the $1.00 US checkout minimum must have an explicit USD round-trip regression test");
assert.match(countryRouting, /countryCode: "US", currency: "USD"/, "the US country profile must remain mapped to USD card checkout");
assert.match(paymentMethods, /parseUsdAmountToCents/);
assert.match(paymentMethods, /getFundingCandidates/);
assert.match(walletDashboard, /const allowedCheckoutHost = checkout\?\.protocol === "https:"/);
assert.match(walletDashboard, /checkout\.hostname === "checkout\.paystack\.com"/);
assert.match(walletDashboard, /checkout\.hostname === "pay\.cryptomus\.com"/);
assert.match(walletDashboard, /host === "flutterwave\.com"/);
assert.match(walletDashboard, /host\.endsWith\("\.flutterwave\.cloud"\)/);
assert.match(walletDashboard, /provider: "flutterwave"/);
assert.match(walletDashboard, /encryptFlutterwaveField/);
assert.match(walletDashboard, /customerReference/);
assert.match(walletDashboard, /unsupported_additional_fields/);
assert.doesNotMatch(walletDashboard, /opay|ussd|bank_account/,
  "Nigeria-only Flutterwave methods must not appear in the foreign Flutterwave wallet");
assert.match(pairNativePage, /api\/billing\/offline\/pairing/);
assert.match(pairNativePage, /Generate pairing code/);
assert.match(envExample, /PAYSTACK_PROVIDER_APPROVED=false/);
assert.match(envExample, /CRYPTOMUS_PROVIDER_APPROVED=false/);
assert.match(envExample, /BILLING_LAUNCH_ENABLED=false/);
assert.match(envExample, /BILLING_ENFORCEMENT_ENABLED=false/);
assert.match(envExample, /BILLING_REFUND_DISPUTE_HANDLING_APPROVED=false/,
  "new payments must remain gated until refund/dispute handling has been approved");
assert.match(paystackService, /BILLING_REFUND_DISPUTE_HANDLING_APPROVED === "true"/,
  "Paystack/Cryptomus checkout must require the refund/dispute readiness gate");
assert.match(paystackService, /PAYMENTS_NOT_CONFIGURED/);
assert.match(paystackService, /BILLING_LAUNCH_ENABLED === "true"/);
assert.match(paystackService, /BILLING_ENFORCEMENT_ENABLED === "true"/);
assert.match(paystackService, /createHmac\("sha512", verificationSecret\)/,
  "Paystack webhook HMAC must use the same secret that verifies transactions");
assert.doesNotMatch(envExample, /PAYSTACK_WEBHOOK_SECRET=/,
  "Paystack does not expose a separate webhook-signing secret in this integration");
assert.match(paystackService, /timingSafeEqual/);
assert.match(paystackService, /readBoundedBytes\(request, 256_000\)/,
  "Paystack webhook bodies must be limited while streaming");
assert.doesNotMatch(paystackService.slice(paystackService.indexOf("export async function handlePaystackWebhook")), /request\.text\(\)/,
  "Paystack webhook must not buffer an unbounded body before enforcing its byte limit");
assert.match(paystackService, /verifyAndCreditPaystackReference/);
assert.doesNotMatch(paystackService, /REFUND_DISPUTE_RECONCILIATION_REQUIRED/, "Paystack callbacks must not remain behind the old manual-reconciliation guard");
assert.match(paystackService, /handlePaystackRefundWebhook/);
assert.match(paystackService, /handlePaystackDisputeWebhook/);
assert.match(paystackService, /reconcileVerifiedRefund/);
assert.match(paystackService, /reconcileVerifiedDispute/);
assert.match(paystackService, /transaction: intent\.provider_transaction_id/);
assert.match(paystackService, /\/refund\?/);
assert.match(cryptomusService, /CRYPTOMUS_REFUND_RECONCILIATION_REQUIRED/);
for (const status of ["refund_process", "refund_fail", "refund_paid"]) {
  assert.ok(cryptomusService.includes('"' + status + '"'), `Cryptomus ${status} must remain fail-closed until its provider refund API is integrated`);
}
assert.match(ledger, /reconcileVerifiedRefund/);
assert.match(ledger, /reconcileVerifiedDispute/);
assert.match(ledger, /recovery_debt_subunits/);
assert.match(ledger, /ACCOUNT_RECOVERY_REQUIRED/);
assert.match(ledger, /providerMetadata\?: Record<string, unknown>/, "verified provider references must be accepted by the shared purchase-credit ledger");
assert.match(ledger, /provider_metadata = provider_metadata \|\| \$3::jsonb/, "provider references must persist atomically with purchase credit");
assert.match(paystackWebhookRoute, /billing-paystack-webhook/);
assert.match(cryptomusWebhook, /handleCryptomusWebhook/);
assert.match(fundingOptionsRoute, /getCustomerCountry/);
assert.match(purchasesRoute, /getCustomerCountry/);
assert.match(purchasesRoute, /getFundingOptions\(countryCode\)/);
assert.match(purchasesRoute, /initializeFlutterwaveCheckout/);
assert.match(purchasesRoute, /initializeFlutterwaveBankTransfer/);
assert.match(walletDashboard, /const allowedCheckoutHost = checkout\?\.protocol === "https:"/);
assert.match(walletDashboard, /checkout\.hostname === "checkout\.paystack\.com"/);
assert.match(walletDashboard, /checkout\.hostname === "pay\.cryptomus\.com"/);
assert.match(purchasesRoute, /provider === "flutterwave"/);
assert.match(purchasesRoute, /customerAddress/);
assert.match(purchasesRoute, /minimumPaystackAmountMinor/);
assert.match(countryRouting, /x-vercel-ip-country/);
assert.match(countryRouting, /cf-ipcountry/);
assert.match(countryRouting, /getCountryPaymentProfile/);
assert.match(countryRouting, /parseMajorUnitsToMinor/);
assert.match(countryRouting, /mobilemoneyghana/);
assert.match(countryRouting, /mobilemoneyxaf/);
assert.match(countryRouting, /mobilemoneyxof/);
assert.match(countryRouting, /CLOUDFLARE_ORIGIN_LOCKDOWN_APPROVED/);
assert.match(paystackProviderConfig, /PAYSTACK_MERCHANT_COUNTRY/);
assert.match(paystackProviderConfig, /PAYSTACK_MERCHANT_ACCEPTED_CURRENCIES/);
assert.match(paystackProviderConfig, /env.PAYSTACK_PROVIDER_APPROVED === "true" && currencyApproved/);
assert.match(paystackProviderConfig, /PAYSTACK_INTERNATIONAL_ENABLED/);
assert.match(paystackProviderConfig, /isPaystackLocalCustomer/);
assert.match(fundingService, /const isNigeria = country === "NG"/,
  "Nigeria remains an explicit Flutterwave routing boundary");
assert.match(fundingService, /country \? getPaystackFundingOption\(country\)/,
  "Paystack must resolve against its configured merchant country and approved international-card rules");
assert.doesNotMatch(fundingService, /isNigeria[^;]*getPaystackFundingOption/,
  "Paystack local-market selection must not be hard-coded to Nigeria");
assert.match(fundingService, /isNigeria \? Promise\.resolve\(null\) : getFlutterwaveFundingOption\(country\)/,
  "Nigeria remains on the existing Paystack route and Flutterwave is not silently added as a Nigeria fallback");
assert.match(fundingService, /getFlutterwaveFundingOption\(country\)/,
  "Flutterwave must remain independently resolved as the foreign-market provider");
assert.match(flutterwaveService, /profile\.countryCode === "NG"/,
  "the Flutterwave service itself must reject Nigeria");
assert.doesNotMatch(paystackService, /getFlutterwaveFundingOption|FLUTTERWAVE/,
  "the Paystack payment adapter must contain no Flutterwave integration");

for (const country of ["NG", "GH", "KE", "ZA", "MW", "UG", "RW", "TZ", "BJ", "BF", "CI", "GW", "ML", "NE", "SN", "TG", "CM", "TD", "CF", "CG", "GQ", "GA", "ZM", "EG", "GB", "US"]) {
  assert.ok(countryRouting.includes(country + ":"), "country routing must include " + country);
}
assert.ok(countryRouting.includes('"BG"'), "Bulgaria must resolve through the Euro-area membership set");
assert.match(flutterwaveEnvironment, /FLW_CLIENT_ID/);
assert.match(flutterwaveEnvironment, /FLW_CLIENT_SECRET/);
assert.match(flutterwaveEnvironment, /FLW_SECRET_KEY/, "the existing Flutterwave secret key remains the V4 OAuth client_secret fallback");
assert.match(envExample, /FLW_SECRET_KEY=/, "the existing four-value Flutterwave production credential template remains intact");
assert.doesNotMatch(envExample, /FLW_CLIENT_SECRET=/, "a fifth production Flutterwave credential variable must not be required");
assert.match(flutterwaveEnvironment, /FLW_SECRET_HASH/);
assert.match(flutterwaveEnvironment, /FLW_TEST_CLIENT_ID/);
assert.match(flutterwaveEnvironment, /FLW_TEST_SECRET_KEY/);
assert.match(flutterwaveEnvironment, /FLW_TEST_ENCRYPTION_KEY/);
assert.match(flutterwaveEnvironment, /FLW_TEST_SECRET_HASH/);
assert.match(flutterwaveEnvironment, /Sandbox credentials are deliberately isolated[\s\S]*falls back to the live client ID/);
assert.match(flutterwaveService, /apiBaseUrl\(\) !== SANDBOX_API/,
  "sandbox direct charges must not be able to enter the enV wallet-credit path");
assert.match(flutterwaveCoverage, /FLUTTERWAVE_CARD_CURRENCIES/);
assert.match(flutterwaveSandboxScript, /developersandbox-api\.flutterwave\.com/);
assert.match(flutterwaveSandboxScript, /FLW_TEST_CLIENT_ID/);
assert.match(flutterwaveSandboxScript, /orchestration\/direct-charges/);
assert.doesNotMatch(flutterwaveSandboxScript, /f4bexperience\.flutterwave\.com/,
  "the sandbox test harness must not target the production API host");
assert.match(paystackSandboxScript, /PAYSTACK_TEST_SECRET_KEY_/);
assert.match(paystackSandboxScript, /sk_test_/);
assert.doesNotMatch(paystackSandboxScript, /sk_live_/,
  "the Paystack test harness must refuse production credentials");
assert.match(flutterwaveService, /FLUTTERWAVE_ENABLED_CURRENCIES/);
assert.match(flutterwaveService, /orchestration\/direct-charges/);
assert.match(flutterwaveService, /mobile-networks\?country=/);
assert.match(flutterwaveService, /isSupportedAvsAdditionalFields/);
assert.match(flutterwaveService, /providerAmountMinor/);
assert.match(flutterwaveService, /baseQuoteAmountMinor/);
assert.match(flutterwaveService, /bank_code: "GH200100"/);
assert.doesNotMatch(flutterwaveService, /paymentOptions:|payment_options:/,
  "the V4 Flutterwave adapter must not retain V3 payment-options configuration");
assert.match(flutterwaveService, /initializeFlutterwaveBankTransfer/);
assert.match(flutterwaveService, /virtual-accounts/);
assert.match(flutterwaveService, /FLUTTERWAVE_VIRTUAL_ACCOUNT_CURRENCIES/);
assert.match(flutterwaveService, /account_type: "dynamic"/);
assert.match(flutterwaveService, /initializeFlutterwaveBankTransfer/);
assert.match(flutterwaveService, /virtual-accounts/);
assert.match(flutterwaveService, /FLUTTERWAVE_VIRTUAL_ACCOUNT_CURRENCIES/);
assert.match(flutterwaveService, /account_type: "dynamic"/);
assert.match(flutterwaveService, /bank_transfer/);
assert.match(flutterwaveService, /charges\?reference=/);
assert.match(flutterwaveService, /data\.tx_ref/);
assert.match(flutterwaveService, /getAccessToken/);
assert.match(flutterwaveService, /grant_type: "client_credentials"/);
assert.match(flutterwaveService, /X-Idempotency-Key/i);
assert.match(flutterwaveService, /\/charges\//);
assert.match(flutterwaveService, /verifyAndCreditFlutterwaveReference/);
assert.match(flutterwaveService, /timingSafeEqual/);
assert.match(flutterwaveService, /flutterwave-signature/);
assert.match(flutterwaveService, /createHmac\("sha256"/);
assert.match(flutterwaveService, /readBoundedBytes\(request, 256_000\)/);
assert.match(flutterwaveService, /FLUTTERWAVE_REFUND_DISPUTE_HANDLING_APPROVED/);
assert.match(flutterwaveService, /handleFlutterwaveRefundWebhook/);
assert.match(flutterwaveService, /handleFlutterwaveChargebackWebhook/);
assert.match(flutterwaveService, /reconcileVerifiedRefund/);
assert.match(flutterwaveService, /reconcileVerifiedDispute/);
assert.doesNotMatch(flutterwaveService, /api\.flutterwave\.com\/v3|verify_by_reference|payment_options:/,
  "Flutterwave's production integration must use v4, never v3 Standard checkout");
assert.match(flutterwaveWebhook, /handleFlutterwaveWebhook/);
assert.match(flutterwaveVerify, /verifyAndCreditFlutterwaveReference/);
assert.match(envExample, /FLUTTERWAVE_ENABLED_CURRENCIES=/);
assert.match(envExample, /FLUTTERWAVE_VIRTUAL_ACCOUNT_CURRENCIES=/);
assert.match(envExample, /FLUTTERWAVE_REFUND_DISPUTE_HANDLING_APPROVED=false/);
assert.match(envExample, /PAYSTACK_INTERNATIONAL_ENABLED=false/);
assert.match(envExample, /PAYSTACK_MERCHANT_COUNTRY=NG/);
assert.match(envExample, /CLOUDFLARE_ORIGIN_LOCKDOWN_APPROVED=false/);
assert.doesNotMatch(envExample, /PAYSTACK_TOKEN_PRICE_|FLUTTERWAVE_TOKEN_PRICE_|CRYPTOMUS_TOKEN_PRICE_USD_CENTS/);

assert.match(paystackProviderConfig, /requirePaystackVerificationSecret/);
assert.ok(fxPricing.includes("100 enV tokens = USD $1.00"));
assert.ok(fxPricing.includes("https://open.er-api.com/v6/latest/USD"));
assert.match(fxPricing, /time_last_update_unix/);
assert.match(fxPricing, /usdCentsToMinorAmount/);
assert.match(fxPricing, /fxUpdatedAt/);
assert.match(fxPricingTests, /rounds half up with integer arithmetic/);
assert.match(paystackService, /quoteTokenPacks/);
assert.match(flutterwaveService, /quoteTokenPacks/);
assert.match(purchasesRoute, /pricingQuote/);
assert.match(fundingOptionsRoute, /methods: \{/,
  "funding options must expose only customer-facing method availability");
assert.match(fundingOptionsRoute, /card: isCustomerPaymentMethodAvailable/);
assert.match(fundingOptionsRoute, /local: isCustomerPaymentMethodAvailable/);
assert.match(fundingOptionsRoute, /more: isCustomerPaymentMethodAvailable/);
assert.match(fundingOptionsRoute, /message: funding\.message/);
assert.match(fundingService, /Paystack resolves the configured merchant country/);

assert.doesNotMatch(fundingOptionsRoute, /label: provider\.label|providers: provider\.packs/,
  "the wallet options API must not return gateway labels or provider pack cards");
assert.doesNotMatch(walletDashboard, /label: "Paystack"|label: "Flutterwave"|Pay with crypto/,
  "gateway names must not appear as wallet payment choices");
assert.match(walletDashboard, /id="wallet-custom-amount"/, "wallet must use a custom USD amount input");
assert.match(walletDashboard, /customAmountCents/, "wallet must validate the entered custom amount");
assert.match(walletDashboard, /Amount \(USD reference\)/, "wallet must label the entered amount as the USD reference input");
assert.match(walletDashboard, /placeholder="Enter amount"/, "wallet amount field must prompt for a custom amount");
assert.match(walletDashboard, /Enter any amount from \$1, or choose a suggestion below\./, "the 10/50/100 chips must be presented as optional suggestions");
assert.match(walletDashboard, /Checkout currency:/, "wallet must show the detected checkout currency");
assert.match(walletDashboard, /const \[customAmountUsd, setCustomAmountUsd\] = useState\(""\)/, "the amount field must start empty instead of selecting a preset automatically");
assert.match(walletDashboard, /customTokenAmount/, "wallet must show the matching enV token amount");
assert.match(walletDashboard, /\[10, 50, 100\]/, "wallet must offer the requested custom amount suggestions");
assert.doesNotMatch(walletDashboard, /100 enV = \$1\.00 reference value/, "reference-value explanation must stay off the checkout screen");
assert.doesNotMatch(walletDashboard, /Choose your token pack/, "wallet must not retain the old token-pack card heading");
assert.match(walletDashboard, /visibleWallet\.recoveryDebtTokens/, "wallet must explain a recovery balance after reversals");
assert.match(tokenDashboardComponent, /referenceValue\(wallet\.availableTokens\)/, "web token dashboard must calculate reference value from the live balance");
assert.match(walletDashboard, /Payment method/);
assert.match(walletDashboard, /Try again/);
assert.match(walletDashboard, /You’ll receive/);
assert.doesNotMatch(walletDashboard, /Choose a payment method and enter an amount|Checking payment methods for your country|Payment methods are not available for this country right now|Payments are processed securely|final charge is quoted in your local currency|Token reference value is not a cash redemption promise|Secure checkout is unavailable at the moment|No payment was taken/);
assert.match(cryptomusService, /const pricePerTokenMinor = 1/);
assert.match(paystackProviderConfig, /PAYSTACK_SECRET_KEY\?\.trim\(\)/,
  "whitespace-only Paystack credentials must not enable checkout");
assert.match(cryptomusService, /CRYPTOMUS_PAYMENT_API_KEY\?\.trim\(\)/,
  "whitespace-only Cryptomus credentials must not enable checkout");
assert.match(paystackService, /process\.env\.VERCEL === "1"/,
  "Vercel deployments must require HTTPS payment callback origins");
assert.match(cryptomusService, /process\.env\.VERCEL === "1"/,
  "Vercel deployments must require HTTPS crypto callback origins");
const paystackVerificationConfig = paystackProviderConfig.slice(0, paystackProviderConfig.indexOf("const PAYSTACK_MERCHANT_LOCAL_CURRENCIES"));
assert.doesNotMatch(paystackVerificationConfig, /BILLING_LAUNCH_ENABLED|BILLING_ENFORCEMENT_ENABLED|PAYSTACK_PROVIDER_APPROVED/,
  "settlement credentials must not inherit the new-checkout kill switch");
const paystackSettlement = paystackService.slice(
  paystackService.indexOf("export async function verifyAndCreditPaystackReference"),
  paystackService.indexOf("export async function handlePaystackWebhook"),
);
assert.match(paystackSettlement, /requirePaystackVerificationSecret\(process\.env\)/,
  "existing Paystack payments must remain verifiable when new checkout is disabled");
assert.doesNotMatch(paystackSettlement, /requireLiveFunding\(/,
  "existing transaction verification must not be blocked by the new-checkout launch gates");
assert.match(paystackSettlement, /resolvePaystackVerifiedAmount\(transaction, Number\(intent\.amount_minor\)\)/,
  "Paystack settlement must verify the merchant-requested price separately from the gross charge");
assert.match(paystackSettlement, /paidAmountMinor: verifiedAmounts\.requestedAmountMinor/,
  "the wallet ledger must record the requested product price, not the gross pass-fee charge");
assert.match(paystackSettlement, /customerSurchargeMinor: verifiedAmounts\.customerSurchargeMinor/,
  "Paystack fee pass-through must be recorded separately from the product price");
assert.match(paystackAmount, /transaction\.requested_amount/);
assert.match(paystackAmount, /customerSurchargeMinor > 0 && providerFeesMinor !== customerSurchargeMinor/,
  "a gross charge is accepted only when Paystack's fee exactly explains the surcharge");
const paystackWebhookSettlement = paystackService.slice(paystackService.indexOf("export async function handlePaystackWebhook"));
assert.match(paystackWebhookSettlement, /requirePaystackVerificationSecret\(process\.env\)/,
  "Paystack webhook verification must remain available during checkout shutdown");
assert.doesNotMatch(paystackWebhookSettlement, /requireLiveFunding\(/,
  "Paystack webhook settlement must not depend on the new-checkout launch gates");
assert.match(rewardsMigration, /billing_referral_profiles/);
assert.match(rewardsMigration, /billing_referrals/);
assert.match(rewardsMigration, /billing_reward_events/);
assert.match(rewardsService, /SELF_REFERRAL/);
assert.match(rewardsService, /createHmac\("sha256"/);
assert.match(rewardsService, /timingSafeEqual/);
assert.match(rewardsService, /INVALID_VIDEO_REFERRAL_SIGNATURE/);
assert.match(walletDashboard, /videoSignature/);
assert.match(walletDashboard, /(?:&amp;|&)sig=/);
assert.match(ledger, /referral_invitee/);
assert.match(ledger, /affiliate_conversion/);
assert.match(walletDashboard, /Total deposited/);
assert.match(walletDashboard, /Total used/);
assert.match(walletDashboard, /function tokenUnitDisplay\(label: string\): React\.ReactNode[\s\S]*?text-\[0\.62em\]/, "web wallet must render enV as a smaller unit suffix");
assert.match(walletDashboard, /Referral and creator rewards/);
assert.match(walletDashboard, /Fund(?: your)? wallet/i);
const addFundsButtonStart = walletDashboard.indexOf('aria-label="Fund wallet"');
const addFundsButtonEnd = walletDashboard.indexOf("</button>", addFundsButtonStart);
assert.ok(addFundsButtonStart >= 0 && addFundsButtonEnd > addFundsButtonStart, "wallet must render the Add funds action");
const addFundsButton = walletDashboard.slice(addFundsButtonStart, addFundsButtonEnd);
assert.match(addFundsButton, /setShowFundingOptions\(true\)/, "Add funds must open checkout directly");
assert.doesNotMatch(addFundsButton, /window\.location\.assign\(["']\/account/, "Add funds must not redirect customers to their profile while wallet data is loading or unavailable");
assert.match(fundingOptionsRoute, /getFundingOptions/);
assert.match(rewardsSummaryRoute, /requireBillingUser/);
assert.match(nativeWalletRoute, /requireOfflineBillingUser/);
assert.match(nativeWalletRoute, /NATIVE_PAIRING_REQUIRED/);
assert.ok(homePage.includes('to="/tokens" aria-label="Open token dashboard"'), "Home token shortcut must use the established token dashboard URL");
assert.ok(tokensRoute.includes('createFileRoute("/tokens")') && tokensRoute.includes("TokenDashboard"), "the established tokens URL must render the token dashboard");
assert.match(tokenDashboardPage, /createFileRoute\("\/token-dashboard"\)/, "the usage dashboard route must be registered");
assert.match(tokenDashboardComponent, /Welcome to your token dashboard/, "dashboard must welcome users directly");
assert.match(tokenDashboardComponent, /function tokenUnitDisplay\(label: string\): React\.ReactNode[\s\S]*?text-\[0\.62em\]/, "web token dashboard must render enV as a smaller unit suffix");
assert.match(tokenDashboardComponent, /Today's token spent/, "dashboard must expose today's token total");
assert.match(tokenDashboardComponent, /Last week token spent/, "dashboard must expose its seven-day token total");
assert.match(tokenDashboardComponent, /Last month token spent/, "dashboard must expose its thirty-day token total");
assert.match(tokenDashboardComponent, /Token usage history/, "dashboard must expose the usage timeline");
assert.doesNotMatch(tokenDashboardComponent, /Token usage could not be loaded/, "the token dashboard must not collapse to a blocking error fallback");
assert.doesNotMatch(tokenDashboardComponent, /Loading your account token data/, "refreshing the token dashboard must not show an account-data loading banner");
assert.match(tokenDashboardComponent, /loadState === "signed-out" \|\| loadState === "unavailable"/, "the account status banner must be reserved for sign-in or actual data failures");
assert.doesNotMatch(tokenDashboardComponent, /loadState === "ready" && wallet && summary \?/, "the full dashboard layout must render even while account data is unavailable");
assert.match(tokenDashboardComponent, /loadState === "auth-disabled"/, "the dashboard must distinguish disabled production auth from a transient API failure");
assert.match(tokenDashboardComponent, /aria-label="Loading token balance"/, "the web wallet balance must show shimmer while the initial account request is pending");
assert.match(tokenDashboardComponent, /loading=\{loadState === "loading"\}/, "web summary metrics must share the same initial loading state");
assert.match(tokenDashboardComponent, /wallet \? tokenLabel\(wallet\.availableTokens\) : "—"/, "a missing wallet must not be presented as a fabricated zero balance");
assert.match(tokenDashboardComponent, /formatTimestamp\(item\.createdAt\)/, "usage history must show recorded timestamps");
assert.doesNotMatch(tokenDashboardComponent, /> Home|enV token activity</, "the token dashboard header must not show the Home button or token activity pill");
assert.match(tokenDashboardComponent, /flex items-start justify-between gap-3 sm:gap-5[\s\S]*Welcome to your token dashboard[\s\S]*<Link to="\/wallet"[\s\S]*Open wallet/, "Open wallet must share the welcome heading row");
assert.match(tokenDashboardComponent, /wallet \? tokenLabel\(wallet\.reservedTokens\) : "—"/, "reserved tokens must remain unavailable when the wallet is missing");
assert.match(tokenDashboardComponent, /wallet \? tokenLabel\(wallet\.lifetimeConsumedSubunits \/ 1_000\) : "—"/, "total used ever must remain unavailable when the wallet is missing");
assert.match(tokenDashboardComponent, /Confirmed token deductions over the last seven local calendar days/, "the dashboard must label its seven-day usage window");
assert.match(tokenDashboardComponent, /daily\.map\(\(item\)/, "the dashboard must render each returned daily usage record");
assert.match(tokenDashboardComponent, /No recent token usage\./, "an empty usage history must be described honestly rather than fabricate zero-use records");
const androidTokenDashboard = androidPricing.split("private fun NativeTokenDashboard(onOpenWallet: () -> Unit)")[1]?.split("private fun NativeWalletDashboard()")[0] ?? "";
assert.match(androidTokenDashboard, /Text\("Open wallet"\)/, "Android token dashboard must place Open wallet beside the welcome heading");
assert.match(androidTokenDashboard, /Row\(Modifier\.fillMaxWidth\(\), verticalAlignment = Alignment\.Top[\s\S]*"Welcome to your token dashboard"[\s\S]*Text\("Open wallet"\)/, "Android Open wallet action must share the welcome row");
assert.match(androidTokenDashboard, /displayDaily = if \(daily\.isEmpty\(\)\)/, "Android empty-wallet preview must render seven zero-use chart bars");
assert.match(androidPricing, /private fun walletTokenUnitDisplay\(label: String\)[\s\S]*?fontSize = 0\.62\.em/, "Android token units must use a smaller proportional suffix");
assert.match(iosPricing, /private func styledEnVUnit\(_ label: String, unitSize: CGFloat\)[\s\S]*?range\(of: " enV", options: \.backwards\)/, "iOS token units must render with a smaller suffix font");
assert.doesNotMatch(iosPricing, /Text\(dashboard == nil \? "Your signed tag link" : videoLink\)[\s\S]{0,180}\.textSelection\(\.enabled\)/, "iOS wallet link text must not create a small text-selection hit target");
assert.match(iosPricing, /\.accessibilityLabel\("Copy video tag link"\)[\s\S]{0,100}\.frame\(width: 44, height: 44\)/, "iOS copy-link hit target must remain at least 44pt");
assert.match(androidTokenDashboard, /dashboard\?\.availableTokens \?: 0\.0/, "Android empty-wallet preview must show zero token balance");
assert.match(androidTokenDashboard, /NativeWalletMetric\("Total deposited"/ , "Android dashboard must show total deposited");
assert.match(androidTokenDashboard, /NativeWalletMetric\("Token deductions"/ , "Android dashboard must show a deductions count");
assert.doesNotMatch(androidTokenDashboard, /Connect your enV account/, "Android token dashboard must not be blocked by a connect-account fallback");
const iosTokenDashboard = iosPricing.split("private struct NativeTokenDashboardView")[1]?.split("private struct NativeWalletSparklineView")[0] ?? "";
assert.match(iosTokenDashboard, /Label\("Open wallet", systemImage: "wallet\.bifold"\)/, "iOS token dashboard must place Open wallet beside the welcome heading");
assert.doesNotMatch(iosTokenDashboard, /connectAccountCard|Connect your enV account/, "iOS token dashboard must not be blocked by a connect-account fallback");
assert.match(iosTokenDashboard, /minimumFractionDigits = 3/, "iOS token amounts must display three decimal places");
assert.match(iosTokenDashboard, /displayDailyUsage/, "iOS empty-wallet preview must show seven zero-use chart days");
assert.match(tokenDashboardComponent, /referenceValue\(wallet\.availableTokens\)/, "web token dashboard must show the calculated reference value for the current balance");
assert.doesNotMatch(tokenDashboardComponent, /Available balance · Token name: enV/, "web token card must use the concise enV reference label");
assert.match(androidTokenDashboard, /enV estimated reference value ≈ \$0\.010/, "Android token card must show the enV unit reference value as one cent");
assert.doesNotMatch(androidTokenDashboard, /Available balance · Token name: enV/, "Android token card must use the concise enV reference label");
assert.match(iosTokenDashboard, /enV estimated reference value ≈ \$0\.010/, "iOS token card must show the enV unit reference value as one cent");
assert.doesNotMatch(iosTokenDashboard, /Available balance · Token name: enV/, "iOS token card must use the concise enV reference label");
assert.doesNotMatch(tokenDashboardComponent, /Preview display|preview values|preview history/i, "web token dashboard must not expose preview disclaimers");
assert.doesNotMatch(androidTokenDashboard, /Preview display/i, "Android token dashboard must not expose a preview disclaimer");
assert.doesNotMatch(iosTokenDashboard, /Preview display/i, "iOS token dashboard must not expose a preview disclaimer");
assert.match(tokenDashboardComponent, /resolveToolName\(item\.toolId/, "usage history must resolve recorded tool names");
assert.match(tokenUsageRoute, /requireOfflineBillingUser/, "token history must require an authenticated account or valid paired-device session");
assert.match(tokenUsageRoute, /getTokenUsageDashboard\(auth\.userId/, "the endpoint must scope token history to the authenticated user");
assert.match(tokenUsageService, /where user_id = \$1 and entry_type = 'settlement'/, "spending totals must derive only from confirmed account settlements");
assert.match(tokenUsageService, /ue\.billing_key = r\.operation_id/, "confirmed deduction records must resolve tool identity through billing-operation metadata where necessary");
assert.match(androidPricing, /"token-dashboard" -> NativeTokenDashboard\(onOpenWallet\)/, "Android token dashboard wallet navigation must remain native");
assert.match(iosPricing, /case "token-dashboard": NativeTokenDashboardView\(\)/, "iOS Home shortcut must open its native token dashboard");
assert.match(pricingPage, /No advertising/);
assert.match(pricingPage, /100 tokens = \$1\.00/);
assert.match(androidPricing, /100 tokens ≈ \$1\.00 USD/);
assert.match(iosPricing, /100 tokens ≈ \$1\.00 USD/);
for (const file of [pricingPage, androidPricing, iosPricing]) {
  assert.doesNotMatch(file, /\$0\.30|\$0\.50|\$0\.80|\$1\.20|5,000 tokens/i, "old token-package pricing should not remain in active pricing UI");
}
assert.match(androidPricing, /In-app token purchases are not available in this release/);
assert.match(iosPricing, /native StoreKit purchase flow is not configured/);
assert.match(iosPricing, /informationRouter\.open\("wallet"\)/);
assert.match(androidPricing, /Create pairing code/);
assert.match(iosPricing, /pair-native\?platform=ios/);
console.log(`[billing] schema, idempotent Paystack/Flutterwave refund and dispute reconciliation, country-aware local pricing, wallet USD reference display, referral accounting and native-store safety passed. ${profiles.toolCount} provisional profiles, ${nativeInventory.androidToolIds.length} Android IDs and ${nativeInventory.iosToolIds.length} iOS IDs remain inventoried.`);
