/**
 * The built-in sound library: 1,061 unique sounds (1,007 effects, 43 music
 * tracks, 11 voice recordings) gathered from the stickman/animation repos.
 *
 * Sounds are files in training/data/env-sounds/, committed like the converted
 * GLB models, and fetched on demand from that committed copy — the same way
 * catalogue models are fetched (asset-catalog.ts). The audio is NOT duplicated
 * into public/: Vite would otherwise ship all ~436 MB with every build. Only
 * the sounds a scene actually names are ever downloaded.
 *
 * A scene JSON calls a library sound three ways, and all of them work:
 *   - by library id:  "sound/kenney_impact_footstep_wood_000"  (beat.sound, sequence.music, or an audio track asset)
 *   - by short name:  "kenney_impact_footstep_wood_000" or its words, e.g. "footstep wood"
 *   - as a media entry whose file is the library file name.
 * The AI Director and the prompt instructions use the same search
 * (searchSceneStudioSounds), so "add a door creak and cheerful music" picks
 * real library sounds instead of guessing file names.
 *
 * Downloads use the commit the app was built from (__ENV_BUILD_SHA__), so a
 * sound added in a later commit is never requested from an older build and
 * vice versa. Local builds without a SHA fall back to the branch HEAD.
 */
import soundLibraryIndex from "../../../apps/shared/scene-studio/sound-library-index.json" with { type: "json" };
import { abortError, ConnectionGate, fetchBytesBounded } from "./bounded-wait.ts";
import type { FetchLimits } from "./bounded-wait.ts";
import type { MediaKind } from "./media-types.ts";

export interface SceneStudioSoundEntry {
  /** Library id, e.g. "sound/music_bgm_carefree". What scene JSON names. */
  id: string;
  /** File name inside training/data/env-sounds/. */
  file: string;
  kind: "music" | "sound" | "voice";
  pack: string;
  format: string;
  bytes: number;
  durationSeconds: number | null;
  loop: boolean;
  words: string[];
  title: string;
  author: string;
  licence: string;
  attributionRequired: boolean;
  attribution: string;
  sourceUrl: string;
}

interface RawSoundIndex {
  generatedOn: string;
  recordCount: number;
  lookup: SceneStudioSoundEntry[];
}

const index = soundLibraryIndex as unknown as RawSoundIndex;

export const SCENE_STUDIO_SOUNDS: readonly SceneStudioSoundEntry[] = index.lookup;
export const SCENE_STUDIO_SOUND_COUNT = SCENE_STUDIO_SOUNDS.length;
export const SCENE_STUDIO_SOUND_CATALOG_VERSION = index.generatedOn;

const byId = new Map(SCENE_STUDIO_SOUNDS.map((s) => [s.id, s]));
const byFile = new Map(SCENE_STUDIO_SOUNDS.map((s) => [s.file.toLowerCase(), s]));

/** Every library sound whose id starts with this (ids are unique, so this is a prefix lookup). */
export function getSceneStudioSound(id: string): SceneStudioSoundEntry | undefined {
  return byId.get(id) ?? byId.get(`sound/${id}`);
}

export function sceneStudioSoundByFile(file: string): SceneStudioSoundEntry | undefined {
  const base = file.slice(file.lastIndexOf("/") + 1).toLowerCase();
  return byFile.get(base);
}

export function isLibrarySoundId(value: string): boolean {
  return /^sound\/[a-z0-9][a-z0-9_]*$/.test(value) && byId.has(value);
}

