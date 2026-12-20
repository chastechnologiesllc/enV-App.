"use client";

/**
 * Music Studio workbench panels: local project persistence UI, device-capability
 * readout, and a real synth + step-sequencer instrument.
 *
 * Everything here is local: projects live in IndexedDB (see
 * src/lib/music-studio/project-store.ts), the synth renders with Web Audio /
 * pure PCM (src/lib/music-studio/synth.ts), and no audio leaves the device.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { downloadBlob } from "@/lib/utils";
import {
  parseProjectBundle,
  serializeProjectBundle,
  type MusicProject,
} from "@/lib/music-studio/project";
import { ProjectStore, createIndexedDbAdapter, createMemoryAdapter } from "@/lib/music-studio/project-store";
import {
  detectCapabilities,
  formatBytes,
  profileSettings,
  selectProfile,
  shouldWarnLargeDownload,
  type CapabilitySignals,
  type DeviceProfile,
  type QualityLevel,
} from "@/lib/music-studio/capabilities";
import {
  DEFAULT_ADSR,
  defaultPattern,
  midiToFrequency,
  noteName,
  renderPattern,
  validatePattern,
  type Adsr,
  type StepPattern,
  type Waveform,
} from "@/lib/music-studio/synth";

let sharedStore: ProjectStore | null = null;
/** One store per page; falls back to memory (with a visible warning) when IndexedDB is unavailable. */
export function musicProjectStore(): { store: ProjectStore; persistent: boolean } {
  if (!sharedStore) {
    const persistent = typeof indexedDB !== "undefined";
    sharedStore = new ProjectStore(persistent ? createIndexedDbAdapter() : createMemoryAdapter());
    return { store: sharedStore, persistent };
  }
  return { store: sharedStore, persistent: typeof indexedDB !== "undefined" };
}

export type AutosaveStatus = "idle" | "pending" | "saving" | "saved" | "error";

