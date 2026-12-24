/**
 * A Brief → a scene file (as plain JSON, before the validator fills in defaults). Everything here is a rule written down,
 * not learned: where people stand, how far they travel, what falls, how the camera frames the stage, how drawings are laid
 * out on the page. The same Brief always gives the same scene (the seed comes from the Brief).
 *
 * It only uses things the format and the object registry know, and keeps to the limits (200 objects, 120 s, ...), so a
 * scene it writes passes the validator; director-data.ts checks that on thousands of random Briefs.
 */
import { LOOK_PRESET_DEFAULTS, SCENE_FORMAT_VERSION } from "./constants.ts";
import type { LookDimensionName } from "./constants.ts";
import { nameToId } from "./director-brief.ts";
import { sceneStudioAssetForNoun } from "./asset-catalog.ts";
import type { Brief, BriefGenerator, BriefSubject } from "./director-brief.ts";
import { FORMAT_SIZES, NOUNS, PLACES } from "./director-lexicon.ts";
import type { Behaviour, GroundName, NounEntry } from "./director-lexicon.ts";
import { parseFormula } from "./generator-expr.ts";
import { hash01 } from "./particles.ts";
import { AGE_HEIGHT, standingHeight } from "./body-look.ts";
import { frameSubjects } from "./shot-framing.ts";
import { planEnvironment, recipeFor } from "./scene-environment.ts";
import { getKit, kitForNoun, pickKitModel } from "./scenery-assets.ts";
import type { Framing } from "./shot-framing.ts";
import { constrainSceneDimension } from "./spatial-compose.ts";

export type Json = Record<string, unknown>;

export interface Composed {
  scene: Json;
  /** Plain-words things the person should know: what was assumed, what is a stand-in. */
  notes: string[];
}

export const MAX_OBJECTS = 160;
const NOUN_BY_ID = new Map<string, NounEntry>(NOUNS.map((n) => [n.id, n]));

/** "tree" → "trees", "bush" → "bushes". */
const plural = (noun: string): string => (/(s|x|ch|sh)$/.test(noun) ? `${noun}es` : `${noun}s`);
const r3 = (v: number): number => Math.round(v * 1000) / 1000;
const r2 = (v: number): number => Math.round(v * 100) / 100;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const vec = (x: number, y: number, z: number): [number, number, number] => [r3(x), r3(y), r3(z)];

/** A small hash of the Brief, so the same description always makes the same scene. */
export function briefSeed(brief: Brief): number {
  const text = JSON.stringify(brief);
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 1000000;
}

const SKY_BACKGROUND: Record<string, string> = { day: "#bfe3f5", sunset: "#f4b183", night: "#14213d", overcast: "#aab4be", studio: "#dfe3e8", none: "#202428" };
const GROUND_COLOUR: Record<GroundName, string> = { grass: "#5f8f4e", sand: "#d8c690", snow: "#eef2f5", road: "#6f7a68", none: "#808080", water: "#2d5d7a", paper: "#ececE6" };
const HOUSE_COLOURS = ["#d9b99b", "#b8c4d6", "#e4c9a8", "#c9d6b8"];
const FEMALE = new Set(["girl", "woman"]);
const MALE = new Set(["boy", "man"]);
/** Physics shapes the solver knows (physics-plan.ts): every solid built-in, catalogue model and kit falls for real. */
const PHYSICAL = new Set(["box", "sphere", "cylinder", "cone", "capsule", "torus", "crate", "rock", "house", "character", "asset", "tree", "bush", "car", "streetlamp", "pipe"]);
const SPEED: Record<string, number> = { walk: 1.3, run: 3.6, chase: 3.6, follow: 1.3, slide: 5, roll: 2.4 };

interface Inst {
  id: string;
  subject: BriefSubject;
  entry: NounEntry;
  /** 0-based index among the subject's copies. */
  index: number;
  obj: Json;
}

const dimensionOf = (brief: Brief): LookDimensionName => brief.dimension ?? LOOK_PRESET_DEFAULTS[brief.look].dimension;

/** The words an instance should be spoken as: its given name, or its noun. */
const speakerName = (s: BriefSubject): string => s.name ?? s.noun;

