/**
 * Scenery from the asset pack: named groups ("kits") of the library's own models (pines, birches, palms, bushes, grass, rocks, cacti,
 * crops, logs, clouds, village props), each with the real-world height such a thing has. A scene never draws a tree in code any more:
 * it names a kit, and the models are fetched from the pack, instanced and scaled so a pine is 12 m tall and a rock half a metre.
 *
 * Only light models are used (a tree here is 30 to 130 KB), because a scene may have dozens of them on a phone with 2 GB of memory.
 * The pack holds several multi-megabyte photographic models (the Poly Haven and Quaternius trees and plants); `MAX_KIT_BYTES` keeps
 * those out. The "textured" tree pack is not used: its models carry no textures, so they would all be plain grey. Which models a kit holds is worked out from the catalogue's own ids, so adding models to
 * the pack with the same naming adds them to the kits. Pure.
 */
import { SCENE_STUDIO_ASSETS, isPlainGreyAsset } from "./asset-catalog.ts";
import { KIT_NAMES } from "./scenery-names.ts";
import type { KitName } from "./scenery-names.ts";

export { KIT_NAMES };
export type { KitName };

/** A model heavier than this is never used for scenery. */
export const MAX_KIT_BYTES = 200 * 1024;

interface KitSpec {
  /** Which packs' models count. */
  packs: readonly string[];
  /** Matches the model's own name (the part of the id after `library/nature_batchN_NNNN_`). */
  names: RegExp;
  /** Real-world height range in metres. */
  height: readonly [number, number];
  /** Half the width of one as a fraction of its height: how much room each takes when they are scattered. */
  spread: number;
  /** Use the model at its own size instead of scaling it to `height` (props whose size is already right). */
  native?: boolean;
}

const NATURE = "150_lowpoly_nature_models";
const PLATFORMER = "ultimate_platformer_pack";
const FANTASY = "fantasy_props_megakit";

const KITS: Readonly<Record<KitName, KitSpec>> = {
  pine: { packs: [NATURE], names: /^pinetree_\d+$/, height: [9, 16], spread: 0.2 },
  birch: { packs: [NATURE], names: /^birchtree_\d+$/, height: [8, 13], spread: 0.2 },
  oak: { packs: [NATURE], names: /^commontree_\d+$/, height: [6, 11], spread: 0.32 },
  willow: { packs: [NATURE], names: /^willow_\d+$/, height: [6, 10], spread: 0.35 },
  autumn: { packs: [NATURE], names: /^(?:birchtree|commontree|pinetree|willow)_autumn_\d+$/, height: [7, 12], spread: 0.28 },
  palm: { packs: [NATURE], names: /^palmtree_\d+$/, height: [6, 11], spread: 0.22 },
  snowtree: { packs: [NATURE], names: /^(?:birchtree|commontree|pinetree|willow)_snow_\d+$/, height: [7, 14], spread: 0.26 },
  deadtree: { packs: [NATURE], names: /^(?:birchtree|commontree|willow)_dead_\d+$/, height: [4, 9], spread: 0.22 },
  bush: { packs: [NATURE], names: /^(?:bush|bushberries|plant)_\d+$/, height: [0.6, 1.5], spread: 0.5 },
  grass: { packs: [NATURE], names: /^(?:grass|grass_2|grass_short)$/, height: [0.25, 0.7], spread: 0.4 },
  flowers: { packs: [NATURE], names: /^flowers$/, height: [0.25, 0.45], spread: 0.5 },
  crops: { packs: [NATURE], names: /^(?:corn_\d+|wheat)$/, height: [0.9, 1.7], spread: 0.25 },
  rock: { packs: [NATURE], names: /^rock(?:_moss)?_\d+$/, height: [0.3, 1.2], spread: 0.65 },
  boulder: { packs: [NATURE], names: /^rock(?:_moss)?_\d+$/, height: [1.8, 4.5], spread: 0.65 },
  snowrock: { packs: [NATURE], names: /^rock_snow_\d+$/, height: [0.4, 1.6], spread: 0.65 },
  cactus: { packs: [NATURE], names: /^cactus(?:flowers?)?_\d+$/, height: [1, 3.2], spread: 0.3 },
  logs: { packs: [NATURE], names: /^(?:woodlog|woodlog_moss|treestump|treestump_moss)$/, height: [0.4, 0.8], spread: 0.9 },
  cloud: { packs: [PLATFORMER], names: /^cloud_\d$/, height: [14, 30], spread: 0.9 },
  village: { packs: [FANTASY], names: /^(?:barrel|barrel_apples|bench|stall_empty|workbench|torch_metal)$/, height: [0.5, 2.6], spread: 0.6, native: true },
};

