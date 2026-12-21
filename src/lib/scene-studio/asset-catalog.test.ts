import test from "node:test";
import assert from "node:assert/strict";
import { closeSync, openSync, readSync, readdirSync, statSync } from "node:fs";
import {
  SCENE_STUDIO_ASSET_COMMIT,
  SCENE_STUDIO_ASSET_COUNT,
  SCENE_STUDIO_ASSETS,
  fetchSceneStudioAsset,
  getSceneStudioAsset,
  isValidSceneStudioGlb,
  sceneStudioAssetFile,
  sceneStudioAssetLabel,
  sceneStudioAssetUrl,
  searchSceneStudioAssets,
  sceneStudioAssetForNoun,
  sceneStudioPromptNouns,
} from "./asset-catalog.ts";

test("the on-demand model catalogue exposes all indexed models with unique safe ids", () => {
  assert.equal(SCENE_STUDIO_ASSET_COUNT, 1325);
  assert.equal(SCENE_STUDIO_ASSETS.length, 1325);
  const ids = SCENE_STUDIO_ASSETS.map((entry) => entry.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.every((id) => /^library\/[a-z0-9][a-z0-9_]*$/.test(id)));
});

test("asset search finds people, nature and animal-pack models", () => {
  assert.ok(searchSceneStudioAssets("human").some((entry) => entry.id === "library/people_human_01"));
  assert.ok(searchSceneStudioAssets("birch tree").some((entry) => entry.id === "library/nature_batch2_0001_birchtree_1"));
  assert.ok(searchSceneStudioAssets("horse").some((entry) => entry.id === "library/nature_batch2_0392_horse"));
  assert.ok(searchSceneStudioAssets("dog").some((entry) => entry.id === "library/nature_batch2_0395_pug"));
  assert.equal(searchSceneStudioAssets("car").length, 0, "car must not match carrot or other partial words");
  assert.ok(sceneStudioAssetForNoun("chair")?.id.includes("chair"));
  assert.ok(sceneStudioAssetForNoun("horse")?.id.includes("horse"));
  assert.ok(sceneStudioAssetForNoun("animal")?.id.includes("cow") || sceneStudioAssetForNoun("animal")?.id.includes("horse"));
  const promptNouns = sceneStudioPromptNouns(new Set(["tree", "girl"]));
  assert.ok(promptNouns.some((entry) => entry.words.includes("chair")));
  assert.ok(promptNouns.some((entry) => entry.words.includes("balcony")));
  for (const noun of promptNouns) assert.ok(sceneStudioAssetForNoun(noun.assetQuery), noun.id + " must resolve to a registered GLB");
  assert.ok(sceneStudioAssetForNoun("windowshutter"));
  assert.ok(sceneStudioAssetForNoun("frontsupport"));
  assert.ok(sceneStudioAssetForNoun("drawer"));
  assert.ok(sceneStudioAssetForNoun("cactus"));
  assert.ok(sceneStudioAssetForNoun("debris"));
  assert.ok(searchSceneStudioAssets("", 12).length <= 12);
});

test("all six human files remain available, but only verified full-body rigs can represent people", () => {
  const humanFiles = SCENE_STUDIO_ASSETS.filter((entry) => /^library\/people_human_0[1-6]$/.test(entry.id));
  assert.equal(humanFiles.length, 6, "do not discard any of the six imported GLBs");
  assert.deepEqual(
    humanFiles.map((entry) => [entry.id, entry.role]),
    [
      ["library/people_human_01", "humanoid-body"],
      ["library/people_human_02", "humanoid-body"],
      ["library/people_human_03", "static-human-component"],
      ["library/people_human_04", "static-human-component"],
      ["library/people_human_05", "static-human-component"],
      ["library/people_human_06", "static-human-component"],
    ],
  );
  assert.equal(sceneStudioAssetForNoun("human", 0)?.id, "library/people_human_01");
  assert.equal(sceneStudioAssetForNoun("human", 1)?.id, "library/people_human_02");
  assert.equal(sceneStudioAssetForNoun("human", 5)?.id, "library/people_human_02");
  assert.equal(sceneStudioAssetForNoun("girl")?.id, "library/people_human_02");
  assert.equal(sceneStudioAssetForNoun("woman")?.id, "library/people_human_02");
  assert.equal(sceneStudioAssetForNoun("boy")?.id, "library/people_human_01");
  assert.equal(sceneStudioAssetForNoun("man")?.id, "library/people_human_01");
  assert.match(sceneStudioAssetLabel(getSceneStudioAsset("library/people_human_03")!), /static character part/i);
});

