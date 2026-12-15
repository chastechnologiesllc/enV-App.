/**
 * The Brief: a short, plain description of what a scene is about, worked out from the words a person typed. It is the
 * compact middle step of the Director: the parser (director-parse.ts) turns words into a Brief, the composer
 * (director-compose.ts) turns a Brief into a scene file, and a trained model can write a Brief instead of the long scene
 * JSON (a few dozen fields rather than hundreds of lines, which small models make fewer mistakes with).
 *
 * `checkBrief` reads a Brief from untrusted JSON (a model's answer) and never throws: it fixes what it can, drops what it
 * cannot, and reports each change as a plain-words issue in the same shape the scene validator uses.
 */
import { ENVIRONMENT_PRESETS, LOOK_DIMENSIONS, LOOK_PRESETS } from "./constants.ts";
import type { EnvironmentPresetName, LookDimensionName, LookPresetName } from "./constants.ts";
import { CAMERA_WORDS, COLOURS, FORMAT_SIZES, MAX_COUNT, NOUNS, PLACES, VERBS } from "./director-lexicon.ts";
import type { Behaviour, CameraName, FormatName, GroundName, WeatherName } from "./director-lexicon.ts";
import { parseFormula } from "./generator-expr.ts";
import type { SceneIssue } from "./types.ts";
import { isPhononVoiceName } from "./voice-phonon.ts";
import { AGE_NAMES, BOTTOM_NAMES, BUILD_NAMES, FOOTWEAR_NAMES, SHAPE_NAMES, TOP_NAMES } from "./body-look.ts";
import type { AgeName, BottomName, BuildName, FootwearName, ShapeName, TopName } from "./body-look.ts";
import { TUNE_KEYS, TUNE_MAX, TUNE_MIN } from "./body-tune.ts";
import type { TuneKey } from "./body-tune.ts";

export interface BriefSubject {
  /** The noun's id in the lexicon ("girl", "tree", "dog"). */
  noun: string;
  /** How many of them, 1 to MAX_COUNT. */
  count: number;
  /** A #rrggbb colour when the person named one. */
  colour?: string;
  /** Size multiplier (0.3 to 12) when the person said small, big or giant. */
  scale?: number;
  behaviour?: Behaviour;
  /** The noun of another subject this one acts on (chase WHO). */
  target?: string;
  /** A given name ("Mia"): it becomes the object's id and the speaker's name. */
  name?: string;
  /** Appearance details that the current drawn-person renderer can reproduce. */
  appearance?: FigureAppearance;
}

/** Bounded human appearance traits shared by the parser, validator and scene composer. */
export interface FigureAppearance {
  skin?: string;
  hair?: "short" | "long" | "afro" | "bun" | "cap" | "bald";
  hairColor?: string;
  shirt?: string;
  pants?: string;
  /** Body, age and clothes of a rigged person (body-look.ts, body-tune.ts). */
  age?: AgeName;
  build?: BuildName;
  shape?: ShapeName;
  top?: TopName;
  bottom?: BottomName;
  footwear?: FootwearName;
  beard?: boolean;
  /** Multipliers on single parts of the body, 1 = unchanged. */
  tune?: Partial<Record<TuneKey, number>>;
  /** An absolute height in metres. */
  height?: number;
}

/** Named human skin tones are separate from generic object colours. */
export const SKIN_TONES: Readonly<Record<string, string>> = {
  fair: "#f1d8c5", pale: "#f0d6c4", light: "#e0b48f", medium: "#b77c55",
  tan: "#ad744e", olive: "#947653", brown: "#8a5a3c", dark: "#6b4226", deep: "#3d2314", black: "#3d2314",
};

export interface BriefSpeech {
  /** A subject's name or noun, or "narrator". */
  speaker: string;
  text: string;
  /** Optional explicit voice instruction, e.g. "british female" or a voice id such as "zoey". */
  voice?: string;
}

