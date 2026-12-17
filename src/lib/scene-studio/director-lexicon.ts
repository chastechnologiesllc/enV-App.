/**
 * The words the local Director understands: what a noun turns into (an object type, a size, a colour), which words name a
 * look, a sky, the weather, a place, a colour or a number, and which verbs mean what. Plain data, so the parser
 * (director-parse.ts), the composer (director-compose.ts) and the training-data generator (director-data.ts) all agree, and so a
 * test can check every entry against the object registry.
 *
 * Nothing here is a neural network: it is the rule-based baseline the on-device model (director.ts, `DirectorModel`) has to beat.
 */
import type { EnvironmentPresetName } from "./constants.ts";
import type { LookDimensionName, LookPresetName } from "./constants.ts";
import type { Vec3 } from "./types.ts";
import { sceneStudioPromptNouns } from "./asset-catalog.ts";

// ---- nouns ----------------------------------------------------------------------------------------------------------

export type NounRole =
  /** Something that can move about and act: a person. */
  | "actor"
  /** A thing that stands in the scene (tree, house, rock...). */
  | "prop"
  /** A plain shape (ball, cube...). */
  | "shape"
  /** A surface of water. */
  | "water"
  /** A named animal or vehicle that has no model yet: a simple stand-in shape is drawn and a note says so. */
  | "standin";

export interface NounEntry {
  /** The singular name; it becomes the object's id ("girl", "tree1", "tree2"). */
  id: string;
  /** Singular words that name it, first one preferred. Plurals add "s" or "es" unless `plurals` is given. */
  words: readonly string[];
  plurals?: readonly string[];
  role: NounRole;
  /** The object type in the scene (see registry.ts). */
  type: string;
  params?: Readonly<Record<string, number | string>>;
  /** Default size [x, y, z] in metres for types that use `size`. */
  size?: Vec3;
  colour?: string;
  /** Characters: the person's height in metres. */
  height?: number;
  /** The physics material when the thing falls, rolls or floats. */
  material?: string;
  /** Catalogue search phrase for the real model that replaces a procedural stand-in. */
  assetQuery?: string;
  /** Plain-words note shown to the person when no catalogue model is available. */
  note?: string;
}

const standin = (id: string, words: readonly string[], size: Vec3, colour: string, kind: string, plurals?: readonly string[], assetQuery?: string): NounEntry => ({
  id,
  words,
  plurals,
  role: "standin",
  type: "capsule",
  size,
  colour,
  material: "default",
  ...(assetQuery ? { assetQuery } : {}),
  note: `There is no ${kind} model yet, so "${id}" is drawn as a simple stand-in shape. Add a model file and set it as the object's asset to replace it.`,
});