export interface KitModel {
  /** The catalogue id, "library/nature_batch2_0098_rock_1". */
  id: string;
  /** The model's name within its pack, "rock_1". */
  name: string;
  bytes: number;
}

export interface Kit {
  name: KitName;
  models: readonly KitModel[];
  height: readonly [number, number];
  spread: number;
  native: boolean;
}

const ID = /^library\/nature_batch\d+_\d+_(.+)$/;
const cache = new Map<KitName, Kit>();

/** The models of a kit, light ones only, one per name (the coloured copy), in a fixed order so the same seed always picks the same trees. */
export function getKit(name: KitName): Kit {
  const hit = cache.get(name);
  if (hit) return hit;
  const spec = KITS[name];
  const best = new Map<string, KitModel>();
  for (const asset of SCENE_STUDIO_ASSETS) {
    if (!spec.packs.some((pack) => asset.pack.endsWith(pack))) continue;
    if (isPlainGreyAsset(asset)) continue;
    const bytes = asset.bytes ?? 0;
    if (!(bytes > 0 && bytes <= MAX_KIT_BYTES)) continue;
    const modelName = ID.exec(asset.id)?.[1];
    if (!modelName || !spec.names.test(modelName)) continue;
    const key = `${asset.pack}/${modelName}`;
    const held = best.get(key);
    // The 150-model pack holds every model twice: the first copy (ids 0001 to 0150) is coloured, the second (0151 to 0300) is the same
    // shapes in plain grey. The coloured one has the lower id, so the lowest id of a name is always the one with the colours.
    if (!held || asset.id < held.id) best.set(key, { id: asset.id, name: modelName, bytes });
  }
  const models = [...best.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.id < b.id ? -1 : 1));
  const kit: Kit = { name, models, height: spec.height, spread: spec.spread, native: spec.native === true };
  cache.set(name, kit);
  return kit;
}

export const isKitName = (value: unknown): value is KitName => typeof value === "string" && (KIT_NAMES as readonly string[]).includes(value);

/** Which tree kit a tree word means ("pine", "palm", "oak"), or undefined. */
export function treeKitFor(word: string | undefined): KitName | undefined {
  switch (word) {
    case "pine": case "fir": case "spruce": case "conifer": case "evergreen": return "pine";
    case "birch": return "birch";
    case "palm": case "coconut": return "palm";
    case "oak": case "tree": case "maple": case "elm": return "oak";
    case "willow": return "willow";
    default: return undefined;
  }
}

/** Which kit a noun's model comes from: a "tree" is an oak unless it says pine or palm, and the place can change it (snow, desert). */
export function kitForNoun(noun: string, variant: string | undefined, recipe: string | undefined): KitName | undefined {
  switch (noun) {
    case "tree": case "pine": case "palm": {
      if (recipe === "snow") return "snowtree";
      if (recipe === "desert") return "deadtree";
      const named = treeKitFor(noun === "tree" ? variant : noun);
      return named ?? "oak";
    }
    case "bush": return "bush";
    case "rock": return recipe === "snow" ? "snowrock" : "rock";
    default: return undefined;
  }
}

/** One model of a kit for the `index`-th copy of a noun (a different one for each copy, the same every time) and a height for it in metres. */
export function pickKitModel(kit: Kit, index: number, roll: number): { model: KitModel; height: number } | undefined {
  if (kit.models.length === 0) return undefined;
  const model = kit.models[(Math.max(0, Math.floor(index)) + Math.floor(roll * kit.models.length)) % kit.models.length] as KitModel;
  return { model, height: Math.round((kit.height[0] + (kit.height[1] - kit.height[0]) * ((roll * 7.13) % 1)) * 100) / 100 };
}
