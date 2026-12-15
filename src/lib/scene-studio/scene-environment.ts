/**
 * The world round the stage, decided from the words of the prompt: what the ground is, how hilly, which kinds of trees, rocks and plants
 * stand where, how thick the haze is, whether there are clouds. "A boy standing" gets a meadow with a few trees and grass, "in a forest"
 * gets a wood, "on a beach" gets palms and rocks on sand. All of it is plain data the scene file holds (a ground plane with a surface, and
 * a few `scatter` objects), so the person can edit any of it afterwards: change a count, a kit, the haze, or delete the lot.
 *
 * Every plant and rock is a model from the asset library (scenery-assets.ts); nothing here is drawn by code. Pure, so the same words
 * always make the same world.
 */
import { SKY_PRESETS } from "./render-look.ts";
import type { GroundSurface } from "./ground-surface.ts";
import type { KitName } from "./scenery-names.ts";
import type { Scene } from "./types.ts";

export type RecipeName = "meadow" | "forest" | "farm" | "beach" | "desert" | "mountain" | "snow" | "village" | "none";

type Json = Record<string, unknown>;

const PLACE_RECIPES: Readonly<Record<string, RecipeName>> = {
  park: "meadow", garden: "meadow", meadow: "meadow", field: "meadow", countryside: "meadow", playground: "meadow", orchard: "meadow", lawn: "meadow",
  farm: "farm",
  forest: "forest", woods: "forest", jungle: "forest", woodland: "forest",
  street: "village", city: "village", town: "village", village: "village", neighbourhood: "village", neighborhood: "village", downtown: "village", suburb: "village",
  beach: "beach", shore: "beach", seaside: "beach", coast: "beach", island: "beach",
  desert: "desert", dunes: "desert", canyon: "desert",
  mountain: "mountain", mountains: "mountain", hill: "mountain", hills: "mountain", cliff: "mountain", valley: "mountain",
  arctic: "snow", tundra: "snow", "north pole": "snow", igloo: "snow", ice: "snow",
  space: "none", void: "none", nowhere: "none",
};
const GROUND_RECIPES: Readonly<Record<string, RecipeName>> = { grass: "meadow", sand: "beach", snow: "snow", road: "village" };

/** The recipe for a place word, or for the ground when no place was named. */
export function recipeFor(place: string | undefined, ground: string): RecipeName {
  if (place !== undefined && PLACE_RECIPES[place] !== undefined) return PLACE_RECIPES[place];
  return GROUND_RECIPES[ground] ?? "none";
}

interface Layer {
  kit: KitName;
  count: number;
  /** Nearest distance as a fraction of the stage radius plus metres: inner = stage × near + add. */
  near: number;
  add: number;
  outer: number;
  /** How much of a circle (degrees). */
  arc?: number;
  nearBias?: number;
  sizeScale?: number;
}

interface Recipe {
  surface: GroundSurface;
  relief: number;
  /** The ground's colour when the recipe has its own (otherwise the usual colour for the ground). */
  colour?: string;
  fog: number;
  clouds: boolean;
  layers: readonly Layer[];
  /** What the person is told. */
  note: string;
}

