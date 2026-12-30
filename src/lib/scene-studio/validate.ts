import { directScene, personDefaults } from "./direct.ts";
import { ACTIONS, CARTOONS, CONTROLS, LOOKS, OUTFITS } from "./character-kit/index.ts";
import {
  CAMERA_PROPERTIES,
  CAMERA_TARGET,
  CAMERA_TYPES,
  CAPTION_PLACEMENTS,
  CAPTION_STYLES,
  DEFAULT_PHYSICS_MATERIAL,
  EASINGS,
  ENVIRONMENT_PRESETS,
  EXPORT_FORMATS,
  FONTS,
  ID_PATTERN,
  LAYER_PLANES,
  LAYER_PROPERTIES,
  LAYER_TYPES,
  LIGHT_TYPES,
  LIMITS,
  LOOK_DIMENSIONS,
  LOOK_LINE_WEIGHT,
  LOOK_PRESETS,
  LOOK_PRESET_DEFAULTS,
  MOTION_PRESETS,
  OBJECT_PROPERTIES,
  PAPER_PRESETS,
  PHYSICS_BODIES,
  QUALITIES,
  ROTATION_ORDERS,
  SCENE_FORMAT_VERSION,
  SHA256_PATTERN,
  SIM_FILE_PATTERN,
  TONE_MAPPINGS,
  VISEMES,
} from "./constants.ts";
import { DEPTH_ALIASES, DEPTH_MOVES, CAPTION_POSITIONS, MEDIA_FITS, MEDIA_KINDS, MEDIA_MOTIONS, MEDIA_RANGES, MEDIA_TRANSITIONS, RESTYLE_ALIASES, RESTYLE_NAMES, SEQUENCE_DEFAULTS, SEQUENCE_PLANES } from "./media-types.ts";
import type { DepthMove, RestyleName, SceneBeat, SceneDepth, SceneMedia, SceneRestyle, SceneSequence } from "./media-types.ts";
import { fitSvg, parseSvg } from "./svg-subset.ts";
import type { SvgDoc } from "./svg-subset.ts";
import { resolveAnimal } from "./kits/animals.ts";
import type {
  AnimationTrack,
  AudioTrack,
  CaptionSettings,
  DialogueLine,
  DialogueViseme,
  DialogueWord,
  Easing,
  ExportSettings,
  Keyframe,
  MaterialSettings,
  ParamValue,
  PhysicsSettings,
  Scene,
  SceneCamera,
  SceneEnvironment,
  SceneIssue,
  LayerCharacter,
  SceneLayer,
  SceneLight,
  SceneLook,
  SceneObject,
  ScenePost,
  SceneSettings,
  SceneShot,
  SimReference,
  TrackValue,
  ValidateOptions,
  ValidationResult,
  Vec2,
  Vec3,
  Vec4,
  VoiceSetting,
} from "./types.ts";

type Rec = Record<string, unknown>;

const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const has = (o: Rec, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

class Ctx {
  issues: SceneIssue[] = [];
  opts: ValidateOptions;
  /** Objects, layers and shots share one id space so an animation target is never ambiguous. */
  ids = new Map<string, "object" | "layer" | "shot">();
  constructor(opts: ValidateOptions) {
    this.opts = opts;
  }
  /** Validate an id and reserve it. Returns false (after reporting) when it cannot be used. */
  claimId(id: string, kind: "object" | "layer" | "shot", path: string): boolean {
    if (!ID_PATTERN.test(id)) {
      this.error("bad-id", path, `The id "${id}" must start with a letter and use only letters, digits, "_" or "-".`, `Rename it, for example "hero_1".`);
      return false;
    }
    if (id === CAMERA_TARGET) {
      this.error("reserved-id", path, `"camera" is reserved for the scene camera.`, `Pick a different id.`);
      return false;
    }
    if (this.ids.has(id)) {
      this.error("duplicate-id", path, `Another ${this.ids.get(id)} already uses the id "${id}".`, `Give each object, layer and shot its own id.`);
      return false;
    }
    this.ids.set(id, kind);
    return true;
  }
  error(code: string, path: string, message: string, fix: string) {
    this.issues.push({ severity: "error", code, path, message, fix });
  }
  warn(code: string, path: string, message: string, fix: string) {
    this.issues.push({ severity: "warning", code, path, message, fix });
  }
  get failed() {
    return this.issues.some((i) => i.severity === "error");
  }
}

function describe(v: unknown): string {
  if (v === null) return "null";
  if (Array.isArray(v)) return "a list";
  if (typeof v === "string") return `the text "${v.length > 24 ? `${v.slice(0, 24)}…` : v}"`;
  return `${typeof v === "object" ? "an object" : `the ${typeof v} ${String(v)}`}`;
}

/** Warn about fields this version does not know, then ignore them. */
function checkKnown(ctx: Ctx, o: Rec, path: string, known: readonly string[]) {
  for (const key of Object.keys(o)) {
    if (!known.includes(key)) {
      ctx.warn("unknown-field", `${path}.${key}`, `"${key}" is not a field Scene Studio understands, so it was ignored.`, `Remove "${key}" or check its spelling.`);
    }
  }
}

function num(ctx: Ctx, o: Rec, key: string, path: string, def: number, min: number, max: number, integer = false): number {
  if (!has(o, key) || o[key] === undefined) return def;
  const v = o[key];
  const p = `${path}.${key}`;
  if (!isNum(v)) {
    ctx.error("wrong-type", p, `"${key}" must be a number but ${describe(v)} was given.`, `Set "${key}" to a number between ${min} and ${max}.`);
    return def;
  }
  if (integer && !Number.isInteger(v)) {
    ctx.error("not-integer", p, `"${key}" must be a whole number but ${v} was given.`, `Use a whole number between ${min} and ${max}.`);
    return def;
  }
  if (v < min || v > max) {
    ctx.error("out-of-range", p, `"${key}" is ${v}, outside the allowed range ${min} to ${max}.`, `Use a value between ${min} and ${max}.`);
    return def;
  }
  return v;
}

function bool(ctx: Ctx, o: Rec, key: string, path: string, def: boolean): boolean {
  if (!has(o, key) || o[key] === undefined) return def;
  if (typeof o[key] !== "boolean") {
    ctx.error("wrong-type", `${path}.${key}`, `"${key}" must be true or false but ${describe(o[key])} was given.`, `Use true or false.`);
    return def;
  }
  return o[key] as boolean;
}

function str(ctx: Ctx, o: Rec, key: string, path: string, max: number): string | undefined {
  if (!has(o, key) || o[key] === undefined) return undefined;
  const v = o[key];
  if (typeof v !== "string") {
    ctx.error("wrong-type", `${path}.${key}`, `"${key}" must be text but ${describe(v)} was given.`, `Wrap the value in quotes.`);
    return undefined;
  }
  if (v.length > max) {
    ctx.error("too-long", `${path}.${key}`, `"${key}" is ${v.length} characters; the limit is ${max}.`, `Shorten it to ${max} characters or fewer.`);
    return undefined;
  }
  return v;
}

function oneOf<T extends string>(ctx: Ctx, o: Rec, key: string, path: string, allowed: readonly T[], def: T): T {
  if (!has(o, key) || o[key] === undefined) return def;
  const v = o[key];
  if (typeof v !== "string" || !allowed.includes(v as T)) {
    ctx.error("bad-choice", `${path}.${key}`, `"${key}" is ${describe(v)}, which is not an option.`, `Use one of: ${allowed.map((a) => `"${a}"`).join(", ")}.`);
    return def;
  }
  return v as T;
}

/** Like oneOf, for a field that has no default: absent gives undefined. */
function optionalOneOf<T extends string>(ctx: Ctx, o: Rec, key: string, path: string, allowed: readonly T[]): T | undefined {
  if (!has(o, key) || o[key] === undefined) return undefined;
  const v = o[key];
  if (typeof v !== "string" || !allowed.includes(v as T)) {
    ctx.error("bad-choice", `${path}.${key}`, `"${key}" is ${describe(v)}, which is not an option.`, `Use one of: ${allowed.map((a) => `"${a}"`).join(", ")}.`);
    return undefined;
  }
  return v as T;
}

/** "#abc" and "#aabbcc" are accepted and normalised to lower-case 6-digit hex. */
function normalizeColor(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const m = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(v);
  if (!m) return null;
  const h = m[1].toLowerCase();
  return `#${h.length === 3 ? [...h].map((c) => c + c).join("") : h}`;
}

function color(ctx: Ctx, o: Rec, key: string, path: string, def: string): string;
function color(ctx: Ctx, o: Rec, key: string, path: string, def: undefined): string | undefined;
function color(ctx: Ctx, o: Rec, key: string, path: string, def: string | undefined): string | undefined {
  if (!has(o, key) || o[key] === undefined) return def;
  const c = normalizeColor(o[key]);
  if (!c) {
    ctx.error("bad-color", `${path}.${key}`, `"${key}" must be a hex colour like "#ffd400" but ${describe(o[key])} was given.`, `Write the colour as # followed by 6 hex digits, for example "#f4b942".`);
    return def;
  }
  return c;
}

function vec3Raw(ctx: Ctx, v: unknown, path: string, name: string): Vec3 | null {
  if (!Array.isArray(v) || v.length !== 3 || !v.every(isNum)) {
    ctx.error("bad-vector", path, `"${name}" must be a list of exactly 3 numbers [x, y, z] but ${describe(v)} was given.`, `Write ${name} as [x, y, z], for example [0, 1, 0].`);
    return null;
  }
  if (v.some((n: number) => Math.abs(n) > LIMITS.maxCoordinate)) {
    ctx.error("out-of-range", path, `"${name}" has a value beyond ±${LIMITS.maxCoordinate}.`, `Keep every value within ±${LIMITS.maxCoordinate}.`);
    return null;
  }
  return [v[0], v[1], v[2]];
}

function vec2Raw(ctx: Ctx, v: unknown, path: string, name: string): Vec2 | null {
  if (!Array.isArray(v) || v.length !== 2 || !v.every(isNum)) {
    ctx.error("bad-vector", path, `"${name}" must be a list of exactly 2 numbers [x, y] but ${describe(v)} was given.`, `Write ${name} as [x, y], for example [540, 960].`);
    return null;
  }
  if (v.some((n: number) => Math.abs(n) > LIMITS.maxCoordinate)) {
    ctx.error("out-of-range", path, `"${name}" has a value beyond ±${LIMITS.maxCoordinate}.`, `Keep every value within ±${LIMITS.maxCoordinate}.`);
    return null;
  }
  return [v[0], v[1]];
}

function vec2(ctx: Ctx, o: Rec, key: string, path: string, def: Vec2): Vec2 {
  if (!has(o, key) || o[key] === undefined) return [...def] as Vec2;
  return vec2Raw(ctx, o[key], `${path}.${key}`, key) ?? ([...def] as Vec2);
}

/** A single number is shorthand for a uniform 2D scale. */
function scale2Value(ctx: Ctx, v: unknown, path: string, name: string): Vec2 | null {
  if (isNum(v)) {
    if (Math.abs(v) > LIMITS.maxCoordinate) {
      ctx.error("out-of-range", path, `"${name}" is beyond ±${LIMITS.maxCoordinate}.`, `Use a smaller scale.`);
      return null;
    }
    return [v, v];
  }
  return vec2Raw(ctx, v, path, name);
}

/** Quaternions are normalised on the way in, so every platform starts from a unit rotation. */
function quatRaw(ctx: Ctx, v: unknown, path: string, name: string): Vec4 | null {
  if (!Array.isArray(v) || v.length !== 4 || !v.every(isNum)) {
    ctx.error("bad-vector", path, `"${name}" must be a list of exactly 4 numbers [x, y, z, w] but ${describe(v)} was given.`, `Write it as [x, y, z, w], for example [0, 0, 0, 1] for no rotation.`);
    return null;
  }
  const len = Math.hypot(v[0], v[1], v[2], v[3]);
  if (len < 1e-9) {
    ctx.error("bad-quaternion", path, `"${name}" is all zeros, which is not a rotation.`, `Use [0, 0, 0, 1] for no rotation.`);
    return null;
  }
  return [v[0] / len, v[1] / len, v[2] / len, v[3] / len];
}

function vec3(ctx: Ctx, o: Rec, key: string, path: string, def: Vec3): Vec3 {
  if (!has(o, key) || o[key] === undefined) return [...def] as Vec3;
  return vec3Raw(ctx, o[key], `${path}.${key}`, key) ?? ([...def] as Vec3);
}

/** A single number is shorthand for a uniform vector. */
function scaleValue(ctx: Ctx, v: unknown, path: string, name: string): Vec3 | null {
  if (isNum(v)) {
    if (Math.abs(v) > LIMITS.maxCoordinate) {
      ctx.error("out-of-range", path, `"${name}" is beyond ±${LIMITS.maxCoordinate}.`, `Use a smaller scale.`);
      return null;
    }
    return [v, v, v];
  }
  return vec3Raw(ctx, v, path, name);
}

/** Assets are library names or uploaded file names only; remote URLs are never fetched. */
function checkAssetRef(ctx: Ctx, value: string, path: string): boolean {
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value) || value.startsWith("//")) {
    ctx.error("remote-asset", path, `"${value}" is a web address. Scene Studio never downloads from the internet.`, `Use a library asset name such as "library/tree_oak", or the name of a file the user uploads.`);
    return false;
  }
  if (value.includes("\\") || value.startsWith("/") || value.split("/").some((p) => p === "..") || value.includes("\0")) {
    ctx.error("unsafe-asset-path", path, `"${value}" is not a safe asset name.`, `Use a plain name such as "library/tree_oak" or "my-model.glb" with no "..", leading "/" or backslashes.`);
    return false;
  }
  return true;
}

