/**
 * The names of the scenery kits (scenery-assets.ts) and the ground surfaces (ground-surface.ts), kept apart from the code that reads
 * the asset catalogue so the object registry can list them without pulling the whole catalogue in.
 */
export const KIT_NAMES = [
  "pine", "birch", "oak", "willow", "autumn", "palm", "snowtree", "deadtree",
  "bush", "grass", "flowers", "crops", "rock", "boulder", "snowrock", "cactus", "logs", "cloud", "village",
] as const;
export type KitName = (typeof KIT_NAMES)[number];

/** What each kit is, in plain words, for the prompt documentation and the scene editor. */
export const KIT_DESCRIPTIONS: Readonly<Record<KitName, string>> = {
  pine: "tall pine and fir trees",
  birch: "birch trees",
  oak: "broad leafy trees (oak, maple)",
  willow: "willow trees",
  autumn: "trees in autumn colours",
  palm: "palm trees",
  snowtree: "trees under snow",
  deadtree: "bare, dead trees",
  bush: "bushes and berry bushes",
  grass: "tufts of grass",
  flowers: "wildflowers",
  crops: "corn and wheat",
  rock: "small rocks and stones",
  boulder: "big boulders",
  snowrock: "snow-covered rocks",
  cactus: "cacti",
  logs: "logs and tree stumps",
  cloud: "clouds high in the sky",
  village: "village props (barrels, benches, market stalls, torches)",
};
