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
  object: { ...COMMON_VEC, rot: "rotation", euler: "rotation", orientation: "rotation", scl: "scale", colour: "color", fill: "color", kind: "type", shape: "type", geometry: "type", name: "id", label: "text", content: "text", properties: "params", options: "params", settings: "params", config: "params", attributes: "params", animation: "clip", animationName: "clip", model: "asset", opacityValue: "opacity", hidden: "visible" },
  layer: { ...COMMON_VEC, colour: "color", fill: "color", kind: "type", name: "id", content: "text", label: "text", rot: "rotation", angle: "rotation", alpha: "opacity", src: "asset", image: "asset", drawing: "svg", vector: "svg", parallax: "depth", z: "depth", zindex: "depth" },
  shot: { ...COMMON_VEC, target: "lookAt", look_at: "lookAt", name: "id", from: "start", at: "start" },
  animation: { object: "target", id: "target", name: "target", node: "target", entity: "target", prop: "property", attribute: "property", field: "property", keys: "keyframes", frames: "keyframes", keyframe: "keyframes", ease: "easing", repeat: "loop" },
  keyframe: { t: "time", at: "time", seconds: "time", sec: "time", s: "time", v: "value", val: "value", to: "value", values: "value", ease: "easing" },
  dialogue: { who: "speaker", character: "speaker", name: "speaker", actor: "speaker", line: "text", says: "text", words_text: "text", time: "start", at: "start" },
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
          const n = numberFromText(here);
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
        // an object or layer with no id: build one from its type
        if (last === "id" && isRec(parent) && parent.id === undefined && (segs[0] === "objects" || segs[0] === "layers")) {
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