export function ProjectPanel({
  projectName,
  onProjectNameChange,
  buildProject,
  applyProject,
  autosaveStatus,
  autosaveError,
  recoveredName,
}: {
  projectName: string;
  onProjectNameChange: (name: string) => void;
  buildProject: () => MusicProject;
  applyProject: (project: MusicProject) => void;
  autosaveStatus: AutosaveStatus;
  autosaveError: string | null;
  recoveredName: string | null;
}) {
  const [saved, setSaved] = useState<Array<{ id: string; name: string; updatedAt: string }>>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const importRef = useRef<HTMLInputElement | null>(null);
  const { store, persistent } = useMemo(musicProjectStore, []);

  const refresh = useCallback(async () => {
    try {
      setSaved(await store.list());
    } catch {
      /* listing failure is surfaced on the next explicit action */
    }
  }, [store]);
  useEffect(() => {
    void refresh();
  }, [refresh, autosaveStatus]);

  async function run(action: () => Promise<string>) {
    setBusy(true);
    setError(null);
    try {
      setMessage(await action());
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Project storage failed.");
    } finally {
      setBusy(false);
    }
  }

  const statusText =
    autosaveStatus === "saving"
      ? "Autosaving…"
      : autosaveStatus === "pending"
        ? "Unsaved changes"
        : autosaveStatus === "saved"
          ? "Autosaved locally"
          : autosaveStatus === "error"
            ? `Autosave failed${autosaveError ? `: ${autosaveError}` : ""}`
            : "Local project";

  return (
    <section aria-label="Music Studio project" className="space-y-3 rounded-xl border border-border p-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-1 text-sm">
          Project name
          <input
            value={projectName}
            onChange={(event) => onProjectNameChange(event.target.value)}
            className="mt-1 min-h-11 w-full rounded-lg border border-border bg-surface px-3 py-2"
            aria-label="Project name"
            maxLength={120}
          />
        </label>
        <Button
          type="button"
          className="min-h-11"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const project = await store.save(buildProject());
              return `Saved “${project.name}” in this browser (version snapshot kept).`;
            })
          }
        >
          Save project
        </Button>
      </div>
      <p className="text-xs text-muted" role="status">
        {statusText}
        {recoveredName ? ` · Recovered autosave “${recoveredName}” from your last session.` : ""}
        {!persistent ? " · IndexedDB is unavailable here, so projects only last for this page session — export a bundle to keep them." : ""}
      </p>
      {error ? (
        <p className="text-sm text-red-600" role="alert">
          {error}
        </p>
      ) : null}
      {message ? (
        <p className="text-sm text-muted" role="status">
          {message}
        </p>
      ) : null}
      {saved.length ? (
        <ul className="space-y-2" aria-label="Saved projects">
          {saved.map((entry) => (
            <li key={entry.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-2">
              <span className="min-w-0 flex-1">
                <strong className="block truncate text-sm">{entry.name}</strong>
                <span className="text-xs text-muted">{new Date(entry.updatedAt).toLocaleString()}</span>
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const project = await store.load(entry.id);
                    if (!project) throw new Error("That saved project could not be read (it may be corrupted).");
                    applyProject(project);
                    return `Opened “${project.name}”. Re-import its source audio if the tracks are empty — audio files themselves are not stored in the project.`;
                  })
                }
              >
                Open
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const copy = await store.duplicate(entry.id);
                    if (!copy) throw new Error("That project could not be duplicated.");
                    return `Duplicated as “${copy.name}”.`;
                  })
                }
              >
                Duplicate
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await store.delete(entry.id);
                    return `Deleted “${entry.name}” and its snapshots from this browser.`;
                  })
                }
              >
                Delete
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">No saved projects in this browser yet. Save keeps settings, mixer, edits and the sequencer pattern locally; export a bundle for a portable backup.</p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          onClick={() => {
            const project = buildProject();
            downloadBlob(new Blob([serializeProjectBundle(project)], { type: "application/json" }), `${project.name.replace(/[^a-z0-9-_]+/gi, "-") || "music-studio"}.env-project.json`);
            setMessage("Project bundle exported (settings only — export WAV stems/mix for the audio).");
          }}
        >
          Export project bundle
        </Button>
        <Button type="button" variant="outline" className="min-h-11" onClick={() => importRef.current?.click()}>
          Import project bundle
        </Button>
        <input
          ref={importRef}
          type="file"
          accept="application/json,.json"
          className="sr-only"
          aria-label="Import Music Studio project bundle"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.currentTarget.value = "";
            if (!file) return;
            void run(async () => {
              const parsed = parseProjectBundle(await file.text());
              if (!parsed.ok) throw new Error(`Not a valid Music Studio project: ${parsed.errors.join("; ")}`);
              applyProject(parsed.project);
              await store.save(parsed.project);
              return `Imported and saved “${parsed.project.name}”.`;
            });
          }}
        />
      </div>
    </section>
  );
}

export function CapabilityPanel({
  signals,
  profile,
  quality,
  modelBytes,
}: {
  signals: CapabilitySignals | null;
  profile: DeviceProfile;
  quality: QualityLevel;
  modelBytes: number;
}) {
  const [storage, setStorage] = useState<{ usage: number | null; quota: number | null; persisted: boolean | null }>({
    usage: null,
    quota: null,
    persisted: null,
  });
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const estimate = await navigator.storage?.estimate?.();
        const persisted = await navigator.storage?.persisted?.().catch(() => null);
        if (!cancelled) setStorage({ usage: estimate?.usage ?? null, quota: estimate?.quota ?? null, persisted: persisted ?? null });
      } catch {
        /* storage estimate is best-effort */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  if (!signals) return null;
  const settings = profileSettings(profile);
  const warning = shouldWarnLargeDownload(modelBytes, {
    ...signals,
    storageQuotaBytes: storage.quota ?? signals.storageQuotaBytes,
    storageUsageBytes: storage.usage ?? signals.storageUsageBytes,
  });
  return (
    <section aria-label="Device capability" className="space-y-2 rounded-xl border border-border p-3 text-sm">
      <p>
        <strong>Device profile: {profile}</strong> · monitoring quality: {quality}
        <span className="text-muted"> (export quality is never reduced by this)</span>
      </p>
      <p className="text-xs leading-relaxed text-muted">
        {signals.hardwareConcurrency ? `${signals.hardwareConcurrency} CPU threads` : "CPU threads unknown"}
        {signals.deviceMemoryGb ? ` · ~${signals.deviceMemoryGb} GB device memory (browser estimate)` : " · device memory not exposed by this browser"}
        {` · AudioWorklet ${signals.audioWorklet ? "yes" : "no"} · WebGPU ${signals.webGpu ? "yes" : "no"} · cross-origin isolated ${signals.crossOriginIsolated ? "yes" : "no"}`}
        {` · waveform detail ${settings.waveformPeaks} peaks · up to ${settings.maxConcurrentVoices} synth voices`}
      </p>
      <p className="text-xs text-muted">
        Browser storage: {formatBytes(storage.usage)} used of {formatBytes(storage.quota)}
        {storage.persisted === null ? "" : storage.persisted ? " · persistent storage granted" : " · persistent storage not granted (browser may evict under pressure — export bundles as backup)"}
      </p>
      {warning.warn ? (
        <p className="text-sm text-amber-700 dark:text-amber-300" role="alert">
          Heads up before stem separation: {warning.reason}
        </p>
      ) : null}
    </section>
  );
}

