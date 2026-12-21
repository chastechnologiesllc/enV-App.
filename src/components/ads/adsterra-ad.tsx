import { useEffect, useRef, useState } from "react";
import { isApplicationOnline } from "@/lib/ads/policy";
import { waitForVisibleAdsterraFrame } from "@/lib/ads/placement-access";
import {
  ADSTERRA_BANNER_UNITS,
  ADSTERRA_NATIVE_BANNER,
  ADSTERRA_SMARTLINK_URL,
  canRequestAdsterraAds,
  getAdsterraConsent,
  isAdsterraEnabled,
  type AdsterraBannerFormat,
} from "@/lib/ads/adsterra";

type AtOptions = {
  key: string;
  format: "iframe";
  height: number;
  width: number;
  params: Record<string, never>;
};

declare global {
  interface Window {
    atOptions?: AtOptions;
  }
}

let bannerScriptQueue: Promise<void> = Promise.resolve();

function useAdsterraReady(): boolean {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    let requestVersion = 0;
    const refresh = async () => {
      const version = ++requestVersion;
      if (!isAdsterraEnabled() || getAdsterraConsent() !== "granted") {
        if (active && version === requestVersion) setReady(false);
        return;
      }
      const online = await isApplicationOnline();
      if (active && version === requestVersion) {
        setReady(canRequestAdsterraAds(isAdsterraEnabled(), getAdsterraConsent(), online));
      }
    };
    const onChange = () => { void refresh(); };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    void refresh();
    // Mobile browsers can resume a tab without firing an online event. Retry
    // same-origin reachability when the page returns and at a bounded interval.
    const retryHandle = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 15_000);
    window.addEventListener("online", onChange);
    window.addEventListener("offline", onChange);
    window.addEventListener("focus", onChange);
    window.addEventListener("env:adsterra-consent-changed", onChange);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      active = false;
      requestVersion += 1;
      window.clearInterval(retryHandle);
      window.removeEventListener("online", onChange);
      window.removeEventListener("offline", onChange);
      window.removeEventListener("focus", onChange);
      window.removeEventListener("env:adsterra-consent-changed", onChange);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  return ready;
}

/**
 * Open the publisher Smartlink directly from a visitor's output-button click.
 * Call this synchronously inside that click handler so browser popup protection
 * sees a real user gesture. This is a sponsored click-through, not a reward.
 */
export function openAdsterraSmartlinkFromOutput(applicationOnline: boolean): void {
  if (typeof window === "undefined" ||
      !canRequestAdsterraAds(isAdsterraEnabled(), getAdsterraConsent(), applicationOnline)) {
    return;
  }
  window.open(ADSTERRA_SMARTLINK_URL, "_blank", "noopener,noreferrer");
}

function appendBannerScript(
  slot: HTMLDivElement,
  unit: (typeof ADSTERRA_BANNER_UNITS)[AdsterraBannerFormat],
): Promise<void> {
  const request = () => new Promise<void>((resolve, reject) => {
    if (!slot.isConnected) {
      resolve();
      return;
    }
    window.atOptions = {
      key: unit.key,
      format: "iframe",
      height: unit.height,
      width: unit.width,
      params: {},
    };
    const script = document.createElement("script");
    script.async = true;
    script.setAttribute("data-cfasync", "false");
    script.dataset.envAdsterraPlacement = unit.placementId;
    script.src = unit.src;
    const loadTimeout = window.setTimeout(() => {
      script.remove();
      reject(new Error("Adsterra banner request timed out."));
    }, 15_000);
    script.addEventListener("load", () => {
      window.clearTimeout(loadTimeout);
      void waitForVisibleAdsterraFrame(slot, 5_000).then((visible) => {
        if (!slot.isConnected) {
          resolve();
          return;
        }
        if (!visible) {
          reject(new Error("Adsterra loaded a script but did not render a visible placement frame."));
          return;
        }
        script.dataset.envAdsterraLoaded = "true";
        window.dispatchEvent(new CustomEvent("env:adsterra-placement-loaded", {
          detail: { placementId: unit.placementId },
        }));
        resolve();
      });
    }, { once: true });
    script.addEventListener("error", () => {
      window.clearTimeout(loadTimeout);
      reject(new Error("Adsterra banner could not be loaded."));
    }, { once: true });
    slot.appendChild(script);
  });

  const queued = bannerScriptQueue.catch(() => undefined).then(request);
  bannerScriptQueue = queued.then(() => undefined, () => undefined);
  return queued;
}