const CORE_NOUNS: readonly NounEntry[] = [
  // people
  { id: "girl", words: ["girl", "daughter", "lass"], role: "actor", type: "character", height: 1.3, colour: "#ec7ab0" },
  { id: "boy", words: ["boy", "son", "lad"], role: "actor", type: "character", height: 1.4, colour: "#3f7fd9" },
  { id: "child", words: ["child", "kid", "toddler", "baby", "infant"], plurals: ["children", "kids", "toddlers", "babies", "infants"], role: "actor", type: "character", height: 1.1, colour: "#f2c230" },
  { id: "woman", words: ["woman", "lady", "mother", "mum", "mom", "grandmother", "grandma"], plurals: ["women", "ladies", "mothers", "mums", "moms"], role: "actor", type: "character", height: 1.7, colour: "#8b5fbf" },
  { id: "man", words: ["man", "gentleman", "father", "dad", "grandfather", "grandpa"], plurals: ["men", "fathers", "dads"], role: "actor", type: "character", height: 1.8, colour: "#4f9d5d" },
  { id: "giant", words: ["giant", "titan", "ogre", "colossus"], plurals: ["giants", "titans", "ogres"], role: "actor", type: "character", height: 5.5, colour: "#8b6b4a" },
  { id: "teacher", words: ["teacher", "professor", "lecturer", "tutor"], role: "actor", type: "character", height: 1.75, colour: "#d64545" },
  { id: "person", words: ["person", "human", "hero", "guy", "someone", "character", "figure", "stick figure", "friend", "stranger", "traveller", "traveler", "runner", "worker", "student", "farmer", "doctor", "chef", "driver"], plurals: ["people", "heroes", "stick figures", "figures", "friends", "students", "workers", "strangers", "runners"], role: "actor", type: "character", height: 1.75, colour: "#f4b942" },
  // trees and plants
  { id: "tree", words: ["tree", "oak"], role: "prop", type: "tree", params: { variant: "oak", height: 5 } },
  { id: "pine", words: ["pine", "pine tree", "pinetree", "fir", "spruce", "christmas tree"], role: "prop", type: "tree", params: { variant: "pine", height: 6 } },
  { id: "palm", words: ["palm", "palm tree", "coconut tree"], role: "prop", type: "tree", params: { variant: "palm", height: 6 } },
  { id: "bush", words: ["bush", "shrub", "hedge"], plurals: ["bushes", "shrubs", "hedges"], role: "prop", type: "bush", size: [1.5, 1, 1.5] },
  // buildings and things in the street
  { id: "house", words: ["house", "home", "cottage", "building", "cabin", "hut", "shop", "school", "skyscraper", "castle"], role: "prop", type: "house", params: { floors: 2, roof: "gable" }, size: [6, 5, 6] },
  { id: "tower", words: ["tower"], role: "prop", type: "house", params: { floors: 8, roof: "flat" }, size: [3, 12, 3] },
  { id: "road", words: ["road", "highway", "lane", "path"], role: "prop", type: "road", params: { length: 60, width: 6, lanes: 2 } },
  { id: "lamp", words: ["streetlamp", "street lamp", "lamp post", "lamppost", "lamp", "streetlight", "street light"], role: "prop", type: "streetlamp", params: { height: 5 } },
  { id: "car", words: ["car", "taxi", "sedan"], role: "prop", type: "car", params: { body: "sedan" }, colour: "#d64545", material: "default" },
  { id: "truck", words: ["truck", "lorry", "van", "bus"], role: "prop", type: "car", params: { body: "truck" }, colour: "#3f7fd9", material: "default" },
  { id: "suv", words: ["suv", "jeep"], role: "prop", type: "car", params: { body: "suv" }, colour: "#4f9d5d", material: "default" },
  { id: "crate", words: ["crate", "wooden box", "wooden crate", "parcel", "package"], role: "prop", type: "crate", size: [1, 1, 1], material: "wood" },
  { id: "rock", words: ["rock", "stone", "boulder", "pebble"], role: "prop", type: "rock", size: [1.4, 1.1, 1.4], colour: "#8f959e", material: "stone" },
  { id: "pipe", words: ["pipe", "tunnel", "sewer", "drain"], role: "prop", type: "pipe", params: { radius: 1, length: 10, wall: 0.1 } },
  // plain shapes
  { id: "ball", words: ["ball", "football", "soccer ball", "basketball", "balloon", "marble", "sphere", "globe", "planet", "orb"], role: "shape", type: "sphere", size: [0.7, 0.7, 0.7], colour: "#d64545", material: "rubber" },
  { id: "cube", words: ["cube", "block", "brick", "box", "dice", "die"], plurals: ["cubes", "blocks", "bricks", "boxes", "dice"], role: "shape", type: "box", size: [1, 1, 1], colour: "#f2c230", material: "wood" },
  { id: "cylinder", words: ["cylinder", "barrel", "tin can", "drum", "log"], role: "shape", type: "cylinder", size: [0.8, 1.2, 0.8], colour: "#8a5a3c", material: "wood" },
  { id: "cone", words: ["cone", "traffic cone"], role: "shape", type: "cone", size: [0.8, 1, 0.8], colour: "#f08a24", material: "plastic" },
  { id: "ring", words: ["ring", "donut", "doughnut", "torus", "hoop", "tyre", "tire"], role: "shape", type: "torus", size: [1, 1, 1], colour: "#ec7ab0", material: "rubber" },
  { id: "capsule", words: ["capsule", "pill"], role: "shape", type: "capsule", size: [0.6, 1.2, 0.6], colour: "#2a9d9d", material: "plastic" },
  // water
  { id: "water", words: ["water", "sea", "ocean", "lake", "pool", "river", "flood", "pond", "puddle"], role: "water", type: "water", params: { waveHeight: 0.15, waveSpeed: 1, flow: 0 }, size: [24, 1, 24], colour: "#2d5d7a" },
  // animals (no models yet)
  standin("dog", ["dog", "puppy", "hound", "pug"], [0.5, 0.9, 0.5], "#8a5a3c", "dog", ["dogs", "puppies", "hounds"], "pug"),
  standin("cat", ["cat", "kitten"], [0.4, 0.7, 0.4], "#f08a24", "cat", ["cats", "kittens"]),
  standin("horse", ["horse", "pony"], [0.8, 1.8, 0.8], "#8a5a3c", "horse", undefined, "horse"),
  standin("bird", ["bird", "duck", "chicken", "hen", "parrot", "owl"], [0.3, 0.5, 0.3], "#3f7fd9", "bird"),
  standin("rabbit", ["rabbit", "bunny", "hare"], [0.3, 0.6, 0.3], "#d4d4cc", "rabbit", ["rabbits", "bunnies", "hares"]),
  standin("bear", ["bear"], [0.9, 1.5, 0.9], "#6b4a30", "bear"),
  standin("fish", ["fish"], [0.3, 0.6, 0.3], "#f08a24", "fish", ["fish", "fishes"]),
  standin("cow", ["cow", "bull"], [0.8, 1.4, 0.8], "#d4d4cc", "cow", ["cows", "bulls"], "cow"),
  standin("sheep", ["sheep"], [0.8, 1.2, 0.8], "#d4d4cc", "sheep", ["sheep"], "sheep"),
  standin("pig", ["pig"], [0.8, 1, 1.1], "#d98a9a", "pig", ["pigs"], "pig"),
  standin("goat", ["goat"], [0.7, 1.2, 0.7], "#a8a090", "goat", ["goats"]),
  standin("monster", ["monster", "dragon", "robot", "alien", "ghost"], [1, 2, 1], "#8b5fbf", "creature"),
  // vehicles and things with no model
  { ...standin("boat", ["boat", "ship", "canoe", "yacht"], [1.2, 0.8, 3], "#d64545", "boat"), type: "box", material: "wood" },
  standin("bike", ["bike", "bicycle", "scooter", "motorbike"], [0.5, 1.1, 1.6], "#3f7fd9", "bicycle"),
  { ...standin("plane", ["aeroplane", "airplane", "jet", "helicopter", "rocket"], [2, 1, 4], "#b8bec6", "aircraft"), type: "box" },
];


