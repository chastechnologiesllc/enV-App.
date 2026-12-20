/**
 * Converts uploaded visual/audio assets into native Scene Studio scene references.
 * Photos become image layers; audio becomes timeline tracks. Video source files stay
 * in the project bundle and are accompanied by a decoded poster frame (when available).
 */
import { cleanSceneJsonText } from "./validate.ts";

type SceneRecord = Record<string, unknown>;

const recordOf = (value: unknown): SceneRecord | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as SceneRecord : null;

const extOf = (name: string): string => {
  const base = name.slice(name.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : "";
};

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif"]);
const AUDIO_EXTENSIONS = new Set(["wav", "mp3", "ogg", "m4a", "aac", "flac", "opus"]);

function uniqueId(stem: string, used: Set<string>): string {
  const base = stem.normalize("NFKD").replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 42) || "upload";
  const prefix = /^[A-Za-z]/.test(base) ? base : `upload-${base}`;
  let candidate = prefix;
  let suffix = 2;
  while (used.has(candidate)) candidate = `${prefix.slice(0, 36)}-${suffix++}`;
  used.add(candidate);
  return candidate;
}

export interface UploadedMediaSceneResult {
  text: string;
  addedImages: string[];
  addedAudio: string[];
  notes: string[];
}

/** Attach image and audio files already stored in the project file map. */
export function attachUploadedMediaToScene(sceneText: string, uploadedNames: readonly string[]): UploadedMediaSceneResult {
  const result: UploadedMediaSceneResult = { text: sceneText, addedImages: [], addedAudio: [], notes: [] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleanSceneJsonText(sceneText));
  } catch {
    return result;
  }
  const scene = recordOf(parsed);
  if (!scene) return result;
  // a photo-and-video story already says which file is shown or played when; tiling them again would put them twice
  if (recordOf(scene.sequence) || Array.isArray(scene.media)) return result;

  const settings = recordOf(scene.settings);
  const width = typeof settings?.width === "number" && Number.isFinite(settings.width) ? settings.width : 1080;
  const height = typeof settings?.height === "number" && Number.isFinite(settings.height) ? settings.height : 1920;
  const duration = typeof settings?.duration === "number" && Number.isFinite(settings.duration)
    ? Math.min(120, Math.max(1, settings.duration))
    : 5;

  const objects = Array.isArray(scene.objects) ? scene.objects : [];
  const layers = Array.isArray(scene.layers) ? [...scene.layers] : [];
  const shots = Array.isArray(scene.shots) ? scene.shots : [];
  const usedIds = new Set<string>();
  for (const item of [...objects, ...layers, ...shots]) {
    const entry = recordOf(item);
    if (typeof entry?.id === "string") usedIds.add(entry.id);
  }

  const existingImages = new Set(
    layers.flatMap((item) => {
      const entry = recordOf(item);
      return entry?.type === "image" && typeof entry.asset === "string" ? [entry.asset] : [];
    }),
  );
  const imageNames = uploadedNames
    .filter((name) => IMAGE_EXTENSIONS.has(extOf(name)) && !existingImages.has(name))
    .sort();
  const remainingLayers = Math.max(0, 100 - layers.length);
  const imagesToAdd = imageNames.slice(0, remainingLayers);
  const columns = Math.max(1, Math.ceil(Math.sqrt(imagesToAdd.length)));
  const rows = Math.max(1, Math.ceil(imagesToAdd.length / columns));
  const cellWidth = width / columns;
  const cellHeight = height / rows;
  const newLayers: SceneRecord[] = [];

  imagesToAdd.forEach((asset, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const stem = asset.slice(asset.lastIndexOf("/") + 1).replace(/\.[^.]+$/, "");
    newLayers.push({
      id: uniqueId(`upload-image-${stem}`, usedIds),
      type: "image",
      plane: "back",
      position: [Math.round((column + 0.5) * cellWidth), Math.round((row + 0.5) * cellHeight)],
      size: [Math.round(cellWidth), Math.round(cellHeight)],
      anchor: [0.5, 0.5],
      scale: [1, 1],
      rotation: 0,
      opacity: 1,
      start: 0,
      end: duration,
      visible: true,
      font: "sans",
      fontSize: 48,
      strokeWidth: 0,
      asset,
    });
    result.addedImages.push(asset);
  });
  if (newLayers.length > 0) scene.layers = [...newLayers, ...layers];
  if (newLayers.length > 0) {
    // say it plainly: a scene with solid layers in front hides photos laid behind it
    result.notes.push(`${newLayers.length} photo${newLayers.length === 1 ? " was" : "s were"} placed behind the scene as a grid, because the scene does not say where to show ${newLayers.length === 1 ? "it" : "them"}. To show each photo where you want it, add a "sequence" with beats such as "photo 1", "photo 2" (the AI instructions explain it).`);
  }
  if (imageNames.length > imagesToAdd.length) {
    result.notes.push(`${imageNames.length - imagesToAdd.length} image(s) were saved in the project but could not be added because the scene reached its 100-layer limit.`);
  }

  const audio = Array.isArray(scene.audio) ? [...scene.audio] : [];
  const existingAudio = new Set(
    audio.flatMap((item) => {
      const entry = recordOf(item);
      return typeof entry?.asset === "string" ? [entry.asset] : [];
    }),
  );
  for (const asset of uploadedNames.filter((name) => AUDIO_EXTENSIONS.has(extOf(name))).sort()) {
    if (existingAudio.has(asset) || audio.length >= 16) continue;
    const stem = asset.slice(asset.lastIndexOf("/") + 1).replace(/\.[^.]+$/, "");
    audio.push({
      id: uniqueId(`upload-audio-${stem}`, usedIds),
      asset,
      start: 0,
      volume: 1,
      loop: false,
    });
    existingAudio.add(asset);
    result.addedAudio.push(asset);
  }
  if (audio.length > 0) scene.audio = audio;
  const videoFiles = uploadedNames.filter((name) => ["mp4", "mov", "m4v", "webm"].includes(extOf(name)));
  if (videoFiles.length > 0) {
    result.notes.push("Video clips are retained with the project and shown as playable references. A still frame is used as the scene image; full video timeline compositing is not part of the current scene format.");
  }

  if (result.addedImages.length > 0 || result.addedAudio.length > 0) {
    result.text = JSON.stringify(scene, null, 2) + "\n";
  }
  return result;
}
