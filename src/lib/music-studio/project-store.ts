/**
 * Local persistence for Music Studio projects.
 *
 * Projects, a lightweight index, per-project version snapshots, and a single crash-recovery
 * autosave slot are stored as structured-clone values through a small key/value adapter.
 * In the browser the adapter is IndexedDB; tests and non-browser fallbacks use memory.
 *
 * Failure policy: corrupted stored data is tolerated (invalid records read as missing and the
 * index self-heals from the stored project keys), but adapter failures — e.g. IndexedDB quota
 * errors on write — propagate so the UI can report them truthfully instead of pretending a
 * save succeeded.
 */

import { duplicateProject, touchProject, validateProject } from "./project.ts";
import type { MusicProject } from "./project.ts";

export type ProjectStorageAdapter = {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  keys(): Promise<string[]>;
};

type IndexEntry = { id: string; name: string; updatedAt: string };

const INDEX_KEY = "index";
const AUTOSAVE_KEY = "autosave";
const OBJECT_STORE = "kv";
const DEFAULT_DB_NAME = "env-music-studio-projects";
const DEFAULT_MAX_SNAPSHOTS = 10;

function projectKey(id: string): string {
  return `project:${id}`;
}

function snapshotsKey(id: string): string {
  return `snapshots:${id}`;
}

function cloneValue(value: unknown): unknown {
  if (value === undefined) return undefined;
  const structuredCloneFn = (globalThis as { structuredClone?: (v: unknown) => unknown }).structuredClone;
  if (typeof structuredCloneFn === "function") return structuredCloneFn(value);
  return JSON.parse(JSON.stringify(value)) as unknown;
}

/**
 * In-memory adapter for tests and as a non-persistent fallback. Values are cloned on the way
 * in and out, matching IndexedDB isolation so callers cannot mutate stored state by reference.
 */
export function createMemoryAdapter(): ProjectStorageAdapter {
  const map = new Map<string, unknown>();
  return {
    async get(key: string): Promise<unknown> {
      return cloneValue(map.get(key));
    },
    async set(key: string, value: unknown): Promise<void> {
      map.set(key, cloneValue(value));
    },
    async delete(key: string): Promise<void> {
      map.delete(key);
    },
    async keys(): Promise<string[]> {
      return [...map.keys()];
    },
  };
}

/**
 * IndexedDB adapter backed by a single "kv" object store. The database opens lazily on first
 * use; every operation rejects with a clear Error when IndexedDB is unavailable, and write
 * failures (including quota) reject with the original IndexedDB error.
 */
export function createIndexedDbAdapter(dbName: string = DEFAULT_DB_NAME): ProjectStorageAdapter {
  let dbPromise: Promise<IDBDatabase> | null = null;

  function open(): Promise<IDBDatabase> {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      let factory: IDBFactory | undefined;
      try {
        factory = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
      } catch {
        factory = undefined;
      }
      if (!factory) {
        reject(new Error(
          "IndexedDB is not available in this environment, so projects cannot be stored locally. " +
          "Open Music Studio in a browser with IndexedDB enabled (not private/incognito storage-blocked mode).",
        ));
        return;
      }
      let request: IDBOpenDBRequest;
      try {
        request = factory.open(dbName, 1);
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
        return;
      }
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(OBJECT_STORE)) {
          db.createObjectStore(OBJECT_STORE);
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        // Let another tab upgrade/delete the database instead of blocking it forever.
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        db.onclose = () => {
          dbPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => {
        reject(request.error ?? new Error("Could not open the project database."));
      };
      request.onblocked = () => {
        reject(new Error("Opening the project database was blocked by another open tab. Close other Music Studio tabs and retry."));
      };
    });
    // A failed open must not poison later attempts (e.g. after the user leaves private mode).
    dbPromise.catch(() => {
      dbPromise = null;
    });
    return dbPromise;
  }

  function transact<T>(
    mode: IDBTransactionMode,
    makeRequest: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    return open().then(
      (db) =>
        new Promise<T>((resolve, reject) => {
          let request: IDBRequest<T>;
          try {
            const tx = db.transaction(OBJECT_STORE, mode);
            request = makeRequest(tx.objectStore(OBJECT_STORE));
            // Resolve on transaction completion so writes are durable, not just queued.
            tx.oncomplete = () => resolve(request.result);
            tx.onerror = () => reject(tx.error ?? request.error ?? new Error("IndexedDB transaction failed."));
            tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction was aborted."));
          } catch (error) {
            reject(error instanceof Error ? error : new Error(String(error)));
          }
        }),
    );
  }

  return {
    async get(key: string): Promise<unknown> {
      return transact("readonly", (store) => store.get(key));
    },
    async set(key: string, value: unknown): Promise<void> {
      await transact("readwrite", (store) => store.put(value, key));
    },
    async delete(key: string): Promise<void> {
      await transact("readwrite", (store) => store.delete(key));
    },
    async keys(): Promise<string[]> {
      const keys = await transact("readonly", (store) => store.getAllKeys());
      return keys.map((key) => String(key));
    },
  };
}

