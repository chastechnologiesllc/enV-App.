import { GENERATOR_NAMES } from "./constants.ts";
import type { LookDimensionName } from "./constants.ts";
import { planPhysics } from "./physics-plan.ts";
import { LSYSTEM_PRESET_NAMES } from "./generator-lsystem.ts";
import { FIGURE_CLIPS, FIGURE_DRESS, FIGURE_FACING, FIGURE_HAIR, FIGURE_MOUTHS, FIGURE_STYLES, FIGURE_VIEWS } from "./generator-figure.ts";
import { PATTERNS } from "./generator-pattern.ts";
import { SHAPE_NAMES } from "./body-look.ts";
import { GROUND_SURFACES } from "./ground-surface.ts";
import { KIT_DESCRIPTIONS, KIT_NAMES } from "./scenery-names.ts";
import { TUNE_KEYS, TUNE_MAX, TUNE_MIN } from "./body-tune.ts";
import type { TuneKey } from "./body-tune.ts";
import { SOLID_SHAPES } from "./generator-solid.ts";
import type { ParamList, ParamValue, Scene, SceneIssue } from "./types.ts";

/**
 * Builder registry — the single source of truth for which `type` values a scene may use.
 * The chatbot prompt, the validator warnings, the preview and the export all read from here, and
 * Kotlin/Swift mirror the type names. Adding a builder means adding one entry; nothing else lists types.
 */
export type ParamSpec =
  | { name: string; kind: "number"; min: number; max: number; default: number; description: string }
  | { name: string; kind: "boolean"; default: boolean; description: string }
  | { name: string; kind: "choice"; choices: readonly string[]; default: string; description: string }
  | { name: string; kind: "color"; default: string; description: string }
  /** v1.1, for generators: a short piece of text (a title, a formula). */
  | { name: string; kind: "text"; maxLength: number; default: string; description: string }
  /** v1.1, for generators: a flat list of numbers (a data series) or of text and numbers (labels). */
  | { name: string; kind: "list"; item: "number" | "text"; maxItems: number; default: ParamList; description: string };

export type BuilderCategory = "shape" | "prop" | "character" | "effect" | "environment" | "text" | "helper" | "generator";

export interface BuilderSpec {
  type: string;
  category: BuilderCategory;
  description: string;
  /** Top-level object fields this builder reads, besides id/type/position/rotation/scale. */
  uses: readonly ("size" | "color" | "material" | "asset" | "text" | "style" | "clip" | "generator")[];
  params: readonly ParamSpec[];
  /** Animation clip names the builder understands without any file. */
  clips?: readonly string[];
}

const n = (name: string, min: number, max: number, def: number, description: string): ParamSpec => ({ name, kind: "number", min, max, default: def, description });
const choice = (name: string, choices: readonly string[], def: string, description: string): ParamSpec => ({ name, kind: "choice", choices, default: def, description });
const flag = (name: string, def: boolean, description: string): ParamSpec => ({ name, kind: "boolean", default: def, description });
const colour = (name: string, def: string, description: string): ParamSpec => ({ name, kind: "color", default: def, description });
const text = (name: string, maxLength: number, def: string, description: string): ParamSpec => ({ name, kind: "text", maxLength, default: def, description });
const list = (name: string, item: "number" | "text", maxItems: number, def: ParamList, description: string): ParamSpec => ({ name, kind: "list", item, maxItems, default: def, description });

/** What each adjustable part of a rigged person is called in the scene file and the prompt docs. Every one is a multiplier: 1 = as the build and age make it. */
const TUNE_DESCRIPTIONS: Readonly<Record<TuneKey, string>> = {
  legLength: "Length of the thighs and shins: 1.3 gives long legs, 0.8 short ones",
  torsoLength: "Length of the trunk from hips to neck",
  armLength: "Length of the upper arms and forearms",
  neckLength: "Length of the neck",
  headSize: "Size of the head on top of the age's own head size",
  shoulderWidth: "How far apart the shoulders are",
  chest: "Width and depth of the chest: 1.3 is a big chest, 0.8 a narrow one",
  waist: "Width and depth of the waist",
  hips: "Width and depth of the hips",
  armGirth: "Thickness of the arms",
  legGirth: "Thickness of the legs",
  handSize: "Size of the hands",
  footSize: "Size of the feet",
};
const tuneParams = (): ParamSpec[] => TUNE_KEYS.map((key) => n(key, TUNE_MIN, TUNE_MAX, 1, `Rigged person: ${TUNE_DESCRIPTIONS[key]}. A multiplier, 1 = unchanged; the skin, skeleton, poses and physics all follow it`));

/** Procedural clips the built-in (code-built) character plays. Rigged GLB characters bring their own. */
export const BUILT_IN_CLIPS = ["Idle", "Walk", "Run", "Wave", "Talk", "Swim", "Fall", "Sit"] as const;