test("model ids map only to committed GLBs at the pinned commit", () => {
  const id = "library/nature_batch2_0001_birchtree_1";
  assert.equal(sceneStudioAssetFile(id), "nature_batch2_0001_birchtree_1.glb");
  assert.equal(sceneStudioAssetFile("library/../../secret"), null);
  assert.equal(sceneStudioAssetFile("library/not-in-the-catalog"), null);
  assert.equal(SCENE_STUDIO_ASSET_COMMIT, "97baabbd00e3fb4786e49fff86c28345b2f05f26");
  assert.equal(
    sceneStudioAssetUrl(id),
    "https://raw.githubusercontent.com/exploreofficialzz-star/enV/" + SCENE_STUDIO_ASSET_COMMIT + "/training/data/env-assets/converted/nature_batch2_0001_birchtree_1.glb",
  );
  assert.equal(sceneStudioAssetLabel(getSceneStudioAsset(id)!), "Birch Tree 1");
});

test("GLB validation rejects partial and non-binary content and accepts a complete GLB 2.0 header", () => {
  assert.equal(isValidSceneStudioGlb(new Uint8Array(11)), false);
  const bytes = new Uint8Array(12);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, 12, true);
  assert.equal(isValidSceneStudioGlb(bytes), true);
  view.setUint32(8, 13, true);
  assert.equal(isValidSceneStudioGlb(bytes), false);
});

test("cancelling a model download aborts its request and leaves the next build free to retry", async () => {
  const originalFetch = globalThis.fetch;
  const id = "library/nature_batch2_0001_birchtree_1";
  const bytes = new Uint8Array(12);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, 12, true);
  let calls = 0;
  let cancelledRequestSignal: AbortSignal | null | undefined;
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    calls += 1;
    if (calls === 1) {
      cancelledRequestSignal = init?.signal;
      return new Promise<Response>((_resolve, reject) => {
        cancelledRequestSignal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
      });
    }
    return new Response(bytes, { status: 200 });
  }) as typeof fetch;

  try {
    const controller = new AbortController();
    const pending = fetchSceneStudioAsset(id, controller.signal);
    controller.abort();
    await assert.rejects(pending, (error: unknown) => error instanceof Error && error.name === "AbortError");
    assert.equal(cancelledRequestSignal?.aborted, true);
    assert.deepEqual([...(await fetchSceneStudioAsset(id)) ?? []], [...bytes]);
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("every catalogue model has a committed GLB 2.0 file within the renderer's per-model limit", () => {
  const directory = new URL("../../../training/data/env-assets/converted/", import.meta.url);
  const files = readdirSync(directory).filter((name) => name.endsWith(".glb"));
  assert.equal(files.length, SCENE_STUDIO_ASSET_COUNT);
  const maxModelBytes = 64 * 1024 * 1024;

  for (const asset of SCENE_STUDIO_ASSETS) {
    const filename = sceneStudioAssetFile(asset.id);
    assert.ok(filename, asset.id);
    assert.ok(files.includes(filename), asset.id);

    const path = new URL(filename, directory);
    const size = statSync(path).size;
    assert.ok(size >= 12, asset.id);
    assert.ok(size <= maxModelBytes, asset.id);

    const descriptor = openSync(path, "r");
    try {
      const header = Buffer.alloc(12);
      assert.equal(readSync(descriptor, header, 0, header.length, 0), header.length, asset.id);
      assert.equal(header.toString("ascii", 0, 4), "glTF", asset.id);
      assert.equal(header.readUInt32LE(4), 2, asset.id);
      assert.equal(header.readUInt32LE(8), size, asset.id);
    } finally {
      closeSync(descriptor);
    }
  }
});