export function composeScene(brief: Brief, options: { seed?: number } = {}): Composed {
  const notes: string[] = [...brief.notes];
  const seed = options.seed ?? briefSeed(brief);
  let rolls = 0;
  const rand = (): number => hash01(seed, rolls++, 7);

  const { width, height } = FORMAT_SIZES[brief.format];
  const aspect = width / height;
  const dimension = dimensionOf(brief);
  const ortho = dimension !== "3d";
  const fov = brief.format === "vertical" ? 55 : brief.format === "square" ? 45 : 40;
  const tanHalf = Math.tan((fov * Math.PI) / 360);
  const fps = brief.look === "pencil" || brief.look === "ink" || brief.look === "cartoon" ? 24 : 30;

  const drawn = brief.generators.length > 0;
  const subjects = brief.subjects.filter((s) => NOUN_BY_ID.has(s.noun));
  // A 3D scene in the realistic look gets a world round the stage (scene-environment.ts): a textured ground, hills, haze, clouds and
  // scatters of real models from the asset library. Drawings, 2D looks and scenes that are all water do not.
  const scenic = !ortho && !drawn && brief.look === "realistic" && brief.ground !== "none" && brief.ground !== "paper" && subjects.some((s) => NOUN_BY_ID.get(s.noun)?.role !== "water") ;
  // "a girl in the snow" (snow or winter, and no place that says otherwise) stands on snow
  const defaultGround: GroundName = brief.weather.includes("snow") && !ortho ? "snow" : "grass";
  const placeRecipe = recipeFor(brief.place, brief.ground ?? defaultGround);
  const recipe = scenic ? placeRecipe : "none";
  /** Room kept in the object limit for the scenery scatters. */
  const sceneryReserve = recipe === "none" ? 0 : 10;

  // ---- expand the subjects into objects ------------------------------------------------------------------------------------------------------
  const used = new Set<string>(["camera", "ground", "floor", "sea", "weather", "sheet"]);
  const unique = (base: string): string => {
    let id = base;
    for (let k = 2; used.has(id); k++) id = `${base}${k}`;
    used.add(id);
    return id;
  };
  const insts: Inst[] = [];
  const first = new Map<BriefSubject, string>();
  let budget = MAX_OBJECTS - 12 - sceneryReserve;
  for (const subject of subjects) {
    const entry = NOUN_BY_ID.get(subject.noun)!;
    const count = subject.name ? 1 : Math.min(subject.count, Math.max(0, budget));
    if (count < subject.count && !subject.name) notes.push(`I made ${count} ${plural(entry.id)} instead of ${subject.count}, to keep the scene light.`);
    budget -= count;
    for (let k = 0; k < count; k++) {
      const objectBase = entry.id.startsWith("catalog") ? `catalog_${entry.id.slice("catalog".length)}` : entry.id;
      const base = subject.name ? nameToId(subject.name) : count === 1 ? objectBase : `${objectBase}${k + 1}`;
      const id = unique(base);
      if (k === 0) first.set(subject, id);
      insts.push({ id, subject, entry, index: k, obj: { id, type: entry.type } });
    }
    if (entry.note && count > 0 && !sceneStudioAssetForNoun(entry.assetQuery ?? entry.id)) notes.push(entry.note.replace(`"${entry.id}"`, `"${first.get(subject)}"`));
  }
  const byNoun = (noun: string): Inst[] => insts.filter((i) => i.entry.id === noun);

  // ---- what happens: movers, fallers and the rest ------------------------------------------------------------------------------------------
  const roleOf = (i: Inst): "mover" | "faller" | "other" => {
    const b = i.subject.behaviour;
    if (b === "walk" || b === "run" || b === "chase" || b === "follow") return i.entry.role === "prop" && i.entry.type !== "car" ? "other" : "mover";
    if (b === "slide" || b === "roll") return i.entry.role === "shape" || i.entry.role === "standin" || i.entry.type === "car" ? "mover" : "other";
    if (b === "fall" || b === "bounce" || b === "stack" || b === "float") return "faller";
    return "other";
  };
  const isScenery = (i: Inst): boolean => i.entry.role === "prop" && ["tree", "bush", "rock", "house", "streetlamp", "road", "pipe", "asset"].includes(i.entry.type) && roleOf(i) === "other" && i.subject.behaviour === undefined;
  const movers = insts.filter((i) => roleOf(i) === "mover");
  const fallers = insts.filter((i) => roleOf(i) === "faller");
  const waterInst = insts.find((i) => i.entry.role === "water");

  // ---- the stage ----------------------------------------------------------------------------------------------------------------------------------------
  const hasMovers = movers.length > 0;
  const cameraDistance = brief.format === "vertical" ? 15 : brief.format === "square" ? 13 : 12;
  const halfW = tanHalf * cameraDistance * aspect * 0.85;
  const mainSpeed = hasMovers ? Math.max(...movers.map((m) => SPEED[m.subject.behaviour ?? "walk"] ?? 1.3)) : 0;
  const travelWanted = halfW * 1.5;
  // A video of drawings only lasts as long as its drawings need (worked out below). Scenes with nothing crossing the screen are kept
  // under the ~6.6 s after which attention drops (the Viewer Check's quiet-stretch rule); things that cross the screen take their own
  // time, and a long stretch gets a cut (see "a new beat" below).
  let duration = brief.duration ?? (hasMovers ? clamp(travelWanted / Math.max(mainSpeed, 1), 6, 12) : drawn && subjects.length === 0 ? 0 : 6.5);

  // dialogue timing first, because it can make the scene longer
  const dialogue: Json[] = [];
  let speechEnd = 0.8;
  for (const line of brief.speech) {
    const words = line.text.split(/\s+/).filter((w) => w !== "").length;
    const length = words / 2.6 + 0.4;
    const subject = subjects.find((s) => (s.name !== undefined && s.name.toLowerCase() === line.speaker.toLowerCase()) || (s.name === undefined && s.noun === line.speaker));
    const speaker = subject ? (first.get(subject) ?? line.speaker) : nameToId(line.speaker);
    dialogue.push({ speaker, text: line.text, start: r3(speechEnd) });
    speechEnd += length + 0.4;
  }
  if (dialogue.length > 0 && brief.duration !== undefined && brief.duration < speechEnd + 0.5) notes.push(`The speech needs about ${Math.ceil(speechEnd + 0.5)} seconds, so the video is longer than the ${brief.duration} you asked for.`);
  if (dialogue.length > 0) duration = Math.max(duration, speechEnd + 0.8);
  duration = clamp(Math.ceil(duration * 2) / 2, 2, 120);

  // drawings take their own time
  const drawStarts: number[] = [];
  if (drawn) {
    let t = brief.generators.some((g) => g.kind === "title") ? 1.2 : 0;
    for (const g of brief.generators) {
      if (g.kind === "title") drawStarts.push(0);
      else if (g.kind === "lowerThird") drawStarts.push(Math.max(1.5, t));
      else {
        drawStarts.push(t);
        t += 2.8;
      }
    }
    duration = clamp(Math.max(duration, Math.ceil((t + 2.5) * 2) / 2), 2, 120);
  }

  const objects: Json[] = [];
  const animations: Json[] = [];

  // ground
  let groundPlan: ReturnType<typeof planEnvironment> | undefined;
  const needsGround = !ortho || fallers.length > 0 || movers.length > 0 || brief.ground !== undefined;
  const groundKind: GroundName = brief.ground ?? defaultGround;
  const shoreFront = waterInst !== undefined && brief.ground !== undefined && brief.ground !== "none" && brief.ground !== "water";
  if (waterInst && !shoreFront && !ortho) {
    // water everywhere: no ground except a hidden floor for the physics
  } else if (brief.ground !== "none" && (needsGround || (!ortho && !drawn))) {
    const colour = GROUND_COLOUR[groundKind];
    if (scenic && recipe !== "none") {
      // the ground's surface and hills come from the setting (scene-environment.ts); a strip of land beside the sea stays flat
      const env = planEnvironment({ place: brief.place, ground: groundKind, sky: brief.sky, weather: brief.weather, stageRadius: 8, shoreFront, seed: seed % 999983, avoid: [] });
      groundPlan = env;
      if (shoreFront) objects.push({ id: "ground", type: "plane", color: env.colour ?? colour, size: [300, 14, 1], rotation: [-90, 0, 0], position: vec(0, 0, 5), params: { surface: env.surface, relief: 0, seed: seed % 999983 } });
      else objects.push({ id: "ground", type: "plane", color: env.colour ?? colour, size: [600, 600, 1], rotation: [-90, 0, 0], params: { surface: env.surface, relief: env.relief, seed: seed % 999983 } });
    } else if (ortho) {
      objects.push({ id: "ground", type: "box", color: colour, size: [halfW * 6, 0.4, 14], position: vec(0, -0.2, 0) });
    } else if (shoreFront) {
      objects.push({ id: "ground", type: "plane", color: colour, size: [120, 14, 1], rotation: [-90, 0, 0], position: vec(0, 0, 5) });
    } else {
      objects.push({ id: "ground", type: "plane", color: colour, size: [120, 120, 1], rotation: [-90, 0, 0] });
    }
  }

  // place dressing: a park has trees, a street has houses
  const place = PLACES.find((p) => brief.place !== undefined && p.words.includes(brief.place));
  const dressed: Inst[] = [];
  if (place && brief.generators.length === 0) {
    const added: string[] = [];
    for (const [noun, count] of place.dressing) {
      if (byNoun(noun).length > 0) continue;
      const entry = NOUN_BY_ID.get(noun);
      if (!entry) continue;
      // trees, bushes and rocks of a place are scatters of library models (scene-environment.ts), not a few drawn ones
      if (recipe !== "none" && ["tree", "pine", "palm", "bush", "rock"].includes(noun)) continue;
      for (let k = 0; k < count && insts.length + dressed.length < MAX_OBJECTS - 12 - sceneryReserve; k++) {
        const id = unique(`${noun}${k + 1}`);
        dressed.push({ id, subject: { noun, count }, entry, index: k, obj: { id, type: entry.type } });
      }
      added.push(`${count} ${count > 1 ? plural(noun) : noun}`);
    }
    if (added.length > 0) notes.push(`To make a ${brief.place} I added ${added.join(" and ")}.`);
  }
  if (brief.ground === "road" && byNoun("road").length === 0 && !ortho) {
    const id = unique("road");
    dressed.push({ id, subject: { noun: "road", count: 1 }, entry: NOUN_BY_ID.get("road")!, index: 0, obj: { id, type: "road" } });
  }

  // ---- objects -------------------------------------------------------------------------------------------------------------------------------------------
  const scaleOf = (i: Inst): number => i.subject.scale ?? 1;
  const colourOf = (i: Inst, k: number): string | undefined => i.subject.colour ?? (i.entry.type === "house" ? HOUSE_COLOURS[k % HOUSE_COLOURS.length] : i.entry.colour);
  const baseObject = (i: Inst): Json => {
    const o = i.obj;
    const colour = colourOf(i, i.index);
    const s = scaleOf(i);
    const e = i.entry;
    const assetQuery = e.type === "character" ? `${i.subject.noun} ${e.assetQuery ?? e.id}` : (e.assetQuery ?? e.id);
    const catalogueModel = sceneStudioAssetForNoun(assetQuery, i.index);
    // A scene's dimension decides how a human is represented. People are never library
    // models (sceneStudioAssetForNoun returns none for human nouns): 3D scenes use the
    // character-kit person standing in the world, 1D/2D scenes the shared, pose-matched vector figure
    // generator, and authored scenes can use a character-kit "character" layer.
    const useDrawnFigure = e.type === "character" && (dimension === "1d" || (dimension === "2d" && brief.look !== "realistic"));
    if (catalogueModel && !useDrawnFigure) o.asset = catalogueModel.id;
    else delete o.asset;
    if (e.type === "asset") {
      const fitHeight = typeof e.params?.fitHeight === "number" ? e.params.fitHeight : 1.5;
      o.params = { ...e.params, fitHeight: r3(clamp(fitHeight * s, 0.2, 30)) };
      if (colour) o.color = colour;
    } else if (e.type === "character") {
      if (useDrawnFigure) {
        // This uses the same poseFor() clips and proportions as the 3D character. A 1D
        // scene (or an explicitly requested line look) is rendered as a true stick figure.
        o.type = "generator";
        o.generator = "figure";
        o.size = [r3(1.8 * s), r3(((e.height ?? 1.75) * s) / 0.7), 0.02];
        // A girl or woman is drawn with long hair and a dress unless the words say otherwise (trousers, a skirt, short hair...): the drawn
        // forms (cartoon, pencil, ink) have no other way to say "girl".
        const drawnFemale = e.id === "girl" || e.id === "woman";
        const worn = i.subject.appearance;
        const dressKind = worn?.bottom === "gown" ? "dress" : worn?.bottom === "skirt" ? "skirt" : drawnFemale && worn?.pants === undefined && worn?.bottom === undefined ? "dress" : "none";
        const skinTone = worn?.skin ?? "#e0b48f";
        const figureStyle = dimension === "1d" || brief.look === "line" ? "stick" : "cartoon";
        o.params = {
          clip: "Idle",
          view: "auto",
          facing: "right",
          style: figureStyle,
          skin: skinTone,
          hair: worn?.hair ?? (drawnFemale ? "long" : "short"),
          hairColor: worn?.hairColor ?? "#2b2118",
          shirt: worn?.shirt ?? colour ?? "#3f7fd9",
          pants: worn?.pants ?? "#37474f",
          dress: dressKind,
          mouth: "auto",
          head: 1.4,
          scale: 0.7,
          x: 0.5,
          speed: 1,
          ground: true,
          chair: true,
        };
        // a drawn person's colour is already in the shirt; as the line colour it would also make every outline the shirt colour (and
        // the ink look, which keeps only dark, would lose them). Only a stick figure is drawn in its colour.
        if (colour && figureStyle === "stick") o.color = colour;
      } else {
        o.style = "simple";
        const appearance = i.subject.appearance ?? {};
        const appearanceKeys = (["skin", "hair", "hairColor", "shirt", "pants"] as const)
          .filter((key) => appearance[key] !== undefined);
        // The height: an absolute one ("2 m tall") wins; an age word sets the usual height of that age; otherwise the noun's own, times
        // any size word (giant, tiny...). A girl or woman is a little shorter than a boy or man of the same age.
        const female = e.id === "girl" || e.id === "woman";
        // a gown or skirt with no colour named takes the person's colour, or the noun's own
        const dressColour = appearance.shirt ?? appearance.pants ?? colour ?? e.colour ?? "#8b3a8f";
        const baseHeight = appearance.height ?? (appearance.age ? AGE_HEIGHT[appearance.age] * (female ? 0.95 : 1) * (appearance.age === "adult" && e.height ? e.height / 1.75 : 1) : e.height ?? 1.75);
        o.params = {
          height: r3(clamp(appearance.height !== undefined ? baseHeight : baseHeight * s, 0.5, 40)),
          skin: appearance.skin ?? "#e0b48f",
          hair: appearance.hair ?? "short",
          hairColor: appearance.hairColor ?? "#2b2118",
          shirt: appearance.shirt ?? (appearance.bottom === "gown" ? dressColour : colour ?? "#f4b942"),
          pants: appearance.pants ?? (appearance.bottom === "gown" || appearance.bottom === "skirt" ? dressColour : "#2f3b52"),
          appearanceKeys,
          ...(appearance.age ? { age: appearance.age } : {}),
          ...(appearance.build ? { build: appearance.build } : {}),
          ...(appearance.shape ? { shape: appearance.shape } : {}),
          ...(appearance.top ? { top: appearance.top } : {}),
          ...(appearance.bottom ? { bottom: appearance.bottom } : {}),
          ...(appearance.footwear ? { footwear: appearance.footwear } : {}),
          ...(appearance.beard ? { beard: true } : {}),
          ...appearance.tune,
        };
        // a person's colour is the shirt: when a shirt colour was named, that is the colour (it used to lose to the noun's default)
        if (colour || appearance.shirt) o.color = appearance.shirt ?? colour;
        o.clip = "Idle";
      }
    } else if (e.type === "tree") {
      o.params = { ...e.params, height: r3(clamp(Number(e.params?.height ?? 5) * s * (0.8 + 0.5 * rand()), 1, 30)) };
      if (i.subject.colour) o.color = i.subject.colour;
    } else if (e.type === "house") {
      o.size = [r3((e.size?.[0] ?? 6) * s), r3((e.size?.[1] ?? 5) * s), r3((e.size?.[2] ?? 6) * s)];
      o.params = { floors: Math.round(clamp(Number(e.params?.floors ?? 1) + (rand() < 0.4 ? 1 : 0), 1, 10)), roof: e.params?.roof ?? "gable" };
      if (colour) o.color = colour;
    } else if (e.type === "road") {
      o.params = { ...e.params };
      o.rotation = [0, 90, 0];
      o.position = vec(0, 0.02, 0);
      if (i.subject.colour) o.color = i.subject.colour;
    } else if (e.type === "streetlamp" || e.type === "pipe") {
      if (e.params) o.params = { ...e.params };
      if (i.subject.colour) o.color = i.subject.colour;
    } else if (e.type === "car") {
      o.params = { ...e.params };
      if (colour) o.color = colour;
    } else if (e.type === "water") {
      o.params = { ...e.params };
      o.color = colour ?? e.colour;
    } else if (e.size) {
      o.size = [r3(e.size[0] * s), r3(e.size[1] * s), r3(e.size[2] * s)];
      if (colour) o.color = colour;
      if (e.params) o.params = { ...e.params };
    } else {
      if (e.params) o.params = { ...e.params };
      if (colour) o.color = colour;
    }
    // trees, bushes and rocks are models from the asset library's scenery kits (scenery-assets.ts), a different one for each copy, at the
    // size such a thing really is; only a colour the person named is kept (the model has its own colours)
    const kitName = !ortho && (e.type === "tree" || e.type === "bush" || e.type === "rock") ? kitForNoun(e.id, typeof e.params?.variant === "string" ? e.params.variant : undefined, placeRecipe) : undefined;
    const picked = kitName ? pickKitModel(getKit(kitName), i.index, hash01(seed, i.index * 31 + e.id.length, 11)) : undefined;
    if (picked) {
      const modelHeight = r3(clamp(picked.height * s, 0.2, 30));
      o.asset = picked.model.id;
      if (e.type === "tree") o.params = { ...(o.params as Json | undefined), height: r3(Math.max(1, modelHeight)) };
      else {
        const width = r3(modelHeight * (e.type === "bush" ? 1.4 : 1.2));
        o.size = [width, modelHeight, width];
      }
      if (i.subject.colour) o.color = i.subject.colour;
      else delete o.color;
    }
    return o;
  };
  /** Half the height of the thing, for standing it on the ground. */
  const halfHeight = (i: Inst): number => {
    const e = i.entry;
    const size = i.obj.size as number[] | undefined;
    if (e.type === "sphere" || e.type === "box" || e.type === "crate" || e.type === "cylinder" || e.type === "cone" || e.type === "capsule" || e.type === "rock" || e.type === "torus") return (size?.[1] ?? 1) / 2;
    return 0;
  };

  for (const i of insts) baseObject(i);
  for (const i of dressed) baseObject(i);

  // movers
  const motionOf = (i: Inst): string | undefined => {
    if (i.entry.role === "standin") return "bounce";
    if (brief.look === "cartoon" && i.entry.role === "actor") return "anticipate";
    return undefined;
  };
  const travel = Math.min(mainSpeed * duration, halfW * 1.5);
  const lanes = [0, -1.5, 1.5, -3, 3];
  const chasers = movers.filter((m) => m.subject.behaviour === "chase" || m.subject.behaviour === "follow");
  movers.forEach((m, k) => {
    const behaviour = m.subject.behaviour ?? "walk";
    const speed = SPEED[behaviour] ?? 1.3;
    const distance = Math.min(speed * duration, travel);
    const lane = lanes[Math.floor(k / 1) % lanes.length];
    let x0 = -distance / 2;
    const isChaser = chasers.includes(m);
    const target = isChaser ? movers.find((t) => t.entry.id === m.subject.target && t !== m) : undefined;
    const hasTarget = target !== undefined;
    if (isChaser && hasTarget) x0 -= 1.4;
    else if (!isChaser && movers.some((c) => c.subject.target === m.entry.id && chasers.includes(c))) x0 += 1.4;
    else x0 += (k % 2) * 0.4;
    const x1 = x0 + distance;
    const y = m.entry.type === "capsule" ? halfHeight(m) : m.entry.role === "shape" ? halfHeight(m) : 0;
    const z = m.entry.type === "car" ? 1.5 : lane;
    m.obj.position = vec(x0, y, z);
    m.obj.rotation = [0, 90, 0];
    if (m.entry.type === "character") m.obj.clip = behaviour === "run" || behaviour === "chase" ? "Run" : "Walk";
    const motion = motionOf(m);
    if (motion) m.obj.motion = motion;
    if (m.entry.role === "shape") {
      m.obj.physics = { body: "dynamic", material: m.entry.material ?? "rubber", velocity: [r3(speed), 0, 0] };
      m.obj.position = vec(x0, y + 0.02, z);
    } else {
      const hold = motion === "anticipate" ? 0.8 : 0;
      const keys: Json[] = [{ time: 0, value: vec(x0, y, z) }];
      if (hold > 0) keys.push({ time: hold, value: vec(x0, y, z) });
      keys.push({ time: r3(duration), value: vec(x1, y, z) });
      animations.push({ target: m.id, property: "position", easing: "linear", keyframes: keys });
    }
  });

  // fallers
  const towerBodies = fallers.filter((f) => (f.entry.type === "crate" || f.entry.type === "box") && f.subject.count >= 3);
  let slot = 0;
  const slots = [0, 1.8, -1.8, 3.6, -3.6, 5.4, -5.4].map((x) => clamp(x, -halfW + 1, halfW - 1));
  const takeSlot = (): number => slots[slot++ % slots.length];
  const stackedSubjects = new Set<BriefSubject>();
  for (const f of fallers) {
    const b = f.subject.behaviour;
    const physical = PHYSICAL.has(f.entry.type);
    if (towerBodies.includes(f)) {
      if (!stackedSubjects.has(f.subject)) {
        stackedSubjects.add(f.subject);
        (f as Inst & { towerX?: number }).towerX = takeSlot();
      }
      continue;
    }
    if (b === "float" && waterInst && physical) {
      f.obj.position = vec(takeSlot(), halfHeight(f) + 1.5, shoreFront ? -9 : -1);
      f.obj.physics = { body: "dynamic", material: "wood" };
    } else if (physical) {
      const x = takeSlot();
      const dropHeight = 3 + f.index * 0.9 + rand() * 0.4;
      f.obj.position = vec(x, halfHeight(f) + dropHeight, rand() * 0.6 - 0.3);
      f.obj.physics = { body: "dynamic", material: f.entry.material ?? "default" };
      if (b === "bounce" && brief.look === "cartoon") f.obj.motion = "squash";
    } else {
      // things with no solid shape (a title, a drawing): they drop in
      const x = takeSlot();
      f.obj.position = vec(x, 0, 0);
      if (f.entry.type === "character") f.obj.clip = "Fall";
      animations.push({ target: f.id, property: "position", easing: "easeIn", keyframes: [{ time: 0, value: vec(x, 4, 0) }, { time: 1, value: vec(x, 0, 0) }] });
    }
  }
  // towers: crates piled up, the top ones given a push when they are meant to fall
  for (const subject of stackedSubjects) {
    const pile = towerBodies.filter((t) => t.subject === subject);
    const x = (pile[0] as Inst & { towerX?: number }).towerX ?? 0;
    const falls = subject.behaviour === "fall" || subject.behaviour === "bounce";
    pile.forEach((t, k) => {
      const h = (t.obj.size as number[])[1];
      t.obj.position = vec(x + (falls ? (rand() - 0.5) * 0.12 * k : 0), h / 2 + k * (h + 0.01), 0);
      t.obj.physics = { body: "dynamic", material: t.entry.material ?? "wood", ...(falls && k === pile.length - 1 ? { velocity: [2.6, 0, 0] } : {}) };
    });
  }
  // a kick or a throw: the thrower stands, the thing flies
  for (const t of insts.filter((i) => i.subject.behaviour === "throw")) {
    t.obj.position = vec(-halfW * 0.45, 0, 0);
    t.obj.rotation = [0, 90, 0];
    if (t.entry.type === "character") t.obj.clip = "Idle";
    const targetNoun = t.subject.target;
    for (const a of insts.filter((i) => i.entry.id === targetNoun && i.subject.behaviour === "roll")) {
      if (PHYSICAL.has(a.entry.type)) {
        a.obj.position = vec(-halfW * 0.45 + 0.9, halfHeight(a) + 0.05, 0);
        a.obj.physics = { body: "dynamic", material: a.entry.material ?? "rubber", velocity: [5.5, 2.8, 0] };
        a.obj.scale = undefined;
      }
    }
  }

  // everyone else: standing, waving, talking, sitting, swimming, spinning
  const placed = new Set<Inst>([...movers, ...fallers, ...insts.filter((i) => i.subject.behaviour === "throw" || (i.subject.behaviour === "roll" && PHYSICAL.has(i.entry.type) && i.obj.physics !== undefined))]);
  const others = insts.filter((i) => !placed.has(i) && i.entry.role !== "water" && !isScenery(i));
  let standSlot = 0;
  const standX = (): number => {
    const k = standSlot++;
    const x = Math.ceil(k / 2) * 1.9 * (k % 2 === 1 ? 1 : -1);
    return clamp(x, -halfW + 1, halfW - 1);
  };
  const standZ = hasMovers ? -2.2 : 0;
  for (const o of others) {
    const b = o.subject.behaviour ?? "stand";
    const x = standX();
    o.obj.position ??= vec(x, o.entry.role === "shape" || o.entry.type === "capsule" ? halfHeight(o) : 0, standZ);
    if (o.entry.type === "character") {
      o.obj.clip = b === "wave" ? "Wave" : b === "talk" ? "Talk" : b === "sit" ? "Sit" : b === "swim" ? "Swim" : "Idle";
      if (b === "jump") o.obj.motion = "bounce";
    } else if (b === "jump") o.obj.motion = "bounce";
    if (b === "swim" && waterInst) o.obj.position = vec(x, -0.35, standZ);
    if (b === "spin") animations.push({ target: o.id, property: "rotation", easing: "linear", keyframes: [{ time: 0, value: [0, 0, 0] }, { time: r3(duration), value: [0, 360, 0] }] });
    if (b === "grow") animations.push({ target: o.id, property: "scale", easing: "easeOut", keyframes: [{ time: 0, value: [0.3, 0.3, 0.3] }, { time: 2.5, value: [1, 1, 1] }] });
    if (b === "appear") {
      o.obj.opacity = 0;
      animations.push({ target: o.id, property: "opacity", easing: "easeOut", keyframes: [{ time: 0.3, value: 0 }, { time: 1.5, value: 1 }] });
    }
  }
  // speakers that stand facing the camera look at it
  for (const o of others) if (o.entry.type === "character" && (o.subject.behaviour === "talk" || o.subject.behaviour === "wave")) o.obj.rotation ??= [0, 0, 0];

  // scenery goes behind, spread across the stage
  const scenery = [...insts.filter(isScenery), ...dressed];
  const groups = new Map<string, Inst[]>();
  for (const s of scenery) (groups.get(s.entry.id) ?? groups.set(s.entry.id, []).get(s.entry.id)!).push(s);
  for (const [noun, group] of groups) {
    group.forEach((s, k) => {
      if (noun === "road") return;
      const spread = halfW * 1.25;
      const x = -spread + ((k + 0.5) / group.length) * 2 * spread + (rand() - 0.5) * 1.2;
      const depth = noun === "house" ? 9 + rand() * 3 : noun === "streetlamp" ? 2.6 : noun === "rock" ? 2.5 + rand() * 4 : 3.5 + rand() * 6;
      s.obj.position ??= vec(x, 0, -depth);
      if (noun === "bush" || noun === "rock") s.obj.position = vec(x, 0, -depth);
    });
  }
  // a drawn rock is centred on its own middle; a model stands on its own feet
  for (const s of scenery) if (s.entry.type === "rock" && s.obj.size) s.obj.position = vec((s.obj.position as number[])[0], s.obj.asset ? 0 : 0.55 * scaleOf(s), (s.obj.position as number[])[2]);

  // water
  if (waterInst) {
    const o = waterInst.obj;
    if (shoreFront) {
      o.size = [120, 1, 40];
      o.position = vec(0, 0, -21);
    } else {
      o.size = [60, 1, 60];
      o.position = vec(0, 0, 0);
    }
  }

  // the world round the stage: scatters of library models that keep clear of the people and the things already standing
  let envFog: { color: string; density: number } | undefined;
  if (groundPlan !== undefined && recipe !== "none") {
    const standing = [...insts, ...dressed].filter((i) => i.entry.role !== "water" && i.obj.generator === undefined);
    const actors = standing.filter((i) => !isScenery(i));
    const reach = Math.max(0, ...actors.map((i) => Math.abs((i.obj.position as number[] | undefined)?.[0] ?? 0)));
    const stageRadius = hasMovers ? halfW * 1.7 + 1.5 : Math.max(7, reach + 4);
    const avoid: number[] = [];
    for (const i of standing) {
      const at = i.obj.position as number[] | undefined;
      if (!at || (i.entry.type === "road")) continue;
      const size = i.obj.size as number[] | undefined;
      const r = i.entry.type === "house" ? Math.max(size?.[0] ?? 6, size?.[2] ?? 6) / 2 + 1.5 : i.entry.type === "character" ? 1.6 : 1.4;
      avoid.push(r2(at[0]), r2(at[2]), r2(r));
    }
    const env = planEnvironment({ place: brief.place, ground: groundKind, sky: brief.sky, weather: brief.weather, stageRadius, shoreFront, seed: seed % 999983, avoid });
    const groundAt = objects.findIndex((o) => o.id === "ground");
    objects.splice(groundAt + 1, 0, ...env.scatters);
    envFog = env.fog;
    if (env.note) notes.push(env.note);
  }

  // weather and fire
  const house = [...insts, ...dressed].find((i) => i.entry.type === "house");
  for (const w of brief.weather) {
    const area = r3(clamp(halfW * 2.8, 4, 100));
    if (w === "rain") objects.push({ id: "weather-rain", type: "rain", position: vec(0, 9, -1), params: { area, height: 9, intensity: 0.7 } });
    else if (w === "snow") objects.push({ id: "weather-snow", type: "snow", position: vec(0, 8, -1), params: { area, height: 8, intensity: 0.6 } });
    else if (w === "smoke") {
      const p = (house?.obj.position as number[] | undefined) ?? [halfW * 0.5, 0, -4];
      objects.push({ id: "weather-smoke", type: "smoke", position: vec(p[0] + 1, (house?.obj.size as number[] | undefined)?.[1] ?? 1, p[2]), params: { height: 5, intensity: 0.5 } });
    } else if (w === "fire") objects.push({ id: "weather-fire", type: "fire", position: vec(halfW * 0.55, 0, -1.2), params: { height: 1.5 } });
    else if (w === "sparks") objects.push({ id: "weather-sparks", type: "sparks", position: vec(halfW * 0.55, 0.3, -1.2) });
    else if (w === "dust") objects.push({ id: "weather-dust", type: "dust", position: vec(0, 0.2, -1), params: { area, intensity: 0.4 } });
  }

  // World-space generators stay in the scene; titles and lower-thirds are true 2D front-plane overlays.
  const camera: Json = {};
  const worldGenerators = brief.generators.map((g, index) => ({ g, start: drawStarts[index] ?? 0.4 }))
    .filter(({ g }) => g.kind !== "title" && g.kind !== "lowerThird");
  const generatorObjects = worldGenerators.length > 0
    ? layoutGenerators(worldGenerators.map((item) => item.g), { aspect, ortho: ortho || subjects.length === 0, fov, halfW, drawStarts: worldGenerators.map((item) => item.start), duration, mixed: subjects.length > 0 })
    : { objects: [] as Json[], notes: [] as string[] };
  const overlay = layoutOverlayLayers(brief.generators, width, height, duration);
  animations.push(...overlay.animations);
  const lessonOnly = drawn && subjects.length === 0;
  objects.push(...generatorObjects.objects);
  notes.push(...generatorObjects.notes);

  for (const i of [...insts, ...dressed]) {
    if (i.entry.type === "character" && i.obj.generator === "figure") {
      // Movement/behaviour resolution happens after baseObject(); carry the final
      // shared clip into the procedural figure so 1D/2D and 3D people stay in sync.
      const params = i.obj.params as Json;
      params.clip = typeof i.obj.clip === "string" ? i.obj.clip : "Idle";
    }
    objects.push(i.obj);
  }
  // anything that moves by physics needs something solid to land on: the ground, or a floor out of sight under the water
  const bodies = objects.filter((o) => (o.physics as Json | undefined)?.body === "dynamic");
  if (bodies.length > 0 && !objects.some((o) => (o.physics as Json | undefined)?.body === "static")) {
    const ground = objects.find((o) => o.id === "ground");
    if (ground) ground.physics = { body: "static", material: "default" };
    else {
      const underWater = waterInst !== undefined;
      objects.unshift({ id: "floor", type: "box", color: GROUND_COLOUR.none, size: [r3(halfW * 6), 0.4, 14], position: vec(0, underWater ? -4 : -0.2, 0), ...(underWater ? { visible: false } : {}), physics: { body: "static", material: "default" } });
      if (!underWater) notes.push("I added a floor so the things that fall have something to land on.");
    }
  }
  if (objects.length > MAX_OBJECTS) {
    objects.length = MAX_OBJECTS;
    notes.push(`The scene was cut down to ${MAX_OBJECTS} objects.`);
  }

  // ---- camera ----------------------------------------------------------------------------------------------------------------------------------------------
  const main = movers.find((m) => m.entry.role === "actor") ?? insts.find((i) => i.entry.role === "actor") ?? movers[0] ?? insts[0];
  const mainPos = (main?.obj.position as number[] | undefined) ?? [0, 0, 0];
  /** How the camera frames people who stand about; undefined for scenes that move, fall or draw (they keep the wide stage). */
  function heroFraming(): Framing | undefined {
    if (ortho || lessonOnly || drawn || movers.length > 0 || fallers.length > 0) return undefined;
    const standing = others.filter((i) => i.entry.role !== "water" && i.obj.generator === undefined);
    if (standing.length === 0) return undefined;
    const heightOf = (i: Inst): number => {
      const p = i.obj.params as Json | undefined;
      if (i.entry.type === "character") return standingHeight(p ?? {});
      if (i.entry.type === "asset") return Number(p?.fitHeight ?? 1.5);
      return (i.obj.size as number[] | undefined)?.[1] ?? 1;
    };
    const xs = standing.map((i) => (i.obj.position as number[] | undefined)?.[0] ?? 0);
    return frameSubjects({ height: Math.max(...standing.map(heightOf)), width: Math.max(...xs) - Math.min(...xs) + 1, fov, aspect });
  }
  if (lessonOnly) {
    Object.assign(camera, { type: "orthographic", position: [0, 0, 10], lookAt: [0, 0, 0], fov: 40 });
  } else if (ortho) {
    Object.assign(camera, { type: "orthographic", position: [0, 2.4, cameraDistance], lookAt: [0, 2.4, 0], fov });
  } else {
    // People standing about (nothing crosses the screen, nothing falls): stand the camera back only as far as they need, so a boy
    // is most of the picture and not a speck in it. Scenes with movement or drawings keep the wide stage.
    const hero = heroFraming();
    const d = hero ? hero.distance * (brief.camera === "wide" ? 2.4 : 1) : cameraDistance * (brief.camera === "wide" ? 1.35 : 1);
    const eyeY = hero?.eye ?? 1.7;
    const lookY = hero?.lookAt ?? 1.0;
    const base = { type: "perspective", position: vec(0, eyeY, d), lookAt: vec(0, lookY, 0), fov };
    Object.assign(camera, base);
    if (brief.camera === "aerial") Object.assign(camera, { position: vec(0, d * 0.9, d * 0.35), lookAt: vec(0, 0, 0) });
    else if (brief.camera === "closeUp") Object.assign(camera, hero ? { position: vec(mainPos[0], eyeY * 1.05, Math.max(1.3, d * 0.42)), lookAt: vec(mainPos[0], lookY * 1.3, 0) } : { position: vec(mainPos[0], 1.5, d * 0.38), lookAt: vec(mainPos[0], 1.1, 0) });
    else if (brief.camera === "pushIn") animations.push({ target: "camera", property: "position", easing: "easeInOut", keyframes: [{ time: 0, value: vec(0, eyeY, d) }, { time: r3(duration), value: vec(0, hero ? eyeY * 0.95 : 1.5, d * 0.55) }] });
    else if (brief.camera === "track" && main) {
      const startX = mainPos[0];
      const track = animations.find((a) => a.target === main.id && a.property === "position");
      const endX = track ? ((track.keyframes as Json[])[(track.keyframes as Json[]).length - 1].value as number[])[0] : startX;
      Object.assign(camera, { position: vec(startX, 1.6, d * 0.6), lookAt: vec(startX, 1.0, 0) });
      animations.push({ target: "camera", property: "position", easing: "linear", keyframes: [{ time: 0, value: vec(startX, 1.6, d * 0.6) }, { time: r3(duration), value: vec(endX, 1.6, d * 0.6) }] });
      animations.push({ target: "camera", property: "lookAt", easing: "linear", keyframes: [{ time: 0, value: vec(startX, 1.0, 0) }, { time: r3(duration), value: vec(endX, 1.0, 0) }] });
    }
  }

  // ---- a new beat ------------------------------------------------------------------------------------------------------------------------------------------
  // Attention drops after about 6.6 s of the same thing (the Viewer Check's quiet-stretch rule), so a long stretch with nothing new gets a
  // hard cut to a closer angle in the middle of it. Only when the person did not choose a camera, never on a page of drawings, and each
  // cut is named in the notes so it can be taken out.
  const shots: Json[] = [];
  if (brief.camera === "auto" && !lessonOnly) {
    const beats = [0, ...dialogue.map((d) => d.start as number), ...drawStarts, duration].sort((a, b) => a - b);
    const cutTimes: number[] = [];
    for (let i = 1; i < beats.length; i++) {
      const gap = beats[i] - beats[i - 1];
      const cuts = Math.ceil(gap / 6.5 - 1e-9) - 1;
      for (let k = 1; k <= cuts; k++) cutTimes.push(Math.round((beats[i - 1] + (gap * k) / (cuts + 1)) * 2) / 2);
    }
    const baseAt = camera.position as number[] | undefined;
    const lookAt = camera.lookAt as number[] | undefined;
    const trail = main ? animations.find((a) => a.target === main.id && a.property === "position") : undefined;
    // where the person or thing that crosses the screen is at a time, so the closer angle stays on them
    const focusX = (t: number): number => {
      const keys = (trail?.keyframes as Json[] | undefined) ?? [];
      if (keys.length === 0) return lookAt?.[0] ?? 0;
      const at = (k: Json): { time: number; x: number } => ({ time: k.time as number, x: (k.value as number[])[0] });
      const points = keys.map(at);
      if (t <= points[0].time) return points[0].x;
      for (let i = 1; i < points.length; i++) if (t <= points[i].time) return points[i - 1].x + ((points[i].x - points[i - 1].x) * (t - points[i - 1].time)) / Math.max(1e-9, points[i].time - points[i - 1].time);
      return points[points.length - 1].x;
    };
    const FACTORS = [0.62, 0.85, 0.7, 0.85];
    const ANGLES = ortho ? [0, 0, 0, 0] : [0, 22, -22, 0];
    if (baseAt && lookAt) {
      cutTimes.slice(0, Math.min(3, Math.floor(duration / 3))).forEach((t, k) => {
        const angle = (ANGLES[k % 4] * Math.PI) / 180;
        const look = [focusX(t), lookAt[1], lookAt[2]];
        const v = [baseAt[0] - lookAt[0], baseAt[1] - lookAt[1], baseAt[2] - lookAt[2]];
        const vx = v[0] * Math.cos(angle) + v[2] * Math.sin(angle);
        const vz = -v[0] * Math.sin(angle) + v[2] * Math.cos(angle);
        const f = FACTORS[k % 4];
        shots.push({ ...camera, id: unique("cut"), start: r3(t), position: vec(look[0] + vx * f, look[1] + v[1] * f, look[2] + vz * f), lookAt: vec(look[0], look[1], look[2]) });
      });
      if (shots.length > 0) notes.push(`At ${shots.map((s) => s.start).join(" and ")} seconds I cut to a closer angle, so there is something new to look at. Ask for a camera (wide, close-up, push in, aerial or track) to keep a single shot.`);
    }
  }

  // ---- the scene -----------------------------------------------------------------------------------------------------------------------------------------
  const background = lessonOnly || brief.look === "flat" || brief.look === "line" ? "#f7f6f2" : (SKY_BACKGROUND[brief.sky] ?? "#bfe3f5");
  const scene: Json = {
    version: SCENE_FORMAT_VERSION,
    settings: { width, height, fps, duration, background, seed },
    ...(brief.look !== "realistic" || brief.dimension ? { look: { preset: brief.look, ...(brief.dimension && LOOK_PRESET_DEFAULTS[brief.look].allowed.includes(brief.dimension) ? { dimension: brief.dimension } : {}) } } : {}),
    camera,
    ...(shots.length > 0 ? { shots } : {}),
    environment: { preset: brief.sky, intensity: 1, skybox: !ortho && !lessonOnly, ...(brief.weather.includes("fog") ? { fog: { color: brief.sky === "night" ? "#202a3a" : "#c9ced6", density: 0.04 } } : envFog ? { fog: envFog } : {}) },
    ...(brief.look === "realistic" && !lessonOnly ? { post: { bloom: 0.15, vignette: 0.2 } } : {}),
    objects,
    ...(overlay.layers.length > 0 ? { layers: overlay.layers } : {}),
    animations,
  };
  if (dialogue.length > 0) {
    scene.dialogue = dialogue;
    const voices: Json = {};
    for (const s of subjects) {
      if (!brief.speech.some((l) => speakerName(s).toLowerCase() === l.speaker.toLowerCase())) continue;
      const speaker = speakerName(s);
      const requested = brief.speech.find((line) => line.speaker.toLowerCase() === speaker.toLowerCase() && line.voice)?.voice;
      voices[first.get(s) ?? speaker] = { voice: requested ?? (FEMALE.has(s.noun) ? "female" : MALE.has(s.noun) ? "male" : "default"), speed: 1 };
    }
    for (const line of brief.speech) if (line.speaker === "narrator") voices.narrator = { voice: line.voice ?? "default", speed: 1 };
    if (Object.keys(voices).length > 0) scene.voices = voices;
    scene.captions = { enabled: true, style: "pop", placement: "bottomCenter" };
  }
  notes.push(...constrainSceneDimension(scene, dimension));
  return { scene, notes };
}

