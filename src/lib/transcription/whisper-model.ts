import { registerEnVServiceWorker } from "@/lib/offline/tool-package-client";
import { WHISPER_RUNTIME_MANIFEST } from "./whisper-runtime-manifest";

import { WHISPER_BASE_MODEL } from "./whisper-model-config";
export { WHISPER_BASE_MODEL } from "./whisper-model-config";

const DATABASE = "env-local-models";
const STORE = "models";
let verifiedInstalledAt: number | null = null;
type StoredModel = { id: string; blob: Blob; bytes: number; sha256: string; installedAt: number };

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Local model storage could not be opened."));
  });
}

async function readStoredModel(): Promise<StoredModel | null> {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction(STORE, "readonly").objectStore(STORE).get(WHISPER_BASE_MODEL.id);
      request.onsuccess = () => resolve((request.result as StoredModel | undefined) ?? null);
      request.onerror = () => reject(request.error ?? new Error("The local model cache could not be read."));
    });
  } finally { db.close(); }
}

async function writeStoredModel(model: StoredModel): Promise<void> {
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(model);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("The model could not be saved to local storage."));
      tx.onabort = () => reject(tx.error ?? new Error("The model cache write was interrupted."));
    });
  } finally { db.close(); }
}

async function removeStoredModel(id: string = WHISPER_BASE_MODEL.id): Promise<void> {
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("The invalid model cache could not be removed."));
    });
  } finally { db.close(); }
}

async function digestBlob(blob: Blob): Promise<string> {
  const bytes = await blob.arrayBuffer();
  try {
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("");
  } finally {
    new Uint8Array(bytes).fill(0);
  }
}

async function getStoredModel(): Promise<StoredModel | null> {
  const stored = await readStoredModel();
  if (!stored || stored.bytes !== WHISPER_BASE_MODEL.bytes || stored.blob.size !== WHISPER_BASE_MODEL.bytes ||
      stored.sha256 !== WHISPER_BASE_MODEL.sha256) return null;
  // The complete model is checksum-verified before its first cache write. Avoid
  // allocating another 57 MiB ArrayBuffer every time the tool screen is opened.
  return stored;
}

async function getStoredAndVerify(): Promise<StoredModel | null> {
  const stored = await getStoredModel();
  if (!stored) return null;
  // IndexedDB metadata is not an integrity boundary: verify the actual bytes
  // before they are passed into the on-device WASM runtime.
  if (verifiedInstalledAt === stored.installedAt) return stored;
  const digest = await digestBlob(stored.blob);
  if (digest !== WHISPER_BASE_MODEL.sha256) {
    verifiedInstalledAt = null;
    await removeStoredModel();
    return null;
  }
  verifiedInstalledAt = stored.installedAt;
  return stored;
}

async function isWhisperRuntimeCached(): Promise<boolean> {
  if (!("caches" in globalThis) || !/^[a-f0-9]{64}$/.test(WHISPER_RUNTIME_MANIFEST.sha256) ||
      !Number.isSafeInteger(WHISPER_RUNTIME_MANIFEST.bytes) || WHISPER_RUNTIME_MANIFEST.bytes <= 0) return false;
  const cache = await caches.open(WHISPER_RUNTIME_MANIFEST.cacheName);
  const request = new Request(new URL(WHISPER_BASE_MODEL.runtimeUrl, location.origin).href);
  const response = await cache.match(request);
  const contentType = (response?.headers.get("content-type") ?? "").toLowerCase();
  return Boolean(response?.ok && /javascript|ecmascript/.test(contentType) &&
    response.headers.get("x-env-whisper-runtime-sha256") === WHISPER_RUNTIME_MANIFEST.sha256 &&
    Number(response.headers.get("x-env-whisper-runtime-bytes") ?? 0) === WHISPER_RUNTIME_MANIFEST.bytes);
}

function isCurrentEnVServiceWorker(worker: ServiceWorker | null, expectedBuild: string): boolean {
  if (!worker) return false;
  try {
    const script = new URL(worker.scriptURL);
    return script.origin === location.origin &&
      script.pathname === "/env-sw.js" &&
      script.searchParams.get("v") === expectedBuild;
  } catch {
    return false;
  }
}