function readSettings(ctx: Ctx, input: unknown): SceneSettings {
  const o = isRec(input) ? input : {};
  if (input !== undefined && !isRec(input)) ctx.error("wrong-type", "$.settings", `"settings" must be an object but ${describe(input)} was given.`, `Write settings as { "width": 1080, "height": 1920, "fps": 30, "duration": 8 }.`);
  checkKnown(ctx, o, "$.settings", ["width", "height", "fps", "duration", "background", "seed"]);
  const s: SceneSettings = {
    width: num(ctx, o, "width", "$.settings", 1080, LIMITS.minDimension, LIMITS.maxDimension, true),
    height: num(ctx, o, "height", "$.settings", 1920, LIMITS.minDimension, LIMITS.maxDimension, true),
    fps: num(ctx, o, "fps", "$.settings", 30, 1, LIMITS.maxFps, true),
    duration: num(ctx, o, "duration", "$.settings", 8, 0.1, LIMITS.maxDurationSeconds),
    background: color(ctx, o, "background", "$.settings", "#101826"),
    seed: num(ctx, o, "seed", "$.settings", 1, 0, 4_294_967_295, true),
  };
  const frames = Math.round(s.fps * s.duration);
  if (frames > LIMITS.maxFrames) {
    ctx.error("too-many-frames", "$.settings.duration", `${s.duration}s at ${s.fps} fps is ${frames} frames; the limit is ${LIMITS.maxFrames}.`, `Shorten "duration" or lower "fps" so that fps × duration is at most ${LIMITS.maxFrames}.`);
  }
  return s;
}

function readCameraAt(ctx: Ctx, input: unknown, path: string, extraKeys: readonly string[] = []): SceneCamera {
  const o = isRec(input) ? input : {};
  if (input !== undefined && !isRec(input)) ctx.error("wrong-type", path, `"camera" must be an object but ${describe(input)} was given.`, `Write camera as { "position": [0, 2, 8], "lookAt": [0, 1, 0] }.`);
  checkKnown(ctx, o, path, ["type", "position", "lookAt", "fov", "shake", ...extraKeys]);
  let shake = { amount: 0, speed: 4 };
  if (has(o, "shake") && o.shake !== undefined) {
    const sk = o.shake;
    if (!isRec(sk)) ctx.error("wrong-type", `${path}.shake`, `"shake" must be an object but ${describe(sk)} was given.`, `Write shake as { "amount": 0.3, "speed": 4 }.`);
    else {
      checkKnown(ctx, sk, `${path}.shake`, ["amount", "speed"]);
      shake = { amount: num(ctx, sk, "amount", `${path}.shake`, 0, 0, 1), speed: num(ctx, sk, "speed", `${path}.shake`, 4, 0.1, 20) };
    }
  }
  const cam: SceneCamera = {
    type: oneOf(ctx, o, "type", path, CAMERA_TYPES, "perspective"),
    position: vec3(ctx, o, "position", path, [0, 2, 8]),
    lookAt: vec3(ctx, o, "lookAt", path, [0, 1, 0]),
    fov: num(ctx, o, "fov", path, 45, 10, 120),
    shake,
  };
  if (cam.position.every((n, i) => n === cam.lookAt[i])) {
    ctx.error("camera-degenerate", path, `The camera position and lookAt are the same point, so it has no direction.`, `Move "position" away from "lookAt".`);
  }
  return cam;
}

function readCamera(ctx: Ctx, input: unknown): SceneCamera {
  return readCameraAt(ctx, input, "$.camera");
}

/** Shots are cameras with a start time. From `start` until the next shot they replace the base camera (a hard cut). */
function readShots(ctx: Ctx, input: unknown, duration: number): SceneShot[] {
  if (input === undefined) return [];
  if (!Array.isArray(input)) {
    ctx.error("wrong-type", "$.shots", `"shots" must be a list but ${describe(input)} was given.`, `Write shots as [{ "id": "wide", "start": 0, "position": [0, 2, 8] }].`);
    return [];
  }
  if (input.length > LIMITS.maxShots) {
    ctx.error("too-many", "$.shots", `There are ${input.length} shots; the limit is ${LIMITS.maxShots}.`, `Remove shots until ${LIMITS.maxShots} or fewer remain.`);
    return [];
  }
  const out: SceneShot[] = [];
  input.forEach((item, i) => {
    const path = `$.shots[${i}]`;
    if (!isRec(item)) {
      ctx.error("wrong-type", path, `Each shot must be an object but ${describe(item)} was given.`, `Write a shot as { "id": "wide", "start": 0, "position": [0, 2, 8], "lookAt": [0, 1, 0] }.`);
      return;
    }
    const cam = readCameraAt(ctx, item, path, ["id", "start"]);
    const id = str(ctx, item, "id", path, LIMITS.maxIdLength);
    if (id === undefined) {
      if (!has(item, "id")) ctx.error("missing-field", `${path}.id`, `This shot has no "id".`, `Give every shot an id such as "closeup" so it can be animated.`);
      return;
    }
    if (!ctx.claimId(id, "shot", `${path}.id`)) return;
    const start = num(ctx, item, "start", path, 0, 0, LIMITS.maxDurationSeconds);
    if (start >= duration) ctx.warn("shot-after-end", `${path}.start`, `Shot "${id}" starts at ${start}s, after the scene ends at ${duration}s, so it will never be seen.`, `Start it earlier or lengthen "settings.duration".`);
    out.push({ ...cam, id, start });
  });
  out.sort((a, b) => a.start - b.start);
  return out;
}

function readEnvironment(ctx: Ctx, input: unknown): SceneEnvironment {
  const o = isRec(input) ? input : {};
  if (input !== undefined && !isRec(input)) ctx.error("wrong-type", "$.environment", `"environment" must be an object but ${describe(input)} was given.`, `Write environment as { "preset": "night", "fog": { "density": 0.05 } }.`);
  checkKnown(ctx, o, "$.environment", ["preset", "intensity", "hdri", "skybox", "fog"]);
  let fog = { color: "#8a9bb0", density: 0 };
  if (has(o, "fog") && o.fog !== undefined) {
    if (!isRec(o.fog)) ctx.error("wrong-type", "$.environment.fog", `"fog" must be an object but ${describe(o.fog)} was given.`, `Write fog as { "color": "#8a9bb0", "density": 0.05 }.`);
    else {
      checkKnown(ctx, o.fog, "$.environment.fog", ["color", "density"]);
      fog = { color: color(ctx, o.fog, "color", "$.environment.fog", "#8a9bb0"), density: num(ctx, o.fog, "density", "$.environment.fog", 0, 0, 1) };
    }
  }
  const env: SceneEnvironment = {
    preset: oneOf(ctx, o, "preset", "$.environment", ENVIRONMENT_PRESETS, "studio"),
    intensity: num(ctx, o, "intensity", "$.environment", 1, 0, 5),
    skybox: bool(ctx, o, "skybox", "$.environment", false),
    fog,
  };
  const hdri = str(ctx, o, "hdri", "$.environment", 200);
  if (hdri !== undefined && checkAssetRef(ctx, hdri, "$.environment.hdri")) env.hdri = hdri;
  return env;
}

function readPost(ctx: Ctx, input: unknown): ScenePost {
  const o = isRec(input) ? input : {};
  if (input !== undefined && !isRec(input)) ctx.error("wrong-type", "$.post", `"post" must be an object but ${describe(input)} was given.`, `Write post as { "bloom": 0.6, "vignette": 0.3 }.`);
  checkKnown(ctx, o, "$.post", ["bloom", "bloomThreshold", "vignette", "grain", "depthOfField", "focusDistance", "toneMapping", "exposure", "contrast", "saturation"]);
  return {
    bloom: num(ctx, o, "bloom", "$.post", 0, 0, 3),
    bloomThreshold: num(ctx, o, "bloomThreshold", "$.post", 0.8, 0, 1),
    vignette: num(ctx, o, "vignette", "$.post", 0, 0, 1),
    grain: num(ctx, o, "grain", "$.post", 0, 0, 1),
    depthOfField: num(ctx, o, "depthOfField", "$.post", 0, 0, 1),
    focusDistance: num(ctx, o, "focusDistance", "$.post", 8, 0.1, 1000),
    toneMapping: oneOf(ctx, o, "toneMapping", "$.post", TONE_MAPPINGS, "aces"),
    exposure: num(ctx, o, "exposure", "$.post", 1, 0.1, 4),
    contrast: num(ctx, o, "contrast", "$.post", 1, 0.5, 2),
    saturation: num(ctx, o, "saturation", "$.post", 1, 0, 2),
  };
}

function readLights(ctx: Ctx, input: unknown): SceneLight[] {
  if (input === undefined) return [{ type: "sun", intensity: 1, color: "#ffffff", position: [0, 5, 0], direction: [-0.4, -1, -0.3] }];
  if (!Array.isArray(input)) {
    ctx.error("wrong-type", "$.lights", `"lights" must be a list but ${describe(input)} was given.`, `Write lights as [{ "type": "sun", "intensity": 1.2 }].`);
    return [];
  }
  if (input.length > LIMITS.maxLights) {
    ctx.error("too-many", "$.lights", `There are ${input.length} lights; the limit is ${LIMITS.maxLights}.`, `Remove lights until ${LIMITS.maxLights} or fewer remain.`);
    return [];
  }
  const out: SceneLight[] = [];
  input.forEach((item, i) => {
    const path = `$.lights[${i}]`;
    if (!isRec(item)) {
      ctx.error("wrong-type", path, `Each light must be an object but ${describe(item)} was given.`, `Write a light as { "type": "sun", "intensity": 1.2 }.`);
      return;
    }
    checkKnown(ctx, item, path, ["type", "intensity", "color", "position", "direction"]);
    out.push({
      type: oneOf(ctx, item, "type", path, LIGHT_TYPES, "sun"),
      intensity: num(ctx, item, "intensity", path, 1, 0, 20),
      color: color(ctx, item, "color", path, "#ffffff"),
      position: vec3(ctx, item, "position", path, [0, 5, 0]),
      direction: vec3(ctx, item, "direction", path, [-0.4, -1, -0.3]),
    });
  });
  return out;
}

const isParamList = (v: unknown): v is (string | number)[] =>
  Array.isArray(v) && v.length <= LIMITS.maxParamListItems && v.every((x) => isNum(x) || (typeof x === "string" && x.length <= LIMITS.maxParamListItemLength));

function readParams(ctx: Ctx, input: unknown, path: string): Record<string, ParamValue> {
  const out: Record<string, ParamValue> = {};
  if (input === undefined) return out;
  if (!isRec(input)) {
    ctx.error("wrong-type", path, `"params" must be an object but ${describe(input)} was given.`, `Write params as { "height": 1.7 }.`);
    return out;
  }
  const keys = Object.keys(input);
  if (keys.length > LIMITS.maxParams) {
    ctx.error("too-many", path, `"params" has ${keys.length} entries; the limit is ${LIMITS.maxParams}.`, `Keep at most ${LIMITS.maxParams} parameters.`);
    return out;
  }
  for (const k of keys) {
    if (UNSAFE_KEYS.has(k)) continue;
    const v = input[k];
    if (typeof v === "string" && v.length <= LIMITS.maxTextLength || typeof v === "boolean" || isNum(v) || isParamList(v)) out[k] = v as ParamValue;
    else ctx.error("wrong-type", `${path}.${k}`, `Parameter "${k}" must be a number, text, true/false, or a short flat list of numbers or text.`, `Use a simple value for "${k}", for example 3, "oak", true or [1, 2, 3].`);
  }
  return out;
}

function readMaterial(ctx: Ctx, input: unknown, path: string): MaterialSettings | undefined {
  if (input === undefined) return undefined;
  if (!isRec(input)) {
    ctx.error("wrong-type", path, `"material" must be an object but ${describe(input)} was given.`, `Write material as { "metallic": 0, "roughness": 0.6 }.`);
    return undefined;
  }
  checkKnown(ctx, input, path, ["metallic", "roughness", "emissive", "emissiveIntensity", "texture", "doubleSided"]);
  const m: MaterialSettings = {
    metallic: num(ctx, input, "metallic", path, 0, 0, 1),
    roughness: num(ctx, input, "roughness", path, 0.6, 0, 1),
    emissiveIntensity: num(ctx, input, "emissiveIntensity", path, 1, 0, 20),
    doubleSided: bool(ctx, input, "doubleSided", path, false),
  };
  const emissive = color(ctx, input, "emissive", path, undefined);
  if (emissive !== undefined) m.emissive = emissive;
  const texture = str(ctx, input, "texture", path, 200);
  if (texture !== undefined && checkAssetRef(ctx, texture, `${path}.texture`)) m.texture = texture;
  return m;
}

function readPhysics(ctx: Ctx, input: unknown, path: string): PhysicsSettings | undefined {
  if (input === undefined) return undefined;
  if (!isRec(input)) {
    ctx.error("wrong-type", path, `"physics" must be an object but ${describe(input)} was given.`, `Write physics as { "body": "dynamic", "material": "wood" }.`);
    return undefined;
  }
  checkKnown(ctx, input, path, ["body", "material", "velocity"]);
  const name = str(ctx, input, "material", path, LIMITS.maxNameLength);
  let material = DEFAULT_PHYSICS_MATERIAL;
  if (name !== undefined) {
    if (/^[A-Za-z][A-Za-z0-9_-]*$/.test(name)) material = name.toLowerCase();
    else ctx.error("bad-name", `${path}.material`, `The material name "${name}" must start with a letter and use only letters, digits, "_" or "-".`, `Use a material name such as "wood", "iron" or "rubber".`);
  }
  return { body: oneOf(ctx, input, "body", path, PHYSICS_BODIES, "dynamic"), material, velocity: vec3(ctx, input, "velocity", path, [0, 0, 0]) };
}

