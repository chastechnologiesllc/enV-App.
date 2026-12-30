/**
 * "do" lists: a scene says what each person or animal does, in order, and this works out the rest: where they are and
 * when (position keyframes), which gesture they are making (timeline beats, or clips in 3D), what they say and when
 * (dialogue lines that take turns), which way they face, and how long the scene has to be.
 *
 *   { "id": "ada", "type": "character", "do": [ { "enter": "left" }, "wave", { "say": "Hello!" } ] }
 *
 * It runs on the raw scene before it is checked, so what comes out is an ordinary scene: nothing after this step needs
 * to know "do" existed. A scene without one comes back untouched.
 */
import { estimateSpokenLines } from "./captions.ts";
import { LIMITS } from "./constants.ts";

type Rec = Record<string, unknown>;
type Facing = "front" | "back" | "left" | "right";
type Mood = "neutral" | "happy" | "sad" | "surprised" | "angry";
/** A "prop" is any other layer or object (a car, a ball, a cloud): it can move, wait and speak. */
type Kind = "person" | "animal" | "person3d" | "prop" | "prop3d";

export interface DirectIssue {
  severity: "error" | "warning";
  code: string;
  path: string;
  message: string;
  fix: string;
}

const isRec = (v: unknown): v is Rec => !!v && typeof v === "object" && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const round = (v: number) => Math.round(v * 1000) / 1000;

/** Where a person layer that does not say stands, and how big: feet on the floor, half the picture tall, smaller in a crowd. */
export function personDefaults(width: number, height: number, sharing = 1): { position: [number, number]; size: [number, number] } {
  const tall = Math.min(height * 0.5, (width * 0.9) / Math.max(1, sharing * 0.6));
  return { position: [width / 2, height * 0.9], size: [round(tall * 0.5), round(tall)] };
}

/** Gestures, with how long one lasts when the step does not say. */
const GESTURES: Readonly<Record<string, number>> = {
  wave: 2,
  cheer: 2,
  point: 2,
  think: 2.5,
  laugh: 2,
  shrug: 1.6,
  jump: 1,
  flex: 2,
  hips: 2,
  crouch: 1.5,
  sit: 3,
  dance: 3,
  talk: 2,
  idle: 1,
};
export const GESTURE_NAMES: readonly string[] = Object.keys(GESTURES);
/** These carry on to the end of the scene when nothing follows them. */
const HOLDS = new Set(["sit", "dance"]);
/** These read best towards the viewer. */
const TO_VIEWER = new Set(["cheer", "dance", "flex"]);

const WORDS: Readonly<Record<string, string>> = {
  greet: "wave",
  hello: "wave",
  clap: "cheer",
  celebrate: "cheer",
  giggle: "laugh",
  hop: "jump",
  squat: "crouch",
  kneel: "crouch",
  duck: "crouch",
  sitdown: "sit",
  stand: "idle",
  rest: "idle",
  walk: "go",
  walkto: "go",
  goto: "go",
  go: "go",
  move: "go",
  moveto: "go",
  run: "runto",
  runto: "runto",
  jog: "runto",
  jogto: "runto",
  sprint: "runto",
  leave: "exit",
  speak: "say",
  tell: "say",
  ask: "say",
  reply: "say",
  answer: "say",
  shout: "say",
  yell: "say",
  whisper: "say",
  exclaim: "say",
  respond: "say",
  drive: "go",
  fly: "go",
  roll: "go",
  slide: "go",
  swim: "go",
  float: "go",
  crawl: "go",
  pause: "wait",
  look: "face",
  lookat: "face",
  turn: "face",
  turnto: "face",
  expression: "mood",
  emotion: "mood",
  feel: "mood",
};
const MODIFIERS = new Set(["for", "seconds", "duration", "time", "at", "start", "order"]);
const CORE = new Set(["say", "wait", "face", "mood", "enter", "exit"]);
const MOODS: Readonly<Record<string, Mood>> = {
  neutral: "neutral",
  calm: "neutral",
  happy: "happy",
  excited: "happy",
  smile: "happy",
  joy: "happy",
  sad: "sad",
  upset: "sad",
  surprised: "surprised",
  shocked: "surprised",
  scared: "surprised",
  angry: "angry",
  mad: "angry",
  frown: "sad",
  cry: "sad",
};

interface Step {
  path: string;
  go?: { to: unknown; run: boolean; kind: "to" | "enter" | "exit"; word: string };
  say?: string;
  gesture?: { name: string; value: unknown };
  wait?: number;
  face?: unknown;
  mood?: Mood;
  seconds?: number;
  at?: number;
  /** Place in a script written as one list for everybody; such steps happen strictly one after another. */
  order?: number;
}

interface Actor {
  id: string;
  kind: Kind;
  item: Rec;
  path: string;
  steps: Step[];
  next: number;
  cursor: number;
  pos: number[];
  /** Drawn height (pixels) or height (metres in 3D), and width in pixels for animals. */
  tall: number;
  wide: number;
  mood?: Mood;
  /** Stretches when the gesture is for the viewer, so talking does not turn them away. */
  viewer: { from: number; to: number }[];
  /** True once the scene has said which way this one faces; the automatic turning then leaves it alone. */
  fixed: boolean;
  keys: { time: number; value: number[] }[];
  beats: { at: number; action: string; expression?: Mood }[];
  turns: { at: number; facing: Facing }[];
  walks: { from: number; to: number }[];
  moved: boolean;
  says: number;
  /** False when a position was written in a way this cannot read: it is left in place for the check to report. */
  readable: boolean;
}

