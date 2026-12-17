/**
 * Working out which file a person (or a small AI model) means.
 *
 * A beat may say "p3", "IMG_0042.jpg", "IMG_0042", "photo 3", "the third picture", "last photo", "video 2", "music"...
 * All of these become one `SceneMedia`. Order words count within a kind (photo 3 is the third picture, whatever
 * number the file's own name has), in the order of the scene's `media` list, which the arranger sorts the way a
 * person would (IMG_2 before IMG_10).
 */
import type { MediaKind, SceneMedia } from "./media-types.ts";

export type MediaRefResult = { ok: true; media: SceneMedia } | { ok: false; reason: string; suggestions: string[] };

const WORD_NUMBERS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8,
  ninth: 9, tenth: 10, eleventh: 11, twelfth: 12,
};

/** Words that name a kind of file, and the kinds they may mean (a "sound" or "audio" may be any of the audio kinds). */
const KIND_WORDS: Record<string, readonly MediaKind[]> = {
  photo: ["image"], photos: ["image"], picture: ["image"], pictures: ["image"], pic: ["image"], pics: ["image"], image: ["image"], images: ["image"], img: ["image"],
  screenshot: ["image"], screenshots: ["image"], shot: ["image"], slide: ["image"], p: ["image"],
  video: ["video"], videos: ["video"], clip: ["video"], clips: ["video"], movie: ["video"], v: ["video"],
  music: ["music"], song: ["music"], track: ["music"], bgm: ["music"], m: ["music"],
  sound: ["sound", "music", "voice"], sounds: ["sound", "music", "voice"], audio: ["sound", "music", "voice"], sfx: ["sound"], effect: ["sound"], s: ["sound"],
  voice: ["voice"], voices: ["voice"], recording: ["voice"], voiceover: ["voice"], narration: ["voice"], vo: ["voice"], speech: ["voice"],
};

const stem = (file: string): string => {
  const base = file.slice(file.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(0, dot) : base;
};
const baseName = (file: string): string => file.slice(file.lastIndexOf("/") + 1);
const norm = (s: string): string => s.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const compact = (s: string): string => norm(s).replace(/ /g, "");

/** How many edits turn `a` into `b` (small strings only: it is used for "did you mean"). */
function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return prev[b.length];
}

/** The nearest few names, for the message that tells the person what they could have meant. */
export function suggestMedia(ref: string, media: readonly SceneMedia[], limit = 3): string[] {
  const target = compact(ref);
  if (target === "") return media.slice(0, limit).map((m) => m.id);
  return media
    .map((m) => ({ id: m.id, score: Math.min(editDistance(target, compact(m.id)), editDistance(target, compact(stem(m.file))), compact(stem(m.file)).includes(target) ? 0 : 99) }))
    .sort((a, b) => a.score - b.score)
    .slice(0, limit)
    .map((s) => s.id);
}