const RECIPES: Readonly<Record<Exclude<RecipeName, "none">, Recipe>> = {
  meadow: {
    surface: "grass", relief: 3, colour: "#6f9f52", fog: 0.0065, clouds: true, note: "a meadow",
    layers: [
      { kit: "oak", count: 16, near: 1, add: 4, outer: 90, arc: 280, nearBias: 0.2 },
      { kit: "birch", count: 10, near: 1, add: 6, outer: 100, arc: 280 },
      { kit: "bush", count: 24, near: 0.5, add: 3, outer: 45, nearBias: 0.3 },
      { kit: "grass", count: 110, near: 0, add: 2.2, outer: 30, nearBias: 0.4 },
      { kit: "flowers", count: 60, near: 0, add: 3, outer: 28, nearBias: 0.3 },
      { kit: "rock", count: 9, near: 0.7, add: 2, outer: 50 },
    ],
  },
  forest: {
    surface: "grass", relief: 4, colour: "#5f8c47", fog: 0.0095, clouds: false, note: "a forest",
    layers: [
      { kit: "pine", count: 34, near: 1, add: 3, outer: 120, arc: 300, nearBias: 0.1 },
      { kit: "oak", count: 20, near: 1, add: 4, outer: 110, arc: 300 },
      { kit: "birch", count: 10, near: 1, add: 5, outer: 100, arc: 300 },
      { kit: "bush", count: 24, near: 0.5, add: 3, outer: 50, nearBias: 0.3 },
      { kit: "grass", count: 40, near: 0, add: 2.5, outer: 30, nearBias: 0.3 },
      { kit: "rock", count: 8, near: 0.7, add: 2, outer: 50 },
      { kit: "logs", count: 5, near: 0.8, add: 3, outer: 30 },
      { kit: "deadtree", count: 3, near: 1, add: 8, outer: 70 },
    ],
  },
  farm: {
    surface: "grass", relief: 1.5, colour: "#7aa858", fog: 0.006, clouds: true, note: "a farm field",
    layers: [
      { kit: "crops", count: 80, near: 1, add: 3, outer: 45, arc: 220, nearBias: 0.2 },
      { kit: "oak", count: 6, near: 1, add: 10, outer: 100, arc: 280 },
      { kit: "bush", count: 8, near: 1, add: 4, outer: 50 },
      { kit: "grass", count: 30, near: 0, add: 2.2, outer: 26, nearBias: 0.3 },
      { kit: "flowers", count: 20, near: 0, add: 3, outer: 24 },
      { kit: "logs", count: 3, near: 1, add: 4, outer: 30 },
    ],
  },
  beach: {
    surface: "sand", relief: 1.2, fog: 0.0065, clouds: true, note: "a beach",
    layers: [
      { kit: "palm", count: 10, near: 1, add: 4, outer: 70, arc: 300 },
      { kit: "rock", count: 8, near: 0.8, add: 2, outer: 40 },
      { kit: "boulder", count: 3, near: 1, add: 8, outer: 60 },
      { kit: "grass", count: 14, near: 1, add: 3, outer: 30 },
    ],
  },
  desert: {
    surface: "sand", relief: 4, colour: "#d9bf86", fog: 0.0055, clouds: true, note: "a desert",
    layers: [
      { kit: "cactus", count: 16, near: 1, add: 4, outer: 80, arc: 300 },
      { kit: "boulder", count: 4, near: 1, add: 10, outer: 90 },
      { kit: "rock", count: 12, near: 0.7, add: 2, outer: 60 },
      { kit: "deadtree", count: 3, near: 1, add: 12, outer: 90 },
      { kit: "grass", count: 8, near: 1, add: 3, outer: 30 },
    ],
  },
  mountain: {
    surface: "grass", relief: 14, colour: "#6a9552", fog: 0.005, clouds: true, note: "mountain country",
    layers: [
      { kit: "pine", count: 28, near: 1, add: 5, outer: 130, arc: 300 },
      { kit: "boulder", count: 10, near: 1, add: 6, outer: 100 },
      { kit: "rock", count: 14, near: 0.7, add: 2, outer: 60 },
      { kit: "bush", count: 10, near: 0.8, add: 3, outer: 45 },
      { kit: "grass", count: 20, near: 0, add: 2.5, outer: 28, nearBias: 0.3 },
    ],
  },
  snow: {
    surface: "snow", relief: 3, fog: 0.0095, clouds: true, note: "a snowfield",
    layers: [
      { kit: "snowtree", count: 26, near: 1, add: 5, outer: 110, arc: 300 },
      { kit: "snowrock", count: 12, near: 0.7, add: 2, outer: 60 },
      { kit: "boulder", count: 3, near: 1, add: 10, outer: 80 },
    ],
  },
  village: {
    surface: "dirt", relief: 0, colour: "#8f8366", fog: 0.0065, clouds: true, note: "a village",
    layers: [
      { kit: "village", count: 16, near: 0.8, add: 3, outer: 40 },
      { kit: "oak", count: 8, near: 1, add: 14, outer: 100, arc: 280 },
      { kit: "bush", count: 10, near: 1, add: 5, outer: 50 },
      { kit: "grass", count: 24, near: 1, add: 4, outer: 40, nearBias: 0.3 },
      { kit: "logs", count: 3, near: 1, add: 5, outer: 30 },
    ],
  },
};

