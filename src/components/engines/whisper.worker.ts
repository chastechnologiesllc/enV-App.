import { WHISPER_TINY_MODEL } from "@/lib/transcription/whisper-model-config";

type WhisperSegment = { text: string; start: number; end: number };
type WorkerRequest =
  | { type: "load"; model: ArrayBuffer }
  | { type: "transcribe"; id: number; audio: ArrayBuffer; language: string; translate: boolean }
  | { type: "release" };

type WhisperRuntime = {
  FS: { writeFile(path: string, data: Uint8Array): void; unlink(path: string): void };
  initModel(path: string): boolean;
  releaseModel(): void;
  transcribe(audio: Float32Array, language: string, translate: boolean): WhisperSegment[];
};
type WhisperFactory = (options?: Record<string, unknown>) => Promise<WhisperRuntime>;

let modulePromise: Promise<WhisperRuntime> | null = null;
let whisper: WhisperRuntime | null = null;
let busy = false;

async function loadRuntime(): Promise<WhisperRuntime> {
  if (!modulePromise) {
    modulePromise = (async () => {
      const runtimeUrl = new URL(WHISPER_TINY_MODEL.runtimeUrl, self.location.origin).href;
      // Import the version-pinned same-origin runtime directly. This avoids
      // blob: script execution and therefore does not require weakening CSP.
      const runtimeModule = await import(/* @vite-ignore */ runtimeUrl) as { default?: WhisperFactory };
      const factory = runtimeModule.default;
      if (typeof factory !== "function") throw new Error("The Whisper runtime entry point is invalid.");
      return await factory({ print: () => undefined, printErr: () => undefined });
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
        runtime.FS.writeFile("/whisper-tiny-q5_1.bin", bytes);
      } finally {
        bytes.fill(0);
      }
      if (!runtime.initModel("/whisper-tiny-q5_1.bin")) {
        runtime.FS.unlink("/whisper-tiny-q5_1.bin");
        throw new Error("Whisper rejected the installed model file.");
      }
      runtime.FS.unlink("/whisper-tiny-q5_1.bin");
      whisper = runtime;
      self.postMessage({ type: "ready" });
      return;
    }
    if (message.type === "transcribe") {
      if (!whisper || busy) throw new Error("The local Whisper model is not ready.");
      const maxAudioBytes = WHISPER_TINY_MODEL.chunkSeconds * 16_000 * Float32Array.BYTES_PER_ELEMENT;
      if (message.audio.byteLength === 0 || message.audio.byteLength > maxAudioBytes) {
        throw new Error("The audio segment is too large for low-memory transcription. Try the video again.");
      }
      busy = true;
      const audio = new Float32Array(message.audio);
      try {
        const segments = whisper.transcribe(audio, message.language, message.translate);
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
