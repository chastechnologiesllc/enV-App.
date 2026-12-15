/**
 * Scene Studio voice picker and download status. Controller behavior and speech synthesis stay in the tested voice modules.
 */
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { DEFAULT_VOICE_PREFERENCE, VOICE_PREFERENCE_KEY, VoiceController, clearLegacyVoiceData, detectVoiceEnvironment, parseVoicePreference, serializeVoicePreference, voiceSupport } from "@/lib/scene-studio/voice-controller";
import type { VoicePreference, VoiceState } from "@/lib/scene-studio/voice-controller";
import { phononVoiceBackendFactory } from "@/lib/scene-studio/voice-phonon-backend";
import { probeVoiceRuntime, voiceDiagnostics, voiceWarnings } from "@/lib/scene-studio/voice-capability";
import { DEFAULT_PHONON_VOICE, PHONON_VOICES } from "@/lib/scene-studio/voice-phonon";

const VOICE_GROUPS = [
  { label: "American", voices: PHONON_VOICES.filter((voice) => voice.accent === "american") },
  { label: "British", voices: PHONON_VOICES.filter((voice) => voice.accent === "british") },
  { label: "Characters", voices: PHONON_VOICES.filter((voice) => voice.accent === "character") },
];

function readSavedPreference(): VoicePreference {
  try {
    const current = window.localStorage.getItem(VOICE_PREFERENCE_KEY);
    return current === null ? DEFAULT_VOICE_PREFERENCE : parseVoicePreference(current);
  } catch {
    return DEFAULT_VOICE_PREFERENCE;
  }
}

function savePreference(preference: VoicePreference): void {
  try {
    window.localStorage.setItem(VOICE_PREFERENCE_KEY, serializeVoicePreference(preference));
  } catch {
    // not being able to remember the choice is not worth an error
  }
}

/**
 * Makes the voice controller after the page has loaded in the browser (never on the server, where there is no
 * browser to ask), and tidies it up when the screen goes away. Null until then.
 */
export function useVoiceController(): VoiceController | null {
  const [controller, setController] = useState<VoiceController | null>(null);
  useEffect(() => {
    // The earlier Kokoro voice's settings and cached files are no longer used; free them once, in the background.
    let storage: Storage | null = null;
    try { storage = window.localStorage; } catch { storage = null; }
    void clearLegacyVoiceData(storage, typeof caches === "undefined" ? null : caches);
    const made = new VoiceController({
      backendFactory: phononVoiceBackendFactory,
      support: voiceSupport(detectVoiceEnvironment()),
      preference: readSavedPreference(),
      onPreferenceChange: savePreference,
    });
    setController(made);
    // Keep the model worker unloaded until the first-run Install button is pressed.
    return () => made.dispose();
  }, []);
  return controller;
}

/** Synthesize and audibly play a short sample through the device output. */
export async function testVoicePlayback(controller: VoiceController, voice = DEFAULT_PHONON_VOICE): Promise<void> {
  let audioContext: AudioContext | null = null;
  let source: AudioBufferSourceNode | null = null;
  try {
    const AudioContextConstructor = window.AudioContext;
    if (typeof AudioContextConstructor !== "function") throw new Error("Audio playback is unavailable in this browser.");
    audioContext = new AudioContextConstructor();
    await audioContext.resume();
    if (audioContext.state !== "running") throw new Error("The browser audio output did not become active. Tap Test voice again and allow audio playback.");
    const engine = controller.engine();
    if (!engine) throw new Error("The voice is not ready.");
    const spoken = await engine.speak({ text: "This is a test of the Scene Studio voice.", voice, speed: 1, sampleRate: 24000, speaker: "Scene Studio sample" });
    if (!spoken || spoken.samples.length === 0) throw new Error("No audio was generated.");
    let peak = 0;
    for (const sample of spoken.samples) {
      if (!Number.isFinite(sample)) throw new Error("The voice returned invalid audio samples.");
      peak = Math.max(peak, Math.abs(sample));
    }
    if (peak < 0.00001) throw new Error("The generated audio is silent.");
    const buffer = audioContext.createBuffer(1, spoken.samples.length, spoken.sampleRate);
    buffer.getChannelData(0).set(spoken.samples);
    source = audioContext.createBufferSource(); source.buffer = buffer; source.connect(audioContext.destination);
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error("Audio was generated, but playback did not finish. Check the output device and try Test voice again.")), Math.max(5000, Math.ceil(buffer.duration * 1000) + 5000));
      source!.onended = () => { window.clearTimeout(timer); resolve(); };
      try { source!.start(); } catch (error) { window.clearTimeout(timer); reject(error); }
    });
  } finally {
    source?.disconnect();
    if (audioContext && audioContext.state !== "closed") await audioContext.close().catch(() => undefined);
  }
}