/** Parse "photo 3", "the third picture", "last video", "music", "p3" into a kind list and a 1-based place (-1 = last, 0 = any). */
function parseOrder(ref: string): { kinds: readonly MediaKind[]; place: number } | null {
  const words = norm(ref).replace(/\b(the|a|an|my|our|of|number|no|nr|file|item|#)\b/g, " ").replace(/(\d)(st|nd|rd|th)\b/g, "$1").replace(/([a-z])(\d)/g, "$1 $2").replace(/(\d)([a-z])/g, "$1 $2").split(" ").filter(Boolean);
  if (words.length === 0 || words.length > 3) return null;
  let kinds: readonly MediaKind[] | undefined;
  let place = 0;
  for (const w of words) {
    if (KIND_WORDS[w] && kinds === undefined) kinds = KIND_WORDS[w];
    else if (/^\d+$/.test(w)) place = Number(w);
    else if (w === "last" || w === "final") place = -1;
    else if (WORD_NUMBERS[w] !== undefined) place = WORD_NUMBERS[w];
    else return null;
  }
  if (kinds === undefined) return null;
  return { kinds, place };
}

/** Find the file a reference means. */
export function resolveMediaRef(ref: string, media: readonly SceneMedia[]): MediaRefResult {
  const raw = ref.trim();
  if (raw === "") return { ok: false, reason: "The reference is empty.", suggestions: suggestMedia("", media) };
  const lower = raw.toLowerCase();
  const exact = media.find((m) => m.id.toLowerCase() === lower)
    ?? media.find((m) => m.file === raw)
    ?? media.find((m) => m.file.toLowerCase() === lower)
    ?? media.find((m) => baseName(m.file).toLowerCase() === lower)
    ?? media.find((m) => stem(m.file).toLowerCase() === lower);
  if (exact) return { ok: true, media: exact };

  const order = parseOrder(raw);
  if (order) {
    const pool = media.filter((m) => order.kinds.includes(m.kind));
    if (pool.length === 0) return { ok: false, reason: `There is no ${order.kinds[0]} file in the project.`, suggestions: suggestMedia(raw, media) };
    if (order.place === 0) return pool.length === 1 ? { ok: true, media: pool[0] } : { ok: false, reason: `"${raw}" does not say which one; there are ${pool.length}.`, suggestions: pool.slice(0, 3).map((m) => m.id) };
    const index = order.place === -1 ? pool.length - 1 : order.place - 1;
    if (index >= 0 && index < pool.length) return { ok: true, media: pool[index] };
    return { ok: false, reason: `"${raw}" is beyond the ${pool.length} ${order.kinds[0]} file${pool.length === 1 ? "" : "s"} in the project.`, suggestions: pool.slice(-3).map((m) => m.id) };
  }

  // a name written without its punctuation or extension ("img 0042", "first day.jpg")
  const key = compact(raw);
  const same = media.filter((m) => compact(m.file) === key || compact(stem(m.file)) === key || compact(m.id) === key);
  if (same.length === 1) return { ok: true, media: same[0] };
  // a part of a name, when it points at exactly one file
  if (key.length >= 3) {
    const partial = media.filter((m) => compact(stem(m.file)).includes(key));
    if (partial.length === 1) return { ok: true, media: partial[0] };
    if (partial.length > 1) return { ok: false, reason: `"${raw}" fits ${partial.length} files.`, suggestions: partial.slice(0, 3).map((m) => m.id) };
  }
  return { ok: false, reason: `No file in the project is called "${raw}".`, suggestions: suggestMedia(raw, media) };
}

/** `p1`, `p2`... for pictures, `v1` for clips, `m1` for music, `s1` for sounds, `r1` for recorded voices. */
export const MEDIA_ID_PREFIX: Record<MediaKind, string> = { image: "p", video: "v", music: "m", sound: "s", voice: "r" };

/** The id a file gets from its place in its kind's list (1-based). */
export const mediaIdFor = (kind: MediaKind, place: number): string => `${MEDIA_ID_PREFIX[kind]}${place}`;

// ---- order and kind: one place, so the planner and the arranger agree -------------------------------------

function compareSegment(a: string, b: string): number {
  const x = a.match(/\d+|\D+/g) ?? [];
  const y = b.match(/\d+|\D+/g) ?? [];
  for (let k = 0; k < Math.min(x.length, y.length); k++) {
    const nx = /^\d/.test(x[k]);
    const ny = /^\d/.test(y[k]);
    if (nx && ny) {
      const d = Number(x[k]) - Number(y[k]);
      if (d !== 0) return d < 0 ? -1 : 1;
      if (x[k].length !== y[k].length) return x[k].length < y[k].length ? -1 : 1; // 07 before 7 only so the order is total
    } else if (x[k] !== y[k]) return x[k] < y[k] ? -1 : 1;
  }
  return x.length === y.length ? 0 : x.length < y.length ? -1 : 1;
}

/** Order file names the way a person counts: IMG_2 before IMG_10, upper and lower case alike, folder by folder. */
export function naturalCompare(a: string, b: string): number {
  const partsA = a.normalize("NFKD").toLowerCase().split("/");
  const partsB = b.normalize("NFKD").toLowerCase().split("/");
  for (let i = 0; i < Math.min(partsA.length, partsB.length); i++) {
    const d = compareSegment(partsA[i], partsB[i]);
    if (d !== 0) return d;
  }
  return partsA.length === partsB.length ? 0 : partsA.length < partsB.length ? -1 : 1;
}

const IMAGE_EXT = new Set(["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif"]);
const VIDEO_EXT = new Set(["mp4", "m4v", "mov", "webm"]);
const AUDIO_EXT = new Set(["wav", "mp3", "ogg", "m4a", "aac", "flac", "opus"]);

export const extensionOf = (file: string): string => {
  const base = baseName(file);
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : "";
};

/** Pictures, clips and sounds are media; everything else a person adds (models, text, PDFs) is not. */
export const isMediaFile = (file: string): boolean => {
  const ext = extensionOf(file);
  return IMAGE_EXT.has(ext) || VIDEO_EXT.has(ext) || AUDIO_EXT.has(ext);
};

/**
 * True when scene JSON already lists its photos, clips and sounds (`media`) or tells a story from them (`sequence`).
 * Such a scene uses a clip as a clip, so no still frame needs to be cut from it as a stand-in photo.
 */
export function sceneUsesMedia(sceneText: string): boolean {
  try {
    const parsed = JSON.parse(sceneText) as unknown;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return false;
    const scene = parsed as { media?: unknown; sequence?: unknown };
    return (Array.isArray(scene.media) && scene.media.length > 0) || (typeof scene.sequence === "object" && scene.sequence !== null);
  } catch {
    return false;
  }
}

const MUSIC_WORDS = /(music|song|bgm|theme|instrumental|soundtrack|beat|melody|lofi|score|track)/;
const VOICE_WORDS = /(voice|narrat|vo\b|vo_|speech|record|memo|ptt|whatsapp|dictat|say|talk)/;
const SOUND_WORDS = /(sfx|effect|bell|click|whoosh|swoosh|ding|boom|clap|laugh|cheer|door|footstep|pop|beep|hit|knock|ring)/;

/** What an uploaded file is. Sounds are told apart by words in the name and, when known, how long they play. */
export function guessMediaKind(file: string, durationSeconds?: number): MediaKind | undefined {
  const ext = extensionOf(file);
  if (IMAGE_EXT.has(ext)) return "image";
  if (VIDEO_EXT.has(ext)) return "video";
  if (!AUDIO_EXT.has(ext)) return undefined;
  const name = norm(baseName(file));
  const folder = norm(file.slice(0, Math.max(0, file.lastIndexOf("/"))));
  const text = `${folder} ${name}`;
  if (MUSIC_WORDS.test(text)) return "music";
  if (VOICE_WORDS.test(text) || ext === "opus") return "voice";
  if (SOUND_WORDS.test(text)) return "sound";
  if (durationSeconds !== undefined) return durationSeconds >= 40 ? "music" : durationSeconds >= 6 ? "voice" : "sound";
  return "sound";
}