// ---- drawings on the page ---------------------------------------------------------------------------------------------------------------------------------

function layoutOverlayLayers(generators: readonly BriefGenerator[], width: number, height: number, duration: number): { layers: Json[]; animations: Json[] } {
  const layers: Json[] = [];
  const animations: Json[] = [];
  for (const generator of generators) {
    if (generator.kind === "title") {
      const id = "director-title";
      layers.push({
        id, type: "text", plane: "front",
        position: [width / 2, height * 0.115], size: [width * 0.9, height * 0.18],
        anchor: [0.5, 0.5], scale: [1, 1], rotation: 0, opacity: 1,
        start: 0, end: duration, visible: true,
        color: "#ffffff", text: [generator.text, generator.subtitle].filter(Boolean).join("\n"),
        font: "display", fontSize: Math.round(height * 0.064), strokeColor: "#111827", strokeWidth: Math.max(2, height * 0.0025),
      });
    } else if (generator.kind === "lowerThird") {
      const start = Math.min(1.2, duration * 0.15);
      const y = height * 0.865;
      const bg = "director-lower-third-bg";
      const id = "director-lower-third";
      layers.push({
        id: bg, type: "rect", plane: "front",
        position: [width / 2, y], size: [width * 0.82, height * 0.105],
        anchor: [0.5, 0.5], scale: [1, 1], rotation: 0, opacity: 0.9,
        start, end: duration, visible: true, color: "#111827",
      });
      layers.push({
        id, type: "text", plane: "front",
        position: [width / 2, y], size: [width * 0.78, height * 0.095],
        anchor: [0.5, 0.5], scale: [1, 1], rotation: 0, opacity: 1,
        start, end: duration, visible: true,
        color: "#ffffff", text: [generator.name, generator.subtitle].filter(Boolean).join("\n"),
        font: "sans", fontSize: Math.round(height * 0.038), strokeWidth: 0,
      });
    }
  }
  return { layers, animations };
}

