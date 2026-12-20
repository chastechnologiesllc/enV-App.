import assert from "node:assert/strict";
import test from "node:test";
import { createFfmpegAdapter, isFfmpegConfigured, configureFfmpegRunner, createServerMediaAdapter, readMediaAuthorizationJson } from "./media-backends.ts";

test("FFmpeg adapter stays unavailable until a real runner is configured", async () => {
  configureFfmpegRunner(null);
  assert.equal(isFfmpegConfigured(), false);
  const adapter = createFfmpegAdapter();
  assert.equal(await adapter.canHandle({ id: "x", toolId: "test", operation: "ffmpeg:mp4" }), false);
});

test("FFmpeg adapter delegates to the configured runner", async () => {
  configureFfmpegRunner({
    run: async (_request, _signal, onProgress) => {
      onProgress(100);
      return new Blob(["ok"], { type: "video/webm" });
    },
  });
  const adapter = createFfmpegAdapter();
  assert.equal(await adapter.canHandle({ id: "x", toolId: "test", operation: "ffmpeg:webm" }), true);
  const result = await adapter.execute({ id: "x", toolId: "test", operation: "ffmpeg:webm", params: { input: new Blob(["input"]) } }, new AbortController().signal, () => {});
  assert.equal(result.type, "video/webm");
  configureFfmpegRunner(null);
});

test("small server media jobs stay on the same-origin gateway without a direct upload grant", async () => {
  const previousFetch = globalThis.fetch;
  let requestUrl = "";
  let uploadHeaders: HeadersInit | undefined;
  globalThis.fetch = async (input, init) => {
    requestUrl = String(input);
    uploadHeaders = init?.headers as HeadersInit;
    return new Response(new Blob(["done"], { type: "audio/webm" }), { status: 200 });
  };
  try {
    const adapter = createServerMediaAdapter();
    const result = await adapter.execute({
      id: "small-upload",
      toolId: "extract-test",
      operation: "server-media:audio-to-wav",
      params: { input: new Blob(["small audio"]), fileName: "small.webm" },
    }, new AbortController().signal, () => {});
    assert.equal(result.type, "audio/webm");
    assert.match(requestUrl, /\/api\/backend\/media$/);
    assert.equal(new Headers(uploadHeaders).has("x-env-media-upload-token"), false);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("server media adapter strips binary fields before serializing params", async () => {
  const previousFetch = globalThis.fetch;
  let received = "";
  let directHeaders: HeadersInit | undefined;
  let uploadedSize = 0;
  let requests = 0;
  globalThis.fetch = async (input, init) => {
    requests++;
    if (String(input).includes("/api/backend/media-upload-token")) {
      return new Response(JSON.stringify({
        endpoint: "https://env-q3mq.onrender.com/media",
        token: "signed-short-lived-token",
        maxFileBytes: 50 * 1024 * 1024,
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    directHeaders = init?.headers as HeadersInit;
    const form = init?.body as FormData;
    received = String(form.get("params"));
    uploadedSize = (form.get("file") as File).size;
    return new Response(new Blob(["done"], { type: "video/mp4" }), { status: 200 });
  };
  try {
    const adapter = createServerMediaAdapter();
    assert.equal(await adapter.canHandle({ id: "x", toolId: "test", operation: "server-media:video-to-mp4" }), true);
    const largeInput = new Blob([new Uint8Array(5 * 1024 * 1024)], { type: "video/mp4" });
    const result = await adapter.execute({ id: "x", toolId: "test", operation: "server-media:video-to-mp4", params: { input: largeInput, file: new Blob(["input"]), fileName: "a.mp4", crf: 28 } }, new AbortController().signal, () => {});
    assert.equal(result.type, "video/mp4");
    assert.equal(requests, 2, "authorization and file upload must be separate requests");
    assert.equal(uploadedSize, 5 * 1024 * 1024, "files larger than the Vercel gateway limit must be uploaded directly");
    assert.equal(new Headers(directHeaders).get("x-env-media-upload-token"), "signed-short-lived-token");
    const params = JSON.parse(received);
    assert.deepEqual(params, { crf: 28 });
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("media authorization reader safely handles empty and malformed 2xx bodies", async () => {
  assert.equal(await readMediaAuthorizationJson(new Response("", { status: 200 })), null);
  assert.equal(await readMediaAuthorizationJson(new Response("<html>proxy error</html>", { status: 200 })), null);
  assert.equal(await readMediaAuthorizationJson(new Response("{", { status: 200 })), null);
});

test("media authorization reader consumes valid and error JSON bodies only once", async () => {
  const grant = new Response(JSON.stringify({ endpoint: "https://media.example/media", token: "one-time-token" }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
  assert.deepEqual(await readMediaAuthorizationJson(grant), {
    endpoint: "https://media.example/media",
    token: "one-time-token",
  });
  const failure = new Response(JSON.stringify({ error: "Processor is not configured" }), {
    status: 503,
    headers: { "content-type": "application/json" },
  });
  assert.deepEqual(await readMediaAuthorizationJson(failure), { error: "Processor is not configured" });
});