async function ensureServiceWorkerControlsPage(): Promise<void> {
  const registration = await registerEnVServiceWorker();
  if (!registration || !("serviceWorker" in navigator)) {
    throw new Error("The required files could not be prepared in this browser. Refresh this page and try again.");
  }
  await navigator.serviceWorker.ready;
  const expectedBuild = document.querySelector<HTMLMetaElement>('meta[name="env-build-sha"]')?.content?.trim() || "unknown-build";
  const hasCurrentController = () => isCurrentEnVServiceWorker(navigator.serviceWorker.controller, expectedBuild);

  // A previous enV service worker can still control an already-open tab after
  // a new version has registered. It does not necessarily know the runtime URL.
  // Wait for the matching build to take control before requesting dependencies.
  if (!hasCurrentController()) {
    await new Promise<void>((resolve) => {
      let timer: number | undefined;
      const cleanup = () => {
        navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
        if (timer !== undefined) window.clearTimeout(timer);
      };
      const onControllerChange = () => {
        if (!hasCurrentController()) return;
        cleanup();
        resolve();
      };
      navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
      timer = window.setTimeout(() => {
        cleanup();
        resolve();
      }, 15_000);
      onControllerChange();
    });
  }
  if (!hasCurrentController()) {
    throw new Error("The latest enV update is still loading. Refresh this page, then install dependencies again.");
  }
}

export async function isWhisperModelInstalled(): Promise<boolean> {
  if (!("indexedDB" in globalThis) || !("crypto" in globalThis) || !crypto.subtle) return false;
  const model = await getStoredAndVerify();
  if (!model) return false;
  // Once Base is verified, reclaim the older Tiny cache left by an interrupted upgrade.
  await removeStoredModel("whisper-tiny-q5_1").catch(() => undefined);
  try { return await isWhisperRuntimeCached(); }
  catch { return false; }
}