function readLayerPhysics(ctx: Ctx, input: unknown, path: string): SceneLayer["physics"] {
  if (input === undefined) return undefined;
  if (!isRec(input)) {
    ctx.error("wrong-type", path, `"physics" must be an object but ${describe(input)} was given.`, `Write physics as { "body": "dynamic", "velocity": [200, 0] }.`);
    return undefined;
  }
  checkKnown(ctx, input, path, ["body", "velocity", "gravity", "bounce", "friction"]);
  return {
    body: oneOf(ctx, input, "body", path, PHYSICS_BODIES, "dynamic"),
    velocity: vec2(ctx, input, "velocity", path, [0, 0]),
    gravity: num(ctx, input, "gravity", path, 2400, 0, 20000),
    bounce: num(ctx, input, "bounce", path, 0.35, 0, 1),
    friction: num(ctx, input, "friction", path, 0.6, 0, 1),
  };
}

function readObjects(ctx: Ctx, input: unknown): SceneObject[] {
  if (input === undefined) return [];
  if (!Array.isArray(input)) {
    ctx.error("wrong-type", "$.objects", `"objects" must be a list but ${describe(input)} was given.`, `Write objects as [{ "id": "hero", "type": "character" }].`);
    return [];
  }
  if (input.length > LIMITS.maxObjects) {
    ctx.error("too-many", "$.objects", `There are ${input.length} objects; the limit is ${LIMITS.maxObjects}.`, `Remove objects until ${LIMITS.maxObjects} or fewer remain.`);
    return [];
  }
  const out: SceneObject[] = [];
  const sourceIndex = new Map<string, number>();
  input.forEach((item, i) => {
    const path = `$.objects[${i}]`;
    if (!isRec(item)) {
      ctx.error("wrong-type", path, `Each object must be an object but ${describe(item)} was given.`, `Write an object as { "id": "hero", "type": "character" }.`);
      return;
    }
    checkKnown(ctx, item, path, ["id", "type", "asset", "style", "color", "text", "size", "params", "position", "rotation", "rotationOrder", "quaternion", "scale", "visible", "opacity", "parent", "material", "clip", "clipSpeed", "generator", "motion", "physics"]);
    const id = str(ctx, item, "id", path, LIMITS.maxIdLength);
    if (id === undefined) {
      if (!has(item, "id")) ctx.error("missing-field", `${path}.id`, `This object has no "id".`, `Give every object a unique "id" such as "hero".`);
      return;
    }
    if (!ctx.claimId(id, "object", `${path}.id`)) return;
    const type = str(ctx, item, "type", path, 64);
    if (type === undefined || type.trim() === "") {
      if (!has(item, "type") || type === "") ctx.error("missing-field", `${path}.type`, `Object "${id}" has no "type".`, `Add a type such as "box", "character" or "text".`);
      return;
    }
    if (ctx.opts.knownTypes && !ctx.opts.knownTypes.includes(type)) {
      ctx.warn("unknown-type", `${path}.type`, `The type "${type}" is not built in. A library asset with a matching name, or a plain placeholder, will be used instead.`, `Use one of the supported types: ${ctx.opts.knownTypes.join(", ")}.`);
    }
    let asset = str(ctx, item, "asset", path, 200);
    if (asset !== undefined && !checkAssetRef(ctx, asset, `${path}.asset`)) asset = undefined;
    let size: Vec3 | undefined;
    if (has(item, "size") && item.size !== undefined) size = scaleValue(ctx, item.size, `${path}.size`, "size") ?? undefined;
    let scale: Vec3 = [1, 1, 1];
    if (has(item, "scale") && item.scale !== undefined) scale = scaleValue(ctx, item.scale, `${path}.scale`, "scale") ?? scale;
    const obj: SceneObject = {
      id,
      type,
      params: readParams(ctx, item.params, `${path}.params`),
      position: vec3(ctx, item, "position", path, [0, 0, 0]),
      rotation: vec3(ctx, item, "rotation", path, [0, 0, 0]),
      rotationOrder: oneOf(ctx, item, "rotationOrder", path, ROTATION_ORDERS, "XYZ"),
      clipSpeed: num(ctx, item, "clipSpeed", path, 1, 0, 10),
      scale,
      visible: bool(ctx, item, "visible", path, true),
      opacity: num(ctx, item, "opacity", path, 1, 0, 1),
    };
    if (asset !== undefined) obj.asset = asset;
    const style = str(ctx, item, "style", path, 32);
    if (style !== undefined) obj.style = style;
    const col = color(ctx, item, "color", path, undefined);
    if (col !== undefined) obj.color = col;
    const text = str(ctx, item, "text", path, LIMITS.maxTextLength);
    if (text !== undefined) obj.text = text;
    if (size) obj.size = size;
    const parent = str(ctx, item, "parent", path, LIMITS.maxIdLength);
    if (parent !== undefined) obj.parent = parent;
    if (has(item, "quaternion") && item.quaternion !== undefined) {
      const q = quatRaw(ctx, item.quaternion, `${path}.quaternion`, "quaternion");
      if (q) {
        obj.quaternion = q;
        if (obj.rotation.some((n) => n !== 0)) ctx.warn("rotation-and-quaternion", `${path}.rotation`, `Object "${id}" has both "rotation" and "quaternion". The quaternion is used and "rotation" is ignored.`, `Keep only one of them.`);
        obj.rotation = [0, 0, 0]; // ignored when a quaternion is present; zeroed so a saved scene reloads without warnings
      }
    }
    const clip = str(ctx, item, "clip", path, 64);
    if (clip !== undefined) obj.clip = clip;
    const material = readMaterial(ctx, item.material, `${path}.material`);
    if (material) obj.material = material;
    const generator = str(ctx, item, "generator", path, LIMITS.maxNameLength);
    if (generator !== undefined) {
      if (/^[A-Za-z][A-Za-z0-9]*$/.test(generator)) obj.generator = generator;
      else ctx.error("bad-generator-name", `${path}.generator`, `The generator name "${generator}" must be letters and digits only, such as "numberLine".`, `Use one of the generator names listed in the instructions.`);
    }
    const motion = optionalOneOf(ctx, item, "motion", path, MOTION_PRESETS);
    if (motion !== undefined) obj.motion = motion;
    const physics = readPhysics(ctx, item.physics, `${path}.physics`);
    if (physics) obj.physics = physics;
    out.push(obj);
    sourceIndex.set(id, i);
  });
  // parents must exist and must not form a loop
  const ids = new Set(out.map((o) => o.id));
  const byId = new Map(out.map((o) => [o.id, o]));
  out.forEach((o) => {
    if (o.parent === undefined) return;
    const path = `$.objects[${sourceIndex.get(o.id)}].parent`;
    if (!ids.has(o.parent) || o.parent === o.id) {
      ctx.error("bad-parent", path, `Object "${o.id}" names the parent "${o.parent}", which is not another object in this scene.`, `Set "parent" to the id of a different object, or remove it.`);
      return;
    }
    const chain = new Set([o.id]);
    for (let cur = byId.get(o.parent); cur; cur = cur.parent ? byId.get(cur.parent) : undefined) {
      if (chain.has(cur.id)) {
        ctx.error("parent-loop", path, `Object "${o.id}" ends up as its own ancestor through its "parent" links.`, `Break the loop by removing one "parent".`);
        break;
      }
      chain.add(cur.id);
    }
  });
  return out;
}

function readLayers(ctx: Ctx, input: unknown, duration: number, frame: { width: number; height: number }): SceneLayer[] {
  if (input === undefined) return [];
  if (!Array.isArray(input)) {
    ctx.error("wrong-type", "$.layers", `"layers" must be a list but ${describe(input)} was given.`, `Write layers as [{ "id": "title", "type": "text", "text": "Hello" }].`);
    return [];
  }
  if (input.length > LIMITS.maxLayers) {
    ctx.error("too-many", "$.layers", `There are ${input.length} layers; the limit is ${LIMITS.maxLayers}.`, `Remove layers until ${LIMITS.maxLayers} or fewer remain.`);
    return [];
  }
  const out: SceneLayer[] = [];
  input.forEach((item, i) => {
    const path = `$.layers[${i}]`;
    if (!isRec(item)) {
      ctx.error("wrong-type", path, `Each layer must be an object but ${describe(item)} was given.`, `Write a layer as { "id": "title", "type": "text", "text": "Hello" }.`);
      return;
    }
    checkKnown(ctx, item, path, ["id", "type", "plane", "position", "size", "anchor", "scale", "rotation", "opacity", "start", "end", "visible", "color", "text", "font", "fontSize", "strokeColor", "strokeWidth", "asset", "svg", "depth", "animal", "variant", "coat", "pose", "look", "turn", "character", "physics"]);
    const id = str(ctx, item, "id", path, LIMITS.maxIdLength);
    if (id === undefined) {
      if (!has(item, "id")) ctx.error("missing-field", `${path}.id`, `This layer has no "id".`, `Give every layer a unique "id" such as "title".`);
      return;
    }
    if (!ctx.claimId(id, "layer", `${path}.id`)) return;
    if (typeof item.type !== "string" || !(LAYER_TYPES as readonly string[]).includes(item.type)) {
      ctx.error(has(item, "type") ? "bad-choice" : "missing-field", `${path}.type`, `Layer "${id}" has ${has(item, "type") ? `the type ${describe(item.type)}, which is not an option` : `no "type"`}.`, `Use one of: ${LAYER_TYPES.map((a) => `"${a}"`).join(", ")}.`);
      return;
    }
    const type = item.type as SceneLayer["type"];
    const start = num(ctx, item, "start", path, 0, 0, LIMITS.maxDurationSeconds);
    const end = num(ctx, item, "end", path, duration, 0, LIMITS.maxDurationSeconds);
    if (end <= start) ctx.error("bad-time-range", `${path}.end`, `Layer "${id}" ends at ${end}s, which is not after it starts at ${start}s.`, `Make "end" larger than "start".`);
    // an `svg` layer's picture is read now, so a mistake in it is reported here and not as a blank layer later
    const svgText = str(ctx, item, "svg", path, LIMITS.maxSvgLength);
    let svgDoc: SvgDoc | undefined;
    if (type === "svg") {
      if (svgText === undefined) {
        if (!has(item, "svg")) ctx.error("missing-field", `${path}.svg`, `SVG layer "${id}" has no "svg".`, `Set "svg" to the drawing as text, for example "<svg viewBox=\"0 0 100 100\"><circle cx=\"50\" cy=\"50\" r=\"40\" fill=\"#e4572e\"/></svg>".`);
      } else {
        const parsed = parseSvg(svgText);
        for (const issue of parsed.issues) (issue.severity === "error" ? ctx.error : ctx.warn).call(ctx, issue.code, `${path}.svg`, `SVG layer "${id}": ${issue.message}`, issue.fix);
        svgDoc = parsed.doc;
      }
    } else if (svgText !== undefined) {
      ctx.warn("svg-ignored", `${path}.svg`, `Layer "${id}" has "svg" but its type is "${type}", so the drawing is ignored.`, `Set "type" to "svg", or remove "svg".`);
    }
    // an svg layer with no size fills the picture without stretching, centred; with a size it fits inside that box
    const svgFit = svgDoc ? fitSvg(svgDoc, frame.width, frame.height) : undefined;
    const layer: SceneLayer = {
      id,
      type,
      plane: oneOf(ctx, item, "plane", path, LAYER_PLANES, "front"),
      position: vec2(ctx, item, "position", path, type === "animal" ? [frame.width / 2, frame.height * (offGround(item) ? 0.5 : 0.8)] : type === "svg" ? [frame.width / 2, frame.height / 2] : type === "character" ? personDefaults(frame.width, frame.height).position : [0, 0]),
      size: vec2(ctx, item, "size", path, type === "animal" ? [Math.min(frame.width, frame.height) * 0.6, Math.min(frame.width, frame.height) * 0.5] : type === "text" ? [0, 0] : svgDoc && svgFit ? [svgDoc.width * svgFit.scale, svgDoc.height * svgFit.scale] : type === "character" ? personDefaults(frame.width, frame.height).size : [100, 100]),
      anchor: vec2(ctx, item, "anchor", path, type === "animal" && !offGround(item) ? [0.5, 0.93] : [0.5, 0.5]),
      scale: has(item, "scale") && item.scale !== undefined ? scale2Value(ctx, item.scale, `${path}.scale`, "scale") ?? [1, 1] : [1, 1],
      rotation: num(ctx, item, "rotation", path, 0, -36000, 36000),
      opacity: num(ctx, item, "opacity", path, 1, 0, 1),
      start,
      end,
      visible: bool(ctx, item, "visible", path, true),
      font: oneOf(ctx, item, "font", path, FONTS, "sans"),
      fontSize: num(ctx, item, "fontSize", path, 64, 4, 1000),
      strokeWidth: num(ctx, item, "strokeWidth", path, 0, 0, 100),
    };
    const col = color(ctx, item, "color", path, undefined);
    if (col !== undefined) layer.color = col;
    const stroke = color(ctx, item, "strokeColor", path, undefined);
    if (stroke !== undefined) layer.strokeColor = stroke;
    const text = str(ctx, item, "text", path, LIMITS.maxTextLength);
    if (text !== undefined) layer.text = text;
    let asset = str(ctx, item, "asset", path, 200);
    if (asset !== undefined && !checkAssetRef(ctx, asset, `${path}.asset`)) asset = undefined;
    if (asset !== undefined) layer.asset = asset;
    if (type === "svg" && svgText !== undefined) layer.svg = svgText;
    if (type === "animal") readAnimal(ctx, item, path, layer);
    if (type === "character") layer.character = readCharacter(ctx, item.character, `${path}.character`);
    if (has(item, "depth") && item.depth !== undefined) layer.depth = num(ctx, item, "depth", path, 0, 0, 1);
    const layerPhysics = readLayerPhysics(ctx, item.physics, `${path}.physics`);
    if (layerPhysics) layer.physics = layerPhysics;
    if (type === "text" && (layer.text === undefined || layer.text.trim() === "")) ctx.error("missing-field", `${path}.text`, `Text layer "${id}" has no "text".`, `Add the words to show.`);
    if (type === "image" && layer.asset === undefined) ctx.error("missing-field", `${path}.asset`, `Image layer "${id}" has no "asset".`, `Set "asset" to a library image or an uploaded file name.`);
    out.push(layer);
  });
  return out;
}