const shape = (type: string, description: string): BuilderSpec => ({ type, category: "shape", description, uses: ["size", "color", "material"], params: [] });
const emitter = (type: string, description: string, extra: ParamSpec[] = []): BuilderSpec => ({
  type,
  category: "effect",
  description,
  uses: ["color"],
  params: [n("intensity", 0, 1, 0.5, "How much is emitted, 0 to 1"), n("area", 0.5, 100, 10, "Width of the emitting area in metres"), ...extra],
});

export const BUILDERS: readonly BuilderSpec[] = [
  shape("box", "A box. size is [width, height, depth] in metres."),
  shape("sphere", "A sphere. size is the diameter on each axis."),
  shape("cylinder", "A cylinder standing along Y. size is [diameter, height, diameter]."),
  shape("cone", "A cone pointing up. size is [diameter, height, diameter]."),
  shape("capsule", "A pill shape standing along Y."),
  {
    type: "plane",
    category: "shape",
    description: "A flat sheet that faces forward (+Z) like a wall. Rotate [-90, 0, 0] to lay it down as a floor that faces up. size is [width, height, 1]. As a floor it can have a surface (grass, sand, snow, dirt, rock) and gentle hills.",
    uses: ["size", "color", "material"],
    params: [
      choice("surface", GROUND_SURFACES, "flat", "What the floor looks like up close: flat (plain colour), grass, sand, snow, dirt or rock. The colour stays the colour; the surface adds the detail"),
      n("relief", 0, 30, 0, "Height of gentle hills in metres, rising from 14 m out from the middle (the stage stays flat). 0 is a flat floor. Only for a floor laid with rotation [-90, 0, 0]"),
      n("seed", 0, 999999, 1, "Which hills and which patches of colour (any number; the same number always gives the same ground)"),
    ],
  },
  { type: "torus", category: "shape", description: "A ring (donut shape).", uses: ["size", "color", "material"], params: [n("tube", 0.02, 1, 0.2, "Thickness of the ring as a fraction of its size")] },
  {
    type: "pipe",
    category: "shape",
    description: "A hollow tube you can look into (drain pipe, tunnel, sewer). Lies along the Z axis.",
    uses: ["color", "material"],
    params: [n("radius", 0.1, 20, 1, "Inner radius in metres"), n("length", 0.5, 200, 10, "Length in metres"), n("wall", 0.01, 2, 0.1, "Wall thickness in metres")],
  },
  {
    type: "scatter",
    category: "environment",
    description: `Many copies of one kind of scenery from the asset library, spread naturally round the scene: trees, bushes, rocks, grass, cacti, clouds and village props. kit is one of: ${KIT_NAMES.map((k) => `${k} (${KIT_DESCRIPTIONS[k]})`).join("; ")}. Each is scaled to its real-world size (a pine is 9 to 16 m tall, a rock half a metre). The area from 0 to innerRadius metres out from position is kept clear for the stage.`,
    uses: [],
    params: [
      choice("kit", KIT_NAMES, "oak", "Which kind of scenery"),
      n("count", 1, 200, 20, "How many (fewer if the area is full, and fewer on a slow device)"),
      n("innerRadius", 0, 500, 8, "Nothing closer than this many metres to the middle"),
      n("outerRadius", 1, 600, 60, "Nothing farther than this many metres from the middle"),
      n("arc", 10, 360, 360, "How much of a circle to fill, in degrees: 360 all round, 180 a half circle behind the stage"),
      n("seed", 0, 999999, 1, "Which layout (any number; the same number always gives the same layout)"),
      n("sizeScale", 0.2, 6, 1, "Makes every one bigger (2) or smaller (0.5) than its real-world size"),
      n("nearBias", 0, 1, 0.2, "0 spreads them evenly, 1 crowds them toward the stage"),
      n("relief", 0, 30, 0, "The hills' height of the floor they stand on (the floor's own relief value), so they stand on the ground"),
      n("terrainSeed", 0, 999999, 1, "The floor's own seed value, so they stand on the ground"),
      n("zMin", -1000, 1000, -1000, "Nothing farther back than this (z, in metres from position): keeps a layout to a strip of land"),
      n("zMax", -1000, 1000, 1000, "Nothing farther forward than this (z, in metres from position)"),
      list("avoid", "number", 90, [], "Spots to keep clear, three numbers each: x, z and radius in metres from position (the director lists the houses and props here)"),
    ],
  },
  { type: "tree", category: "prop", description: "A tree built from simple shapes, or a library model when asset is set.", uses: ["asset", "color"], params: [choice("variant", ["oak", "pine", "palm"], "oak", "Tree kind"), n("height", 1, 30, 5, "Height in metres")] },
  { type: "bush", category: "prop", description: "A rounded bush.", uses: ["size", "color"], params: [] },
  { type: "rock", category: "prop", description: "A rough rock.", uses: ["size", "color"], params: [n("roughness", 0, 1, 0.5, "How jagged the rock is")] },
  { type: "house", category: "prop", description: "A simple house or building block.", uses: ["size", "color"], params: [n("floors", 1, 10, 1, "Number of floors"), choice("roof", ["flat", "gable"], "gable", "Roof shape")] },
  { type: "road", category: "prop", description: "A road lying along Z with lane markings.", uses: ["color"], params: [n("length", 1, 500, 50, "Length in metres"), n("width", 1, 30, 6, "Width in metres"), n("lanes", 0, 6, 2, "Number of lanes")] },
  { type: "streetlamp", category: "prop", description: "A street lamp that casts warm light.", uses: ["color"], params: [n("height", 2, 12, 5, "Pole height in metres"), n("lightIntensity", 0, 10, 2, "Brightness of the light it casts")] },
  { type: "car", category: "prop", description: "A simple car.", uses: ["color"], params: [choice("body", ["sedan", "suv", "truck"], "sedan", "Car body")] },
  { type: "crate", category: "prop", description: "A wooden crate.", uses: ["size"], params: [] },
  {
    type: "character",
    category: "character",
    description: "A person from the character kit, standing in the 3D world, with an explicit, validated appearance recipe. With a compatible uploaded rigged model (the only 3D human), verified material slots can receive the requested colours.",
    uses: ["asset", "style", "color", "clip"],
    params: [
      n("height", 0.5, 40, 1.75, "Height in metres (a giant is 4 or more)"),
      colour("skin", "#e0b48f", "Explicit skin colour when appearanceKeys includes skin"),
      choice("hair", FIGURE_HAIR, "short", "Hair silhouette for the character-kit person"),
      colour("hairColor", "#2b2118", "Explicit hair colour when appearanceKeys includes hairColor"),
      colour("shirt", "#f4b942", "Explicit shirt colour when appearanceKeys includes shirt"),
      colour("pants", "#2f3b52", "Explicit trouser colour when appearanceKeys includes pants"),
      choice("age", ["auto", "toddler", "child", "teen", "adult", "elder"], "auto", "Age: sets the head size, how slim the body is and the grey of an elder's hair. auto follows the height"),
      choice("sex", ["auto", "female", "male"], "auto", "female or male (a boy or man is male). auto is male only with a beard"),
      choice("facing", ["auto", "front", "back", "left", "right"], "auto", "Which way the person looks on screen. auto faces the way they walk, otherwise the camera"),
      choice("build", ["auto", "slim", "average", "strong"], "auto", "Body build of a rigged person. auto is slim for a child or teen and average for an adult"),
      choice("top", ["auto", "tshirt", "longsleeve", "tank", "none"], "auto", "What a rigged person wears on the upper body (the colour is shirt). auto is a t-shirt"),
      choice("bottom", ["auto", "trousers", "shorts", "skirt", "gown", "none"], "auto", "What a rigged person wears on the legs (the colour is pants): trousers, shorts, a knee-length skirt or a floor-length gown. auto is shorts for a boy and trousers otherwise"),
      choice("shape", ["auto", ...SHAPE_NAMES], "auto", "A named body shape on top of age and build: athletic, bodybuilder, heavyset, stocky, lanky, hourglass, pear or bighead. The single adjustments below are multiplied on top of it"),
      choice("footwear", ["auto", "shoes", "barefoot"], "auto", "Shoes or bare feet for a rigged person. auto is shoes"),
      colour("shoes", "#2b2f36", "Shoe colour of a rigged person"),
      flag("beard", false, "A beard on a rigged male person"),
      ...tuneParams(),
      list("appearanceKeys", "text", 5, [], "Only these appearance traits were explicitly described by the user"),
    ],
    clips: [...BUILT_IN_CLIPS, "Jump", "Cheer", "Point", "Flex", "Think", "Laugh", "Shrug", "Crouch", "Hips", "Dance"],
  },
  { type: "asset", category: "character", description: "Any model from the library or an uploaded .glb file. Needs the asset field.", uses: ["asset", "clip"], params: [n("fitHeight", 0, 100, 0, "If above 0, scale the model to this height in metres")] },
  { type: "water", category: "environment", description: "A moving water surface for floods, seas and pools. Its size is [width, anything, depth] in metres (default 20 by 20); the middle number is ignored.", uses: ["size", "color", "material"], params: [n("waveHeight", 0, 2, 0.1, "Height of the waves in metres"), n("waveSpeed", 0, 5, 1, "How fast the waves move"), n("flow", 0, 5, 0, "Sideways current speed")] },
  emitter("rain", "Falling rain. position is the centre of the top of the rain.", [n("height", 1, 50, 10, "How far the rain falls in metres")]),
  emitter("snow", "Falling snow.", [n("height", 1, 50, 10, "How far the snow falls in metres")]),
  emitter("smoke", "Rising smoke.", [n("height", 0.5, 30, 5, "How high the smoke rises in metres")]),
  emitter("fire", "A flickering fire.", [n("height", 0.2, 10, 1.5, "Flame height in metres")]),
  emitter("sparks", "Flying sparks."),
  emitter("dust", "Floating dust specks."),
  emitter("splash", "Water splashing up from the surface.", [n("height", 0.1, 5, 1, "Splash height in metres")]),
  {
    type: "text",
    category: "text",
    description: "Text standing in the 3D world. For titles on screen use a 2D layer instead.",
    uses: ["text", "color"],
    params: [n("depth", 0, 1, 0.1, "Extrusion depth in metres"), choice("font", ["sans", "serif", "display", "mono"], "sans", "Typeface"), n("height", 0.1, 20, 1, "Letter height in metres")],
  },
  { type: "billboard", category: "text", description: "An image on a flat sheet that always faces the camera.", uses: ["asset", "size"], params: [] },
  { type: "group", category: "helper", description: "An empty point used to move several objects together (set it as their parent).", uses: [], params: [] },
  {
    type: "generator",
    category: "generator",
    description: "Content that built-in code draws: number lines, graphs, charts, titles, diagrams, plans. Set \"generator\" to one of the generator names; its settings go in params. Never write code: only the listed generators exist.",
    uses: ["generator", "color", "size"],
    params: [],
  },
];

