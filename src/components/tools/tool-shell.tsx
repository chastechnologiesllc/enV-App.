import { Link } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, BookOpen, ChevronDown, Heart, Maximize2, Minimize2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { disclaimerText } from "@/lib/content";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { ToolAccessGate, type ToolAccessFailureReason } from "@/components/tools/tool-access-gate";
import { ADSTERRA_ACCESS_LOAD_TIMEOUT_MS, hasVisibleAdsterraPlacement, waitForAdsterraPlacement } from "@/lib/ads/placement-access";
import { ADSTERRA_TOKEN_FALLBACK_CHANGED_EVENT, getAdsterraTokenFallback, setAdsterraTokenFallback, shouldUseAdsterraForAccess } from "@/lib/ads/access-mode";
import { recordAnalyticsEvent, recordToolExecutionResult } from "@/lib/analytics/client";
import { toolDocumentationPath } from "@/lib/tool-documentation";
import { getRelatedTools, getToolById, toolPath } from "@/lib/registry";
import { accessibilityPeerStudioIds } from "@/lib/accessibility-discovery";
import { applyViewMode, usePrefs } from "@/lib/storage";
import { CATEGORY_MAP } from "@/data/categories";
import type { ToolMeta } from "@/types/tool";
import { offlineAwareToolDescription } from "@/lib/offline/capabilities";
import { Button } from "@/components/ui/button";
import { ComingSoonBadge } from "@/components/tools/coming-soon";
import { ToolAppIcon } from "@/components/tools/tool-app-icon";
import { AiAssistPanel } from "@/components/ai/ai-assist-panel";
import { ToolCommunityPanel } from "@/components/tools/tool-community-panel";
import {
  AdsterraBanner,
  AdsterraNativeBanner,
  AdsterraResponsiveBanner,
  openAdsterraSmartlinkFromOutput,
} from "@/components/ads/adsterra-ad";
import { createApplicationOnlineSynchronizer, hasApprovedToolAccessPrice, isAdsterraQualifiedTool, isHybridAccessToolId } from "@/lib/ads/policy";
import { getSelectedWebOfflineAllowanceId } from "@/lib/billing/offline-client";
import { ADSTERRA_CONSENT_STORAGE_KEY, getAdsterraConsent, setAdsterraConsent } from "@/lib/ads/adsterra";
import type { PublicCommunityFeed } from "@/lib/community/public-feed.functions";
import { ToolExecutionTelemetryContext, type ToolExecutionTelemetry, type ToolExecutionOutcome } from "@/components/tools/tool-execution-context";
import { UnderProductionDialog } from "@/components/tools/under-production";
import { isToolUnderProduction } from "@/lib/production-notice";
import { isToolExecutionActionLabel } from "@/lib/billing/tool-execution-actions";
import { videoRelatedToolIds } from "@/lib/video-discovery";
import "@/components/engines/creator-engine.css";