export type BriefGenerator =
  | { kind: "numberLine"; from: number; to: number; step?: number; marks?: number[] }
  | { kind: "graph"; expression: string; xMin?: number; xMax?: number }
  | { kind: "chart"; chart: "bar" | "line" | "pie" | "scatter"; labels: string[]; values: number[]; title?: string }
  | { kind: "diagram"; diagram: "flowchart" | "timeline"; items: string[] }
  | { kind: "title"; text: string; subtitle?: string }
  | { kind: "lowerThird"; name: string; subtitle?: string };

export interface Brief {
  look: LookPresetName;
  /** Only when the person (or the look) asked for it. */
  dimension?: LookDimensionName;
  format: FormatName;
  /** Seconds, when the person said how long. */
  duration?: number;
  sky: EnvironmentPresetName;
  weather: WeatherName[];
  /** The kind of ground, from a place word ("park" → grass); `none` means no ground at all. */
  ground?: GroundName;
  /** The place word that was used ("park"), for the notes. */
  place?: string;
  subjects: BriefSubject[];
  speech: BriefSpeech[];
  generators: BriefGenerator[];
  camera: CameraName;
  captions: boolean;
  /** Plain-words things the Director assumed or did not understand. Shown to the person. */
  notes: string[];
}

export const emptyBrief = (): Brief => ({
  look: "realistic",
  format: "landscape",
  sky: "day",
  weather: [],
  subjects: [],
  speech: [],
  generators: [],
  camera: "auto",
  captions: false,
  notes: [],
});

export const MAX_SUBJECTS = 24;
export const MAX_SPEECH = 12;
export const MAX_GENERATORS = 6;
export const MAX_SPEECH_CHARS = 240;
export const MAX_ITEM_CHARS = 40;
const MAX_NAME_CHARS = 16;

const NOUN_IDS: ReadonlySet<string> = new Set(NOUNS.map((n) => n.id));
const BEHAVIOURS: ReadonlySet<string> = new Set<string>([...VERBS.map((v) => v.behaviour)]);
const GROUNDS: ReadonlySet<string> = new Set(["grass", "sand", "snow", "road", "none", "water", "paper"]);
const WEATHERS: ReadonlySet<string> = new Set(["rain", "snow", "fog", "smoke", "fire", "sparks", "dust"]);
const CAMERAS: ReadonlySet<string> = new Set(["auto", ...Object.keys(CAMERA_WORDS)]);
const FORMATS: ReadonlySet<string> = new Set(Object.keys(FORMAT_SIZES));
const CHARTS: ReadonlySet<string> = new Set(["bar", "line", "pie", "scatter"]);
const DIAGRAMS: ReadonlySet<string> = new Set(["flowchart", "timeline"]);
const HEX = /^#[0-9a-fA-F]{6}$/;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const oneOf = <T extends string>(v: unknown, list: readonly T[]): v is T => typeof v === "string" && (list as readonly string[]).includes(v);
const clean = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** The id a given name becomes: letters and digits only, starting with a letter, lower case. */
export function nameToId(name: string): string {
  const id = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  return /^[a-z]/.test(id) ? id.slice(0, MAX_NAME_CHARS) : `p${id}`.slice(0, MAX_NAME_CHARS);
}

