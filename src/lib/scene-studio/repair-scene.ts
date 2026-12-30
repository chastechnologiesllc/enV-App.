/**
 * Reading a scene that a small or careless AI model wrote.
 *
 * `parseScene` is strict on purpose: it tells the person exactly what is wrong. But the slips a weaker model makes are few and
 * predictable, and almost always have one obvious meaning: `{"x":0,"y":1,"z":0}` for `[0,1,0]`, `"90°"` or `"6s"` for a number,
 * `"navy"` for a colour, `pos` for `position`, a sentence-cased `"Sun"`, `"human"` for `"character"`, keyframes written as
 * `[time, value]` pairs, an id with a space in it, double quotes inside an SVG string that break the JSON.
 *
 * `parseSceneLenient` first reads the scene strictly. If that is clean it returns that result untouched, so a good scene is never
 * changed. Only when the strict reading reports a problem does it try the fixes below, one reported problem at a time (each fix is
 * triggered by a specific issue from the validator, never a blind rewrite), re-checks, and returns the scene with a warning for
 * every change it made, so nothing happens silently. Fixes never invent content: they rewrite what was written into the form it
 * was clearly meant to have, and anything unclear is left for the strict message to explain.
 */
import { estimateSpokenLines } from "./captions.ts";
import { resolveAnimal } from "./kits/animals.ts";
import { BUILDER_TYPES, BUILDERS } from "./registry.ts";
import { parseColor } from "./svg-subset.ts";
import type { SceneIssue, ValidateOptions, ValidationResult } from "./types.ts";
import { cleanSceneJsonText, parseScene, validateScene } from "./validate.ts";

export interface SceneRepair {
  path: string;
  message: string;
}

export interface LenientResult extends ValidationResult {
  /** Every change made to the pasted text before it was accepted (empty when it was read exactly as written). */
  repairs: SceneRepair[];
  /** The scene text after the changes, as JSON, when anything was changed. */
  repairedJson?: string;
}

type Json = unknown;
type Rec = Record<string, Json>;
const isRec = (v: Json): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);

// ---- numbers, colours, ids ----------------------------------------------------------------------

const UNIT_SCALE: Readonly<Record<string, number>> = {
  "": 1, s: 1, sec: 1, secs: 1, second: 1, seconds: 1, ms: 0.001, deg: 1, degs: 1, degree: 1, degrees: 1, "°": 1, px: 1, m: 1, meter: 1, meters: 1, metre: 1, metres: 1,
  cm: 0.01, mm: 0.001, x: 1, "%": 0.01,
};

/** "5", "6s", "90°", "1.5 m", "250ms", "50%" as a number, or undefined. */
export function numberFromText(text: string): number | undefined {
  const m = /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)\s*([a-z°%]*)\s*$/i.exec(text);
  if (!m) return undefined;
  const factor = UNIT_SCALE[m[2].toLowerCase()];
  if (factor === undefined) return undefined;
  const v = parseFloat(m[1]) * factor;
  return Number.isFinite(v) ? Math.round(v * 1e9) / 1e9 : undefined;
}

const hex2 = (n: number): string => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");

/** A colour written some other way, as "#rrggbb". */
export function colourFrom(value: Json): string | undefined {
  if (typeof value === "string") {
    const t = value.trim();
    if (/^0x[0-9a-f]{6}$/i.test(t)) return `#${t.slice(2).toLowerCase()}`;
    if (/^[0-9a-f]{6}$/i.test(t)) return `#${t.toLowerCase()}`;
    if (/^[0-9a-f]{3}$/i.test(t)) return `#${t.toLowerCase()}`;
    const c = parseColor(t.replace(/[\s_-]+/g, "").toLowerCase().startsWith("rgb") || t.startsWith("#") || t.toLowerCase().startsWith("hsl") ? t : t.replace(/[\s_-]+/g, "").toLowerCase());
    return c ? c.css : undefined;
  }
  if (isRec(value) && typeof value.r === "number" && typeof value.g === "number" && typeof value.b === "number") {
    const unit = value.r <= 1 && value.g <= 1 && value.b <= 1;
    const k = unit ? 255 : 1;
    return `#${hex2(value.r * k)}${hex2(value.g * k)}${hex2(value.b * k)}`;
  }
  if (Array.isArray(value) && value.length >= 3 && value.slice(0, 3).every((v) => typeof v === "number")) {
    const [r, g, b] = value as number[];
    const k = r <= 1 && g <= 1 && b <= 1 ? 255 : 1;
    return `#${hex2(r * k)}${hex2(g * k)}${hex2(b * k)}`;
  }
  return undefined;
}

/** An id the validator accepts: letters, digits, "_" and "-", starting with a letter. */
export function safeId(raw: string): string {
  let id = raw.trim().replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");
  if (id === "") id = "item";
  if (!/^[A-Za-z]/.test(id)) id = `n_${id}`;
  return id.slice(0, 64);
}

// ---- where things are --------------------------------------------------------------------------

type Seg = string | number;
function parsePath(path: string): Seg[] {
  const out: Seg[] = [];
  const re = /\.([^.[\]]+)|\[(\d+)\]/g;
  for (let m = re.exec(path); m; m = re.exec(path)) out.push(m[1] !== undefined ? m[1] : Number(m[2]));
  return out;
}
const getAt = (root: Json, segs: readonly Seg[]): Json => {
  let cur: Json = root;
  for (const s of segs) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string | number, Json>)[s];
  }
  return cur;
};
const setAt = (root: Json, segs: readonly Seg[], value: Json): boolean => {
  const parent = getAt(root, segs.slice(0, -1));
  if (parent === null || typeof parent !== "object") return false;
  (parent as Record<string | number, Json>)[segs[segs.length - 1]] = value;
  return true;
};