/**
 * Generators: one entry per recipe, the same way builders are listed. `ready` is false until the recipe is drawn
 * (a scene naming it then shows a placeholder and a note, never an error). Each generator is a pure function of its
 * settings, time and the scene seed, so it scrubs exactly and exports identically.
 */
export interface GeneratorSpec {
  name: (typeof GENERATOR_NAMES)[number];
  /** Dimensions it can be drawn in (the plan's table). */
  dimensions: readonly LookDimensionName[];
  description: string;
  /** Its settings, in `params` of the object. Checked and filled in like a builder's. */
  params: readonly ParamSpec[];
  ready: boolean;
}

/** Every animated generator can start late and draw itself in over a number of seconds. */
const TIMING: readonly ParamSpec[] = [n("start", 0, 600, 0, "Seconds into the scene when it starts to appear"), n("draw", 0, 60, 0, "Seconds it takes to draw in; 0 shows it all at once")];
const ACCENT = "#e4572e";
const AXES: readonly ParamSpec[] = [
  n("xMin", -1000, 1000, -5, "Left end of the horizontal axis"),
  n("xMax", -1000, 1000, 5, "Right end of the horizontal axis"),
  n("yMin", -1000, 1000, -5, "Bottom end of the vertical axis"),
  n("yMax", -1000, 1000, 5, "Top end of the vertical axis"),
  n("xStep", 0.001, 1000, 1, "Distance between tick marks on the horizontal axis"),
  n("yStep", 0.001, 1000, 1, "Distance between tick marks on the vertical axis"),
  flag("grid", true, "Draw faint grid lines"),
  flag("numbers", true, "Write the numbers at the tick marks"),
];
const FONT_CHOICES = ["sans", "serif", "display", "mono"] as const;