const kindOf = (item: Rec, where: "layers" | "objects"): Kind => {
  if (where === "objects") return item.type === "character" ? "person3d" : "prop3d";
  return item.type === "character" ? "person" : item.type === "animal" ? "animal" : "prop";
};
const isProp = (kind: Kind) => kind === "prop" || kind === "prop3d";

/** The list a scene wrote, wherever it put it. */
const listOf = (item: unknown): unknown =>
  isRec(item) ? (item.do ?? (isRec(item.character) ? item.character.do : undefined)) : undefined;

/** "walks", "waving", "sitting", "said hello": the plain verb, if it is one a step knows. */
function verbFor(word: string): string | undefined {
  const w = word.toLowerCase().replace(/[^a-z]/g, "");
  const tries = [w];
  for (const end of ["ing", "es", "ed", "s"]) {
    if (!w.endsWith(end) || w.length - end.length < 2) continue;
    const base = w.slice(0, -end.length);
    tries.push(base);
    if (end === "ing" || end === "ed") tries.push(`${base}e`, base.replace(/(.)\1$/, "$1"));
  }
  for (const t of tries) {
    if (WORDS[t] !== undefined) return WORDS[t];
    if (GESTURES[t] !== undefined || CORE.has(t) || MOODS[t] !== undefined) return t;
  }
  return undefined;
}

/** "to the left side" is "left"; "over to Ben" is "Ben". */
const plainPlace = (text: string): string =>
  text
    .replace(/^(?:(?:to|towards|toward|the|over|into|in|from|at|off|on|next|beside|near|a|an)\s+)+/i, "")
    .replace(/\s+(?:side|of the (?:picture|screen|stage))$/i, "")
    .trim();

