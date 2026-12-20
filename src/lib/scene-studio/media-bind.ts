/**
 * Matching the files a scene names to the files the person actually added.
 *
 * A scene (often written by an AI that never saw the files) lists its photos and clips by name:
 * `"media": [{ "id": "p1", "file": "photo1.jpg" }]`, while the person added `01 Zack D Films.png`. Showing a grey
 * card where the photo belongs, with only a warning nobody reads, is the worst result. When a named file was not
 * added, a file that clearly means it is used instead, and the scene says so:
 *  1. a file whose name is the same apart from case, folder, extension, spaces and punctuation;
 *  2. otherwise, when the scene names exactly as many missing pictures (or clips) as there are added ones it does not
 *     use, they are matched in the order a person counts (the first missing name gets the first unused file, and so on).
 *
 * Pure: names in, a new media list and plain-words notes out.
 */
import { guessMediaKind, isMediaFile, naturalCompare } from "./media-refs.ts";
import type { MediaInfoMap, MediaKind, SceneMedia } from "./media-types.ts";
import type { SceneIssue } from "./types.ts";

export interface BoundMedia {
  /** The scene's media list with missing names replaced; the same list object when nothing changed. */
  media: SceneMedia[] | undefined;
  issues: SceneIssue[];
}

const baseOf = (file: string): string => file.slice(file.lastIndexOf("/") + 1);
const stemOf = (file: string): string => baseOf(file).replace(/\.[^.]+$/, "");
const compact = (text: string): string => text.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "");

/** Do two file names mean the same file? */
function sameName(wanted: string, added: string): boolean {
  if (wanted.toLowerCase() === added.toLowerCase()) return true;
  if (baseOf(wanted).toLowerCase() === baseOf(added).toLowerCase()) return true;
  const a = compact(stemOf(wanted));
  return a !== "" && a === compact(stemOf(added));
}

const KIND_WORD: Record<MediaKind, string> = { image: "photo", video: "clip", music: "music file", sound: "sound", voice: "voice recording" };

export function bindDeclaredMedia(declared: SceneMedia[] | undefined, files: readonly string[], info?: MediaInfoMap): BoundMedia {
  if (!declared || declared.length === 0 || files.length === 0) return { media: declared, issues: [] };
  const have = new Set(files);
  if (declared.every((m) => have.has(m.file))) return { media: declared, issues: [] };

  const kindOf = (file: string): MediaKind | undefined => info?.get(file)?.kind ?? guessMediaKind(file, info?.get(file)?.duration);
  const claimed = new Set<string>();
  for (const m of declared) if (have.has(m.file)) claimed.add(m.file);
  const unused = (kind: MediaKind): string[] => files.filter((f) => isMediaFile(f) && !claimed.has(f) && kindOf(f) === kind).sort(naturalCompare);

  const result: SceneMedia[] = declared.map((m) => ({ ...m }));
  const issues: SceneIssue[] = [];
  const bound = new Set<number>();
  const use = (index: number, file: string, why: string): void => {
    const was = declared[index].file;
    claimed.add(file);
    bound.add(index);
    result[index].file = file;
    issues.push({
      severity: "warning",
      code: "media-rebound",
      path: `$.media[${index}].file`,
      message: `"${was}" was not added, so "${file}" is used in its place (${why}).`,
      fix: `Write the exact file name in "media" to choose a different file.`,
    });
  };

  // 1. a file with a name that means the same
  declared.forEach((m, index) => {
    if (have.has(m.file)) return;
    const found = unused(m.kind).filter((file) => sameName(m.file, file));
    if (found.length === 1) use(index, found[0], "the names are alike");
  });

  // 2. in the order a person counts, when the numbers match
  for (const kind of ["image", "video", "music", "sound", "voice"] as const) {
    const missing = declared.map((m, index) => ({ m, index })).filter(({ m, index }) => m.kind === kind && !have.has(m.file) && !bound.has(index));
    const pool = unused(kind);
    if (missing.length === 0 || missing.length !== pool.length) continue;
    missing.forEach(({ index }, place) => use(index, pool[place], `the next ${KIND_WORD[kind]} you added that the scene does not name`));
  }
  return issues.length === 0 ? { media: declared, issues } : { media: result, issues };
}