/** Words that need no noun entry but must never be read as a name or a noun by accident. */

/** Words that need no noun entry but must never be read as a name or a noun by accident. */
export const IGNORED_WORDS: ReadonlySet<string> = new Set(["the", "a", "an", "of", "in", "on", "at", "to", "with", "and", "then", "while", "as", "by", "from", "for", "is", "are", "was", "its", "it", "his", "her", "their", "that", "this", "these", "those", "who", "which"]);

// ---- looks, skies, weather, places ------------------------------------------------------------------------------------------

/** Words and phrases that name a look. Longer phrases are matched first. */
export const LOOK_WORDS: Readonly<Record<LookPresetName, readonly string[]>> = {
  pencil: [
    "pencil", "pencil sketch", "pencil drawing", "pencil art", "colored pencil", "colour pencil",
    "sketch", "sketchy", "sketched", "rough sketch", "hand-drawn", "hand drawn", "hand drawn animation",
    "graphite", "charcoal", "crayon", "pastel drawing", "chalk drawing", "drawn by hand", "doodle", "storyboard",
  ],
  ink: [
    "ink", "inked", "ink drawing", "ink art", "pen and ink", "pen-and-ink", "black ink",
    "black-and-white", "black and white", "monochrome", "comic", "comic book", "manga",
    "woodcut", "noir", "lino", "linocut", "etching", "engraving", "stipple", "stippled",
    "crosshatch", "cross-hatching", "cross hatching", "stark black outlines",
  ],
  cartoon: [
    "cartoon", "cartoony", "cartoons", "funny", "toon", "toony", "animated cartoon",
    "silly", "comedy", "kids' show", "kids show", "anime", "anime style", "chibi",
    "cel shaded", "cel-shaded", "toon shaded",
  ],
  flat: [
    "flat", "flat illustration", "flat art", "flat design", "illustration", "illustrated",
    "infographic", "explainer", "lesson", "tutorial", "slide", "slides", "whiteboard lesson",
    "vector", "vector art", "minimalist illustration", "geometric illustration",
  ],
  line: [
    "line drawing", "line art", "outline", "outlines", "outline drawing", "stick figure",
    "stick figures", "wireframe", "blueprint", "technical drawing", "technical illustration",
    "contour drawing", "contour lines",
  ],
  realistic: [
    "realistic", "photorealistic", "photo-realistic", "photographic", "cinematic",
    "film", "movie", "lifelike", "life-like", "real life", "documentary", "naturalistic",
  ],
};