const gen = (name: GeneratorSpec["name"], dimensions: readonly LookDimensionName[], description: string, params: readonly ParamSpec[] = [], ready = false): GeneratorSpec => ({ name, dimensions, description, params: ready ? [...params, ...TIMING] : params, ready });

export const GENERATORS: readonly GeneratorSpec[] = [
  gen("numberLine", ["1d", "2d"], "A number line with tick marks and marked points. Size is the width and height of the picture in metres (default 8 by 4.5).", [
    n("from", -1000, 1000, -5, "Number at the left end"),
    n("to", -1000, 1000, 5, "Number at the right end"),
    n("step", 0.001, 1000, 1, "Distance between tick marks"),
    list("marks", "number", 20, [], "Numbers to mark with a dot, for example [-2, 3]"),
    list("labels", "text", 20, [], "A name to write above each marked point, in the same order as marks, for example [\"a\", \"b\"]"),
    flag("numbers", true, "Write the numbers at the tick marks"),
    flag("arrows", true, "Arrow heads at both ends"),
    colour("accent", ACCENT, "Colour of the marked points"),
  ], true),
  gen("axis", ["1d", "2d"], "Coordinate axes with tick marks and numbers.", AXES, true),
  gen("graph", ["1d", "2d"], "Axes with a plot of a formula in x, of data points, or both.", [
    ...AXES,
    text("expression", 80, "x", "A formula in x such as \"x^2 - 3\", \"sin(x)\" or \"2*x + 1\" (+ - * / ^, parentheses, pi, e, and sin cos tan asin acos atan sqrt abs exp ln log floor ceil round). Use \"\" to plot only points"),
    list("points", "number", 100, [], "Data points as x, y, x, y, ... for example [1, 2, 2, 4, 3, 9]"),
    choice("mode", ["line", "points"], "line", "How the data points are shown: joined by a line, or as dots"),
    colour("accent", ACCENT, "Colour of the plot"),
  ], true),
  gen("chart", ["2d"], "A bar, line, pie or scatter chart that animates in.", [
    choice("kind", ["bar", "line", "pie", "scatter"], "bar", "Kind of chart"),
    list("values", "number", 60, [3, 5, 2, 7], "The numbers to show. For scatter give x, y, x, y, ..."),
    list("labels", "text", 30, [], "A name for each value (bar, line, pie)"),
    text("title", 80, "", "A heading above the chart"),
    colour("accent", ACCENT, "Colour of the bars, line or dots (the first slice of a pie)"),
  ], true),
  gen("title", ["2d"], "Large on-screen text that fits its picture.", [
    text("text", 120, "Title", "The words"),
    text("subtitle", 120, "", "A smaller line under it"),
    choice("align", ["left", "center", "right"], "center", "Where the words sit"),
    choice("font", FONT_CHOICES, "sans", "Typeface"),
  ], true),
  gen("caption", ["2d"], "A line of small on-screen text, with or without a dark box behind it.", [
    text("text", 160, "Caption", "The words"),
    choice("align", ["left", "center", "right"], "center", "Where the words sit"),
    choice("font", FONT_CHOICES, "sans", "Typeface"),
    flag("box", true, "Draw a dark box behind the words"),
  ], true),
  gen("lowerThird", ["2d"], "A name and title bar across the lower part of the picture that slides in.", [
    text("name", 60, "Name", "The big line"),
    text("subtitle", 80, "", "The small line under it"),
    colour("accent", ACCENT, "Colour of the bar"),
    choice("font", FONT_CHOICES, "sans", "Typeface"),
  ], true),
  gen("diagram", ["2d"], "Boxes joined by arrows (a flowchart) or dots along a line (a timeline).", [
    choice("kind", ["flowchart", "timeline"], "flowchart", "Kind of diagram"),
    list("items", "text", 12, ["Start", "Step", "End"], "The words in each box or at each dot, in order"),
    choice("direction", ["right", "down"], "right", "Which way a flowchart reads"),
    n("highlight", -1, 11, -1, "Number (from 0) of the item to colour, or -1 for none"),
    colour("accent", ACCENT, "Colour of the highlighted item"),
  ], true),
  gen("floorPlan", ["2d"], "A plan drawn from rooms: walls, doors, windows, names, sizes and the total area. Rooms are packed into rows in the order given.", [
    list("rooms", "text", 16, ["Living room 5x4", "Kitchen 3x4", "Bedroom 4x3.5", "Bathroom 2.5x2"], "Rooms written as a name then width by depth in metres, for example \"Kitchen 4x3\""),
    flag("area", true, "Write the total floor area underneath"),
    flag("background", true, "Draw the plan on its own light paper"),
  ], true),
  gen("map", ["2d"], "A schematic map of named regions (not real geography): borders, towns, roads, a compass, and optional shading by number.", [
    list("regions", "text", 24, ["North", "East", "South", "West", "Centre"], "The name of each region"),
    list("values", "number", 24, [], "A number for each region in the same order; regions are shaded from pale to the accent colour"),
    text("title", 60, "", "A heading above the map"),
    flag("roads", true, "Join the towns with roads"),
    flag("labels", true, "Write the region names"),
    flag("compass", true, "Draw a north arrow"),
    colour("accent", ACCENT, "Colour of the most shaded region"),
  ], true),
  gen("lsystem", ["2d", "3d"], "Trees, ferns and fractal curves grown from rewriting rules. Pick a preset or write your own rules; view \"turning\" shows it in 3D.", [
    choice("preset", LSYSTEM_PRESET_NAMES, "tree", "A named plant or curve, or \"custom\" to use your own axiom and rules"),
    text("axiom", 40, "F", "For custom: the start word, made of F (draw), f (move), + - (turn), [ ] (branch), | (turn round), & ^ \\ / (3D turns)"),
    list("rules", "text", 8, [], "For custom: rewriting rules like \"F=FF+[+F-F-F]\", one letter, an equals sign, then moves"),
    n("angle", 0, 180, 0, "Turn angle in degrees (0 uses the preset's own)"),
    n("iterations", -1, 9, -1, "Rounds of growth (-1 uses the preset's own)"),
    n("wild", 0, 1, 0, "How much the angles and lengths wander for a natural look (0 is exact)"),
    choice("view", ["flat", "turning"], "flat", "Flat picture, or the same plant in 3D turning on the sheet"),
    n("spin", -360, 360, 20, "Degrees per second the 3D view turns"),
    colour("accent", "#5aa469", "Colour of the leaves and twigs (branches start brown)"),
  ], true),
  gen("molecule", ["3d"], "A ball-and-stick model of a molecule turning on its sheet. Built-in molecules or your own list of atoms.", [
    text("molecule", 40, "water", "A built-in molecule by name or formula: water, carbon dioxide, methane, ammonia, ethane, ethene, ethyne, benzene, methanol, ethanol, oxygen, nitrogen, hydrogen, ozone, hydrogen chloride"),
    list("atoms", "text", 40, [], "Your own atoms, one per line like \"O 0 0 0\" (element, then x, y, z in angstroms); bonds are found from the distances. Leave empty to use the molecule setting"),
    n("spin", -360, 360, 25, "Degrees per second it turns"),
    n("tilt", -90, 90, 15, "Degrees it is tipped toward the viewer"),
    flag("labels", true, "Write the element letter on each atom"),
    flag("label", true, "Write the name and formula above"),
  ], true),
  gen("solid", ["3d"], "A geometric solid turning on its sheet, drawn solid or as a wire frame, with its faces, edges and corners counted.", [
    choice("shape", SOLID_SHAPES, "cube", "Which solid"),
    choice("style", ["solid", "wire"], "solid", "Filled faces, or a see-through wire frame"),
    colour("accent", "#2e86ab", "Colour of the faces"),
    n("spin", -360, 360, 30, "Degrees per second it turns"),
    n("tilt", -90, 90, 20, "Degrees it is tipped toward the viewer"),
    flag("facts", true, "Count the faces, edges and corners underneath"),
    flag("label", true, "Write the name above"),
    flag("hidden", true, "In wire style, draw the hidden edges faintly"),
  ], true),
  gen("graph3d", ["3d"], "A surface z = f(x, y) and / or a cloud of points, turning on its sheet and rising into place.", [
    text("expression", 80, "sin(sqrt(x^2 + y^2))", "A formula in x and y such as \"x^2 - y^2\" or \"sin(x)*cos(y)\" (same names as the 2D graph). Use \"\" to plot only points"),
    list("points", "number", 150, [], "Data points as x, y, z, x, y, z, ... for example [1, 2, 3, 2, 0, 1]"),
    n("xMin", -100, 100, -3, "Where x starts"),
    n("xMax", -100, 100, 3, "Where x ends"),
    n("yMin", -100, 100, -3, "Where y starts"),
    n("yMax", -100, 100, 3, "Where y ends"),
    n("detail", 4, 40, 22, "How many patches along each side of the surface"),
    choice("style", ["surface", "wire"], "surface", "Filled patches, or a see-through wire frame"),
    n("spin", -360, 360, 20, "Degrees per second it turns"),
    n("tilt", -90, 90, 28, "Degrees it is tipped toward the viewer"),
    colour("accent", ACCENT, "Colour of the highest points"),
    colour("low", "#2e86ab", "Colour of the lowest points"),
    flag("label", true, "Write the formula underneath"),
  ], true),
  gen("shaderArt", ["2d"], "Procedural patterns and moving backgrounds (made of plain shapes, so they scrub and export exactly).", [
    choice("pattern", PATTERNS, "waves", "Which pattern"),
    colour("colorA", "#1b2a41", "Background colour"),
    colour("colorB", "#324a5f", "Second colour"),
    colour("accent", ACCENT, "Accent colour, used sparingly"),
    n("scale", 2, 30, 8, "How many repeats across the picture"),
    n("speed", -5, 5, 0.3, "How fast it moves, in repeats per second (negative goes the other way, 0 holds still)"),
  ], true),
  gen("figure", ["1d", "2d"], "A drawn person (a cartoon, or a stick figure in the line look) that moves like the 3D character: the same clips, proportions and joint angles, with eyes that blink, hair, hands, shoes, skin tone and a mouth that moves when it talks.", [
    choice("clip", FIGURE_CLIPS, "Idle", "What the person is doing (the same clips as the 3D character)"),
    choice("view", FIGURE_VIEWS, "auto", "Seen from the front, three-quarters or the side; auto picks what shows the clip best (side for walking, running and sitting)"),
    choice("facing", FIGURE_FACING, "right", "Which way the person faces when not seen from the front"),
    choice("style", FIGURE_STYLES, "cartoon", "cartoon is filled and outlined; stick is lines only (the line look always draws a stick figure)"),
    colour("skin", "#e0b48f", "Skin colour, any shade (for example #f6d5bd, #e0b48f, #a56b46, #6b4226, #3d2314)"),
    choice("hair", FIGURE_HAIR, "short", "Hair style"),
    colour("hairColor", "#2b2118", "Hair and eyebrow colour"),
    colour("shirt", "#3f7fd9", "Shirt colour (also the colour of a cap, and of a dress)"),
    colour("pants", "#37474f", "Trousers colour (the colour of a skirt when dress is skirt)"),
    choice("dress", FIGURE_DRESS, "none", "none, a dress (the shirt colour, to the shin) or a skirt (the pants colour, to the knee); the legs under either are bare skin"),
    choice("mouth", FIGURE_MOUTHS, "auto", "auto: talking while the clip is Talk, surprised while falling, otherwise a smile"),
    n("head", 1, 2, 1.4, "Head size: 1 is a real person's, 1.4 a friendly cartoon's, 2 is a big head"),
    n("scale", 0.2, 1, 0.7, "Height of the person as a fraction of the picture"),
    n("x", 0, 1, 0.5, "Where across the picture the person stands (0 left, 1 right)"),
    n("speed", 0, 3, 1, "How fast the clip plays (1 is normal, 0 holds the first pose)"),
    flag("ground", true, "Draw a shadow (or a ground line) under the feet"),
    flag("chair", true, "Draw a chair under the person while the clip is Sit"),
  ], true),
];