function nice(range: number, parts: number): number {
  const raw = Math.max(range, 1e-6) / parts;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const f = raw / pow;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pow;
}

/** Axis limits for a formula: x from the Brief (or -5..5), y from the values the curve takes (ignoring wild ones). */
export function graphLimits(expression: string, xMin?: number, xMax?: number): { xMin: number; xMax: number; yMin: number; yMax: number; xStep: number; yStep: number } {
  const wave = /sin|cos|tan/.test(expression);
  const x0 = xMin ?? (wave ? -6.3 : -5);
  const x1 = xMax ?? (wave ? 6.3 : 5);
  const parsed = parseFormula(expression);
  const ys: number[] = [];
  if (parsed.ok) {
    for (let k = 0; k <= 200; k++) {
      const y = parsed.evaluate(x0 + ((x1 - x0) * k) / 200);
      if (Number.isFinite(y) && Math.abs(y) <= 60) ys.push(y);
    }
  }
  let lo = ys.length > 0 ? Math.min(...ys) : -5;
  let hi = ys.length > 0 ? Math.max(...ys) : 5;
  lo = Math.min(lo, 0);
  hi = Math.max(hi, 0);
  if (hi - lo < 1) {
    lo -= 1;
    hi += 1;
  }
  const yStep = nice(hi - lo, 8);
  const xStep = nice(x1 - x0, 10);
  return { xMin: x0, xMax: x1, yMin: Math.floor(lo / yStep - 0.1) * yStep, yMax: Math.ceil(hi / yStep + 0.1) * yStep, xStep, yStep };
}

