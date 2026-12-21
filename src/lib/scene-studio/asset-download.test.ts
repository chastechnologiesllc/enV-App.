import assert from "node:assert/strict";
import test from "node:test";
import { fetchSceneStudioAsset, SCENE_STUDIO_ASSETS, subscribeModelDownloads, takeModelDownloadProblems } from "./asset-catalog.ts";
import type { ModelDownloadProgress } from "./asset-catalog.ts";

const id = SCENE_STUDIO_ASSETS[0]!.id;
const originalFetch = globalThis.fetch;

function glb(bytes = 32): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(bytes));
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, bytes, true);
  return out;
}

test("a model that downloads is returned and counted", async () => {
  const seen: ModelDownloadProgress[] = [];
  const stop = subscribeModelDownloads((progress) => seen.push(progress));
  globalThis.fetch = (async () => new Response(glb(), { status: 200 })) as typeof fetch;
  try {
    const bytes = await fetchSceneStudioAsset(id);
    assert.equal(bytes?.byteLength, 32);
  } finally {
    stop();
    globalThis.fetch = originalFetch;
  }
  const last = seen[seen.length - 1];
  assert.deepEqual(last, { started: 1, finished: 1 });
  assert.deepEqual(takeModelDownloadProblems(), []);
});

test("a missing model (HTTP 404) is reported with its reason and does not stop later downloads from trying", async () => {
  let calls = 0;
  globalThis.fetch = (async () => { calls++; return new Response("nope", { status: 404 }); }) as typeof fetch;
  try {
    await assert.rejects(fetchSceneStudioAsset(id), /HTTP 404/);
    await assert.rejects(fetchSceneStudioAsset(id), /HTTP 404/);
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(calls, 2);
  assert.deepEqual(takeModelDownloadProblems(), ["The model download returned HTTP 404"]);
  assert.deepEqual(takeModelDownloadProblems(), []);
});

test("a file that is not a model is refused", async () => {
  globalThis.fetch = (async () => new Response(new Uint8Array(40), { status: 200 })) as typeof fetch;
  try {
    await assert.rejects(fetchSceneStudioAsset(id), /not a complete glTF/);
  } finally {
    globalThis.fetch = originalFetch;
  }
  takeModelDownloadProblems();
});

test("after the connection fails, the next models give up at once instead of waiting it out again", async () => {
  let calls = 0;
  globalThis.fetch = (async () => { calls++; throw new TypeError("Failed to fetch"); }) as typeof fetch;
  try {
    await assert.rejects(fetchSceneStudioAsset(id), TypeError);
    assert.equal(calls, 1);
    await assert.rejects(fetchSceneStudioAsset(id), /Not tried again yet/);
    await assert.rejects(fetchSceneStudioAsset(id), /Not tried again yet/);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.deepEqual(takeModelDownloadProblems(), ["the connection to the model server failed"]);
});

test("an id that is not in the library is not fetched at all", async () => {
  let calls = 0;
  globalThis.fetch = (async () => { calls++; return new Response(glb()); }) as typeof fetch;
  try {
    assert.equal(await fetchSceneStudioAsset("library/not_a_real_model"), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(calls, 0);
});
