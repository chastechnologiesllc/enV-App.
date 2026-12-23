import approvedPrices from "../../data/billing-tool-access-approvals.json" with { type: "json" };
import { getToolBillingProfile } from "./tool-profiles.server.ts";

export type ApprovedToolAccessPrice = {
  toolId: string;
  subunitsPerSession: number;
  unitLabel: string;
  pricingVersion: string;
  adFreeAccessEnabled: boolean;
  billingKey: string;
  pricingBasis: "owner-directed-local-operation-class" | "owner-directed-premium-local-floor" | "owner-directed-complexity-tier";
};

type ApprovalRegistry = {
  pricingVersion: string;
  profiles: ApprovedToolAccessPrice[];
};

const registry = approvedPrices as ApprovalRegistry;
// Validation accepts uppercase formula symbols (for example, "FV"), but lookup keys remain canonical and case-sensitive.
// Never lowercase a tool ID before resolving its explicitly approved tariff.
const validToolId = /^[a-z0-9][a-z0-9-]{0,119}$/i;
const validUnitLabel = /^[a-z][a-z0-9 -]{0,39}$/;
const approvedByToolId = new Map<string, ApprovedToolAccessPrice>();
const rejectedApprovalIds: string[] = [];

// Complexity-tier approvals (owner-directed 2026-12-23) price tools whose
// server billing profile is a measured-provider-cost cloud profile. They are
// the ONLY rows allowed to sit on a cloud.* profile, and only at the exact
// owner-set flat rate for that tier key. Every other approval keeps the
// original device-local rules below, unchanged and fail-closed.
const COMPLEXITY_TIER_PRICES: Readonly<Record<string, number>> = {
  "local.document_processing": 500,
  "local.media_processing": 1_000,
  "local.transcription": 2_000,
  "local.network_lookup": 200,
  "local.video_processing": 500,
  "local.general": 200,
  "local.calculator": 100,
};
// Which measured-provider-cost profile classes each tier key may price.
// A tier row attached to the wrong profile class is rejected, so a flat
// calculator rate can never accidentally bill a server document job (or the
// reverse). Local light tools priced from their cloud.generic_processing /
// cloud.audio_processing profiles are the one deliberate exception: their
// engines run on the device, only the profile catalogue mislabels them.
const COMPLEXITY_TIER_PROFILE_KEYS: Readonly<Record<string, readonly string[]>> = {
  "local.document_processing": ["cloud.document_processing"],
  "local.media_processing": ["cloud.audio_processing", "cloud.video_processing"],
  "local.transcription": ["cloud.transcription", "cloud.video_processing"],
  "local.network_lookup": ["cloud.generic_processing"],
  "local.video_processing": ["cloud.video_processing"],
  "local.general": ["cloud.generic_processing", "cloud.audio_processing"],
  "local.calculator": ["cloud.video_processing"],
};