const PIANO_MIDIS = [60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72];
const BLACK = new Set([1, 3, 6, 8, 10]);

export function InstrumentPanel({
  pattern,
  onPatternChange,
  onRenderPatternTrack,
  maxVoices,
}: {
  pattern: StepPattern;
  onPatternChange: (pattern: StepPattern) => void;
  onRenderPatternTrack: (channels: { left: Float32Array; right: Float32Array }, sampleRate: number, name: string) => Promise<void>;
  maxVoices: number;
}) {
  const [waveform, setWaveform] = useState<Waveform>("triangle");
  const [adsr, setAdsr] = useState<Adsr>(DEFAULT_ADSR);
  const [playing, setPlaying] = useState(false);
  const [currentStep, setCurrentStep] = useState(-1);
  const [message, setMessage] = useState("");
  const contextRef = useRef<AudioContext | null>(null);
  const voicesRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const patternRef = useRef(pattern);
  patternRef.current = pattern;

  const stopSequencer = useCallback(() => {
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    timerRef.current = null;
    setPlaying(false);
    setCurrentStep(-1);
  }, []);
  useEffect(
    () => () => {
      stopSequencer();
      const context = contextRef.current;
      contextRef.current = null;
      if (context) void context.close().catch(() => undefined);
    },
    [stopSequencer],
  );

  function ensureContext(): AudioContext | null {
    if (contextRef.current) return contextRef.current;
    const Ctx = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) {
      setMessage("This browser does not support Web Audio, so the instrument cannot play.");
      return null;
    }
    contextRef.current = new Ctx();
    return contextRef.current;
  }

  function playNote(midi: number) {
    const context = ensureContext();
    if (!context) return;
    if (voicesRef.current >= maxVoices) {
      setMessage(`Voice limit for this device profile reached (${maxVoices}).`);
      return;
    }
    void context.resume();
    const now = context.currentTime;
    const oscillator = context.createOscillator();
    oscillator.type = waveform;
    oscillator.frequency.value = midiToFrequency(midi);
    const gain = context.createGain();
    const peak = 0.5;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + Math.max(0.001, adsr.attackSeconds));
    gain.gain.linearRampToValueAtTime(Math.max(0.0001, peak * adsr.sustainLevel), now + adsr.attackSeconds + adsr.decaySeconds);
    const noteOff = now + adsr.attackSeconds + adsr.decaySeconds + 0.35;
    gain.gain.setValueAtTime(Math.max(0.0001, peak * adsr.sustainLevel), noteOff);
    gain.gain.linearRampToValueAtTime(0.0001, noteOff + Math.max(0.01, adsr.releaseSeconds));
    oscillator.connect(gain).connect(context.destination);
    voicesRef.current += 1;
    oscillator.onended = () => {
      voicesRef.current = Math.max(0, voicesRef.current - 1);
    };
    oscillator.start(now);
    oscillator.stop(noteOff + adsr.releaseSeconds + 0.05);
  }

  function toggleStep(trackIndex: number, stepIndex: number) {
    const next: StepPattern = {
      ...pattern,
      tracks: pattern.tracks.map((track, index) =>
        index === trackIndex ? { ...track, steps: track.steps.map((on, i) => (i === stepIndex ? !on : on)) } : track,
      ),
    };
    onPatternChange(next);
  }

  function startSequencer() {
    const context = ensureContext();
    if (!context) return;
    void context.resume();
    stopSequencer();
    setPlaying(true);
    let step = 0;
    const tick = () => {
      const current = patternRef.current;
      const total = current.stepsPerBar * current.bars;
      const at = step % total;
      setCurrentStep(at);
      for (const track of current.tracks) {
        if (!track.steps[at]) continue;
        if (track.kind === "synth" && track.midi) playNote(track.midi);
        else if (track.voice) void playDrum(track.voice);
      }
      step += 1;
    };
    tick();
    timerRef.current = window.setInterval(tick, (60 / pattern.bpm / 4) * 1000);
  }

  async function playDrum(voice: "kick" | "snare" | "hat" | "clap") {
    const context = ensureContext();
    if (!context) return;
    const { renderDrumHit } = await import("@/lib/music-studio/synth");
    const pcm = renderDrumHit(voice, context.sampleRate, 0.9);
    const buffer = context.createBuffer(1, pcm.length, context.sampleRate);
    buffer.copyToChannel(pcm as Float32Array<ArrayBuffer>, 0);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.start();
  }

  return (
    <section aria-label="Synth and step sequencer" className="space-y-4 rounded-xl border border-slate-700 bg-slate-950 p-3 text-slate-100 sm:p-5">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <p className="text-[10px] uppercase tracking-[0.18em] text-cyan-300">Instrument</p>
          <h3 className="font-semibold">Synth keyboard + step sequencer</h3>
        </div>
        <label className="ml-auto text-xs">
          Waveform
          <select
            value={waveform}
            onChange={(event) => setWaveform(event.target.value as Waveform)}
            className="ml-2 min-h-11 rounded-lg border border-slate-700 bg-slate-900 px-2"
            aria-label="Synth waveform"
          >
            {(["sine", "triangle", "square", "sawtooth"] as Waveform[]).map((wave) => (
              <option key={wave} value={wave}>
                {wave}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="flex gap-1" role="group" aria-label="Piano keyboard, C4 to C5">
        {PIANO_MIDIS.map((midi) => {
          const black = BLACK.has(midi % 12);
          return (
            <button
              key={midi}
              type="button"
              onClick={() => playNote(midi)}
              aria-label={`Play ${noteName(midi)}`}
              className={`min-h-24 flex-1 rounded-b-lg border text-[10px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 ${
                black ? "border-slate-700 bg-slate-800 text-slate-200" : "border-slate-300 bg-slate-100 text-slate-900"
              }`}
            >
              {noteName(midi)}
            </button>
          );
        })}
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        {(
          [
            ["Attack", "attackSeconds", 0.001, 0.5, 0.005, "s"],
            ["Decay", "decaySeconds", 0.01, 1, 0.01, "s"],
            ["Sustain", "sustainLevel", 0, 1, 0.05, ""],
            ["Release", "releaseSeconds", 0.01, 2, 0.01, "s"],
          ] as const
        ).map(([label, key, min, max, step, unit]) => (
          <label key={key} className="text-xs">
            {label}: {adsr[key].toFixed(2)}
            {unit}
            <input
              type="range"
              min={min}
              max={max}
              step={step}
              value={adsr[key]}
              aria-label={`Synth ${label.toLowerCase()}`}
              aria-valuetext={`${adsr[key].toFixed(2)}${unit}`}
              onChange={(event) => setAdsr((current) => ({ ...current, [key]: Number(event.target.value) }))}
              className="mt-1 block w-full"
            />
          </label>
        ))}
      </div>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs">
            Sequencer BPM
            <input
              type="number"
              min={40}
              max={240}
              value={pattern.bpm}
              aria-label="Sequencer tempo in beats per minute"
              onChange={(event) => onPatternChange({ ...pattern, bpm: Math.max(40, Math.min(240, Number(event.target.value) || 120)) })}
              className="ml-2 min-h-11 w-20 rounded-lg border border-slate-700 bg-slate-900 px-2"
            />
          </label>
          <Button type="button" variant="outline" className="min-h-11 border-slate-700 bg-slate-900 text-slate-100" onClick={() => (playing ? stopSequencer() : startSequencer())}>
            {playing ? "Stop sequencer" : "Play sequencer"}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="min-h-11 border-slate-700 bg-slate-900 text-slate-100"
            onClick={() => onPatternChange(defaultPattern())}
          >
            Reset pattern
          </Button>
          <Button
            type="button"
            className="min-h-11"
            onClick={() =>
              void (async () => {
                const sampleRate = 44100;
                const rendered = renderPattern(pattern, sampleRate);
                await onRenderPatternTrack(rendered, sampleRate, "Sequencer pattern");
                setMessage("Pattern rendered into an arrangement track — it now plays, mixes and exports with the project.");
              })()
            }
          >
            Render pattern to track
          </Button>
        </div>
        {pattern.tracks.map((track, trackIndex) => (
          <div key={track.id} className="flex items-center gap-2">
            <span className="w-16 shrink-0 truncate text-xs">{track.id}</span>
            <div className="grid flex-1 grid-cols-[repeat(16,minmax(0,1fr))] gap-1" role="group" aria-label={`${track.id} steps`}>
              {track.steps.map((on, stepIndex) => (
                <button
                  key={stepIndex}
                  type="button"
                  aria-pressed={on}
                  aria-label={`${track.id} step ${stepIndex + 1} ${on ? "on" : "off"}`}
                  onClick={() => toggleStep(trackIndex, stepIndex)}
                  className={`min-h-11 rounded-md border text-[10px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 ${
                    on ? "border-cyan-300 bg-cyan-400/40 text-white" : "border-slate-700 bg-slate-900 text-slate-400"
                  } ${currentStep === stepIndex ? "ring-2 ring-white" : ""}`}
                >
                  {stepIndex + 1}
                </button>
              ))}
            </div>
          </div>
        ))}
        <p className="text-xs text-slate-400">Steps are 16th notes. The pattern is saved with the project; rendering it to a track bakes it into the mix/export.</p>
        {message ? (
          <p className="text-sm text-slate-300" role="status">
            {message}
          </p>
        ) : null}
      </div>
    </section>
  );
}

export function useDeviceProfile(): {
  signals: CapabilitySignals | null;
  profile: DeviceProfile;
  quality: QualityLevel;
  reportOverload: () => void;
} {
  const [signals, setSignals] = useState<CapabilitySignals | null>(null);
  const [quality, setQuality] = useState<QualityLevel>("full");
  const adapterRef = useRef<import("@/lib/music-studio/capabilities").RuntimeAdapter | null>(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const detected = detectCapabilities();
      try {
        const estimate = await navigator.storage?.estimate?.();
        if (estimate) {
          detected.storageQuotaBytes = estimate.quota ?? null;
          detected.storageUsageBytes = estimate.usage ?? null;
        }
      } catch {
        /* best effort */
      }
      if (cancelled) return;
      setSignals(detected);
      const { RuntimeAdapter } = await import("@/lib/music-studio/capabilities");
      adapterRef.current = new RuntimeAdapter(selectProfile(detected));
    })();
    // Runtime adaptation: sustained long tasks on the main thread degrade
    // monitoring quality only (waveform detail / voices). Export is unaffected.
    let observer: PerformanceObserver | null = null;
    try {
      if (typeof PerformanceObserver !== "undefined") {
        observer = new PerformanceObserver((list) => {
          const heavy = list.getEntries().filter((entry) => entry.duration > 120).length;
          const adapter = adapterRef.current;
          if (!adapter) return;
          if (heavy >= 2) setQuality(adapter.reportOverload());
          else if (heavy === 0) setQuality(adapter.reportHealthy());
        });
        observer.observe({ entryTypes: ["longtask"] });
      }
    } catch {
      observer = null;
    }
    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, []);
  const profile = signals ? selectProfile(signals) : "balanced";
  return {
    signals,
    profile,
    quality,
    reportOverload: () => {
      if (adapterRef.current) setQuality(adapterRef.current.reportOverload());
    },
  };
}

export function patternFromProject(value: unknown): StepPattern {
  return validatePattern(value) ?? defaultPattern();
}