interface LayoutOptions {
  aspect: number;
  ortho: boolean;
  fov: number;
  halfW: number;
  drawStarts: number[];
  duration: number;
  /** There are people or things in the scene too: the drawings hang behind them. */
  mixed: boolean;
}

function params(g: BriefGenerator, start: number): Json {
  const timing = { start: r3(start), draw: 2.2 };
  switch (g.kind) {
    case "numberLine":
      return { from: g.from, to: g.to, ...(g.step ? { step: g.step } : {}), ...(g.marks ? { marks: g.marks } : {}), ...timing };
    case "graph": {
      const lim = graphLimits(g.expression, g.xMin, g.xMax);
      return { ...lim, expression: g.expression, ...timing, draw: 3 };
    }
    case "chart":
      return { kind: g.chart, values: g.values, labels: g.labels.length === g.values.length ? g.labels : g.values.map((_v, i) => g.labels[i] ?? `Item ${i + 1}`), ...(g.title ? { title: g.title } : {}), ...timing };
    case "diagram":
      return { kind: g.diagram, items: g.items, ...timing, draw: 2.6 };
    case "title":
      return { text: g.text, ...(g.subtitle ? { subtitle: g.subtitle } : {}), start: r3(start), draw: 1 };
    case "lowerThird":
      return { name: g.name, ...(g.subtitle ? { subtitle: g.subtitle } : {}), start: r3(start), draw: 0.6 };
  }
}