/** Reads a Brief from anything (a model's JSON). Never throws; `issues` says what was fixed or left out. */
export function checkBrief(input: unknown): { brief: Brief; issues: SceneIssue[] } {
  const brief = emptyBrief();
  const issues: SceneIssue[] = [];
  const warn = (path: string, code: string, message: string, fix: string): void => {
    issues.push({ severity: "warning", code, path, message, fix });
  };
  if (!isRecord(input)) {
    issues.push({ severity: "error", code: "brief-not-object", path: "$", message: "The plan is not a JSON object.", fix: 'Answer with one JSON object such as {"look":"pencil","subjects":[{"noun":"girl","count":1}]}.' });
    return { brief, issues };
  }

  if (input.look !== undefined) {
    if (oneOf(input.look, LOOK_PRESETS)) brief.look = input.look;
    else warn("$.look", "brief-look", `"${String(input.look)}" is not a look.`, `Use one of ${LOOK_PRESETS.join(", ")}.`);
  }
  if (input.dimension !== undefined) {
    if (oneOf(input.dimension, LOOK_DIMENSIONS)) brief.dimension = input.dimension;
    else warn("$.dimension", "brief-dimension", `"${String(input.dimension)}" is not a dimension.`, `Use one of ${LOOK_DIMENSIONS.join(", ")}.`);
  }
  if (input.format !== undefined) {
    if (typeof input.format === "string" && FORMATS.has(input.format)) brief.format = input.format as FormatName;
    else warn("$.format", "brief-format", `"${String(input.format)}" is not a format.`, "Use vertical, landscape or square.");
  }
  if (input.duration !== undefined) {
    if (finite(input.duration)) brief.duration = clamp(input.duration, 2, 120);
    else warn("$.duration", "brief-duration", "The duration is not a number of seconds.", "Use a number between 2 and 120.");
  }
  if (input.sky !== undefined) {
    if (oneOf(input.sky, ENVIRONMENT_PRESETS)) brief.sky = input.sky;
    else warn("$.sky", "brief-sky", `"${String(input.sky)}" is not a sky.`, `Use one of ${ENVIRONMENT_PRESETS.join(", ")}.`);
  }
  if (input.weather !== undefined) {
    const list = Array.isArray(input.weather) ? input.weather : [input.weather];
    for (const w of list) {
      if (typeof w === "string" && WEATHERS.has(w)) {
        if (!brief.weather.includes(w as WeatherName)) brief.weather.push(w as WeatherName);
      } else warn("$.weather", "brief-weather", `"${String(w)}" is not a kind of weather.`, "Use rain, snow, fog, smoke, fire, sparks or dust.");
    }
  }
  if (input.ground !== undefined) {
    if (typeof input.ground === "string" && GROUNDS.has(input.ground)) brief.ground = input.ground as GroundName;
    else warn("$.ground", "brief-ground", `"${String(input.ground)}" is not a ground.`, "Use grass, sand, snow, road, water, paper or none.");
  }
  // The place word is what makes the composer dress the scene (trees for a park, houses for a street). The guide given to a model
  // asks for it, so it has to be read; a ground that was named explicitly wins over the place's own ground.
  if (input.place !== undefined) {
    const word = typeof input.place === "string" ? input.place.toLowerCase().trim() : "";
    const entry = PLACES.find((p) => p.words.includes(word));
    if (entry) {
      brief.place = word;
      if (brief.ground === undefined) brief.ground = entry.ground;
    } else warn("$.place", "brief-place", `"${String(input.place)}" is not a place the Director knows.`, `Use one of: ${PLACES.map((p) => p.words[0]).join(", ")}.`);
  }
  if (input.camera !== undefined) {
    if (typeof input.camera === "string" && CAMERAS.has(input.camera)) brief.camera = input.camera as CameraName;
    else warn("$.camera", "brief-camera", `"${String(input.camera)}" is not a camera.`, "Use auto, wide, closeUp, pushIn, aerial or track.");
  }
  if (typeof input.captions === "boolean") brief.captions = input.captions;

  const subjects = Array.isArray(input.subjects) ? input.subjects : input.subjects === undefined ? [] : null;
  if (subjects === null) warn("$.subjects", "brief-subjects", "subjects is not a list.", 'Use a list such as [{"noun":"girl","count":1}].');
  for (const [i, raw] of (subjects ?? []).slice(0, MAX_SUBJECTS).entries()) {
    const path = `$.subjects[${i}]`;
    if (!isRecord(raw) || typeof raw.noun !== "string") {
      warn(path, "brief-subject", "This subject has no noun, so it was left out.", 'Give each subject a "noun" such as "girl", "tree" or "ball".');
      continue;
    }
    const noun = raw.noun.toLowerCase().trim();
    if (!NOUN_IDS.has(noun)) {
      warn(`${path}.noun`, "brief-noun", `"${raw.noun}" is not something the Director can make, so it was left out.`, `Use one of: ${[...NOUN_IDS].join(", ")}.`);
      continue;
    }
    const subject: BriefSubject = { noun, count: finite(raw.count) ? Math.round(clamp(raw.count, 1, MAX_COUNT)) : 1 };
    if (typeof raw.colour === "string") {
      const c = raw.colour.trim();
      if (HEX.test(c)) subject.colour = c.toLowerCase();
      else if (Object.prototype.hasOwnProperty.call(COLOURS, c.toLowerCase())) subject.colour = COLOURS[c.toLowerCase()];
      else warn(`${path}.colour`, "brief-colour", `"${c}" is not a colour the Director knows.`, "Use a colour name such as red or blue, or #rrggbb.");
    }
    if (finite(raw.scale)) subject.scale = clamp(raw.scale, 0.3, 12);
    if (typeof raw.behaviour === "string") {
      if (BEHAVIOURS.has(raw.behaviour)) subject.behaviour = raw.behaviour as Behaviour;
      else warn(`${path}.behaviour`, "brief-behaviour", `"${raw.behaviour}" is not something a subject can do.`, `Use one of: ${[...BEHAVIOURS].join(", ")}.`);
    }
    if (typeof raw.target === "string" && NOUN_IDS.has(raw.target.toLowerCase())) subject.target = raw.target.toLowerCase();
    const name = clean(raw.name, MAX_NAME_CHARS);
    if (name !== "") subject.name = name;
    const rawAppearance = raw.appearance;
    if (isRecord(rawAppearance)) {
      const appearance: FigureAppearance = {};
      const colour = (key: "skin" | "hairColor" | "shirt" | "pants"): string | undefined => {
        const value = rawAppearance[key];
        if (typeof value !== "string") return undefined;
        const c = value.trim().toLowerCase();
        if (HEX.test(c)) return c;
        const palette = key === "skin" ? SKIN_TONES : COLOURS;
        if (Object.prototype.hasOwnProperty.call(palette, c)) return palette[c];
        warn(`${path}.appearance.${key}`, "brief-appearance-colour", `"${value}" is not a recognised colour.`, key === "skin" ? "Use a named skin tone or #rrggbb." : "Use a named colour or #rrggbb.");
        return undefined;
      };
      const skin = colour("skin");
      const hairColor = colour("hairColor");
      const shirt = colour("shirt");
      const pants = colour("pants");
      if (skin) appearance.skin = skin;
      if (hairColor) appearance.hairColor = hairColor;
      if (shirt) appearance.shirt = shirt;
      if (pants) appearance.pants = pants;
      const hair = rawAppearance.hair;
      if (hair !== undefined) {
        if (oneOf(hair, ["short", "long", "afro", "bun", "cap", "bald"] as const)) appearance.hair = hair;
        else warn(`${path}.appearance.hair`, "brief-appearance-hair", `"${String(hair)}" is not a supported hair style.`, "Use short, long, afro, bun, cap or bald.");
      }
      // body, age and clothes of a rigged person: each is checked against its list or range, and a wrong one is dropped with a warning
      const named = <T extends string>(key: string, list: readonly T[]): T | undefined => {
        const value = rawAppearance[key];
        if (value === undefined) return undefined;
        if (typeof value === "string" && (list as readonly string[]).includes(value)) return value as T;
        warn(`${path}.appearance.${key}`, "brief-appearance-" + key, `"${String(value)}" is not a supported ${key}.`, `Use one of: ${list.join(", ")}.`);
        return undefined;
      };
      const age: AgeName | undefined = named("age", AGE_NAMES);
      const build: BuildName | undefined = named("build", BUILD_NAMES);
      const shape: ShapeName | undefined = named("shape", SHAPE_NAMES);
      const top: TopName | undefined = named("top", TOP_NAMES);
      const bottom: BottomName | undefined = named("bottom", BOTTOM_NAMES);
      const footwear: FootwearName | undefined = named("footwear", FOOTWEAR_NAMES);
      if (age) appearance.age = age;
      if (build) appearance.build = build;
      if (shape) appearance.shape = shape;
      if (top) appearance.top = top;
      if (bottom) appearance.bottom = bottom;
      if (footwear) appearance.footwear = footwear;
      if (typeof rawAppearance.beard === "boolean") appearance.beard = rawAppearance.beard;
      if (finite(rawAppearance.height)) appearance.height = clamp(rawAppearance.height, 0.3, 40);
      if (isRecord(rawAppearance.tune)) {
        const tune: Partial<Record<TuneKey, number>> = {};
        for (const key of Object.keys(rawAppearance.tune)) {
          const value = rawAppearance.tune[key];
          if (!(TUNE_KEYS as readonly string[]).includes(key) || !finite(value)) {
            warn(`${path}.appearance.tune.${key}`, "brief-appearance-tune", `"${key}" is not a body adjustment the Director knows.`, `Use numbers for: ${TUNE_KEYS.join(", ")}.`);
            continue;
          }
          tune[key as TuneKey] = clamp(value, TUNE_MIN, TUNE_MAX);
        }
        if (Object.keys(tune).length > 0) appearance.tune = tune;
      }
      if (Object.keys(appearance).length > 0) subject.appearance = appearance;
    } else if (raw.appearance !== undefined) {
      warn(`${path}.appearance`, "brief-appearance", "Appearance must be an object.", 'Use an object with optional "skin", "hair", "hairColor", "shirt" and "pants" fields.');
    }
    brief.subjects.push(subject);
  }

  for (const [i, raw] of (Array.isArray(input.speech) ? input.speech : []).slice(0, MAX_SPEECH).entries()) {
    const text = isRecord(raw) ? clean(raw.text, MAX_SPEECH_CHARS) : "";
    if (text === "") {
      warn(`$.speech[${i}]`, "brief-speech", "A line of speech has no text, so it was left out.", 'Give each line a "speaker" and a "text".');
      continue;
    }
    const speaker = clean((raw as Record<string, unknown>).speaker, MAX_NAME_CHARS) || "narrator";
    const rawVoice = clean((raw as Record<string, unknown>).voice, 64).toLowerCase();
    // Older briefs name voices like "am_adam"; the voice resolver reads those as their gender and accent.
    const knownVoice = /^(?:default|female|male|(?:british|american) (?:female|male)|(?:af|am|bf|bm)_[a-z]+)$/.test(rawVoice) || isPhononVoiceName(rawVoice);
    if (rawVoice && !knownVoice) warn(`$.speech[${i}].voice`, "brief-speech-voice", `The voice "${rawVoice}" is not a supported choice.`, "Use female, male, british female, british male, american female, american male, default or a voice id such as zoey, easton or maeve.");
    brief.speech.push({ speaker, text, ...(knownVoice ? { voice: rawVoice } : {}) });
  }

  for (const [i, raw] of (Array.isArray(input.generators) ? input.generators : []).slice(0, MAX_GENERATORS).entries()) {
    const g = checkGenerator(raw, `$.generators[${i}]`, warn);
    if (g) brief.generators.push(g);
  }
  if (Array.isArray(input.notes)) for (const n of input.notes.slice(0, 20)) if (typeof n === "string" && n.trim() !== "") brief.notes.push(n.trim().slice(0, 300));
  return { brief, issues };
}