/** Dimensional words describe the scene's spatial structure, never its art treatment. */
export const DIMENSION_WORDS: Readonly<Record<LookDimensionName, readonly string[]>> = {
  "1d": [
    "1d", "1-d", "one dimensional", "one-dimensional", "1 dimensional", "1-dimensional",
    "one dimension", "1 dimension", "single dimension", "single-axis", "single axis",
    "one-axis", "one axis", "along one axis", "line-based scene", "line based scene",
  ],
  "2d": [
    "2d", "2-d", "two dimensional", "two-dimensional", "2 dimensional", "2-dimensional",
    "two dimensions", "2 dimensions", "flat canvas", "flat-canvas", "flat plane", "flat-plane", "on a flat plane", "orthographic view",
    "without perspective", "no perspective",
  ],
  "3d": [
    "3d", "3-d", "three dimensional", "three-dimensional", "3 dimensional", "3-dimensional",
    "three dimensions", "3 dimensions", "volumetric", "spatial scene", "perspective scene",
    "with depth and volume", "full 3d",
    // "a girl, 3d human" names the form, not a second person
    "3d human", "3-d human", "3d human model", "3d model", "3d humanoid",
  ],
};

/** Words for a time of day or sky. */
export const SKY_WORDS: Readonly<Record<Exclude<EnvironmentPresetName, "none" | "studio">, readonly string[]>> = {
  day: ["day", "daytime", "sunny", "sunshine", "morning", "noon", "afternoon", "bright", "summer", "clear sky", "blue sky"],
  sunset: ["sunset", "sunrise", "dawn", "dusk", "evening", "golden hour", "twilight", "sundown"],
  night: ["night", "nighttime", "midnight", "moonlit", "moonlight", "dark night", "dark sky", "dark scene", "dark setting", "darkness", "dark outside", "starry", "stars", "after dark"],
  overcast: ["overcast", "cloudy", "grey sky", "gray sky", "gloomy", "dull", "grey day", "gray day"],
};

export type WeatherName = "rain" | "snow" | "fog" | "smoke" | "fire" | "sparks" | "dust";

export const WEATHER_WORDS: Readonly<Record<WeatherName, readonly string[]>> = {
  rain: ["rain", "raining", "rainy", "rainstorm", "storm", "stormy", "drizzle", "downpour", "shower", "thunderstorm"],
  snow: ["snow", "snowing", "snowy", "snowfall", "blizzard", "winter", "snowstorm"],
  fog: ["fog", "foggy", "mist", "misty", "haze", "hazy", "smog"],
  smoke: ["smoke", "smoky", "chimney"],
  fire: ["fire", "campfire", "bonfire", "burning", "flames", "flame", "blaze", "on fire", "torch"],
  sparks: ["sparks", "sparkle", "sparkling", "fireworks", "firework", "embers"],
  dust: ["dust", "dusty", "sandstorm", "dust cloud"],
};

export type GroundName = "grass" | "sand" | "snow" | "road" | "none" | "water" | "paper";

export interface PlaceEntry {
  words: readonly string[];
  ground: GroundName;
  /** What the place is dressed with: [noun id, how many]. */
  dressing: readonly (readonly [string, number])[];
}

