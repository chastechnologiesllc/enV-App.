/**
 * Reading the files of a zip package: which one is the scene, and what the rest of the text in it means.
 *
 * A person (or an AI) zips photos with the scene JSON, and rarely names that file exactly `scene.json`: it is
 * "Scene Studio Ad.json", "my build.json", or a `.md` file with the JSON in a code fence. Reading the zip must find that
 * scene wherever it is, and must not mistake some other JSON in the zip (a captions list, a manifest) for it.
 *
 * Pure: names and text in, decisions out. The screen only keeps the files and shows the notes.
 */
import { naturalCompare } from "./media-refs.ts";
import { cleanSceneJsonText, extractSceneDocument } from "./validate.ts";

/** Keys that, three or more together, say a JSON file is a scene (a captions list or a manifest has one at most). */
const SCENE_KEYS = [
  "settings", "look", "camera", "shots", "lights", "environment", "post", "objects", "layers", "audio", "animations",
  "sequence", "media", "dialogue", "voices", "captions", "export", "sim",
] as const;

const SCENE_FILE = /^scene\.(?:json|jsonc|json5)$/i;
const JSON_NAME = /\.(?:json|jsonc|json5)$/i;
const TEXT_NAME = /\.(?:txt|md)$/i;
const baseOf = (name: string): string => name.slice(name.lastIndexOf("/") + 1);

export type PackageSceneRead =
  /** The file is a scene: `text` is the scene, tidied, ready for the text box. */
  | { kind: "scene"; text: string }
  /** The file is something else (a captions list, notes, a manifest): keep it as a file. */
  | { kind: "other" }
  /** The file is named like a scene (or is called scene.json) but cannot be used as one: say why, and keep going. */
  | { kind: "broken"; reason: string };

/** Does this already-parsed scene document have the shape of a whole scene (and not just one scene-like key)? */
function isWholeScene(record: Record<string, unknown>): boolean {
  if (typeof record.version === "string" && /^\d+\.\d+$/.test(record.version)) return true;
  return SCENE_KEYS.filter((key) => Object.prototype.hasOwnProperty.call(record, key)).length >= 3;
}

/**
 * Decide whether one text file of a zip is the scene.
 * - `scene.json`, `scene.jsonc`, `scene.json5`: always meant as the scene, so a fault in it is reported.
 * - another `.json`, `.jsonc`, `.json5`: the scene when it holds a whole scene (a version number, or three scene parts),
 *   or when its name says "scene" and it holds any scene part.
 * - `.txt` / `.md`: only when the text starts with JSON or has a ```json fence, with the same tests.
 */
export function readPackageScene(name: string, body: string): PackageSceneRead {
  const base = baseOf(name);
  const jsonName = JSON_NAME.test(base);
  if (!jsonName && !TEXT_NAME.test(base)) return { kind: "other" };
  const meant = SCENE_FILE.test(base);
  const nameSaysScene = meant || /scene/i.test(base);
  if (!jsonName) {
    const start = body.replace(/^\uFEFF/, "").trimStart();
    const looksLikeScene = /^[{[]/.test(start) || /(?:^|\n)\s*(?:`{3}|~{3})(?:json5?|jsonc?)\b/i.test(start);
    if (!looksLikeScene) return { kind: "other" };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleanSceneJsonText(body));
  } catch (cause) {
    if (!nameSaysScene) return { kind: "other" };
    const why = cause instanceof Error ? cause.message.replace(/\s+/g, " ").slice(0, 120) : "";
    return { kind: "broken", reason: `is not valid JSON${why ? ` (${why})` : ""}` };
  }
  const scene = extractSceneDocument(parsed);
  if (!scene) return nameSaysScene ? { kind: "broken", reason: "is valid JSON, but it does not contain a Scene Studio scene" } : { kind: "other" };
  if (!nameSaysScene && !isWholeScene(scene)) return { kind: "other" };
  return { kind: "scene", text: JSON.stringify(scene, null, 2) + "\n" };
}

export interface SceneCandidate {
  name: string;
  size: number;
}

/**
 * Which of several scenes in one zip is the one to open: the one nearest the top of the zip, then the one named
 * `scene.json`, then one with "scene" in its name, then the biggest (the fullest), then by name. Returns an index, or -1.
 */
export function chooseSceneFile(candidates: readonly SceneCandidate[]): number {
  if (candidates.length === 0) return -1;
  const depth = (name: string): number => name.split("/").length - 1;
  const rank = (name: string): number => (SCENE_FILE.test(baseOf(name)) ? 0 : /scene/i.test(baseOf(name)) ? 1 : 2);
  let best = 0;
  for (let i = 1; i < candidates.length; i++) {
    const a = candidates[i];
    const b = candidates[best];
    const order = depth(a.name) - depth(b.name) || rank(a.name) - rank(b.name) || b.size - a.size || naturalCompare(a.name, b.name);
    if (order < 0) best = i;
  }
  return best;
}

// ---- attached reference text -------------------------------------------------------------------------------

const REFERENCE_BLOCK = /\n*--- Attached reference: ([^\n]*?) ---\n([\s\S]*?)\n--- End reference ---/g;

/** The block the text box shows for a document whose words were read out of it. */
export const referenceBlock = (name: string, text: string): string => "\n\n--- Attached reference: " + name + " ---\n" + text + "\n--- End reference ---";

/** What the person wrote, without the reference blocks (a photo story reads those files itself). */
export const withoutReferences = (prompt: string): string => prompt.replace(REFERENCE_BLOCK, "").trim();

/**
 * Documents the story arranger cannot open itself (a Word file or a PDF) but whose words were read into the text box:
 * handed over as small text files, so a script or captions written in a document guide the story like a `script.txt` does.
 */
export function documentTextFiles(prompt: string): { name: string; text: string }[] {
  const out: { name: string; text: string }[] = [];
  for (const match of prompt.matchAll(REFERENCE_BLOCK)) {
    const name = match[1];
    if (/\.(?:pdf|docx)$/i.test(name)) out.push({ name: name + ".txt", text: match[2] });
  }
  return out;
}
