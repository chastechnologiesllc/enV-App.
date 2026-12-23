import { useCallback, useEffect, useRef, useState } from "react";
import { useToolExecutionTelemetry } from "@/components/tools/tool-execution-context";
import { Download, Music2, Trash2 } from "lucide-react";
import { writeAudioConvertArchive } from "@/lib/media/audio-convert-archive";
import { Button } from "@/components/ui/button";
import { ErrorBanner } from "@/components/tools/error-banner";
import { FileDropzone } from "@/components/tools/file-dropzone";
import { downloadBlob, formatFileSize } from "@/lib/utils";
import { extractMusicMetadata, type MusicMetadata } from "@/lib/media/music-metadata";
import { createServerMediaAdapter } from "@/lib/media/media-backends";
import { MediaJobController } from "@/lib/media/media-runtime";
import { encodeWav, type WavBitDepth } from "@/lib/live-studio/wav";
import {
  AUDIO_INPUT_ACCEPT,
  extractAudioFilesFromZip,
  isSupportedAudioFile,
  isZipAudioArchive,
} from "@/lib/media/audio-archive";

const MAX_TRACKS = 50;
const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_BROWSER_BUFFER_BYTES = 256 * 1024 * 1024;
const jobs = new MediaJobController([createServerMediaAdapter()]);

type AudioConvertSaveFileHandle = {
  createWritable(): Promise<WritableStream<Uint8Array>>;
};
type AudioConvertWindow = Window & {
  showSaveFilePicker?: (options?: unknown) => Promise<AudioConvertSaveFileHandle>;
};

function isSavePickerPermissionError(cause: unknown) {
  return cause instanceof DOMException && (cause.name === "NotAllowedError" || cause.name === "SecurityError");
}

function isSavePickerAbortError(cause: unknown) {
  return cause instanceof DOMException && cause.name === "AbortError";
}

const OUTPUT_FORMATS = [
  { value: "mp3", label: "MP3" }, { value: "wav", label: "WAV" },
  { value: "flac", label: "FLAC" }, { value: "ogg", label: "OGG" },
  { value: "m4a", label: "M4A / AAC" }, { value: "opus", label: "Opus" },
  { value: "aiff", label: "AIFF" },
] as const;

type OutputFormat = typeof OUTPUT_FORMATS[number]["value"];
type QueueStatus = "queued" | "processing" | "ready" | "failed";
type QueueItem = {
  id: string;
  file: File;
  outputName: string;
  title: string;
  metadata: Partial<MetadataDraft>;
  status: QueueStatus;
  error?: string;
  output?: Blob;
  outputFormat?: OutputFormat;
};
type MetadataDraft = {
  artist: string; album: string; albumArtist: string; year: string; genre: string;
  trackNumber: string; discNumber: string; composer: string; publisher: string;
  copyright: string; bpm: string; comment: string; lyrics: string; language: string;
  grouping: string; description: string; encodedBy: string;
};

const EMPTY_METADATA: MetadataDraft = {
  artist: "", album: "", albumArtist: "", year: "", genre: "", trackNumber: "",
  discNumber: "", composer: "", publisher: "", copyright: "", bpm: "", comment: "",
  lyrics: "", language: "", grouping: "", description: "", encodedBy: "",
};

const METADATA_FIELDS: Array<{ key: keyof MetadataDraft; label: string; long?: boolean }> = [
  { key: "artist", label: "Artist" }, { key: "album", label: "Album" },
  { key: "albumArtist", label: "Album artist" }, { key: "year", label: "Year" },
  { key: "genre", label: "Genre" }, { key: "trackNumber", label: "Track number" },
  { key: "discNumber", label: "Disc number" }, { key: "composer", label: "Composer" },
  { key: "publisher", label: "Publisher / label" }, { key: "copyright", label: "Copyright" },
  { key: "bpm", label: "BPM" }, { key: "language", label: "Language" },
  { key: "grouping", label: "Grouping" }, { key: "description", label: "Description" },
  { key: "encodedBy", label: "Encoded by" }, { key: "comment", label: "Comment", long: true },
  { key: "lyrics", label: "Lyrics", long: true },
];