export function sceneStudioSoundLabel(sound: SceneStudioSoundEntry): string {
  return sound.title || sound.id.replace(/^sound\//, "").replace(/_/g, " ");
}

/**
 * A short, validator-safe audio-track id for a library sound ("library" +
 * a counter). Library ids can be up to ~72 characters — longer than the
 * 64-character id limit — so the picker must never paste one into "id".
 */
export function sceneStudioSoundTrackId(sound: SceneStudioSoundEntry, existing: Iterable<string> = []): string {
  const taken = new Set(existing);
  const base = "library-sound";
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n++;
  void sound;
  return `${base}-${n}`;
}

// ---- search (shared by the editor picker, the Director and the AI prompt) -------

const STOP = new Set([
  "a", "an", "and", "are", "as", "at", "by", "for", "from", "in", "into", "me", "of", "on", "or",
  "play", "put", "sfx", "sound", "sounds", "the", "then", "to", "with", "add", "use", "using",
]);
const SINGULAR_EXCEPTIONS = new Set(["grass", "news", "series", "species", "bus", "glass", "bass"]);
const tokenize = (s: string): string[] =>
  (s.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((t) => t.length > 1 && !STOP.has(t));

function singularize(term: string): string {
  if (SINGULAR_EXCEPTIONS.has(term)) return term;
  if (term.endsWith("ies") && term.length > 4) return term.slice(0, -3) + "y";
  if (/(?:us|is|ous|ss)$/.test(term)) return term;
  if (term.endsWith("s") && term.length > 3) return term.slice(0, -1);
  return term;
}

const KIND_ALIASES: Readonly<Record<string, readonly string[]>> = {
  music: ["bgm", "background", "song", "track", "theme", "loop"],
  bgm: ["music", "background", "loop"],
  song: ["music", "track"],
  cheerful: ["happy", "upbeat", "friendly", "light", "carefree"],
  happy: ["upbeat", "cheerful", "friendly"],
  sad: ["melancholy", "heartbreaking", "loss"],
  scary: ["horror", "tension", "dark", "thriller"],
  funny: ["comedy", "comic", "playful", "meme"],
  door: ["doors", "creak"],
  footsteps: ["footstep", "walk", "walking"],
  walking: ["footstep", "footsteps"],
  rain: ["raining", "storm", "weather"],
  applause: ["clap", "cheer", "crowd"],
  laughing: ["laughter", "laugh"],
  click: ["interface", "ui"],
};

function soundTerms(sound: SceneStudioSoundEntry): Set<string> {
  const terms = new Set<string>();
  const add = (raw: string) => {
    for (const t of tokenize(raw)) {
      terms.add(t);
      terms.add(singularize(t));
      const compact = t.replace(/[^a-z0-9]/g, "");
      if (compact.length > 2 && !/\d/.test(compact)) terms.add(compact);
    }
  };
  add(sound.id.replace(/^sound\//, ""));
  add(sound.title);
  add(sound.pack);
  add(sound.kind);
  for (const w of sound.words) add(w);
  return terms;
}

const termCache = new Map<string, Set<string>>();
function termsOf(sound: SceneStudioSoundEntry): Set<string> {
  let cached = termCache.get(sound.id);
  if (!cached) {
    cached = soundTerms(sound);
    termCache.set(sound.id, cached);
  }
  return cached;
}

export interface SoundSearchOptions {
  /** Restrict to one kind ("music" for a music bed, "sound" for effects). */
  kind?: "music" | "sound" | "voice";
  limit?: number;
}

/** Ranked search over the whole library. An empty query returns featured music + effects. */
export function searchSceneStudioSounds(query: string, options: SoundSearchOptions = {}): SceneStudioSoundEntry[] {
  const limit = Math.max(1, Math.min(48, Math.floor(options.limit ?? 16)));
  const pool = options.kind ? SCENE_STUDIO_SOUNDS.filter((s) => s.kind === options.kind) : SCENE_STUDIO_SOUNDS;
  const words = tokenize(query);
  if (words.length === 0) {
    const featured = [
      ...pool.filter((s) => s.kind === "music").slice(0, 4),
      ...pool.filter((s) => s.kind === "sound").slice(0, 4),
      ...pool.filter((s) => s.kind === "voice").slice(0, 2),
    ];
    return featured.slice(0, limit);
  }
  const expanded = words.flatMap((w) => [w, ...(KIND_ALIASES[w] ?? [])]);
  const scored = pool.map((sound) => {
    const terms = termsOf(sound);
    let score = 0;
    for (const word of expanded) {
      if (!terms.has(word)) continue;
      score += words.includes(word) ? 12 : 4;
    }
    if (words.some((w) => sound.words.includes(w))) score += 3;
    if (words.some((w) => sound.title.toLowerCase().includes(w))) score += 2;
    // a requested kind in the words ("music", "voice") should win
    if (options.kind === undefined) {
      if (words.includes("music") && sound.kind === "music") score += 10;
      if (words.includes("voice") && sound.kind === "voice") score += 10;
    }
    return { sound, score };
  });
  return scored
    .filter((v) => v.score > 0)
    .sort((a, b) => b.score - a.score || a.sound.id.localeCompare(b.sound.id))
    .slice(0, limit)
    .map((v) => v.sound);
}

/**
 * The one best library sound for a need ("door creak", "cheerful background
 * music", "rain"). `variant` walks the ranked matches so repeated needs in one
 * scene can take different takes instead of the same file twice.
 */
export function sceneStudioSoundForNeed(
  need: string,
  kind: "music" | "sound" | "voice" | undefined,
  variant = 0,
): SceneStudioSoundEntry | undefined {
  const matches = searchSceneStudioSounds(need, { kind, limit: 48 });
  if (matches.length === 0) return undefined;
  return matches[Math.max(0, Math.floor(variant)) % matches.length];
}

// ---- resolving a scene JSON reference to a library sound ------------------------

/**
 * Resolve any reference a scene (or the AI) may use — library id, short id,
 * file name, file stem, or plain words — to a library sound. Returns undefined
 * when nothing in the library matches, so uploaded files keep working as before.
 */
export function resolveLibrarySound(ref: string, kind?: MediaKind): SceneStudioSoundEntry | undefined {
  const raw = ref.trim();
  if (raw === "") return undefined;
  const byExactId = getSceneStudioSound(raw);
  if (byExactId) return byExactId;
  const byFileHit = sceneStudioSoundByFile(raw);
  if (byFileHit) return byFileHit;
  const stem = raw.slice(raw.lastIndexOf("/") + 1).replace(/\.[^.]+$/, "").toLowerCase();
  const byStem = SCENE_STUDIO_SOUNDS.find((s) => s.file.replace(/\.[^.]+$/, "").toLowerCase() === stem);
  if (byStem) return byStem;
  // Unknown filenames are uploaded assets, not fuzzy library searches. Without
  // this guard a generic word such as "voice" can select an unrelated library file.
  if (/\.[a-z0-9]{1,8}$/i.test(raw)) return undefined;
  const wantKind: "music" | "sound" | "voice" | undefined =
    kind === "music" || kind === "sound" || kind === "voice" ? kind : undefined;
  // "music 1" / "sound 3" order words only make sense against the scene's own
  // media list, so they are deliberately NOT resolved here.
  if (/^(music|sound|voice|audio|sfx)\s+\d+$/i.test(raw)) return undefined;
  // Plain words resolve only when a word actually matches the sound's own
  // terms (score from the request itself, not an alias alone) — otherwise a
  // vague phrase like "background noise please" would silently pick some
  // unrelated library file instead of leaving the slot empty.
  const hits = searchSceneStudioSounds(raw, { kind: wantKind, limit: 1 });
  const hit = hits[0];
  if (!hit) return undefined;
  const terms = termsOf(hit);
  const direct = tokenize(raw).some((w) => terms.has(w) || terms.has(singularize(w)));
  return direct ? hit : undefined;
}

// ---- downloading the sounds a scene uses -----------------------------------------

const SOUND_DOWNLOAD_LIMITS: FetchLimits = { connectMs: 20_000, stallMs: 20_000, totalMs: 180_000, maxBytes: 64 * 1024 * 1024 };
const SOUND_RETRY_AFTER_MS = 45_000;
const soundGate = new ConnectionGate();
const soundCache = new Map<string, Promise<Blob | null>>();

/** The commit this build was made from, injected by Vite (__ENV_BUILD_SHA__). "local" in dev/tests. */
function soundLibraryRef(): string {
  const sha = (globalThis as { __ENV_BUILD_SHA__?: unknown }).__ENV_BUILD_SHA__;
  return typeof sha === "string" && /^[0-9a-f]{7,40}$/i.test(sha) ? sha : "main";
}

export const SCENE_STUDIO_SOUND_REPO = "chastechnologiesllc/enV-App.";

export function sceneStudioSoundUrl(sound: SceneStudioSoundEntry, ref: string = soundLibraryRef()): string {
  return `https://raw.githubusercontent.com/${SCENE_STUDIO_SOUND_REPO}/${ref}/training/data/env-sounds/${encodeURIComponent(sound.file)}`;
}

/**
 * Download locations to try, in order. The build commit is preferred so a
 * scene and its sounds stay in step, but the deployed build may come from a
 * different repository or an older commit than the one that added the sound
 * files (the live site is built from a synced copy), in which case that ref
 * 404s in this repo. Falling back to main — where the committed library
 * lives — keeps library sounds working instead of silently leaving them out.
 */
export function sceneStudioSoundUrls(sound: SceneStudioSoundEntry): string[] {
  const refs = [soundLibraryRef(), "main"];
  return [...new Set(refs)].map((ref) => sceneStudioSoundUrl(sound, ref));
}

const MIME: Readonly<Record<string, string>> = {
  mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", m4a: "audio/mp4", flac: "audio/flac", aac: "audio/aac", opus: "audio/opus",
};

/**
 * Fetch one library sound as a Blob, cached for the session. Only sounds a
 * scene names are ever downloaded. Returns null when the sound cannot be
 * fetched (the caller then leaves it out and says so, like a missing upload).
 */
export async function fetchSceneStudioSound(
  sound: SceneStudioSoundEntry,
  signal?: AbortSignal,
): Promise<Blob | null> {
  const cached = soundCache.get(sound.id);
  if (cached) return cached;
  const task = (async (): Promise<Blob | null> => {
    if (signal?.aborted) throw abortError();
    const waitFor = soundGate.blocked(Date.now());
    if (waitFor !== null) throw new Error("Not tried again yet: " + waitFor + ".");
    try {
      let bytes: Uint8Array | undefined;
      let lastError: unknown;
      for (const url of sceneStudioSoundUrls(sound)) {
        try {
          bytes = await fetchBytesBounded(
            url,
            { mode: "cors", credentials: "omit", cache: "force-cache", signal },
            SOUND_DOWNLOAD_LIMITS,
            (response) => {
              if (!response.ok) throw new Error("The sound download returned HTTP " + response.status + ".");
              if (Number(response.headers.get("content-length") ?? 0) > SOUND_DOWNLOAD_LIMITS.maxBytes) {
                throw new Error("This sound is larger than the 64 MB per-file limit.");
              }
            },
          );
          break;
        } catch (error) {
          if (error instanceof Error && error.name === "AbortError") throw error;
          lastError = error;
        }
      }
      if (!bytes) throw lastError instanceof Error ? lastError : new Error("The sound download failed.");
      soundGate.reset();
      return new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
        type: MIME[sound.format] ?? "audio/mpeg",
      });
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") throw error;
      const reason =
        error instanceof Error && error.name === "TimeoutError"
          ? error.message
          : error instanceof TypeError
            ? "the connection to the sound server failed"
            : error instanceof Error
              ? error.message.replace(/\.$/, "")
              : String(error);
      if (error instanceof Error && (error.name === "TimeoutError" || error instanceof TypeError)) {
        soundGate.trip(reason, Date.now(), SOUND_RETRY_AFTER_MS);
      }
      throw error;
    }
  })();
  // Only successes stay cached: a failed download (offline, wrong ref) must
  // not poison the sound for the rest of the session.
  const settled = task.catch(() => {
    if (soundCache.get(sound.id) === settled) soundCache.delete(sound.id);
    return null;
  });
  soundCache.set(sound.id, settled);
  return settled;
}

/** Test hook: forget cached downloads. */
export function clearSceneStudioSoundCache(): void {
  soundCache.clear();
}
