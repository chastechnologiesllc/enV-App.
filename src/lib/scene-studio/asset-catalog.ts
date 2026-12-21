import assetLibraryIndex from "../../../apps/shared/scene-studio/asset-library-index.json" with { type: "json" };
import { abortError, ConnectionGate, fetchBytesBounded } from "./bounded-wait.ts";
import type { FetchLimits } from "./bounded-wait.ts";

interface RawAsset {
  id: string; group: string; kind: string; words: string[]; pack: string;
  bytes?: number; triangles?: string; rigged?: string | boolean; clips?: string[]; style?: string; tags?: string[];
}
interface RawIndex { generatedOn: string; lookup: RawAsset[] }
export type SceneStudioHumanRole = "humanoid-body" | "static-human-component";
export type SceneStudioAssetEntry = Readonly<RawAsset & { role?: SceneStudioHumanRole }>;
const index = assetLibraryIndex as RawIndex;

/**
 * Roles verified from the checked-in GLB bytes by audit-scene-studio-human-assets.mjs.
 * 01/02 have complete 65-joint humanoid skins; 03–06 are small static hair-material
 * meshes with no skin or skeleton. Keep all six in the library, but never use a component
 * mesh as the whole body of a person.
 */
const VERIFIED_HUMAN_ROLES: Readonly<Record<string, SceneStudioHumanRole>> = {
  "library/people_human_01": "humanoid-body",
  "library/people_human_02": "humanoid-body",
  "library/people_human_03": "static-human-component",
  "library/people_human_04": "static-human-component",
  "library/people_human_05": "static-human-component",
  "library/people_human_06": "static-human-component",
};
export const SCENE_STUDIO_ASSETS: readonly SceneStudioAssetEntry[] = index.lookup
  .filter((a) => a.kind === "model")
  .map((asset) => VERIFIED_HUMAN_ROLES[asset.id] ? { ...asset, role: VERIFIED_HUMAN_ROLES[asset.id] } : asset);
