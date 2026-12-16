import { WHISPER_BASE_MODEL } from "@/lib/transcription/whisper-model";

type WhisperSegment = { text: string; start: number; end: number };
type WorkerRequest =
  | { type: "load"; model: ArrayBuffer }
  | { type: "transcribe"; id: number; audio: ArrayBuffer; language: string; translate: boolean }
  | { type: "release" };

type WhisperRuntime = {
  FS: { writeFile(path: string, data: Uint8Array): void; unlink(path: string): void };
  initModel(path: string): boolean;
  releaseModel(): void;
  transcribe(audio: Float32Array, language: string, translate: boolean, threads: number): WhisperSegment[];
};
type WhisperFactory = (options?: Record<string, unknown>) => Promise<WhisperRuntime>;

let modulePromise: Promise<WhisperRuntime> | null = null;
let whisper: WhisperRuntime | null = null;
let busy = false;

async function loadRuntime(): Promise<WhisperRuntime> {
  if (!modulePromise) {
    modulePromise = (async () => {
      const request = new Request(new URL(WHISPER_BASE_MODEL.runtimeUrl, self.location.origin).href);
      const cached = await caches.match(request);
      if (!cached) throw new Error("The on-device Whisper runtime is not installed. Reopen Video to Text and install its dependencies.");
      const source = await cached.text();
      const runtimeBlob = new Blob([source], { type: "text/javascript" });
      const runtimeUrl = URL.createObjectURL(runtimeBlob);
      try {
        const runtimeModule = await import(/* @vite-ignore */ runtimeUrl) as { default?: WhisperFactory };
        const factory = runtimeModule.default;
        if (typeof factory !== "function") throw new Error("The Whisper runtime entry point is invalid.");
        return await factory({ print: () => undefined, printErr: () => undefined });
      } finally {
        URL.revokeObjectURL(runtimeUrl);
      }
    })().catch((error) => {
      modulePromise = null;
      throw error;
    });
  }
  return modulePromise;
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const message = event.data;
  try {
    if (message.type === "load") {
      if (busy) throw new Error("Whisper is currently transcribing another segment.");
      const runtime = await loadRuntime();
      const bytes = new Uint8Array(message.model);
      try {
        runtime.FS.writeFile("/whisper-base-q5_1.bin", bytes);
      } finally {
        bytes.fill(0);
      }
      if (!runtime.initModel("/whisper-base-q5_1.bin")) {
        runtime.FS.unlink("/whisper-base-q5_1.bin");
        throw new Error("Whisper rejected the installed model file.");
      }
      runtime.FS.unlink("/whisper-base-q5_1.bin");
      whisper = runtime;
      self.postMessage({ type: "ready" });
      return;
    }
    if (message.type === "transcribe") {
      if (!whisper || busy) throw new Error("The local Whisper model is not ready.");
      busy = true;
      const audio = new Float32Array(message.audio);
      try {
        const threads = Math.max(1, Math.min(2, Math.floor((navigator.hardwareConcurrency || 2) / 3) || 1));
        const segments = whisper.transcribe(audio, message.language, message.translate, threads);
        self.postMessage({ type: "result", id: message.id, segments });
      } finally {
        audio.fill(0);
        busy = false;
      }
      return;
    }
    if (message.type === "release") {
      if (whisper) whisper.releaseModel();
      whisper = null;
      modulePromise = null;
      self.postMessage({ type: "released" });
    }
  } catch (error) {
    self.postMessage({ type: "error", id: "id" in message ? message.id : undefined, message: error instanceof Error ? error.message : "Local transcription failed." });
  }
};

export {};