/** The words of an `animal` layer are checked against the kits, so a missing animal is reported and never swapped. */
/** Flying birds and swimming things are placed by their middle, not their feet. */
function offGround(item: Record<string, unknown>): boolean {
  if (/^fly/i.test(String(item.pose ?? ""))) return true;
  return resolveAnimal({ animal: item.animal }).request?.kit === "swimmer";
}

function readAnimal(ctx: Ctx, item: Rec, path: string, layer: SceneLayer) {
  const animal = str(ctx, item, "animal", path, 60);
  if (animal === undefined) {
    if (!has(item, "animal")) ctx.error("missing-field", `${path}.animal`, `Animal layer "${layer.id}" has no "animal".`, `Name a ready animal such as "dog", "lion" or "eagle".`);
    return;
  }
  layer.animal = animal;
  for (const key of ["variant", "coat", "pose", "look"] as const) {
    const value = str(ctx, item, key, path, 40);
    if (value !== undefined) layer[key] = value;
  }
  if (has(item, "turn") && item.turn !== undefined) layer.turn = num(ctx, item, "turn", path, 40, -3600, 3600);
  const { request, notes } = resolveAnimal({ animal, variant: layer.variant, coat: layer.coat, pose: layer.pose, look: layer.look, turn: layer.turn });
  if (!request) ctx.error("bad-choice", `${path}.animal`, `Animal layer "${layer.id}": ${notes.join(" ")}`, `Use a ready animal such as "dog", "lion", "goat", "chicken" or "eagle".`);
  else for (const note of notes) ctx.warn("animal-choice", path, `Animal layer "${layer.id}": ${note}`, `Change the value, or leave it out.`);
}

/** Every field is optional; an empty object is a 30 year old woman standing. */
function readCharacter(ctx: Ctx, input: unknown, path: string): LayerCharacter {
  const item = input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  if (input !== undefined && item !== input) ctx.error("wrong-type", path, `"character" must be an object but ${describe(input)} was given.`, `Write it as { "sex": "male", "age": 30 }.`);
  checkKnown(ctx, item, path, ["sex", "age", "heightCm", "weight", "muscle", "skin", "hair", "outfit", "color", "trousers", "accent", "beard", "look", "action", "facing", "expression", "cartoon", "shape", "face", "wear", "style", "timeline", "turns", "pushes", "wind"]);
  const colour = (key: string, fallback: string): string => {
    const value = color(ctx, item, key, path, fallback) ?? fallback;
    return /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
  };
  const suit = item.outfit === "suit";
  const top = colour("color", suit ? "#27324a" : "#ec6a41");
  const character: LayerCharacter = {
    sex: oneOf(ctx, item, "sex", path, ["female", "male"] as const, "female"),
    age: num(ctx, item, "age", path, 30, 0, 122),
    weight: num(ctx, item, "weight", path, 0, -1, 1),
    muscle: num(ctx, item, "muscle", path, 0.1, 0, 1),
    skin: typeof item.skin === "number" ? num(ctx, item, "skin", path, 6, 1, 10) : colour("skin", "#9a6444"),
    hair: colour("hair", "#251821"),
    outfit: oneOf(ctx, item, "outfit", path, OUTFITS, "casual"),
    color: top,
    trousers: colour("trousers", suit ? top : "#34527a"),
    accent: colour("accent", suit ? "#c2343f" : "#f2b632"),
    beard: bool(ctx, item, "beard", path, false),
    look: oneOf(ctx, item, "look", path, LOOKS, "anime"),
    action: oneOf(ctx, item, "action", path, ACTIONS, "idle"),
    ...(item.facing !== undefined ? { facing: oneOf(ctx, item, "facing", path, ["front", "back", "left", "right"] as const, "front") } : {}),
    expression: oneOf(ctx, item, "expression", path, ["neutral", "happy", "sad", "surprised", "angry"] as const, "neutral"),
  };
  if (item.cartoon !== undefined) character.cartoon = oneOf(ctx, item, "cartoon", path, Object.keys(CARTOONS), "none");
  for (const group of ["shape", "face", "wear", "style"] as const) {
    const given = item[group];
    if (given === undefined) continue;
    if (!given || typeof given !== "object" || Array.isArray(given)) {
      ctx.error("wrong-type", `${path}.${group}`, `"${group}" must be an object but ${describe(given)} was given.`, `Write it as { } with any of: ${Object.keys(CONTROLS[group]).join(", ")}.`);
      continue;
    }
    checkKnown(ctx, given as Record<string, unknown>, `${path}.${group}`, Object.keys(CONTROLS[group]));
    // the kit clamps numbers and ignores unknown choices; only plain values are kept
    character[group] = Object.fromEntries(Object.entries(given).filter(([key, v]) => key in CONTROLS[group] && ["number", "string", "boolean"].includes(typeof v))) as Record<string, number | string | boolean>;
  }
  if (item.timeline !== undefined) {
    const list = Array.isArray(item.timeline) ? item.timeline.slice(0, 400) : [];
    if (!Array.isArray(item.timeline)) ctx.error("wrong-type", `${path}.timeline`, `"timeline" must be a list but ${describe(item.timeline)} was given.`, `Write [ { "at": 0, "action": "idle" }, { "at": 2, "action": "wave" } ].`);
    character.timeline = list.map((entry, i) => {
      const beat = entry && typeof entry === "object" && !Array.isArray(entry) ? (entry as Record<string, unknown>) : {};
      const where = `${path}.timeline[${i}]`;
      checkKnown(ctx, beat, where, ["at", "action", "expression"]);
      return {
        at: num(ctx, beat, "at", where, 0, 0, 600),
        action: oneOf(ctx, beat, "action", where, ACTIONS, "idle"),
        ...(beat.expression !== undefined ? { expression: oneOf(ctx, beat, "expression", where, ["neutral", "happy", "sad", "surprised", "angry"] as const, "neutral") } : {}),
      };
    });
  }
  if (item.turns !== undefined) {
    if (!Array.isArray(item.turns)) ctx.error("wrong-type", `${path}.turns`, `"turns" must be a list but ${describe(item.turns)} was given.`, `Write [ { "at": 0, "facing": "right" } ].`);
    else character.turns = item.turns.slice(0, 400).map((entry, i) => {
      const step = entry && typeof entry === "object" && !Array.isArray(entry) ? (entry as Record<string, unknown>) : {};
      const where = `${path}.turns[${i}]`;
      checkKnown(ctx, step, where, ["at", "facing"]);
      return { at: num(ctx, step, "at", where, 0, 0, 600), facing: oneOf(ctx, step, "facing", where, ["front", "back", "left", "right"] as const, "front") };
    });
  }
  if (item.wind !== undefined) character.wind = num(ctx, item, "wind", path, 0, -1, 1);
  if (item.pushes !== undefined) {
    if (!Array.isArray(item.pushes)) ctx.error("wrong-type", `${path}.pushes`, `"pushes" must be a list but ${describe(item.pushes)} was given.`, `Write [ { "at": 2, "force": 3 } ].`);
    else character.pushes = item.pushes.slice(0, 20).map((entry, i) => {
      const push = entry && typeof entry === "object" && !Array.isArray(entry) ? (entry as Record<string, unknown>) : {};
      const where = `${path}.pushes[${i}]`;
      checkKnown(ctx, push, where, ["at", "force"]);
      return { at: num(ctx, push, "at", where, 0, 0, 600), force: num(ctx, push, "force", where, 1, -5, 5) };
    });
  }
  if (item.heightCm !== undefined) character.heightCm = num(ctx, item, "heightCm", path, 170, 40, 275);
  return character;
}

function readAudio(ctx: Ctx, input: unknown, duration: number): AudioTrack[] {
  if (input === undefined) return [];
  if (!Array.isArray(input)) {
    ctx.error("wrong-type", "$.audio", `"audio" must be a list but ${describe(input)} was given.`, `Write audio as [{ "asset": "library/music_calm", "volume": 0.4 }].`);
    return [];
  }
  if (input.length > LIMITS.maxAudioTracks) {
    ctx.error("too-many", "$.audio", `There are ${input.length} audio tracks; the limit is ${LIMITS.maxAudioTracks}.`, `Remove tracks until ${LIMITS.maxAudioTracks} or fewer remain.`);
    return [];
  }
  const out: AudioTrack[] = [];
  input.forEach((item, i) => {
    const path = `$.audio[${i}]`;
    if (!isRec(item)) {
      ctx.error("wrong-type", path, `Each audio track must be an object but ${describe(item)} was given.`, `Write a track as { "asset": "library/music_calm", "volume": 0.4 }.`);
      return;
    }
    checkKnown(ctx, item, path, ["id", "asset", "start", "volume", "loop"]);
    const asset = str(ctx, item, "asset", path, 200);
    if (asset === undefined) {
      if (!has(item, "asset")) ctx.error("missing-field", `${path}.asset`, `This audio track has no "asset".`, `Set "asset" to a library sound or an uploaded file name.`);
      return;
    }
    if (!checkAssetRef(ctx, asset, `${path}.asset`)) return;
    const start = num(ctx, item, "start", path, 0, 0, LIMITS.maxDurationSeconds);
    if (start >= duration) ctx.warn("audio-after-end", `${path}.start`, `This sound starts at ${start}s, after the scene ends at ${duration}s, so it will not be heard.`, `Start it earlier or lengthen "settings.duration".`);
    out.push({ id: str(ctx, item, "id", path, LIMITS.maxIdLength) ?? `audio${i + 1}`, asset, start, volume: num(ctx, item, "volume", path, 1, 0, 1), loop: bool(ctx, item, "loop", path, false) });
  });
  return out;
}

function trackValue(ctx: Ctx, kind: "object" | "layer" | "camera", property: string, v: unknown, path: string): TrackValue | null {
  switch (property) {
    case "position":
      return kind === "layer" ? vec2Raw(ctx, v, path, property) : vec3Raw(ctx, v, path, property);
    case "rotation":
      if (kind === "layer") {
        if (!isNum(v)) {
          ctx.error("wrong-type", path, `A 2D "rotation" keyframe value must be a number of degrees but ${describe(v)} was given.`, `Use degrees, for example 90.`);
          return null;
        }
        return v;
      }
      return vec3Raw(ctx, v, path, property);
    case "lookAt":
      return vec3Raw(ctx, v, path, property);
    case "quaternion":
      return quatRaw(ctx, v, path, property);
    case "scale":
      return kind === "layer" ? scale2Value(ctx, v, path, property) : scaleValue(ctx, v, path, property);
    case "clip":
      if (typeof v !== "string" || v.length === 0 || v.length > 64) {
        ctx.error("wrong-type", path, `A "clip" keyframe value must be the name of an animation clip (text) but ${describe(v)} was given.`, `Use a clip name such as "Walk".`);
        return null;
      }
      return v;
    case "color": {
      const c = normalizeColor(v);
      if (!c) ctx.error("bad-color", path, `A "color" keyframe value must be a hex colour like "#ffd400" but ${describe(v)} was given.`, `Use # followed by 6 hex digits.`);
      return c;
    }
    case "opacity":
      if (!isNum(v) || v < 0 || v > 1) {
        ctx.error("out-of-range", path, `An "opacity" keyframe value must be a number from 0 to 1 but ${describe(v)} was given.`, `Use a number between 0 and 1.`);
        return null;
      }
      return v;
    case "fov":
      if (!isNum(v) || v < 10 || v > 120) {
        ctx.error("out-of-range", path, `A "fov" keyframe value must be a number from 10 to 120 but ${describe(v)} was given.`, `Use a field of view in degrees between 10 and 120.`);
        return null;
      }
      return v;
    case "visible":
      if (typeof v !== "boolean") {
        ctx.error("wrong-type", path, `A "visible" keyframe value must be true or false but ${describe(v)} was given.`, `Use true or false.`);
        return null;
      }
      return v;
    default:
      return null;
  }
}