for (const approval of Array.isArray(registry.profiles) ? registry.profiles : []) {
  const toolId = typeof approval?.toolId === "string" ? approval.toolId : "<invalid>";
  const billingProfile = approval ? getToolBillingProfile(approval.toolId) : undefined;
  const provisionalSubunitsPerUnit = billingProfile?.provisionalSubunitsPerUnit;
  const complexityTier = approval?.pricingBasis === "owner-directed-complexity-tier";
  const pricingBasisValid = approval?.pricingBasis === "owner-directed-local-operation-class" ||
    approval?.pricingBasis === "owner-directed-premium-local-floor" ||
    complexityTier;
  // A complexity-tier row is valid only as an exact owner-set pairing: known
  // tier key, the exact flat subunits for that tier, unit label "operation"
  // (or "calculation" for calculators), and a real measured-provider-cost
  // server profile from the profile classes that tier is allowed to price.
  // Any drift fails closed for that tool only; it can never widen access.
  const tierExpectedSubunits = complexityTier && typeof approval?.billingKey === "string"
    ? COMPLEXITY_TIER_PRICES[approval.billingKey]
    : undefined;
  const tierAllowedProfileKeys = complexityTier && typeof approval?.billingKey === "string"
    ? COMPLEXITY_TIER_PROFILE_KEYS[approval.billingKey]
    : undefined;
  const complexityTierValid = complexityTier &&
    tierExpectedSubunits !== undefined &&
    approval?.subunitsPerSession === tierExpectedSubunits &&
    (approval.billingKey === "local.calculator"
      ? approval.unitLabel === "calculation"
      : approval.unitLabel === "operation") &&
    Boolean(billingProfile) &&
    billingProfile?.pricingMode === "measured-provider-cost" &&
    tierAllowedProfileKeys?.includes(billingProfile?.billingKey ?? "") === true;
  const valid = Boolean(
    approval &&
    validToolId.test(approval.toolId) &&
    !approvedByToolId.has(approval.toolId) &&
    typeof approval.billingKey === "string" &&
    approval.billingKey.startsWith("local.") &&
    billingProfile &&
    typeof billingProfile.billingKey === "string" &&
    (complexityTierValid || billingProfile.billingKey.startsWith("local.")) &&
    (complexityTierValid ||
      (billingProfile.pricingMode === "per-unit-hypothesis" &&
        typeof provisionalSubunitsPerUnit === "number" &&
        Number.isSafeInteger(provisionalSubunitsPerUnit) &&
        provisionalSubunitsPerUnit > 0 &&
        Number.isSafeInteger(approval.subunitsPerSession) &&
        approval.subunitsPerSession >= provisionalSubunitsPerUnit)) &&
    approval.subunitsPerSession <= 9_000_000_000_000 &&
    typeof approval.unitLabel === "string" &&
    validUnitLabel.test(approval.unitLabel) &&
    typeof billingProfile.unitLabel === "string" &&
    validUnitLabel.test(billingProfile.unitLabel) &&
    typeof approval.pricingVersion === "string" &&
    approval.pricingVersion === registry.pricingVersion &&
    pricingBasisValid &&
    (approval.pricingBasis !== "owner-directed-premium-local-floor" || approval.subunitsPerSession >= 1_000) &&
    approval.adFreeAccessEnabled === true
  );

  if (!valid || !billingProfile) {
    // A malformed/stale row blocks only its own tool. It must never crash the shared route.
    rejectedApprovalIds.push(toolId);
    continue;
  }

  // Preserve the explicitly approved amount. Generated local-class approvals
  // adopt the current profile's classification/unit label; complexity-tier
  // approvals keep their owner-set tier key and unit label.
  approvedByToolId.set(approval.toolId, complexityTier
    ? { ...approval }
    : {
        ...approval,
        billingKey: billingProfile.billingKey,
        unitLabel: billingProfile.unitLabel,
      });
}

/**
 * Online token pricing requires an explicit owner-approved tariff and a matching server-side
 * billing profile. Invalid entries fail closed individually; they cannot take down billing
 * for otherwise valid tools. Online pricing is independent from offline eligibility.
 */
export function getApprovedToolAccessPrice(toolId: string): ApprovedToolAccessPrice | null {
  if (typeof toolId !== "string" || !validToolId.test(toolId)) return null;
  return approvedByToolId.get(toolId) ?? null;
}

export function getToolAccessPricingSummary() {
  return {
    pricingVersion: registry.pricingVersion,
    approvedToolCount: approvedByToolId.size,
  };
}

/** Diagnostic summary for tests and operational checks; never exposes price amounts. */
export function getToolAccessPricingDiagnostics() {
  return {
    rejectedApprovalCount: rejectedApprovalIds.length,
    rejectedToolIds: rejectedApprovalIds.slice(0, 20),
  };
}

/** New token reservations fail closed unless all billing release controls are explicitly approved. */
export type ToolAccessBillingEnvironment = {
  BILLING_LAUNCH_ENABLED?: string;
  BILLING_ENFORCEMENT_ENABLED?: string;
  BILLING_REFUND_DISPUTE_HANDLING_APPROVED?: string;
};

export function isToolAccessBillingEnabled(
  env: ToolAccessBillingEnvironment = process.env,
): boolean {
  return env.BILLING_LAUNCH_ENABLED === "true" &&
    env.BILLING_ENFORCEMENT_ENABLED === "true" &&
    env.BILLING_REFUND_DISPUTE_HANDLING_APPROVED === "true";
}
