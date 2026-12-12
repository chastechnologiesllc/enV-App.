#!/usr/bin/env node
import { createCipheriv, randomBytes, randomUUID } from "node:crypto";
import { getSupportedCountryPaymentProfiles } from "../src/lib/billing/country-routing.ts";
import {
  FLUTTERWAVE_CARD_CURRENCIES,
  FLUTTERWAVE_MOBILE_MONEY_COUNTRY_CODES,
} from "../src/lib/billing/flutterwave-coverage.ts";

const TOKEN_ENDPOINT = "https://idp.flutterwave.com/realms/flutterwave/protocol/openid-connect/token";
const SANDBOX_API = "https://developersandbox-api.flutterwave.com";
const CARD_CURRENCY_SET = new Set(FLUTTERWAVE_CARD_CURRENCIES);
const TEST_CARD = { number: "5438898014560229", month: "10", year: "31", cvv: "564" };

function required(name) {
  const value = process.env[name]?.trim() ?? "";
  if (!value) throw new Error("Missing required sandbox variable: " + name);
  return value;
}

function safeMessage(value) {
  return String(value ?? "")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .replace(/\b(?:\+?\d[\d\s().-]{6,}\d)\b/g, "[number]")
    .replace(/\b(?:\d[ -]?){12,19}\b/g, "[card]")
    .replace(/[\r\n\t]+/g, " ")
    .slice(0, 180);
}

function nonce12() {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  return Array.from(randomBytes(12), (byte) => alphabet[byte % alphabet.length]).join("");
}

function encryptField(value, key, nonce) {
  // Same AES-256-GCM field format used by the enV Flutterwave V4 card form.
  const cipher = createCipheriv("aes-256-gcm", key, Buffer.from(nonce, "utf8"));
  return Buffer.concat([cipher.update(value, "utf8"), cipher.final(), cipher.getAuthTag()]).toString("base64");
}

async function readJson(response) {
  return response.json().catch(() => null);
}

async function getAccessToken(clientId, clientSecret) {
  const response = await fetch(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "client_credentials",
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const payload = await readJson(response);
  if (!response.ok || typeof payload?.access_token !== "string") {
    const code = payload?.error?.code ?? payload?.error ?? payload?.message ?? "OAUTH_FAILED";
    throw new Error("Flutterwave sandbox authentication failed (" + response.status + "): " + safeMessage(code));
  }
  return payload.access_token;
}

async function sandboxRequest(path, token, init = {}) {
  const headers = new Headers(init.headers);
  headers.set("authorization", "Bearer " + token);
  headers.set("accept", "application/json");
  if (init.body) headers.set("content-type", "application/json");
  return fetch(SANDBOX_API + path, {
    ...init,
    headers,
    signal: init.signal ?? AbortSignal.timeout(20_000),
  });
}

async function runPool(items, concurrency, handler) {
  const results = new Array(items.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const index = cursor++;
      if (index >= items.length) return;
      results[index] = await handler(items[index]);
    }
  }));
  return results;
}

function selectedCountries() {
  const argument = process.argv.find((value) => value.startsWith("--country="));
  const configured = argument?.slice("--country=".length) || process.env.FLW_TEST_COUNTRIES || "";
  const requested = new Set(configured.split(",").map((value) => value.trim().toUpperCase()).filter(Boolean));
  // enV routes Nigeria to Paystack, so Flutterwave coverage must match its
  // actual production routing and exclude the Nigerian Paystack profile.
  const profiles = getSupportedCountryPaymentProfiles().filter((profile) => profile.countryCode !== "NG");
  if (requested.size === 0) return profiles;
  const selected = profiles.filter((profile) => requested.has(profile.countryCode));
  const unknown = [...requested].filter((country) => !selected.some((profile) => profile.countryCode === country));
  if (unknown.length) throw new Error("Unknown enV country profile(s): " + unknown.join(", "));
  return selected;
}