// ---- aliases ------------------------------------------------------------------------------------

type Kind = "settings" | "camera" | "light" | "object" | "layer" | "shot" | "animation" | "keyframe" | "dialogue" | "top";

const COMMON_VEC = { pos: "position", location: "position", loc: "position", translation: "position", coords: "position", coordinates: "position", xyz: "position" };
const ALIASES: Readonly<Record<Kind, Readonly<Record<string, string>>>> = {
  top: { entities: "objects", models: "objects", items: "objects", elements: "objects", nodes: "objects", meshes: "objects", light: "lights", sounds: "audio", tracks: "audio", animation: "animations", anim: "animations", keyframes: "animations", subtitles: "dialogue", lines: "dialogue", script: "dialogue" },
  settings: { w: "width", h: "height", framerate: "fps", frameRate: "fps", frame_rate: "fps", length: "duration", seconds: "duration", bg: "background", backgroundColor: "background", background_color: "background", backgroundcolour: "background" },
  camera: { ...COMMON_VEC, target: "lookAt", look_at: "lookAt", lookat: "lookAt", lookAtPosition: "lookAt", look: "lookAt", fieldOfView: "fov", field_of_view: "fov" },
  light: { ...COMMON_VEC, colour: "color", power: "intensity", strength: "intensity", brightness: "intensity", dir: "direction", kind: "type" },
  object: { ...COMMON_VEC, actions: "do", steps: "do", routine: "do", behaviour: "do", behavior: "do", rot: "rotation", euler: "rotation", orientation: "rotation", scl: "scale", colour: "color", fill: "color", kind: "type", shape: "type", geometry: "type", name: "id", label: "text", content: "text", properties: "params", options: "params", settings: "params", config: "params", attributes: "params", animation: "clip", animationName: "clip", model: "asset", opacityValue: "opacity", hidden: "visible" },
  layer: { ...COMMON_VEC, actions: "do", steps: "do", routine: "do", behaviour: "do", behavior: "do", colour: "color", fill: "color", kind: "type", name: "id", content: "text", label: "text", rot: "rotation", angle: "rotation", alpha: "opacity", src: "asset", image: "asset", drawing: "svg", vector: "svg", parallax: "depth", z: "depth", zindex: "depth" },
  shot: { ...COMMON_VEC, target: "lookAt", look_at: "lookAt", name: "id", from: "start", at: "start" },
  animation: { object: "target", id: "target", name: "target", node: "target", entity: "target", prop: "property", attribute: "property", field: "property", keys: "keyframes", frames: "keyframes", keyframe: "keyframes", ease: "easing", repeat: "loop" },
  keyframe: { t: "time", at: "time", seconds: "time", sec: "time", s: "time", v: "value", val: "value", to: "value", values: "value", ease: "easing" },
  dialogue: { who: "speaker", character: "speaker", name: "speaker", actor: "speaker", line: "text", says: "text", words_text: "text", say: "text", time: "start", at: "start" },
};

/** Property names an animation may be given in other words. */
const PROPERTY_ALIASES: Readonly<Record<string, string>> = { pos: "position", location: "position", loc: "position", translate: "position", rot: "rotation", euler: "rotation", orientation: "rotation", scl: "scale", size: "scale", colour: "color", alpha: "opacity", fade: "opacity", look: "lookAt", lookat: "lookAt", target: "lookAt", fieldofview: "fov" };

/** Words for "a person" that are not builder types. Deliberately short: anything else may be a library asset the person meant. */
const TYPE_ALIASES: Readonly<Record<string, string>> = { person: "character", human: "character", man: "character", woman: "character", boy: "character", girl: "character", people: "character", figure: "character", humanoid: "character", actor: "character", cube: "box", rectangle: "box", ball: "sphere", orb: "sphere", globe: "sphere", disc: "cylinder", disk: "cylinder", ground: "plane", floor: "plane", words: "text" };

const kindOf = (segs: readonly Seg[]): Kind | undefined => {
  if (segs.length === 0) return "top";
  const head = segs[0];
  if (head === "settings") return segs.length === 1 ? "settings" : undefined;
  if (head === "camera") return segs.length === 1 ? "camera" : undefined;
  if (head === "lights") return segs.length === 2 ? "light" : undefined;
  if (head === "objects") return segs.length === 2 ? "object" : undefined;
  if (head === "layers") return segs.length === 2 ? "layer" : undefined;
  if (head === "shots") return segs.length === 2 ? "shot" : undefined;
  if (head === "animations") return segs.length === 2 ? "animation" : segs.length === 4 && segs[2] === "keyframes" ? "keyframe" : undefined;
  if (head === "dialogue") return segs.length === 2 ? "dialogue" : undefined;
  return undefined;
};

// ---- words for people and places --------------------------------------------------------------

const SEX_WORDS: Readonly<Record<string, "female" | "male">> = { woman: "female", girl: "female", lady: "female", f: "female", man: "male", boy: "male", guy: "male", m: "male" };
const AGE_WORDS: Readonly<Record<string, number>> = { baby: 1, toddler: 3, child: 8, kid: 8, teen: 15, teenager: 15, young: 22, youngadult: 22, adult: 30, middleaged: 50, old: 70, elderly: 75, senior: 70 };
/** Things said about a person that belong inside "character". */
const PERSON_FIELDS = new Set(["sex", "age", "heightCm", "weight", "muscle", "skin", "hair", "outfit", "trousers", "accent", "beard", "cartoon", "shape", "face", "wear", "style", "expression", "facing", "action"]);

