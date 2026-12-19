/**
 * Deterministic video export: render frame N at scene time N / fps, encode it, wrap everything in an MP4.
 *
 * All browser pieces are injected (`VideoEncoderAdapter`, `AudioEncoderAdapter`, `FrameSource`) so the loop can
 * be tested in Node. `makeWebCodecsAdapters` at the bottom is the only code that touches real browser APIs.
 */
import { ChunkSpill, Mp4Muxer } from "./mp4-muxer.ts";
import type { ChunkInfo, StoredChunkInfo } from "./mp4-muxer.ts";

export type { ChunkInfo } from "./mp4-muxer.ts";

export type ExportQuality = "low" | "medium" | "high";

export interface FrameSource {
  width: number;
  height: number;
  fps: number;
  frameCount: number;
  /** Draw frame `frame` (scene time = frame / fps) and return what the encoder adapter accepts (a canvas in the browser). */
  renderFrame(frame: number): Promise<unknown>;
}

export interface VideoEncoderAdapter {
  configure(cfg: { width: number; height: number; fps: number; bitrate: number; codec: string }): Promise<void>;
  /** Encode one frame whose presentation time is frameIndex / fps. Must resolve only when the encoder can take more work. */
  encode(frame: unknown, frameIndex: number, forceKey: boolean): Promise<void>;
  flush(): Promise<void>;
  close(): void;
  /** `meta.avcC` arrives with the first chunk (WebCodecs decoderConfig.description). */
  onChunk(cb: (c: ChunkInfo, meta: { avcC?: Uint8Array }) => void): void;
}

export interface AudioEncodingSettings {
  codec: "aac" | "opus";
  sampleRate: number;
  channels: number;
  frameSamples: number;
}

export interface AudioEncoderAdapter {
  configure(cfg: { sampleRate: number; channels: number; bitrate: number }): Promise<AudioEncodingSettings>;
  encode(samples: Float32Array, timestampUs: number): Promise<void>;
  flush(): Promise<void>;
  close(): void;
  /** The selected codec's decoder configuration arrives with the first chunk. */
  onChunk(cb: (c: ChunkInfo, meta: { audioSpecificConfig?: Uint8Array; opusHead?: Uint8Array }) => void): void;
}

export interface ExportRequest {
  source: FrameSource;
  /** Mono audio covering the video. Ignored when no `audioEncoder` is given. */
  audio: { sampleRate: number; samples: Float32Array } | null;
  quality: ExportQuality;
  video: VideoEncoderAdapter;
  audioEncoder?: AudioEncoderAdapter;
  onProgress?(done: number, total: number): void;
  signal?: AbortSignal;
  /** Seconds between key frames. Default 2. */
  keyFrameEverySeconds?: number;
  /**
   * Called once, after the last frame has been rendered and handed to the encoder. The picture-making memory (the 3D view,
   * decoded photos) is no longer needed then, so a caller can free it before the sound is encoded and the file is put together.
   */
  onFramesDone?(): void;
}

const BITS_PER_PIXEL: Record<ExportQuality, number> = { low: 0.06, medium: 0.1, high: 0.16 };
const AAC_FRAME = 1024;
const OPUS_FRAME = 960; // 20 ms at Opus's 48 kHz decoding rate
const AUDIO_BITRATE = 128_000;

/**
 * WebCodecs' raw Opus packet format ("opus") does not have to return a decoder description.
 * MP4 still needs a dOps box, so provide the default mono/stereo Opus identification header
 * when the browser omits one. The muxer converts its little-endian fields into dOps.
 */
export function makeOpusIdentificationHeader(channels: number, inputSampleRate = 48_000): Uint8Array {
  if (!Number.isInteger(channels) || channels < 1 || channels > 2) {
    throw new Error("The MP4 Opus fallback header supports mono or stereo audio only.");
  }
  if (!Number.isInteger(inputSampleRate) || inputSampleRate < 1) {
    throw new Error("The Opus input sample rate must be a positive whole number.");
  }
  const header = new Uint8Array(19);
  header.set(new TextEncoder().encode("OpusHead"), 0);
  header[8] = 1; // OpusHead version
  header[9] = channels;
  // pre-skip, output gain and mapping family are zero for raw WebCodecs Opus packets.
  new DataView(header.buffer).setUint32(12, inputSampleRate, true);
  return header;
}

