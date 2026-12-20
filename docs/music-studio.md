# enV Music Studio — what is real, and its limits

Music Studio is a local-first web DAW surface inside enV (`/tools/audio/music-studio`
and its workspace aliases). Core processing runs on the device: stem separation
(HTDemucs ONNX, WebGPU with WASM fallback), the voice chain/AutoPitch worklet,
practice tempo/pitch stretching, mixing, editing and WAV rendering. No core
audio is sent to a server by these workflows. The first separation downloads a
~166 MB model (cached in OPFS where available); the UI warns on metered/slow
connections and when browser storage is tight.

## Workspaces

- **Separate** — 2- or 4-stem on-device separation with cancel and progress.
- **Practice** — A–B loop, tempo 0.5–1.5×, pitch ±12 semitones, metronome, count-in.
- **Mixer** — per-track volume/mute/solo, **pan**, **3-band EQ** (200 Hz shelf /
  1 kHz peak / 4 kHz shelf, ±15 dB), master volume through a −1 dBFS limiter,
  peak/RMS loudness readout after each render, WAV export at 16/24-bit and
  source/44.1/48 kHz.
- **Duet** — vocal recording with the voice chain, takes saved in IndexedDB,
  and a **latency calibration offset** (0–500 ms) that shifts new takes earlier.
- **Karaoke** — instrumental preview/export; lyrics highlight evenly across the
  song length (there is no per-line timing data yet — this is stated in the UI).
- **Arrangement** — real timeline (zoom actually resizes it), clip offsets,
  split-at-playhead, duplicate track, undo/redo (Ctrl/Cmd+Z, Shift to redo),
  and **arrangement playback** that applies clip offsets, fades, pan and EQ.
- **Edit** — non-destructive clip controls for the selected track: timeline
  start, trim offset, duration, fade in/out, clip gain, split, duplicate.
  Edits are saved with the project and applied to playback, preview and export.
- **Pads & instrument** — eight source-slice pads, plus a playable synth
  keyboard (waveform + ADSR) and a 16-step sequencer (kick/snare/hat/clap +
  bass) whose pattern is saved with the project and can be rendered into an
  arrangement track that mixes and exports with everything else.

## Projects: save, autosave, recovery

Projects (name, source name/duration, tempo/pitch, loop, metronome, lyrics,
per-track mixer + clip edits, sequencer pattern) are stored locally in
IndexedDB (`src/lib/music-studio/project.ts`, `project-store.ts`):

- **Save project** button and Ctrl/Cmd+S write the project plus a version
  snapshot (last 10 kept, identical saves de-duplicated).
- **Autosave** (debounced) keeps a recovery copy; reopening Music Studio
  restores it and says so. Save status in the UI is truthful
  (pending/saving/saved/error with the actual error).
- **Export/import project bundle** (`.env-project.json`) for portable backup.
- Audio files/buffers are **not** stored in the project — re-import the source
  audio after opening a project on a new device/browser; mixer/edit settings
  re-apply to tracks matched by id/name. Vocal takes remain in their existing
  IndexedDB store keyed to the source file.
- If IndexedDB is unavailable the UI says projects only last for the session.

## Device capability and adaptive processing

`src/lib/music-studio/capabilities.ts` detects CPU threads, device-memory
estimate (where exposed), AudioWorklet, Worker, WebAssembly, SharedArrayBuffer
/ cross-origin isolation, WebGPU, MediaRecorder, IndexedDB/OPFS, touch/mobile,
Data Saver / connection type, and storage quota. From these it selects a
**low / balanced / high** profile (shown in the UI with the signals behind it)
that controls waveform detail, synth voice cap, separation chunk size, reverb
availability and audio latency hint. A runtime adapter watches main-thread
long tasks and steps **monitoring** quality down (full → reduced → minimal,
with hysteresis) and back up. **Export quality is never reduced by the
profile or the runtime adapter** — offline rendering always uses the settings
the user chose.

## Import/export honesty

- Import: single audio file (browser-decoded: WAV/MP3/M4A/OGG/FLAC/WebM where
  the browser supports them), decoded locally.
- Export: **WAV only** in-studio (16/24-bit PCM, source/44.1/48 kHz), stems
  ZIP, project bundle JSON. There is no MP3/FLAC encoder in the studio and the
  UI does not claim one. Melody MIDI export lives in the analysis panel.

## Accessibility & responsive behaviour

Phone-first card with bottom-reachable transport; tablet/desktop get a wider
workspace (`md:`/`lg:` max-widths, two-column project/device panels). Glyph
buttons have aria-labels and pressed states, sliders expose `aria-valuetext`,
focus rings are visible, Space toggles transport (guarded against form
fields), and reduced-motion is respected on the card chrome.

## Known limitations (not yet verified / not implemented)

- No physical-device, microphone, or real-browser end-to-end verification was
  performed for this change set; unit tests cover the pure modules
  (project/clips/capabilities/synth) and existing lib tests, and the UI wiring
  is type/syntax-checked. Mic recording, separation quality, and low-memory
  (e.g. ~1 GB RAM Android) behaviour still need on-device testing.
- Pan/EQ/fades do not apply inside the live tempo/pitch stretch mixer (it
  applies volume/mute/solo/tempo/key); use arrangement playback or a rendered
  preview/export to hear them. This is stated in the Mixer UI.
- Separation still runs inference on the main thread in chunks (cancel takes
  effect between chunks); duration limits remain memory-tiered.
- No automation lanes, sends/buses, MIDI input, sampler library, or
  multi-take comping yet. Karaoke lyric timing is evenly divided, not synced
  to detected vocals.
