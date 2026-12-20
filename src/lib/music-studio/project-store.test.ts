import test from "node:test";
import assert from "node:assert/strict";
import { createProject } from "./project.ts";
import type { MusicProject } from "./project.ts";
import {
  ProjectStore,
  createDebouncedAutosaver,
  createIndexedDbAdapter,
  createMemoryAdapter,
} from "./project-store.ts";
import type { ProjectStorageAdapter } from "./project-store.ts";

/** Store with a manually advanced clock so timestamps are deterministic. */
function makeStore(opts?: { maxSnapshots?: number }) {
  const adapter = createMemoryAdapter();
  let clockMs = Date.parse("2026-01-01T00:00:00.000Z");
  const store = new ProjectStore(adapter, {
    maxSnapshots: opts?.maxSnapshots,
    now: () => new Date(clockMs),
  });
  return {
    adapter,
    store,
    advance(ms = 60_000) {
      clockMs += ms;
    },
    nowIso: () => new Date(clockMs).toISOString(),
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test("save/load/list/delete round-trip through the memory adapter", async () => {
  const { store, advance, nowIso } = makeStore();
  const alpha = createProject({ name: "Alpha", tempo: 1.2 });
  const savedAlpha = await store.save(alpha);
  assert.equal(savedAlpha.updatedAt, nowIso());
  assert.deepEqual(await store.load(alpha.id), savedAlpha);

  advance();
  const beta = await store.save(createProject({ name: "Beta" }));
  advance();
  const alphaV2 = await store.save({ ...savedAlpha, name: "Alpha (remix)" });

  // Newest first.
  assert.deepEqual(
    (await store.list()).map((entry) => entry.name),
    ["Alpha (remix)", "Beta"],
  );
  assert.equal((await store.load(alpha.id))!.name, "Alpha (remix)");
  assert.equal(alphaV2.id, alpha.id);
  assert.equal(beta.name, "Beta");

  await store.delete(alpha.id);
  assert.equal(await store.load(alpha.id), null);
  assert.deepEqual(await store.snapshots(alpha.id), []);
  assert.deepEqual(
    (await store.list()).map((entry) => entry.name),
    ["Beta"],
  );
  // Deleting again / loading a missing id is a no-op, not an error.
  await store.delete(alpha.id);
  assert.equal(await store.load("missing"), null);
});

test("save clamps values, rejects invalid projects, and write failures propagate", async () => {
  const { store } = makeStore();
  const clamped = await store.save(createProject({ name: "Loud", masterVolume: 999 }));
  assert.equal(clamped.masterVolume, 125);

  await assert.rejects(
    store.save({ ...clamped, tempo: Number.NaN }),
    /invalid project/,
  );

  const failing: ProjectStorageAdapter = {
    get: async () => undefined,
    set: async () => {
      throw new Error("QuotaExceededError: storage full");
    },
    delete: async () => undefined,
    keys: async () => [],
  };
  const failingStore = new ProjectStore(failing);
  await assert.rejects(failingStore.save(createProject()), /QuotaExceededError/);
  await assert.rejects(failingStore.saveAutosave(createProject()), /QuotaExceededError/);
});

test("snapshots are capped, ordered oldest to newest, and de-duplicated", async () => {
  const { store, advance } = makeStore({ maxSnapshots: 3 });
  let project: MusicProject = createProject({ name: "Versioned", tempo: 0.6 });
  for (let version = 0; version < 5; version += 1) {
    project = await store.save({ ...project, tempo: 0.6 + version * 0.1 });
    advance();
  }
  const snapshots = await store.snapshots(project.id);
  assert.equal(snapshots.length, 3);
  assert.deepEqual(
    snapshots.map((snapshot) => Number(snapshot.tempo.toFixed(2))),
    [0.8, 0.9, 1.0],
  );

  // Saving identical content (only the timestamp moves) adds no snapshot,
  // but the stored project's updatedAt still advances.
  const before = (await store.load(project.id))!.updatedAt;
  advance();
  await store.save(project);
  assert.equal((await store.snapshots(project.id)).length, 3);
  assert.ok((await store.load(project.id))!.updatedAt > before);
});

test("restoreSnapshot makes an old version current and appends a snapshot", async () => {
  const { store, advance } = makeStore();
  const v1 = await store.save(createProject({ name: "Take", tempo: 0.8 }));
  advance();
  await store.save({ ...v1, tempo: 1.3 });
  assert.equal((await store.load(v1.id))!.tempo, 1.3);
  assert.equal((await store.snapshots(v1.id)).length, 2);

  advance();
  const restored = await store.restoreSnapshot(v1.id, 0);
  assert.ok(restored);
  assert.equal(restored.tempo, 0.8);
  assert.equal((await store.load(v1.id))!.tempo, 0.8);
  assert.deepEqual(
    (await store.snapshots(v1.id)).map((snapshot) => snapshot.tempo),
    [0.8, 1.3, 0.8],
  );

  assert.equal(await store.restoreSnapshot(v1.id, 99), null);
  assert.equal(await store.restoreSnapshot(v1.id, -1), null);
  assert.equal(await store.restoreSnapshot("missing", 0), null);
});

test("duplicate copies a stored project; missing ids return null", async () => {
  const { store, advance } = makeStore();
  const original = await store.save(createProject({ name: "Original", lyrics: "words" }));
  advance();
  const copy = await store.duplicate(original.id);
  assert.ok(copy);
  assert.notEqual(copy.id, original.id);
  assert.equal(copy.name, "Original copy");
  assert.equal(copy.lyrics, "words");
  assert.deepEqual(
    (await store.list()).map((entry) => entry.name),
    ["Original copy", "Original"],
  );
  assert.equal(await store.duplicate("missing"), null);
});

test("autosave slot supports crash recovery without touching index or snapshots", async () => {
  const { store } = makeStore();
  assert.equal(await store.loadAutosave(), null);

  const draft = createProject({ name: "Unsaved draft", tempo: 0.9 });
  await store.saveAutosave(draft);
  const recovered = await store.loadAutosave();
  assert.deepEqual(recovered, draft);
  // Autosave alone creates no listed project and no snapshot.
  assert.deepEqual(await store.list(), []);
  assert.deepEqual(await store.snapshots(draft.id), []);

  await store.clearAutosave();
  assert.equal(await store.loadAutosave(), null);
});

test("corrupted stored data reads as missing and the index self-heals", async () => {
  const { adapter, store } = makeStore();
  const good = await store.save(createProject({ name: "Survivor" }));

  await adapter.set("project:corrupt", { tempo: "fast" });
  await adapter.set("project:not-an-object", "garbage");
  await adapter.set(`snapshots:${good.id}`, ["garbage", { tempo: "fast" }, null]);
  await adapter.set("autosave", 42);
  await adapter.set("index", "totally broken");

  assert.equal(await store.load("corrupt"), null);
  assert.equal(await store.load("not-an-object"), null);
  assert.deepEqual(await store.snapshots(good.id), []);
  assert.equal(await store.loadAutosave(), null);
  // Index rebuilt from stored project keys; corrupted projects are not invented.
  assert.deepEqual(
    (await store.list()).map((entry) => entry.name),
    ["Survivor"],
  );
  assert.deepEqual(await store.load(good.id), good);
});

test("list reconciles ghost index entries and unindexed projects", async () => {
  const { adapter, store } = makeStore();
  const orphan = createProject({ name: "Orphan" });
  await adapter.set(`project:${orphan.id}`, orphan);
  await adapter.set("index", [
    { id: "ghost", name: "Ghost", updatedAt: "2026-01-03T00:00:00.000Z" },
    { id: 7, name: "Malformed", updatedAt: "2026-01-03T00:00:00.000Z" },
  ]);
  assert.deepEqual(
    (await store.list()).map((entry) => entry.name),
    ["Orphan"],
  );
});

test("memory adapter isolates stored values from caller mutation", async () => {
  const adapter = createMemoryAdapter();
  const value = { nested: { count: 1 } };
  await adapter.set("k", value);
  value.nested.count = 99;
  const read = (await adapter.get("k")) as { nested: { count: number } };
  assert.equal(read.nested.count, 1);
  read.nested.count = 42;
  assert.equal(((await adapter.get("k")) as { nested: { count: number } }).nested.count, 1);
  assert.deepEqual(await adapter.keys(), ["k"]);
  await adapter.delete("k");
  assert.equal(await adapter.get("k"), undefined);
});

test("IndexedDB adapter rejects clearly where IndexedDB is unavailable", async (t) => {
  if ((globalThis as { indexedDB?: unknown }).indexedDB) {
    t.skip("IndexedDB exists in this environment");
    return;
  }
  const adapter = createIndexedDbAdapter("test-db");
  await assert.rejects(adapter.get("anything"), /IndexedDB is not available/);
  await assert.rejects(adapter.set("k", {}), /IndexedDB is not available/);
  await assert.rejects(adapter.keys(), /IndexedDB is not available/);
});

test("debounced autosaver coalesces rapid edits and reports status", async () => {
  const { store } = makeStore();
  const statuses: string[] = [];
  const autosaver = createDebouncedAutosaver(store, 20, (status) => statuses.push(status));

  autosaver.schedule(createProject({ name: "Edit 1" }));
  autosaver.schedule(createProject({ name: "Edit 2" }));
  autosaver.schedule(createProject({ name: "Edit 3" }));
  assert.equal(await store.loadAutosave(), null);

  await sleep(60);
  assert.equal((await store.loadAutosave())!.name, "Edit 3");
  assert.deepEqual(statuses, ["pending", "pending", "pending", "saving", "saved"]);
});

test("debounced autosaver flush forces the write and cancel drops it", async () => {
  const { store } = makeStore();
  const autosaver = createDebouncedAutosaver(store, 10_000);

  autosaver.schedule(createProject({ name: "Flushed" }));
  await autosaver.flush();
  assert.equal((await store.loadAutosave())!.name, "Flushed");

  autosaver.schedule(createProject({ name: "Cancelled" }));
  autosaver.cancel();
  await autosaver.flush();
  assert.equal((await store.loadAutosave())!.name, "Flushed");
});

test("debounced autosaver reports errors, keeps the edit pending, and flush rejects", async () => {
  const inner = createMemoryAdapter();
  let failWrites = true;
  const flaky: ProjectStorageAdapter = {
    get: (key) => inner.get(key),
    set: async (key, value) => {
      if (failWrites) throw new Error("QuotaExceededError: storage full");
      await inner.set(key, value);
    },
    delete: (key) => inner.delete(key),
    keys: () => inner.keys(),
  };
  const store = new ProjectStore(flaky);
  const statuses: string[] = [];
  const errors: string[] = [];
  const autosaver = createDebouncedAutosaver(store, 10_000, (status, err) => {
    statuses.push(status);
    if (err) errors.push(err.message);
  });

  autosaver.schedule(createProject({ name: "Retry me" }));
  await assert.rejects(autosaver.flush(), /QuotaExceededError/);
  assert.deepEqual(statuses, ["pending", "saving", "error"]);
  assert.match(errors[0]!, /QuotaExceededError/);

  // The failed edit stayed pending: once storage recovers, flush writes it.
  failWrites = false;
  await autosaver.flush();
  assert.equal((await store.loadAutosave())!.name, "Retry me");
  assert.deepEqual(statuses, ["pending", "saving", "error", "saving", "saved"]);
});