/** Bits per second for a quality level: bits-per-pixel-per-frame × pixels × fps, kept between 0.5 and 40 Mbps. */
export function bitrateFor(quality: ExportQuality, width: number, height: number, fps: number): number {
  const raw = Math.round(BITS_PER_PIXEL[quality] * width * height * fps);
  return Math.min(40_000_000, Math.max(500_000, raw));
}

/** H.264 High profile with the smallest level whose frame-size and macroblock-rate limits fit the video. */
export function avcCodecString(width: number, height: number, fps: number): string {
  const frameMbs = Math.ceil(width / 16) * Math.ceil(height / 16);
  const rate = frameMbs * fps;
  const levels: [number, number, number][] = [
    [0x1f, 3600, 108_000],
    [0x28, 8192, 245_760],
    [0x2a, 8704, 522_240],
    [0x33, 36_864, 983_040],
    [0x34, 36_864, 2_073_600],
  ];
  const level = levels.find(([, maxFrame, maxRate]) => frameMbs <= maxFrame && rate <= maxRate) ?? levels[levels.length - 1];
  return `avc1.6400${level[0].toString(16).padStart(2, "0")}`;
}

export interface SupportEnv {
  hasVideoEncoder: boolean;
  hasAudioEncoder: boolean;
  /** Result of VideoEncoder.isConfigSupported for H.264, or null when it has not been checked. */
  h264Supported: boolean | null;
  width: number;
  height: number;
  frameCount: number;
  /** True when dialogue or scene audio must be present in the exported file. */
  requiresAudio?: boolean;
}

/** Plain-words answer to "can this device make the video?". When ok is true, `reason` may carry a gentle note. */
export function checkExportSupport(env: SupportEnv): { ok: boolean; reason?: string } {
  if (!env.hasVideoEncoder) return { ok: false, reason: "This browser cannot make videos. Try Chrome, Edge or Safari 16.4 or newer." };
  if (env.h264Supported === false) return { ok: false, reason: "This device cannot create MP4 (H.264) videos. Try another browser or device." };
  if (env.width % 2 !== 0 || env.height % 2 !== 0) return { ok: false, reason: "The video width and height must be even numbers. Change them in the scene settings." };
  if (env.width * env.height > 4096 * 2304) return { ok: false, reason: "The video is larger than this device can make. Lower the width and height in the scene settings." };
  if (env.frameCount < 1) return { ok: false, reason: "The scene has no frames. Make its duration longer." };
  if (env.requiresAudio && !env.hasAudioEncoder) return { ok: false, reason: "This browser cannot encode the audio track required by this scene. Try Chrome, Edge or Safari 16.4 or newer." };
  if (!env.hasAudioEncoder) return { ok: true, reason: "This browser cannot add sound to videos, so the video will be silent." };
  return { ok: true };
}

function abortError(): Error {
  const e = new Error("The video was cancelled.");
  e.name = "AbortError";
  return e;
}

/**
 * Renders frames 0..frameCount-1 strictly in order, one at a time, and returns the finished MP4.
 * Encoders are always closed, even when something fails or the request is cancelled.
 * The whole file is built as one array, which is fine for short videos and for tests.
 */
export async function exportMp4(req: ExportRequest): Promise<Uint8Array> {
  return (await runExport(req, false)) as Uint8Array;
}

/**
 * The same video as `exportMp4`, made for long videos and phones: the encoded frames are moved into Blob segments as they
 * arrive and the file is stitched together from them, so no array the size of the whole video is ever needed.
 */
export async function exportMp4Blob(req: ExportRequest): Promise<Blob> {
  return (await runExport(req, true)) as Blob;
}

