import assert from "node:assert/strict";
import test from "node:test";
import approvedPrices from "../../data/billing-tool-access-approvals.json" with { type: "json" };
import billingProfiles from "../../data/billing-profiles.json" with { type: "json" };
import runtimeProfiles from "../../data/billing-profile-runtime-extensions.json" with { type: "json" };
import offlineEligibleTools from "../../data/offline-eligible-tools.json" with { type: "json" };
import { DEVELOPER_STUDIOS } from "../developer-studios-catalog.ts";
import { getBillingProfileIndexSummary, getToolBillingProfile } from "./tool-profiles.server.ts";
import { getApprovedToolAccessPrice, getToolAccessPricingDiagnostics, getToolAccessPricingSummary, isToolAccessBillingEnabled } from "./tool-access-pricing.server.ts";

type LocalBillingProfile = {
  toolId: string;
  toolStatus?: string;
  billingKey: string;
  pricingMode: string;
  provisionalSubunitsPerUnit: number | null;
  unitLabel: string;
};
const approvals = approvedPrices as {
  pricingVersion: string;
  approvalBasis: string;
  toolCount: number;
  profiles: {
    toolId: string;
    billingKey: string;
    subunitsPerSession: number;
    unitLabel: string;
    pricingVersion: string;
    adFreeAccessEnabled: boolean;
    pricingBasis: "owner-directed-local-operation-class" | "owner-directed-premium-local-floor";
  }[];
};
const profileRows = [
  ...(billingProfiles as { profiles: LocalBillingProfile[] }).profiles,
  ...(runtimeProfiles as { profiles: LocalBillingProfile[] }).profiles,
];
const expectedLocalProfiles = profileRows.filter((profile) =>
  (profile.toolStatus === undefined || profile.toolStatus === "active") &&
  typeof profile.toolId === "string" &&
  /^[a-z0-9][a-z0-9-]{0,119}$/i.test(profile.toolId) &&
  typeof profile.billingKey === "string" &&
  profile.billingKey.startsWith("local.") &&
  profile.pricingMode === "per-unit-hypothesis" &&
  typeof profile.provisionalSubunitsPerUnit === "number" &&
  Number.isSafeInteger(profile.provisionalSubunitsPerUnit) &&
  profile.provisionalSubunitsPerUnit > 0 &&
  typeof profile.unitLabel === "string" &&
  /^[a-z][a-z0-9 -]{0,39}$/.test(profile.unitLabel)
);
test("server billing profile indexes load both canonical and runtime catalog rows", () => {
  assert.equal(getBillingProfileIndexSummary().toolCount, profileRows.length);
});