export function AdsterraBanner({ format }: { format: AdsterraBannerFormat }) {
  const ready = useAdsterraReady();
  const slotRef = useRef<HTMLDivElement | null>(null);
  const [failed, setFailed] = useState(false);
  const [retryAttempt, setRetryAttempt] = useState(0);
  const retryTimerRef = useRef<number | null>(null);
  const unit = ADSTERRA_BANNER_UNITS[format];

  useEffect(() => {
    if (!ready) {
      setFailed(false);
      setRetryAttempt(0);
      return;
    }
    const slot = slotRef.current;
    if (!slot || slot.dataset.envAdsterraRequested === "true") return;
    let active = true;
    let retryTriggered = false;
    const retryOnAvailability = () => {
      if (!active || retryTriggered || document.visibilityState !== "visible") return;
      retryTriggered = true;
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      setFailed(false);
      setRetryAttempt(retryAttempt + 1);
    };
    slot.dataset.envAdsterraRequested = "true";
    void appendBannerScript(slot, unit).catch(() => {
      if (!active) return;
      window.dispatchEvent(new CustomEvent("env:adsterra-placement-failed", {
        detail: { placementId: unit.placementId },
      }));
      slot.replaceChildren();
      delete slot.dataset.envAdsterraRequested;
      setFailed(true);
      if (retryAttempt < 3) {
        const delay = Math.min(30_000, 5_000 * (2 ** retryAttempt));
        window.addEventListener("online", retryOnAvailability);
        document.addEventListener("visibilitychange", retryOnAvailability);
        retryTimerRef.current = window.setTimeout(retryOnAvailability, delay);
      }
    });
    return () => {
      active = false;
      window.removeEventListener("online", retryOnAvailability);
      document.removeEventListener("visibilitychange", retryOnAvailability);
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, [ready, unit, retryAttempt]);

  if (!ready || failed) return null;

  return (
    <aside
      aria-label="Advertisement"
      data-adsterra-placement={unit.placementId}
      className="mx-auto my-6 w-full text-center"
    >
      <p className="mb-2 text-[10px] font-medium uppercase tracking-wide text-muted">Advertisement</p>
      <div
        ref={slotRef}
        className="mx-auto overflow-hidden"
        style={{ width: "100%", maxWidth: unit.width, minHeight: unit.height }}
      />
    </aside>
  );
}

export function AdsterraResponsiveBanner() {
  const [format, setFormat] = useState<AdsterraBannerFormat | null>(null);

  useEffect(() => {
    const media = window.matchMedia("(min-width: 768px)");
    const update = () => setFormat(media.matches ? "728x90" : "320x50");
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  return format ? <AdsterraBanner format={format} /> : null;
}

export function AdsterraNativeBanner() {
  const ready = useAdsterraReady();
  const [failed, setFailed] = useState(false);
  const [retryAttempt, setRetryAttempt] = useState(0);
  const retryTimerRef = useRef<number | null>(null);
  const scriptRef = useRef<HTMLScriptElement | null>(null);

  useEffect(() => {
    if (!ready) {
      setFailed(false);
      setRetryAttempt(0);
      return;
    }
    if (scriptRef.current) return;
    const container = document.getElementById(ADSTERRA_NATIVE_BANNER.containerId);
    if (!container || container.dataset.envAdsterraRequested === "true") return;
    let active = true;
    let retryTriggered = false;
    const retryOnAvailability = () => {
      if (!active || retryTriggered || document.visibilityState !== "visible") return;
      retryTriggered = true;
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      setFailed(false);
      setRetryAttempt(retryAttempt + 1);
    };
    let failureHandled = false;
    const script = document.createElement("script");
    script.async = true;
    script.setAttribute("data-cfasync", "false");
    script.dataset.envAdsterraPlacement = ADSTERRA_NATIVE_BANNER.placementId;
    script.src = ADSTERRA_NATIVE_BANNER.src;
    const fail = () => {
      if (!active || failureHandled) return;
      failureHandled = true;
      script.remove();
      if (scriptRef.current === script) scriptRef.current = null;
      container.replaceChildren();
      delete container.dataset.envAdsterraRequested;
      window.dispatchEvent(new CustomEvent("env:adsterra-placement-failed", {
        detail: { placementId: ADSTERRA_NATIVE_BANNER.placementId },
      }));
      setFailed(true);
      if (retryAttempt < 3) {
        const delay = Math.min(30_000, 5_000 * (2 ** retryAttempt));
        window.addEventListener("online", retryOnAvailability);
        document.addEventListener("visibilitychange", retryOnAvailability);
        retryTimerRef.current = window.setTimeout(retryOnAvailability, delay);
      }
    };
    const loadTimeout = window.setTimeout(fail, 15_000);
    script.addEventListener("load", () => {
      window.clearTimeout(loadTimeout);
      if (failureHandled) return;
      void waitForVisibleAdsterraFrame(container, 5_000).then((visible) => {
        if (!active || failureHandled) return;
        if (!visible) {
          fail();
          return;
        }
        failureHandled = true;
        script.dataset.envAdsterraLoaded = "true";
        window.dispatchEvent(new CustomEvent("env:adsterra-placement-loaded", {
          detail: { placementId: ADSTERRA_NATIVE_BANNER.placementId },
        }));
        setFailed(false);
      });
    }, { once: true });
    script.addEventListener("error", () => {
      window.clearTimeout(loadTimeout);
      fail();
    }, { once: true });
    container.insertAdjacentElement("beforebegin", script);
    scriptRef.current = script;
    return () => {
      active = false;
      window.removeEventListener("online", retryOnAvailability);
      document.removeEventListener("visibilitychange", retryOnAvailability);
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      script.remove();
      container.replaceChildren();
      delete container.dataset.envAdsterraRequested;
      if (scriptRef.current === script) scriptRef.current = null;
    };
  }, [ready, retryAttempt]);

  if (!ready || failed) return null;

  return (
    <aside
      aria-label="Advertisement"
      data-adsterra-placement={ADSTERRA_NATIVE_BANNER.placementId}
      className="my-8 w-full overflow-hidden text-center"
    >
      <p className="mb-2 text-[10px] font-medium uppercase tracking-wide text-muted">Advertisement</p>
      <div id={ADSTERRA_NATIVE_BANNER.containerId} className="mx-auto w-full max-w-3xl" />
    </aside>
  );
}


/**
 * Adsterra's Popunder is a site-level Web placement, not a rewarded ad.
 * Load it only after explicit advertising consent and same-origin reachability.
 * Consent revocation reloads the document to clear provider-installed listeners.
 */