function fileStem(name: string) {
  const last = name.split(/[\\/]/).pop() ?? name;
  return last.replace(/\.[^.]+$/, "").trim() || "audio";
}

function safeName(value: string) {
  return value.trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-").replace(/\s+/g, " ").slice(0, 100) || "converted-audio";
}

function fieldClass() {
  return "mt-1 block min-h-10 w-full min-w-0 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring";
}

function appendWavInfo(buffer: ArrayBuffer, tags: Record<string, string | undefined>) {
  const fields: Array<[string, string | undefined]> = [
    ["INAM", tags.title], ["IART", tags.artist], ["IPRD", tags.album],
    ["ICRD", tags.year], ["IGNR", tags.genre], ["ICMT", tags.comment],
    ["ICOP", tags.copyright], ["IENG", tags.composer], ["IPUB", tags.publisher],
    ["ISFT", tags.encodedBy], ["IBPM", tags.bpm], ["ITRK", tags.trackNumber],
    ["IARL", tags.albumArtist], ["ISBJ", tags.description], ["ILNG", tags.language],
    ["ILYR", tags.lyrics], ["IGRP", tags.grouping], ["IDSC", tags.discNumber],
  ];
  const encoder = new TextEncoder();
  const entries = fields.filter(([, value]) => Boolean(value?.trim())).map(([id, value]) => {
    const text = encoder.encode((value ?? "").trim() + "\0");
    const paddedLength = text.length + (text.length % 2);
    const entry = new Uint8Array(8 + paddedLength);
    for (let i = 0; i < 4; i++) entry[i] = id.charCodeAt(i);
    new DataView(entry.buffer).setUint32(4, text.length, true);
    entry.set(text, 8);
    return entry;
  });
  if (!entries.length) return buffer;
  const infoLength = 4 + entries.reduce((sum, entry) => sum + entry.length, 0);
  const list = new Uint8Array(8 + infoLength + (infoLength % 2));
  const write = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) list[offset + i] = value.charCodeAt(i);
  };
  write(0, "LIST");
  new DataView(list.buffer).setUint32(4, infoLength, true);
  write(8, "INFO");
  let offset = 12;
  for (const entry of entries) { list.set(entry, offset); offset += entry.length; }
  const output = new Uint8Array(buffer.byteLength + list.length);
  output.set(new Uint8Array(buffer), 0);
  output.set(list, buffer.byteLength);
  new DataView(output.buffer).setUint32(4, output.byteLength - 8, true);
  return output.buffer;
}

