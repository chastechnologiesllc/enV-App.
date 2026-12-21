import { classifyOfflineToolRecord } from "../offline/policy.mjs";
import offlineEligibleTools from "../../data/offline-eligible-tools.json" with { type: "json" };
import tokenAccessTools from "../../../apps/shared/token-access-tools.json" with { type: "json" };

/** Tool-ID selection for the hybrid online-ad/offline-wallet boundary. */
export type AdEnvironment = { toolIds?: string };

export type AdEligibleTool = {
  id: string;
  name?: string;
  description?: string;
  category: string;
  subcategory?: string;
  keywords?: string[];
  tags?: string[];
  status: string;
  clientSide: boolean;
  requiresBackend: boolean;
  requiresAuth: boolean;
  disclaimer?: string;
  engine: { type: string; id?: string; op?: string };
};

const TOOL_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,119}$/i;
const RESTRICTED_DISCLAIMERS = new Set(["health", "finance", "earnings"]);
const RESTRICTED_CATEGORIES = new Set(["health", "finance", "earnings", "fitness", "personal"]);
const ADSTERRA_EXCLUDED_CATEGORIES = new Set(["ai", "lab", "labs", "studio", "studios"]);
const ADSTERRA_EXCLUDED_CONCEPTS = /\b(?:studio|studios|lab|labs|laboratory|laboratories|sandbox|ai|artificial intelligence|high[- ]?end|premium|frontier)\b/i;
const OFFLINE_PROFILE_IDS = new Set(
  offlineEligibleTools.profiles
    .filter((profile) => profile.billingKey.startsWith("local.") && ["web", "android", "ios"].every((platform) => profile.platforms.includes(platform)))
    .map((profile) => profile.toolId),
);

type TokenAccessIndex = { toolCount: number; toolIds: string[] };
const APPROVED_TOKEN_ACCESS_TOOL_IDS = new Set(
  (tokenAccessTools as TokenAccessIndex).toolIds.filter((toolId) => TOOL_ID_PATTERN.test(toolId)),
);

function parseAllowedToolIds(value?: string): Set<string> {
  return new Set((value ?? "").split(",").map((entry) => entry.trim()).filter((entry) => TOOL_ID_PATTERN.test(entry)));
}

/** Adsterra qualification is Web-only and separate from offline-wallet eligibility. */
export function isAdsterraQualifiedTool(tool: AdEligibleTool): boolean {
  const category = tool.category.toLowerCase();
  const descriptiveIdentity = [
    category, tool.id, tool.name ?? "", tool.description ?? "", tool.subcategory ?? "", tool.engine.id ?? "",
    ...(tool.tags ?? []), ...(tool.keywords ?? []),
  ].join(" ").replace(/[-_]+/g, " ");
  return tool.status === "active" &&
    !ADSTERRA_EXCLUDED_CATEGORIES.has(category) &&
    !ADSTERRA_EXCLUDED_CONCEPTS.test(descriptiveIdentity);
}

function isEligibleHybridToolRecord(toolId: string, tool: AdEligibleTool): boolean {
  return tool.id === toolId &&
    OFFLINE_PROFILE_IDS.has(toolId) &&
    tool.status === "active" &&
    tool.clientSide === true &&
    !tool.requiresBackend &&
    !tool.requiresAuth &&
    !RESTRICTED_CATEGORIES.has(tool.category.toLowerCase()) &&
    !tool.id.startsWith("finance-") &&
    !(tool.disclaimer && RESTRICTED_DISCLAIMERS.has(tool.disclaimer.toLowerCase())) &&
    classifyOfflineToolRecord(tool).execution === "device-local";
}

/** The selected Web cohort uses Adsterra online and the existing signed allowance offline. */
export function isHybridAccessToolId(toolId: string, env: AdEnvironment, tool: AdEligibleTool): boolean {
  return parseAllowedToolIds(env.toolIds).has(toolId) && isEligibleHybridToolRecord(toolId, tool);
}

/** Online token access follows manually approved prices, independently from offline eligibility. */
export function hasApprovedToolAccessPrice(toolId: string): boolean {
  return TOOL_ID_PATTERN.test(toolId) && APPROVED_TOKEN_ACCESS_TOOL_IDS.has(toolId);
}

/** Hybrid access is the narrower selected cohort with a signed offline allowance. */
export function isPaidHybridAccessToolId(toolId: string, env: AdEnvironment, tool: AdEligibleTool): boolean {
  return APPROVED_TOKEN_ACCESS_TOOL_IDS.has(toolId) &&
    parseAllowedToolIds(env.toolIds).has(toolId) &&
    isEligibleHybridToolRecord(toolId, tool);
}

/** Same-origin reachability check: browser online hints alone are not authoritative. */
export async function isApplicationOnline(): Promise<boolean> {
  if (typeof window === "undefined" || typeof window.fetch !== "function") return false;

  const check = async (path: string, method: "HEAD" | "GET"): Promise<boolean> => {
    const requestUrl = new URL(path, window.location.origin);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 3000);
    try {
      const response = await window.fetch(requestUrl.href, {
        method,
        cache: "no-store",
        credentials: "same-origin",
        signal: controller.signal,
      });
      const responseUrl = new URL(response.url || requestUrl.href, requestUrl);
      return response.ok && responseUrl.origin === window.location.origin;
    } catch {
      return false;
    } finally {
      window.clearTimeout(timeout);
    }
  };

  if (await check("/", "HEAD")) return true;
  // Give the fallback its own deadline so a timed-out/unsupported HEAD request
  // cannot poison the signal used by the second same-origin check.
  return check("/ads.txt", "GET");
}

/** Apply only the newest reachability result and ignore work after unmount. */
export function createApplicationOnlineSynchronizer(
  updateOnline: (online: boolean) => void,
  probe: () => Promise<boolean> = isApplicationOnline,
) {
  let requestVersion = 0;
  let active = true;

  return {
    async refresh(): Promise<boolean | null> {
      const version = ++requestVersion;
      let reachable = false;
      try {
        reachable = await probe();
      } catch {
        reachable = false;
      }
      if (!active || version !== requestVersion) return null;
      updateOnline(reachable);
      return reachable;
    },
    dispose(): void {
      active = false;
      requestVersion += 1;
    },
  };
}