async function testCardCountry(profile, token, encryptionKey, redirectUrl) {
  if (!CARD_CURRENCY_SET.has(profile.currency)) {
    return {
      country: profile.countryCode,
      currency: profile.currency,
      status: "SKIPPED",
      reason: "Flutterwave's published card-currency list does not include this currency; check its local rail separately.",
    };
  }
  const nonce = nonce12();
  const paymentMethod = {
    type: "card",
    card: {
      encrypted_card_number: encryptField(TEST_CARD.number, encryptionKey, nonce),
      encrypted_expiry_month: encryptField(TEST_CARD.month, encryptionKey, nonce),
      encrypted_expiry_year: encryptField(TEST_CARD.year, encryptionKey, nonce),
      encrypted_cvv: encryptField(TEST_CARD.cvv, encryptionKey, nonce),
      nonce,
    },
  };
  const amount = ["XAF", "XOF", "UGX", "RWF"].includes(profile.currency) ? 10 : 10.00;
  const reference = "fw-" + profile.countryCode.toLowerCase() + "-" + randomUUID();
  const body = {
    reference,
    amount,
    currency: profile.currency,
    redirect_url: redirectUrl,
    customer: {
      address: {
        city: "Sandbox Test",
        country: profile.countryCode,
        line1: "1 Test Street",
        postal_code: "00000",
        state: "Test Region",
      },
      email: "env-sandbox-" + profile.countryCode.toLowerCase() + "@example.com",
      name: { first: "enV", last: "Sandbox" },
    },
    payment_method: paymentMethod,
    meta: { integrationTest: true, countryCode: profile.countryCode, purpose: "enV Flutterwave sandbox country coverage" },
  };

  try {
    const response = await sandboxRequest("/orchestration/direct-charges", token, {
      method: "POST",
      headers: {
        "x-idempotency-key": randomUUID().replaceAll("-", ""),
        "x-trace-id": randomUUID().replaceAll("-", ""),
      },
      body: JSON.stringify(body),
    });
    const payload = await readJson(response);
    const data = payload?.data && typeof payload.data === "object" ? payload.data : null;
    const returnedReference = typeof data?.reference === "string" ? data.reference : "";
    const chargeId = typeof data?.id === "string" ? data.id : "";
    const providerStatus = typeof data?.status === "string" ? data.status.toLowerCase() : "created";
    if (response.ok && chargeId && returnedReference === reference && !["failed", "voided"].includes(providerStatus)) {
      const nextAction = typeof data?.next_action?.type === "string" ? data.next_action.type : "none";
      return {
        country: profile.countryCode,
        currency: profile.currency,
        status: "PASS",
        providerStatus,
        nextAction,
        reference,
        note: "Sandbox charge initialized; finish the returned authorization step to test settlement/webhook completion.",
      };
    }
    const providerError = payload?.error;
    return {
      country: profile.countryCode,
      currency: profile.currency,
      status: "FAIL",
      httpStatus: response.status,
      providerCode: typeof providerError?.code === "string" ? providerError.code : undefined,
      reason: safeMessage(providerError?.message ?? payload?.message ?? "The sandbox did not return a matching charge reference."),
    };
  } catch (error) {
    return {
      country: profile.countryCode,
      currency: profile.currency,
      status: "ERROR",
      reason: safeMessage(error instanceof Error ? error.message : "Network error"),
    };
  }
}

async function testMobileNetworks(country, token) {
  try {
    const response = await sandboxRequest("/mobile-networks?country=" + encodeURIComponent(country), token);
    const payload = await readJson(response);
    const data = payload?.data;
    const records = Array.isArray(data)
      ? data
      : Array.isArray(data?.items)
        ? data.items
        : typeof data?.network === "string" ? [data] : [];
    const networks = records.map((item) => item?.network).filter((value) => typeof value === "string");
    if (!response.ok) {
      return { country, status: "FAIL", httpStatus: response.status, reason: safeMessage(payload?.error?.message ?? payload?.message ?? "Network lookup failed") };
    }
    return {
      country,
      status: networks.length ? "PASS" : "NO_NETWORKS",
      networkCount: networks.length,
      networks,
    };
  } catch (error) {
    return { country, status: "ERROR", reason: safeMessage(error instanceof Error ? error.message : "Network error") };
  }
}