export const PLACES: readonly PlaceEntry[] = [
  { words: ["park", "garden", "meadow", "field", "countryside", "farm", "playground", "orchard", "lawn"], ground: "grass", dressing: [["tree", 4], ["bush", 3]] },
  { words: ["forest", "woods", "jungle", "woodland"], ground: "grass", dressing: [["tree", 7], ["pine", 3], ["bush", 3], ["rock", 2]] },
  { words: ["street", "city", "town", "village", "neighbourhood", "neighborhood", "downtown", "suburb"], ground: "road", dressing: [["house", 4], ["lamp", 2]] },
  { words: ["beach", "shore", "seaside", "coast", "island"], ground: "sand", dressing: [["palm", 3], ["rock", 2]] },
  { words: ["desert", "dunes", "canyon"], ground: "sand", dressing: [["rock", 4]] },
  { words: ["mountain", "mountains", "hill", "hills", "cliff", "valley"], ground: "grass", dressing: [["rock", 5], ["pine", 4]] },
  { words: ["arctic", "tundra", "north pole", "igloo", "ice"], ground: "snow", dressing: [["rock", 3], ["pine", 3]] },
  { words: ["space", "void", "nowhere"], ground: "none", dressing: [] },
];

// ---- colours, sizes, numbers --------------------------------------------------------------------------------------------------------

export const COLOURS: Readonly<Record<string, string>> = {
  red: "#d64545", crimson: "#b8213a", scarlet: "#d64545", orange: "#f08a24", yellow: "#f2c230", gold: "#d4a72c", golden: "#d4a72c", green: "#4f9d5d", lime: "#8cc152", blue: "#3f7fd9", navy: "#25408f", cyan: "#34b6c9", teal: "#2a9d9d",
  purple: "#8b5fbf", violet: "#8b5fbf", pink: "#ec7ab0", magenta: "#c2409a", brown: "#8a5a3c", black: "#1f1f24", white: "#f4f4f0", grey: "#8f959e", gray: "#8f959e", silver: "#b8bec6", beige: "#d9c7a3",
};

/** Size words and how much they scale a default size. */
export const SIZE_WORDS: Readonly<Record<string, number>> = { tiny: 0.5, small: 0.7, little: 0.7, mini: 0.6, short: 0.85, big: 1.5, large: 1.5, huge: 2.2, giant: 2.6, gigantic: 3.2, enormous: 2.6, colossal: 4, towering: 1.7, tall: 1.4 };

export const NUMBER_WORDS: Readonly<Record<string, number>> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, couple: 2, pair: 2, few: 3, several: 4, some: 3, many: 6, dozen: 12, lots: 8, bunch: 6, group: 4, row: 4, stack: 3, pile: 4, line: 4,
};

/** A hard limit on how many of one thing the Director makes (keeps scenes light and inside the format's limits). */
export const MAX_COUNT = 12;

// ---- verbs ----------------------------------------------------------------------------------------------------------------------------------

export type Behaviour =
  | "stand" | "walk" | "run" | "chase" | "follow" | "wave" | "talk" | "swim" | "sit"
  | "fall" | "bounce" | "roll" | "float" | "jump" | "stack" | "slide" | "spin" | "grow" | "appear" | "throw";

export interface VerbEntry {
  behaviour: Behaviour;
  /** Base forms ("chase"); the parser also accepts chases, chased, chasing (see `verbForms`). */
  bases: readonly string[];
  /** Forms that are not made by adding an ending ("ran", "fell"). */
  irregular?: readonly string[];
  /** The behaviour needs a second thing it is aimed at (chase WHO). */
  relational?: boolean;
}

