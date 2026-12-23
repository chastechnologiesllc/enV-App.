/**
 * Runs the depth model for Scene Studio's 2.5D camera. A worker, so the screen keeps responding, and so that ending it
 * gives all of the model's memory back before the video is encoded.
 */
import { fetchBytesBounded } from "../lib/scene-studio/bounded-wait";
import type { DepthModelSpec } from "../lib/scene-studio/depth-model";

export type DepthWorkerRequest =
  | { type: "load"; id: number; model: DepthModelSpec; ortBase: string }
  | { type: "depth"; id: number; data: Float32Array; width: number; height: number };

export type DepthWorkerReply =
  | { type: "progress"; id: number; received: number; total: number }
  | { type: "loaded"; id: number }
  | { type: "depth"; id: number; data: Float32Array; width: number; height: number }
  | { type: "error"; id: number; error: string };

type Tensor = { data: Float32Array; dims: readonly number[] };
type Session = { inputNames: readonly string[]; outputNames: readonly string[]; run: (feeds: Record<string, unknown>) => Promise<Record<string, Tensor>> };
type Ort = {
  Tensor: new (type: string, data: Float32Array, dims: number[]) => unknown;
  InferenceSession: { create: (bytes: Uint8Array, options: Record<string, unknown>) => Promise<Session> };
  env: { wasm: { wasmPaths: string; numThreads: number; proxy: boolean } };
};

const CACHE = "scene-studio-depth-v1";

let ort: Ort | undefined;
let session: Session | undefined;

const reply = (message: DepthWorkerReply, transfer: Transferable[] = []) => self.postMessage(message, { transfer });

/** True when these are exactly the bytes of the pinned file. Without `crypto.subtle` (a plain http page) the size has to do. */
async function sameFile(bytes: Uint8Array, model: DepthModelSpec): Promise<boolean> {
  if (bytes.byteLength !== model.bytes) return false;
  if (!self.crypto?.subtle) return true;
  const digest = new Uint8Array(await self.crypto.subtle.digest("SHA-256", bytes as BufferSource));
  return [...digest].map((b) => b.toString(16).padStart(2, "0")).join("") === model.sha256;
}

async function modelBytes(id: number, model: DepthModelSpec): Promise<Uint8Array> {
  let cache: Cache | undefined;
  try {
    cache = await caches.open(CACHE);
    const kept = await cache.match(model.url);
    if (kept) {
      const bytes = new Uint8Array(await kept.arrayBuffer());
      if (await sameFile(bytes, model)) return bytes;
      await cache.delete(model.url);
    }
  } catch {
    /* no cache here: download every time */
  }
  let told = 0;
  let refused = "";
  const bytes = await fetchBytesBounded(
    model.url,
    { mode: "cors", credentials: "omit" },
    { connectMs: 30_000, stallMs: 45_000, totalMs: 15 * 60_000, maxBytes: model.bytes + 1024 },
    (response) => {
      if (response.ok) return;
      refused = `the model server answered HTTP ${response.status}`;
      throw new Error(refused);
    },
    undefined,
    (received) => {
      if (received - told < 1_000_000 && received < model.bytes) return;
      told = received;
      reply({ type: "progress", id, received, total: model.bytes });
    },
  ).catch((error: unknown) => {
    // the browser's own words for this ("Failed to fetch") help nobody
    throw new Error(refused || `the model could not be downloaded${self.navigator.onLine === false ? " because this device is offline" : "; check the connection"}`, { cause: error });
  });
  if (!(await sameFile(bytes, model))) throw new Error("the downloaded model file is damaged");
  try {
    await cache?.put(model.url, new Response(bytes as BodyInit, { headers: { "content-type": "application/octet-stream" } }));
  } catch {
    /* storage is full: it works this time and is downloaded again next time */
  }
  return bytes;
}

self.onmessage = async (event: MessageEvent<DepthWorkerRequest>) => {
  const message = event.data;
  try {
    if (message.type === "load") {
      try {
        ort = (await import(/* @vite-ignore */ `${message.ortBase}ort.wasm.min.mjs`)) as Ort;
      } catch (error) {
        throw new Error("the model runtime could not be downloaded; check the connection", { cause: error });
      }
      ort.env.wasm.wasmPaths = message.ortBase;
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.proxy = false;
      const bytes = await modelBytes(message.id, message.model);
      // no memory arena: it would keep the largest amount ever used, which a small phone cannot spare
      session = await ort.InferenceSession.create(bytes, { executionProviders: ["wasm"], graphOptimizationLevel: "all", enableCpuMemArena: false, enableMemPattern: false });
      reply({ type: "loaded", id: message.id });
      return;
    }
    if (!ort || !session) throw new Error("the depth model is not loaded");
    const output = await session.run({ [session.inputNames[0]]: new ort.Tensor("float32", message.data, [1, 3, message.height, message.width]) });
    const result = output[session.outputNames[0]];
    const height = result?.dims[result.dims.length - 2] ?? 0;
    const width = result?.dims[result.dims.length - 1] ?? 0;
    if (!result || !(width > 0) || !(height > 0) || result.data.length !== width * height) throw new Error("the depth model returned an unsupported output");
    const data = new Float32Array(result.data);
    reply({ type: "depth", id: message.id, data, width, height }, [data.buffer]);
  } catch (error) {
    reply({ type: "error", id: message.id, error: error instanceof Error ? error.message : "the depth model could not run on this device" });
  }
};
