import { Download, FileText, Languages, RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";
import { useToolExecutionTelemetry } from "@/components/tools/tool-execution-context";
import { Button } from "@/components/ui/button";
import { ErrorBanner } from "@/components/tools/error-banner";
import { FileDropzone } from "@/components/tools/file-dropzone";
import { downloadBlob } from "@/lib/utils";
import { installWhisperModel, isWhisperModelInstalled, loadWhisperModelBytes } from "@/lib/transcription/whisper-model";
import { WHISPER_CAPTURE_WORKLET_URL } from "./whisper-audio-capture.worklet";

type Segment = { text: string; start: number; end: number };

function friendlyTranscriptionError(cause: unknown, fallback: string): string {
  const message = cause instanceof Error ? cause.message : String(cause ?? "");
  if (cause instanceof RangeError || /out of memory|cannot allocate|allocation failed|memory access out of bounds|webassembly.*memory|memory.*wasm/i.test(message)) {
    return "This phone ran out of working memory while processing the video. Close other apps and browser tabs, then try again.";
  }
  if (/quota|not enough free storage|not enough available device storage|indexeddb.*quota/i.test(message)) {
    return "Not enough free storage to install dependencies. Free some space and try again.";
  }
  if (/does not support secure offline storage|required for local transcription/i.test(message)) {
    return "This browser cannot install the required files. Update your browser and try again.";
  }
  if (/unsupported.*format|no decodable audio|no audio track/i.test(message)) {
    return "This video has no readable audio track or uses an unsupported format.";
  }
  if (/network|fetch|download|connection/i.test(message)) {
    return "Download failed. Check your connection and try again.";
  }
  if (/runtime|service worker|installer|dependency|integrity|activation|cache/i.test(message)) {
    return "Could not prepare the required files. Refresh this page and try again.";
  }
  if (/video|decode|media/i.test(message)) {
    return "This video could not be opened.";
  }
  return fallback;
}
type WorkerResponse =
  | { type: "ready" }
  | { type: "released" }
  | { type: "result"; id: number; segments: Segment[] }
  | { type: "error"; id?: number; message: string };

function workerRequest<T extends WorkerResponse["type"]>(worker: Worker, message: object, transfer: Transferable[], expected: T, id?: number, timeoutMs = 0): Promise<Extract<WorkerResponse, { type: T }>> {
  return new Promise((resolve, reject) => {
    let timeout: number | undefined;
    const listener = (event: MessageEvent<WorkerResponse>) => {
      const data = event.data;
      if (data.type === "error" && (data.id === undefined || id === undefined || data.id === id)) {
        cleanup();
        reject(new Error(data.message));
      } else if (data.type === expected && (id === undefined || !("id" in data) || data.id === id)) {
        cleanup();
        resolve(data as Extract<WorkerResponse, { type: T }>);
      }
    };
    const onWorkerError = (event: ErrorEvent) => {
      event.preventDefault();
      cleanup();
      reject(new Error(event.message || "The local Whisper worker stopped unexpectedly."));
    };
    const onMessageError = () => {
      cleanup();
      reject(new Error("The local Whisper worker returned an unreadable response."));
    };
    const cleanup = () => {
      if (timeout !== undefined) window.clearTimeout(timeout);
      worker.removeEventListener("message", listener);
      worker.removeEventListener("error", onWorkerError);
      worker.removeEventListener("messageerror", onMessageError);
    };
    worker.addEventListener("message", listener);
    worker.addEventListener("error", onWorkerError);
    worker.addEventListener("messageerror", onMessageError);
    if (timeoutMs > 0) {
      timeout = window.setTimeout(() => {
        cleanup();
        reject(new Error("The local Whisper runtime did not release cleanly."));
      }, timeoutMs);
    }
    try {
      worker.postMessage(message, transfer);
    } catch (cause) {
      cleanup();
      reject(cause instanceof Error ? cause : new Error("The local Whisper worker request could not be sent."));
    }
  });
}

function stamp(seconds: number) {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor(ms % 3_600_000 / 60_000);
  const s = Math.floor(ms % 60_000 / 1000);
  return [h, m, s].map(value => String(value).padStart(2, "0")).join(":") + "," + String(ms % 1000).padStart(3, "0");
}

export function LocalWhisperVideoToTextEngine() {
  const [file, setFile] = useState<File | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null);
  const [language, setLanguage] = useState("auto");
  const [translate, setTranslate] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [installProgress, setInstallProgress] = useState(0);
  const [transcribing, setTranscribing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [output, setOutput] = useState("");
  const [resultBlob, setResultBlob] = useState<Blob | null>(null);
  const telemetry = useToolExecutionTelemetry();

  useEffect(() => {
    if (!file) {
      setVideoPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setVideoPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    let active = true;
    void isWhisperModelInstalled().then(ready => {
      if (!active) return;
      setInstalled(ready);
      setDialog(!ready);
    }).catch(() => { if (active) setDialog(true); });
    return () => { active = false; };
  }, []);

  const install = async () => {
    setInstalling(true);
    setError(null);
    try {
      setInstallProgress(0);
      await installWhisperModel({ onProgress: setInstallProgress });
      setInstalled(true);
      setError(null);
      setDialog(false);
    } catch (cause) {
      setError(friendlyTranscriptionError(cause, "Could not install dependencies. Please try again."));
      setDialog(true);
    } finally {
      setInstalling(false);
    }
  };

  const transcribe = async () => {
    if (!file) return;
    if (!installed) { setDialog(true); return; }
    setTranscribing(true);
    setError(null);
    setOutput("");
    setResultBlob(null);
    setProgress(0);
    let failed = false;
    let worker: Worker | null = null;
    let video: HTMLVideoElement | null = null;
    let context: AudioContext | null = null;
    let contextResume: Promise<void> | null = null;
    let mediaSource: MediaElementAudioSourceNode | null = null;
    let capture: AudioWorkletNode | null = null;
    let mutedOutput: GainNode | null = null;
    let mediaUrl: string | null = null;
    let samplesProcessed = 0;
    let nextId = 0;
    let queue: Promise<void> = Promise.resolve();
    const lines: string[] = [];
    try {
      if (!("AudioWorkletNode" in window) || !("audioWorklet" in AudioContext.prototype)) {
        throw new Error("This browser does not support the local audio-processing runtime required by Video to Text.");
      }
      // Unlock the local media decoder while this action still has the user's
      // interaction context; the expensive model loading happens afterwards.
      try {
        context = new AudioContext({ sampleRate: 16_000 });
      } catch {
        // Some mobile audio devices reject a requested rate; the worklet can
        // still resample from the browser's native rate.
        context = new AudioContext();
      }
      contextResume = context.resume();
      worker = new Worker(new URL("./whisper.worker.ts", import.meta.url), { type: "module", name: "env-local-whisper" });
      const model = await loadWhisperModelBytes();
      await workerRequest(worker, { type: "load", model }, [model], "ready");

      video = document.createElement("video");
      video.preload = "metadata";
      video.playsInline = true;
      // Some browsers pass silence to Web Audio when the media element is muted.
      // The downstream GainNode remains at zero, so audio stays inaudible to speakers.
      video.muted = false;
      video.src = mediaUrl = URL.createObjectURL(file);
      video.style.cssText = "position:fixed;left:-10000px;top:0;width:2px;height:2px;opacity:0;pointer-events:none";
      document.body.appendChild(video);

      await contextResume;
      await context.audioWorklet.addModule(WHISPER_CAPTURE_WORKLET_URL);
      mediaSource = context.createMediaElementSource(video);
      // Use bounded ten-second buffers, including browsers without deviceMemory.
      // The worker processes one transferred segment at a time.
      const chunkSeconds = 10;
      capture = new AudioWorkletNode(context, "env-whisper-capture", {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        processorOptions: { chunkSeconds },
      });
      mutedOutput = context.createGain();
      mutedOutput.gain.value = 0;
      mediaSource.connect(capture);
      capture.connect(mutedOutput);
      mutedOutput.connect(context.destination);

      const duration = await new Promise<number>((resolve, reject) => {
        video!.addEventListener("loadedmetadata", () => resolve(Number.isFinite(video!.duration) ? video!.duration : 0), { once: true });
        video!.addEventListener("error", () => reject(new Error("The selected video could not be decoded by this browser.")), { once: true });
        video!.load();
      });

      await new Promise<void>((resolve, reject) => {
        let ended = false;
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          void queue.then(() => lines.length ? resolve() : reject(new Error("No speech segments were returned. The video may not contain audio.")), reject);
        };
        capture!.port.onmessage = (event: MessageEvent<{ type: string; samples?: Float32Array }>) => {
          if (event.data.type === "audio" && event.data.samples) {
            const chunk = event.data.samples;
            video!.pause();
            const offset = samplesProcessed / 16_000;
            samplesProcessed += chunk.length;
            const id = ++nextId;
            queue = queue.then(async () => {
              const buffer = chunk.buffer as ArrayBuffer;
              const response = await workerRequest(worker!, {
                type: "transcribe", id, audio: buffer, language: language.trim() || "auto", translate,
              }, [buffer], "result", id);
              for (const segment of response.segments) {
                const text = segment.text.trim();
                if (text) lines.push(`[${stamp(offset + segment.start)} --> ${stamp(offset + segment.end)}] ${text}`);
              }
              setProgress(duration > 0 ? Math.min(99, Math.round(video!.currentTime / duration * 100)) : 0);
              if (!ended) {
                capture!.port.postMessage({ type: "resume" });
                await video!.play();
              }
            });
            queue.catch(cause => { video!.pause(); reject(cause); });
          } else if (event.data.type === "flush-done") {
            finish();
          }
        };
        video!.addEventListener("ended", () => {
          ended = true;
          capture!.port.postMessage({ type: "flush" });
        }, { once: true });
        video!.addEventListener("error", () => reject(new Error("The video stopped before its audio could be completely decoded.")), { once: true });
        void video!.play().catch(reject);
      });

      const text = lines.join("\n");
      setOutput(text);
      setResultBlob(new Blob([text + "\n"], { type: "text/plain;charset=utf-8" }));
      setProgress(100);
    } catch (cause) {
      failed = true;
      setError(friendlyTranscriptionError(cause, "Transcription failed. Please try again."));
    } finally {
      try { capture?.disconnect(); mediaSource?.disconnect(); mutedOutput?.disconnect(); } catch { /* Audio graph may already be closed. */ }
      if (video) { video.pause(); video.removeAttribute("src"); video.load(); video.remove(); }
      if (context && context.state !== "closed") await context.close().catch(() => undefined);
      if (mediaUrl) URL.revokeObjectURL(mediaUrl);
      if (worker) {
        // Release Whisper's native context before terminating its worker so
        // WebAssembly weights and inference buffers are freed deterministically.
        try { await workerRequest(worker, { type: "release" }, [], "released", undefined, 1_000); } catch { /* Worker may already have failed or timed out. */ }
        worker.terminate();
      }
      setTranscribing(false);
      telemetry?.finish(failed ? "failure" : "success", failed ? "LOCAL_TRANSCRIPTION_FAILED" : undefined);
    }
  };

  const reset = () => {
    setFile(null); setLanguage("auto"); setTranslate(false);
    setError(null); setOutput(""); setResultBlob(null); setProgress(0);
  };

  return <div className="relative isolate space-y-5">
    {dialog ? <div className="absolute inset-0 z-30 flex items-start justify-center rounded-2xl bg-black/35 px-3 py-4 backdrop-blur-[2px] sm:px-4" role="presentation">
      <section role="dialog" aria-modal="true" aria-labelledby="whisper-install-title" className="w-full max-w-sm rounded-2xl border border-border bg-surface p-4 shadow-xl">
        <h2 id="whisper-install-title" className="text-base font-semibold">Install dependencies</h2>
        {error ? <div className="mt-3"><ErrorBanner message={error} /></div> : null}
        {installing ? <div className="mt-4" role="status" aria-live="polite">
          <div className="mb-2 flex justify-between text-xs text-muted"><span>Installing dependencies</span><span className="tabular-nums">{installProgress}%</span></div>
          <div className="h-2 overflow-hidden rounded-full bg-border"><div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${installProgress}%` }} /></div>
        </div> : null}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" disabled={installing} onClick={() => setDialog(false)}>Not now</Button>
          <Button disabled={installing} onClick={() => void install()}>{installing ? `Installing… ${installProgress}%` : "Install"}</Button>
        </div>
      </section>
    </div> : null}

    <section className="rounded-2xl border border-border bg-surface p-4 shadow-sm sm:p-5">
      <FileDropzone accept="video/*,.mp4,.webm,.mov,.m4v,.ogv" disabled={transcribing} label="Drop video here or browse" hint="MP4, WebM, MOV, M4V or OGV" onFiles={files => { setFile(files[0] ?? null); setOutput(""); setResultBlob(null); setError(null); }} />
      {videoPreviewUrl ? <div className="mt-3 overflow-hidden rounded-xl border border-border bg-black"><video key={videoPreviewUrl} src={videoPreviewUrl} controls playsInline preload="metadata" className="aspect-video w-full object-contain" aria-label="Video preview" /></div> : null}
    </section>
    <section className="rounded-2xl border border-border bg-surface p-4 shadow-sm sm:p-5">
      <div className="mb-4 flex items-center gap-2"><Languages className="size-4 text-accent" aria-hidden="true" /><h2 className="text-sm font-semibold">Transcription options</h2></div>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <label className="block text-sm font-medium">Spoken language<input className="mt-1.5 h-11 w-full rounded-lg border border-border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-accent" value={language} onChange={event => setLanguage(event.target.value)} placeholder="auto or en" disabled={transcribing} /><span className="mt-1.5 block text-xs font-normal text-muted">Use auto for automatic language detection.</span></label>
        <label className="flex min-h-11 items-center gap-2 rounded-lg border border-border px-3 text-sm"><input type="checkbox" checked={translate} onChange={event => setTranslate(event.target.checked)} disabled={transcribing} className="size-4 accent-[var(--accent)]" />Translate to English</label>
      </div>
    </section>
    {transcribing ? <div className="rounded-xl border border-border bg-surface-2 p-3"><div className="flex items-center justify-between text-xs text-muted"><span>Transcribing video</span><span className="tabular-nums">{progress}%</span></div><div className="mt-2 h-2 overflow-hidden rounded-full bg-border"><div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${progress}%` }} /></div></div> : null}
    <ErrorBanner message={dialog ? null : error} />
    <div className="flex flex-wrap gap-2"><Button onClick={() => void transcribe()} disabled={transcribing || !file || !installed}>{transcribing ? "Transcribing…" : "Transcribe video"}</Button>{resultBlob ? <Button variant="outline" onClick={() => downloadBlob(resultBlob, `${file?.name.replace(/\.[^.]+$/, "") || "transcript"}.txt`)}><Download aria-hidden="true" />Download TXT</Button> : null}<Button variant="ghost" onClick={reset} disabled={transcribing}><RotateCcw aria-hidden="true" />Reset</Button>{!installed ? <Button variant="outline" onClick={() => setDialog(true)}>Install dependencies</Button> : null}</div>
    {output ? <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-sm"><div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3"><div className="flex items-center gap-2"><FileText className="size-4 text-accent" aria-hidden="true" /><h2 className="text-sm font-semibold">Transcript</h2></div><span className="text-xs text-muted">TXT · timestamped</span></div><pre className="max-h-[32rem] overflow-auto whitespace-pre-wrap p-4 text-sm leading-6">{output}</pre></section> : null}
  </div>;
}
