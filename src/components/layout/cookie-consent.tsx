import { useEffect, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { chooseAnalyticsConsent, getAnalyticsConsent } from "@/lib/analytics/client";
import {
  getAdsterraConsent,
  isAdsterraEnabled,
  setAdsterraConsent,
} from "@/lib/ads/adsterra";

const NOTICE_KEY = "env.cookie-preferences.seen.v3";
const OPEN_EVENT = "env:open-cookie-preferences";

function markNoticeSeen(): boolean {
  try {
    window.localStorage.setItem(NOTICE_KEY, "1");
    return window.localStorage.getItem(NOTICE_KEY) === "1";
  } catch {
    return false;
  }
}

export function CookieConsent() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const analyticsEnabled = import.meta.env.VITE_ANALYTICS_ENABLED === "true";
  const advertisingEnabled = isAdsterraEnabled();
  const [visible, setVisible] = useState(false);
  const [analyticsAllowed, setAnalyticsAllowed] = useState(false);
  const [advertisingAllowed, setAdvertisingAllowed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setAnalyticsAllowed(getAnalyticsConsent() === "granted");
    setAdvertisingAllowed(getAdsterraConsent() === "granted");

    // The controller is mounted in the root document, so apply the prompt
    // on whichever enV route a first-time visitor opens directly.
    try {
      setVisible(window.localStorage.getItem(NOTICE_KEY) !== "1");
    } catch {
      setVisible(true);
    }

    // The same preferences can always be reopened from the Privacy page.
    const reopen = () => {
      if (pathname !== "/privacy") return;
      setError("");
      setVisible(true);
    };
    window.addEventListener(OPEN_EVENT, reopen);
    return () => window.removeEventListener(OPEN_EVENT, reopen);
  }, [pathname]);

  async function savePreferences(
    nextAnalyticsAllowed: boolean | null,
    nextAdvertisingAllowed: boolean | null,
  ) {
    setSaving(true);
    setError("");

    const previousAdvertising = getAdsterraConsent();
    const failures: string[] = [];

    // Advertising consent is a visitor choice, independent of whether this
    // deployment currently serves ads. The feature flag still gates every
    // placement request; storing consent here must never activate the provider.
    if (nextAdvertisingAllowed !== null) {
      const desiredAdvertising = nextAdvertisingAllowed ? "granted" : "denied";
      const saved = setAdsterraConsent(desiredAdvertising);
      if (!saved || getAdsterraConsent() !== desiredAdvertising) {
        failures.push("Your advertising choice could not be saved in this browser. Check site storage and try again.");
      } else {
        setAdvertisingAllowed(nextAdvertisingAllowed);
      }
    }

    // Analytics has its own server-side consent record. Attempt it separately:
    // a disabled/unavailable analytics API must not prevent advertising consent
    // from being saved, and a successful advertising choice must be retained.
    if (nextAnalyticsAllowed !== null) {
      try {
        await chooseAnalyticsConsent(nextAnalyticsAllowed);
        setAnalyticsAllowed(nextAnalyticsAllowed);
      } catch (reason) {
        failures.push(
          reason instanceof Error
            ? reason.message
            : "Your analytics choice could not be saved. Please try again.",
        );
      }
    }

    if (failures.length > 0) {
      setError(failures.join(" "));
      setSaving(false);
      return;
    }

    // Browser storage restrictions must never block access to enV tools.
    markNoticeSeen();
    setVisible(false);

    // Reload after withdrawal so provider-installed scripts and listeners
    // from the previous advertising session cannot remain in this document.
    if (previousAdvertising === "granted" && nextAdvertisingAllowed === false) {
      window.location.reload();
    }
    setSaving(false);
  }
  if (!visible) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-3 z-[100] flex justify-center px-3 sm:bottom-5 sm:left-auto sm:right-5 sm:w-[min(94vw,34rem)] sm:px-0">
    <section
      role="dialog"
      aria-modal="false"
      aria-label="Cookie preferences"
      aria-labelledby="env-cookie-title"
      aria-describedby="env-cookie-description"
      className="pointer-events-auto max-h-[min(82dvh,42rem)] w-full max-w-2xl overflow-y-auto rounded-2xl border border-border bg-surface p-4 text-fg shadow-2xl sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <h2 id="env-cookie-title" className="text-base font-semibold tracking-tight text-fg">
            Cookie preferences
          </h2>
          <p id="env-cookie-description" className="mt-1 text-xs leading-5 text-muted">
            Essential storage is always active. Analytics and advertising are optional. Your choices are saved in this browser and can be changed later from the Privacy page.
          </p>
        </div>
        <a
          href="/privacy"
          className="shrink-0 text-xs font-medium text-muted underline underline-offset-4 hover:text-fg"
        >
          Privacy policy
        </a>
      </div>

      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <div className="rounded-xl border border-border bg-surface px-3 py-2.5">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-medium text-fg">Essential storage</span>
            <span className="shrink-0 text-[11px] font-semibold text-muted">Always active</span>
          </div>
          <p className="mt-1 text-xs leading-4 text-muted">Needed for secure sessions and saved settings.</p>
        </div>

        <div className="rounded-xl border border-border bg-surface px-3 py-2.5">
          <div className="flex items-center justify-between gap-3">
            {analyticsEnabled ? (
              <label htmlFor="env-analytics-toggle" className="flex min-w-0 items-center gap-2 text-sm font-medium text-fg">
                <input
                  id="env-analytics-toggle"
                  type="checkbox"
                  checked={analyticsAllowed}
                  disabled={saving}
                  onChange={(event) => setAnalyticsAllowed(event.target.checked)}
                  className="size-4 shrink-0 accent-[var(--color-accent)]"
                />
                Optional analytics
              </label>
            ) : <span className="text-sm font-medium text-fg">Optional analytics</span>}
            {!analyticsEnabled ? <span className="shrink-0 text-[11px] font-semibold text-muted">Disabled</span> : null}
          </div>
          <p className="mt-1 text-xs leading-4 text-muted">Helps improve reliability using limited usage events.</p>
        </div>

        <div className="rounded-xl border border-border bg-surface px-3 py-2.5 sm:col-span-2">
          <div className="flex items-center justify-between gap-3">
            {advertisingEnabled ? (
              <label htmlFor="env-advertising-toggle" className="flex min-w-0 items-center gap-2 text-sm font-medium text-fg">
                <input
                  id="env-advertising-toggle"
                  type="checkbox"
                  checked={advertisingAllowed}
                  disabled={saving}
                  onChange={(event) => setAdvertisingAllowed(event.target.checked)}
                  className="size-4 shrink-0 accent-[var(--color-accent)]"
                />
                Allow optional advertising
              </label>
            ) : <span className="text-sm font-medium text-fg">Optional advertising</span>}
            {!advertisingEnabled ? <span className="shrink-0 text-[11px] font-semibold text-muted">Disabled</span> : null}
          </div>
          <p className="mt-1 text-xs leading-4 text-muted">
            Ads may use your IP address, browser/device details and cookies for delivery, frequency limits, fraud prevention and measurement. See the enV Privacy Policy for details.
          </p>
        </div>
      </div>

      {error ? (
        <p role="alert" className="mt-3 rounded-lg border border-danger/30 bg-surface px-3 py-2 text-xs text-danger">
          {error}
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          disabled={saving}
          onClick={() => void savePreferences(false, false)}
          className="inline-flex min-h-9 items-center justify-center rounded-lg border border-border px-3 py-2 text-xs font-semibold text-fg transition hover:bg-surface disabled:cursor-not-allowed disabled:opacity-50"
        >
          Reject optional
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={() => void savePreferences(analyticsEnabled ? analyticsAllowed : null, advertisingEnabled ? advertisingAllowed : null)}
          className="inline-flex min-h-9 items-center justify-center rounded-lg border border-border px-3 py-2 text-xs font-semibold text-fg transition hover:bg-surface disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save choices"}
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={() => void savePreferences(analyticsEnabled ? true : null, true)}
          className="inline-flex min-h-9 items-center justify-center rounded-lg bg-fg px-3 py-2 text-xs font-semibold text-bg transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? "Saving…" : "Accept all"}
        </button>
      </div>
    </section>
    </div>
  );
}