async function convertWavLocally(
  file: File,
  options: { sampleRate: string; channels: string; bitDepth: WavBitDepth; clearMetadata: boolean; metadata: MetadataDraft; title: string },
) {
  const bytes = await file.arrayBuffer();
  const sourceTags: MusicMetadata = options.clearMetadata ? {} : extractMusicMetadata(new Uint8Array(bytes), file.name);
  const tags: Record<string, string> = {
    title: options.title.trim() || sourceTags.title || fileStem(file.name),
    artist: options.metadata.artist.trim() || sourceTags.artist || "",
    album: options.metadata.album.trim() || sourceTags.album || "",
    albumArtist: options.metadata.albumArtist.trim() || sourceTags.albumArtist || "",
    year: options.metadata.year.trim() || sourceTags.year || "",
    genre: options.metadata.genre.trim() || sourceTags.genre || "",
    trackNumber: options.metadata.trackNumber.trim() || sourceTags.trackNumber || "",
    discNumber: options.metadata.discNumber.trim() || sourceTags.discNumber || "",
    composer: options.metadata.composer.trim() || sourceTags.composer || "",
    publisher: options.metadata.publisher.trim() || sourceTags.publisher || "",
    copyright: options.metadata.copyright.trim() || sourceTags.copyright || "",
    bpm: options.metadata.bpm.trim() || sourceTags.bpm || "",
    comment: options.metadata.comment.trim() || sourceTags.comment || "",
    lyrics: options.metadata.lyrics.trim(), language: options.metadata.language.trim(),
    grouping: options.metadata.grouping.trim(), description: options.metadata.description.trim(),
    encodedBy: options.metadata.encodedBy.trim(),
  };

  const AudioContextConstructor = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextConstructor || typeof OfflineAudioContext === "undefined") {
    throw new Error("This browser does not support offline audio conversion. Connect to the internet to use the online converter.");
  }

  const decodeContext = new AudioContextConstructor();
  let decoded: AudioBuffer;
  try {
    decoded = await decodeContext.decodeAudioData(bytes.slice(0));
  } finally {
    await decodeContext.close().catch(() => undefined);
  }

  const sampleRate = options.sampleRate === "source" ? decoded.sampleRate : Number(options.sampleRate);
  const channelCount = options.channels === "source" ? decoded.numberOfChannels : Number(options.channels);
  if (!Number.isFinite(sampleRate) || sampleRate < 8000 || sampleRate > 192000) throw new Error("Choose a sample rate between 8,000 and 192,000 Hz.");
  if (!Number.isInteger(channelCount) || channelCount < 1 || channelCount > 8) throw new Error("The selected channel layout is not supported.");
  const frames = Math.max(1, Math.ceil(decoded.duration * sampleRate));
  const offline = new OfflineAudioContext(channelCount, frames, sampleRate);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start(0);
  const rendered = await offline.startRendering();
  const channels = Array.from({ length: rendered.numberOfChannels }, (_, index) => rendered.getChannelData(index));
  const pcm = encodeWav(channels, sampleRate, options.bitDepth);
  const tagged = appendWavInfo(pcm, tags);
  return new Blob([tagged], { type: "audio/wav" });
}


function AudioTrackPreview({ file, active, onPlay, onPause }: {
  file: File;
  active: boolean;
  onPlay: () => void;
  onPause: () => void;
}) {
  const [source, setSource] = useState("");
  const [previewError, setPreviewError] = useState("");
  const audioRef = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    setSource(objectUrl);
    setPreviewError("");
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  useEffect(() => {
    if (!active) audioRef.current?.pause();
  }, [active]);

  return (
    <div className="mt-2 min-w-0">
      <audio
        ref={audioRef}
        src={source || undefined}
        controls
        preload="none"
        aria-label={"Play " + file.name}
        className="block h-10 w-full min-w-0"
        onPlay={onPlay}
        onPause={onPause}
        onError={() => setPreviewError("This browser cannot preview this audio format. You can still convert it.")}
      />
      {previewError ? <p className="mt-1 text-xs text-muted" role="status">{previewError}</p> : null}
    </div>
  );
}