function readAnimations(ctx: Ctx, input: unknown, duration: number): AnimationTrack[] {
  if (input === undefined) return [];
  if (!Array.isArray(input)) {
    ctx.error("wrong-type", "$.animations", `"animations" must be a list but ${describe(input)} was given.`, `Write animations as [{ "target": "hero", "property": "position", "keyframes": [...] }].`);
    return [];
  }
  if (input.length > LIMITS.maxAnimations) {
    ctx.error("too-many", "$.animations", `There are ${input.length} animations; the limit is ${LIMITS.maxAnimations}.`, `Remove animations until ${LIMITS.maxAnimations} or fewer remain.`);
    return [];
  }
  const out: AnimationTrack[] = [];
  input.forEach((item, i) => {
    const path = `$.animations[${i}]`;
    if (!isRec(item)) {
      ctx.error("wrong-type", path, `Each animation must be an object but ${describe(item)} was given.`, `Write an animation as { "target": "hero", "property": "position", "keyframes": [...] }.`);
      return;
    }
    checkKnown(ctx, item, path, ["target", "property", "easing", "loop", "keyframes"]);
    const target = str(ctx, item, "target", path, LIMITS.maxIdLength);
    if (target === undefined) {
      if (!has(item, "target")) ctx.error("missing-field", `${path}.target`, `This animation has no "target".`, `Set "target" to an object id, or "camera".`);
      return;
    }
    const owner = target === CAMERA_TARGET ? "shot" : ctx.ids.get(target);
    if (owner === undefined) {
      ctx.error("unknown-target", `${path}.target`, `The animation targets "${target}", but no object, layer or shot has that id.`, `Use the id of an object, layer or shot, or "camera".`);
      return;
    }
    const kind = owner === "shot" ? "camera" : owner;
    const allowed: readonly string[] = kind === "camera" ? CAMERA_PROPERTIES : kind === "layer" ? LAYER_PROPERTIES : OBJECT_PROPERTIES;
    if (typeof item.property !== "string" || !allowed.includes(item.property)) {
      ctx.error("bad-property", `${path}.property`, `${kind === "camera" ? (target === CAMERA_TARGET ? "The camera" : `Shot "${target}"`) : `${kind === "layer" ? "Layer" : "Object"} "${target}"`} cannot animate ${describe(item.property)}.`, `Use one of: ${allowed.map((a) => `"${a}"`).join(", ")}.`);
      return;
    }
    const property = item.property;
    const easing = oneOf(ctx, item, "easing", path, EASINGS, "linear");
    const loop = bool(ctx, item, "loop", path, false);
    if (!Array.isArray(item.keyframes) || item.keyframes.length === 0) {
      ctx.error("missing-field", `${path}.keyframes`, `This animation has no keyframes.`, `Add at least one keyframe such as { "time": 0, "value": [0, 0, 0] }.`);
      return;
    }
    if (item.keyframes.length > LIMITS.maxKeyframesPerTrack) {
      ctx.error("too-many", `${path}.keyframes`, `This animation has ${item.keyframes.length} keyframes; the limit is ${LIMITS.maxKeyframesPerTrack}.`, `Use fewer keyframes.`);
      return;
    }
    const keyframes: Keyframe[] = [];
    let bad = false;
    item.keyframes.forEach((kf: unknown, k: number) => {
      const kp = `${path}.keyframes[${k}]`;
      if (!isRec(kf)) {
        ctx.error("wrong-type", kp, `Each keyframe must be an object but ${describe(kf)} was given.`, `Write a keyframe as { "time": 0, "value": [0, 0, 0] }.`);
        bad = true;
        return;
      }
      checkKnown(ctx, kf, kp, ["time", "value", "easing"]);
      if (!isNum(kf.time) || kf.time < 0) {
        ctx.error("bad-time", `${kp}.time`, `A keyframe "time" must be a number of seconds, 0 or more, but ${describe(kf.time)} was given.`, `Use seconds such as 0, 1.5 or 4.`);
        bad = true;
        return;
      }
      if (kf.time > duration) ctx.warn("keyframe-after-end", `${kp}.time`, `This keyframe is at ${kf.time}s, after the scene ends at ${duration}s, so it will never be reached.`, `Move it earlier or lengthen "settings.duration".`);
      const prev = keyframes[keyframes.length - 1];
      if (prev && kf.time < prev.time) {
        ctx.error("keyframes-unordered", `${kp}.time`, `Keyframe times must not go backwards (${kf.time}s comes after ${prev.time}s).`, `Sort the keyframes by "time", earliest first.`);
        bad = true;
        return;
      }
      const value = trackValue(ctx, kind, property, kf.value, `${kp}.value`);
      if (value === null) {
        bad = true;
        return;
      }
      const frame: Keyframe = { time: kf.time, value };
      if (has(kf, "easing")) frame.easing = oneOf(ctx, kf, "easing", kp, EASINGS, "linear" as Easing);
      keyframes.push(frame);
    });
    if (!bad) out.push({ target, property: property as AnimationTrack["property"], easing, loop, keyframes });
  });
  return out;
}

function readDialogue(ctx: Ctx, input: unknown, duration: number): DialogueLine[] {
  if (input === undefined) return [];
  if (!Array.isArray(input)) {
    ctx.error("wrong-type", "$.dialogue", `"dialogue" must be a list but ${describe(input)} was given.`, `Write dialogue as [{ "speaker": "hero", "text": "Hello", "start": 1 }].`);
    return [];
  }
  if (input.length > LIMITS.maxDialogueLines) {
    ctx.error("too-many", "$.dialogue", `There are ${input.length} dialogue lines; the limit is ${LIMITS.maxDialogueLines}.`, `Remove lines until ${LIMITS.maxDialogueLines} or fewer remain.`);
    return [];
  }
  const out: DialogueLine[] = [];
  input.forEach((item, i) => {
    const path = `$.dialogue[${i}]`;
    if (!isRec(item)) {
      ctx.error("wrong-type", path, `Each dialogue line must be an object but ${describe(item)} was given.`, `Write a line as { "speaker": "hero", "text": "Hello", "start": 1 }.`);
      return;
    }
    checkKnown(ctx, item, path, ["speaker", "text", "start", "words", "visemes"]);
    const speaker = str(ctx, item, "speaker", path, LIMITS.maxIdLength);
    const text = str(ctx, item, "text", path, LIMITS.maxTextLength);
    if (speaker === undefined || speaker.trim() === "") {
      if (!has(item, "speaker") || speaker === "") ctx.error("missing-field", `${path}.speaker`, `This dialogue line has no "speaker".`, `Set "speaker" to an object id or a name such as "narrator".`);
      return;
    }
    if (text === undefined || text.trim() === "") {
      if (!has(item, "text") || text === "") ctx.error("missing-field", `${path}.text`, `This dialogue line has no "text".`, `Add the words to be spoken.`);
      return;
    }
    const start = num(ctx, item, "start", path, 0, 0, LIMITS.maxDurationSeconds);
    if (start >= duration) ctx.warn("dialogue-after-end", `${path}.start`, `This line starts at ${start}s, but the scene ends at ${duration}s, so it will be cut off.`, `Start it earlier or lengthen "settings.duration".`);
    const line: DialogueLine = { speaker, text, start };
    const words = readSpeechTimes<DialogueWord>(ctx, item.words, `${path}.words`, "words", LIMITS.maxWordsPerLine, (rec, p) => {
      const w = str(ctx, rec, "text", p, LIMITS.maxNameLength * 2);
      if (w === undefined || w === "") {
        ctx.error("missing-field", `${p}.text`, `This word has no "text".`, `Write each word as { "text": "Hello", "start": 0, "end": 0.4 }.`);
        return null;
      }
      return { text: w };
    });
    if (words) line.words = words;
    const visemes = readSpeechTimes<DialogueViseme>(ctx, item.visemes, `${path}.visemes`, "visemes", LIMITS.maxVisemesPerLine, (rec, p) => {
      const v = rec.viseme;
      if (typeof v !== "string" || !(VISEMES as readonly string[]).includes(v)) {
        ctx.error("bad-choice", `${p}.viseme`, `"viseme" is ${describe(v)}, which is not a mouth shape.`, `Use one of: ${VISEMES.map((a) => `"${a}"`).join(", ")}.`);
        return null;
      }
      return { viseme: v as (typeof VISEMES)[number] };
    });
    if (visemes) line.visemes = visemes;
    out.push(line);
  });
  return out;
}

/**
 * Word and mouth-shape timing for one dialogue line (v1.1). Times are seconds from the start of the line, never
 * going backwards. `readOne` reads the part that differs (the word's text, or the mouth shape).
 */
function readSpeechTimes<T extends { start: number; end: number }>(ctx: Ctx, input: unknown, path: string, name: string, max: number, readOne: (rec: Rec, path: string) => Omit<T, "start" | "end"> | null): T[] | undefined {
  if (input === undefined) return undefined;
  if (!Array.isArray(input)) {
    ctx.error("wrong-type", path, `"${name}" must be a list but ${describe(input)} was given.`, `Write ${name} as a list of { "start": 0, "end": 0.4 } items.`);
    return undefined;
  }
  if (input.length > max) {
    ctx.error("too-many", path, `"${name}" has ${input.length} entries; the limit is ${max} per line.`, `Keep at most ${max} entries, or leave ${name} out so it is estimated.`);
    return undefined;
  }
  const out: T[] = [];
  let previousStart = 0;
  input.forEach((item, i) => {
    const p = `${path}[${i}]`;
    if (!isRec(item)) {
      ctx.error("wrong-type", p, `Each entry in "${name}" must be an object but ${describe(item)} was given.`, `Write an entry like { "start": 0, "end": 0.4 }.`);
      return;
    }
    checkKnown(ctx, item, p, name === "words" ? ["text", "start", "end"] : ["viseme", "start", "end"]);
    const rest = readOne(item, p);
    const start = num(ctx, item, "start", p, 0, 0, LIMITS.maxDurationSeconds);
    const end = num(ctx, item, "end", p, start, 0, LIMITS.maxDurationSeconds);
    if (!has(item, "start")) ctx.error("missing-field", `${p}.start`, `This entry has no "start".`, `Add "start": the seconds from the start of the line.`);
    if (!has(item, "end")) ctx.error("missing-field", `${p}.end`, `This entry has no "end".`, `Add "end": the seconds from the start of the line when it stops.`);
    if (end < start) {
      ctx.error("bad-timing", `${p}.end`, `This entry ends (${end}s) before it starts (${start}s).`, `Make "end" at least as large as "start".`);
      return;
    }
    if (start < previousStart) {
      ctx.error("timing-out-of-order", `${p}.start`, `This entry starts at ${start}s, earlier than the one before it (${previousStart}s).`, `List ${name} in time order.`);
      return;
    }
    previousStart = start;
    if (rest) out.push({ ...rest, start, end } as T);
  });
  return out;
}

function readVoices(ctx: Ctx, input: unknown): Record<string, VoiceSetting> {
  const out: Record<string, VoiceSetting> = {};
  if (input === undefined) return out;
  if (!isRec(input)) {
    ctx.error("wrong-type", "$.voices", `"voices" must be an object but ${describe(input)} was given.`, `Write voices as { "hero": { "voice": "default" } }.`);
    return out;
  }
  for (const speaker of Object.keys(input)) {
    if (UNSAFE_KEYS.has(speaker)) continue;
    const path = `$.voices.${speaker}`;
    const v = input[speaker];
    if (!isRec(v)) {
      ctx.error("wrong-type", path, `A voice setting must be an object but ${describe(v)} was given.`, `Write it as { "voice": "default", "speed": 1 }.`);
      continue;
    }
    checkKnown(ctx, v, path, ["voice", "speed"]);
    out[speaker] = { voice: str(ctx, v, "voice", path, 64) ?? "default", speed: num(ctx, v, "speed", path, 1, 0.5, 2) };
  }
  return out;
}

function readCaptions(ctx: Ctx, input: unknown): CaptionSettings {
  const o = isRec(input) ? input : {};
  if (input !== undefined && !isRec(input)) ctx.error("wrong-type", "$.captions", `"captions" must be an object but ${describe(input)} was given.`, `Write captions as { "style": "pop", "placement": "belowSpeaker" }.`);
  checkKnown(ctx, o, "$.captions", ["enabled", "style", "placement", "highlightColor", "wordsPerGroup", "anchorY", "fontScale", "speakerColors"]);
  const speakerColors: Record<string, string> = {};
  if (has(o, "speakerColors") && o.speakerColors !== undefined) {
    if (!isRec(o.speakerColors)) ctx.error("wrong-type", "$.captions.speakerColors", `"speakerColors" must be an object but ${describe(o.speakerColors)} was given.`, `Write it as { "hero": "#ffd400" }.`);
    else for (const k of Object.keys(o.speakerColors)) {
      if (UNSAFE_KEYS.has(k)) continue;
      const c = normalizeColor(o.speakerColors[k]);
      if (c) speakerColors[k] = c;
      else ctx.error("bad-color", `$.captions.speakerColors.${k}`, `The colour for "${k}" must be a hex colour like "#ffd400".`, `Use # followed by 6 hex digits.`);
    }
  }
  return {
    enabled: bool(ctx, o, "enabled", "$.captions", true),
    style: oneOf(ctx, o, "style", "$.captions", CAPTION_STYLES, "pop"),
    placement: oneOf(ctx, o, "placement", "$.captions", CAPTION_PLACEMENTS, "belowSpeaker"),
    highlightColor: color(ctx, o, "highlightColor", "$.captions", "#ffd400"),
    wordsPerGroup: num(ctx, o, "wordsPerGroup", "$.captions", 3, 1, 6, true),
    anchorY: num(ctx, o, "anchorY", "$.captions", 0.78, 0.1, 0.95),
    fontScale: num(ctx, o, "fontScale", "$.captions", 1, 0.5, 2),
    speakerColors,
  };
}