test("every owner-approved local tariff entry validates independently and remains fail-closed", () => {
  const expectedToolIds = expectedLocalProfiles.map((profile) => profile.toolId).sort();
  assert.ok(expectedToolIds.length > 0, "The generated local profile set must not be empty.");
  assert.equal(new Set(expectedToolIds).size, expectedToolIds.length, "Generated local profiles must have unique tool IDs.");
  assert.equal(approvals.toolCount, approvals.profiles.length);
  assert.match(approvals.pricingVersion, /^env-tool-access-local-catalog-v\d+$/);
  assert.match(approvals.approvalBasis, /Owner-directed initial local tariff/);

  const approvedById = new Map(approvals.profiles.map((profile) => [profile.toolId, profile]));
  assert.equal(approvedById.size, approvals.profiles.length, "The tariff must not contain duplicate tool IDs.");
  const localProfilesById = new Map(expectedLocalProfiles.map((profile) => [profile.toolId, profile]));

  for (const approval of approvals.profiles) {
    const billingProfile = getToolBillingProfile(approval.toolId);
    assert.ok(billingProfile, `Approved price has no server profile: ${approval.toolId}`);
    assert.ok(localProfilesById.has(approval.toolId), `Approval is not attached to an active local tool: ${approval.toolId}`);
    assert.ok(billingProfile.billingKey.startsWith("local."), approval.toolId);
    assert.equal(billingProfile.pricingMode, "per-unit-hypothesis", approval.toolId);
    assert.equal(approval.adFreeAccessEnabled, true, approval.toolId);
    assert.ok(approval.subunitsPerSession >= (billingProfile.provisionalSubunitsPerUnit ?? 0), approval.toolId);
    if (approval.pricingBasis === "owner-directed-premium-local-floor") {
      assert.ok(approval.subunitsPerSession >= 1_000, approval.toolId);
    }
    assert.deepEqual(getApprovedToolAccessPrice(approval.toolId), {
      ...approval,
      billingKey: billingProfile.billingKey,
      unitLabel: billingProfile.unitLabel,
    }, approval.toolId);
  }

  assert.deepEqual(getToolAccessPricingSummary(), {
    pricingVersion: approvals.pricingVersion,
    approvedToolCount: approvals.profiles.length,
  });
  assert.deepEqual(getToolAccessPricingDiagnostics(), {
    rejectedApprovalCount: 0,
    rejectedToolIds: [],
  }, "No owner-approved tariff entry should be silently discarded.");

  // Native exercise IDs preserve uppercase formula symbols such as FV.
  assert.equal(getApprovedToolAccessPrice("math-exercise-annuity-future-value-FV")?.subunitsPerSession, 100);
  // A reclassified profile can retain its explicit approval when the amount meets the new floor.
  // Whisper Video-to-Text is a device-local transcription workflow. It must
  // inherit the established local video-processing class and owner tariff, not the
  // old cloud/provider-cost profile.
  const videoToTextProfile = getToolBillingProfile("video-to-text");
  const videoToTextPrice = getApprovedToolAccessPrice("video-to-text");
  assert.ok(videoToTextProfile && videoToTextPrice);
  assert.equal(videoToTextProfile.billingKey, "local.video_processing");
  assert.equal(videoToTextProfile.pricingMode, "per-unit-hypothesis");
  assert.equal(videoToTextPrice.billingKey, "local.video_processing");
  assert.equal(videoToTextPrice.subunitsPerSession, 1_000);
  assert.equal(videoToTextPrice.unitLabel, "operation");

  const cameraProfile = getToolBillingProfile("camera-studio");
  const cameraPrice = getApprovedToolAccessPrice("camera-studio");
  assert.ok(cameraProfile && cameraPrice);
  assert.equal(cameraPrice.billingKey, cameraProfile.billingKey);
  assert.equal(cameraPrice.unitLabel, cameraProfile.unitLabel);
  assert.equal(cameraPrice.subunitsPerSession, 1_000);
  // The JPG Converter's approved price from the production incident is unchanged.
  assert.equal(getApprovedToolAccessPrice("jpg-converter")?.subunitsPerSession, 500);

  const cloudProfiles = profileRows.filter((profile) => profile.billingKey.startsWith("cloud."));
  assert.ok(cloudProfiles.length > 0);
  assert.ok(cloudProfiles.every((profile) => !approvedById.has(profile.toolId)),
    "Cloud/provider-priced operations must stay unpriced until actual provider cost is measured.");

  // New local tools without an owner-approved tariff stay unpriced; do not infer their cost.
  for (const profile of expectedLocalProfiles) {
    if (!approvedById.has(profile.toolId)) {
      assert.equal(getApprovedToolAccessPrice(profile.toolId), null, profile.toolId);
    }
  }

  // Signed offline eligibility is intentionally narrower than online token pricing.
  const offline = (offlineEligibleTools as {
    profiles: { toolId: string; billingKey: string; subunitsPerUnit: number; platforms: string[] }[];
  }).profiles;
  assert.equal(offline.length, 267);
  assert.ok(offline.every((profile) =>
    profile.billingKey.startsWith("local.") &&
    ["web", "android", "ios"].every((platform) => profile.platforms.includes(platform))
  ));
});

test("every virtual Developer Studio has its own approved ad-free local tariff", () => {
  assert.equal(DEVELOPER_STUDIOS.length, 14);
  for (const studio of DEVELOPER_STUDIOS) {
    const source = getToolBillingProfile(studio.sourceId);
    const profile = getToolBillingProfile(studio.id);
    const price = getApprovedToolAccessPrice(studio.id);
    assert.ok(source && source.billingKey.startsWith("local."), studio.sourceId);
    assert.ok(profile, studio.id);
    assert.ok(price, studio.id);
    assert.equal(profile.billingKey, source.billingKey, studio.id);
    assert.equal(price.subunitsPerSession >= 1_000, true, studio.id);
    assert.equal(price.pricingBasis, "owner-directed-premium-local-floor", studio.id);
  }
});

test("unpriced cloud, unknown and malformed tool IDs never resolve to a local tariff", () => {
  assert.equal(getApprovedToolAccessPrice("video-merger"), null);
  assert.equal(getApprovedToolAccessPrice("ai-provider-chat"), null);
  assert.equal(getApprovedToolAccessPrice("../wallet"), null);
  assert.equal(getApprovedToolAccessPrice(""), null);
});

test("new token reservations require every explicit billing launch approval", () => {
  const enabled = {
    BILLING_LAUNCH_ENABLED: "true",
    BILLING_ENFORCEMENT_ENABLED: "true",
    BILLING_REFUND_DISPUTE_HANDLING_APPROVED: "true",
  };
  assert.equal(isToolAccessBillingEnabled({}), false);
  assert.equal(isToolAccessBillingEnabled(enabled), true);
  for (const key of Object.keys(enabled) as (keyof typeof enabled)[]) {
    assert.equal(isToolAccessBillingEnabled({ ...enabled, [key]: "false" }), false, key);
    assert.equal(isToolAccessBillingEnabled({ ...enabled, [key]: " true " }), false, key);
  }
});
