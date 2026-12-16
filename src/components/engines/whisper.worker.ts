import { WHISPER_BASE_MODEL } from "@/lib/transcription/whisper-model";

type WhisperSegment = { text: string; start: number; end: number };
type WorkerRequest =
  | { type: "load"; model: ArrayBuffer }
  | { type: "transcribe"; id: number; audio: ArrayBuffer; language: string; translate: boolean; offset: number }
  | { type: "release" };

declare const createWhisperModule: (options?: Record<string, unknown>) => Promise<{
  FS: { writeFile(path: string, data: Uint8Array): void; unlink(path: string): void };
  initModel(path: string): boolean;
  releaseModel(): void;
  transcribe(audio: Float32Array, language: string, translate: boolean, threads: number): WhisperSegment[];
}>;

let modulePromise: ReturnType<typeof createWhisperModule> | null = null;
let whisper: Awaited<ReturnType<typeof createWhisperModule>> | null = null;
let busy = false;

async function loadRuntime() {
  if (!modulePromise) {
    const request = new Request(new URL(WHISPER_BASE_MODEL.runtimeUrl, self.location.origin).href);
    const cached = await caches.match(request);
    if (!cached) throw new Error("The local Whisper runtime is not installed. Open the setup panel and install it first.");
    const source = await cached.text();
    const runtimeBlob = new Blob([source], { type: "text/javascript" });
    const runtimeUrl = URL.createObjectURL(runtimeBlob);
    try {
      importScripts(runtimeUrl);
    } finally {
      URL.revokeObjectURL(runtimeUrl);
    }
    if (typeof createWhisperModule !== "function") throw new Error("The local Whisper runtime could not be initialized.");
    modulePromise = createWhisperModule({ print: () => undefined, printErr: () => undefined });
  }
  whisper = await modulePromise;
  return whisper;
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const message = event.data;
  try {
    if (message.type === "load") {
      if (busy) throw new Error("Whisper is currently transcribing another segment.");
      const runtime = await loadRuntime();
      const bytes = new Uint8Array(message.model);
      runtime.FS.writeFile("/whisper-base-q5_1.bin", bytes);
      bytes.fill(0);
      if (!runtime.initModel("/whisper-base-q5_1.bin")) throw new Error("Whisper rejected the installed model file.");
      runtime.FS.unlink("/whisper-base-q5_1.bin");
      self.postMessage({ type: "ready" });
      return;
    }
    if (message.type === "transcribe") {
      if (!whisper || busy) throw new Error("The local Whisper model is not ready.");
      busy = true;
      const audio = new Float32Array(message.audio);
      try {
        const segments = whisper.transcribe(audio, message.language, message.translate, Math.max(1, Math.min(4, Math.floor((navigator.hardwareConcurrency || 2) / 2))));
        self.postMessage({ type: "result", id: message.id, offset: message.offset, segments });
      } finally {
        audio.fill(0);
        busy = false;
      }
      return;
    }
    if (message.type === "release") {
      if (whisper) {
        whisper.releaseModel();
        whisper = null;
        modulePromise = null;
      }
      self.postMessage({ type: "released" });
    }
  } catch (error) {
    self.postMessage({ type: "error", id: "id" in message ? message.id : undefined, message: error instanceof Error ? error.message : "Local transcription failed." });
  }
};

export {};