export function VoiceControls({ controller }: { controller: VoiceController | null }) {
  const [state, setState] = useState<VoiceState | null>(null);
  const [preference, setPreference] = useState<VoicePreference | null>(null);
  const [testing, setTesting] = useState(false);
  const [downloadingVoice, setDownloadingVoice] = useState(false);
  const [testMessage, setTestMessage] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [report, setReport] = useState<string | null>(null);
  const [copiedReport, setCopiedReport] = useState(false);

  // Things worth knowing about this device (little memory, no offline storage); found out in the browser, never on the server.
  useEffect(() => { setWarnings(voiceWarnings(probeVoiceRuntime())); }, []);

  useEffect(() => {
    if (!controller) return;
    setState(controller.state);
    setPreference(controller.currentPreference);
    return controller.subscribe((next) => {
      setState(next);
      setPreference(controller.currentPreference);
    });
  }, [controller]);

  // A saved opt-in reconnects the worker from the browser cache on the next visit.
  useEffect(() => {
    if (controller && preference?.enabled && state?.status === "not-installed") {
      void controller.install().catch(() => undefined);
    }
  }, [controller, preference?.enabled, state?.status]);

  const activeState = state ?? controller?.state ?? null;
  const activePreference = preference ?? controller?.currentPreference ?? null;
  const selectedVoice = activePreference?.voice ?? "auto";

  // A page refresh creates a new worker, but the verified voice bytes remain in the browser cache.
  // Rehydrate a previously downloaded selection once the shared model worker is ready so Test and
  // scene preflight use the cached voice instead of asking the person to download it again.
  useEffect(() => {
    if (!controller || !preference?.enabled || state?.status !== "ready" || selectedVoice === "auto") return;
    if (!controller.isVoiceInstalled(selectedVoice) || controller.isVoicePrepared(selectedVoice)) return;
    setDownloadingVoice(true);
    setTestMessage("Preparing your saved voice…");
    void controller.ensureVoicePrepared(selectedVoice)
      .then(() => setTestMessage("The saved voice is ready. You can test it now."))
      .catch((error) => setTestMessage(error instanceof Error ? error.message : String(error)))
      .finally(() => setDownloadingVoice(false));
  }, [controller, preference?.enabled, selectedVoice, state?.status]);

  const unsupported = activeState?.status === "unsupported";
  const failed = activeState?.status === "failed";
  // The exact cause and what this device can do, as plain text a person can copy and send when a voice fails.
  const showReport = async () => {
    const text = voiceDiagnostics(probeVoiceRuntime(), [activeState?.message, testMessage].filter(Boolean).join(" | ") || undefined);
    setReport(text);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedReport(true);
      window.setTimeout(() => setCopiedReport(false), 2500);
    } catch {
      setCopiedReport(false); // the text is shown below so it can be selected and copied by hand
    }
  };
  const busy = activeState?.status === "installing";
  const selectedVoiceReady = selectedVoice === "auto" || !!controller?.isVoicePrepared(selectedVoice);
  const statusText =
    !controller || !activeState || !activePreference ? "Preparing voice controls…" :
    activeState.status === "ready" ? "Ready" :
    activeState.status === "installing" && activeState.fraction >= 1 ? "Starting voice engine…" :
    activeState.status === "installing" ? `Downloading ${Math.round(activeState.fraction * 100)}%` :
    activeState.status === "failed" ? "Failed" :
    activeState.status === "unsupported" ? "Unavailable" :
    activeState.status === "off" && controller.isPrepared ? "Voices ready · Off" :
    activeState.status === "off" ? "Off" : "Loading";

  const playVoiceSample = async () => {
    if (!controller) { setTestMessage("Voice controls are still preparing."); return; }
    setTesting(true); setTestMessage(null);
    try {
      await testVoicePlayback(controller, selectedVoice === "auto" ? DEFAULT_PHONON_VOICE : selectedVoice);
      setTestMessage("Played");
    } catch (error) { setTestMessage(error instanceof Error ? error.message : String(error)); }
    finally { setTesting(false); }
  };
  const downloadSelectedVoice = async () => {
    if (!controller || selectedVoice === "auto" || downloadingVoice) return;
    setDownloadingVoice(true);
    setTestMessage(null);
    try {
      await controller.downloadVoice(selectedVoice);
      setTestMessage("Voice downloaded and synthesis verified. You can test it now.");
    } catch (error) {
      setTestMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setDownloadingVoice(false);
    }
  };

  return (
    <div className="w-full min-w-0 space-y-2">
      <label htmlFor="scene-studio-voice" className="sr-only">Voice</label>
      <Select
        id="scene-studio-voice"
        aria-label="Voice"
        className="h-9 w-full max-w-full rounded-lg px-3 pr-8 text-sm"
        value={selectedVoice}
        disabled={!controller}
        onChange={(event) => {
          controller?.setVoice(event.target.value);
          setTestMessage(null);
        }}
      >
        <option value="auto">Automatic</option>
        {VOICE_GROUPS.map((group) => (
          <optgroup key={group.label} label={group.label}>
            {group.voices.map((voice) => (
              <option key={voice.id} value={voice.id}>{voice.label}</option>
            ))}
          </optgroup>
        ))}
      </Select>


      {busy && (
        <div
          className="h-2 overflow-hidden rounded-full bg-surface-2"
          role="progressbar"
          aria-label="Voice setup"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round((activeState?.fraction ?? 0) * 100)}
        >
          <div
            className="h-full rounded-full bg-accent transition-[width]"
            style={{ width: `${Math.round((activeState?.fraction ?? 0) * 100)}%` }}
          />
        </div>
      )}

      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted" role="status" aria-live="polite">{statusText}</span>
        <div className="flex items-center gap-2">
          {activeState?.status === "ready" && selectedVoice !== "auto" && (
            <Button
              size="sm"
              variant="outline"
              disabled={downloadingVoice || selectedVoiceReady}
              onClick={() => void downloadSelectedVoice()}
            >
              {downloadingVoice ? "Restoring…" : selectedVoiceReady ? "Downloaded" : controller?.isVoiceInstalled(selectedVoice) ? "Restore" : "Download"}
            </Button>
          )}
          {activeState?.status === "ready" && (
            <Button
              size="sm"
              variant="outline"
              disabled={testing || downloadingVoice || !selectedVoiceReady}
              onClick={() => void playVoiceSample()}
            >
              {testing ? "Testing…" : "Test"}
            </Button>
          )}
          {activeState?.status === "failed" && (
            <Button size="sm" variant="outline" onClick={() => void controller?.install().catch(() => undefined)}>Retry</Button>
          )}
          {activePreference?.enabled && !busy && controller && (
            <Button size="sm" variant="ghost" onClick={() => controller.setEnabled(false)}>Off</Button>
          )}
          {activePreference && !activePreference.enabled && !busy && controller && !unsupported && (
            <Button size="sm" variant="ghost" onClick={() => controller.setEnabled(true)}>On</Button>
          )}
        </div>
      </div>

      {selectedVoice === "auto" && activeState?.status === "ready" && (
        <p className="text-xs text-muted">Automatic uses the two installed voices, Zoey and Easton. Other voices stay offline until you choose Download.</p>
      )}
      {selectedVoice !== "auto" && !selectedVoiceReady && activeState?.status === "ready" && !testMessage && (
        <p className="text-xs text-muted">Download this voice before using it. Test becomes available after its download finishes.</p>
      )}
      {testMessage && (
        <p role="status" aria-live="polite" className="text-xs text-muted">{testMessage}</p>
      )}

      {warnings.length > 0 && !unsupported && warnings.map((warning) => (
        <p key={warning} className="text-xs text-muted">{warning}</p>
      ))}

      {(unsupported || failed) && (
        <div className="space-y-2 text-xs">
          <p role="alert" className="whitespace-pre-wrap text-danger">{activeState?.message ?? "Voice controls are being prepared."}</p>
          <Button size="sm" variant="outline" onClick={() => void showReport()}>{copiedReport ? "Copied" : "Copy details"}</Button>
          {report && <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-surface-2 p-2 text-[11px] text-muted">{report}</pre>}
        </div>
      )}
      {!unsupported && !failed && testMessage && /did not|could not|failed|unavailable|not ready|silent|invalid|no audio/i.test(testMessage) && (
        <Button size="sm" variant="outline" onClick={() => void showReport()}>{copiedReport ? "Copied" : "Copy details"}</Button>
      )}
      {!unsupported && !failed && report && <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-surface-2 p-2 text-[11px] text-muted">{report}</pre>}
    </div>
  );
}