/** "man", "girl": a person, and what the word already says about them. */
function personFrom(word: string): Rec {
  const sex = SEX_WORDS[word];
  return { ...(sex ? { sex } : {}), ...(word === "boy" || word === "girl" ? { age: 9 } : {}) };
}

const pictureSize = (value: Json): [number, number] => {
  const settings = isRec(value) && isRec(value.settings) ? value.settings : {};
  const read = (v: Json, fallback: number) => {
    const n = typeof v === "number" ? v : typeof v === "string" ? numberFromText(v) : undefined;
    return n !== undefined && n > 0 ? n : fallback;
  };
  return [read(settings.width, 1080), read(settings.height, 1920)];
};

/** A 2D layer's position or size written as words, percentages or one number. */
function pictureVector(value: Json, layer: Json, key: "position" | "size", written: Json): number[] | undefined {
  const [width, height] = pictureSize(value);
  const type = isRec(layer) ? layer.type : undefined;
  const share = (v: Json, of: number): number | undefined => {
    if (typeof v === "number") return v;
    if (typeof v !== "string") return undefined;
    const n = numberFromText(v);
    return n === undefined ? undefined : v.trim().endsWith("%") ? Math.round(n * of) : n;
  };
  const list = Array.isArray(written) ? written : typeof written === "string" && written.includes("%") ? written.split(/[\s,;]+/).filter(Boolean) : undefined;
  if (list && list.length === 2 && list.some((v) => typeof v === "string" && v.includes("%"))) {
    const x = share(list[0], width);
    const y = share(list[1], height);
    return x === undefined || y === undefined ? undefined : [x, y];
  }
  if (key === "size") {
    if (typeof written !== "number" || !(written > 0)) return undefined;
    return type === "character" ? [written * 0.5, written] : [written, written];
  }
  if (typeof written !== "string") return undefined;
  const words = written.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  if (!words.length || !words.every((w) => ["left", "right", "center", "centre", "middle", "top", "bottom", "the"].includes(w))) return undefined;
  const x = words.includes("left") ? width * 0.22 : words.includes("right") ? width * 0.78 : width / 2;
  const y = words.includes("top") ? height * 0.15 : words.includes("bottom") || type === "character" || type === "animal" ? height * 0.9 : height / 2;
  return [Math.round(x), Math.round(y)];
}

// ---- whole shapes a weaker model invents ------------------------------------------------------

const CAST_KEYS = ["characters", "people", "actors", "cast", "persons", "animals"] as const;
const SCRIPT_KEYS = ["story", "do", "actions", "steps", "script"] as const;
const WHO_KEYS = ["who", "actor", "character", "speaker", "id", "name"] as const;
const SPEECH_KEYS = new Set(["say", "start", "time", "at", "mood"]);
const DIALOGUE_KEYS = new Set(["speaker", "text", "start", "words", "visemes"]);
const loose = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

const threeDimensional = (value: Rec): boolean => {
  const dimension = isRec(value.look) ? value.look.dimension : undefined;
  if (dimension !== undefined) return dimension === "3d";
  if (value.environment !== undefined) return true;
  return Array.isArray(value.objects) && value.objects.length > 0 && !(Array.isArray(value.layers) && value.layers.length > 0);
};

/** One entry of a list of people, as a layer (or a 3D object). */
function castMember(member: Rec, animalList: boolean, three: boolean): Rec {
  const item: Rec = { ...member };
  if (item.id === undefined && typeof item.name === "string") {
    item.id = safeId(item.name);
    delete item.name;
  }
  const word = String(item.animal ?? (animalList ? (item.type ?? item.id) : item.type) ?? "").trim().toLowerCase();
  const animal = !three && (item.animal !== undefined || animalList || (word !== "" && word !== "character" && !TYPE_ALIASES[word] && !SEX_WORDS[word] && !!resolveAnimal({ animal: word }).request));
  if (animal) {
    item.type = "animal";
    item.animal ??= word;
  } else {
    item.type = "character";
    const said = personFrom(word);
    if (Object.keys(said).length) item.character = { ...said, ...(isRec(item.character) ? item.character : {}) };
  }
  return item;
}

/** "Ada: Hello", { "who": "Ada", "say": "Hello" }: who, and the step they take. */
function scriptEntry(entry: Json): { who: string; step: Rec } | undefined {
  if (typeof entry === "string") {
    const m = /^\s*([^:]{1,60}?)\s*:\s*([\s\S]+?)\s*$/.exec(entry);
    return m ? { who: m[1], step: { say: m[2] } } : undefined;
  }
  if (!isRec(entry)) return undefined;
  const key = WHO_KEYS.find((k) => typeof entry[k] === "string");
  if (!key) return undefined;
  const step: Rec = { ...entry };
  delete step[key];
  for (const word of ["text", "line", "says"]) {
    if (typeof step[word] === "string" && step.say === undefined) {
      step.say = step[word];
      delete step[word];
    }
  }
  return Object.keys(step).length ? { who: entry[key] as string, step } : undefined;
}

/**
 * A cast, a story or a list of spoken lines written beside the picture instead of inside it. Each is moved to where the
 * app looks for it; nothing is added that was not written.
 */