function readLook(ctx: Ctx, input: unknown): SceneLook {
  const o = isRec(input) ? input : {};
  if (input !== undefined && !isRec(input)) ctx.error("wrong-type", "$.look", `"look" must be an object but ${describe(input)} was given.`, `Write look as { "preset": "pencil", "dimension": "2d" }.`);
  checkKnown(ctx, o, "$.look", ["preset", "dimension", "lineWeight", "paper", "wobble", "onTwos"]);
  const preset = oneOf(ctx, o, "preset", "$.look", LOOK_PRESETS, "realistic");
  const d = LOOK_PRESET_DEFAULTS[preset];
  let dimension = oneOf(ctx, o, "dimension", "$.look", LOOK_DIMENSIONS, d.dimension);
  if (!d.allowed.includes(dimension)) {
    ctx.warn("look-dimension-adjusted", "$.look.dimension", `The "${preset}" look is drawn in ${d.allowed.map((a) => `"${a}"`).join(" or ")}, not "${dimension}", so "${d.dimension}" is used.`, `Use "dimension": "${d.dimension}", or pick a look that can be drawn in "${dimension}".`);
    dimension = d.dimension;
  }
  return {
    preset,
    dimension,
    lineWeight: num(ctx, o, "lineWeight", "$.look", d.lineWeight, LOOK_LINE_WEIGHT.min, LOOK_LINE_WEIGHT.max),
    paper: oneOf(ctx, o, "paper", "$.look", PAPER_PRESETS, d.paper),
    wobble: num(ctx, o, "wobble", "$.look", d.wobble, 0, 1),
    onTwos: bool(ctx, o, "onTwos", "$.look", d.onTwos),
  };
}

function readSim(ctx: Ctx, input: unknown): SimReference | undefined {
  if (input === undefined) return undefined;
  if (!isRec(input)) {
    ctx.error("wrong-type", "$.sim", `"sim" must be an object but ${describe(input)} was given.`, `Write sim as { "file": "scene.sim", "sha256": "<64 hex characters>" }.`);
    return undefined;
  }
  checkKnown(ctx, input, "$.sim", ["file", "sha256"]);
  const file = str(ctx, input, "file", "$.sim", 100);
  const hash = str(ctx, input, "sha256", "$.sim", 64);
  if (!has(input, "file")) ctx.error("missing-field", "$.sim.file", `"sim" has no "file".`, `Set "file" to the name of the physics file, for example "scene.sim".`);
  else if (file !== undefined && !SIM_FILE_PATTERN.test(file)) ctx.error("bad-sim-file", "$.sim.file", `"${file}" is not a plain file name ending in ".sim".`, `Use a name like "scene.sim": letters, digits, "." "_" "-", no folders.`);
  if (!has(input, "sha256")) ctx.error("missing-field", "$.sim.sha256", `"sim" has no "sha256", so the physics file could not be checked.`, `Set "sha256" to the 64-character hash of the physics file.`);
  else if (hash !== undefined && !SHA256_PATTERN.test(hash.toLowerCase())) ctx.error("bad-hash", "$.sim.sha256", `"sha256" must be 64 hexadecimal characters.`, `Copy the hash exactly as the app wrote it.`);
  if (file === undefined || hash === undefined || !SIM_FILE_PATTERN.test(file) || !SHA256_PATTERN.test(hash.toLowerCase())) return undefined;
  return { file, sha256: hash.toLowerCase() };
}

const MEDIA_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/** A restyle name, or another word for one ("sketch" is "pencil"). Undefined (with an error) when it is neither. */
function restyleName(ctx: Ctx, value: unknown, path: string): RestyleName | undefined {
  const word = typeof value === "string" ? value.trim().toLowerCase() : "";
  if ((RESTYLE_NAMES as readonly string[]).includes(word)) return word as RestyleName;
  if (Object.prototype.hasOwnProperty.call(RESTYLE_ALIASES, word)) return RESTYLE_ALIASES[word];
  ctx.error("bad-choice", path, `"restyle" is ${describe(value)}, which is not an option.`, `Use one of: ${RESTYLE_NAMES.map((n) => `"${n}"`).join(", ")}.`);
  return undefined;
}

/** `restyle`: just the name ("pencil"), or the name with its tunes. "none" is kept, because it switches a default off. */
function readRestyle(ctx: Ctx, o: Rec, path: string): SceneRestyle | undefined {
  const value = o.restyle;
  if (value === undefined) return undefined;
  const at = `${path}.restyle`;
  if (typeof value === "string") {
    const style = restyleName(ctx, value, at);
    return style ? { style } : undefined;
  }
  if (!isRec(value)) {
    ctx.error("wrong-type", at, `"restyle" must be a name (or an object with a "style") but ${describe(value)} was given.`, `Write "restyle": "pencil".`);
    return undefined;
  }
  checkKnown(ctx, value, at, ["style", "lines", "detail", "wobble", "paper"]);
  if (value.style === undefined) {
    ctx.error("missing-field", `${at}.style`, `This "restyle" has no "style".`, `Set "style" to one of: ${RESTYLE_NAMES.map((n) => `"${n}"`).join(", ")}.`);
    return undefined;
  }
  const style = restyleName(ctx, value.style, `${at}.style`);
  if (!style) return undefined;
  const out: SceneRestyle = { style };
  const [lo, hi] = MEDIA_RANGES.restyleTune;
  for (const key of ["lines", "detail", "wobble"] as const) if (value[key] !== undefined) out[key] = num(ctx, value, key, at, 0.5, lo, hi);
  const paper = optionalOneOf(ctx, value, "paper", at, PAPER_PRESETS);
  if (paper !== undefined) out.paper = paper;
  return out;
}

/** `depth`: the camera move ("orbit", or "2.5d" for the usual one), or `{ move, amount }`. "none" switches a default off. */
function readDepth(ctx: Ctx, o: Rec, path: string): SceneDepth | undefined {
  const value = o.depth;
  if (value === undefined) return undefined;
  const at = `${path}.depth`;
  if (value === true || value === false) return { move: value ? "orbit" : "none" };
  const move = (raw: unknown, where: string): DepthMove | undefined => {
    const word = typeof raw === "string" ? raw.trim().toLowerCase() : "";
    if ((DEPTH_MOVES as readonly string[]).includes(word)) return word as DepthMove;
    if (Object.prototype.hasOwnProperty.call(DEPTH_ALIASES, word)) return DEPTH_ALIASES[word];
    ctx.error("bad-choice", where, `"depth" is ${describe(raw)}, which is not an option.`, `Use one of: ${DEPTH_MOVES.map((n) => `"${n}"`).join(", ")}, or "2.5d".`);
    return undefined;
  };
  if (typeof value === "string") {
    const m = move(value, at);
    return m ? { move: m } : undefined;
  }
  if (!isRec(value)) {
    ctx.error("wrong-type", at, `"depth" must be a camera move (or an object with a "move") but ${describe(value)} was given.`, `Write "depth": "orbit".`);
    return undefined;
  }
  checkKnown(ctx, value, at, ["move", "amount"]);
  if (value.move === undefined) {
    ctx.error("missing-field", `${at}.move`, `This "depth" has no "move".`, `Set "move" to one of: ${DEPTH_MOVES.map((n) => `"${n}"`).join(", ")}.`);
    return undefined;
  }
  const m = move(value.move, `${at}.move`);
  if (!m) return undefined;
  const out: SceneDepth = { move: m };
  const [lo, hi] = MEDIA_RANGES.restyleTune;
  if (value.amount !== undefined) out.amount = num(ctx, value, "amount", at, 0.5, lo, hi);
  return out;
}

function focusPoint(ctx: Ctx, o: Rec, path: string): [number, number] | undefined {
  if (!has(o, "focus") || o.focus === undefined) return undefined;
  const v = o.focus;
  if (!Array.isArray(v) || v.length !== 2 || !v.every(isNum)) {
    ctx.error("bad-vector", `${path}.focus`, `"focus" must be [x, y], each between 0 and 1, but ${describe(v)} was given.`, `Write focus as [0.5, 0.35] (the middle, a little above centre).`);
    return undefined;
  }
  return [Math.min(1, Math.max(0, v[0])), Math.min(1, Math.max(0, v[1]))];
}

function readMedia(ctx: Ctx, input: unknown): SceneMedia[] | undefined {
  if (input === undefined) return undefined;
  if (!Array.isArray(input)) {
    ctx.error("wrong-type", "$.media", `"media" must be a list but ${describe(input)} was given.`, `Write media as [{ "id": "p1", "file": "IMG_001.jpg", "kind": "image" }].`);
    return undefined;
  }
  if (input.length > LIMITS.maxMedia) {
    ctx.error("too-many", "$.media", `There are ${input.length} media files listed; the limit is ${LIMITS.maxMedia}.`, `Remove files until ${LIMITS.maxMedia} or fewer remain.`);
    return undefined;
  }
  const out: SceneMedia[] = [];
  const seen = new Set<string>();
  input.forEach((item, i) => {
    const path = `$.media[${i}]`;
    if (!isRec(item)) {
      ctx.error("wrong-type", path, `Each media entry must be an object but ${describe(item)} was given.`, `Write an entry as { "id": "p1", "file": "IMG_001.jpg", "kind": "image" }.`);
      return;
    }
    checkKnown(ctx, item, path, ["id", "file", "kind", "caption", "focus", "in", "out", "volume", "loop", "restyle", "depth"]);
    const file = str(ctx, item, "file", path, 200);
    if (file === undefined) {
      if (!has(item, "file")) ctx.error("missing-field", `${path}.file`, `This media entry has no "file".`, `Set "file" to the name of a file the person added, such as "IMG_001.jpg".`);
      return;
    }
    if (file.trim() === "") {
      ctx.error("missing-field", `${path}.file`, `This media entry has an empty "file".`, `Set "file" to the name of a file the person added, such as "IMG_001.jpg".`);
      return;
    }
    if (!checkAssetRef(ctx, file, `${path}.file`)) return;
    const ext = /\.([A-Za-z0-9]+)$/.exec(file)?.[1]?.toLowerCase() ?? "";
    const guess = ["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif"].includes(ext) ? "image" : ["mp4", "m4v", "mov", "webm"].includes(ext) ? "video" : ["wav", "mp3", "ogg", "m4a", "aac", "flac", "opus"].includes(ext) ? "sound" : undefined;
    const kind = has(item, "kind") ? oneOf(ctx, item, "kind", path, MEDIA_KINDS, guess ?? "image") : guess;
    if (kind === undefined) {
      ctx.error("missing-field", `${path}.kind`, `"${file}" has no "kind" and its ending does not say what it is.`, `Set "kind" to one of: ${MEDIA_KINDS.map((k) => `"${k}"`).join(", ")}.`);
      return;
    }
    let id = str(ctx, item, "id", path, LIMITS.maxIdLength);
    if (id === undefined) id = `${{ image: "p", video: "v", music: "m", sound: "s", voice: "r" }[kind]}${out.filter((m) => m.kind === kind).length + 1}`;
    if (!MEDIA_ID_PATTERN.test(id)) {
      ctx.error("bad-id", `${path}.id`, `The media id "${id}" may use only letters, digits, "_" and "-".`, `Rename it, for example "p1".`);
      return;
    }
    if (seen.has(id.toLowerCase())) {
      ctx.error("duplicate-id", `${path}.id`, `Another media entry already uses the id "${id}".`, `Give each file its own id.`);
      return;
    }
    seen.add(id.toLowerCase());
    const entry: SceneMedia = { id, file, kind };
    const caption = str(ctx, item, "caption", path, LIMITS.maxTextLength);
    if (caption !== undefined) entry.caption = caption;
    const focus = focusPoint(ctx, item, path);
    if (focus) entry.focus = focus;
    if (has(item, "in")) entry.in = num(ctx, item, "in", path, 0, 0, 36000);
    if (has(item, "out")) entry.out = num(ctx, item, "out", path, 0, 0, 36000);
    if (entry.in !== undefined && entry.out !== undefined && entry.out <= entry.in) {
      ctx.warn("bad-trim", `${path}.out`, `"out" (${entry.out}s) is not after "in" (${entry.in}s), so the whole file is used.`, `Set "out" larger than "in", or remove both.`);
      delete entry.in;
      delete entry.out;
    }
    if (has(item, "volume")) entry.volume = num(ctx, item, "volume", path, 1, MEDIA_RANGES.volume[0], MEDIA_RANGES.volume[1]);
    if (has(item, "loop")) entry.loop = bool(ctx, item, "loop", path, false);
    const restyle = readRestyle(ctx, item, path);
    if (restyle) entry.restyle = restyle;
    const depth = readDepth(ctx, item, path);
    if (depth) entry.depth = depth;
    out.push(entry);
  });
  return out;
}

