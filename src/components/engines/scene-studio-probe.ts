/**
 * Finds out what an added photo, clip or sound is (size, length) and makes a tiny picture of it for the strip above the
 * buttons, without ever holding more than a couple of full-size pictures in memory.
 *
 * Browser-only. Never throws: a file that cannot be read gives what is known and no picture.
 */
import { imageSizeOf, wavInfo } from "@/lib/scene-studio/image-size";
import { guessMediaKind } from "@/lib/scene-studio/media-refs";
import type { MediaInfo, MediaKind } from "@/lib/scene-studio/media-types";

export interface Probed {
  info: MediaInfo;
  /** An object URL of a small picture (a photo, or a frame of a clip). The caller revokes it. */
  thumb?: string;
}

const THUMB = 176;
const TIMEOUT_MS = 9000;

const jpeg = (canvas: HTMLCanvasElement): Promise<string | undefined> =>
  new Promise((resolve) => canvas.toBlob((b) => resolve(b ? URL.createObjectURL(b) : undefined), "image/jpeg", 0.72));

function thumbSize(w: number, h: number): { width: number; height: number } {
  const scale = Math.min(1, THUMB / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

async function probeImage(blob: Blob): Promise<Probed> {
  const head = imageSizeOf(new Uint8Array(await blob.slice(0, 65536).arrayBuffer()));
  const info: MediaInfo = { kind: "image", bytes: blob.size, ...(head ?? {}) };
  try {
    const size = head ? thumbSize(head.width, head.height) : null;
    const bitmap = await createImageBitmap(blob, { imageOrientation: "from-image", ...(size ? { resizeWidth: size.width, resizeHeight: size.height, resizeQuality: "low" as const } : {}) });
    const target = size ?? thumbSize(bitmap.width, bitmap.height);
    if (!head) {
      info.width = bitmap.width;
      info.height = bitmap.height;
    }
    const canvas = document.createElement("canvas");
    canvas.width = target.width;
    canvas.height = target.height;
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, target.width, target.height);
    bitmap.close();
    return { info, thumb: await jpeg(canvas) };
  } catch {
    return { info };
  }
}

function waitFor(target: HTMLMediaElement, events: string[]): Promise<boolean> {
  return new Promise((resolve) => {
    const done = (ok: boolean) => {
      window.clearTimeout(timer);
      for (const e of events) target.removeEventListener(e, onOk);
      target.removeEventListener("error", onError);
      resolve(ok);
    };
    const onOk = () => done(true);
    const onError = () => done(false);
    const timer = window.setTimeout(() => done(false), TIMEOUT_MS);
    for (const e of events) target.addEventListener(e, onOk, { once: true });
    target.addEventListener("error", onError, { once: true });
  });
}

function release(element: HTMLMediaElement, url: string): void {
  try {
    element.pause();
    element.removeAttribute("src");
    element.load();
  } catch {
    /* already gone */
  }
  URL.revokeObjectURL(url);
}

async function probeVideo(blob: Blob): Promise<Probed> {
  const info: MediaInfo = { kind: "video", bytes: blob.size };
  const url = URL.createObjectURL(blob);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  try {
    const loaded = waitFor(video, ["loadeddata"]);
    video.src = url;
    if (!(await loaded) || !(video.videoWidth > 0)) return { info };
    info.width = video.videoWidth;
    info.height = video.videoHeight;
    if (Number.isFinite(video.duration)) info.duration = video.duration;
    const withAudio = video as HTMLVideoElement & { webkitAudioDecodedByteCount?: number; mozHasAudio?: boolean; audioTracks?: { length: number } };
    if (withAudio.audioTracks) info.hasAudio = withAudio.audioTracks.length > 0;
    else if (withAudio.mozHasAudio !== undefined) info.hasAudio = withAudio.mozHasAudio;
    if (Number.isFinite(video.duration) && video.duration > 0.4) {
      const seeked = waitFor(video, ["seeked"]);
      video.currentTime = Math.min(1, video.duration / 4);
      await seeked;
    }
    const size = thumbSize(video.videoWidth, video.videoHeight);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    canvas.getContext("2d")?.drawImage(video, 0, 0, size.width, size.height);
    return { info, thumb: await jpeg(canvas) };
  } catch {
    return { info };
  } finally {
    release(video, url);
  }
}

async function probeAudio(name: string, blob: Blob): Promise<Probed> {
  const wav = wavInfo(new Uint8Array(await blob.slice(0, 65536).arrayBuffer()), blob.size);
  let duration = wav?.duration;
  if (duration === undefined) {
    const url = URL.createObjectURL(blob);
    const audio = document.createElement("audio");
    audio.preload = "metadata";
    try {
      const loaded = waitFor(audio, ["loadedmetadata"]);
      audio.src = url;
      if ((await loaded) && Number.isFinite(audio.duration)) duration = audio.duration;
    } catch {
      /* unknown length */
    } finally {
      release(audio, url);
    }
  }
  const kind: MediaKind = guessMediaKind(name, duration) ?? "sound";
  return { info: { kind, bytes: blob.size, ...(duration === undefined ? {} : { duration }) } };
}

/** What kind of file this is, how big, how long, and a small picture of it. */
export async function probeMedia(name: string, blob: Blob): Promise<Probed> {
  const kind = guessMediaKind(name);
  try {
    if (kind === "image") return await probeImage(blob);
    if (kind === "video") return await probeVideo(blob);
    if (kind) return await probeAudio(name, blob);
  } catch {
    /* fall through */
  }
  return { info: { kind: kind ?? "sound", bytes: blob.size } };
}

export interface ProbeItem {
  name: string;
  blob: Blob;
}

/** Probes many files a couple at a time, so a hundred photos never decode together. `onItem` is called as each one finishes. */
export async function probeAll(items: readonly ProbeItem[], options: { concurrency?: number; signal?: AbortSignal; onItem: (name: string, probed: Probed) => void }): Promise<void> {
  const limit = Math.max(1, options.concurrency ?? 2);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length && !options.signal?.aborted) {
      const item = items[next++];
      const probed = await probeMedia(item.name, item.blob);
      if (options.signal?.aborted) {
        if (probed.thumb) URL.revokeObjectURL(probed.thumb);
        return;
      }
      options.onItem(item.name, probed);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}