async function testEthiopiaMobileMoney(token, redirectUrl, network) {
  if (!network) {
    return {
      country: "ET",
      currency: "ETB",
      status: "FAIL",
      reason: "Flutterwave did not return an Ethiopia mobile-money network to charge.",
    };
  }

  const reference = "et-" + randomUUID();
  const body = {
    reference,
    amount: 10,
    currency: "ETB",
    redirect_url: redirectUrl,
    customer: {
      address: {
        city: "Addis Ababa",
        country: "ET",
        line1: "1 Sandbox Test Street",
        postal_code: "00000",
        state: "Addis Ababa",
      },
      email: "env-ethiopia-sandbox@example.com",
      name: { first: "enV", last: "Sandbox" },
    },
    payment_method: {
      type: "mobile_money",
      mobile_money: {
        country_code: "251",
        network,
        phone_number: "900000000",
      },
    },
    meta: {
      integrationTest: true,
      countryCode: "ET",
      purpose: "enV Ethiopia mobile-money sandbox collection test",
    },
  };

  try {
    const response = await sandboxRequest("/orchestration/direct-charges", token, {
      method: "POST",
      headers: {
        "x-idempotency-key": randomUUID().replaceAll("-", ""),
        "x-trace-id": randomUUID().replaceAll("-", ""),
      },
      body: JSON.stringify(body),
    });
    const payload = await readJson(response);
    const data = payload?.data && typeof payload.data === "object" ? payload.data : null;
    const returnedReference = typeof data?.reference === "string" ? data.reference : "";
    const chargeId = typeof data?.id === "string" ? data.id : "";
    const providerStatus = typeof data?.status === "string" ? data.status.toLowerCase() : "created";
    if (response.ok && chargeId && returnedReference === reference &&
        !["failed", "voided"].includes(providerStatus)) {
      const nextAction = typeof data?.next_action?.type === "string" ? data.next_action.type : "none";
      return {
        country: "ET",
        currency: "ETB",
        network,
        status: "PASS",
        providerStatus,
        nextAction,
        reference,
        note: "Sandbox mobile-money collection charge initialized; no live money movement or enV wallet credit.",
      };
    }
    const providerError = payload?.error;
    const providerCode = typeof providerError?.code === "string" ? providerError.code : undefined;
    if (response.status === 400 && providerCode === "10400") {
      return {
        country: "ET",
        currency: "ETB",
        network,
        status: "BLOCKED_AS_EXPECTED",
        providerCode,
        reason: "Flutterwave V4 does not support Ethiopia as an inbound mobile-money collection country; enV must not expose this local payment method.",
      };
    }
    return {
      country: "ET",
      currency: "ETB",
      network,
      status: "FAIL",
      httpStatus: response.status,
      providerCode,
      reason: safeMessage(providerError?.message ?? payload?.message ?? "The sandbox did not return a matching Ethiopia charge reference."),
    };
  } catch (error) {
    return {
      country: "ET",
      currency: "ETB",
      network,
      status: "ERROR",
      reason: safeMessage(error instanceof Error ? error.message : "Network error"),
    };
  }
}