function isIndexEntry(value: unknown): value is IndexEntry {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry["id"] === "string" && entry["id"] !== "" &&
    typeof entry["name"] === "string" &&
    typeof entry["updatedAt"] === "string" && !Number.isNaN(Date.parse(entry["updatedAt"]))
  );
}

function sortIndex(entries: IndexEntry[]): IndexEntry[] {
  return [...entries].sort((a, b) =>
    a.updatedAt === b.updatedAt ? a.name.localeCompare(b.name) : a.updatedAt < b.updatedAt ? 1 : -1,
  );
}

/** Content identity for snapshot de-duplication: everything except the save timestamp. */
function contentKey(project: MusicProject): string {
  return JSON.stringify({ ...project, updatedAt: "" });
}

export class ProjectStore {
  #adapter: ProjectStorageAdapter;
  #maxSnapshots: number;
  #now: () => Date;

  constructor(
    adapter: ProjectStorageAdapter,
    opts?: { maxSnapshots?: number; now?: () => Date },
  ) {
    this.#adapter = adapter;
    const max = opts?.maxSnapshots;
    this.#maxSnapshots =
      max === undefined || !Number.isFinite(max) ? DEFAULT_MAX_SNAPSHOTS : Math.max(0, Math.floor(max));
    this.#now = opts?.now ?? (() => new Date());
  }