function storyShapes(value: Rec, repairs: SceneRepair[]): void {
  const note = (path: string, message: string) => repairs.push({ path, message });
  const three = threeDimensional(value);
  const into = three ? "objects" : "layers";
  const stage = (): Json[] | undefined => {
    if (value[into] === undefined) value[into] = [];
    return Array.isArray(value[into]) ? (value[into] as Json[]) : undefined;
  };

  for (const key of CAST_KEYS) {
    const list = value[key];
    if (!Array.isArray(list) || list.length === 0 || !list.every(isRec)) continue;
    const target = stage();
    if (!target) continue;
    for (const member of list as Rec[]) target.push(castMember(member, key === "animals", three));
    delete value[key];
    note(`$.${key}`, `"${key}" was read as ${into}.`);
  }

  for (const key of SCRIPT_KEYS) {
    const list = value[key];
    if (!Array.isArray(list) || list.length === 0) continue;
    const entries = list.map(scriptEntry);
    if (!entries.every((e) => e !== undefined)) continue;
    // plain lines under "script" are ordinary dialogue
    if (key === "script" && entries.every((e) => Object.keys(e.step).every((k) => SPEECH_KEYS.has(k)))) continue;
    entries.forEach(({ who, step }, order) => {
      const everyone = [value.layers, value.objects].flatMap((items) => (Array.isArray(items) ? items.filter(isRec) : []));
      let target = everyone.find((item) => [item.id, item.name].some((n) => typeof n === "string" && loose(n) === loose(who)));
      if (!target) {
        if (/^(narrator|voiceover)$/.test(loose(who)) && typeof step.say === "string") {
          const lines = Array.isArray(value.dialogue) ? value.dialogue : (value.dialogue = []);
          (lines as Json[]).push(`${who}: ${step.say}`);
          return;
        }
        target = castMember({ id: safeId(who), ...(resolveAnimal({ animal: who.toLowerCase() }).request ? { animal: who.toLowerCase() } : {}) }, false, three);
        stage()?.push(target);
      }
      const steps = Array.isArray(target.do) ? target.do : target.do === undefined ? [] : [target.do];
      target.do = [...steps, { ...step, order }];
    });
    delete value[key];
    note(`$.${key}`, `"${key}" was read as the "do" lists of the people in it.`);
  }

  if (Array.isArray(value.dialogue)) {
    let clock = 0;
    let written = 0;
    value.dialogue = value.dialogue.map((item) => {
      let line: Rec | undefined;
      if (typeof item === "string") {
        const entry = scriptEntry(item);
        if (entry) line = { speaker: entry.who, text: entry.step.say };
      } else if (isRec(item)) {
        const [first, ...rest] = Object.keys(item);
        if (first !== undefined && !rest.length && !DIALOGUE_KEYS.has(first) && !ALIASES.dialogue[first] && typeof item[first] === "string") line = { speaker: first, text: item[first] };
      }
      if (!line) return item;
      const speaker = String(line.speaker);
      line.start = Math.round(clock * 100) / 100;
      clock += (estimateSpokenLines([{ speaker, text: String(line.text), start: 0 }], { [speaker]: { voice: "default", speed: 1 } })[0]?.end ?? 2) + 0.25;
      written++;
      return line;
    });
    if (written) note("$.dialogue", `${written} spoken line(s) written as "name: words" were given a "speaker", "text" and "start".`);
  }

  // shots that say how long they last instead of when they start
  const shots = value.shots;
  if (Array.isArray(shots) && shots.length > 0 && shots.every(isRec) && shots.some((s) => (s as Rec).duration !== undefined) && shots.every((s) => ["start", "from", "at"].every((k) => (s as Rec)[k] === undefined))) {
    let clock = 0;
    (shots as Rec[]).forEach((shot, i) => {
      shot.start = Math.round(clock * 1000) / 1000;
      shot.id ??= `shot_${i + 1}`;
      clock += (typeof shot.duration === "number" ? shot.duration : typeof shot.duration === "string" ? (numberFromText(shot.duration) ?? 0) : 0) || 0;
      delete shot.duration;
    });
    note("$.shots", `The shots' lengths were turned into the times they start.`);
  }
}

// ---- applying the fixes ------------------------------------------------------------------------