function layoutGenerators(list: readonly BriefGenerator[], o: LayoutOptions): { objects: Json[]; notes: string[] } {
  const notes: string[] = [];
  const objects: Json[] = [];
  // the page: what a camera 10 metres away sees (flat lessons) or a panel hung behind the actors
  const pageH = 2 * 10 * Math.tan((40 * Math.PI) / 360);
  const pageW = pageH * o.aspect;
  const titleGen = list.findIndex((g) => g.kind === "title");
  const panels = list.map((g, i) => ({ g, i })).filter(({ g }) => g.kind !== "title" && g.kind !== "lowerThird");
  const hasTitle = titleGen >= 0;
  const usableTop = pageH / 2 - (hasTitle && panels.length > 0 ? 1.9 : 0.4);
  const usableBottom = -pageH / 2 + 0.5;
  const cols = panels.length <= 1 ? 1 : o.aspect < 1 ? 1 : Math.min(3, Math.ceil(Math.sqrt(panels.length)));
  const rows = Math.max(1, Math.ceil(panels.length / cols));
  const gap = 0.4;
  const cellW = (pageW * 0.92 - gap * (cols - 1)) / cols;
  const cellH = (usableTop - usableBottom - gap * (rows - 1)) / rows;
  const idOf = (g: BriefGenerator, k: number): string => `${g.kind === "numberLine" ? "line" : g.kind === "lowerThird" ? "nametag" : g.kind}${k > 0 ? k + 1 : ""}`;
  const seen = new Map<string, number>();
  const nameFor = (g: BriefGenerator): string => {
    const k = seen.get(g.kind) ?? 0;
    seen.set(g.kind, k + 1);
    return idOf(g, k);
  };
  list.forEach((g, i) => {
    const start = o.drawStarts[i] ?? 0.4;
    const id = nameFor(g);
    const common = { id, type: "generator", generator: g.kind, params: params(g, start) };
    if (g.kind === "title") {
      const big = panels.length === 0;
      objects.push({ ...common, position: vec(0, big ? 0 : pageH / 2 - 0.95, o.mixed ? -6 : 0.05), size: [r3(pageW * 0.9), big ? 3 : 1.5, 1] });
    } else if (g.kind === "lowerThird") {
      objects.push({ ...common, position: vec(0, 0, 0.1), size: [r3(pageW), r3(pageH), 1] });
    } else {
      const k = panels.findIndex((p) => p.i === i);
      const col = k % cols;
      const row = Math.floor(k / cols);
      const x = (col - (cols - 1) / 2) * (cellW + gap);
      const y = usableTop - cellH / 2 - row * (cellH + gap);
      objects.push({ ...common, position: vec(x, y, o.mixed ? -6 : 0), size: [r3(cellW), r3(Math.max(1.5, cellH)), 1] });
    }
  });
  if (o.mixed) {
    // hang the page behind the actors, small enough to leave them room
    const scale = Math.min(1, (o.halfW * 1.8) / pageW);
    for (const obj of objects) {
      const s = obj.size as number[];
      obj.size = [r3(s[0] * scale), r3(s[1] * scale), 1];
      const p = obj.position as number[];
      obj.position = vec(p[0] * scale, 3.2 + p[1] * scale * 0.55, p[2]);
    }
    notes.push("The drawings hang behind the people and things in the scene.");
  }
  return { objects, notes };
}