  async #readIndex(): Promise<IndexEntry[]> {
    const raw = await this.#adapter.get(INDEX_KEY);
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    const entries: IndexEntry[] = [];
    for (const item of raw) {
      if (isIndexEntry(item) && !seen.has(item.id)) {
        seen.add(item.id);
        entries.push({ id: item.id, name: item.name, updatedAt: item.updatedAt });
      }
    }
    return entries;
  }

  async #writeIndex(entries: IndexEntry[]): Promise<void> {
    await this.#adapter.set(INDEX_KEY, sortIndex(entries));
  }

  /**
   * Validates, touches, and persists a project; updates the index and appends a version
   * snapshot (capped, newest last; skipped when the content is unchanged since the last
   * snapshot). Throws on an invalid project or an adapter write failure.
   * Returns the saved (touched, clamped) project.
   */
  async save(project: MusicProject): Promise<MusicProject> {
    const result = validateProject(project);
    if (!result.ok) {
      throw new Error(`Cannot save an invalid project: ${result.errors.join(" ")}`);
    }
    const saved = touchProject(result.project, this.#now());
    await this.#adapter.set(projectKey(saved.id), saved);

    if (this.#maxSnapshots > 0) {
      const existing = await this.snapshots(saved.id);
      const last = existing[existing.length - 1];
      if (!last || contentKey(last) !== contentKey(saved)) {
        existing.push(saved);
      }
      await this.#adapter.set(snapshotsKey(saved.id), existing.slice(-this.#maxSnapshots));
    } else {
      await this.#adapter.set(snapshotsKey(saved.id), []);
    }

    const index = (await this.#readIndex()).filter((entry) => entry.id !== saved.id);
    index.push({ id: saved.id, name: saved.name, updatedAt: saved.updatedAt });
    await this.#writeIndex(index);
    return saved;
  }

  /** Loads a project, or null when it is missing or its stored data is corrupted. */
  async load(id: string): Promise<MusicProject | null> {
    const raw = await this.#adapter.get(projectKey(id));
    if (raw === undefined || raw === null) return null;
    const result = validateProject(raw);
    return result.ok ? result.project : null;
  }

  /**
   * Lists saved projects, newest first. The index is reconciled against the stored project
   * keys, so a corrupted/missing index or a crash mid-save self-heals instead of hiding or
   * inventing projects.
   */
  async list(): Promise<Array<{ id: string; name: string; updatedAt: string }>> {
    const [index, allKeys] = await Promise.all([this.#readIndex(), this.#adapter.keys()]);
    const existingIds = new Set(
      allKeys.filter((key) => key.startsWith("project:")).map((key) => key.slice("project:".length)),
    );
    const byId = new Map<string, IndexEntry>();
    for (const entry of index) {
      if (existingIds.has(entry.id)) byId.set(entry.id, entry);
    }
    for (const id of existingIds) {
      if (!byId.has(id)) {
        const project = await this.load(id);
        if (project) {
          byId.set(id, { id: project.id, name: project.name, updatedAt: project.updatedAt });
        }
      }
    }
    const entries = sortIndex([...byId.values()]);
    if (JSON.stringify(entries) !== JSON.stringify(sortIndex(index))) {
      // Best effort: a failed index repair must not fail the listing itself.
      try {
        await this.#writeIndex(entries);
      } catch {
        // The next save/list retries the repair.
      }
    }
    return entries;
  }

  /** Deletes a project, its snapshots, and its index entry. Missing projects are a no-op. */
  async delete(id: string): Promise<void> {
    await this.#adapter.delete(projectKey(id));
    await this.#adapter.delete(snapshotsKey(id));
    const index = (await this.#readIndex()).filter((entry) => entry.id !== id);
    await this.#writeIndex(index);
  }

  /** Duplicates a stored project (" copy" name, fresh id/timestamps) and saves the copy. */
  async duplicate(id: string): Promise<MusicProject | null> {
    const existing = await this.load(id);
    if (!existing) return null;
    return this.save(duplicateProject(existing, this.#now()));
  }

  /** Version snapshots for a project, oldest to newest; corrupted entries are skipped. */
  async snapshots(id: string): Promise<MusicProject[]> {
    const raw = await this.#adapter.get(snapshotsKey(id));
    if (!Array.isArray(raw)) return [];
    const snapshots: MusicProject[] = [];
    for (const item of raw) {
      const result = validateProject(item);
      if (result.ok) snapshots.push(result.project);
    }
    return snapshots;
  }

  /**
   * Restores the snapshot at `index` (0 = oldest) as the current project, appending it as a
   * new snapshot via the normal save path. Returns null for a missing project/snapshot index.
   */
  async restoreSnapshot(id: string, index: number): Promise<MusicProject | null> {
    if (!Number.isInteger(index) || index < 0) return null;
    const snapshots = await this.snapshots(id);
    const snapshot = snapshots[index];
    if (!snapshot) return null;
    return this.save(snapshot);
  }

  /**
   * Writes the crash-recovery autosave slot only: no index entry, no snapshot, and the
   * project's own `updatedAt` is preserved. Throws on an invalid project or write failure.
   */
  async saveAutosave(project: MusicProject): Promise<void> {
    const result = validateProject(project);
    if (!result.ok) {
      throw new Error(`Cannot autosave an invalid project: ${result.errors.join(" ")}`);
    }
    await this.#adapter.set(AUTOSAVE_KEY, result.project);
  }

  /** The autosaved project awaiting recovery, or null when there is none / it is corrupted. */
  async loadAutosave(): Promise<MusicProject | null> {
    const raw = await this.#adapter.get(AUTOSAVE_KEY);
    if (raw === undefined || raw === null) return null;
    const result = validateProject(raw);
    return result.ok ? result.project : null;
  }

  async clearAutosave(): Promise<void> {
    await this.#adapter.delete(AUTOSAVE_KEY);
  }
}

/**
 * Debounced autosaver: coalesces rapid edits into one autosave write of the latest project.
 * `flush()` forces any pending write immediately (and rejects if it fails, after reporting
 * via onStatus); `cancel()` drops a pending write without touching one already in flight.
 * A failed write keeps the project pending so a later flush/schedule retries it.
 */
export function createDebouncedAutosaver(
  store: ProjectStore,
  delayMs: number,
  onStatus?: (s: "pending" | "saving" | "saved" | "error", err?: Error) => void,
): { schedule(project: MusicProject): void; flush(): Promise<void>; cancel(): void } {
  const delay = Number.isFinite(delayMs) ? Math.max(0, delayMs) : 0;
  let pending: MusicProject | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlight: Promise<void> | null = null;

  function clearTimer(): void {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function runSave(): Promise<void> {
    if (inFlight) return inFlight;
    const project = pending;
    if (!project) return Promise.resolve();
    pending = null;
    onStatus?.("saving");
    inFlight = (async () => {
      try {
        await store.saveAutosave(project);
        onStatus?.("saved");
      } catch (error) {
        const err = error instanceof Error ? error : new Error(String(error));
        // Keep the newest unsaved state pending for a retry, unless a newer edit replaced it.
        if (pending === null) pending = project;
        onStatus?.("error", err);
        throw err;
      } finally {
        inFlight = null;
      }
    })();
    return inFlight;
  }

  return {
    schedule(project: MusicProject): void {
      pending = project;
      onStatus?.("pending");
      clearTimer();
      timer = setTimeout(() => {
        timer = null;
        // Timer-triggered failures are reported via onStatus; swallow to avoid
        // an unhandled rejection with no caller to receive it.
        void runSave().catch(() => undefined);
      }, delay);
      const maybeUnref = timer as unknown as { unref?: () => void };
      if (typeof maybeUnref.unref === "function") maybeUnref.unref();
    },
    async flush(): Promise<void> {
      clearTimer();
      // Loop: an edit scheduled while a save was in flight still needs writing.
      while (pending !== null || inFlight !== null) {
        await runSave();
      }
    },
    cancel(): void {
      clearTimer();
      pending = null;
    },
  };
}