const choicesIn = (fix: string): string[] => [...fix.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
const norm = (s: string): string => s.toLowerCase().replace(/[\s_-]+/g, "");

function allIds(value: Json): Set<string> {
  const ids = new Set<string>();
  if (!isRec(value)) return ids;
  for (const key of ["objects", "layers", "shots"]) {
    const list = value[key];
    if (Array.isArray(list)) for (const item of list) if (isRec(item) && typeof item.id === "string") ids.add(item.id);
  }
  return ids;
}

/** Rewrites references to an id that was renamed (animation targets, parents, speakers). */
function renameReferences(value: Json, from: string, to: string): void {
  if (!isRec(value)) return;
  for (const [key, list] of [["animations", "target"], ["objects", "parent"], ["dialogue", "speaker"]] as const) {
    const items = value[key];
    if (Array.isArray(items)) for (const item of items) if (isRec(item) && item[list] === from) item[list] = to;
  }
}

/**
 * One round: look at each reported issue and, where the meaning is obvious, rewrite the value. Returns what was changed.
 * `value` is changed in place.
 */
function applyFixes(value: Json, issues: readonly SceneIssue[]): SceneRepair[] {
  const repairs: SceneRepair[] = [];
  const note = (path: string, message: string) => repairs.push({ path, message });
  const done = new Set<string>();
  // fixes that reorder or rename are done before the ones that read values
  const ordered = [...issues].sort((a, b) => rank(a) - rank(b));
  for (const issue of ordered) {
    const segs = parsePath(issue.path);
    const key = `${issue.code}@${issue.path}`;
    if (done.has(key)) continue;
    done.add(key);
    const here = getAt(value, segs);
    const last = segs[segs.length - 1];
    const parentSegs = segs.slice(0, -1);
    const parent = getAt(value, parentSegs);

    switch (issue.code) {
      case "unknown-field": {
        if (!isRec(parent) || typeof last !== "string") break;
        const kind = kindOf(parentSegs);
        if (kind === "layer" && parent.type === "character" && PERSON_FIELDS.has(last)) {
          const character = isRec(parent.character) ? parent.character : (parent.character = {});
          if (!(last in (character as Rec))) (character as Rec)[last] = parent[last];
          delete parent[last];
          note(issue.path, `"${last}" describes the person, so it was moved into "character".`);
          break;
        }
        if (kind === "object" && parent.type === "character" && last === "character" && isRec(parent.character)) {
          const { sex, age, facing } = parent.character;
          const params: Rec = isRec(parent.params) ? parent.params : {};
          parent.params = { ...(sex !== undefined ? { sex } : {}), ...(typeof age === "number" && age < 13 ? { age: "child" } : {}), ...(facing !== undefined ? { facing } : {}), ...params };
          delete parent.character;
          note(issue.path, `A 3D person is described in "params", so "character" was moved there.`);
          break;
        }
        const canonical = kind ? ALIASES[kind][last] ?? ALIASES[kind][last.toLowerCase()] : undefined;
        if (canonical && !(canonical in parent)) {
          parent[canonical] = parent[last];
          delete parent[last];
          note(issue.path, `"${last}" was read as "${canonical}".`);
          break;
        }
        if (kind === "object" && typeof parent.type === "string" && parent.generator === undefined) {
          const spec = BUILDERS.find((b) => b.type === parent.type);
          if (spec && spec.params.some((p) => p.name === last)) {
            const params = isRec(parent.params) ? parent.params : (parent.params = {});
            if (!(last in (params as Rec))) {
              (params as Rec)[last] = parent[last];
              delete parent[last];
              note(issue.path, `"${last}" is a setting of "${parent.type}", so it was moved into "params".`);
            }
          }
        }
        break;
      }
      case "unknown-type": {
        // only a type that is not built in is looked at; a name that matches nothing here may be a library asset and is left alone
        if (typeof here !== "string" || segs[0] !== "objects" || last !== "type") break;
        const known = new Set(BUILDER_TYPES);
        const lower = here.trim().toLowerCase().replace(/[\s-]+/g, "_");
        const target = known.has(lower) ? lower : TYPE_ALIASES[lower];
        if (target && known.has(target) && target !== here && setAt(value, segs, target)) note(issue.path, `The type ${JSON.stringify(here)} was read as ${JSON.stringify(target)}.`);
        break;
      }
      case "missing-version":
        break; // only a warning: version 1.1 is assumed
      case "bad-version": {
        if (typeof here === "number" && setAt(value, segs, Number.isInteger(here) ? `${here}.0` : String(here))) note(issue.path, `The version number was written as text, "${String(here)}".`);
        break;
      }
      case "wrong-type": {
        if (typeof here === "string" && /must be a number/.test(issue.message)) {
          const n = numberFromText(here) ?? (last === "age" ? AGE_WORDS[loose(here)] : undefined);
          if (n !== undefined && setAt(value, segs, n)) note(issue.path, `${JSON.stringify(here)} was read as the number ${n}.`);
        } else if (typeof here === "string" && /must be true or false/.test(issue.message)) {
          const t = here.trim().toLowerCase();
          const b = ["true", "yes", "on", "1"].includes(t) ? true : ["false", "no", "off", "0"].includes(t) ? false : undefined;
          if (b !== undefined && setAt(value, segs, b)) note(issue.path, `${JSON.stringify(here)} was read as ${b}.`);
        } else if ((typeof here === "number" || typeof here === "boolean") && /must be text/.test(issue.message)) {
          if (setAt(value, segs, String(here))) note(issue.path, `${String(here)} was written as text.`);
        } else if (typeof here === "number" && /must be true or false/.test(issue.message)) {
          if (setAt(value, segs, here !== 0)) note(issue.path, `${here} was read as ${here !== 0}.`);
        } else if (parentSegs.length >= 1 && isRec(parent) === false && Array.isArray(parent) && /Each keyframe must be an object/.test(issue.message) && Array.isArray(here) && here.length >= 2 && typeof (typeof here[0] === "string" ? numberFromText(here[0]) : here[0]) === "number") {
          const time = typeof here[0] === "string" ? numberFromText(here[0]) : here[0];
          if (setAt(value, segs, { time, value: here[1] })) note(issue.path, `The pair [time, value] was written out as { "time": ${time}, "value": ... }.`);
        }
        break;
      }
      case "bad-vector": {
        if (segs[0] === "layers" && segs.length === 3 && (last === "position" || last === "size")) {
          const made = pictureVector(value, parent, last, here);
          if (made && setAt(value, segs, made)) {
            note(issue.path, `${JSON.stringify(here)} was written as the list ${JSON.stringify(made)}.`);
            break;
          }
        }
        const need = /exactly (\d) numbers/.exec(issue.message)?.[1];
        if (need === undefined) break;
        const n = Number(need);
        let list: Json[] | undefined;
        if (Array.isArray(here)) list = [...here];
        else if (isRec(here)) {
          const keys = ["x", "y", "z", "w"].slice(0, n);
          if (keys.every((k) => k in here)) list = keys.map((k) => here[k]);
          else if (n === 3 && ["r", "g", "b"].every((k) => k in here)) list = [here.r, here.g, here.b];
        } else if (typeof here === "string") list = here.split(/[\s,;]+/).filter((s) => s !== "");
        else if (typeof here === "number" && last === "scale") list = Array<Json>(n).fill(here);
        if (!list) break;
        const nums = list.map((v) => (typeof v === "string" ? numberFromText(v) : v));
        if (!nums.every((v) => typeof v === "number" && Number.isFinite(v))) break;
        let out = nums as number[];
        if (out.length > n) out = out.slice(0, n);
        // too short: a missing z is 0, except a scale, which is uniform
        while (out.length < n) out.push(last === "scale" ? out[out.length - 1] : 0);
        if (setAt(value, segs, out)) note(issue.path, `${JSON.stringify(here)} was written as the list ${JSON.stringify(out)}.`);
        break;
      }
      case "bad-color": {
        const c = colourFrom(here);
        if (c && setAt(value, segs, c)) note(issue.path, `${JSON.stringify(here)} was read as the colour ${c}.`);
        break;
      }
      case "bad-choice": {
        if (typeof here !== "string") break;
        if (last === "sex" && SEX_WORDS[loose(here)] && setAt(value, segs, SEX_WORDS[loose(here)])) {
          note(issue.path, `${JSON.stringify(here)} was read as ${JSON.stringify(SEX_WORDS[loose(here)])}.`);
          break;
        }
        // "type": "person" or "dog" on a 2D layer means a character or an animal layer
        if (segs[0] === "layers" && segs.length === 3 && last === "type") {
          const layer = getAt(value, segs.slice(0, -1));
          const word = here.trim().toLowerCase();
          if (isRec(layer) && TYPE_ALIASES[word] === "character") {
            layer.type = "character";
            const character = isRec(layer.character) ? layer.character : {};
            layer.character = { ...personFrom(word), ...character };
            note(issue.path, `The layer type ${JSON.stringify(here)} was read as "character".`);
            break;
          }
          if (isRec(layer) && !choicesIn(issue.fix).some((o) => norm(o) === norm(here)) && resolveAnimal({ animal: word }).request) {
            layer.type = "animal";
            layer.animal ??= word;
            note(issue.path, `The layer type ${JSON.stringify(here)} was read as an "animal" layer.`);
            break;
          }
        }
        const options = choicesIn(issue.fix);
        const hit = options.find((o) => norm(o) === norm(here));
        if (hit && setAt(value, segs, hit)) note(issue.path, `${JSON.stringify(here)} was read as ${JSON.stringify(hit)}.`);
        break;
      }
      case "out-of-range": {
        const m = /is (-?\d+(?:\.\d+)?(?:e[-+]?\d+)?), outside the allowed range (-?\d+(?:\.\d+)?(?:e[-+]?\d+)?) to (-?\d+(?:\.\d+)?(?:e[-+]?\d+)?)/i.exec(issue.message);
        if (!m || typeof here !== "number") break;
        const clamped = Math.min(Number(m[3]), Math.max(Number(m[2]), here));
        if (setAt(value, segs, clamped)) note(issue.path, `${here} is outside ${m[2]} to ${m[3]}, so it was set to ${clamped}.`);
        break;
      }
      case "bad-time": {
        if (typeof here === "string") {
          const n = numberFromText(here);
          if (n !== undefined && n >= 0 && setAt(value, segs, n)) note(issue.path, `${JSON.stringify(here)} was read as ${n} seconds.`);
        }
        break;
      }
      case "keyframes-unordered": {
        // path ends in keyframes[k].time; sort the whole list by time
        const listSegs = segs.slice(0, -2);
        const list = getAt(value, listSegs);
        if (Array.isArray(list) && list.every((k) => isRec(k) && typeof k.time === "number")) {
          list.sort((a, b) => (a as Rec).time as number - ((b as Rec).time as number));
          note(listSegs.reduce<string>((p, s) => (typeof s === "number" ? `${p}[${s}]` : `${p}.${s}`), "$"), "The keyframes were put in time order.");
        }
        break;
      }
      case "bad-property": {
        if (typeof here !== "string") break;
        const options = choicesIn(issue.fix);
        const wanted = PROPERTY_ALIASES[norm(here)] ?? here;
        const hit = options.find((o) => norm(o) === norm(wanted));
        if (hit && setAt(value, segs, hit)) note(issue.path, `${JSON.stringify(here)} was read as ${JSON.stringify(hit)}.`);
        break;
      }
      case "missing-field": {
        // a layer with no type whose other fields say what it is
        if (last === "type" && segs[0] === "layers" && segs.length === 3 && isRec(parent) && parent.type === undefined) {
          const type =
            parent.animal !== undefined ? "animal"
            : parent.character !== undefined || parent.sex !== undefined ? "character"
            : parent.svg !== undefined ? "svg"
            : parent.text !== undefined ? "text"
            : parent.asset !== undefined ? "image"
            : parent.color !== undefined && parent.size !== undefined ? "rect"
            : parent.do !== undefined ? "character"
            : undefined;
          if (type) {
            parent.type = type;
            note(issue.path, `The missing type was read as "${type}".`);
          }
          break;
        }
        // an object, layer or shot with no id: build one from its type
        if (last === "id" && isRec(parent) && parent.id === undefined && (segs[0] === "objects" || segs[0] === "layers" || segs[0] === "shots")) {
          const ids = allIds(value);
          const base = safeId(typeof parent.type === "string" ? parent.type : String(segs[0]).slice(0, -1));
          let n = Number(segs[1]) + 1;
          while (ids.has(`${base}_${n}`)) n++;
          parent.id = `${base}_${n}`;
          note(issue.path, `The missing id was set to "${parent.id}".`);
        }
        break;
      }
      case "bad-id":
      case "duplicate-id": {
        if (typeof here !== "string") break;
        const ids = allIds(value);
        let id = safeId(here);
        if (issue.code === "duplicate-id" || (id !== here && ids.has(id))) {
          let n = 2;
          while (ids.has(`${id}_${n}`)) n++;
          id = `${id}_${n}`.slice(0, 64);
        }
        if (id !== here && setAt(value, segs, id)) {
          if (issue.code === "bad-id") renameReferences(value, here, id);
          note(issue.path, `The id ${JSON.stringify(here)} was renamed ${JSON.stringify(id)}.`);
        }
        break;
      }
      case "unknown-target": {
        if (typeof here !== "string") break;
        const wanted = norm(safeId(here));
        const hit = [...allIds(value)].find((id) => norm(id) === wanted);
        if (hit && hit !== here && setAt(value, segs, hit)) note(issue.path, `${JSON.stringify(here)} was read as the id ${JSON.stringify(hit)}.`);
        break;
      }
      case "svg-no-root": {
        if (typeof here === "string" && /<(path|rect|circle|ellipse|line|polygon|polyline|g|text)\b/i.test(here) && !/<svg\b/i.test(here)) {
          const wrapped = `<svg viewBox="0 0 100 100">${here}</svg>`;
          if (setAt(value, segs, wrapped)) note(issue.path, `The shapes were wrapped in an <svg viewBox="0 0 100 100"> element.`);
        }
        break;
      }
      case "svg-not-xml": {
        if (typeof here === "string" && /<svg\b/i.test(here) && !/<\/svg\s*>\s*$/i.test(here) && /never closed/.test(issue.message)) {
          const fixed = `${here.trimEnd()}</svg>`;
          if (setAt(value, segs, fixed)) note(issue.path, `The closing </svg> was added.`);
        }
        break;
      }
      default:
        break;
    }
  }
  return repairs;
}

/** Fixes that rename or reorder go first so that value fixes see the final names. */
const rank = (issue: SceneIssue): number => (issue.code === "unknown-field" ? 0 : issue.code === "missing-field" || issue.code === "bad-id" || issue.code === "duplicate-id" ? 1 : issue.code === "unknown-target" ? 3 : 2);

// ---- JSON text itself --------------------------------------------------------------------------

/** Text that stops part way (a model that ran out of room): the unfinished last item is dropped and the open brackets closed. */
export function closeCutOffJson(text: string): string {
  const open: string[] = [];
  let inString = false;
  let escaped = false;
  /** The last place a whole value ended, and what was still open there. */
  let safe = 0;
  let safeOpen: string[] = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === "{" || ch === "[") open.push(ch === "{" ? "}" : "]");
    else if (ch === "}" || ch === "]") {
      if (open.pop() !== ch) return text;
      safe = i + 1;
      safeOpen = [...open];
    } else if (ch === ",") {
      safe = i;
      safeOpen = [...open];
    }
  }
  if (open.length === 0) return text;
  const closed = (head: string, still: readonly string[]) => head + [...still].reverse().join("");
  // a cut between two values loses nothing; one inside a value (half a word, half a number) drops that value
  if (!inString && /(?:["\]}]|\btrue|\bfalse|\bnull)\s*$/.test(text)) {
    const whole = closed(text, open);
    try {
      JSON.parse(whole);
      return whole;
    } catch {
      /* it stopped between a name and its value */
    }
  }
  return closed(text.slice(0, safe), safeOpen);
}

/** Raw line breaks and tabs inside a quoted string (an SVG pasted on several lines, say) become spaces. */
export function escapeControlCharacters(text: string): string {
  let out = "";
  let inString = false;
  let escaped = false;
  for (const ch of text) {
    if (inString) {
      if (escaped) { escaped = false; out += ch; continue; }
      if (ch === "\\") { escaped = true; out += ch; continue; }
      if (ch === '"') { inString = false; out += ch; continue; }
      out += ch === "\n" || ch === "\r" || ch === "\t" ? " " : ch;
      continue;
    }
    if (ch === '"') inString = true;
    out += ch;
  }
  return out;
}

/** `"svg": "<svg viewBox="0 0 10 10">...</svg>"`: the quotes inside the drawing become single quotes. */
export function fixSvgQuotes(text: string): string {
  return text.replace(/("svg"\s*:\s*")([\s\S]*?<\/svg\s*>)(\s*")/gi, (_whole, open: string, body: string, close: string) => {
    const inner = body.replace(/\\"/g, "\u0000").replace(/"/g, "'").replace(/\u0000/g, "'");
    return `${open}${inner}${close}`;
  });
}

/** Single-quoted strings, unquoted keys and Python's True/False/None, as plain JSON. */
export function looseToStrictJson(text: string): string {
  let out = "";
  let i = 0;
  const n = text.length;
  const lastSignificant = (): string => {
    for (let k = out.length - 1; k >= 0; k--) if (!/\s/.test(out[k])) return out[k];
    return "";
  };
  while (i < n) {
    const ch = text[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < n && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (ch === "'") {
      let j = i + 1;
      let s = "";
      while (j < n && text[j] !== "'") {
        if (text[j] === "\\" && j + 1 < n) {
          s += text[j + 1] === "'" ? "'" : `\\${text[j + 1]}`;
          j += 2;
        } else {
          s += text[j] === '"' ? '\\"' : text[j];
          j++;
        }
      }
      out += `"${s}"`;
      i = j + 1;
    } else if (/[A-Za-z_]/.test(ch)) {
      let j = i;
      while (j < n && /[\w$]/.test(text[j])) j++;
      const word = text.slice(i, j);
      let k = j;
      while (k < n && /\s/.test(text[k])) k++;
      const prev = lastSignificant();
      if (text[k] === ":" && (prev === "{" || prev === ",")) out += `"${word}"`;
      else if (word === "True") out += "true";
      else if (word === "False") out += "false";
      else if (word === "None" || word === "undefined") out += "null";
      else out += word;
      i = j;
    } else {
      out += ch;
      i++;
    }
  }
  return out;
}

/** Tries the text-level fixes, one after another, until the text is valid JSON. */
function readJsonLeniently(body: string): { value: Json; notes: string[] } | undefined {
  const attempts: Array<[string, (t: string) => string]> = [
    ["Line breaks inside quoted text were turned into spaces.", escapeControlCharacters],
    ["Double quotes inside the SVG drawing were changed to single quotes.", (t) => escapeControlCharacters(fixSvgQuotes(t))],
    ["Single quotes, unquoted names or Python-style True/False/None were written as JSON.", (t) => escapeControlCharacters(looseToStrictJson(fixSvgQuotes(t)))],
    ["The scene was cut off part way, so the open brackets were closed. If something is missing, ask for the whole scene again.", (t) => closeCutOffJson(cleanSceneJsonText(escapeControlCharacters(looseToStrictJson(fixSvgQuotes(t)))))],
  ];
  for (const [message, fix] of attempts) {
    try {
      return { value: JSON.parse(cleanSceneJsonText(fix(body))), notes: [message] };
    } catch {
      /* try the next one */
    }
  }
  return undefined;
}

/** A whole list written without the surrounding scene, or the scene wrapped in one more object. */
function shapeFix(value: Json, repairs: SceneRepair[]): Json {
  if (Array.isArray(value) && value.length > 0 && value.every((v) => isRec(v) && typeof v.type === "string")) {
    repairs.push({ path: "$", message: "A bare list was read as the scene's objects." });
    return { version: "1.1", objects: value };
  }
  if (isRec(value) && Object.keys(value).length === 1) {
    const only = Object.keys(value)[0];
    const inner = value[only];
    if ((only === "scene" || only === "scene_json" || only === "sceneJson") && isRec(inner)) {
      repairs.push({ path: "$", message: `The scene was inside a "${only}" wrapper, which was removed.` });
      return inner;
    }
  }
  return value;
}

const MAX_ROUNDS = 6;

/**
 * Reads scene text, repairing the common slips of weaker AI models. A clean scene comes back exactly as `parseScene` returns it.
 * Every change made is returned in `repairs` and as a "repaired" warning among the issues.
 */
export function parseSceneLenient(text: string, options: ValidateOptions = {}): LenientResult {
  const strict = parseScene(text, options);
  // with the built-in type names known, a type the app does not have shows up as a warning that a fix can act on
  const probeOptions: ValidateOptions = { ...options, knownTypes: options.knownTypes ?? BUILDER_TYPES };
  const fixable = (r: ValidationResult): boolean => r.issues.some((i) => i.code === "unknown-field" || i.code === "unknown-type");
  if (strict.ok && !fixable(strict) && !fixable(parseScene(text, probeOptions))) return { ...strict, repairs: [] };

  const repairs: SceneRepair[] = [];
  let value: Json;
  const body = cleanSceneJsonText(typeof text === "string" ? text : "");
  if (strict.issues.some((i) => i.code === "bad-json")) {
    const read = body === "" ? undefined : readJsonLeniently(body);
    if (!read) return { ...strict, repairs: [] };
    value = read.value;
    for (const message of read.notes) repairs.push({ path: "$", message });
  } else {
    try {
      value = JSON.parse(body);
    } catch {
      return { ...strict, repairs: [] };
    }
  }
  if (strict.issues.some((i) => i.code === "too-large" || i.code === "empty")) return { ...strict, repairs: [] };

  value = shapeFix(value, repairs);
  if (isRec(value)) storyShapes(value, repairs);
  if (isRec(value)) {
    // top-level names written some other way ("entities" for "objects")
    for (const [alias, canonical] of Object.entries(ALIASES.top)) {
      // "light" and "animation" are also fine as single names, so they are only renamed when they hold a list
      const wrongName = alias in value && !(canonical in value) && (alias !== "light" && alias !== "animation" || Array.isArray(value[alias]));
      if (!wrongName) continue;
      value[canonical] = value[alias];
      delete value[alias];
      repairs.push({ path: `$.${alias}`, message: `"${alias}" was read as "${canonical}".` });
    }
  }

  let result = validateScene(value, probeOptions);
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const made = applyFixes(value, result.issues);
    if (made.length === 0) break;
    repairs.push(...made);
    result = validateScene(value, probeOptions);
  }
  if (repairs.length === 0) return { ...strict, repairs: [] };

  // what is left is judged the way the app would have judged it, then what was changed is added as warnings
  const final = validateScene(value, options);
  const notes: SceneIssue[] = repairs.map((r) => ({ severity: "warning", code: "repaired", path: r.path, message: r.message, fix: "Write it that way next time so nothing needs to be guessed." }));
  const left = [...final.issues.filter((i) => i.severity === "error"), ...final.issues.filter((i) => i.severity !== "error")];
  return { ...final, issues: [...left, ...notes], repairs, repairedJson: JSON.stringify(value, null, 2) };
}