function readBeat(ctx: Ctx, item: unknown, path: string): SceneBeat | undefined {
  // a beat may be written as just the name of its file: "p3", "IMG_0042.jpg", "photo 3"
  if (typeof item === "string") return item.trim() === "" ? undefined : { media: item.trim().slice(0, 200) };
  if (!isRec(item)) {
    ctx.error("wrong-type", path, `Each beat must be an object (or the name of a file) but ${describe(item)} was given.`, `Write a beat as { "media": "p1", "caption": "The first day" }.`);
    return undefined;
  }
  checkKnown(ctx, item, path, ["media", "title", "duration", "caption", "captionPosition", "say", "speaker", "motion", "fit", "transition", "transitionTime", "in", "out", "volume", "sound", "soundVolume", "focus", "color", "at", "restyle", "depth"]);
  const beat: SceneBeat = {};
  const media = str(ctx, item, "media", path, 200);
  if (media !== undefined && media.trim() !== "") beat.media = media.trim();
  const title = str(ctx, item, "title", path, LIMITS.maxTextLength);
  if (title !== undefined) beat.title = title;
  if (has(item, "duration")) beat.duration = num(ctx, item, "duration", path, 3, MEDIA_RANGES.duration[0], MEDIA_RANGES.duration[1]);
  const caption = str(ctx, item, "caption", path, LIMITS.maxTextLength);
  if (caption !== undefined) beat.caption = caption;
  if (has(item, "captionPosition")) beat.captionPosition = oneOf(ctx, item, "captionPosition", path, CAPTION_POSITIONS, "bottom");
  const say = str(ctx, item, "say", path, LIMITS.maxTextLength);
  if (say !== undefined) beat.say = say;
  const speaker = str(ctx, item, "speaker", path, LIMITS.maxNameLength);
  if (speaker !== undefined) beat.speaker = speaker;
  if (has(item, "motion")) beat.motion = oneOf(ctx, item, "motion", path, MEDIA_MOTIONS, "auto");
  if (has(item, "fit")) beat.fit = oneOf(ctx, item, "fit", path, MEDIA_FITS, "auto");
  if (has(item, "transition")) beat.transition = oneOf(ctx, item, "transition", path, MEDIA_TRANSITIONS, "fade");
  if (has(item, "transitionTime")) beat.transitionTime = num(ctx, item, "transitionTime", path, SEQUENCE_DEFAULTS.transitionTime, MEDIA_RANGES.transitionTime[0], MEDIA_RANGES.transitionTime[1]);
  if (has(item, "in")) beat.in = num(ctx, item, "in", path, 0, 0, 36000);
  if (has(item, "out")) beat.out = num(ctx, item, "out", path, 0, 0, 36000);
  if (beat.in !== undefined && beat.out !== undefined && beat.out <= beat.in) {
    ctx.warn("bad-trim", `${path}.out`, `"out" (${beat.out}s) is not after "in" (${beat.in}s), so the whole clip is used.`, `Set "out" larger than "in", or remove both.`);
    delete beat.in;
    delete beat.out;
  }
  if (has(item, "volume")) beat.volume = num(ctx, item, "volume", path, 1, MEDIA_RANGES.volume[0], MEDIA_RANGES.volume[1]);
  const sound = str(ctx, item, "sound", path, 200);
  if (sound !== undefined && sound.trim() !== "") beat.sound = sound.trim();
  if (has(item, "soundVolume")) beat.soundVolume = num(ctx, item, "soundVolume", path, 1, MEDIA_RANGES.volume[0], MEDIA_RANGES.volume[1]);
  const focus = focusPoint(ctx, item, path);
  if (focus) beat.focus = focus;
  const colour = color(ctx, item, "color", path, undefined);
  if (colour !== undefined) beat.color = colour;
  if (has(item, "at")) beat.at = num(ctx, item, "at", path, 0, 0, LIMITS.maxDurationSeconds);
  const restyle = readRestyle(ctx, item, path);
  if (restyle) beat.restyle = restyle;
  const depth = readDepth(ctx, item, path);
  if (depth) beat.depth = depth;
  if (beat.media === undefined && beat.title === undefined && beat.caption === undefined && beat.say === undefined) {
    ctx.warn("empty-beat", path, `This beat has no "media", "title", "caption" or "say", so it shows nothing.`, `Give it a "media" (such as "p1") or a "title".`);
    return undefined;
  }
  return beat;
}

function readSequence(ctx: Ctx, input: unknown): SceneSequence | undefined {
  if (input === undefined) return undefined;
  // a bare list of beats is shorthand for { "beats": [...] }
  const o: Rec = Array.isArray(input) ? { beats: input } : isRec(input) ? input : {};
  if (!Array.isArray(input) && !isRec(input)) {
    ctx.error("wrong-type", "$.sequence", `"sequence" must be an object (or a list of beats) but ${describe(input)} was given.`, `Write sequence as { "beats": [{ "media": "p1", "caption": "The first day" }] }.`);
    return undefined;
  }
  checkKnown(ctx, o, "$.sequence", ["beats", "plane", "fit", "motion", "transition", "transitionTime", "photoSeconds", "captions", "music", "musicVolume", "duck", "startAt", "tail", "restyle", "depth"]);
  const raw = o.beats;
  if (raw !== undefined && !Array.isArray(raw)) {
    ctx.error("wrong-type", "$.sequence.beats", `"beats" must be a list but ${describe(raw)} was given.`, `Write beats as [{ "media": "p1" }, { "media": "p2" }].`);
    return undefined;
  }
  const list = (raw as unknown[] | undefined) ?? [];
  if (list.length > LIMITS.maxBeats) {
    ctx.error("too-many", "$.sequence.beats", `There are ${list.length} beats; the limit is ${LIMITS.maxBeats}.`, `Remove beats until ${LIMITS.maxBeats} or fewer remain.`);
    return undefined;
  }
  const beats: SceneBeat[] = [];
  list.forEach((item, i) => {
    const beat = readBeat(ctx, item, `$.sequence.beats[${i}]`);
    if (beat) beats.push(beat);
  });
  const capsIn = isRec(o.captions) ? o.captions : {};
  if (o.captions !== undefined && !isRec(o.captions)) ctx.error("wrong-type", "$.sequence.captions", `"captions" must be an object but ${describe(o.captions)} was given.`, `Write captions as { "position": "bottom", "size": 0.05 }.`);
  checkKnown(ctx, capsIn, "$.sequence.captions", ["position", "size", "color", "box"]);
  const d = SEQUENCE_DEFAULTS;
  const music = str(ctx, o, "music", "$.sequence", 200);
  const sequence: SceneSequence = {
    beats,
    plane: oneOf(ctx, o, "plane", "$.sequence", SEQUENCE_PLANES, d.plane),
    fit: oneOf(ctx, o, "fit", "$.sequence", MEDIA_FITS, d.fit),
    motion: oneOf(ctx, o, "motion", "$.sequence", MEDIA_MOTIONS, d.motion),
    transition: oneOf(ctx, o, "transition", "$.sequence", MEDIA_TRANSITIONS, d.transition),
    transitionTime: num(ctx, o, "transitionTime", "$.sequence", d.transitionTime, MEDIA_RANGES.transitionTime[0], MEDIA_RANGES.transitionTime[1]),
    photoSeconds: num(ctx, o, "photoSeconds", "$.sequence", d.photoSeconds, MEDIA_RANGES.photoSeconds[0], MEDIA_RANGES.photoSeconds[1]),
    captions: {
      position: oneOf(ctx, capsIn, "position", "$.sequence.captions", CAPTION_POSITIONS, d.captions.position),
      size: num(ctx, capsIn, "size", "$.sequence.captions", d.captions.size, MEDIA_RANGES.captionSize[0], MEDIA_RANGES.captionSize[1]),
      color: color(ctx, capsIn, "color", "$.sequence.captions", d.captions.color),
      box: bool(ctx, capsIn, "box", "$.sequence.captions", d.captions.box),
    },
    musicVolume: num(ctx, o, "musicVolume", "$.sequence", d.musicVolume, MEDIA_RANGES.musicVolume[0], MEDIA_RANGES.musicVolume[1]),
    duck: bool(ctx, o, "duck", "$.sequence", d.duck),
    startAt: num(ctx, o, "startAt", "$.sequence", d.startAt, MEDIA_RANGES.startAt[0], MEDIA_RANGES.startAt[1]),
    tail: num(ctx, o, "tail", "$.sequence", d.tail, MEDIA_RANGES.tail[0], MEDIA_RANGES.tail[1]),
  };
  if (music !== undefined && music.trim() !== "") sequence.music = music.trim();
  const restyle = readRestyle(ctx, o, "$.sequence");
  if (restyle) sequence.restyle = restyle;
  const depth = readDepth(ctx, o, "$.sequence");
  if (depth) sequence.depth = depth;
  return sequence;
}

function readExport(ctx: Ctx, input: unknown): ExportSettings {
  const o = isRec(input) ? input : {};
  if (input !== undefined && !isRec(input)) ctx.error("wrong-type", "$.export", `"export" must be an object but ${describe(input)} was given.`, `Write export as { "format": "mp4", "quality": "high" }.`);
  checkKnown(ctx, o, "$.export", ["format", "quality"]);
  return { format: oneOf(ctx, o, "format", "$.export", EXPORT_FORMATS, "mp4"), quality: oneOf(ctx, o, "quality", "$.export", QUALITIES, "high") };
}

/**
 * Validate and normalise a parsed scene document. Never throws: every problem
 * comes back as an issue with a JSON path, a plain-words message and a fix.
 * `ok` is false when any issue has severity "error"; warnings never block.
 */
export function validateScene(given: unknown, options: ValidateOptions = {}): ValidationResult {
  const ctx = new Ctx(options);
  try {
    // "do" lists become ordinary keyframes, beats and dialogue before anything is checked
    const directed = directScene(given);
    for (const issue of directed.issues) (issue.severity === "error" ? ctx.error : ctx.warn).call(ctx, issue.code, issue.path, issue.message, issue.fix);
    const input = directed.scene;
    if (!isRec(input)) {
      ctx.error("wrong-type", "$", `A scene must be a JSON object but ${describe(input)} was given.`, `Reply with a single JSON object that starts with { and ends with }.`);
      return { ok: false, scene: null, issues: ctx.issues };
    }
    checkKnown(ctx, input, "$", ["version", "settings", "camera", "shots", "lights", "environment", "post", "objects", "layers", "audio", "animations", "dialogue", "voices", "captions", "export", "look", "sim", "media", "sequence"]);
    let version = SCENE_FORMAT_VERSION;
    if (!has(input, "version")) {
      ctx.warn("missing-version", "$.version", `The scene has no "version", so ${SCENE_FORMAT_VERSION} was assumed.`, `Add "version": "${SCENE_FORMAT_VERSION}" at the top.`);
    } else if (typeof input.version !== "string" || !/^\d+\.\d+$/.test(input.version)) {
      ctx.error("bad-version", "$.version", `"version" must be text like "${SCENE_FORMAT_VERSION}" but ${describe(input.version)} was given.`, `Set "version": "${SCENE_FORMAT_VERSION}".`);
    } else if (input.version.split(".")[0] !== SCENE_FORMAT_VERSION.split(".")[0]) {
      ctx.error("unsupported-version", "$.version", `This scene is version ${input.version}, but this app reads version ${SCENE_FORMAT_VERSION.split(".")[0]}.x.`, `Rewrite the scene as version "${SCENE_FORMAT_VERSION}".`);
    } else {
      version = input.version;
      // Older minor versions (1.0) only lack the newer optional fields, so they are read without a warning.
      if (Number(input.version.split(".")[1]) > Number(SCENE_FORMAT_VERSION.split(".")[1])) ctx.warn("newer-minor-version", "$.version", `This scene is version ${input.version}; this app reads ${SCENE_FORMAT_VERSION}. Newer features will be ignored.`, `Use version "${SCENE_FORMAT_VERSION}" for best results.`);
    }
    const settings = readSettings(ctx, input.settings);
    const camera = readCamera(ctx, input.camera);
    const lights = readLights(ctx, input.lights);
    const environment = readEnvironment(ctx, input.environment);
    const post = readPost(ctx, input.post);
    const objects = readObjects(ctx, input.objects);
    const shots = readShots(ctx, input.shots, settings.duration);
    const layers = readLayers(ctx, input.layers, settings.duration, settings);
    const audio = readAudio(ctx, input.audio, settings.duration);
    const animations = readAnimations(ctx, input.animations, settings.duration);
    const dialogue = readDialogue(ctx, input.dialogue, settings.duration);
    const voices = readVoices(ctx, input.voices);
    const captions = readCaptions(ctx, input.captions);
    const exp = readExport(ctx, input.export);
    const look = readLook(ctx, input.look);
    const sim = readSim(ctx, input.sim);
    const media = readMedia(ctx, input.media);
    const sequence = readSequence(ctx, input.sequence);
    if (ctx.failed) return { ok: false, scene: null, issues: ctx.issues };
    const scene: Scene = { version, settings, camera, shots, lights, environment, post, objects, layers, audio, animations, dialogue, voices, captions, export: exp, look };
    if (sim) scene.sim = sim;
    if (media) scene.media = media;
    if (sequence) scene.sequence = sequence;
    return { ok: true, scene, issues: ctx.issues };
  } catch (e) {
    // Defensive: a validator bug must still surface as a readable error, never a crash.
    ctx.error("internal", "$", `The scene could not be checked (${e instanceof Error ? e.message : "unknown problem"}).`, `Try simplifying the scene and pasting it again.`);
    return { ok: false, scene: null, issues: ctx.issues };
  }
}


/**
 * Accept common text wrappers from saved assistant responses: Markdown fences, short prose,
 * JSONC comments, safe JSON5 syntax and trailing commas. Quoted strings are preserved, including URLs and dialogue.
 */