export const VERBS: readonly VerbEntry[] = [
  { behaviour: "chase", bases: ["chase", "pursue", "hunt"], relational: true },
  { behaviour: "follow", bases: ["follow", "trail", "shadow"], relational: true },
  { behaviour: "run", bases: ["run", "sprint", "race", "dash", "rush", "jog", "flee", "escape", "hurry"], irregular: ["ran", "fled"] },
  { behaviour: "walk", bases: ["walk", "stroll", "wander", "march", "hike", "stride", "cross", "go", "travel", "commute"], irregular: ["went"] },
  { behaviour: "wave", bases: ["wave", "greet", "salute"] },
  { behaviour: "talk", bases: ["talk", "speak", "say", "tell", "explain", "ask", "shout", "whisper", "announce", "narrate", "chat", "discuss", "yell", "sing"], irregular: ["spoke", "said", "told", "sang"] },
  { behaviour: "swim", bases: ["swim", "paddle"], irregular: ["swam"] },
  { behaviour: "sit", bases: ["sit", "rest"], irregular: ["sat"] },
  { behaviour: "float", bases: ["float", "bob", "drift", "sink"], irregular: ["sank"] },
  { behaviour: "bounce", bases: ["bounce", "rebound"] },
  { behaviour: "jump", bases: ["jump", "hop", "leap", "skip", "spring"], irregular: ["sprang", "leapt"] },
  { behaviour: "roll", bases: ["roll"] },
  { behaviour: "fall", bases: ["fall", "drop", "plummet", "crash", "land", "smash", "collapse", "topple", "tumble"], irregular: ["fell", "fallen"] },
  { behaviour: "stack", bases: ["stack", "pile"] },
  { behaviour: "slide", bases: ["slide", "slip", "glide", "skate"], irregular: ["slid"] },
  { behaviour: "spin", bases: ["spin", "rotate", "twirl", "turn"], irregular: ["spun"] },
  { behaviour: "grow", bases: ["grow", "expand", "inflate"], irregular: ["grew"] },
  { behaviour: "appear", bases: ["appear", "emerge", "arrive", "enter"] },
  { behaviour: "throw", bases: ["kick", "throw", "toss", "hit", "push", "shoot", "launch", "fling", "pitch"], irregular: ["threw", "thrown"], relational: true },
  { behaviour: "stand", bases: ["stand", "wait", "stay", "look", "watch"], irregular: ["stood"] },
];

/** Every written form of a verb: base, third person, past, "-ing", with the usual spelling changes (race → racing, run → running, drop → dropped). */
export function verbForms(entry: VerbEntry): string[] {
  const out = new Set<string>(entry.irregular ?? []);
  for (const base of entry.bases) {
    out.add(base);
    out.add(/(s|x|z|ch|sh|o)$/.test(base) ? `${base}es` : /[^aeiou]y$/.test(base) ? `${base.slice(0, -1)}ies` : `${base}s`);
    const stem = base.endsWith("e") ? base.slice(0, -1) : base;
    out.add(`${stem}ing`);
    out.add(base.endsWith("e") ? `${base}d` : /[^aeiou]y$/.test(base) ? `${base.slice(0, -1)}ied` : `${base}ed`);
    // a short word ending in one vowel and one consonant doubles it: run → running, drop → dropped
    if (/[^aeiou][aeiou][^aeiouwxy]$/.test(base) && base.length <= 4) {
      out.add(`${base}${base[base.length - 1]}ing`);
      out.add(`${base}${base[base.length - 1]}ed`);
    }
  }
  return [...out];
}

/** A lookup from a written verb form to its behaviour. When two verbs share a form the earlier entry wins. */
export function verbIndex(): Map<string, VerbEntry> {
  const map = new Map<string, VerbEntry>();
  for (const entry of VERBS) for (const form of verbForms(entry)) if (!map.has(form)) map.set(form, entry);
  return map;
}

// ---- formats, camera ----------------------------------------------------------------------------------------------------------------------

export type FormatName = "vertical" | "landscape" | "square";

export const FORMAT_WORDS: Readonly<Record<FormatName, readonly string[]>> = {
  vertical: ["vertical", "portrait", "tiktok", "reel", "reels", "shorts", "9:16", "phone video", "instagram story"],
  landscape: ["landscape", "widescreen", "wide screen", "youtube", "16:9", "horizontal", "cinema", "tv", "television"],
  square: ["square", "1:1", "instagram post"],
};

export const FORMAT_SIZES: Readonly<Record<FormatName, { width: number; height: number }>> = {
  vertical: { width: 1080, height: 1920 },
  landscape: { width: 1280, height: 720 },
  square: { width: 1080, height: 1080 },
};

export type CameraName = "auto" | "wide" | "closeUp" | "pushIn" | "aerial" | "track";

