export const WHISPER_BASE_MODEL = {
  id: "whisper-base-q5_1",
  url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/c521a4b02f422512d734391fdf08bb08c0862f68/ggml-base-q5_1.bin",
  bytes: 59_707_625,
  sha256: "422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898",
  fileName: "ggml-base-q5_1.bin",
  runtimeUrl: "/vendor/whisper/whisper-runtime.js",
} as const;

const DATABASE = "env-local-models";
const STORE = "models";
const MODEL_CACHE = "env-whisper-runtime-v1";

type StoredModel = { id: string; blob: Blob; bytes: number; sha256: string; installedAt: number };

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE, { keyPath: "id" });
      }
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
  } finally {
    db.close();
  }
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
  } finally {
    db.close();
  }
}

async function removeStoredModel(): Promise<void> {
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(WHISPER_BASE_MODEL.id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("The invalid model cache could not be removed."));
    });
  } finally {
    db.close();
  }
}

async function sha256(blob: Blob): Promise<string> {
  const bytes = await blob.arrayBuffer();
  try {
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("");
  } finally {
    // The ArrayBuffer becomes unreachable when this function returns.
  }
}

export async function isWhisperBaseInstalled(): Promise<boolean> {
  if (!("indexedDB" in globalThis) || !("caches" in globalThis) || !("crypto" in globalThis)) return false;
  const stored = await readStoredModel();
  if (!stored || stored.bytes !== WHISPER_BASE_MODEL.bytes || stored.blob.size !== WHISPER_BASE_MODEL.bytes ||
      stored.sha256 !== WHISPER_BASE_MODEL.sha256) {
    return false;
  }
  return true;
}

export async function installWhisperBase(options: {
  signal?: AbortSignal;
  onProgress?: (progress: number) => void;
} = {}): Promise<void> {
  if (!("indexedDB" in globalThis) || !("caches" in globalThis) || !crypto.subtle) {
    throw new Error("This browser does not support the secure offline storage required for local transcription.");
  }
  const estimate = await navigator.storage?.estimate?.();
  const available = typeof estimate?.quota === "number" && typeof estimate?.usage === "number"
    ? estimate.quota - estimate.usage
    : undefined;
  if (available !== undefined && available < WHISPER_BASE_MODEL.bytes * 1.2) {
    throw new Error("There is not enough available device storage to install the 57 MB transcription model safely.");
  }
  if (navigator.storage?.persist) {
    try { await navigator.storage.persist(); } catch { /* storage remains usable, though the browser may evict it */ }
  }

  const runtimeCache = await caches.open(MODEL_CACHE);
  const runtimeRequest = new Request(new URL(WHISPER_BASE_MODEL.runtimeUrl, location.origin).href);
  let runtimeResponse = await runtimeCache.match(runtimeRequest);
  if (!runtimeResponse) {
    const response = await fetch(runtimeRequest, { signal: options.signal, credentials: "same-origin", cache: "no-cache" });
    if (!response.ok) throw new Error("The on-device Whisper runtime could not be installed.");
    await runtimeCache.put(runtimeRequest, response.clone());
    runtimeResponse = response;
  }
  if (!runtimeResponse.ok) throw new Error("The cached Whisper runtime is invalid.");

  const existing = await readStoredModel();
  if (existing && existing.bytes === WHISPER_BASE_MODEL.bytes && existing.blob.size === WHISPER_BASE_MODEL.bytes &&
      existing.sha256 === WHISPER_BASE_MODEL.sha256) {
    options.onProgress?.(100);
    return;
  }
  if (existing) await removeStoredModel();

  const response = await fetch(WHISPER_BASE_MODEL.url, {
    signal: options.signal,
    mode: "cors",
    credentials: "omit",
    redirect: "follow",
    cache: "no-store",
  });
  if (!response.ok || !response.body) throw new Error("The Whisper model download failed. Check your connection and try again.");
  const declaredLength = Number(response.headers.get("content-length") ?? 0);
  if (declaredLength && declaredLength !== WHISPER_BASE_MODEL.bytes) {
    throw new Error("The model host returned an unexpected file size. The download was rejected.");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (options.signal?.aborted) throw new DOMException("Download cancelled.", "AbortError");
      if (value) {
        received += value.byteLength;
        if (received > WHISPER_BASE_MODEL.bytes) throw new Error("The downloaded model exceeded its expected size.");
        chunks.push(value);
        options.onProgress?.(Math.min(99, Math.floor(received / WHISPER_BASE_MODEL.bytes * 100)));
      }
    }
  } finally {
    reader.releaseLock();
  }
  if (received !== WHISPER_BASE_MODEL.bytes) throw new Error("The model download was incomplete. No model was installed.");
  const blob = new Blob(chunks, { type: "application/octet-stream" });
  chunks.length = 0;
  const digest = await sha256(blob);
  if (digest !== WHISPER_BASE_MODEL.sha256) throw new Error("The Whisper model failed its SHA-256 integrity check. The file was discarded.");
  await writeStoredModel({
    id: WHISPER_BASE_MODEL.id,
    blob,
    bytes: WHISPER_BASE_MODEL.bytes,
    sha256: digest,
    installedAt: Date.now(),
  });
  options.onProgress?.(100);
}

export async function loadWhisperBaseBytes(): Promise<ArrayBuffer> {
  const stored = await readStoredModel();
  if (!stored || stored.bytes !== WHISPER_BASE_MODEL.bytes || stored.blob.size !== WHISPER_BASE_MODEL.bytes ||
      stored.sha256 !== WHISPER_BASE_MODEL.sha256) {
    throw new Error("The local Whisper model is missing or incomplete. Install it before transcribing.");
  }
  return stored.blob.arrayBuffer();
}

export async function clearWhisperBaseCache(): Promise<void> {
  await removeStoredModel();
  await caches.delete(MODEL_CACHE);
}