export function AudioConvertWorkspace({ initialFile }: { initialFile?: File }) {
  const telemetry = useToolExecutionTelemetry();
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const queueCountRef = useRef(0);
  const [importing, setImporting] = useState(false);
  const [activePreviewId, setActivePreviewId] = useState<string | null>(null);
  const [format, setFormat] = useState<OutputFormat>("mp3");
  const [bitrate, setBitrate] = useState("192");
  const [sampleRate, setSampleRate] = useState("source");
  const [channels, setChannels] = useState("source");
  const [bitDepth, setBitDepth] = useState<WavBitDepth>(24);
  const [metadata, setMetadata] = useState<MetadataDraft>(EMPTY_METADATA);
  const [clearMetadata, setClearMetadata] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [archiveProgress, setArchiveProgress] = useState(0);
  const [progress, setProgress] = useState(0);
  const [batchTotal, setBatchTotal] = useState(0);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const stopAfterCurrentRef = useRef(false);
  const initialFileKeyRef = useRef("");

  const totalBytes = queue.reduce((sum, item) => sum + item.file.size, 0);
  const readyItems = queue.filter((item) => item.status === "ready" && item.output);
  const pendingCount = queue.filter((item) => item.status === "queued" || item.status === "failed").length;

  const addFiles = useCallback((files: File[]) => {
    if (!files.length) return;
    void (async () => {
      setImporting(true);
      setError("");
      setNotice("Reading audio files…");
      const importedFiles: File[] = [];
      const importErrors: string[] = [];
      let skippedOversized = 0;
      let skippedUnsupportedCompression = 0;
      let skippedBeyondQueueLimit = 0;

      try {
        for (const file of files) {
          if (isZipAudioArchive(file)) {
            const availableSlots = Math.max(0, MAX_TRACKS - queueCountRef.current - importedFiles.length);
            if (!availableSlots) {
              skippedBeyondQueueLimit += 1;
              continue;
            }
            try {
              const result = await extractAudioFilesFromZip(file, availableSlots);
              importedFiles.push(...result.files);
              skippedOversized += result.skippedOversized;
              skippedUnsupportedCompression += result.skippedUnsupportedCompression;
              skippedBeyondQueueLimit += result.skippedBeyondQueueLimit;
            } catch (cause) {
              importErrors.push(cause instanceof Error ? cause.message : "Could not read " + file.name + ".");
            }
          } else if (isSupportedAudioFile(file)) {
            importedFiles.push(file);
          } else {
            importErrors.push(file.name + " is not a supported audio file or ZIP archive.");
          }
        }

        const oversizedFiles = importedFiles.filter((file) => file.size <= 0 || file.size > MAX_FILE_BYTES).length;
        const availableSlots = Math.max(0, MAX_TRACKS - queueCountRef.current);
        const accepted = importedFiles
          .filter((file) => file.size > 0 && file.size <= MAX_FILE_BYTES)
          .slice(0, availableSlots);

        if (accepted.length) {
          queueCountRef.current += accepted.length;
          setQueue((current) => [...current, ...accepted.map((file) => ({
            id: file.name + "-" + file.lastModified + "-" + Math.random().toString(16).slice(2),
            file, outputName: fileStem(file.name), title: "", metadata: {}, status: "queued" as const,
          }))]);
          setNotice("Added " + accepted.length + (accepted.length === 1 ? " song." : " songs."));
        } else {
          setNotice("");
        }

        const warnings = [...importErrors];
        if (oversizedFiles || skippedOversized) warnings.push("Songs over 50 MB were skipped.");
        if (skippedUnsupportedCompression) warnings.push("Some ZIP entries use a compression method that is not supported.");
        if (skippedBeyondQueueLimit || importedFiles.length - oversizedFiles > accepted.length) {
          warnings.push("The queue holds up to 50 songs. Extra songs were skipped.");
        }
        if (!accepted.length && !warnings.length) warnings.push("No supported audio files were found.");
        if (warnings.length) setError(warnings.join(" "));
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Could not add these audio files.");
        setNotice("");
      } finally {
        setImporting(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (!initialFile) return;
    const key = initialFile.name + ":" + initialFile.size + ":" + initialFile.lastModified;
    if (initialFileKeyRef.current === key) return;
    initialFileKeyRef.current = key;
    addFiles([initialFile]);
  }, [initialFile, addFiles]);

  const updateItem = (id: string, patch: Partial<QueueItem>) => {
    setQueue((current) => current.map((item) => item.id === id ? { ...item, ...patch } : item));
  };

  const convertOne = async (item: QueueItem) => {
    const trackMetadata = Object.fromEntries(METADATA_FIELDS.map(({ key }) => [key, item.metadata[key] === undefined ? metadata[key] : item.metadata[key].trim()])) as MetadataDraft;
    if (format === "wav") {
      try {
        return await convertWavLocally(item.file, {
          sampleRate, channels, bitDepth, clearMetadata, metadata: trackMetadata, title: item.title,
        });
      } catch (localError) {
        if (!navigator.onLine) throw localError;
        setNotice("This song needs online processing because the browser could not decode it locally.");
      }
    } else if (!navigator.onLine) {
      throw new Error("This format needs an internet connection. WAV conversion is available offline.");
    }

    const result = await jobs.run({
      toolId: "audio-convert-studio",
      operation: "server-media:audio-convert",
      preferredRuntime: "server",
      inputBytes: item.file.size,
      inputMime: item.file.type || "application/octet-stream",
      params: {
        input: item.file,
        fileName: item.file.name,
        outputName: safeName(item.outputName) + "." + format,
        format,
        bitrate: Number(bitrate),
        sampleRate: sampleRate === "source" ? 0 : Number(sampleRate),
        channels: channels === "source" ? 0 : Number(channels),
        clearMetadata,
        title: item.title.trim(),
        ...trackMetadata,
      },
    });
    return result.blob;
  };

  const startBatch = async () => {
    if (processing || archiving || !queue.length || !pendingCount) return;
    setError("");
    setNotice("");
    setProgress(0);
    setProcessing(true);
    stopAfterCurrentRef.current = false;
    const pending = queue.filter((item) => item.status === "queued" || item.status === "failed");
    setBatchTotal(pending.length);
    let completed = 0;
    let succeeded = 0;
    for (const item of pending) {
      if (stopAfterCurrentRef.current) break;
      updateItem(item.id, { status: "processing", error: undefined, output: undefined });
      try {
        const output = await convertOne(item);
        updateItem(item.id, { status: "ready", output, outputFormat: format, error: undefined });
        succeeded += 1;
      } catch (cause) {
        updateItem(item.id, { status: "failed", output: undefined, outputFormat: undefined, error: cause instanceof Error ? cause.message : "Conversion failed." });
      }
      completed += 1;
      setProgress(completed);
    }
    setProcessing(false);
    const previouslyReady = queue.filter((item) => item.status === "ready").length;
    setNotice(stopAfterCurrentRef.current
      ? "Stopped after the current song. " + (previouslyReady + succeeded) + " songs are ready."
      : "Batch finished. " + (previouslyReady + succeeded) + " songs are ready.");
    telemetry?.finish(succeeded > 0 ? "success" : "failure", succeeded > 0 ? undefined : "AUDIO_BATCH_CONVERSION_FAILED");
  };

  const downloadZip = () => {
    if (!readyItems.length || processing || archiving) return;

    const entries: Array<{ name: string; blob: Blob }> = [];
    const used = new Set<string>();
    for (const item of readyItems) {
      const base = safeName(item.outputName);
      const outputFormat = item.outputFormat ?? format;
      let name = base + "." + outputFormat;
      let suffix = 2;
      while (used.has(name.toLowerCase())) name = base + "-" + suffix++ + "." + outputFormat;
      used.add(name.toLowerCase());
      entries.push({ name, blob: item.output! });
    }

    // Request the save picker synchronously from this click, before starting ZIP work.
    // Chain createWritable() onto the picker promise here, while transient user
    // activation is still active: browsers reject a createWritable() that is only
    // requested after the picker dialog finishes ("The request is not allowed by
    // the user agent or the platform in the current context").
    const picker = (window as AudioConvertWindow).showSaveFilePicker;
    let saveWritablePromise: Promise<WritableStream<Uint8Array>> | null = null;
    if (picker) {
      try {
        const saveHandlePromise = picker.call(window, {
          suggestedName: "audio-converted.zip",
          types: [{ description: "ZIP archive", accept: { "application/zip": [".zip"] } }],
        });
        saveWritablePromise = saveHandlePromise.then((handle) => handle.createWritable());
      } catch (cause) {
        saveWritablePromise = Promise.reject(cause);
      }
    }
    void createAndDownloadZip(entries, saveWritablePromise);
  };

  const createAndDownloadZip = async (
    entries: Array<{ name: string; blob: Blob }>,
    saveWritablePromise: Promise<WritableStream<Uint8Array>> | null,
  ) => {
    if (!entries.length || archiving) return;
    setError("");
    setArchiveProgress(0);
    setNotice("Preparing one ZIP package for the converted songs…");
    setArchiving(true);

    const totalBytes = entries.reduce((sum, entry) => sum + entry.blob.size, 0);
    const bufferedChunks: ArrayBuffer[] = [];
    let bufferedBytes = 0;
    let output: WritableStream<Uint8Array> | null = null;
    let savedToFile = false;

    try {
      if (saveWritablePromise) {
        try {
          output = await saveWritablePromise;
          savedToFile = true;
        } catch (cause) {
          if (isSavePickerAbortError(cause)) {
            setNotice("ZIP saving was cancelled.");
            return;
          }
          if (!isSavePickerPermissionError(cause)) throw cause;
          if (totalBytes > MAX_BROWSER_BUFFER_BYTES) {
            throw new Error("Your browser blocked direct file writing and cannot safely buffer this batch in memory. Open enV in Chrome or Edge and try again.");
          }
          setNotice("Direct saving was blocked by your browser. Preparing a normal browser download.");
        }
      }

      if (!output) {
        if (totalBytes > MAX_BROWSER_BUFFER_BYTES) {
          throw new Error("This batch is too large for a safe in-memory ZIP download in this browser. Open enV in Chrome or Edge and use Save file to package the entire batch.");
        }
        output = new WritableStream<Uint8Array>({
          write(chunk) {
            bufferedBytes += chunk.byteLength;
            if (bufferedBytes > MAX_BROWSER_BUFFER_BYTES) {
              throw new Error("The ZIP package exceeds this browser's 256 MB download buffer.");
            }
            const copy = new Uint8Array(chunk.byteLength);
            copy.set(chunk);
            bufferedChunks.push(copy.buffer as ArrayBuffer);
          },
        });
      }

      await writeAudioConvertArchive(entries, output, (completedBytes, archiveBytes, currentName) => {
        setArchiveProgress(archiveBytes ? Math.min(100, Math.round((completedBytes / archiveBytes) * 100)) : 100);
        setNotice("Adding " + currentName + " to the ZIP package…");
      });

      if (savedToFile) {
        setNotice(entries.length + " converted songs saved together as audio-converted.zip.");
      } else {
        downloadBlob(new Blob(bufferedChunks, { type: "application/zip" }), "audio-converted.zip");
        setNotice(entries.length + " converted songs downloaded together as one ZIP package.");
      }
      setArchiveProgress(100);
    } catch (cause) {
      try {
        await output?.abort(cause);
      } catch {
        // The ZIP writer may already have closed or aborted the destination.
      }
      setError(cause instanceof Error ? cause.message : "Could not create the batch ZIP package.");
    } finally {
      setArchiving(false);
    }
  };

  const clearQueue = () => {
    if (processing || archiving) return;
    setQueue([]);
    queueCountRef.current = 0;
    setActivePreviewId(null);
    setProgress(0);
    setBatchTotal(0);
    setNotice("");
    setError("");
  };

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-background p-3 sm:p-5">
      <header className="space-y-1">
        <div className="flex items-center gap-2">
          <Music2 className="size-5 text-accent" aria-hidden="true" />
          <h2 className="text-xl font-semibold">Audio Convert Studio</h2>
        </div>
        <p className="text-sm text-muted">Convert one song or a batch of up to 50. The original files stay unchanged.</p>
      </header>

      <FileDropzone
        accept={AUDIO_INPUT_ACCEPT}
        multiple
        disabled={processing || importing || archiving || queue.length >= MAX_TRACKS}
        label="Add audio files or ZIP"
        hint="Up to 50 songs · ZIP supported · 50 MB per song"
        onFiles={addFiles}
      />

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block min-w-0 text-sm font-medium">
          Output format
          <select className={fieldClass()} value={format} disabled={processing} onChange={(event) => setFormat(event.target.value as OutputFormat)}>
            {OUTPUT_FORMATS.map((item) => <option key={item.value} value={item.value}>{item.label}{item.value === "wav" ? " · Offline" : ""}</option>)}
          </select>
        </label>
        {format === "wav" ? (
          <label className="block min-w-0 text-sm font-medium">
            WAV quality
            <select className={fieldClass()} value={String(bitDepth)} disabled={processing} onChange={(event) => setBitDepth(Number(event.target.value) as WavBitDepth)}>
              <option value="16">16-bit PCM</option>
              <option value="24">24-bit PCM</option>
              <option value="32">32-bit float</option>
            </select>
          </label>
        ) : (
          <label className="block min-w-0 text-sm font-medium">
            Bitrate
            <select className={fieldClass()} value={bitrate} disabled={processing} onChange={(event) => setBitrate(event.target.value)}>
              {[96, 128, 160, 192, 256, 320].map((rate) => <option key={rate} value={rate}>{rate} kbps</option>)}
            </select>
          </label>
        )}
        <label className="block min-w-0 text-sm font-medium">
          Sample rate
          <select className={fieldClass()} value={sampleRate} disabled={processing} onChange={(event) => setSampleRate(event.target.value)}>
            <option value="source">Keep original</option>
            {[22050, 32000, 44100, 48000, 88200, 96000].map((rate) => <option key={rate} value={String(rate)}>{rate.toLocaleString()} Hz</option>)}
          </select>
        </label>
        <label className="block min-w-0 text-sm font-medium">
          Channels
          <select className={fieldClass()} value={channels} disabled={processing} onChange={(event) => setChannels(event.target.value)}>
            <option value="source">Keep original</option>
            <option value="1">Mono</option>
            <option value="2">Stereo</option>
          </select>
        </label>
      </div>

      <details className="rounded-xl border border-border px-3 py-3">
        <summary className="cursor-pointer text-sm font-semibold">Default metadata for all songs</summary>
        <p className="mt-2 text-xs text-muted">Blank fields keep the current tag when the format supports it.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {METADATA_FIELDS.map((field) => (
            <label key={field.key} className={"block min-w-0 text-sm" + (field.long ? " sm:col-span-2" : "")}>
              {field.label}
              {field.long ? (
                <textarea className={fieldClass()} rows={field.key === "lyrics" ? 3 : 2} maxLength={field.key === "lyrics" ? 8000 : 2000} value={metadata[field.key]} disabled={processing} onChange={(event) => setMetadata((current) => ({ ...current, [field.key]: event.target.value }))} />
              ) : (
                <input className={fieldClass()} maxLength={512} value={metadata[field.key]} disabled={processing} onChange={(event) => setMetadata((current) => ({ ...current, [field.key]: event.target.value }))} />
              )}
            </label>
          ))}
        </div>
        <label className="mt-3 flex items-start gap-2 text-xs text-muted">
          <input type="checkbox" className="mt-0.5 size-4 shrink-0" checked={clearMetadata} disabled={processing} onChange={(event) => setClearMetadata(event.target.checked)} />
          <span>Remove existing tags and use only the details entered here.</span>
        </label>
      </details>

      {queue.length ? (
        <section className="space-y-3 rounded-xl border border-border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold">{queue.length} of {MAX_TRACKS} songs</h3>
              <p className="text-xs text-muted">{formatFileSize(totalBytes)} selected · {readyItems.length} ready</p>
            </div>
            <button type="button" className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs text-muted hover:bg-surface-2 disabled:opacity-50" disabled={processing || archiving} onClick={clearQueue}>
              <Trash2 size={14} /> Clear
            </button>
          </div>
          <div className="space-y-3">
            {queue.map((item) => (
              <article key={item.id} className="min-w-0 rounded-lg border border-border bg-surface-2/40 px-3 py-3">
                <div className="flex min-w-0 items-center gap-2 text-sm">
                  <span className="min-w-0 flex-1 truncate font-medium">{item.file.name}</span>
                  <span className="shrink-0 text-xs text-muted">{item.status === "ready" ? "Ready" : item.status === "processing" ? "Converting" : item.status === "failed" ? "Failed" : "Waiting"}</span>
                  <span className="shrink-0 text-xs text-muted">{formatFileSize(item.file.size)}</span>
                </div>
                <AudioTrackPreview
                  file={item.file}
                  active={activePreviewId === item.id}
                  onPlay={() => setActivePreviewId(item.id)}
                  onPause={() => setActivePreviewId((current) => current === item.id ? null : current)}
                />
                <details className="mt-3 rounded-lg border border-border px-3 py-2">
                  <summary className="cursor-pointer text-xs font-semibold">Song settings and tags</summary>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    <label className="min-w-0 text-xs text-muted">Output file name
                      <input className={fieldClass()} value={item.outputName} disabled={processing} onChange={(event) => updateItem(item.id, { outputName: event.target.value })} />
                    </label>
                    <label className="min-w-0 text-xs text-muted">Track title
                      <input className={fieldClass()} value={item.title} placeholder="Keep current title" disabled={processing} onChange={(event) => updateItem(item.id, { title: event.target.value })} />
                    </label>
                  </div>
                  <details className="mt-3 rounded-lg border border-border px-3 py-2">
                    <summary className="cursor-pointer text-xs font-semibold">Edit this song's tags</summary>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      {METADATA_FIELDS.map((field) => (
                        <label key={field.key} className={"block min-w-0 text-xs text-muted" + (field.long ? " sm:col-span-2" : "")}>
                          {field.label}
                          {field.long ? (
                            <textarea className={fieldClass()} rows={2} value={item.metadata[field.key] ?? ""} disabled={processing} onChange={(event) => updateItem(item.id, { metadata: { ...item.metadata, [field.key]: event.target.value } })} />
                          ) : (
                            <input className={fieldClass()} value={item.metadata[field.key] ?? ""} disabled={processing} onChange={(event) => updateItem(item.id, { metadata: { ...item.metadata, [field.key]: event.target.value } })} />
                          )}
                        </label>
                      ))}
                    </div>
                  </details>
                </details>
                {item.error ? <p className="mt-2 text-xs text-danger" role="alert">{item.error}</p> : null}
                {item.output ? <button type="button" className="mt-2 inline-flex min-h-9 items-center gap-2 rounded-lg border border-border px-3 text-xs font-medium hover:bg-surface-2" onClick={() => downloadBlob(item.output!, safeName(item.outputName) + "." + (item.outputFormat ?? format))}><Download size={14} /> Download song</button> : null}
              </article>
            ))}
          </div>
          {processing ? (
            <div className="space-y-2" aria-live="polite">
              <div className="h-2 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full bg-accent transition-all" style={{ width: Math.min(100, progress / Math.max(1, batchTotal) * 100) + "%" }} /></div>
              <p className="text-xs text-muted">Song {progress} of {batchTotal}</p>
            </div>
          ) : null}
        </section>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={() => void startBatch()} disabled={!queue.length || !pendingCount || processing || importing || archiving}>
          {processing ? "Converting…" : readyItems.length ? "Convert remaining songs" : "Convert songs"}
        </Button>
        {processing ? <Button type="button" variant="ghost" onClick={() => { stopAfterCurrentRef.current = true; setNotice("The current song will finish before the batch stops."); }}>Stop after this song</Button> : null}
        {importing ? <span className="self-center text-xs text-muted" role="status">Adding songs…</span> : null}
        {!processing && readyItems.length ? (
          <Button type="button" variant="ghost" onClick={downloadZip} disabled={archiving}>
            {archiving ? "Preparing ZIP… " + archiveProgress + "%" : "Download " + readyItems.length + " ready songs as ZIP"}
          </Button>
        ) : null}
      </div>

      {archiving ? (
        <div className="space-y-2" aria-live="polite">
          <div className="h-2 overflow-hidden rounded-full bg-surface-2">
            <div className="h-full rounded-full bg-accent transition-all" style={{ width: archiveProgress + "%" }} />
          </div>
          <p className="text-xs text-muted">Creating ZIP package · {archiveProgress}%</p>
        </div>
      ) : null}

      <p className="text-xs text-muted">WAV conversion and WAV tag editing run on this device. Other formats use online conversion. A failed song does not stop the rest.</p>
      {notice ? <p className="text-sm text-muted" role="status">{notice}</p> : null}
      <ErrorBanner message={error} />
    </section>
  );
}