export function cleanSceneJsonText(text: string): string {
  if (typeof text !== "string") return "";
  let body = text.replace(/^\uFEFF/, "").trim();
  // Accept common Markdown fences, including JSON5 / JSONC and tilde fences.
  const fenced = /(\x60{3}|~{3})(?:json5?|jsonc?|javascript|js)?[ \t]*(?:\r?\n)?([\s\S]*?)\1/i.exec(body);
  if (fenced) body = fenced[2].trim();

  // Remove comments without touching quoted text (JSON uses double quotes; JSON5 also allows single quotes).
  let uncommented = "";
  let quote: '"' | "'" | null = null;
  let escaped = false;
  for (let i = 0; i < body.length; i++) {
    const char = body[i];
    const next = body[i + 1];
    if (quote) {
      uncommented += char;
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      uncommented += char;
      continue;
    }
    if (char === "/" && next === "/") {
      while (i < body.length && body[i] !== "\n" && body[i] !== "\r") i++;
      if (i < body.length) uncommented += body[i];
      continue;
    }
    if (char === "/" && next === "*") {
      const close = body.indexOf("*/", i + 2);
      if (close < 0) {
        uncommented += "/*";
        break;
      }
      for (let j = i + 2; j < close; j++) {
        if (body[j] === "\n" || body[j] === "\r") uncommented += body[j];
      }
      i = close + 1;
      continue;
    }
    uncommented += char;
  }

  // Remove trailing commas outside strings.
  let withoutTrailingCommas = "";
  quote = null;
  escaped = false;
  for (let i = 0; i < uncommented.length; i++) {
    const char = uncommented[i];
    if (quote) {
      withoutTrailingCommas += char;
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      withoutTrailingCommas += char;
      continue;
    }
    if (char === ",") {
      let next = i + 1;
      while (next < uncommented.length && /\s/.test(uncommented[next])) next++;
      if (uncommented[next] === "}" || uncommented[next] === "]") {
        let previous = i - 1;
        while (previous >= 0 && /\s/.test(uncommented[previous])) previous--;
        const previousChar = uncommented[previous];
        // Only strip a genuine trailing comma after a value. Keep malformed [,], {,} and [1,,] invalid.
        if (previousChar !== "[" && previousChar !== "{" && previousChar !== "," && previousChar !== ":") continue;
      }
    }
    withoutTrailingCommas += char;
  }

  // Convert safe, commonly-used JSON5 extensions into strict JSON.
  // Non-finite values (NaN / Infinity) deliberately remain invalid because scene numbers must be finite.
  const readQuoted = (source: string, from: number): { end: number; output: string } | null => {
    const delimiter = source[from] as '"' | "'";
    let value = "";
    let i = from + 1;
    while (i < source.length) {
      const char = source[i];
      if (char === delimiter) {
        return { end: i + 1, output: JSON.stringify(value) };
      }
      if (char === "\n" || char === "\r") return null;
      if (char !== "\\") {
        value += char;
        i++;
        continue;
      }
      i++;
      if (i >= source.length) return null;
      const esc = source[i];
      if (esc === "\n") { i++; continue; }
      if (esc === "\r") { i++; if (source[i] === "\n") i++; continue; }
      const simple: Record<string, string> = {
        "'": "'", '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v", "0": "\0",
      };
      if (Object.prototype.hasOwnProperty.call(simple, esc)) {
        if (esc === "0" && /[0-9]/.test(source[i + 1] ?? "")) return null;
        value += simple[esc];
        i++;
        continue;
      }
      if (esc === "x" || esc === "u") {
        if (esc === "u" && source[i + 1] === "{") {
          const close = source.indexOf("}", i + 2);
          if (close < 0) return null;
          const code = source.slice(i + 2, close);
          if (!/^[0-9a-fA-F]{1,6}$/.test(code)) return null;
          const point = Number.parseInt(code, 16);
          if (point > 0x10ffff) return null;
          value += String.fromCodePoint(point);
          i = close + 1;
          continue;
        }
        const count = esc === "x" ? 2 : 4;
        const digits = source.slice(i + 1, i + 1 + count);
        if (digits.length !== count || !new RegExp("^[0-9a-fA-F]{" + count + "}$").test(digits)) return null;
        value += String.fromCharCode(Number.parseInt(digits, 16));
        i += count + 1;
        continue;
      }
      // JSON5 permits escaping an otherwise ordinary character.
      value += esc;
      i++;
    }
    return null;
  };

  let strict = "";
  for (let i = 0; i < withoutTrailingCommas.length;) {
    const char = withoutTrailingCommas[i];
    if (char === '"' || char === "'") {
      const read = readQuoted(withoutTrailingCommas, i);
      if (!read) {
        strict += char;
        i++;
      } else {
        strict += read.output;
        i = read.end;
      }
      continue;
    }
    if (/[A-Za-z_$]/.test(char)) {
      let end = i + 1;
      while (end < withoutTrailingCommas.length && /[A-Za-z0-9_$]/.test(withoutTrailingCommas[end])) end++;
      const identifier = withoutTrailingCommas.slice(i, end);
      let next = end;
      while (next < withoutTrailingCommas.length && /\s/.test(withoutTrailingCommas[next])) next++;
      strict += withoutTrailingCommas[next] === ":" ? JSON.stringify(identifier) : identifier;
      i = end;
      continue;
    }
    if (char === "+" || char === "-" || char === "." || /[0-9]/.test(char)) {
      const match = /^[+-]?(?:0[xX][0-9a-fA-F]+|0[bB][01]+|0[oO][0-7]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/.exec(withoutTrailingCommas.slice(i));
      if (match) {
        const token = match[0];
        const unsigned = token.replace(/^[+-]/, "");
        const sign = token.startsWith("-") ? -1 : 1;
        const radixMatch = /^0([xXbBoO])/.exec(unsigned);
        const numeric = radixMatch
          ? sign * Number.parseInt(unsigned.slice(2), radixMatch[1].toLowerCase() === "x" ? 16 : radixMatch[1].toLowerCase() === "b" ? 2 : 8)
          : Number(token);
        strict += Number.isFinite(numeric) ? String(numeric) : token;
        i += token.length;
        continue;
      }
    }
    strict += char;
    i++;
  }

  // Keep the first balanced JSON object or array and ignore a short explanation around it.
  const objectStart = strict.indexOf("{");
  const arrayStart = strict.indexOf("[");
  const starts = [objectStart, arrayStart].filter((n) => n >= 0);
  if (starts.length === 0) return strict.trim();
  const start = Math.min(...starts);
  const stack: string[] = [];
  let inString = false;
  escaped = false;
  for (let i = start; i < strict.length; i++) {
    const char = strict[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      continue;
    }
    if (char === "{" || char === "[") stack.push(char);
    else if (char === "}" || char === "]") {
      const opening = stack.pop();
      if ((char === "}" && opening !== "{") || (char === "]" && opening !== "[")) return strict.trim();
      if (stack.length === 0) return strict.slice(start, i + 1).trim();
    }
  }
  return strict.trim();
}

type SceneDocument = Record<string, unknown>;

const SCENE_DOCUMENT_FIELDS = [
  "settings", "camera", "shots", "lights", "environment", "post", "objects", "layers",
  "audio", "animations", "dialogue", "voices", "captions", "export", "look", "sim",
  "entities", "sceneObjects", "scene_objects", "entityList", "entity_list", "sceneLayers", "scene_layers", "animationTracks", "animation_tracks",
] as const;

const EXPLICIT_SCENE_WRAPPERS = [
  "scene", "sceneJson", "scene_json", "sceneData", "scene_data",
  "sceneDocument", "scene_document", "sceneFile", "scene_file",
] as const;

const JSON_WRAPPERS = [
  "project", "document", "data", "result", "output", "payload", "value",
  "content", "response", "message", "text", "output_text", "choices", "messages", "artifacts",
] as const;

function hasSceneDocumentShape(value: Record<string, unknown>): boolean {
  if (typeof value.version === "string" && /^\d+\.\d+$/.test(value.version)) return true;
  return SCENE_DOCUMENT_FIELDS.some((key) => Object.prototype.hasOwnProperty.call(value, key));
}

function normalizeSceneList(value: unknown): unknown {
  if (Array.isArray(value)) return value;
  if (isRec(value)) {
    const entries = Object.entries(value);
    if (entries.length === 0 || !entries.every(([, item]) => isRec(item))) return value;
    return entries.map(([key, item]) => {
      const record = item as Record<string, unknown>;
      return {
        ...record,
        id: typeof record.id === "string" && record.id.trim() !== "" ? record.id : key,
      };
    });
  }
  return value;
}

/** Convert common keyed-list exports and semantic aliases without discarding scene fields. */
function normalizeSceneRecord(record: SceneDocument): SceneDocument {
  const normalized: SceneDocument = { ...record };
  const aliases: Array<{ target: string; keys: string[] }> = [
    { target: "objects", keys: ["entities", "sceneObjects", "scene_objects", "entityList", "entity_list"] },
    { target: "layers", keys: ["sceneLayers", "scene_layers"] },
    { target: "animations", keys: ["animationTracks", "animation_tracks"] },
  ];
  for (const alias of aliases) {
    if (normalized[alias.target] === undefined) {
      const key = alias.keys.find((candidate) => normalized[candidate] !== undefined);
      if (key) normalized[alias.target] = normalized[key];
    }
    if (alias.target === "objects" || alias.target === "layers") {
      if (normalized[alias.target] !== undefined) {
        normalized[alias.target] = normalizeSceneList(normalized[alias.target]);
      }
    }
  }
  if (normalized.shots !== undefined) normalized.shots = normalizeSceneList(normalized.shots);
  return normalized;
}

/**
 * Locate a Scene Studio scene in common JSON export envelopes. An array of
 * object records that each have an id and type is treated as an objects list.
 * Unknown application JSON is never guessed into a scene.
 */
export function extractSceneDocument(input: unknown): SceneDocument | null {
  const seen = new WeakSet<object>();
  const visit = (value: unknown, depth: number): SceneDocument | null => {
    if (depth > 10 || value === null || value === undefined) return null;
    if (typeof value === "string") {
      const body = cleanSceneJsonText(value);
      if (!/^[{["]/.test(body)) return null;
      try {
        return visit(JSON.parse(body) as unknown, depth + 1);
      } catch {
        return null;
      }
    }
    if (typeof value !== "object") return null;
    if (seen.has(value)) return null;
    seen.add(value);
    if (Array.isArray(value)) {
      if (value.length > 0 && value.every((item) => isRec(item) && typeof item.type === "string" && item.type.trim() !== "")) {
        return normalizeSceneRecord({ objects: value }) as SceneDocument;
      }
      const matches = value.map((item) => visit(item, depth + 1)).filter((item): item is SceneDocument => item !== null);
      return matches.length === 1 ? matches[0] : null;
    }
    const record = value as SceneDocument;
    if (hasSceneDocumentShape(record)) return normalizeSceneRecord(record);

    for (const key of EXPLICIT_SCENE_WRAPPERS) {
      if (Object.prototype.hasOwnProperty.call(record, key)) {
        const found = visit(record[key], depth + 1);
        if (found) return found;
      }
    }
    for (const key of JSON_WRAPPERS) {
      if (Object.prototype.hasOwnProperty.call(record, key)) {
        const found = visit(record[key], depth + 1);
        if (found) return found;
      }
    }
    return null;
  };
  return visit(input, 0);
}

/** True when text begins with a JSON/JSONC/JSON5 value, even if its syntax is incomplete. */
export function looksLikeJsonText(text: string): boolean {
  const body = cleanSceneJsonText(text);
  return body.startsWith("{") || body.startsWith("[");
}

/** True for any syntactically valid JSON/JSONC/JSON5 document, scene or not. */
export function isJsonDocumentText(text: string): boolean {
  try {
    JSON.parse(cleanSceneJsonText(text));
    return true;
  } catch {
    return false;
  }
}

/** True only when the document contains a Scene Studio scene or supported scene wrapper. */
export function isSceneJsonText(text: string): boolean {
  try {
    return extractSceneDocument(JSON.parse(cleanSceneJsonText(text)) as unknown) !== null;
  } catch {
    return false;
  }
}

/** Return one canonical, pretty-printed scene document, or null for non-scene JSON. */
export function normalizeSceneJsonText(text: string): string | null {
  try {
    const parsed = JSON.parse(cleanSceneJsonText(text)) as unknown;
    const scene = extractSceneDocument(parsed);
    return scene ? JSON.stringify(scene, null, 2) + "\n" : null;
  } catch {
    return null;
  }
}

/**
 * Parse pasted text (chatbots often wrap JSON in ``` fences) and validate it.
 * Syntax errors report line and column.
 */
export function parseScene(text: string, options: ValidateOptions = {}): ValidationResult {
  const fail = (code: string, message: string, fix: string): ValidationResult => ({ ok: false, scene: null, issues: [{ severity: "error", code, path: "$", message, fix }] });
  if (typeof text !== "string") return fail("wrong-type", "No scene text was provided.", "Paste the scene JSON.");
  const bytes = new TextEncoder().encode(text).length;
  if (bytes > LIMITS.maxJsonBytes) return fail("too-large", `The scene is ${(bytes / 1048576).toFixed(1)} MB; the limit is ${LIMITS.maxJsonBytes / 1048576} MB.`, "Ask the chatbot for a shorter scene.");
  const body = cleanSceneJsonText(text);
  if (body === "") return fail("empty", "Nothing was pasted.", "Paste the scene JSON the chatbot wrote.");
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    let where = "";
    // Engines word syntax errors differently: older ones give "position N", newer ones "line L column C",
    // and some only quote a snippet of the text around the problem. Use whichever is available.
    const pos = /position (\d+)/.exec(msg);
    const lc = /line (\d+) column (\d+)/.exec(msg);
    const snippet = /"(?:\.\.\.)?([\s\S]+?)(?:\.\.\.)?" is not valid JSON/.exec(msg);
    if (pos) {
      const upto = body.slice(0, Number(pos[1]));
      where = ` Near line ${upto.split("\n").length}, column ${upto.length - upto.lastIndexOf("\n")}.`;
    } else if (lc) {
      where = ` Near line ${lc[1]}, column ${lc[2]}.`;
    } else if (snippet) {
      const at = body.indexOf(snippet[1]);
      if (at >= 0) where = ` Near line ${body.slice(0, at).split("\n").length}.`;
    }
    return fail("bad-json", `The text is not valid JSON.${where}`, "Scene Studio removes surrounding explanations and fences, and accepts JSON, JSONC plus safe JSON5 syntax (comments, trailing commas, single-quoted strings and unquoted keys). Fix any remaining syntax errors; NaN and Infinity are not valid scene numbers.");
  }
  const sceneDocument = extractSceneDocument(parsed);
  if (!sceneDocument) {
    // The empty object is a supported partial scene input; the validator fills its defaults.
    if (isRec(parsed) && Object.keys(parsed).length === 0) return validateScene(parsed, options);
    return fail("not-scene", "This is valid JSON, but it does not contain a Scene Studio scene.", "Use a scene object with fields such as \"objects\", \"layers\", \"camera\" or wrap it in a \"scene\" property. General JSON can be attached as reference material.");
  }
  return validateScene(sceneDocument, options);
}