async function runExport(req: ExportRequest, asBlob: boolean): Promise<Uint8Array | Blob> {
  const { source, video, audioEncoder, signal } = req;
  const { width, height, fps, frameCount } = source;
  if (!Number.isInteger(frameCount) || frameCount < 1) throw new Error("The scene has no frames to make into a video.");
  if (!(fps > 0)) throw new Error("The frame rate must be above zero.");
  if (width % 2 !== 0 || height % 2 !== 0) throw new Error("The video width and height must be even numbers.");

  const videoSpill = asBlob ? new ChunkSpill() : null;
  const videoChunks: (ChunkInfo | StoredChunkInfo)[] = [];
  const audioChunks: ChunkInfo[] = [];
  let avcC: Uint8Array | undefined;
  let audioSettings: AudioEncodingSettings | undefined;
  let audioSpecificConfig: Uint8Array | undefined;
  let opusHead: Uint8Array | undefined;
  video.onChunk((c, meta) => {
    if (meta.avcC && !avcC) avcC = meta.avcC;
    videoChunks.push(videoSpill ? videoSpill.store(c) : c);
  });
  audioEncoder?.onChunk((c, meta) => {
    if (meta.audioSpecificConfig && !audioSpecificConfig) audioSpecificConfig = meta.audioSpecificConfig;
    if (meta.opusHead && !opusHead) opusHead = meta.opusHead;
    audioChunks.push(c);
  });

  const frameUs = 1_000_000 / fps;
  const keyEvery = Math.max(1, Math.round((req.keyFrameEverySeconds ?? 2) * fps));
  const checkAbort = () => {
    if (signal?.aborted) throw abortError();
  };

  try {
    checkAbort();
    if (req.audio && req.audio.samples.length > 0 && !audioEncoder) {
      throw new Error("An audio track was requested, but this browser cannot encode audio. No mute video was exported.");
    }
    await video.configure({ width, height, fps, bitrate: bitrateFor(req.quality, width, height, fps), codec: avcCodecString(width, height, fps) });
    const withAudio = !!(audioEncoder && req.audio && req.audio.samples.length > 0);
    if (audioEncoder && withAudio) {
      audioSettings = await audioEncoder.configure({ sampleRate: req.audio!.sampleRate, channels: 1, bitrate: AUDIO_BITRATE });
    }

    for (let frame = 0; frame < frameCount; frame++) {
      checkAbort();
      const image = await source.renderFrame(frame);
      checkAbort();
      await video.encode(image, frame, frame % keyEvery === 0);
      req.onProgress?.(frame + 1, frameCount);
    }
    req.onFramesDone?.();

    if (audioEncoder && withAudio && audioSettings) {
      // Cover exactly the video's length: resample if the selected codec needs another supported
      // rate, cut longer audio and pad shorter audio with silence.
      const { sampleRate: sourceRate, samples } = req.audio!;
      const targetRate = audioSettings.sampleRate;
      const frameSamples = audioSettings.frameSamples;
      const total = Math.ceil((frameCount / fps) * targetRate);
      for (let at = 0; at < total; at += frameSamples) {
        checkAbort();
        const block = new Float32Array(frameSamples);
        const count = Math.min(frameSamples, total - at);
        if (sourceRate === targetRate) {
          block.set(samples.subarray(at, Math.min(at + count, samples.length)));
        } else {
          const ratio = sourceRate / targetRate;
          for (let i = 0; i < count; i++) {
            const sourcePosition = (at + i) * ratio;
            if (sourcePosition >= samples.length) break;
            const lower = Math.floor(sourcePosition);
            const upper = Math.min(samples.length - 1, lower + 1);
            const fraction = sourcePosition - lower;
            block[i] = samples[lower] * (1 - fraction) + samples[upper] * fraction;
          }
        }
        await audioEncoder.encode(block, Math.round((at / targetRate) * 1_000_000));
      }
      await audioEncoder.flush();
    }
    await video.flush();
    checkAbort();

    if (!avcC) throw new Error("The video encoder did not report its settings, so the file cannot be written.");
    const useAac = audioChunks.length > 0 && !!audioSpecificConfig && audioSettings?.codec === "aac" && !!req.audio;
    const useOpus = audioChunks.length > 0 && !!opusHead && audioSettings?.codec === "opus" && !!req.audio;
    if (audioChunks.length > 0 && audioSettings?.codec === "opus" && !opusHead) {
      throw new Error("The Opus encoder did not return the decoder header needed to keep the spoken audio in MP4.");
    }
    if (audioChunks.length > 0 && audioSettings?.codec === "aac" && !audioSpecificConfig) {
      throw new Error("The AAC encoder did not return the decoder configuration needed to keep the spoken audio in MP4.");
    }
    const muxer = new Mp4Muxer({
      video: { codec: "avc", width, height, avcC },
      audio: useAac
        ? { codec: "aac", sampleRate: audioSettings!.sampleRate, channels: audioSettings!.channels, audioSpecificConfig: audioSpecificConfig! }
        : useOpus
          ? { codec: "opus", sampleRate: 48000, channels: audioSettings!.channels, opusHead: opusHead! }
          : undefined,
    });
    for (const c of videoChunks) muxer.addVideoChunk({ ...c, durationUs: c.durationUs > 0 ? c.durationUs : Math.round(frameUs) });
    if (useAac || useOpus) {
      const origin = audioChunks[0].timestampUs; // the muxer wants each track to start at 0
      for (const c of audioChunks) muxer.addAudioChunk({ ...c, timestampUs: c.timestampUs - origin });
    }
    return asBlob ? muxer.finishToBlob() : muxer.finish();
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") throw e;
    const message = e instanceof Error ? e.message : String(e);
    if (/array buffer allocation failed|invalid (?:typed )?array length/i.test(message)) {
      throw new Error("Making the video failed: this device ran out of memory. Choose a lower quality, a smaller size or a shorter video, then try again.");
    }
    throw new Error(/^(The |This |Making)/.test(message) ? message : `Making the video failed: ${message}`);
  } finally {
    for (const closable of [video, audioEncoder]) {
      try {
        closable?.close();
      } catch {
        // closing an encoder that already failed is not worth reporting
      }
    }
  }
}