/** A step written as a short sentence: "walk to the left", 'says "Hi"', "waves at ben", "wait 2 seconds". */
function phrase(text: string): [string, unknown] {
  const [, word = "", rest = ""] = /^\s*([A-Za-z_]+)[\s:,]*([\s\S]*?)\s*$/.exec(text) ?? [];
  const known = verbFor(word);
  let verb = known ?? word;
  /** The word as written, unless the rest of the sentence changed what it means. */
  const as = (v: string) => (v === known ? word : v);
  const lasting = /^(?:for\s+)?(\d+(?:\.\d+)?)\s*(?:s|secs?|seconds?)?$/i.exec(rest);
  if (verb === "say" || (verb === "talk" && rest && !lasting)) return ["say", rest.replace(/^["'\u201c\u2018]+|["'\u201d\u2019]+$/g, "")];
  if (rest === "") return [word, true];
  if (verb === "go" || verb === "runto" || verb === "enter" || verb === "exit") {
    if ((verb === "go" || verb === "runto") && /^(?:off|away)\b/i.test(rest)) verb = "exit";
    else if ((verb === "go" || verb === "runto") && /^(?:in|from)\b/i.test(rest)) verb = "enter";
    const place = plainPlace(rest);
    if (/^(?:off|away|in)?$/i.test(place)) return [as(verb), true];
    return [as(verb), Number.isFinite(Number(place)) ? Number(place) : place];
  }
  if (lasting) return [word, Number(lasting[1])];
  if (verb === "face") return [word, /^around$/i.test(rest) ? "back" : plainPlace(rest)];
  return [word, /^(?:at|to|towards?)\s/i.test(rest) ? plainPlace(rest) : rest];
}

/** Lists inside the list, and several lines given to one "say", become separate steps. */
function expandSteps(list: unknown[]): unknown[] {
  return list.flatMap((raw): unknown[] => {
    if (Array.isArray(raw)) return typeof raw[0] === "string" ? [raw.length > 1 ? { [raw[0]]: raw[1] } : raw[0]] : [raw];
    if (isRec(raw)) {
      const key = Object.keys(raw).find((k) => verbFor(k) === "say" && Array.isArray(raw[k]));
      if (key) return (raw[key] as unknown[]).map((line) => ({ ...raw, [key]: line }));
    }
    return [raw];
  }).flatMap((raw): unknown[] => {
    // a speech too long for one line is spoken sentence by sentence
    if (!isRec(raw)) return [raw];
    const key = Object.keys(raw).find((k) => verbFor(k) === "say" && typeof raw[k] === "string" && (raw[k] as string).length > LIMITS.maxTextLength);
    return key ? inPieces(raw[key] as string).map((line) => ({ ...raw, [key]: line })) : [raw];
  });
}

/** Cuts at sentence ends (or, failing that, between words) so no piece is over the limit for one line. */
function inPieces(text: string): string[] {
  const out: string[] = [];
  let rest = text.trim();
  while (rest.length > LIMITS.maxTextLength) {
    const head = rest.slice(0, LIMITS.maxTextLength);
    const sentence = Math.max(head.lastIndexOf(". "), head.lastIndexOf("! "), head.lastIndexOf("? "));
    const space = head.lastIndexOf(" ");
    const at = sentence > 0 ? sentence + 1 : space > 0 ? space : LIMITS.maxTextLength;
    out.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  return rest ? [...out, rest] : out;
}

function readStep(raw: unknown, path: string, warn: (path: string, message: string) => void): Step | undefined {
  let entries: [string, unknown][];
  if (typeof raw === "string") {
    entries = [phrase(raw)];
  } else if (isRec(raw)) {
    entries = Object.entries(raw);
    const named = entries.find(([k]) => k === "action" || k === "do" || k === "type");
    if (named && typeof named[1] === "string") {
      const value = raw.value ?? raw.to ?? raw.text ?? true;
      entries = [[named[1], value], ...entries.filter(([k]) => k !== named[0] && !["value", "to", "text"].includes(k))];
    }
  } else {
    warn(path, `A step must be a word or an object, such as "wave" or { "say": "Hi" }.`);
    return undefined;
  }

  const step: Step = { path };
  for (const [key, written] of entries) {
    let value = written;
    const plain = key.toLowerCase().replace(/[^a-z]/g, "");
    if (MODIFIERS.has(plain)) {
      const n = typeof value === "string" ? parseFloat(value) : Number(value);
      if (Number.isFinite(n) && n >= 0) step[plain === "order" ? "order" : plain === "at" || plain === "start" ? "at" : "seconds"] = n;
      continue;
    }
    // "say": "Hi", "to": "ben" - who it is said to
    if ((plain === "to" || plain === "target" || plain === "towards") && entries.length > 1) {
      step.face = value;
      continue;
    }
    let verb = verbFor(plain) ?? plain;
    // { "say": { "text": "Hi", "mood": "happy" } } and { "wave": { "seconds": 2 } }
    if (isRec(value) && verb !== "go" && verb !== "runto" && verb !== "enter" && verb !== "exit") {
      const mood = MOODS[String(value.mood ?? value.expression ?? value.emotion ?? "").toLowerCase()];
      if (mood) step.mood = mood;
      const lasts = Number(value.seconds ?? value.for ?? value.duration);
      if (Number.isFinite(lasts) && lasts >= 0) step.seconds = lasts;
      value = value.text ?? value.words ?? value.value ?? (Number.isFinite(lasts) ? lasts : true);
    }
    if (typeof value === "string" && GESTURES[verb] !== undefined && verb !== "talk") {
      const n = /^\s*(\d+(?:\.\d+)?)\s*(?:s|secs?|seconds?)?\s*$/i.exec(value);
      if (n) value = Number(n[1]);
    }
    if (verb === "wait" && typeof value === "string") value = parseFloat(value);
    // "talk": "Hi" is speech; "talk": 2 is just talking with the hands
    if (verb === "talk" && typeof value === "string") verb = "say";
    if (verb === "go" || verb === "runto") step.go = { to: value, run: verb === "runto", kind: "to", word: key };
    else if (verb === "enter" || verb === "exit") step.go = { to: value, run: false, kind: verb, word: key };
    else if (verb === "say") {
      if (typeof value === "string" && value.trim()) step.say = value.trim();
      else warn(path, `"say" needs the words, such as { "say": "Hello!" }.`);
    } else if (verb === "wait") step.wait = finite(Number(value)) && typeof value !== "boolean" ? Math.max(0, Number(value)) : 1;
    else if (verb === "face") step.face = value;
    else if (verb === "mood") {
      const mood = MOODS[String(value).toLowerCase()];
      if (mood) step.mood = mood;
      else warn(path, `"${String(value)}" is not a mood. Use happy, sad, surprised, angry or neutral.`);
    } else if (GESTURES[verb] !== undefined) step.gesture = { name: verb, value };
    else if (MOODS[verb] !== undefined) step.mood = MOODS[verb];
    else
      warn(path, `"${key}" is not something a person or animal can do. Use walkTo, runTo, enter, exit, say, wait, face, mood or one of: ${Object.keys(GESTURES).join(", ")}.`);
  }
  // "runs in from the left" comes in at a run
  if (step.go && typeof raw === "string" && verbFor(raw.trim().split(/[\s:,]+/)[0]) === "runto") step.go.run = true;
  const empty = !step.go && step.say === undefined && !step.gesture && step.wait === undefined && step.face === undefined && !step.mood && step.at === undefined;
  return empty ? undefined : step;
}

export function directScene(input: unknown): { scene: unknown; issues: DirectIssue[] } {
  const issues: DirectIssue[] = [];
  if (!isRec(input)) return { scene: input, issues };
  const any = (list: unknown) => Array.isArray(list) && list.some((item) => listOf(item) !== undefined);
  if (!any(input.layers) && !any(input.objects)) return { scene: input, issues };

  const scene = structuredClone(input) as Rec;
  const warn = (path: string, message: string, code = "do-step") =>
    issues.push({ severity: "warning", code, path, message, fix: "See the list of things a \"do\" step may say." });

  const settings: Rec = isRec(scene.settings) ? scene.settings : {};
  scene.settings = settings;
  const width = finite(settings.width) && settings.width > 0 ? settings.width : 1080;
  const height = finite(settings.height) && settings.height > 0 ? settings.height : 1920;
  const voices: Rec = isRec(scene.voices) ? scene.voices : {};

  // ---- who is on the stage --------------------------------------------------------------------------------------
  const actors: Actor[] = [];
  const stage: Actor[] = [];
  /** Everything with a place that somebody might walk to: a tree, a car, a chair. */
  const places = new Map<string, { pos: number[]; wide: number }>();
  const lists = [
    ["layers", Array.isArray(scene.layers) ? scene.layers : []],
    ["objects", Array.isArray(scene.objects) ? scene.objects : []],
  ] as const;
  const unplaced = (lists[0][1] as unknown[]).filter(
    (l): l is Rec => isRec(l) && (l.type === "character" || l.type === "animal") && l.position === undefined,
  );
  // people and animals that do not say where they are share the floor side by side
  unplaced.forEach((layer, i) => {
    layer.position = [round((width * (i + 1)) / (unplaced.length + 1)), round(height * 0.9)];
  });

  for (const [where, items] of lists) {
    items.forEach((item, index) => {
      if (!isRec(item)) return;
      const written = listOf(item);
      const kind = kindOf(item, where);
      const path = `$.${where}[${index}]`;
      const placed = item.position;
      if (written !== undefined) {
        delete item.do;
        if (isRec(item.character)) delete item.character.do;
      }
      if (typeof item.id !== "string") {
        if (written !== undefined) warn(`${path}.do`, `Give this an "id" so that its "do" list can be used.`, "do-ignored");
        return;
      }
      if (kind === "person" && item.size === undefined) item.size = personDefaults(width, height, unplaced.length).size;
      const pair = (v: unknown, fallback: number[]) => (Array.isArray(v) && v.every(finite) && v.length === fallback.length ? [...(v as number[])] : [...fallback]);
      const scale = Array.isArray(item.scale) ? item.scale : [item.scale ?? 1, item.scale ?? 1];
      const times = (i: number) => (finite(scale[i]) ? Math.abs(scale[i] as number) : 1);
      const character: Rec = isRec(item.character) ? item.character : {};
      const params: Rec = isRec(item.params) ? item.params : {};
      let tall: number, wide: number, pos: number[];
      if (isProp(kind)) {
        const size = pair(item.size, [Math.min(width, height) * 0.6, Math.min(width, height) * 0.5]);
        pos = kind === "prop" ? pair(item.position, [width / 2, height / 2]) : pair(item.position, [0, 0, 0]);
        tall = kind === "prop" ? size[1] * times(1) : 1;
        wide = kind === "prop" ? size[0] * times(0) : 1;
        if (written === undefined) {
          if (item.position !== undefined) places.set(item.id, { pos, wide });
          return;
        }
        item.position ??= [...pos];
      } else if (kind === "person3d") {
        pos = pair(item.position, [0, 0, 0]);
        tall = (finite(params.height) ? params.height : params.age === "child" ? 1.3 : 1.7) * times(1);
        wide = tall * 0.3;
      } else {
        const fallbackSize = kind === "animal" ? [Math.min(width, height) * 0.6, Math.min(width, height) * 0.5] : personDefaults(width, height).size;
        const size = pair(item.size, fallbackSize);
        pos = pair(item.position, [width / 2, height * 0.9]);
        const cm = finite(character.heightCm) ? character.heightCm : finite(character.age) && character.age < 13 ? 135 : 170;
        tall = kind === "person" ? (size[1] * times(1) * cm) / 180 : size[1] * times(1);
        wide = kind === "person" ? tall * 0.3 : size[0] * times(0);
      }
      const start = finite(item.start) ? item.start : 0;
      const steps: Step[] = [];
      if (written !== undefined) {
        const list = expandSteps(Array.isArray(written) ? written : [written]);
        if (list.length > 100) warn(`${path}.do`, `This "do" list has ${list.length} steps; only the first 100 are used.`);
        list.slice(0, 100).forEach((raw, i) => {
          const step = readStep(raw, `${path}.do[${i}]`, warn);
          if (step) steps.push(step);
        });
      }
      // somebody who would never be seen is put back on the picture (positions are in pixels)
      if ((kind === "person" || kind === "animal") && steps.length) {
        const size = item.size;
        if (kind === "person" && Array.isArray(size) && finite(size[1]) && size[1] > 0 && size[1] < height * 0.08) {
          item.size = personDefaults(width, height, unplaced.length).size;
          tall = personDefaults(width, height, unplaced.length).size[1];
          wide = tall * 0.3;
          warn(`${path}.size`, `"${item.id}" was too small to see, so the usual size was used.`, "off-picture");
        }
        if (!steps.some((s) => s.go) && (pos[0] < 0 || pos[0] > width || pos[1] - tall > height * 0.85 || pos[1] < tall * 0.25)) {
          pos = [width / 2, height * 0.9];
          item.position = [...pos];
          warn(`${path}.position`, `"${item.id}" stood outside the picture, so they were moved onto it. x runs from 0 to ${width}, y from 0 to ${height}.`, "off-picture");
        }
      }
      const face = character.facing ?? params.facing;
      const actor: Actor = {
        id: item.id,
        kind,
        item,
        path,
        steps,
        next: 0,
        cursor: start + 0.2,
        pos,
        tall: Math.max(tall, 0.01),
        wide: Math.max(wide, 0.01),
        fixed: typeof face === "string",
        keys: [{ time: 0, value: [...pos] }],
        beats: [{ at: 0, action: "idle" }],
        turns: [{ at: 0, facing: typeof face === "string" ? (face as Facing) : "front" }],
        walks: [],
        viewer: [],
        moved: false,
        says: 0,
        readable: placed === undefined || (Array.isArray(placed) && placed.length === pos.length && placed.every(finite)),
      };
      stage.push(actor);
      if (steps.length) actors.push(actor);
    });
  }

  // ---- speech -----------------------------------------------------------------------------------------------------
  const dialogue: Rec[] = Array.isArray(scene.dialogue) ? (scene.dialogue as unknown[]).filter(isRec) : [];
  const speedOf = (speaker: string) => {
    const v = voices[speaker];
    return isRec(v) && finite(v.speed) && v.speed > 0 ? v.speed : 1;
  };
  const length = (speaker: string, text: string) =>
    estimateSpokenLines([{ speaker, text, start: 0 }], { [speaker]: { voice: "default", speed: speedOf(speaker) } })[0]?.end ?? 0.5;
  /** Stretches of time somebody is already talking. */
  const taken: [number, number][] = dialogue.flatMap((d) =>
    typeof d.text === "string" && finite(d.start) ? [[d.start, d.start + length(String(d.speaker), d.text)] as [number, number]] : [],
  );
  const lines: { actor: Actor; from: number; to: number }[] = [];
  let spoken = 0;
  const slot = (from: number, lasts: number) => {
    let at = Math.max(from, spoken);
    for (const [a, b] of [...taken].sort((x, y) => x[0] - y[0])) if (at < b + 0.2 && at + lasts > a - 0.2) at = b + 0.25;
    return at;
  };

  // ---- where things are -------------------------------------------------------------------------------------------
  /** "Ada Lovelace", "ada_lovelace" and "AdaLovelace" all name the same one. */
  const loose = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");
  function find(me: Actor, name: unknown): { pos: number[]; wide: number; id?: string } | undefined {
    if (typeof name !== "string" || !loose(name)) return undefined;
    const others = stage.filter((a) => a !== me);
    const hit =
      others.find((a) => a.id === name && a.kind === me.kind) ?? others.find((a) => a.id === name) ?? others.find((a) => loose(a.id) === loose(name));
    if (hit) return hit;
    const id = places.has(name) ? name : [...places.keys()].find((k) => loose(k) === loose(name));
    return id !== undefined && id !== me.id ? places.get(id) : undefined;
  }
  const spot = (actor: Actor, to: unknown): number[] | undefined => {
    const three = actor.kind === "person3d" || actor.kind === "prop3d";
    const here = actor.pos;
    const along = (x: number) => (three ? [x, here[1], here[2]] : [x, here[1]]);
    const off = three ? 7 : actor.kind === "prop" ? actor.wide * 0.6 : actor.tall * 0.35;
    // { "x": 600 }, { "x": 1, "z": -2 }, { "id": "ben" }
    if (isRec(to)) {
      const named = to.id ?? to.target ?? to.name;
      if (typeof named === "string") return spot(actor, named);
      if (!finite(to.x)) return undefined;
      if (three) return [to.x, finite(to.y) ? to.y : here[1], finite(to.z) ? to.z : here[2]];
      return [to.x, finite(to.y) ? to.y : here[1]];
    }
    if (finite(to)) return along(!three && to > 0 && to <= 1 ? to * width : to);
    if (Array.isArray(to) && to.every(finite)) {
      if (three) return to.length === 3 ? [...(to as number[])] : to.length === 2 ? [to[0] as number, here[1], to[1] as number] : undefined;
      return to.length >= 2 ? [to[0] as number, to[1] as number] : undefined;
    }
    if (typeof to !== "string") return undefined;
    const percent = /^\s*(-?[\d.]+)\s*%\s*$/.exec(to);
    if (percent) return along(three ? (Number(percent[1]) / 100 - 0.5) * 6 : (Number(percent[1]) / 100) * width);
    const other = find(actor, to) ?? find(actor, plainPlace(to));
    if (other) {
      // stand beside them, on the side we are coming from
      const gap = three ? 0.8 : Math.min(width * 0.3, ((actor.wide + other.wide) / 2) * 1.15);
      // already that close: stay, rather than step back
      if (Math.abs(here[0] - other.pos[0]) <= gap) return [...here];
      const side = here[0] <= other.pos[0] ? -1 : 1;
      return three ? [other.pos[0] + side * gap, here[1], other.pos[2]] : [other.pos[0] + side * gap, here[1]];
    }
    const word = plainPlace(to).toLowerCase().replace(/[^a-z]/g, "");
    if (word === "left") return along(three ? -2 : width * 0.22);
    if (word === "right") return along(three ? 2 : width * 0.78);
    if (word === "center" || word === "centre" || word === "middle") return along(three ? 0 : width * 0.5);
    if (word === "offleft" || word === "offscreenleft") return along(three ? -off : -off);
    if (word === "offright" || word === "offscreenright") return along(three ? off : width + off);
    const n = Number(to);
    return to.trim() !== "" && Number.isFinite(n) ? spot(actor, n) : undefined;
  };
  /** Nobody comes to a stop on top of someone standing there: they go just past them, or stop short where the picture ends. */
  const clearOf = (actor: Actor, to: number[]): number[] => {
    if (actor.kind !== "person" || to[0] < 0 || to[0] > width) return to;
    for (const other of stage) {
      if (other === actor || other.kind !== "person") continue;
      const gap = ((actor.wide + other.wide) / 2) * 1.15;
      if (Math.abs(to[0] - other.pos[0]) >= gap * 0.75) continue;
      const side = to[0] >= other.pos[0] ? 1 : -1;
      const past = Math.min(width - actor.wide / 2, Math.max(actor.wide / 2, other.pos[0] + side * gap));
      to = [Math.abs(past - other.pos[0]) >= gap * 0.75 ? past : other.pos[0] - side * gap, to[1]];
    }
    return to;
  };
  const offSide = (actor: Actor, side: unknown) =>
    spot(actor, String(side).toLowerCase().includes("right") ? "offright" : "offleft") as number[];
  const distance = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]));
  const speed = (actor: Actor, run: boolean) =>
    actor.kind === "prop" ? width * (run ? 0.5 : 0.25) : actor.kind === "prop3d" ? (run ? 4 : 2) : actor.kind === "person3d" ? (run ? 3 : 1.2) * (actor.tall / 1.7) : actor.kind === "animal" ? actor.wide * (run ? 1.2 : 0.5) : actor.tall * (run ? 1.5 : 0.65);

  const key = (actor: Actor, time: number, value: number[]) => {
    const at = round(time);
    while (actor.keys.length && actor.keys[actor.keys.length - 1].time >= at) actor.keys.pop();
    actor.keys.push({ time: at, value: value.map(round) });
  };
  const beat = (actor: Actor, time: number, action: string) => {
    const at = round(time);
    while (actor.beats.length && actor.beats[actor.beats.length - 1].at >= at) actor.beats.pop();
    actor.beats.push({ at, action, ...(actor.mood ? { expression: actor.mood } : {}) });
  };
  const turn = (actor: Actor, time: number, facing: Facing) => actor.turns.push({ at: round(time), facing });
  const toward = (a: Actor, b: { pos: number[] }): Facing => (b.pos[0] >= a.pos[0] ? "right" : "left");

  const faceWord = (actor: Actor, value: unknown): Facing | undefined => {
    const other = find(actor, value);
    if (other) return toward(actor, other);
    const word = String(value).toLowerCase();
    if (word === "camera" || word === "viewer" || word === "front" || word === "forward") return "front";
    return word === "left" || word === "right" || word === "back" ? word : undefined;
  };

  // ---- the performance, earliest first; lines are spoken in turns ------------------------------------------------------
  // Everybody's first line in the order they are listed, then everybody's second line, and so on. A line only waits
  // for an earlier one whose speaker is nearly ready: one still busy for a long while does not hold the others up.
  const turns = actors
    .flatMap((actor, order) => actor.steps.filter((s) => s.say !== undefined).map((step, nth) => ({ actor, step, nth, order })))
    .sort((a, b) => a.nth - b.nth || a.order - b.order);
  const said = new Set<Step>();
  const ready = (actor: Actor, line: Step) => {
    let at = actor.cursor;
    let from = actor.pos;
    for (const step of actor.steps.slice(actor.next)) {
      if (step.at !== undefined) at = Math.max(at, step.at);
      if (step === line) return at;
      const to = step.go && (step.go.kind === "to" ? spot(actor, step.go.to) : step.go.kind === "exit" ? offSide(actor, step.go.to) : from);
      const walking = step.go ? (step.seconds ?? distance(step.go.kind === "enter" ? offSide(actor, step.go.to) : from, to ?? from) / speed(actor, step.go.run)) : 0;
      if (to) from = to;
      const gesture = step.gesture ? (step.seconds ?? (finite(step.gesture.value) ? step.gesture.value : GESTURES[step.gesture.name])) : 0;
      const speech = step.say === undefined ? 0 : length(actor.id, step.say) + 0.25;
      at += Math.max(walking, gesture, speech, step.wait ?? 0);
    }
    return at;
  };
  const blocked = (actor: Actor, line: Step) => {
    for (const turn of turns) {
      if (turn.step === line) return false;
      if (!said.has(turn.step) && turn.actor !== actor && ready(turn.actor, turn.step) <= actor.cursor + 5) return true;
    }
    return false;
  };

  /** When the last step of a shared script ended; the next one starts no earlier. */
  let script = 0;
  for (;;) {
    let actor: Actor | undefined;
    for (const a of actors) {
      const step = a.steps[a.next];
      if (!step || (step.say !== undefined && step.order === undefined && blocked(a, step))) continue;
      const order = step.order ?? -1;
      const best = actor ? (actor.steps[actor.next].order ?? -1) : Infinity;
      if (!actor || order < best || (order === best && a.cursor < actor.cursor)) actor = a;
    }
    if (!actor) break;
    const step = actor.steps[actor.next++];
    const last = actor.next === actor.steps.length;
    if (step.order !== undefined) actor.cursor = Math.max(actor.cursor, script);
    if (step.at !== undefined) actor.cursor = Math.max(actor.cursor, step.at);
    if (step.mood) {
      actor.mood = step.mood === "neutral" ? undefined : step.mood;
      beat(actor, actor.cursor, actor.beats[actor.beats.length - 1].action);
    }
    if (step.face !== undefined) {
      const facing = faceWord(actor, step.face);
      if (facing) {
        turn(actor, actor.cursor, facing);
        actor.fixed = true;
      } else warn(step.path, `"face" takes left, right, front, back or the id of another person or animal.`);
    }

    let t = actor.cursor;
    let end = t;
    let action: string | undefined;

    if (step.go) {
      const { kind, run } = step.go;
      let from = actor.pos;
      let to: number[] | undefined;
      if (kind === "enter") {
        to = clearOf(actor, [...actor.pos]);
        from = offSide(actor, step.go.to);
        // walk in from outside the picture to where they were placed; somebody yet to move waits out there from the start
        if (!actor.moved) actor.keys = [{ time: 0, value: from.map(round) }];
        else key(actor, t - 0.001, from);
      } else if (kind === "exit") {
        const side = step.go.to === true ? (actor.pos[0] < (actor.kind === "person3d" ? 0 : width / 2) ? "left" : "right") : step.go.to;
        to = offSide(actor, side);
      } else {
        const aimed = spot(actor, step.go.to);
        to = aimed && clearOf(actor, aimed);
      }
      if (!to) warn(step.path, `"${step.go.word}" needs a place: a number across the picture, [x, y], "left", "center", "right", "offLeft", "offRight" or someone's id.`);
      else if (distance(from, to) > (actor.kind === "person3d" || actor.kind === "prop3d" ? 0.05 : 2)) {
        const lasts = step.seconds ?? Math.max(0.5, distance(from, to) / speed(actor, run));
        key(actor, t, from);
        key(actor, t + lasts, to);
        actor.pos = to;
        actor.moved = true;
        action = run ? "run" : "walk";
        beat(actor, t, action);
        const dx = to[0] - from[0];
        if (Math.abs(dx) > 1e-6) turn(actor, t, dx > 0 ? "right" : "left");
        actor.walks.push({ from: t, to: t + lasts });
        end = t + lasts;
        // once there, they look back out at the viewer
        if (!actor.fixed) turn(actor, end, "front");
      }
    }

    if (step.gesture && step.gesture.name !== "idle") {
      const { name, value } = step.gesture;
      const lasts = step.seconds ?? (finite(value) ? value : GESTURES[name]);
      const aim = typeof value === "string" ? faceWord(actor, value) : undefined;
      if (actor.kind === "animal") warn(step.path, `Animals can walk, run, wait and speak; "${name}" was left out.`);
      else if (isProp(actor.kind)) warn(step.path, `Only people can "${name}"; "${actor.id}" can move, wait and speak.`);
      else {
        if (!action) beat(actor, t, (action = name));
        if (aim) turn(actor, t, aim);
        else if (TO_VIEWER.has(name)) {
          turn(actor, t, "front");
          actor.viewer.push({ from: t, to: t + lasts });
        }
        else if (name === "sit") {
          const facing = actor.turns[actor.turns.length - 1].facing;
          turn(actor, t, facing === "left" ? "left" : "right");
        }
        end = Math.max(end, t + lasts);
      }
    } else if (step.gesture) end = Math.max(end, t + (step.seconds ?? (finite(step.gesture.value) ? step.gesture.value : 1)));

    if (step.say !== undefined) {
      const lasts = length(actor.id, step.say);
      const at = slot(t, lasts);
      if (!action) beat(actor, at, (action = "talk"));
      dialogue.push({ speaker: actor.id, text: step.say, start: round(at) });
      lines.push({ actor, from: at, to: at + lasts });
      spoken = at + lasts + 0.25;
      said.add(step);
      actor.says++;
      end = Math.max(end, at + lasts);
    }

    if (step.wait !== undefined) end = Math.max(end, t + step.wait);
    // the gesture is over: stand again, unless it is one that stays and nothing follows
    if (action && !(last && HOLDS.has(action))) beat(actor, end, "idle");
    actor.cursor = end;
    if (step.order !== undefined) script = end;
  }

  // ---- people talking turn to each other -------------------------------------------------------------------------------
  const where = (actor: Actor, time: number) => {
    let i = 0;
    while (i + 1 < actor.keys.length && actor.keys[i + 1].time <= time) i++;
    const a = actor.keys[i],
      b = actor.keys[i + 1];
    if (!b || time <= a.time) return a.value[0];
    return a.value[0] + ((b.value[0] - a.value[0]) * (time - a.time)) / (b.time - a.time);
  };
  lines.sort((a, b) => a.from - b.from);
  lines.forEach((line, i) => {
    const speaker = line.actor;
    const x = where(speaker, line.from);
    const before = i > 0 && lines[i - 1].actor !== speaker ? lines[i - 1].actor : undefined;
    const partner =
      before ?? stage.filter((a) => a !== speaker && !isProp(a.kind)).sort((a, b) => Math.abs(where(a, line.from) - x) - Math.abs(where(b, line.from) - x))[0];
    if (!partner) return;
    for (const [me, other] of [
      [speaker, partner],
      [partner, speaker],
    ]) {
      if (me.kind !== "person" || me.fixed) continue;
      // somebody still walking turns as soon as they arrive
      const busy = [...me.walks, ...me.viewer].find((w) => line.from >= w.from - 1e-6 && line.from < w.to);
      const at = busy ? busy.to : line.from;
      // a line that is over before they are free turns nobody
      if (at >= line.to) continue;
      turn(me, at + 0.001, where(other, at) >= where(me, at) ? "right" : "left");
    }
  });

  // ---- no longer, and no more lines, than a scene may have ----------------------------------------------------------------
  const cap = LIMITS.maxDurationSeconds;
  const scripted = new Set<Rec>(dialogue.slice(dialogue.length - lines.length));
  let room = LIMITS.maxDialogueLines - (dialogue.length - scripted.size);
  const fitting = dialogue.filter((d) => !scripted.has(d) || ((d.start as number) < cap - 0.5 && room-- > 0));
  const dropped = dialogue.length - fitting.length;
  const finishAll = Math.max(0, ...actors.map((a) => a.cursor), ...lines.map((l) => l.to));
  if (dropped > 0 || finishAll > cap) {
    warn(
      "$",
      `The "do" lists run for ${Math.ceil(finishAll)} seconds. A scene holds ${cap} seconds and ${LIMITS.maxDialogueLines} spoken lines, so the end was left out${dropped ? ` (${dropped} line(s))` : ""}. Make a second scene for the rest.`,
      "script-too-long",
    );
    for (const actor of actors) {
      const past = actor.keys.findIndex((k) => k.time > cap);
      if (past > 0) {
        const a = actor.keys[past - 1];
        const b = actor.keys[past];
        const part = (cap - a.time) / (b.time - a.time);
        actor.keys = [...actor.keys.slice(0, past), ...(part > 0 ? [{ time: cap, value: a.value.map((v, i) => round(v + (b.value[i] - v) * part)) }] : [])];
      }
      actor.beats = actor.beats.filter((b) => b.at < cap);
      actor.turns = actor.turns.filter((t) => t.at < cap);
    }
  }

  // ---- write it into the scene ------------------------------------------------------------------------------------------
  const animations: unknown[] = Array.isArray(scene.animations) ? scene.animations : [];
  const drop = (target: string, property: string, path: string) => {
    for (let i = animations.length - 1; i >= 0; i--) {
      const a = animations[i];
      if (isRec(a) && a.target === target && a.property === property) {
        animations.splice(i, 1);
        warn(path, `"${target}" has both a "do" list and a "${property}" animation; the "do" list was used.`, "do-overrides");
      }
    }
  };
  for (const actor of actors) {
    const path = `${actor.path}.do`;
    if (actor.moved) {
      drop(actor.id, "position", path);
      animations.push({ target: actor.id, property: "position", easing: "linear", keyframes: actor.keys });
      if (actor.readable) actor.item.position = [...actor.keys[0].value];
    }
    if (actor.kind === "person") {
      const character: Rec = isRec(actor.item.character) ? actor.item.character : {};
      actor.item.character = character;
      if (character.timeline !== undefined) warn(path, `"${actor.id}" has both a "do" list and a "timeline"; the "do" list was used.`, "do-overrides");
      character.timeline = actor.beats;
      delete character.facing;
      character.turns = actor.turns
        .map((t, i) => ({ t, i }))
        .sort((a, b) => a.t.at - b.t.at || a.i - b.i)
        .map(({ t }) => t)
        .filter((t, i, all) => i === 0 || t.facing !== all[i - 1].facing);
    }
    if (actor.kind === "person3d" && actor.beats.some((b) => b.action !== "idle")) {
      drop(actor.id, "clip", path);
      const keyframes = actor.beats
        .filter((b, i, all) => i === 0 || b.action !== all[i - 1].action)
        .map((b) => ({ time: b.at, value: b.action[0].toUpperCase() + b.action.slice(1) }));
      animations.push({ target: actor.id, property: "clip", easing: "step", keyframes });
    }
    if (actor.says > 0 && voices[actor.id] === undefined && actor.kind !== "animal") {
      const source = isRec(actor.item.character) ? actor.item.character : isRec(actor.item.params) ? actor.item.params : {};
      voices[actor.id] = { voice: source.sex === "male" ? "male" : "female" };
    }
  }
  if (animations.length) scene.animations = animations;
  if (fitting.length) scene.dialogue = fitting;
  if (Object.keys(voices).length) scene.voices = voices;

  // ---- long enough for the whole script --------------------------------------------------------------------------------
  const finish = Math.min(cap, finishAll);
  const needed = Math.ceil((finish + 0.5) * 10) / 10;
  // a duration written some other way ("10s") is left for the check to report or the repair to read
  if (settings.duration === undefined || settings.duration === null) settings.duration = Math.min(cap, Math.max(3, needed));
  else if (finite(settings.duration) && finish > settings.duration + 0.05) {
    const longer = Math.min(cap, needed);
    warn("$.settings.duration", `The "do" lists take ${needed} seconds, so "duration" was raised from ${settings.duration} to ${longer}.`, "script-extended");
    settings.duration = longer;
  }
  return { scene, issues };
}
