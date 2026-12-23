import assert from "node:assert/strict";
import test from "node:test";
import {
  ADSTERRA_TOKEN_FALLBACK_CHANGED_EVENT,
  ADSTERRA_TOKEN_FALLBACK_STORAGE_KEY,
  getAdsterraTokenFallback,
  setAdsterraTokenFallback,
  shouldAutoFallbackToAdsterra,
  shouldUseAdsterraForAccess,
} from "./access-mode.ts";

test("Adsterra token fallback is disabled until the visitor opts in", () => {
  const values = new Map<string, string>();
  const originalWindow = globalThis.window;
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      localStorage: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => { values.set(key, value); },
      },
      dispatchEvent: (event: Event) => event.type === ADSTERRA_TOKEN_FALLBACK_CHANGED_EVENT,
    },
  });
  try {
    assert.equal(getAdsterraTokenFallback(), false);
    assert.equal(setAdsterraTokenFallback(true), true);
    assert.equal(values.get(ADSTERRA_TOKEN_FALLBACK_STORAGE_KEY), "true");
    assert.equal(getAdsterraTokenFallback(), true);
    assert.equal(setAdsterraTokenFallback(false), true);
    assert.equal(getAdsterraTokenFallback(), false);
  } finally {
    Object.defineProperty(globalThis, "window", { configurable: true, value: originalWindow });
  }
});

test("Adsterra fallback preference fails safely when browser storage is unavailable", () => {
  const originalWindow = globalThis.window;
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      localStorage: {
        getItem: () => { throw new Error("storage blocked"); },
        setItem: () => { throw new Error("storage blocked"); },
      },
    },
  });
  try {
    assert.equal(getAdsterraTokenFallback(), false);
    assert.equal(setAdsterraTokenFallback(true), false);
  } finally {
    Object.defineProperty(globalThis, "window", { configurable: true, value: originalWindow });
  }
});


test("automatic Adsterra fallback covers token-route failures outside the visitor's control", () => {
  assert.equal(shouldAutoFallbackToAdsterra("INSUFFICIENT_CREDITS", true, false), true);
  assert.equal(shouldAutoFallbackToAdsterra("INSUFFICIENT_CREDITS", false, false), false);
  assert.equal(shouldAutoFallbackToAdsterra("INSUFFICIENT_CREDITS", true, true), false);
  // No tokens are reserved for these outcomes, so the ad-supported route is safe.
  assert.equal(shouldAutoFallbackToAdsterra("BILLING_NOT_ACTIVE", true, false), true);
  assert.equal(shouldAutoFallbackToAdsterra("TOOL_PRICE_NOT_APPROVED", true, false), true);
  assert.equal(shouldAutoFallbackToAdsterra("UNKNOWN_TOOL", true, false), true);
  assert.equal(shouldAutoFallbackToAdsterra("INTERNAL_ERROR", true, false), true);
  assert.equal(shouldAutoFallbackToAdsterra("BILLING_NOT_ACTIVE", true, true), false);
  // Auth and validation failures never fall back to ads.
  assert.equal(shouldAutoFallbackToAdsterra("AUTH_REQUIRED", true, false), false);
  assert.equal(shouldAutoFallbackToAdsterra("INVALID_TOOL", true, false), false);
  assert.equal(shouldAutoFallbackToAdsterra(undefined, true, false), false);
});


test("signed-in users can use eligible unpriced tools with ads only after explicit opt-in", () => {
  // Guest advertising still requires the separate Privacy consent gate in ToolShell.
  assert.equal(shouldUseAdsterraForAccess(false, false, false, false), true);
  assert.equal(shouldUseAdsterraForAccess(true, false, false, false), false);
  assert.equal(shouldUseAdsterraForAccess(true, true, false, false), true);
});

test("an approved affordable token route always takes priority over advertising", () => {
  assert.equal(shouldUseAdsterraForAccess(true, false, true, false), false);
  assert.equal(shouldUseAdsterraForAccess(true, true, true, false), false);
  assert.equal(shouldUseAdsterraForAccess(true, true, true, true), true);
});