// ---- real browser adapters (cannot run in Node; kept small) ----------------------------------

interface BrowserGlobals {
  VideoEncoder?: any;
  VideoFrame?: any;
  AudioEncoder?: any;
  AudioData?: any;
}

/** Thin wrappers over WebCodecs. Returns null when the browser has no VideoEncoder. UNVERIFIED outside a real browser. */
export function makeWebCodecsAdapters(g: BrowserGlobals): { video: VideoEncoderAdapter; audio?: AudioEncoderAdapter } | null {
  if (!g.VideoEncoder || !g.VideoFrame) return null;

  const waitForRoom = async (enc: any, limit: number) => {
    while (enc.encodeQueueSize > limit) await new Promise<void>((resolve) => enc.addEventListener("dequeue", () => resolve(), { once: true }));
  };

  let venc: any;
  let vfail: Error | null = null;
  let vcb: ((c: ChunkInfo, meta: { avcC?: Uint8Array }) => void) | null = null;
  let vfps = 30;
  const video: VideoEncoderAdapter = {
    onChunk(cb) {
      vcb = cb;
    },
    async configure(cfg) {
      vfps = cfg.fps;
      const config = { codec: cfg.codec, width: cfg.width, height: cfg.height, bitrate: cfg.bitrate, framerate: cfg.fps, avc: { format: "avc" }, latencyMode: "quality" };
      const support = await g.VideoEncoder.isConfigSupported(config);
      if (!support.supported) throw new Error("This device cannot create MP4 (H.264) videos of this size. Try a smaller video size.");
      venc = new g.VideoEncoder({
        output: (chunk: any, meta: any) => {
          const data = new Uint8Array(chunk.byteLength);
          chunk.copyTo(data);
          const description = meta?.decoderConfig?.description;
          vcb?.({ data, timestampUs: chunk.timestamp, durationUs: chunk.duration ?? Math.round(1_000_000 / vfps), isKey: chunk.type === "key" }, { avcC: description ? new Uint8Array(description as ArrayBuffer) : undefined });
        },
        error: (e: Error) => {
          vfail = e;
        },
      });
      venc.configure(config);
    },
    async encode(frame, index, forceKey) {
      if (vfail) throw vfail;
      const vf = new g.VideoFrame(frame as any, { timestamp: Math.round((index * 1_000_000) / vfps), duration: Math.round(1_000_000 / vfps) });
      try {
        venc.encode(vf, { keyFrame: forceKey });
      } finally {
        vf.close();
      }
      await waitForRoom(venc, 4);
    },
    async flush() {
      await venc.flush();
      if (vfail) throw vfail;
    },
    close() {
      if (venc && venc.state !== "closed") venc.close();
    },
  };

  if (!g.AudioEncoder || !g.AudioData) return { video };

  let aenc: any;
  let afail: Error | null = null;
  let acb: ((c: ChunkInfo, meta: { audioSpecificConfig?: Uint8Array; opusHead?: Uint8Array }) => void) | null = null;
  let arate = 48000;
  let selected: AudioEncodingSettings | undefined;
  const audio: AudioEncoderAdapter = {
    onChunk(cb) {
      acb = cb;
    },
    async configure(cfg) {
      const candidates = [
        {
          codec: "aac" as const,
          config: { codec: "mp4a.40.2", sampleRate: cfg.sampleRate, numberOfChannels: cfg.channels, bitrate: cfg.bitrate },
          settings: { codec: "aac" as const, sampleRate: cfg.sampleRate, channels: cfg.channels, frameSamples: AAC_FRAME },
        },
        {
          codec: "opus" as const,
          // MP4 carries raw Opus packets in its Opus sample entry. Ogg encapsulation
          // is a different bitstream format and is rejected by several Chromium builds.
          config: { codec: "opus", sampleRate: 48000, numberOfChannels: cfg.channels, bitrate: cfg.bitrate, opus: { format: "opus", frameDuration: 20_000, application: "audio", signal: "voice" } },
          settings: { codec: "opus" as const, sampleRate: 48000, channels: cfg.channels, frameSamples: OPUS_FRAME },
        },
      ];
      const errors: string[] = [];
      for (const candidate of candidates) {
        let encoder: any;
        try {
          const support = await g.AudioEncoder.isConfigSupported(candidate.config);
          if (!support.supported) {
            errors.push(candidate.codec === "aac" ? "AAC is unavailable" : "Opus is unavailable");
            continue;
          }
          encoder = new g.AudioEncoder({
            output: (chunk: any, meta: any) => {
              const data = new Uint8Array(chunk.byteLength);
              chunk.copyTo(data);
              const description = meta?.decoderConfig?.description;
              const frameDuration = Math.round((candidate.settings.frameSamples / candidate.settings.sampleRate) * 1_000_000);
              acb?.(
                { data, timestampUs: chunk.timestamp, durationUs: chunk.duration ?? frameDuration, isKey: true },
                candidate.codec === "aac"
                  ? { audioSpecificConfig: description ? new Uint8Array(description as ArrayBuffer) : undefined }
                  : {
                      opusHead: description
                        ? new Uint8Array(description as ArrayBuffer)
                        : makeOpusIdentificationHeader(candidate.settings.channels, candidate.settings.sampleRate),
                    },
              );
            },
            error: (e: Error) => {
              afail = e;
            },
          });
          encoder.configure(candidate.config);
          aenc = encoder;
          selected = candidate.settings;
          arate = candidate.settings.sampleRate;
          return candidate.settings;
        } catch (error) {
          try {
            if (encoder && encoder.state !== "closed") encoder.close();
          } catch { /* try the next codec */ }
          errors.push(error instanceof Error ? error.message : String(error));
        }
      }
      throw new Error("This device cannot encode AAC or Opus audio for MP4. " + errors.join("; "));
    },
    async encode(samples, timestampUs) {
      if (afail) throw afail;
      if (!aenc || !selected) throw new Error("The audio encoder has not been configured.");
      const data = new g.AudioData({ format: "f32-planar", sampleRate: arate, numberOfFrames: samples.length, numberOfChannels: 1, timestamp: timestampUs, data: samples });
      try {
        aenc.encode(data);
      } finally {
        data.close();
      }
      await waitForRoom(aenc, 8);
    },
    async flush() {
      if (!aenc) throw new Error("The audio encoder has not been configured.");
      await aenc.flush();
      if (afail) throw afail;
    },
    close() {
      if (aenc && aenc.state !== "closed") aenc.close();
      selected = undefined;
    },
  };
  return { video, audio };
}