export async function installWhisperModel(options: { signal?: AbortSignal; onProgress?: (progress: number) => void } = {}): Promise<void> {
  options.onProgress?.(0);
  if (!("indexedDB" in globalThis) || !("caches" in globalThis) || !crypto.subtle) {
    throw new Error("This browser does not support secure offline storage required for local transcription.");
  }
  const existingModel = await getStoredAndVerify();
  let estimate = await navigator.storage?.estimate?.();
  let available = typeof estimate?.quota === "number" && typeof estimate?.usage === "number"
    ? estimate.quota - estimate.usage : undefined;
  const expectedRuntimeSizeBytes = Number.isSafeInteger(WHISPER_RUNTIME_MANIFEST.bytes) ? WHISPER_RUNTIME_MANIFEST.bytes : 0;
  const requiredInstallBytes = WHISPER_BASE_MODEL.bytes + Math.max(0, expectedRuntimeSizeBytes);
  // Leave room for IndexedDB bookkeeping and browser-managed write overhead.
  if (!existingModel && available !== undefined && available < requiredInstallBytes + 16 * 1024 * 1024) {
    // Reclaim the older Tiny cache only when it prevents installing Base.
    await removeStoredModel("whisper-tiny-q5_1").catch(() => undefined);
    estimate = await navigator.storage?.estimate?.();
    available = typeof estimate?.quota === "number" && typeof estimate?.usage === "number"
      ? estimate.quota - estimate.usage : undefined;
  }
  if (!existingModel && available !== undefined && available < requiredInstallBytes + 16 * 1024 * 1024) {
    throw new Error("Not enough free storage to install the offline speech model. Free about 75 MB and try again.");
  }
  if (navigator.storage?.persist) {
    try { await navigator.storage.persist(); } catch { /* Non-persistent storage can still be used. */ }
  }

  // A same-origin fetch is captured by enV's existing service worker asset
  // cache, so the runtime is available offline without keeping a duplicate copy.
  if (!/^[a-f0-9]{64}$/.test(WHISPER_RUNTIME_MANIFEST.sha256) || !Number.isSafeInteger(WHISPER_RUNTIME_MANIFEST.bytes) || WHISPER_RUNTIME_MANIFEST.bytes <= 0) {
    throw new Error("The pinned local Whisper runtime has not been published yet. Reconnect after the runtime installation becomes available.");
  }
  await ensureServiceWorkerControlsPage();
  const runtimeRequest = new Request(new URL(WHISPER_BASE_MODEL.runtimeUrl, location.origin).href);
  const runtimeResponse = await fetch(runtimeRequest, { signal: options.signal, credentials: "same-origin", cache: "no-cache" });
  const runtimeType = (runtimeResponse.headers.get("content-type") ?? "").toLowerCase();
  const runtimeDigest = runtimeResponse.headers.get("x-env-whisper-runtime-sha256");
  const reportedRuntimeBytes = Number(runtimeResponse.headers.get("x-env-whisper-runtime-bytes") ?? 0);
  if (!runtimeResponse.ok || !/javascript|ecmascript/.test(runtimeType) ||
      runtimeDigest !== WHISPER_RUNTIME_MANIFEST.sha256 || reportedRuntimeBytes !== WHISPER_RUNTIME_MANIFEST.bytes) {
    throw new Error("The required files could not be prepared. Refresh this page and try again.");
  }
  // Persist a verified runtime copy from the page context as well. This makes
  // the installer resilient when the service worker can fetch the runtime but
  // its own cache write was interrupted.
  try {
    const runtimeCache = await caches.open(WHISPER_RUNTIME_MANIFEST.cacheName);
    if (!(await runtimeCache.match(runtimeRequest))) {
      await runtimeCache.put(runtimeRequest, runtimeResponse.clone());
    }
  } catch {
    throw new Error("Not enough available storage to install dependencies. Free some storage and try again.");
  }
  options.onProgress?.(10);
  const workletResponse = await fetch(new URL(WHISPER_BASE_MODEL.workletUrl, location.origin), {
    signal: options.signal, credentials: "same-origin", cache: "no-cache",
  });
  const workletType = (workletResponse.headers.get("content-type") ?? "").toLowerCase();
  if (!workletResponse.ok || !/javascript|ecmascript/.test(workletType)) {
    throw new Error("The local audio-processing dependency could not be installed on this device.");
  }

  options.onProgress?.(15);
  const existing = await getStoredAndVerify();
  if (existing) {
    await removeStoredModel("whisper-tiny-q5_1");
    options.onProgress?.(100);
    return;
  }
  const response = await fetch(WHISPER_BASE_MODEL.url, {
    signal: options.signal, mode: "cors", credentials: "omit", redirect: "follow", cache: "no-store",
  });
  if (!response.ok || !response.body) throw new Error("The Whisper model download failed. Check your connection and try again.");
  const declaredLength = Number(response.headers.get("content-length") ?? 0);
  if (declaredLength && declaredLength !== WHISPER_BASE_MODEL.bytes) throw new Error("The model host returned an unexpected file size.");

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  const blobParts: BlobPart[] = [];
  let received = 0;
  let blob: Blob | null = null;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (options.signal?.aborted) throw new DOMException("Download cancelled.", "AbortError");
      if (value) {
        received += value.byteLength;
        if (received > WHISPER_BASE_MODEL.bytes) throw new Error("The downloaded model exceeded its expected size.");
        chunks.push(value);
        options.onProgress?.(Math.min(99, 15 + Math.floor(received / WHISPER_BASE_MODEL.bytes * 84)));
      }
    }
    if (received !== WHISPER_BASE_MODEL.bytes) throw new Error("The model download was incomplete. It was not installed.");
    for (const chunk of chunks) {
      if (!(chunk.buffer instanceof ArrayBuffer)) {
        throw new Error("The downloaded model buffer is not compatible with secure local storage.");
      }
      blobParts.push(new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength));
    }
    // Blob takes its own immutable copy. Wipe the streamed download buffers and
    // drop every reference before allocating the digest ArrayBuffer below.
    blob = new Blob(blobParts, { type: "application/octet-stream" });
    for (const chunk of chunks) chunk.fill(0);
    chunks.length = 0;
    blobParts.length = 0;
  } catch (cause) {
    for (const chunk of chunks) chunk.fill(0);
    for (const part of blobParts) if (part instanceof Uint8Array) part.fill(0);
    await reader.cancel(cause).catch(() => undefined);
    throw cause;
  } finally {
    reader.releaseLock();
    for (const chunk of chunks) chunk.fill(0);
    for (const part of blobParts) if (part instanceof Uint8Array) part.fill(0);
    chunks.length = 0;
    blobParts.length = 0;
  }
  if (!blob) throw new Error("The downloaded model could not be prepared for local storage.");
  const digest = await digestBlob(blob);
  if (digest !== WHISPER_BASE_MODEL.sha256) throw new Error("The Whisper model failed its SHA-256 integrity check.");
  const installedAt = Date.now();
  await writeStoredModel({ id: WHISPER_BASE_MODEL.id, blob, bytes: WHISPER_BASE_MODEL.bytes, sha256: digest, installedAt });
  verifiedInstalledAt = installedAt;
  await removeStoredModel("whisper-tiny-q5_1");
  options.onProgress?.(100);
}

export async function loadWhisperModelBytes(): Promise<ArrayBuffer> {
  const stored = await getStoredAndVerify();
  if (!stored) throw new Error("The local Whisper model is missing or failed verification. Install it again.");
  return stored.blob.arrayBuffer();
}

export async function clearWhisperModelCache(): Promise<void> {
  verifiedInstalledAt = null;
  await removeStoredModel();
}