export const SCENE_STUDIO_ASSET_COUNT = SCENE_STUDIO_ASSETS.length;
export const SCENE_STUDIO_ASSET_CATALOG_VERSION = index.generatedOn;
export const SCENE_STUDIO_ASSET_COMMIT = "97baabbd00e3fb4786e49fff86c28345b2f05f26";
const byId = new Map(SCENE_STUDIO_ASSETS.map((asset) => [asset.id, asset]));
const STOP = new Set(["a","an","and","are","as","at","by","create","for","from","generate","in","into","make","me","of","on","or","scene","show","the","then","through","to","video","with"]);
const ALIASES: Readonly<Record<string, readonly string[]>> = {
  boy:["human","people","male"], child:["human","people"], children:["human","people"], dog:["pug"], girl:["human","people","female"], forest:["tree","bush"],
  human:["people"], park:["tree","bush"], person:["human","people"], people:["human"], teacher:["human","people"],
  tree:["birchtree","pinetree","palmtree","commontree","deadtree"], trees:["birchtree","pinetree","palmtree","commontree","deadtree"],
  woman:["human","people","female"], man:["human","people","male"], oak:["birchtree","commontree"], fir:["pinetree"], spruce:["pinetree"], shrub:["bush"],
  animal:["cow","horse","llama","pig","pug","sheep","zebra"], animals:["cow","horse","llama","pig","pug","sheep","zebra"],
  pet:["pug"], vegetation:["tree","bush","flower","grass"],
};
const COMPOUNDS: Readonly<Record<string, readonly string[]>> = {
  birchtree:["birch","tree"], pinetree:["pine","tree"], palmtree:["palm","tree"], commontree:["common","tree"], deadtree:["dead","tree"],
  woodenfence:["wooden","fence"], metalfence:["metal","fence"], woodencrate:["wooden","crate"], farmcrate:["farm","crate"],
  cactusflower:["cactus","flower"], cactusflowers:["cactus","flowers"], rockplatforms:["rock","platforms"],
};
const ASSET_NOISE = new Set([
  "nature","people","model","quaternius","fbx","obj","gltf","glb","batch","mesh","asset","assets","pack","group","prop",
  "autumn","dead","snow","moss","wooden","wood","metal","small","large","tall","short","wide","thin","long","round","flat",
  "simple","modular","single","double","empty","open","closed","center","middle","corner","cross","side","front","back",
  "top","bottom","left","right","end","extension","ornament","exterior","interior","common",
]);
const FEATURED = [
  "library/people_human_01","library/people_human_02","library/nature_batch2_0001_birchtree_1",
  "library/nature_batch2_0078_pinetree_1","library/nature_batch2_0391_cow","library/nature_batch2_0392_horse",
  "library/nature_batch2_0395_pug","library/nature_batch2_0396_sheep","library/nature_batch2_0098_rock_1",
  "library/nature_batch2_0028_bush_1","library/nature_batch3_0268_crate_wooden","library/nature_batch3_0500_balcony_cross_corner",
];
const NOUN_SINGULAR_EXCEPTIONS = new Set(["grass","news","series","species","bus"]);
function singularizeAssetTerm(term: string): string {
  if (NOUN_SINGULAR_EXCEPTIONS.has(term)) return term;
  if (term.endsWith("ies") && term.length > 4) return term.slice(0, -3) + "y";
  if (/(?:us|is|ous|ss)$/.test(term)) return term;
  if (term.endsWith("s") && term.length > 3) return term.slice(0, -1);
  return term;
}
const tokenize = (s: string) => (s.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((t) => t.length > 1 && !STOP.has(t));
const compoundTerms = (term: string): string[] => [...(COMPOUNDS[term] ?? [])];
function assetSearchTerms(asset: SceneStudioAssetEntry): Set<string> {
  const rawId = asset.id.replace(/^library\//, "").replace(/^nature_batch\d+_\d+_/, "").replace(/^nature_quaternius_/, "").replace(/^people_/, "");
  const terms = new Set([...tokenize(rawId), ...asset.words.flatMap(tokenize), ...(asset.tags ?? []).flatMap(tokenize)]);
  for (const raw of [rawId, ...asset.words, ...(asset.tags ?? [])]) {
    const compact = raw.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (compact.length > 2 && !/\d/.test(compact)) terms.add(compact);
  }
  for (const term of [...terms]) {
    const singular = singularizeAssetTerm(term);
    terms.add(singular);
    for (const part of compoundTerms(term)) terms.add(part);
    for (const part of compoundTerms(singular)) terms.add(part);
  }
  for (const noisy of ASSET_NOISE) terms.delete(noisy);
  return terms;
}
/**
 * True for the models that are the same shapes as a coloured one but plain grey: the second copy of the 150-model nature pack (ids 0151
 * to 0300) and the "textured" tree pack, whose models carry no textures. They stay in the catalogue and can be named by id, but a search
 * for a noun lists the coloured copy first.
 */
export function isPlainGreyAsset(asset: { id: string; pack: string }): boolean {
  if (asset.pack.endsWith("textured_lowpoly_trees")) return true;
  if (!asset.pack.endsWith("150_lowpoly_nature_models")) return false;
  const number = Number(/^library\/nature_batch\d+_(\d+)_/.exec(asset.id)?.[1]);
  return number > 150;
}
function rankedSceneStudioAssets(query: string): SceneStudioAssetEntry[] {
  const words = tokenize(query);
  if (!words.length) return [];
  const expanded = words.flatMap((w) => [w, ...(ALIASES[w] ?? [])]);
  return SCENE_STUDIO_ASSETS.map((asset) => {
    const terms = assetSearchTerms(asset);
    let score = 0;
    for (const word of expanded) if (terms.has(word)) score += words.includes(word) ? 12 : 4;
    if (words.some((word) => asset.words.includes(word))) score += 3;
    return { asset, score };
  }).filter((v) => v.score > 0).sort((a,b) => b.score-a.score || Number(isPlainGreyAsset(a.asset)) - Number(isPlainGreyAsset(b.asset)) || a.asset.id.localeCompare(b.asset.id)).map((v) => v.asset);
}
export function searchSceneStudioAssets(query: string, limit = 16): SceneStudioAssetEntry[] {
  const max = Math.max(1, Math.min(48, Math.floor(limit)));
  const words = tokenize(query);
  if (!words.length) {
    const first = FEATURED.map((id) => byId.get(id)).filter((a): a is SceneStudioAssetEntry => !!a);
    const seen = new Set(first.map((a) => a.id));
    return [...first, ...SCENE_STUDIO_ASSETS.filter((a) => !seen.has(a.id))].slice(0, max);
  }
  return rankedSceneStudioAssets(query).slice(0, max);
}

/** Selects from the full matching catalogue, not just the short result list shown in AI guidance. */
export function sceneStudioAssetForNoun(query: string, variant = 0): SceneStudioAssetEntry | undefined {
  let matches = rankedSceneStudioAssets(query);
  const words = tokenize(query);
  const humanNouns = new Set(["human", "people", "person", "girl", "boy", "child", "children", "woman", "man", "teacher", "male", "female", "humanoid"]);
  if (words.some((word) => humanNouns.has(word))) {
    // Components remain discoverable and addressable by ID, but are never selected as a whole person.
    matches = matches.filter((asset) => asset.role === "humanoid-body");
    const asksFemale = words.some((word) => ["girl", "woman", "female"].includes(word));
    const asksMale = words.some((word) => ["boy", "man", "male"].includes(word));
    if (asksFemale && !asksMale) matches = matches.filter((asset) => asset.id === "library/people_human_02");
    else if (asksMale && !asksFemale) matches = matches.filter((asset) => asset.id === "library/people_human_01");
  }
  if (matches.length === 0) return undefined;
  const selected = Math.max(0, Math.floor(variant)) % matches.length;
  return matches[selected];
}

export interface SceneStudioPromptNoun {
  id: string;
  words: string[];
  assetQuery: string;
}

/** Builds prompt vocabulary from every indexed model so catalogue-only objects can be named naturally. */
export function sceneStudioPromptNouns(reservedWords: ReadonlySet<string> = new Set()): SceneStudioPromptNoun[] {
  const entries = new Map<string, Set<string>>();
  for (const asset of SCENE_STUDIO_ASSETS) {
    const rawId = asset.id.replace(/^library\//, "").replace(/^nature_batch\d+_\d+_/, "").replace(/^nature_quaternius_/, "").replace(/^people_/, "").replace(/_\d+$/, "");
    const candidates = [...asset.words, ...(asset.tags ?? []), ...tokenize(rawId)];
    for (const raw of candidates) {
      const term = raw.toLowerCase().replace(/[^a-z0-9]/g, "");
      if (!term || term.length < 3 || STOP.has(term) || ASSET_NOISE.has(term) || /\d/.test(term)) continue;
      const parts = COMPOUNDS[term];
      const primary = parts ? parts[0] : singularizeAssetTerm(term);
      if (primary.length < 3 || ASSET_NOISE.has(primary) || reservedWords.has(primary) || reservedWords.has(term)) continue;
      if (reservedWords.has((parts ?? [term]).join(" "))) continue;
      const words = entries.get(primary) ?? new Set<string>();
      words.add(primary);
      if (parts) words.add(parts.join(" "));
      entries.set(primary, words);
    }
  }
  return [...entries.entries()].sort(([a],[b]) => a.localeCompare(b)).map(([term, words]) => ({
    id: "catalog" + term.slice(0, 40),
    words: [...words].sort((a,b) => a.localeCompare(b)),
    assetQuery: term,
  }));
}
export function getSceneStudioAsset(id: string): SceneStudioAssetEntry | undefined { return byId.get(id); }

export function sceneStudioAssetLabel(asset: SceneStudioAssetEntry): string {
  const raw = asset.id.replace(/^library\//, "").replace(/^nature_batch\d+_\d+_/, "").replace(/^people_/, "");
  const label = raw.replace(/_/g, " ").replace(/\bbirchtree\b/gi, "birch tree").replace(/\bpinetree\b/gi, "pine tree").replace(/\b[a-z]/g, (v) => v.toUpperCase());
  return asset.role === "static-human-component" ? label + " (static character part; not a full person)" : label;
}

export function sceneStudioAssetFile(id: string): string | null {
  if (!/^library\/[a-z0-9][a-z0-9_]*$/.test(id) || !byId.has(id)) return null;
  return id.slice("library/".length).replaceAll("/", "_") + ".glb";
}
export function sceneStudioAssetUrl(id: string): string | null {
  const file = sceneStudioAssetFile(id);
  return file ? "https://raw.githubusercontent.com/exploreofficialzz-star/enV/" + SCENE_STUDIO_ASSET_COMMIT + "/training/data/env-assets/converted/" + file : null;
}

export function isValidSceneStudioGlb(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 12) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return view.getUint32(0,true) === 0x46546c67 && view.getUint32(4,true) === 2 && view.getUint32(8,true) === bytes.byteLength;
}

// ---- downloading the models a scene uses -----------------------------------------------------

/** Every stage of a model download has a limit: a phone on a bad connection must get a message, not an endless wait. */
const MODEL_DOWNLOAD_LIMITS: FetchLimits = { connectMs: 20_000, stallMs: 20_000, totalMs: 180_000, maxBytes: 64 * 1024 * 1024 };
/** After a failed connection, the models still queued give up at once for this long instead of each waiting out the limit. */
const MODEL_RETRY_AFTER_MS = 45_000;
const modelGate = new ConnectionGate();

export interface ModelDownloadProgress {
  /** Models asked for since the screen started watching. */
  started: number;
  /** Of those, finished (downloaded or failed). */
  finished: number;
}
let modelProgress: ModelDownloadProgress = { started: 0, finished: 0 };
const modelListeners = new Set<(progress: ModelDownloadProgress) => void>();
const modelProblems = new Set<string>();

const publishModelProgress = (): void => {
  const snapshot = { ...modelProgress };
  for (const listener of modelListeners) listener(snapshot);
};

/** Watch the model downloads (the build screen shows "models 2/6"). Returns the function that stops watching. */
export function subscribeModelDownloads(listener: (progress: ModelDownloadProgress) => void): () => void {
  // a new build starts counting from zero; during a build the count only grows, so the screen never goes backwards
  if (modelListeners.size === 0 && modelProgress.started === modelProgress.finished) modelProgress = { started: 0, finished: 0 };
  modelListeners.add(listener);
  listener({ ...modelProgress });
  return () => { modelListeners.delete(listener); };
}

/** The reasons models could not be downloaded since the last call (each once), in plain words. Empties the list. */
export function takeModelDownloadProblems(): string[] {
  const out = [...modelProblems];
  modelProblems.clear();
  return out;
}

const downloadFailureReason = (error: unknown): string => {
  if (error instanceof Error && error.name === "TimeoutError") return error.message;
  if (error instanceof TypeError) return "the connection to the model server failed";
  return error instanceof Error ? error.message.replace(/\.$/, "") : String(error);
};

/** Only the model referenced by the scene is transferred. The existing renderer cache retains at most 64 MB / 8 assets. */
export async function fetchSceneStudioAsset(id: string, signal?: AbortSignal): Promise<Uint8Array | null> {
  if (signal?.aborted) throw abortError();
  const url = sceneStudioAssetUrl(id);
  if (!url) return null;
  const waitFor = modelGate.blocked(Date.now());
  if (waitFor !== null) {
    modelProblems.add(waitFor);
    throw new Error("Not tried again yet: " + waitFor + ".");
  }
  modelProgress = { ...modelProgress, started: modelProgress.started + 1 };
  publishModelProgress();
  try {
    const bytes = await fetchBytesBounded(url, { mode: "cors", credentials: "omit", cache: "force-cache", signal }, MODEL_DOWNLOAD_LIMITS, (response) => {
      if (!response.ok) throw new Error("The model download returned HTTP " + response.status + ".");
      if (Number(response.headers.get("content-length") ?? 0) > MODEL_DOWNLOAD_LIMITS.maxBytes) throw new Error("This model is larger than the 64 MB per-file limit.");
    });
    if (!isValidSceneStudioGlb(bytes)) throw new Error("The downloaded file is not a complete glTF Binary 2.0 model.");
    modelGate.reset();
    return bytes;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    const reason = downloadFailureReason(error);
    modelProblems.add(reason);
    // a stalled or missing connection is the same for every model: do not make each one wait it out
    if ((error instanceof Error && error.name === "TimeoutError") || error instanceof TypeError) modelGate.trip(reason, Date.now(), MODEL_RETRY_AFTER_MS);
    throw error;
  } finally {
    modelProgress = { ...modelProgress, finished: modelProgress.finished + 1 };
    publishModelProgress();
  }
}
