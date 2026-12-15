/**
 * What this phone or browser can do for the voice, found out BEFORE the 66 MB model is downloaded.
 *
 * Phonon runs a WebAssembly model inside a module worker. Two things a browser must have for that are not obvious and are easy to be
 * missing on an older or smaller phone: WebAssembly SIMD (Chrome 91, Firefox 89, Safari 16.4 and newer) and module workers (Chrome 80,
 * Safari 15, Firefox 114 and newer). The runtime only finds out when it compiles the model, which is after the download, so a phone that
 * cannot run it would download everything and then fail. These checks run first and say plainly what is missing.
 *
 * Everything here takes the browser's globals as an argument so it can be tested without a browser.
 */

/** A tiny WebAssembly module that uses one SIMD instruction (the standard feature-detection module). It validates only where SIMD works. */
export const SIMD_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);

type Globals = Record<string, unknown>;
const globals = (): Globals => globalThis as unknown as Globals;

/** Whether the browser can compile WebAssembly SIMD. Undefined when it cannot even be asked (no WebAssembly.validate). */
export function hasWasmSimd(g: Globals = globals()): boolean | undefined {
  const wa = g.WebAssembly as { validate?: (bytes: Uint8Array) => boolean } | undefined;
  if (!wa || typeof wa.validate !== "function") return undefined;
  try {
    return wa.validate(SIMD_PROBE);
  } catch {
    return false;
  }
}

/**
 * Whether this browser runs module workers (`new Worker(url, { type: "module" })`). A browser that knows module workers reads the
 * `type` option when the Worker is made; one that does not, never looks at it. So a `type` that records being read answers the question
 * at once, without loading any script (which a page's content-security-policy could refuse and make this a false alarm).
 * Undefined when it cannot be tested here (no Worker).
 */
export function hasModuleWorker(g: Globals = globals()): boolean | undefined {
  const WorkerCtor = g.Worker as (new (url: string, options?: { type?: string }) => { terminate(): void }) | undefined;
  if (typeof WorkerCtor !== "function") return undefined;
  let read = false;
  const options = {
    get type() {
      read = true;
      return "module";
    },
  };
  try {
    new WorkerCtor("data:text/javascript,", options).terminate();
  } catch {
    // The worker itself may be refused (security policy); whether the option was read is what matters.
  }
  return read;
}

export interface VoiceProbe {
  simd: boolean | undefined;
  moduleWorker: boolean | undefined;
  secureContext: boolean;
  audioContext: boolean;
  cacheStorage: boolean;
  /** Approximate memory in GB where the browser says (Chrome and Edge only; rounded down to a power of two, capped at 8). */
  memoryGb: number | undefined;
  userAgent: string;
}

export function probeVoiceRuntime(g: Globals = globals()): VoiceProbe {
  const nav = (g.navigator ?? {}) as { userAgent?: unknown; deviceMemory?: unknown };
  return {
    simd: hasWasmSimd(g),
    moduleWorker: hasModuleWorker(g),
    secureContext: g.isSecureContext === true,
    audioContext: typeof g.AudioContext === "function" || typeof g.webkitAudioContext === "function",
    cacheStorage: typeof g.caches === "object" && g.caches !== null,
    memoryGb: typeof nav.deviceMemory === "number" && Number.isFinite(nav.deviceMemory) ? nav.deviceMemory : undefined,
    userAgent: typeof nav.userAgent === "string" ? nav.userAgent : "",
  };
}

/** The one thing that stops the voice from working here, in plain words, or null when nothing found does. */
export function voiceBlocker(p: VoiceProbe): string | null {
  if (!p.secureContext) return "The voice needs a secure page (https). This page was opened over plain http, so the browser switches the voice features off.";
  if (p.simd === false) return "This browser cannot run the voice: it lacks WebAssembly SIMD. Update the browser (Chrome 91 or newer, Safari 16.4 or newer, Firefox 89 or newer) or open the page on a newer phone.";
  if (p.moduleWorker === false) return "This browser cannot start the voice's background worker (module workers). Update the browser (Chrome 80 or newer, Safari 15 or newer, Firefox 114 or newer).";
  if (!p.audioContext) return "This browser has no Web Audio, so it cannot play or mix the voice.";
  return null;
}

/** Things worth knowing that do not stop the voice. */
export function voiceWarnings(p: VoiceProbe): string[] {
  const out: string[] = [];
  if (p.memoryGb !== undefined && p.memoryGb <= 2) out.push(`This device reports about ${p.memoryGb} GB of memory. The voice needs roughly 400 MB free while it speaks: close other tabs and apps if it stops partway.`);
  if (!p.cacheStorage) out.push("This browser has no offline storage here, so the voice model will download again each time the page is opened.");
  return out;
}

/** "Chrome 118 on Android 13", for a report. Falls back to the start of the user-agent text. */
export function describeBrowser(userAgent: string): string {
  const ua = userAgent || "unknown browser";
  const os = /Android ([\d.]+)/.exec(ua)?.[0] ?? /iPhone OS ([\d_]+)/.exec(ua)?.[0]?.replace(/_/g, ".")?.replace("iPhone OS", "iOS") ?? /CPU OS ([\d_]+)/.exec(ua)?.[0]?.replace(/_/g, ".")?.replace("CPU OS", "iPadOS") ?? (/Windows NT/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "");
  const browser =
    /SamsungBrowser\/([\d.]+)/.exec(ua)?.[0]?.replace("/", " ") ??
    /EdgA?\/([\d.]+)/.exec(ua)?.[0]?.replace(/^EdgA?\//, "Edge ") ??
    /OPR\/([\d.]+)/.exec(ua)?.[0]?.replace("OPR/", "Opera ") ??
    /Firefox\/([\d.]+)/.exec(ua)?.[0]?.replace("/", " ") ??
    /(?:Chrome|CriOS)\/([\d.]+)/.exec(ua)?.[0]?.replace(/^(?:Chrome|CriOS)\//, "Chrome ") ??
    (/Version\/([\d.]+).*Safari/.exec(ua) ? `Safari ${/Version\/([\d.]+)/.exec(ua)![1]}` : "");
  return [browser, os && `on ${os}`].filter(Boolean).join(" ") || ua.slice(0, 80);
}

const yesNo = (v: boolean | undefined): string => (v === undefined ? "unknown" : v ? "yes" : "no");

/** A block of plain text a person can copy and send: what failed and what this device can do. No personal data beyond the browser's own description. */
export function voiceDiagnostics(p: VoiceProbe, failure?: string): string {
  return [
    "Scene Studio voice report",
    failure ? `Problem: ${failure}` : "Problem: (none reported)",
    `Browser: ${describeBrowser(p.userAgent)}`,
    `WebAssembly SIMD: ${yesNo(p.simd)}`,
    `Module workers: ${yesNo(p.moduleWorker)}`,
    `Secure page (https): ${yesNo(p.secureContext)}`,
    `Web Audio: ${yesNo(p.audioContext)}`,
    `Offline storage: ${yesNo(p.cacheStorage)}`,
    `Memory: ${p.memoryGb === undefined ? "not reported by this browser" : `about ${p.memoryGb} GB`}`,
    p.userAgent ? `User agent: ${p.userAgent}` : "",
  ].filter(Boolean).join("\n");
}