export const CAMERA_WORDS: Readonly<Record<Exclude<CameraName, "auto">, readonly string[]>> = {
  closeUp: ["close-up", "close up", "closeup", "up close", "closer"],
  wide: ["wide shot", "wide angle", "wide-angle", "establishing shot", "far away", "from far"],
  pushIn: ["zoom in", "zooms in", "push in", "pushes in", "dolly in", "moves closer", "slowly closer", "dramatic zoom"],
  aerial: ["aerial", "from above", "bird's eye", "birds eye", "overhead", "top-down", "top down", "drone"],
  track: ["follow shot", "tracking shot", "follows", "camera follows", "tracks", "follow cam"],
};

// ---- generator phrases ------------------------------------------------------------------------------------------------------------------

export const CHART_WORDS: Readonly<Record<"bar" | "line" | "pie" | "scatter", readonly string[]>> = {
  bar: ["bar chart", "bar graph", "bars", "histogram"],
  line: ["line chart", "line graph", "trend"],
  pie: ["pie chart", "pie", "donut chart", "share of"],
  scatter: ["scatter plot", "scatter chart", "scatter graph", "scatterplot"],
};

/** Every plural a noun entry answers to. */
export function pluralsOf(entry: NounEntry): readonly string[] {
  if (entry.plurals) return entry.plurals;
  return entry.words.map((w) => (/(s|x|z|ch|sh)$/.test(w) ? `${w}es` : /[^aeiou]y$/.test(w) ? `${w.slice(0, -1)}ies` : `${w}s`));
}

/** A lookup from a written word or phrase to its noun entry and whether it was plural. Longest phrases are tried first by the parser. */
export function nounIndex(): { map: Map<string, { entry: NounEntry; plural: boolean }>; phrases: string[] } {
  const map = new Map<string, { entry: NounEntry; plural: boolean }>();
  for (const entry of NOUNS) {
    for (const w of entry.words) if (!map.has(w)) map.set(w, { entry, plural: false });
    for (const w of pluralsOf(entry)) if (!map.has(w)) map.set(w, { entry, plural: true });
  }
  const phrases = [...map.keys()].sort((a, b) => b.length - a.length || (a < b ? -1 : 1));
  return { map, phrases };
}

// Catalogue vocabulary is deliberately added only after the full Director lexicon exists. This prevents
// model tags such as "blue", "stand", "flat" or "park" from stealing colour, action, style and place words.
// It is generated from the complete indexed GLB catalogue; only vocabulary collisions are filtered, never model records.
// The prebuilt report also prints exact hand-written mismatches so any remaining prompt gap can be fixed from evidence.
const CATALOGUE_ANIMAL_NOUNS = new Set(["llama", "zebra"]);
const CORE_NOUN_WORDS = new Set(CORE_NOUNS.flatMap((entry) => [...entry.words, ...pluralsOf(entry)].map((word) => word.toLowerCase())));
const CATALOGUE_RESERVED_WORDS = new Set<string>([
  ...CORE_NOUN_WORDS,
  ...IGNORED_WORDS,
  ...Object.keys(COLOURS),
  ...Object.keys(SIZE_WORDS),
  ...Object.keys(NUMBER_WORDS),
  ...Object.values(LOOK_WORDS).flat(),
  ...Object.values(DIMENSION_WORDS).flat(),
  ...Object.values(SKY_WORDS).flat(),
  ...Object.values(WEATHER_WORDS).flat(),
  ...Object.values(FORMAT_WORDS).flat(),
  ...Object.values(CAMERA_WORDS).flat(),
  ...PLACES.flatMap((place) => [...place.words]),
  ...VERBS.flatMap((verb) => verbForms(verb)),
]);
export const NOUNS: readonly NounEntry[] = [
  ...CORE_NOUNS,
  ...sceneStudioPromptNouns(CATALOGUE_RESERVED_WORDS).map((entry): NounEntry => ({
    id: entry.id,
    words: entry.words,
    role: CATALOGUE_ANIMAL_NOUNS.has(entry.assetQuery) ? "standin" : "prop",
    type: "asset",
    params: { fitHeight: 1.5 },
    assetQuery: entry.assetQuery,
    ...(CATALOGUE_ANIMAL_NOUNS.has(entry.assetQuery) ? { note: `The catalogue model for "${entry.id}" is used when available; if it cannot be loaded, the scene falls back to a simple stand-in shape.` } : {}),
  })),
];