export function ToolShell({
  tool,
  children,
  initialCommunityFeed,
  minimal = false,
}: {
  tool: ToolMeta;
  children: React.ReactNode;
  initialCommunityFeed?: PublicCommunityFeed | null;
  /** Keep only the gated execution surface for immersive tools with their own full-screen UI. */
  minimal?: boolean;
}) {
  const related = useMemo(() => {
    if (tool.category === "video") {
      // Keep reviewed Video cross-links first, then include the shared recommendations.
      const curated = videoRelatedToolIds(tool.id)
        .map((id) => getToolById(id))
        .filter((item): item is ToolMeta => Boolean(item));
      const shared = getRelatedTools(tool, Number.MAX_SAFE_INTEGER);
      const seen = new Set<string>([tool.id]);
      return [...curated, ...shared].filter((item) => {
        if (seen.has(item.id)) return false;
        seen.add(item.id);
        return true;
      });
    }
    if (tool.category === "accessibility") {
      return accessibilityPeerStudioIds(tool.id)
        .map((id) => getToolById(id))
        .filter((item): item is ToolMeta => Boolean(item));
    }
    return getRelatedTools(tool, Number.MAX_SAFE_INTEGER);
  }, [tool]);
  const [visibleRelatedCount, setVisibleRelatedCount] = useState(6);
  const [productionTool, setProductionTool] = useState<ToolMeta | null>(null);
  const note = disclaimerText(tool);
  const discoveryDescription = offlineAwareToolDescription(tool);
  const toolAdEligible = isAdsterraQualifiedTool(tool);
  const adsterraQualified = import.meta.env.VITE_ADSTERRA_ENABLED === "true" && toolAdEligible;
  const [adsterraConsent, setAdsterraConsentState] = useState(getAdsterraConsent);
  const [adsterraPlacementLoaded, setAdsterraPlacementLoaded] = useState(false);
  const [adsterraLoadFailed, setAdsterraLoadFailed] = useState(false);
  const [adPlacementRetryNonce, setAdPlacementRetryNonce] = useState(0);
  const [adsterraFallbackEnabled, setAdsterraFallbackEnabled] = useState(getAdsterraTokenFallback);
  const [forceAdsterraFallback, setForceAdsterraFallback] = useState(false);
  const { user: sessionUser, isPending: accessAuthPending } = useCurrentUserState();
  // Auth-disabled builds expose DEV_USER for local UI conveniences. It is not
  // a real authenticated account and must use the public guest ad-access route,
  // never the wallet reservation route.
  const accessUser = sessionUser && !sessionUser.isDevFallback ? sessionUser : null;
  const accessToolIds = String(import.meta.env.VITE_AD_ACCESS_TOOL_IDS ?? "");
  const tokenAccessAvailable = hasApprovedToolAccessPrice(tool.id);
  // Every active tool requires a verified access route. Ads-eligible tools use
  // consented Adsterra access; all excluded tools are token-only. No public
  // environment flag may disable this gate or create an anonymous free path.
  const adAccessGateEnabled = tool.status === "active" && toolAdEligible;
  const tokenOnlyGateEnabled = tool.status === "active" && !toolAdEligible;
  const toolAccessGateRequired = adAccessGateEnabled || tokenOnlyGateEnabled;
  const [toolAccessUnlocked, setToolAccessUnlocked] = useState(false);
  const [toolAccessMode, setToolAccessMode] = useState<"ads" | "tokens" | null>(null);
  const [toolAccessFailure, setToolAccessFailure] = useState<ToolAccessFailureReason | null>(null);
  const [accessAttemptNonce, setAccessAttemptNonce] = useState(0);
  const [accessFeedback, setAccessFeedback] = useState<string | null>(null);
  const tokenAccessRequestInFlightRef = useRef(false);
  const lastTokenAccessAttemptAtRef = useRef(0);
  // Keep the first render identical between SSR and the browser. The effect
  // below reconciles the real connectivity state immediately after hydration.
  const [applicationOnline, setApplicationOnline] = useState(true);
  const tokenReservationRef = useRef<string | null>(null);
  const tokenReservationFinalizedRef = useRef(false);
  const lastOutputSmartlinkOpenedAtRef = useRef(0);
  const lastWalletAccessRefreshAtRef = useRef(0);
  const applicationOnlineSyncRef = useRef<ReturnType<typeof createApplicationOnlineSynchronizer> | null>(null);

  useEffect(() => {
    const synchronizer = createApplicationOnlineSynchronizer((reachable) => setApplicationOnline(reachable));
    applicationOnlineSyncRef.current = synchronizer;
    const syncOnline = () => { void synchronizer.refresh(); };
    const syncWhenVisible = () => {
      if (document.visibilityState === "visible") syncOnline();
    };
    syncOnline();
    const retryHandle = window.setInterval(syncWhenVisible, 15_000);
    window.addEventListener("online", syncOnline);
    window.addEventListener("offline", syncOnline);
    window.addEventListener("focus", syncOnline);
    document.addEventListener("visibilitychange", syncWhenVisible);
    return () => {
      synchronizer.dispose();
      if (applicationOnlineSyncRef.current === synchronizer) applicationOnlineSyncRef.current = null;
      window.clearInterval(retryHandle);
      window.removeEventListener("online", syncOnline);
      window.removeEventListener("offline", syncOnline);
      window.removeEventListener("focus", syncOnline);
      document.removeEventListener("visibilitychange", syncWhenVisible);
    };
  }, []);

  const openSmartlinkForOutputAction = () => {
    if (
      !adsterraAdsEnabled ||
      !applicationOnline ||
      toolAccessMode === "tokens" ||
      tokenReservationRef.current ||
      (toolAccessMode === "ads" && (!adsterraPlacementLoaded || !hasVisibleAdsterraPlacement(document)))
    ) return;
    const now = Date.now();
    if (now - lastOutputSmartlinkOpenedAtRef.current < 750) return;
    lastOutputSmartlinkOpenedAtRef.current = now;
    openAdsterraSmartlinkFromOutput(applicationOnline);
  };
  useEffect(() => {
    const syncAdsterraConsent = () => setAdsterraConsentState(getAdsterraConsent());
    const syncFromStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === ADSTERRA_CONSENT_STORAGE_KEY) syncAdsterraConsent();
    };
    window.addEventListener("env:adsterra-consent-changed", syncAdsterraConsent);
    window.addEventListener("storage", syncFromStorage);
    return () => {
      window.removeEventListener("env:adsterra-consent-changed", syncAdsterraConsent);
      window.removeEventListener("storage", syncFromStorage);
    };
  }, []);
  const offlineAllowanceAccessAvailable = !applicationOnline &&
    isHybridAccessToolId(tool.id, { toolIds: accessToolIds }, tool) &&
    (() => {
      try { return Boolean(getSelectedWebOfflineAllowanceId()); }
      catch { return false; }
    })();
  // Signed-in users are checked against approved token prices before ad scripts load.
  // A paid reservation always takes priority over advertising.
  const holdingAdsForTokenCheck = adAccessGateEnabled && (
    accessAuthPending ||
    Boolean(accessUser && tokenAccessAvailable && !forceAdsterraFallback)
  );
  const adsterraAdsEnabled = adsterraQualified && adsterraConsent === "granted" &&
    !holdingAdsForTokenCheck &&
    shouldUseAdsterraForAccess(Boolean(accessUser), adsterraFallbackEnabled, tokenAccessAvailable, forceAdsterraFallback);
  const toolAccessCurrentlyUnlocked = !toolAccessGateRequired ||
    (applicationOnline
      ? toolAccessUnlocked && (
          toolAccessMode !== "ads" ||
          (adsterraAdsEnabled && adsterraPlacementLoaded)
        )
      : offlineAllowanceAccessAvailable);


  // Revoke an ad-backed unlock only if an extension later hides/removes the
  // frame for a sustained period. Providers routinely swap/re-render frames,
  // so a single missed visibility probe must not instantly re-lock a tool
  // that was legitimately unlocked ("ads are not loading" loop). The same
  // check also runs before each execution entry point below.
  const adHiddenSinceRef = useRef<number | null>(null);
  useEffect(() => {
    if (toolAccessMode !== "ads" || !toolAccessUnlocked) return;
    const verifyVisibleAd = () => {
      if (document.visibilityState !== "visible") return;
      if (adsterraPlacementLoaded && hasVisibleAdsterraPlacement(document)) {
        adHiddenSinceRef.current = null;
        return;
      }
      const now = Date.now();
      if (adHiddenSinceRef.current === null) adHiddenSinceRef.current = now;
      if (now - adHiddenSinceRef.current < 10_000) return;
      adHiddenSinceRef.current = null;
      setAdsterraLoadFailed(true);
      setAdsterraPlacementLoaded(false);
      setToolAccessUnlocked(false);
      setToolAccessMode(null);
    };
    const interval = window.setInterval(verifyVisibleAd, 2_500);
    window.addEventListener("focus", verifyVisibleAd);
    document.addEventListener("visibilitychange", verifyVisibleAd);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", verifyVisibleAd);
      document.removeEventListener("visibilitychange", verifyVisibleAd);
    };
  }, [toolAccessMode, toolAccessUnlocked, adsterraPlacementLoaded]);

  useEffect(() => {
    const syncFallback = () => {
      const enabled = getAdsterraTokenFallback();
      setAdsterraFallbackEnabled(enabled);
      if (!enabled) setForceAdsterraFallback(false);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === "env.ads.token-first-fallback.v1") syncFallback();
    };
    window.addEventListener(ADSTERRA_TOKEN_FALLBACK_CHANGED_EVENT, syncFallback);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(ADSTERRA_TOKEN_FALLBACK_CHANGED_EVENT, syncFallback);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  useEffect(() => {
    const refreshTokenAccess = () => {
      if (document.visibilityState !== "visible" || !accessUser || !applicationOnline || !tokenAccessAvailable) return;
      if (toolAccessMode !== "ads" && toolAccessFailure !== "insufficient_tokens") return;
      if (tokenReservationRef.current || tokenAccessRequestInFlightRef.current) return;
      const now = Date.now();
      if (now - lastWalletAccessRefreshAtRef.current < 1_000) return;
      lastWalletAccessRefreshAtRef.current = now;
      setForceAdsterraFallback(false);
      setAdsterraPlacementLoaded(false);
      setToolAccessUnlocked(false);
      setToolAccessMode(null);
      setToolAccessFailure(null);
      setAccessFeedback(null);
      setAccessAttemptNonce((value) => value + 1);
    };
    window.addEventListener("focus", refreshTokenAccess);
    document.addEventListener("visibilitychange", refreshTokenAccess);
    return () => {
      window.removeEventListener("focus", refreshTokenAccess);
      document.removeEventListener("visibilitychange", refreshTokenAccess);
    };
  }, [accessUser, applicationOnline, tokenAccessAvailable, toolAccessMode, toolAccessFailure]);

  useEffect(() => {
    // Any token-route failure (empty balance, billing temporarily inactive,
    // price not approved, or a transient verification error) falls back to
    // the ad-supported route when the visitor has opted in. Without this the
    // gate dead-ends on "We couldn't verify access" even though ads work.
    if (accessUser && tokenAccessAvailable && adsterraFallbackEnabled && toolAccessFailure) {
      setForceAdsterraFallback(true);
    }
  }, [accessUser, tokenAccessAvailable, adsterraFallbackEnabled, toolAccessFailure]);

  useEffect(() => {
    if (!adsterraAdsEnabled && toolAccessMode === "ads") {
      setToolAccessUnlocked(false);
      setToolAccessMode(null);
      setAdsterraPlacementLoaded(false);
    }
  }, [adsterraAdsEnabled, toolAccessMode]);

  useEffect(() => {
    if (!adAccessGateEnabled || !adsterraAdsEnabled) {
      setAdsterraLoadFailed(false);
      return;
    }
    setAdsterraLoadFailed(false);
    let active = true;
    void waitForAdsterraPlacement(
      window,
      ADSTERRA_ACCESS_LOAD_TIMEOUT_MS + 1_000,
      () => hasVisibleAdsterraPlacement(document),
    ).then((loaded) => {
      if (!active) return;
      if (!loaded) {
        setAdsterraLoadFailed(true);
        return;
      }
      setAdsterraPlacementLoaded(true);
      setAdsterraLoadFailed(false);
      setToolAccessMode("ads");
      setToolAccessUnlocked(true);
      setToolAccessFailure(null);
      setAccessFeedback(null);
    });
    return () => { active = false; };
  }, [adAccessGateEnabled, adsterraAdsEnabled, adPlacementRetryNonce]);

  const clearAccessNotice = useCallback(() => {
    setAccessFeedback(null);
  }, []);

  const showAccessNotice = useCallback((message: string) => {
    setAccessFeedback(message);
  }, []);

  const updateToolAccessFailure = useCallback((reason: ToolAccessFailureReason | null) => {
    setToolAccessFailure(reason);
  }, []);

  // Execution handlers consult this before blocking: a provider frame that is
  // momentarily not visible (re-render/swap) must not revoke a valid unlock.
  // Only a frame hidden for the full grace window revokes, matching the effect.
  const revokeAdsIfHiddenLongEnough = () => {
    if (adsterraPlacementLoaded && hasVisibleAdsterraPlacement(document)) {
      adHiddenSinceRef.current = null;
      return;
    }
    const now = Date.now();
    if (adHiddenSinceRef.current === null) adHiddenSinceRef.current = now;
    if (now - adHiddenSinceRef.current < 10_000) return;
    adHiddenSinceRef.current = null;
    setAdsterraLoadFailed(true);
    setAdsterraPlacementLoaded(false);
    setToolAccessUnlocked(false);
    setToolAccessMode(null);
  };

  const accessBlockedMessage = () => {
    if (!applicationOnline) return "enV can't be reached right now. Check your connection or retry.";
    if (accessAuthPending) return "Access is being checked. Try again shortly.";
    if (toolAccessFailure === "verification_failed") return "We couldn't verify access. Try again.";
    if (accessUser && tokenAccessAvailable && toolAccessFailure !== "insufficient_tokens") {
      return "Access is being checked. Try again shortly.";
    }
    if (tokenOnlyGateEnabled) {
      if (!accessUser) return "This tool requires an account. Sign in to continue.";
      if (!tokenAccessAvailable) return "This tool isn't available right now.";
      if (toolAccessFailure === "insufficient_tokens") return "You need more tokens to use this tool.";
      return "Try again to continue.";
    }
    if (accessUser && !tokenAccessAvailable) {
      if (!adsterraQualified) return "This tool isn't available right now.";
      if (adsterraLoadFailed) return "Ads couldn't load. Allow ads in your browser and retry.";
      if (!adsterraFallbackEnabled || adsterraConsent !== "granted") return "Ads are off. Enable ads to continue.";
      return "Access is being checked. Try again shortly.";
    }
    if (accessUser && tokenAccessAvailable && toolAccessFailure === "insufficient_tokens") {
      if (!adsterraQualified) return "You need more tokens. Add tokens to continue.";
      if (adsterraLoadFailed) return "You need more tokens, or allow ads in your browser and retry.";
      if (!adsterraFallbackEnabled || adsterraConsent !== "granted") return "You need more tokens. Add tokens or enable ads to continue.";
    }
    if (!accessUser && !adsterraQualified) return "Guest access isn't available. Sign in or create an account to continue.";
    if (adsterraLoadFailed) return "Ads couldn't load. Allow ads in your browser and retry, or sign in.";
    if (adsterraConsent !== "granted") return "Ads are off. Enable ads to continue as a guest, or sign in.";
    return "Access isn't ready. Try again.";
  };

  const blockToolAction = (event: React.SyntheticEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const now = Date.now();
    if (
      toolAccessFailure === "verification_failed" &&
      !tokenAccessRequestInFlightRef.current &&
      now - lastTokenAccessAttemptAtRef.current >= 15_000
    ) {
      // A user action may retry a transient outage, but repeated taps cannot flood billing.
      lastTokenAccessAttemptAtRef.current = now;
      setAccessAttemptNonce((value) => value + 1);
    }
    showAccessNotice(accessBlockedMessage());
  };

  const enableAdsterraFallback = useCallback(() => {
    if (!toolAdEligible || tokenOnlyGateEnabled || !adsterraQualified) return;
    if (!setAdsterraTokenFallback(true)) {
      showAccessNotice("Couldn't save your choice. Try again.");
      return;
    }
    setAdsterraFallbackEnabled(true);
    setForceAdsterraFallback(true);
    setAdsterraLoadFailed(false);
    setAdsterraPlacementLoaded(false);
    setToolAccessUnlocked(false);
    setToolAccessMode(null);
    setAdPlacementRetryNonce((value) => value + 1);
  }, [toolAdEligible, tokenOnlyGateEnabled, adsterraQualified, showAccessNotice]);

  const enableAdsForAccess = useCallback(() => {
    if (!toolAdEligible || tokenOnlyGateEnabled || !adsterraQualified) return;
    if (accessUser && !setAdsterraTokenFallback(true)) {
      showAccessNotice("Couldn't save your choice. Try again.");
      return;
    }
    if (!setAdsterraConsent("granted")) {
      showAccessNotice("Couldn't save your choice. Try again.");
      return;
    }
    if (accessUser) setAdsterraFallbackEnabled(true);
    setAdsterraConsentState("granted");
    setForceAdsterraFallback(Boolean(accessUser && tokenAccessAvailable));
    setAdsterraLoadFailed(false);
    setAdsterraPlacementLoaded(false);
    setToolAccessUnlocked(false);
    setToolAccessMode(null);
    setAccessFeedback(null);
    setAdPlacementRetryNonce((value) => value + 1);
  }, [toolAdEligible, tokenOnlyGateEnabled, adsterraQualified, accessUser, tokenAccessAvailable, showAccessNotice]);

  const retryAdsterraPlacement = useCallback(() => {
    if (!adsterraQualified || adsterraConsent !== "granted" || !applicationOnline) return;
    setAdsterraLoadFailed(false);
    setAdsterraPlacementLoaded(false);
    setToolAccessUnlocked(false);
    setToolAccessMode(null);
    setAdPlacementRetryNonce((value) => value + 1);
  }, [adsterraQualified, adsterraConsent, applicationOnline]);

  const retryTokenAccess = useCallback(() => {
    setToolAccessFailure(null);
    setAccessAttemptNonce((value) => value + 1);
    clearAccessNotice();
  }, [clearAccessNotice]);

  const tokenAccessRequest = useCallback(async () => {
    if (!accessUser) return { ok: false as const, message: "Sign in before using enV tokens.", errorCode: "AUTH_REQUIRED" };
    if (tokenReservationRef.current) {
      return { ok: false as const, message: "Your previous token session is still being reconciled. Reload this tool before starting another paid session.", errorCode: "RESERVATION_PENDING" };
    }
    if (tokenAccessRequestInFlightRef.current) {
      return { ok: false as const, message: "An enV access check is already in progress.", errorCode: "REQUEST_IN_PROGRESS" };
    }

    tokenAccessRequestInFlightRef.current = true;
    lastTokenAccessAttemptAtRef.current = Date.now();
    try {
      const sessionId = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (character) => {
            const random = Math.floor(Math.random() * 16);
            return (character === "x" ? random : (random & 0x3) | 0x8).toString(16);
          });
      const response = await fetch("/api/billing/tool-access", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "reserve", toolId: tool.id, sessionId }),
      });
      const payload = await response.json().catch(() => null) as {
        ok?: boolean;
        data?: { reservationId?: string; reservedTokens?: number; unitLabel?: string };
        error?: string;
        message?: string;
      } | null;
      if (!response.ok || payload?.ok !== true || !payload.data?.reservationId) {
        return {
          ok: false as const,
          message: payload?.message ?? "Wallet access could not be approved.",
          errorCode: payload?.error,
        };
      }
      tokenReservationRef.current = payload.data.reservationId;
      tokenReservationFinalizedRef.current = false;
      return {
        ok: true as const,
        reservationId: payload.data.reservationId,
        reservedTokens: payload.data.reservedTokens ?? 0,
        unitLabel: payload.data.unitLabel ?? "run",
      };
    } finally {
      tokenAccessRequestInFlightRef.current = false;
    }
  }, [accessUser, tool.id]);

  const finalizeTokenReservation = useCallback(async (outcome: ToolExecutionOutcome) => {
    const reservationId = tokenReservationRef.current;
    if (!reservationId || tokenReservationFinalizedRef.current) return;
    tokenReservationFinalizedRef.current = true;
    const action = outcome === "success" ? "settle" : "release";
    try {
      const response = await fetch("/api/billing/tool-access", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, toolId: tool.id, reservationId }),
      });
      if (response.ok) {
        tokenReservationRef.current = null;
        tokenReservationFinalizedRef.current = false;
        // Re-arm the next explicit paid run after this reservation is settled/released.
        setAccessAttemptNonce((value) => value + 1);
      } else {
        // Fail closed: don't allow a second paid run while settlement is unresolved.
        tokenReservationFinalizedRef.current = false;
      }
      if (reservationId) {
        setToolAccessUnlocked(false);
        setToolAccessMode(null);
      }
    } catch {
      // Keep the reservation attached until pagehide can attempt a release.
      tokenReservationFinalizedRef.current = false;
      if (reservationId) {
        setToolAccessUnlocked(false);
        setToolAccessMode(null);
      }
    }
  }, [tool.id]);

  const grantToolAccess = useCallback((mode: "ads" | "tokens", reservationId?: string) => {
    if (mode === "tokens" && reservationId && tokenReservationRef.current !== reservationId) {
      tokenReservationRef.current = reservationId;
      tokenReservationFinalizedRef.current = false;
    }
    setToolAccessFailure(null);
    clearAccessNotice();
    setToolAccessMode(mode);
    setToolAccessUnlocked(true);
  }, [clearAccessNotice]);

  const releasePendingTokenAccess = useCallback((reservationId: string) => {
    void fetch("/api/billing/tool-access", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "release", toolId: tool.id, reservationId }),
    }).then((response) => {
      if (response.ok && tokenReservationRef.current === reservationId) {
        tokenReservationRef.current = null;
        tokenReservationFinalizedRef.current = false;
      }
    }).catch(() => undefined);
  }, [tool.id]);

  const toggleFavorite = usePrefs((s) => s.toggleFavorite);
  const favorites = usePrefs((s) => s.favorites);
  const prefsHydrated = usePrefs((s) => s.hydrated);
  const recordRecent = usePrefs((s) => s.recordRecent);
  const storageError = usePrefs((s) => s.storageError);
  const saved = favorites.includes(tool.id);
  const toolInterfaceRef = useRef<HTMLDivElement | null>(null);
  const toolStartedRef = useRef(false);
  const toolFinishedRef = useRef(false);
  const toolAbandonmentRecordedRef = useRef(false);
  const toolStartedAtRef = useRef<number | null>(null);
  const toolViewedAtRef = useRef(Date.now());
  const executionStartedAtRef = useRef<number | null>(null);
  const executionFinishedRef = useRef(false);
  const lastExecutionStartAtRef = useRef(0);

  const startToolExecution = (entryPoint: string) => {
    const startedAt = Date.now();
    // A submit button emits both click and submit events. Count that as one run.
    if (entryPoint === "form_submit" && startedAt - lastExecutionStartAtRef.current < 1000) return;
    lastExecutionStartAtRef.current = startedAt;
    executionStartedAtRef.current = startedAt;
    executionFinishedRef.current = false;
    toolStartedRef.current = true;
    toolFinishedRef.current = false;
    toolAbandonmentRecordedRef.current = false;
    toolStartedAtRef.current = startedAt;
    if (toolInterfaceRef.current) toolInterfaceRef.current.dataset.envToolStartedAt = String(startedAt);
    recordAnalyticsEvent({
      name: "tool_started",
      toolId: tool.id,
      outcome: "unknown",
      durationMs: Math.min(3600000, Math.max(0, startedAt - toolViewedAtRef.current)),
      properties: { entry_point: entryPoint },
    });
  };

  const executionTelemetry = useMemo<ToolExecutionTelemetry>(() => ({
    finish: (outcome: ToolExecutionOutcome, errorCode?: string) => {
      const startedAt = executionStartedAtRef.current;
      if (startedAt === null || executionFinishedRef.current) return;
      executionFinishedRef.current = true;
      recordToolExecutionResult(tool.id, outcome, Date.now() - startedAt, "shared_result", errorCode);
      void finalizeTokenReservation(outcome);
    },
  }), [tool.id, finalizeTokenReservation]);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isCssFullscreen, setIsCssFullscreen] = useState(false);
  const isMusicSandbox = ["song-metadata-analyzer", "audio-analyze-studio"].includes(tool.id);



  useEffect(() => {
    if (isFullscreen && isMusicSandbox) window.dispatchEvent(new Event("env-music-sandbox-fullscreen"));
  }, [isFullscreen, isMusicSandbox]);

  useEffect(() => {
    if (!isFullscreen || !isMusicSandbox) return;
    // A desktop/tablet preference can widen a phone's viewport meta tag. Restore
    // the real device viewport for this tool while leaving the preference alone.
    const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (viewport) viewport.content = "width=device-width, initial-scale=1, viewport-fit=cover";
    return () => applyViewMode(usePrefs.getState().viewMode);
  }, [isFullscreen, isMusicSandbox]);

  useEffect(() => {
    recordRecent(tool.id);
    setVisibleRelatedCount(6);
    toolStartedRef.current = false;
    toolFinishedRef.current = false;
    toolAbandonmentRecordedRef.current = false;
    toolStartedAtRef.current = null;
    executionStartedAtRef.current = null;
    executionFinishedRef.current = false;
    lastExecutionStartAtRef.current = 0;
    toolViewedAtRef.current = Date.now();
    setToolAccessUnlocked(false);
    setToolAccessMode(null);
    setToolAccessFailure(null);
    clearAccessNotice();
    setAdsterraPlacementLoaded(false);
    setAdsterraLoadFailed(false);
    setForceAdsterraFallback(false);
    tokenReservationRef.current = null;
    tokenReservationFinalizedRef.current = false;
  }, [tool.id, recordRecent, clearAccessNotice]);

  useEffect(() => {
    const releaseUnusedReservation = () => {
      const reservationId = tokenReservationRef.current;
      if (!reservationId || tokenReservationFinalizedRef.current) return;
      tokenReservationFinalizedRef.current = true;
      tokenReservationRef.current = null;
      void fetch("/api/billing/tool-access", {
        method: "POST",
        credentials: "same-origin",
        keepalive: true,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "release", toolId: tool.id, reservationId }),
      }).catch(() => undefined);
    };
    window.addEventListener("pagehide", releaseUnusedReservation);
    return () => {
      window.removeEventListener("pagehide", releaseUnusedReservation);
      releaseUnusedReservation();
    };
  }, [tool.id]);

  useEffect(() => {
    const onExecutionResult = (event: Event) => {
      const detail = (event as CustomEvent<{ toolId?: string; outcome?: string }>).detail;
      if (detail?.toolId === tool.id && ["success", "failure", "cancelled"].includes(detail.outcome ?? "")) {
        toolFinishedRef.current = true;
        executionFinishedRef.current = true;
        void finalizeTokenReservation(detail.outcome as ToolExecutionOutcome);
      }
    };
    const reportAbandoned = () => {
      if (!toolStartedRef.current || toolFinishedRef.current || toolAbandonmentRecordedRef.current) return;
      toolAbandonmentRecordedRef.current = true;
      const startedAt = toolStartedAtRef.current ?? toolViewedAtRef.current;
      recordAnalyticsEvent({
        name: "tool_abandoned",
        toolId: tool.id,
        outcome: "abandoned",
        durationMs: Math.min(3600000, Math.max(0, Date.now() - startedAt)),
        properties: { stage: "exit_without_recorded_result" },
      });
    };
    window.addEventListener("env-tool-execution-result", onExecutionResult);
    window.addEventListener("pagehide", reportAbandoned);
    return () => {
      reportAbandoned();
      window.removeEventListener("env-tool-execution-result", onExecutionResult);
      window.removeEventListener("pagehide", reportAbandoned);
    };
  }, [tool.id]);

  useEffect(() => {
    const syncFullscreen = () => {
      setIsFullscreen(isCssFullscreen || document.fullscreenElement === toolInterfaceRef.current);
    };
    const closeFallbackOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && isCssFullscreen) {
        setIsCssFullscreen(false);
        setIsFullscreen(false);
      }
    };
    const previousOverflow = document.body.style.overflow;
    if (isCssFullscreen || isFullscreen) document.body.style.overflow = "hidden";
    document.addEventListener("fullscreenchange", syncFullscreen);
    window.addEventListener("keydown", closeFallbackOnEscape);
    return () => {
      document.removeEventListener("fullscreenchange", syncFullscreen);
      window.removeEventListener("keydown", closeFallbackOnEscape);
      document.body.style.overflow = previousOverflow;
    };
  }, [isCssFullscreen, isFullscreen]);

  async function toggleFullscreen() {
    const surface = toolInterfaceRef.current;
    if (!surface) return;

    if (isCssFullscreen) {
      setIsCssFullscreen(false);
      setIsFullscreen(false);
      return;
    }

    try {
      if (document.fullscreenElement === surface) {
        await document.exitFullscreen();
        return;
      }
      if (!surface.requestFullscreen) {
        setIsCssFullscreen(true);
        setIsFullscreen(true);
        return;
      }
      await surface.requestFullscreen();
    } catch {
      // Keep the feature usable in mobile browsers that reject the Fullscreen API.
      setIsCssFullscreen(true);
      setIsFullscreen(true);
    }
  }

  const cat = CATEGORY_MAP[tool.category];
  const accessPrompt = (() => {
    const base = {
      loading: false,
      showSignup: false,
      showLogin: false,
      showWallet: false,
      showEnableAds: false,
      showRetryAds: false,
      showRetryTokens: false,
    };

    if (!applicationOnline) {
      return { ...base, title: "Connection needed", message: "enV can't be reached right now. Check your connection or retry." };
    }
    if (accessAuthPending) {
      return { ...base, loading: true, title: "Checking access", message: "Please wait." };
    }

    if (!accessUser) {
      if (!toolAdEligible || !adsterraQualified) {
        if (tokenAccessAvailable) {
          return {
            ...base,
            showSignup: true,
            showLogin: true,
            title: "Guest access isn't available",
            message: "Sign in or create an account to continue.",
          };
        }
        return { ...base, title: "Tool unavailable", message: "This tool isn't available right now." };
      }
      if (adsterraConsent !== "granted") {
        return {
          ...base,
          showSignup: true,
          showLogin: true,
          showEnableAds: true,
          title: "Ads are off",
          message: "Enable ads to continue as a guest, or sign in.",
        };
      }
      if (adsterraLoadFailed || !adsterraPlacementLoaded) {
        return {
          ...base,
          loading: !adsterraLoadFailed,
          showSignup: true,
          showLogin: true,
          showRetryAds: adsterraLoadFailed,
          title: adsterraLoadFailed ? "Ads couldn't load" : "Checking access",
          message: adsterraLoadFailed
            ? "Allow ads in your browser and retry, or sign in."
            : "Please wait.",
        };
      }
      return { ...base, loading: true, title: "Checking access", message: "Please wait." };
    }

    if (tokenOnlyGateEnabled) {
      if (!tokenAccessAvailable) {
        return { ...base, title: "Tool unavailable", message: "This tool isn't available right now." };
      }
      if (toolAccessFailure === "insufficient_tokens") {
        return { ...base, showWallet: true, title: "Not enough tokens", message: "Add tokens to continue." };
      }
      if (toolAccessFailure === "verification_failed") {
        return { ...base, showRetryTokens: true, title: "We couldn't verify access", message: "Try again to continue." };
      }
      return { ...base, loading: true, title: "Checking access", message: "Please wait." };
    }

    if (tokenAccessAvailable && toolAccessFailure === "verification_failed") {
      // When ads are a qualified route, verification failures (billing
      // temporarily inactive, price pending, transient errors) must offer
      // the working ad-supported path instead of a retry-only dead end.
      if (adsterraQualified && (!adsterraFallbackEnabled || adsterraConsent !== "granted")) {
        return {
          ...base,
          showRetryTokens: true,
          showWallet: true,
          showEnableAds: true,
          title: "We couldn't verify access",
          message: "Retry, add tokens, or enable ads to continue.",
        };
      }
      if (adsterraQualified && adsterraLoadFailed) {
        return {
          ...base,
          showRetryTokens: true,
          showWallet: true,
          showRetryAds: true,
          title: "We couldn't verify access",
          message: "Retry, add tokens, allow ads in your browser, or retry ads to continue.",
        };
      }
      return {
        ...base,
        showRetryTokens: true,
        showWallet: true,
        showEnableAds: adsterraQualified,
        title: "We couldn't verify access",
        message: adsterraQualified
          ? "Retry, add tokens, or enable ads to continue."
          : "Try again to continue.",
      };
    }

    if (tokenAccessAvailable && toolAccessFailure === "insufficient_tokens") {
      if (!adsterraQualified) {
        return { ...base, showWallet: true, title: "Not enough tokens", message: "Add tokens to continue." };
      }
      if (!adsterraFallbackEnabled || adsterraConsent !== "granted") {
        return {
          ...base,
          showWallet: true,
          showEnableAds: true,
          title: "Not enough tokens",
          message: "Add tokens or enable ads to continue.",
        };
      }
      if (adsterraLoadFailed) {
        return {
          ...base,
          showWallet: true,
          showRetryAds: true,
          title: "Ads couldn't load",
          message: "Allow ads in your browser and retry, or add tokens.",
        };
      }
      return { ...base, loading: true, showWallet: true, title: "Checking access", message: "Please wait." };
    }

    if (tokenAccessAvailable) {
      return { ...base, loading: true, title: "Checking access", message: "Please wait." };
    }

    if (!adsterraQualified) {
      return { ...base, title: "Tool unavailable", message: "This tool isn't available right now." };
    }
    if (!adsterraFallbackEnabled || adsterraConsent !== "granted") {
      return {
        ...base,
        showEnableAds: true,
        title: "Ads are off",
        message: "Enable ads to continue.",
      };
    }
    if (adsterraLoadFailed) {
      return {
        ...base,
        showRetryAds: true,
        title: "Ads couldn't load",
        message: "Allow ads in your browser and retry.",
      };
    }
    return { ...base, loading: true, title: "Checking access", message: "Please wait." };
  })();

  const retryAccessConnection = useCallback(() => {
    void applicationOnlineSyncRef.current?.refresh();
  }, []);

  const showAccessGateDialog = toolAccessGateRequired &&
    !toolAccessCurrentlyUnlocked &&
    !accessPrompt.loading;

  const toolContent = isMusicSandbox ? (
    <>
      {isFullscreen ? <div className="env-tool-fullscreen__toolbar">
        <button type="button" onClick={() => void toggleFullscreen()} className="env-tool-fullscreen__exit rounded-md border border-border bg-surface text-fg shadow-sm hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" aria-label={`Exit full screen for ${tool.name}`} title="Exit full screen"><Minimize2 className="size-4" aria-hidden="true" /></button>
      </div> : null}
      <div className={isFullscreen ? "env-tool-fullscreen__content" : undefined}>{children}</div>
    </>
  ) : isFullscreen ? (
    <>
      <div className="env-tool-fullscreen__toolbar">
        <button
          type="button"
          onClick={() => void toggleFullscreen()}
          className="env-tool-fullscreen__exit rounded-md border border-border bg-surface text-fg shadow-sm hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          aria-label={`Exit full screen for ${tool.name}`}
          title="Exit full screen"
        >
          <Minimize2 className="size-4" aria-hidden="true" />
        </button>
      </div>
      <div className="env-tool-fullscreen__content">{children}</div>
    </>
  ) : children;

  return (
    <article className={minimal ? "env-tool-shell-minimal" : tool.category === "creators" ? "env-device-tool-page" : "mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-10" + (isMusicSandbox ? " env-music-sandbox-shell" : "")}>
      {tool.category !== "creators" ? (
      <nav className="flex flex-wrap items-center gap-2 text-xs text-muted" aria-label="Breadcrumb">
        <Link to="/" className="hover:text-fg">
          Home
        </Link>
        <span aria-hidden="true">/</span>
        <Link to="/tools" search={{ q: "" }} className="hover:text-fg">
          Tools
        </Link>
        <span aria-hidden="true">/</span>
        <Link to="/tools/$category" params={{ category: tool.category }} className="hover:text-fg">
          {cat?.name ?? tool.category}
        </Link>
        <span aria-hidden="true">/</span>
        <span className="text-fg">{tool.name}</span>
      </nav>
      ) : null}


      <header className={tool.category === "creators" ? "env-device-tool-header" : "mt-6 grid grid-cols-[auto_minmax(0,1fr)_auto] grid-rows-[auto_auto] items-start gap-x-3 gap-y-2 sm:flex sm:justify-between sm:gap-3"}>
        {tool.category === "creators" ? <Link to="/tools/$category" params={{ category: "creators" }} className="env-device-tool-back" aria-label="Back to Creator and Music tools" title="Back"><ArrowLeft aria-hidden="true" /></Link> : null}
        <ToolAppIcon tool={tool} className="row-span-2 size-11 sm:row-span-1" />
        <div className="col-start-2 row-start-1 min-w-0 sm:flex sm:min-w-0 sm:flex-1 sm:gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{tool.name}</h1>
              <button
                type="button"
                onClick={() => void toggleFullscreen()}
                disabled={isMusicSandbox && !prefsHydrated}
                className="inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-border text-muted transition-colors hover:bg-surface-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                aria-label={isFullscreen ? `Exit full screen for ${tool.name}` : `View ${tool.name} in full screen`}
                title={isFullscreen ? "Exit full screen" : "View tool in full screen"}
              >
                {isFullscreen ? <Minimize2 className="size-4" aria-hidden="true" /> : <Maximize2 className="size-4" aria-hidden="true" />}
              </button>
              {tool.status === "planned" ? <ComingSoonBadge /> : null}
            </div>
            {tool.category !== "creators" ? <p className="mt-1 hidden max-w-2xl text-sm text-muted sm:block">{discoveryDescription}</p> : null}
          </div>
        </div>
        {!isFullscreen ? <Button
          type="button"
          variant={saved ? "default" : "outline"}
          className="col-start-3 row-start-1 shrink-0"
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            toggleFavorite(tool.id);
          }}
          aria-pressed={saved}
          aria-label={saved ? `Remove ${tool.name} from saved tools` : `Save ${tool.name}`}
        >
          <Heart className="size-4" fill={saved ? "currentColor" : "none"} />
          {saved ? "Saved" : "Save"}
        </Button> : null}
        {tool.category !== "creators" ? <p className="col-start-2 col-span-2 row-start-2 text-sm leading-6 text-muted sm:hidden">{discoveryDescription}</p> : null}
      </header>

      {adsterraAdsEnabled && !isFullscreen ? (
        <AdsterraResponsiveBanner key={tool.id + "-responsive-" + adPlacementRetryNonce} />
      ) : null}

      {storageError ? <p className="mt-3 text-sm text-danger" role="status">{storageError}</p> : null}

      {note && tool.category !== "creators" ? <p className="mt-3 text-sm text-muted">{note}</p> : null}
      <section
        ref={toolInterfaceRef}
        data-env-tool-id={tool.id}
        data-env-ad-eligible={adsterraAdsEnabled ? "true" : undefined}
        className={minimal
          ? "env-tool-interface env-world-lab-access-shell relative isolate"
          : isFullscreen
            ? "env-tool-interface env-tool-fullscreen relative isolate"
            : tool.category === "creators" ? "env-device-tool-interface relative isolate"
          : ["song-metadata-analyzer", "audio-analyze-studio"].includes(tool.id) ? "env-tool-interface relative isolate mt-6" : "env-tool-interface relative isolate mt-6 rounded-2xl bg-surface p-4 shadow-[var(--shadow-border)] sm:p-6"}
        role={isFullscreen ? "dialog" : undefined}
        aria-modal={isFullscreen || undefined}
        aria-label={isFullscreen ? `${tool.name} working interface` : undefined}
        onClickCapture={(event) => {
          const target = event.target;
          if (!(target instanceof Element) || target.closest(".env-tool-fullscreen__toolbar")) return;
          const action = target.closest("button,a,[role=button]");
          if (!action || (action instanceof HTMLButtonElement && action.disabled)) return;
          const label = [action.getAttribute("aria-label"), action.getAttribute("title"), action.textContent].filter(Boolean).join(" ");
          const operationOverride = action.getAttribute("data-env-tool-operation");
          if (operationOverride === "true" || (operationOverride !== "false" && isToolExecutionActionLabel(label))) {
            if (
              toolAccessGateRequired &&
              (!toolAccessCurrentlyUnlocked ||
                (toolAccessMode === "ads" && (!adsterraPlacementLoaded || !hasVisibleAdsterraPlacement(document))))
            ) {
              if (toolAccessMode === "ads") revokeAdsIfHiddenLongEnough();
              blockToolAction(event);
              return;
            }
            startToolExecution("action_button");
            openSmartlinkForOutputAction();
          }
        }}
        onSubmitCapture={(event) => {
          if (
            toolAccessGateRequired &&
            (!toolAccessCurrentlyUnlocked ||
              (toolAccessMode === "ads" && (!adsterraPlacementLoaded || !hasVisibleAdsterraPlacement(document))))
          ) {
            if (toolAccessMode === "ads") revokeAdsIfHiddenLongEnough();
            blockToolAction(event);
            return;
          }
          startToolExecution("form_submit");
          openSmartlinkForOutputAction();
        }}
        onChangeCapture={(event) => {
          const target = event.target;
          if (target instanceof HTMLInputElement && target.type === "file") {
            if (
              toolAccessGateRequired &&
              (!toolAccessCurrentlyUnlocked ||
                (toolAccessMode === "ads" && (!adsterraPlacementLoaded || !hasVisibleAdsterraPlacement(document))))
            ) {
              if (toolAccessMode === "ads") revokeAdsIfHiddenLongEnough();
              blockToolAction(event);
              return;
            }
            startToolExecution("file_input");
          }
        }}
        onDropCapture={(event) => {
          if (
            toolAccessGateRequired &&
            (!toolAccessCurrentlyUnlocked ||
              (toolAccessMode === "ads" && (!adsterraPlacementLoaded || !hasVisibleAdsterraPlacement(document))))
          ) {
            if (toolAccessMode === "ads") revokeAdsIfHiddenLongEnough();
            blockToolAction(event);
            return;
          }
          startToolExecution("file_drop");
        }}
      >
        {adsterraAdsEnabled && isFullscreen ? (
          <div className="fixed inset-x-0 bottom-0 z-[1001] bg-surface/95">
            <AdsterraResponsiveBanner key={tool.id + "-responsive-" + adPlacementRetryNonce} />
          </div>
        ) : null}
        {toolAccessGateRequired ? (
          <ToolAccessGate
            toolId={tool.id}
            tokenOnlyAccess={tokenOnlyGateEnabled}
            user={accessUser}
            authPending={accessAuthPending}
            online={applicationOnline}
            tokenAccessAvailable={tokenAccessAvailable}
            autoUseTokens={Boolean(accessUser && tokenAccessAvailable && applicationOnline)}
            allowAdFallback={!accessUser || adsterraFallbackEnabled}
            accessUnlocked={toolAccessCurrentlyUnlocked}
            accessAttemptNonce={accessAttemptNonce}
            onTokenFallbackToAds={enableAdsterraFallback}
            onUseTokens={tokenAccessRequest}
            onReleaseTokenAccess={releasePendingTokenAccess}
            onAccessFailure={updateToolAccessFailure}
            onUnlocked={grantToolAccess}
          />
        ) : null}
        <ToolExecutionTelemetryContext.Provider value={executionTelemetry}>
          {toolContent}
        </ToolExecutionTelemetryContext.Provider>

        {!minimal && !isFullscreen && tool.category !== "creators" ? <ToolCommunityPanel toolId={tool.id} discussionHref={"/community" + toolPath(tool)} initialFeed={initialCommunityFeed} /> : null}

      {showAccessGateDialog ? (
        <div
          className="absolute inset-0 z-[10000] flex items-center justify-center overflow-y-auto rounded-[inherit] bg-black/65 p-4"
          data-env-access-state={toolAccessFailure ? "needs-attention" : "action-required"}
        >
          <section
            className="w-full max-w-md rounded-2xl border border-border bg-surface p-5 text-fg shadow-2xl sm:p-6"
            role="dialog"
            aria-modal="true"
            aria-label="Tool access required"
            aria-labelledby="env-tool-access-title"
          >
            <h2 id="env-tool-access-title" className="text-lg font-semibold">
              {accessPrompt.title}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted" role={accessFeedback ? "alert" : undefined}>
              {accessFeedback ?? accessPrompt.message}
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-2">
              {!applicationOnline ? (
                <Button type="button" size="sm" onClick={retryAccessConnection}>
                  Retry
                </Button>
              ) : null}
              {accessPrompt.showEnableAds ? (
                <Button type="button" size="sm" variant="default" onClick={enableAdsForAccess}>
                  Enable ads
                </Button>
              ) : null}
              {accessPrompt.showWallet ? (
                <Button asChild size="sm" variant={accessPrompt.showEnableAds ? "outline" : "default"}>
                  <Link to="/wallet">Add tokens</Link>
                </Button>
              ) : null}
              {accessPrompt.showSignup ? (
                <Button asChild size="sm" variant={accessPrompt.showEnableAds ? "outline" : "default"}>
                  <Link to="/signup">Sign up</Link>
                </Button>
              ) : null}
              {accessPrompt.showLogin ? (
                <Button asChild size="sm" variant="outline">
                  <Link to="/login">Sign in</Link>
                </Button>
              ) : null}
              {accessPrompt.showRetryAds || accessPrompt.showRetryTokens ? (
                <Button type="button" size="sm" variant="outline" onClick={accessPrompt.showRetryAds ? retryAdsterraPlacement : retryTokenAccess}>
                  Retry
                </Button>
              ) : null}
            </div>

          </section>
        </div>
      ) : null}

      </section>

      {!isFullscreen && adsterraAdsEnabled ? (
        <>
          <AdsterraBanner key={`${tool.id}-300x250-${adPlacementRetryNonce}`} format="300x250" />
          <AdsterraNativeBanner key={tool.id + "-native-" + adPlacementRetryNonce} />
        </>
      ) : null}

      {tool.category !== "creators" ? (
        <>
      {(!toolAccessGateRequired || toolAccessCurrentlyUnlocked) ? <AiAssistPanel toolId={tool.id} /> : null}

      <section className="mt-10" aria-labelledby="tool-guide-heading">
        <h2 id="tool-guide-heading" className="text-lg font-semibold">What this tool does</h2>
        <p className="mt-3 text-sm leading-6 text-muted">{discoveryDescription}</p>
        <a
          href={toolDocumentationPath(tool)}
          className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-accent underline underline-offset-4"
        >
          <BookOpen className="size-4" aria-hidden="true" />
          Read the full guide
        </a>
      </section>


      {related.length > 0 ? (
        <section className="mt-10">
          <h2 className="text-lg font-semibold text-accent">Related tools</h2>
          {tool.category === "accessibility" ? <p className="mt-2 max-w-3xl text-sm text-muted">These tools have different jobs: checkers flag snippet issues, generators create starting output, helpers guide fixes, previews show examples, and simulators walk through user scenarios.</p> : null}
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {related.slice(0, visibleRelatedCount).map((r) => (
              <li key={r.id}>
                {isToolUnderProduction(r) ? (
                  <button
                    type="button"
                    onClick={() => setProductionTool(r)}
                    aria-haspopup="dialog"
                    className="group flex min-h-24 w-full flex-col rounded-lg bg-surface px-4 py-3 text-left text-sm shadow-[var(--shadow-border)] hover:text-accent"
                  >
                    <span className="flex items-center gap-2 font-medium"><ToolAppIcon tool={r} className="size-8" /><span>{r.name}</span></span>
                    {tool.category !== "celebrations" ? <span className="mt-1 block text-xs text-muted">{r.description}</span> : null}
                    <span className="mt-2 text-[10px] font-semibold uppercase tracking-wide text-subtle">Under production</span>
                    <ArrowRight className="mt-auto ml-auto size-4" aria-hidden="true" />
                  </button>
                ) : (
                  <Link
                    to={toolPath(r)}
                    className="group flex min-h-24 flex-col rounded-lg bg-surface px-4 py-3 text-sm shadow-[var(--shadow-border)] hover:text-accent"
                  >
                    <span className="flex items-center gap-2 font-medium"><ToolAppIcon tool={r} className="size-8" /><span>{r.name}</span></span>
                    {tool.category !== "celebrations" ? <span className="mt-1 block text-xs text-muted">{r.description}</span> : null}
                    <ArrowRight className="mt-auto ml-auto size-4" aria-hidden="true" />
                  </Link>
                )}
              </li>
            ))}
          </ul>
          {related.length > visibleRelatedCount ? (
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm font-medium text-accent hover:bg-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                onClick={() => setVisibleRelatedCount((count) => Math.min(count + 6, related.length))}
                aria-label="See more related tools"
              >
                See more
                <ChevronDown className="size-4" aria-hidden="true" />
              </button>
            </div>
          ) : null}
        </section>
      ) : null}
        </>
      ) : null}
      <UnderProductionDialog
        open={productionTool !== null}
        toolName={productionTool?.name ?? "This tool"}
        onClose={() => setProductionTool(null)}
      />
    </article>
  );
}