type Warn = (path: string, code: string, message: string, fix: string) => void;

function numbers(v: unknown, max: number): number[] {
  return Array.isArray(v) ? v.filter(finite).slice(0, max) : [];
}

function checkGenerator(raw: unknown, path: string, warn: Warn): BriefGenerator | null {
  if (!isRecord(raw) || typeof raw.kind !== "string") {
    warn(path, "brief-generator", "A drawing has no kind, so it was left out.", "Use numberLine, graph, chart, diagram, title or lowerThird.");
    return null;
  }
  switch (raw.kind) {
    case "numberLine": {
      if (!finite(raw.from) || !finite(raw.to) || raw.from === raw.to) {
        warn(path, "brief-number-line", "The number line needs two different numbers, from and to.", 'Use {"kind":"numberLine","from":-5,"to":5}.');
        return null;
      }
      const g: BriefGenerator = { kind: "numberLine", from: raw.from, to: raw.to };
      if (finite(raw.step) && raw.step > 0) g.step = raw.step;
      const marks = numbers(raw.marks, 20);
      if (marks.length > 0) g.marks = marks;
      return g;
    }
    case "graph": {
      const expression = clean(raw.expression, 80);
      const parsed = parseFormula(expression);
      if (!parsed.ok) {
        warn(`${path}.expression`, "brief-formula", `The formula "${expression}" could not be read: ${parsed.reason}.`, 'Write it with x, numbers, + - * / ^ and brackets, for example "x^2 - 3".');
        return null;
      }
      const g: BriefGenerator = { kind: "graph", expression };
      if (finite(raw.xMin) && finite(raw.xMax) && raw.xMin < raw.xMax) {
        g.xMin = raw.xMin;
        g.xMax = raw.xMax;
      }
      return g;
    }
    case "chart": {
      const chart = typeof raw.chart === "string" && CHARTS.has(raw.chart) ? (raw.chart as "bar" | "line" | "pie" | "scatter") : "bar";
      const values = numbers(raw.values, 12);
      if (values.length === 0) {
        warn(path, "brief-chart", "The chart has no numbers, so it was left out.", 'Give "values" as a list of numbers and "labels" as a list of words.');
        return null;
      }
      const labels = (Array.isArray(raw.labels) ? raw.labels : []).slice(0, values.length).map((l) => clean(l, MAX_ITEM_CHARS));
      const g: BriefGenerator = { kind: "chart", chart, labels, values };
      const title = clean(raw.title, 60);
      if (title !== "") g.title = title;
      return g;
    }
    case "diagram": {
      const items = (Array.isArray(raw.items) ? raw.items : []).map((i) => clean(i, MAX_ITEM_CHARS)).filter((i) => i !== "").slice(0, 8);
      if (items.length < 2) {
        warn(path, "brief-diagram", "A diagram needs at least two steps, so it was left out.", 'Give "items" as a list of short steps.');
        return null;
      }
      return { kind: "diagram", diagram: typeof raw.diagram === "string" && DIAGRAMS.has(raw.diagram) ? (raw.diagram as "flowchart" | "timeline") : "flowchart", items };
    }
    case "title": {
      const text = clean(raw.text, 80);
      if (text === "") {
        warn(path, "brief-title", "The title has no text, so it was left out.", 'Use {"kind":"title","text":"My video"}.');
        return null;
      }
      const subtitle = clean(raw.subtitle, 80);
      return subtitle !== "" ? { kind: "title", text, subtitle } : { kind: "title", text };
    }
    case "lowerThird": {
      const name = clean(raw.name, 40);
      if (name === "") {
        warn(path, "brief-lower-third", "The name tag has no name, so it was left out.", 'Use {"kind":"lowerThird","name":"Ada"}.');
        return null;
      }
      const subtitle = clean(raw.subtitle, 60);
      return subtitle !== "" ? { kind: "lowerThird", name, subtitle } : { kind: "lowerThird", name };
    }
    default:
      warn(path, "brief-generator", `"${raw.kind}" is not a drawing the Director can make.`, "Use numberLine, graph, chart, diagram, title or lowerThird.");
      return null;
  }
}