export interface EnvironmentInput {
  place: string | undefined;
  /** The ground the brief names (or grass). */
  ground: string;
  sky: string;
  weather: readonly string[];
  /** Metres round the middle kept clear of scenery: people and their props stand inside it. */
  stageRadius: number;
  /** A strip of land beside the sea, so scenery stays on the land. */
  shoreFront: boolean;
  seed: number;
  /** x, z, radius of things already standing (houses, props), three numbers each. */
  avoid: readonly number[];
}

export interface EnvironmentPlan {
  recipe: RecipeName;
  surface: GroundSurface;
  relief: number;
  colour?: string;
  /** The `environment.fog` of the scene, when it has haze. */
  fog?: { color: string; density: number };
  /** Scatter objects for the scene file. */
  scatters: Json[];
  /** Plain words for the person. */
  note: string;
}

const r2 = (v: number): number => Math.round(v * 100) / 100;

/** Decides the world round the stage. */
export function planEnvironment(input: EnvironmentInput): EnvironmentPlan {
  const name = recipeFor(input.place, input.ground);
  if (name === "none") return { recipe: name, surface: "flat", relief: 0, scatters: [], note: "" };
  const recipe = RECIPES[name];
  const terrainSeed = input.seed % 999983;
  // a strip of land beside water is flat, and nothing stands beyond it
  const relief = input.shoreFront ? 0 : recipe.relief;
  const stage = Math.max(6, input.stageRadius);
  const scatters: Json[] = [];
  const id = (kit: string): string => (scatters.some((s) => s.id === `scenery-${kit}`) ? `scenery-${kit}2` : `scenery-${kit}`);
  recipe.layers.forEach((layer, index) => {
    const inner = r2(stage * layer.near + layer.add);
    scatters.push({
      id: id(layer.kit),
      type: "scatter",
      params: {
        kit: layer.kit,
        count: layer.count,
        innerRadius: inner,
        outerRadius: r2(Math.max(layer.outer, inner + 10)),
        arc: input.shoreFront ? 360 : layer.arc ?? 360,
        seed: (input.seed + index * 7919) % 999983,
        sizeScale: layer.sizeScale ?? 1,
        nearBias: layer.nearBias ?? 0.2,
        relief,
        terrainSeed,
        ...(input.shoreFront ? { zMin: -1, zMax: 11 } : {}),
        ...(input.avoid.length > 0 ? { avoid: input.avoid.slice(0, 90) } : {}),
      },
    });
  });
  const skyName = input.sky in SKY_PRESETS ? (input.sky as Scene["environment"]["preset"]) : "day";
  const hazy = skyName !== "studio" && skyName !== "none";
  if (recipe.clouds && (skyName === "day" || skyName === "sunset" || skyName === "overcast") && !input.weather.includes("rain") && !input.weather.includes("snow")) {
    scatters.push({
      id: "scenery-clouds",
      type: "scatter",
      position: [0, 65, 0],
      params: { kit: "cloud", count: 10, innerRadius: 240, outerRadius: 520, arc: 240, seed: input.seed % 999983, sizeScale: 1.3, nearBias: 0, relief: 0, terrainSeed },
    });
  }
  const fog = hazy && !input.weather.includes("fog") ? { color: SKY_PRESETS[skyName].horizon, density: skyName === "overcast" ? Math.round(recipe.fog * 1.4 * 10000) / 10000 : recipe.fog } : undefined;
  return { recipe: name, surface: recipe.surface, relief, colour: recipe.colour, ...(fog ? { fog } : {}), scatters, note: `The setting is ${recipe.note}: a textured ground with gentle hills, haze, and ${scatters.length} groups of scenery models from the asset library (change or delete any of the "scenery-" objects).` };
}