const generatorByName = new Map(GENERATORS.map((g) => [g.name as string, g]));
export const getGenerator = (name: string): GeneratorSpec | undefined => generatorByName.get(name);

/** Every setting of a generator with defaults filled in and values clamped (unknown names are dropped). */
export function resolveGeneratorParams(name: string, given: Record<string, ParamValue>): Record<string, ParamValue> {
  const out: Record<string, ParamValue> = {};
  for (const p of generatorByName.get(name)?.params ?? []) out[p.name] = resolveParam(p, given[p.name]);
  return out;
}

export const BUILDER_TYPES: readonly string[] = BUILDERS.map((b) => b.type);
const byType = new Map(BUILDERS.map((b) => [b.type, b]));
export const getBuilder = (type: string): BuilderSpec | undefined => byType.get(type);

/** Type to fall back to when a scene names a type that does not exist: the cheapest honest placeholder. */
export const FALLBACK_TYPE = "box";

/** Clamp a parameter into its spec range; unknown or wrongly typed values give the default. */
export function resolveParam(spec: ParamSpec, value: ParamValue | undefined): ParamValue {
  if (value === undefined) return spec.default;
  switch (spec.kind) {
    case "number":
      return typeof value === "number" && Number.isFinite(value) ? Math.min(spec.max, Math.max(spec.min, value)) : spec.default;
    case "boolean":
      return typeof value === "boolean" ? value : spec.default;
    case "choice":
      return typeof value === "string" && spec.choices.includes(value) ? value : spec.default;
    case "color":
      return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value) ? value.toLowerCase() : spec.default;
    case "text":
      return typeof value === "string" ? value.slice(0, spec.maxLength) : spec.default;
    case "list": {
      if (!Array.isArray(value)) return spec.default;
      const kept = (value as ParamList).filter((x) => (spec.item === "number" ? typeof x === "number" && Number.isFinite(x) : typeof x === "string" || (typeof x === "number" && Number.isFinite(x))));
      return kept.slice(0, spec.maxItems);
    }
  }
}