async function main() {
  const clientId = required("FLW_TEST_CLIENT_ID");
  const clientSecret = required("FLW_TEST_SECRET_KEY");
  const encodedKey = required("FLW_TEST_ENCRYPTION_KEY");
  const redirectUrl = process.env.FLW_TEST_REDIRECT_URL?.trim() || "https://envtools.store";
  const key = Buffer.from(encodedKey, "base64");
  if (key.length !== 32) throw new Error("FLW_TEST_ENCRYPTION_KEY must be a base64-encoded 32-byte AES-256 key.");
  const liveClientId = process.env.FLW_CLIENT_ID?.trim() ?? "";
  const liveClientSecret = process.env.FLW_CLIENT_SECRET?.trim() || process.env.FLW_SECRET_KEY?.trim() || "";
  if ((liveClientId && clientId === liveClientId) || (liveClientSecret && clientSecret === liveClientSecret)) {
    throw new Error("Sandbox credentials match a live credential value. Refusing to run.");
  }
  let parsedRedirect;
  try { parsedRedirect = new URL(redirectUrl); } catch { throw new Error("FLW_TEST_REDIRECT_URL must be a valid HTTPS URL."); }
  if (parsedRedirect.protocol !== "https:") throw new Error("FLW_TEST_REDIRECT_URL must use HTTPS.");

  console.log("Flutterwave V4 SANDBOX country test — no live API host or live credentials are used.");
  const token = await getAccessToken(clientId, clientSecret);
  const profiles = selectedCountries();
  const [cardResults, mobileResults] = await Promise.all([
    runPool(profiles, 2, (profile) => testCardCountry(profile, token, key, parsedRedirect.toString())),
    runPool(FLUTTERWAVE_MOBILE_MONEY_COUNTRY_CODES, 2, (country) => testMobileNetworks(country, token)),
  ]);
  const ethiopiaNetwork = mobileResults.find((item) => item.country === "ET" && item.status === "PASS")?.networks?.[0];
  const ethiopiaMobileMoney = await testEthiopiaMobileMoney(token, parsedRedirect.toString(), ethiopiaNetwork);

  const cardPass = cardResults.filter((item) => item.status === "PASS").length;
  const cardFail = cardResults.filter((item) => item.status === "FAIL" || item.status === "ERROR").length;
  const cardSkipped = cardResults.filter((item) => item.status === "SKIPPED").length;
  const mobilePass = mobileResults.filter((item) => item.status === "PASS").length;
  const mobileFail = mobileResults.filter((item) =>
    item.status === "FAIL" || item.status === "ERROR" || item.status === "NO_NETWORKS",
  ).length;
  const mobileNoNetworks = mobileResults.filter((item) => item.status === "NO_NETWORKS").length;

  console.log("\nCARD CURRENCY / COUNTRY INITIALIZATION");
  for (const item of cardResults) console.log(JSON.stringify(item));
  console.log("\nMOBILE MONEY NETWORK DIRECTORY");
  for (const item of mobileResults) console.log(JSON.stringify(item));
  console.log("\nETHIOPIA MOBILE MONEY COLLECTION");
  console.log(JSON.stringify(ethiopiaMobileMoney));
  console.log("\nSUMMARY " + JSON.stringify({
    testedCountryProfiles: profiles.length,
    cardInitialized: cardPass,
    cardFailed: cardFail,
    cardSkippedByPublishedCurrencyCoverage: cardSkipped,
    mobileCountries: mobileResults.length,
    mobileWithNetworks: mobilePass,
    mobileNoNetworks,
    mobileFailed: mobileFail,
    ethiopiaMobileMoneyBlockedAsExpected: ethiopiaMobileMoney.status === "BLOCKED_AS_EXPECTED" ? 1 : 0,
    ethiopiaMobileMoneyFailed: ethiopiaMobileMoney.status === "BLOCKED_AS_EXPECTED" ? 0 : 1,
    mode: "sandbox",
    liveMoneyMovement: false,
    enVWalletCredit: false,
  }));
  if (cardFail || mobileFail || ethiopiaMobileMoney.status !== "BLOCKED_AS_EXPECTED") process.exitCode = 1;
}

main().catch((error) => {
  console.error("Flutterwave sandbox test stopped: " + safeMessage(error instanceof Error ? error.message : error));
  process.exitCode = 2;
});
