import { Download, FileText, Languages, RotateCcw, ShieldCheck, Video } from "lucide-react";
import { useEffect, useState } from "react";
import { useToolExecutionTelemetry } from "@/components/tools/tool-execution-context";
import { Button } from "@/components/ui/button";
import { ErrorBanner } from "@/components/tools/error-banner";
import { FileDropzone } from "@/components/tools/file-dropzone";
import { downloadBlob } from "@/lib/utils";
import { installWhisperBase, isWhisperBaseInstalled, loadWhisperBaseBytes } from "@/lib/transcription/whisper-model";
import { WHISPER_CAPTURE_WORKLET_URL } from "./whisper-audio-capture.worklet";

type Segment = { text: string; start: number; end: number };
type WorkerResponse =
  | { type: "ready" }
  | { type: "result"; id: number; segments: Segment[] }
  | { type: "error"; id?: number; message: string };

function workerRequest<T extends WorkerResponse["type"]>(worker: Worker, message: object, transfer: Transferable[], expected: T, id?: number): Promise<Extract<WorkerResponse, { type: T }>> {
  return new Promise((resolve, reject) => {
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
      worker.removeEventListener("message", listener);
      worker.removeEventListener("error", onWorkerError);
      worker.removeEventListener("messageerror", onMessageError);
    };
    worker.addEventListener("message", listener);
    worker.addEventListener("error", onWorkerError);
    worker.addEventListener("messageerror", onMessageError);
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
    let active = true;
    void isWhisperBaseInstalled().then(ready => {
      if (!active) return;
      setInstalled(ready);
      setDialog(!ready);
    }).catch(() => { if (active) setDialog(true); });
    return () => { active = false; };
  }, []);

  const install = async () => {
    setInstalling(true);
    setError(null);
    setInstallProgress(0);
    try {
      await installWhisperBase({ onProgress: setInstallProgress });
      setInstalled(true);
      setDialog(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The on-device Whisper dependencies could not be installed.");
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
      context = new AudioContext();
      contextResume = context.resume();
      worker = new Worker(new URL("./whisper.worker.ts", import.meta.url), { type: "module", name: "env-local-whisper" });
      const model = await loadWhisperBaseBytes();
      await workerRequest(worker, { type: "load", model }, [model], "ready");

      video = document.createElement("video");
      video.preload = "metadata";
      video.playsInline = true;
      video.muted = true;
      video.src = mediaUrl = URL.createObjectURL(file);
      video.style.cssText = "position:fixed;left:-10000px;top:0;width:2px;height:2px;opacity:0;pointer-events:none";
      document.body.appendChild(video);

      await contextResume;
      await context.audioWorklet.addModule(WHISPER_CAPTURE_WORKLET_URL);
      mediaSource = context.createMediaElementSource(video);
      capture = new AudioWorkletNode(context, "env-whisper-capture", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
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
      setError(cause instanceof Error ? cause.message : "Local transcription failed.");
    } finally {
      try { capture?.disconnect(); mediaSource?.disconnect(); mutedOutput?.disconnect(); } catch { /* Audio graph may already be closed. */ }
      if (video) { video.pause(); video.removeAttribute("src"); video.load(); video.remove(); }
      if (context && context.state !== "closed") await context.close().catch(() => undefined);
      if (mediaUrl) URL.revokeObjectURL(mediaUrl);
      worker?.terminate();
      setTranscribing(false);
      telemetry?.finish(failed ? "failure" : "success", failed ? "LOCAL_TRANSCRIPTION_FAILED" : undefined);
    }
  };

  const reset = () => {
    setFile(null); setLanguage("auto"); setTranslate(false);
    setError(null); setOutput(""); setResultBlob(null); setProgress(0);
  };

  return <div className="space-y-5">
    {dialog ? <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/65 p-4" role="presentation">
      <section role="dialog" aria-modal="true" aria-labelledby="whisper-install-title" className="w-full max-w-md rounded-2xl border border-border bg-surface p-5 shadow-2xl">
        <div className="flex items-start gap-3">
          <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent"><Download className="size-5" aria-hidden="true" /></div>
          <div><h2 id="whisper-install-title" className="text-base font-semibold">Prepare offline transcription</h2><p className="mt-1 text-sm text-muted">Install the browser runtime and Whisper Base multilingual once. Both are version-pinned, verified and cached on this device; the model downloads directly from its publisher. Your video is never uploaded.</p></div>
        </div>
        <div className="my-4 rounded-xl border border-border bg-surface-2 p-3 text-sm">
          <div className="flex items-center justify-between"><span className="font-medium">whisper.cpp browser runtime</span><span className="text-xs text-muted">Pinned build</span></div>
          <div className="mt-2 flex items-center justify-between"><span className="font-medium">Whisper Base Q5_1 multilingual model</span><span className="tabular-nums text-muted">57 MiB</span></div>
          <p className="mt-1 text-xs text-muted">Both dependencies are verified and cached on this device for offline reuse.</p>
          {installing ? <div className="mt-3"><div className="h-2 overflow-hidden rounded-full bg-border"><div className="h-full rounded-full bg-accent" style={{ width: `${installProgress}%` }} /></div><p className="mt-1 text-right text-xs text-muted">{installProgress}%</p></div> : null}
        </div>
        <div className="flex justify-end gap-2"><Button variant="ghost" disabled={installing} onClick={() => setDialog(false)}>Not now</Button><Button disabled={installing} onClick={() => void install()}>{installing ? "Installing dependencies…" : "Install on this device"}</Button></div>
      </section>
    </div> : null}

    <section className="rounded-2xl border border-border bg-surface p-4 shadow-sm sm:p-5">
      <div className="mb-4 flex items-start gap-3"><div className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent"><Video className="size-5" aria-hidden="true" /></div><div><h2 className="text-base font-semibold">Upload your video</h2><p className="mt-1 text-sm text-muted">Speech is transcribed on this device. Video and audio remain local.</p></div></div>
      <FileDropzone accept="video/*,.mp4,.webm,.mov,.m4v,.ogv" disabled={transcribing} label="Drop your video here or browse" hint="MP4, WebM, MOV, M4V or OGV · processed locally in 30-second audio chunks" onFiles={files => { setFile(files[0] ?? null); setOutput(""); setResultBlob(null); setError(null); }} />
      {file ? <div className="mt-3 rounded-xl border border-border bg-surface-2 px-3 py-3 text-sm"><span className="font-medium">{file.name}</span><span className="ml-2 text-xs text-muted">{(file.size / 1024 / 1024).toFixed(1)} MB</span></div> : null}
    </section>
    <section className="rounded-2xl border border-border bg-surface p-4 shadow-sm sm:p-5">
      <div className="mb-4 flex items-center gap-2"><Languages className="size-4 text-accent" aria-hidden="true" /><h2 className="text-sm font-semibold">Transcription options</h2></div>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <label className="block text-sm font-medium">Spoken language<input className="mt-1.5 h-11 w-full rounded-lg border border-border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-accent" value={language} onChange={event => setLanguage(event.target.value)} placeholder="auto or en" disabled={transcribing} /><span className="mt-1.5 block text-xs font-normal text-muted">Use auto for automatic language detection.</span></label>
        <label className="flex min-h-11 items-center gap-2 rounded-lg border border-border px-3 text-sm"><input type="checkbox" checked={translate} onChange={event => setTranslate(event.target.checked)} disabled={transcribing} className="size-4 accent-[var(--accent)]" />Translate to English</label>
      </div>
    </section>
    {transcribing ? <div className="rounded-xl border border-border bg-surface-2 p-3"><div className="flex items-center justify-between text-xs text-muted"><span>Transcribing locally</span><span className="tabular-nums">{progress}%</span></div><div className="mt-2 h-2 overflow-hidden rounded-full bg-border"><div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${progress}%` }} /></div></div> : null}
    <div className="flex items-start gap-2 rounded-xl border border-border bg-surface-2 px-3 py-3 text-xs text-muted"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" /><p>Only the first-time model and runtime installation uses the network. Transcription runs offline on this device; video and audio are never sent to enV.</p></div>
    <ErrorBanner message={error} />
    <div className="flex flex-wrap gap-2"><Button onClick={() => void transcribe()} disabled={transcribing || !file || !installed}>{transcribing ? "Transcribing…" : "Transcribe video"}</Button>{resultBlob ? <Button variant="outline" onClick={() => downloadBlob(resultBlob, `${file?.name.replace(/\.[^.]+$/, "") || "transcript"}.txt`)}><Download aria-hidden="true" />Download TXT</Button> : null}<Button variant="ghost" onClick={reset} disabled={transcribing}><RotateCcw aria-hidden="true" />Reset</Button>{!installed ? <Button variant="outline" onClick={() => setDialog(true)}>Install offline model</Button> : null}</div>
    {output ? <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-sm"><div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3"><div className="flex items-center gap-2"><FileText className="size-4 text-accent" aria-hidden="true" /><h2 className="text-sm font-semibold">Transcript</h2></div><span className="text-xs text-muted">TXT · timestamped</span></div><pre className="max-h-[32rem] overflow-auto whitespace-pre-wrap p-4 text-sm leading-6">{output}</pre></section> : null}
  </div>;
}