/** Same value, whatever its type (lists are compared item by item). */
export const sameParamValue = (a: ParamValue, b: ParamValue): boolean => (Array.isArray(a) || Array.isArray(b) ? JSON.stringify(a) === JSON.stringify(b) : a === b);

/** Every parameter of a builder with defaults filled in and values clamped. */
export function resolveParams(type: string, given: Record<string, ParamValue>): Record<string, ParamValue> {
  const spec = byType.get(type) ?? byType.get(FALLBACK_TYPE)!;
  const out: Record<string, ParamValue> = {};
  for (const p of spec.params) out[p.name] = resolveParam(p, given[p.name]);
  return out;
}

export interface LibraryLookup {
  /** "bundled" assets can load; "planned" ones are listed but not yet shipped. Missing ids are unknown. */
  statusOf(assetName: string): "bundled" | "planned" | "remote" | "unknown";
}

/**
 * Registry-aware warnings for a validated scene: unknown types, unknown or out-of-range parameters,
 * clips that a character-kit person cannot play, and library assets that are not (yet) bundled.
 * Warnings never block: the build falls back to a placeholder and says so.
 */
export function checkAgainstRegistry(scene: Scene, library?: LibraryLookup): SceneIssue[] {
  const issues: SceneIssue[] = [];
  const warn = (code: string, path: string, message: string, fix: string) => issues.push({ severity: "warning", code, path, message, fix });
  scene.objects.forEach((o, i) => {
    const path = `$.objects[${i}]`;
    const spec = byType.get(o.type);
    if (!spec) {
      warn("unknown-type", `${path}.type`, `The type "${o.type}" is not built in, so a plain box stands in for "${o.id}".`, `Use one of the supported types: ${BUILDER_TYPES.join(", ")}.`);
      return;
    }
    // A generator's settings belong to the generator named in `generator`; a builder's to its type.
    const generator = o.type === "generator" && o.generator !== undefined ? getGenerator(o.generator) : undefined;
    const what = o.type === "generator" ? `generator "${o.generator ?? ""}"` : `"${o.type}"`;
    const specs = o.type === "generator" ? (generator?.ready ? generator.params : undefined) : spec.params; // a planned generator has no settings to judge yet
    for (const [name, value] of specs ? Object.entries(o.params) : []) {
      const p = specs?.find((x) => x.name === name);
      const choices = specs?.length ? specs.map((x) => x.name).join(", ") : "none";
      if (!p) {
        warn("unknown-param", `${path}.params.${name}`, `"${name}" is not a setting of ${what}, so it was ignored.`, `Settings for ${what}: ${choices}.`);
      } else if (!sameParamValue(resolveParam(p, value), value)) {
        const fixHint = p.kind === "number" ? `Use a value from ${p.min} to ${p.max}.` : p.kind === "choice" ? `Use one of: ${p.choices.join(", ")}.` : p.kind === "text" ? `Use text of at most ${p.maxLength} characters.` : p.kind === "list" ? `Use a list of at most ${p.maxItems} ${p.item === "number" ? "numbers" : "words or numbers"}.` : `Use a valid value.`;
        warn("param-adjusted", `${path}.params.${name}`, `"${name}" was ${JSON.stringify(value)}, which is outside what ${what} accepts, so ${JSON.stringify(resolveParam(p, value))} is used.`, fixHint);
      }
    }
    if (o.clip !== undefined && spec.clips && !o.asset && !spec.clips.includes(o.clip)) {
      warn("unknown-clip", `${path}.clip`, `The built-in "${o.type}" has no clip called "${o.clip}".`, `Use one of: ${spec.clips.join(", ")}, or give the object a rigged model in "asset".`);
    }
    if (o.type === "generator") {
      const g = o.generator === undefined ? undefined : getGenerator(o.generator);
      if (o.generator === undefined) warn("missing-generator", `${path}.generator`, `Object "${o.id}" has type "generator" but no "generator" name, so it shows as a placeholder.`, `Set "generator" to one of: ${GENERATOR_NAMES.join(", ")}.`);
      else if (!g) warn("unknown-generator", `${path}.generator`, `"${o.generator}" is not a built-in generator, so a placeholder is shown.`, `Use one of: ${GENERATOR_NAMES.join(", ")}. Code cannot be run.`);
      else if (!g.ready) warn("generator-not-ready", `${path}.generator`, `The generator "${g.name}" is planned but not drawn yet, so a placeholder is shown.`, `Use a generator that is drawn, or build the picture from layers and objects.`);
    } else if (o.generator !== undefined) {
      warn("generator-ignored", `${path}.generator`, `"generator" only has an effect on objects whose type is "generator", so it was ignored on "${o.id}".`, `Set the type to "generator", or remove "generator".`);
    }
    if (o.type === "asset" && !o.asset) warn("missing-asset", `${path}.asset`, `Object "${o.id}" has type "asset" but no "asset" name, so it shows as a placeholder.`, `Set "asset" to a library model or an uploaded file name.`);
    if (o.asset && library && o.asset.startsWith("library/")) {
      const st = library.statusOf(o.asset);
      if (st === "unknown") warn("unknown-library-asset", `${path}.asset`, `"${o.asset}" is not in the asset library, so a placeholder is shown.`, `Pick a name from the library list in the AI instructions.`);
      else if (st === "planned") warn("library-asset-not-bundled", `${path}.asset`, `"${o.asset}" is planned but not bundled yet, so a placeholder is shown.`, `Use a bundled asset, or upload your own model.`);
    }
  });
  if (scene.objects.some((o) => o.physics) || scene.sim) {
    const plan = planPhysics(scene);
    issues.push(...plan.issues);
    if (scene.sim && !plan.bodies.some((b) => b.kind === "dynamic")) {
      issues.push({ severity: "warning", code: "sim-without-physics", path: "$.sim", message: "The scene points at a physics file, but no object has a falling (dynamic) physics body, so the file is ignored.", fix: `Give an object "physics": { "body": "dynamic" }, or remove "sim".` });
    }
  }
  return issues;
}
