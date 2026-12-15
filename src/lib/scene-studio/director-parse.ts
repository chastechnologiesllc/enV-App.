/**
 * Plain words → a Brief (director-brief.ts). A rule-based reader: it looks for the things the lexicon knows (looks, skies,
 * weather, places, nouns with counts and colours, verbs, numbers, quoted speech, a few drawing phrases) and says in plain
 * words what it assumed or could not read. It never throws, never runs anything the person typed, and gives the same Brief
 * for the same words.
 */
import { MAX_GENERATORS, MAX_ITEM_CHARS, MAX_SPEECH, MAX_SPEECH_CHARS, MAX_SUBJECTS, emptyBrief, nameToId } from "./director-brief.ts";
import { SKIN_TONES } from "./director-brief.ts";
import { BODY_VOCABULARY, bodyWordsFrom } from "./director-body-words.ts";
import type { Brief, BriefGenerator, BriefSubject, FigureAppearance } from "./director-brief.ts";
import {
  CAMERA_WORDS, CHART_WORDS, COLOURS, DIMENSION_WORDS, FORMAT_WORDS, IGNORED_WORDS, LOOK_WORDS, MAX_COUNT, NOUNS, NUMBER_WORDS, PLACES, SIZE_WORDS, SKY_WORDS, WEATHER_WORDS, nounIndex, verbIndex,
} from "./director-lexicon.ts";
import type { Behaviour, CameraName, FormatName, NounEntry, WeatherName } from "./director-lexicon.ts";
import { parseFormula } from "./generator-expr.ts";
import type { LookDimensionName, LookPresetName } from "./constants.ts";
import type { EnvironmentPresetName } from "./constants.ts";

export const MAX_PROMPT_CHARS = 2000;

const NOUN_INDEX = nounIndex();
const VERB_INDEX = verbIndex();
const NOUN_BY_ID = new Map<string, NounEntry>(NOUNS.map((n) => [n.id, n]));
const PHRASE_TOKENS = new Map<string, string[][]>();
for (const phrase of NOUN_INDEX.phrases) {
  const tokens = phrase.split(" ");
  const list = PHRASE_TOKENS.get(tokens[0]) ?? [];
  list.push(tokens);
  PHRASE_TOKENS.set(tokens[0], list);
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const phraseRegex = (phrase: string): RegExp => new RegExp(`(?<![a-z0-9])${escape(phrase)}(?![a-z0-9])`, "g");

/** Replaces `from..to` with spaces so the same words are not read twice (the string keeps its length). */
const blank = (text: string, from: number, to: number): string => text.slice(0, from) + " ".repeat(to - from) + text.slice(to);

interface PhraseHit {
  key: string;
  phrase: string;
  index: number;
}

/** Every place one of the phrases of each group appears. Longer phrases first, so "pencil sketch" wins over "sketch". */
function findPhrases<K extends string>(low: string, groups: Readonly<Record<K, readonly string[]>>): PhraseHit[] {
  const hits: PhraseHit[] = [];
  for (const key of Object.keys(groups) as K[]) {
    for (const phrase of groups[key]) {
      for (const m of low.matchAll(phraseRegex(phrase))) hits.push({ key, phrase, index: m.index ?? 0 });
    }
  }
  return hits.sort((a, b) => b.phrase.length - a.phrase.length || a.index - b.index);
}

/** The best group: the one with the longest phrase, earliest on a tie. Returns the hits that belong to it, for blanking. */
function pick<K extends string>(low: string, groups: Readonly<Record<K, readonly string[]>>): { key: K | null; low: string } {
  const hits = findPhrases(low, groups);
  if (hits.length === 0) return { key: null, low };
  let out = low;
  for (const h of hits) out = blank(out, h.index, h.index + h.phrase.length);
  return { key: hits[0].key as K, low: out };
}

/** Look words that only hint at a look ("a lesson", "a movie"): an explicit one ("pencil", "cartoon") wins over them wherever it is written. */
const WEAK_LOOK_WORDS: ReadonlySet<string> = new Set(["lesson", "tutorial", "slide", "slides", "whiteboard lesson", "explainer", "infographic", "illustration", "film", "movie", "funny", "silly", "comedy", "documentary", "real life"]);

const APPROXIMATE_LOOK_WORDS: Readonly<Record<string, { preset: LookPresetName; note: string }>> = {
  watercolor: { preset: "flat", note: "There is no dedicated watercolor renderer yet, so I used the closest supported flat-colour illustration look." },
  watercolour: { preset: "flat", note: "There is no dedicated watercolour renderer yet, so I used the closest supported flat-colour illustration look." },
  gouache: { preset: "flat", note: "There is no dedicated gouache renderer yet, so I used the closest supported flat-colour illustration look." },
  "oil painting": { preset: "realistic", note: "There is no dedicated oil-painting renderer yet, so I used the realistic look." },
  "pixel art": { preset: "flat", note: "There is no dedicated pixel-grid renderer yet, so I used the supported flat-colour look." },
  claymation: { preset: "cartoon", note: "There is no dedicated clay-surface renderer yet, so I used the supported cartoon look." },
  "stop motion": { preset: "cartoon", note: "There is no dedicated stop-motion renderer yet, so I used the supported cartoon look." },
};

function pickLook(low: string): { key: LookPresetName | null; low: string; note?: string } {
  const hits = findPhrases(low, LOOK_WORDS);
  if (hits.length > 0) {
    let out = low;
    for (const h of hits) {
      // "stick figure" is both a line-art cue and the actual subject the person wants drawn.
      // Keep that noun phrase available to nounIndex while still recording the line look.
      const alsoSubject = h.key === "line" && /^stick figures?$/.test(h.phrase);
      if (!alsoSubject) out = blank(out, h.index, h.index + h.phrase.length);
    }
    const explicit = hits
      .filter((h) => !WEAK_LOOK_WORDS.has(h.phrase))
      .sort((a, b) => a.index - b.index || b.phrase.length - a.phrase.length);
    const best = explicit[0] ?? hits[0];
    const styles = [...new Set(explicit.map((h) => h.key))];
    const note = styles.length > 1
      ? `I found more than one art treatment (${styles.join(", ")}); I used the first one mentioned, ${best.key}.`
      : undefined;
    return { key: best.key as LookPresetName, low: out, ...(note ? { note } : {}) };
  }
  const approximateHits: PhraseHit[] = [];
  for (const [word, value] of Object.entries(APPROXIMATE_LOOK_WORDS)) {
    for (const m of low.matchAll(phraseRegex(word))) approximateHits.push({ key: value.preset, phrase: word, index: m.index ?? 0 });
  }
  approximateHits.sort((a, b) => a.index - b.index || b.phrase.length - a.phrase.length);
  const best = approximateHits[0];
  if (!best) return { key: null, low };
  const mapped = APPROXIMATE_LOOK_WORDS[best.phrase];
  return { key: mapped.preset, low: blank(low, best.index, best.index + best.phrase.length), note: mapped.note };
}

function pickDimension(low: string): { key: LookDimensionName | null; low: string } {
  const hits = findPhrases(low, DIMENSION_WORDS).sort((a, b) => a.index - b.index || b.phrase.length - a.phrase.length);
  if (hits.length === 0) return { key: null, low };
  let out = low;
  for (const hit of hits) out = blank(out, hit.index, hit.index + hit.phrase.length);
  return { key: hits[0].key as LookDimensionName, low: out };
}

const num = (s: string): number => Number(s.replace(/,/g, ""));

interface Mention {
  kind: "noun" | "name" | "verb" | "quote" | "pronoun" | "boundary";
  /** Token position. */
  at: number;
  /** Noun mentions: the token just after the noun phrase. */
  end?: number;
  /** Subject key (noun mentions). */
  subject?: string;
  entry?: NounEntry;
  behaviour?: Behaviour;
  relational?: boolean;
  quote?: number;
}

interface Token {
  text: string;
  orig: string;
  index: number;
}

const BOUNDARY_WORDS: ReadonlySet<string> = new Set(["then", "while", "but", "after", "before", "meanwhile", "until", "once", "when", "so"]);
/** Body-part words that are also names of catalogue models. Only these need the check below. */
const BODY_PART_NOUNS: ReadonlySet<string> = new Set(["chest", "head", "hand", "hands", "arm", "arms", "leg", "legs", "foot", "feet", "neck", "back"]);
const POSSESSIVES: ReadonlySet<string> = new Set(["his", "her", "their", "my", "your", "its"]);
/** Words that say the thing is an object in the scene: "a wooden chest", "next to a chest", "opening a treasure chest". */
const OBJECT_CUES: ReadonlySet<string> = new Set([
  "wooden", "treasure", "locked", "unlocked", "closed", "open", "opening", "opened", "toy", "metal", "iron", "golden", "gold", "storage", "pirate", "stone", "marble",
  "next", "beside", "near", "behind", "carrying", "holding", "finds", "finding", "found", "filled", "full", "inside", "onto", "under", "above", "on", "of",
]);

/**
 * Whether a body-part word that is also a catalogue model name ("chest") describes a person: after a body word or his/her/their ("a big chest",
 * "his chest"), or after "with" when a person was just named ("a man with a chest"), and without a word that makes it an object.
 */
function isBodyPartMention(tokens: readonly { text: string }[], at: number, mentions: readonly { kind: string; entry?: NounEntry }[]): boolean {
  const before: string[] = [];
  for (let b = at - 1; b >= 0 && b >= at - 4; b--) {
    const w = tokens[b].text;
    if (/^[,.;!?:]$/.test(w) || BOUNDARY_WORDS.has(w)) break;
    before.push(w);
  }
  if (before.length > 0 && POSSESSIVES.has(before[0])) return true;
  if (before.some((w) => OBJECT_CUES.has(w))) return false;
  if (before.length > 0 && BODY_VOCABULARY.has(before[0])) return true;
  const personBefore = [...mentions].reverse().find((m) => m.kind === "noun" || m.kind === "boundary");
  return before.includes("with") && personBefore?.kind === "noun" && personBefore.entry?.role === "actor";
}

const PRONOUNS: ReadonlySet<string> = new Set(["she", "he", "they", "it", "them", "him", "her"]);
const FILLER_ADJECTIVES: ReadonlySet<string> = new Set(["old", "young", "happy", "sad", "angry", "cute", "funny", "friendly", "wooden", "tall", "short", "lonely", "brave", "clever", "fast", "slow", "lazy", "tiny", "fluffy", "shiny", "pretty", "beautiful", "ugly", "scary", "strange", "magic", "magical", "lost", "new", "two-legged"]);
const DETERMINERS: ReadonlySet<string> = new Set(["a", "an", "the", "some", "this", "that", "these", "those", "his", "her", "their", "its", "my", "our", "another", "each", "every", "all", "of"]);
/** Container/group words describe how following objects are arranged, rather than a second visible subject. */
const GROUPING_NOUNS: ReadonlySet<string> = new Set(["tower", "stack", "pile", "heap", "row", "line", "group", "bunch", "cluster", "collection", "set", "series", "bundle"]);
/** Capitalised words that start an instruction, not a name. */
const NOT_NAMES: ReadonlySet<string> = new Set([
  "make", "create", "draw", "show", "animate", "generate", "build", "write", "give", "produce", "render", "film", "record", "please", "can", "could", "would", "let", "lets", "i", "we", "my", "our", "the", "a", "an", "this", "that", "and", "then", "but",
  "video", "scene", "animation", "clip", "title", "caption", "captions", "pencil", "ink", "cartoon", "flat", "line", "realistic", "day", "night", "sunset", "when", "while", "after", "before", "it", "she", "he", "they", "one", "two", "three",
  "british", "american", "female", "male", "voice", "voices", "narrator", "narration", "speaking",
]);

function isKnownWord(word: string): boolean {
  return (
    NOUN_INDEX.map.has(word) || VERB_INDEX.has(word) || Object.prototype.hasOwnProperty.call(COLOURS, word) || Object.prototype.hasOwnProperty.call(SIZE_WORDS, word) ||
    Object.prototype.hasOwnProperty.call(NUMBER_WORDS, word) || IGNORED_WORDS.has(word) || BOUNDARY_WORDS.has(word) || PRONOUNS.has(word) || FILLER_ADJECTIVES.has(word) || NOT_NAMES.has(word) || BODY_VOCABULARY.has(word)
  );
}

function tokenize(work: string): Token[] {
  const out: Token[] = [];
  for (const m of work.matchAll(/§\d+|[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*|[,.;!?:]/g)) out.push({ text: m[0].toLowerCase(), orig: m[0], index: m.index ?? 0 });
  return out;
}

/** Skin tones and hair colours are explicit art-direction values, not demographic inference. */
const HAIR_COLOURS: Readonly<Record<string, string>> = {
  black: "#1f1f24", brown: "#2b2118", blond: "#c9a24a", blonde: "#c9a24a",
  red: "#b84a35", ginger: "#a85d34", grey: "#888888", gray: "#888888",
  white: "#e2e2e2", silver: "#b8bec6",
};
const hairStyle = (word: string): FigureAppearance["hair"] => {
  if (word === "bald" || word === "baldheaded") return "bald";
  if (word === "bun") return "bun";
  if (word === "cap" || word === "headscarf") return "cap";
  if (word === "afro" || word === "curly" || word === "natural") return "afro";
  if (word === "long" || word === "braid" || word === "braids" || word === "braided" || word === "ponytail") return "long";
  return "short";
};

/** Find the next actor/stand-in phrase so one person's clothing is not copied onto another. */
function nextPersonNoun(tokens: readonly Token[], from: number, limit: number): number {
  for (let k = from; k < Math.min(tokens.length, limit); k++) {
    if (/^[,.;!?:]$/.test(tokens[k].text) || BOUNDARY_WORDS.has(tokens[k].text)) return k;
    for (const phrase of PHRASE_TOKENS.get(tokens[k].text) ?? []) {
      const hit = NOUN_INDEX.map.get(phrase.join(" "));
      if (hit && (hit.entry.role === "actor" || hit.entry.role === "standin")) return k;
    }
  }
  return Math.min(tokens.length, limit);
}

/** Extract only appearance attributes supported by the procedural figure renderer. */
function appearanceFromTokens(tokens: readonly Token[], start: number, end: number): FigureAppearance | undefined {
  // Read enough text before the noun for descriptors such as "a highly detailed dark-skinned girl",
  // but stop at the preceding person so their appearance cannot leak onto this subject.
  let beforeStart = Math.max(0, start - 12);
  for (let k = start - 1; k >= beforeStart; k--) {
    const isPerson = (PHRASE_TOKENS.get(tokens[k].text) ?? []).some((phrase) => {
      if (!phrase.every((word, offset) => tokens[k + offset]?.text === word)) return false;
      const hit = NOUN_INDEX.map.get(phrase.join(" "));
      return hit?.entry.role === "actor" || hit?.entry.role === "standin";
    });
    if (isPerson) { beforeStart = k + 1; break; }
  }
  const beforeTokens = tokens.slice(beforeStart, start);
  const stop = nextPersonNoun(tokens, end, end + 22);
  const afterTokens = tokens.slice(end, stop);
  const after = afterTokens.map((t) => t.text).join(" ");
  const appearance: FigureAppearance = {};

  // Support both hyphenated and separate-word spellings: "dark-skinned", "dark skinned",
  // "dark skin", and "skin tone is dark". Token matching is deliberate so punctuation and
  // the parser's blanked-out look/dimension words cannot break the description.
  const traitTokens = [...beforeTokens, ...afterTokens].map((t) => t.text.toLowerCase().replace(/[‐‑‒–—]/g, "-"));
  let skinWord: string | undefined;
  for (let k = 0; k < traitTokens.length; k++) {
    const word = traitTokens[k];
    const hyphenated = /^(fair|pale|light|medium|tan|olive|brown|dark|deep|black)-skinned$/.exec(word);
    if (hyphenated) { skinWord = hyphenated[1]; break; }
    if (Object.prototype.hasOwnProperty.call(SKIN_TONES, word) && (traitTokens[k + 1] === "skinned" || traitTokens[k + 1] === "skin")) {
      skinWord = word; break;
    }
    if (word === "skin" || word === "skinned") {
      const tail = traitTokens.slice(k + 1, k + 5);
      const tone = tail.find((v) => Object.prototype.hasOwnProperty.call(SKIN_TONES, v));
      if (tone) { skinWord = tone; break; }
    }
  }
  if (skinWord) appearance.skin = SKIN_TONES[skinWord];

  const hairColourMatch = /\b(black|brown|blond|blonde|red|ginger|grey|gray|white|silver)\s+hair\b|\bhair\s+(?:is\s+)?(black|brown|blond|blonde|red|ginger|grey|gray|white|silver)\b/.exec(after);
  const hairColourWord = hairColourMatch?.[1] ?? hairColourMatch?.[2];
  if (hairColourWord) appearance.hairColor = HAIR_COLOURS[hairColourWord];

  const styleMatch = /\b(baldheaded|bald|short|long|curly|afro|natural|bun|ponytail|braids?|braided|cap|headscarf)\s+(?:[a-z]+\s+)?hair\b|\bhair\s+(?:is\s+)?(short|long|curly|afro|natural|braided|bald)\b|\b(wearing|with)\s+(?:a\s+)?(bun|ponytail|cap|headscarf)\b/.exec(after);
  const styleWord = styleMatch?.[1] ?? styleMatch?.[2] ?? styleMatch?.[4];
  if (styleWord) appearance.hair = hairStyle(styleWord);
  else if (/\bbaldheaded\b|\bbald\b/.test(after)) appearance.hair = "bald";

  const colourPattern = Object.keys(COLOURS).sort((a, b) => b.length - a.length).map(escape).join("|");
  const garment = "(?:shirt|t[ -]?shirt|top|jacket|coat|dress|gown|robe|frock|uniform|sweater|hoodie|jeans|trousers|pants|shorts|skirt|vest|tee)";
  const clothingPattern = new RegExp("\\b(?:wearing|wears|dressed\\s+in|with|in)?\\s+(?:a|an|the)?\\s*(" + colourPattern + ")\\s+(" + garment + ")\\b", "g");
  for (const clothing of after.matchAll(clothingPattern)) {
    const colour = COLOURS[clothing[1] as string];
    const garmentName = clothing[2] as string;
    if (/jeans|trousers|pants|shorts|skirt/.test(garmentName)) appearance.pants = colour;
    else {
      appearance.shirt = colour;
      if (/^(dress|gown|robe|frock|uniform)$/.test(garmentName)) appearance.pants = colour;
    }
  }
  // body, age and clothes: "a girl in a gown", "a boy with a big chest and long legs", "an old bearded man", "a 2 m tall man"
  const body = bodyWordsFrom(traitTokens.join(" "));
  if (body.age) appearance.age = body.age;
  if (body.build) appearance.build = body.build;
  if (body.shape) appearance.shape = body.shape;
  if (body.top) appearance.top = body.top;
  if (body.bottom) appearance.bottom = body.bottom;
  if (body.footwear) appearance.footwear = body.footwear;
  if (body.beard) appearance.beard = true;
  if (body.tune) appearance.tune = body.tune;
  if (body.height !== undefined) appearance.height = body.height;
  return Object.keys(appearance).length > 0 ? appearance : undefined;
}

// ---- drawings -----------------------------------------------------------------------------------------------------------------------------------

const NUMBER = "-?\\d+(?:\\.\\d+)?";

function takeNumberLine(low: string, work: string, out: BriefGenerator[], notes: string[]): [string, string] {
  const m = new RegExp(`number\\s*line(?:\\s+(?:from|between|going from|that goes from|running from)\\s+(${NUMBER})\\s*(?:to|and|through|until|-|–)\\s*(${NUMBER}))?`).exec(low);
  if (!m) return [low, work];
  let end = m.index + m[0].length;
  const g: BriefGenerator = { kind: "numberLine", from: m[1] !== undefined ? num(m[1]) : -5, to: m[2] !== undefined ? num(m[2]) : 5 };
  if (m[1] === undefined) notes.push("You did not say where the number line starts and stops, so I drew it from -5 to 5.");
  if (g.from === g.to) g.to = g.from + 10;
  const rest = low.slice(end);
  const step = new RegExp(`^[^.;!?]*?(?:counting by|steps? of|every|in steps of|jumps? of|by)\\s+(${NUMBER})`).exec(rest);
  if (step && num(step[1]) > 0) {
    g.step = num(step[1]);
    end += step[0].length;
  }
  const marks = new RegExp(`^[^.;!?]*?(?:marks?|marking|mark at|points?|dots?|highlighting|showing|plot(?:ting)?)\\s+(?:at\\s+)?((?:${NUMBER}(?:\\s*(?:,|and|&)\\s*)?)+)`).exec(low.slice(end));
  if (marks) {
    const list = [...marks[1].matchAll(new RegExp(NUMBER, "g"))].map((x) => num(x[0])).slice(0, 20);
    if (list.length > 0) g.marks = list;
    end += marks[0].length;
  }
  out.push(g);
  return [blank(low, m.index, end), blank(work, m.index, end)];
}

const FORMULA_CHARS = "[a-z0-9+\\-*/^(). ]+?";

function takeGraph(low: string, work: string, out: BriefGenerator[], notes: string[]): [string, string] {
  const patterns: { re: RegExp; fixed?: string }[] = [
    { re: new RegExp(`(?:graph|plot|curve|chart|draw|show|sketch)(?:\\s+(?:of|for))?\\s+(?:the\\s+)?(?:function\\s+)?(?:y|f\\s*\\(\\s*x\\s*\\))\\s*=\\s*(${FORMULA_CHARS})(?=\\s*(?:[,;!?]|\\.(?:\\s|$)|$|\\band\\b|\\bthen\\b|\\bwith\\b|\\bfrom\\b|\\bbetween\\b|\\bon\\b|\\bin\\b))`) },
    { re: new RegExp(`(?:graph|plot|curve)\\s+of\\s+(?!the\\b|a\\b|an\\b)(${FORMULA_CHARS})(?=\\s*(?:[,;!?]|\\.(?:\\s|$)|$|\\band\\b|\\bthen\\b|\\bwith\\b|\\bfrom\\b|\\bbetween\\b|\\bon\\b|\\bin\\b))`) },
    { re: /\bparabola\b/, fixed: "x^2" },
    { re: /\bsine wave\b|\bsine curve\b/, fixed: "sin(x)" },
    { re: /\bcosine wave\b|\bcosine curve\b/, fixed: "cos(x)" },
  ];
  for (const { re, fixed } of patterns) {
    const m = re.exec(low);
    if (!m) continue;
    const expression = (fixed ?? m[1]).replace(/\s+/g, " ").trim();
    let end = m.index + m[0].length;
    const parsed = parseFormula(expression);
    if (!parsed.ok) {
      notes.push(`I could not read the formula "${expression}" (${parsed.reason}), so I left that graph out.`);
      return [blank(low, m.index, end), blank(work, m.index, end)];
    }
    const g: BriefGenerator = { kind: "graph", expression };
    const range = new RegExp(`^\\s*(?:for\\s+)?(?:x\\s*)?(?:from|between|in)\\s+(?:x\\s*=\\s*)?(${NUMBER})\\s*(?:to|and|through|-|–)\\s*(?:x\\s*=\\s*)?(${NUMBER})`).exec(low.slice(end));
    if (range && num(range[1]) < num(range[2])) {
      g.xMin = num(range[1]);
      g.xMax = num(range[2]);
      end += range[0].length;
    }
    out.push(g);
    return [blank(low, m.index, end), blank(work, m.index, end)];
  }
  return [low, work];
}

function title(word: string): string {
  const w = word.trim();
  return w === "" ? w : w[0].toUpperCase() + w.slice(1);
}

function takeChart(low: string, work: string, out: BriefGenerator[], notes: string[]): [string, string] {
  const hits = findPhrases(low, CHART_WORDS);
  if (hits.length === 0) return [low, work];
  const hit = hits[0];
  const start = hit.index;
  const afterPhrase = start + hit.phrase.length;
  const sentenceEnd = /[.;!?](?:\s|$)/.exec(low.slice(afterPhrase));
  const end = sentenceEnd ? afterPhrase + sentenceEnd.index : low.length;
  const stripped = low.slice(afterPhrase, end);
  const clause = stripped.replace(/^\s*(?:of|showing|for|comparing|with|about|:)\s*/, "");
  const offset = stripped.length - clause.length;
  const labels: string[] = [];
  const values: number[] = [];
  // the data is a run of "label number" pairs; whatever follows it ("pencil style", "6 seconds") is not part of the chart
  const pair = new RegExp(`([a-z][a-z' ]{0,38}?)\\s*(?:=|:|is|are|at|-|–|of)?\\s*(${NUMBER})\\s*%?`, "y");
  const gap = /\s*(?:,|;|\band\b|&)?\s*/y;
  let dataEnd = 0;
  let at = new RegExp(pair.source, "g").exec(clause)?.index ?? -1;
  while (at >= 0 && values.length < 12) {
    pair.lastIndex = at;
    const m = pair.exec(clause);
    if (!m) break;
    const label = m[1].replace(/\b(?:and|with|then|the|a|an)\b/g, " ").replace(/\s+/g, " ").trim();
    labels.push(label === "" ? `Item ${values.length + 1}` : title(label.slice(0, MAX_ITEM_CHARS)));
    values.push(num(m[2]));
    dataEnd = pair.lastIndex;
    gap.lastIndex = dataEnd;
    gap.exec(clause);
    at = gap.lastIndex;
  }
  const chart = hit.key as "bar" | "line" | "pie" | "scatter";
  if (values.length === 0) {
    notes.push(`You did not give numbers for the ${chart} chart, so I used example numbers you can change.`);
    labels.push("A", "B", "C", "D");
    values.push(4, 7, 3, 5);
  }
  out.push({ kind: "chart", chart, labels, values });
  const stop = values.length > 0 ? afterPhrase + offset + dataEnd : end;
  return [blank(low, start, stop), blank(work, start, stop)];
}

function takeDiagram(low: string, work: string, out: BriefGenerator[]): [string, string] {
  const m = /(flow\s*chart|flowchart|timeline|time line|process|steps|stages|workflow)\s*(?:of|for|showing|with|:|-)?\s*([^.;!?]*)/.exec(low);
  if (!m) return [low, work];
  const items = m[2]
    .split(/\s*(?:,|->|→|=>|;|\bthen\b|\band then\b|\band\b|\bnext\b)\s*/)
    .map((s) => s.replace(/^(?:a|an|the|first|finally|lastly)\s+/, "").trim())
    .filter((s) => s !== "" && !/^§\d+$/.test(s))
    .slice(0, 8)
    .map((s) => title(s.slice(0, MAX_ITEM_CHARS)));
  if (items.length < 2) return [low, work];
  out.push({ kind: "diagram", diagram: /time\s*line/.test(m[1]) ? "timeline" : "flowchart", items });
  return [blank(low, m.index, m.index + m[0].length), blank(work, m.index, m.index + m[0].length)];
}

/** Read an explicit voice direction for one speaker; spoken quotes are replaced with placeholders before this runs. */
function requestedSpeechVoice(source: string, speaker: string): string | undefined {
  const who = escape(speaker);
  const choice = "(?:(british|american)\\s+)?(female|male)";
  const patterns = [
    new RegExp(`\\b(?:use|give|make|switch(?:\\s+to)?)\\s+(?:a\\s+)?${choice}\\s+voice\\s+(?:for|to)\\s+(?:the\\s+)?${who}\\b`, "i"),
    new RegExp(`\\b(?:and|then|also|with)\\s+(?:a\\s+)?${choice}\\s+voice\\s+(?:for|to)\\s+(?:the\\s+)?${who}\\b`, "i"),
    new RegExp(`\\b(?:give|make|set)\\s+(?:the\\s+)?${who}\\s+(?:a\\s+)?${choice}\\s+voice\\b`, "i"),
    new RegExp(`\\b${who}\\b[^.!?;]{0,100}?\\b${choice}\\s+voice\\b`, "i"),
    new RegExp(`\\b${who}\\b[^.!?;]{0,100}?\\bvoice\\s+(?:should\\s+be|is)\\s+${choice}\\b`, "i"),
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(source);
    if (match) return `${match[1] ? `${match[1].toLowerCase()} ` : ""}${match[2].toLowerCase()}`;
  }
  const global = /\b(?:use|give|make|switch(?:\s+to)?)\s+(?:a\s+)?(?:(british|american)\s+)?(female|male)\s+(?:speaking\s+)?voice\b(?!\s+(?:for|to)\b)/i.exec(source);
  if (global) return `${global[1] ? `${global[1].toLowerCase()} ` : ""}${global[2].toLowerCase()}`;
  return undefined;
}

// ---- the parser ---------------------------------------------------------------------------------------------------------------------------------

export function parseBrief(prompt: string): Brief {
  const brief = emptyBrief();
  // "§" marks a set-aside quote below, so a "§" typed by the person must not be mistaken for one
  const text = prompt.replace(/§/g, " ").replace(/[“”„«»]/g, '"').replace(/[‘’]/g, "'").slice(0, MAX_PROMPT_CHARS);
  if (prompt.length > MAX_PROMPT_CHARS) brief.notes.push(`Only the first ${MAX_PROMPT_CHARS} letters of your description were read.`);

  // 1. quoted text is set aside: it is spoken words, a title or a name tag
  const quotes: string[] = [];
  let work = text.replace(/"([^"]{1,300})"/g, (_m, inner: string) => {
    quotes.push(inner.replace(/\s+/g, " ").trim());
    return ` §${quotes.length - 1} `;
  });
  let low = work.toLowerCase();
  if (low.length !== work.length) low = work.replace(/[^\u0000-\u007f]/g, " ").toLowerCase();

  const used = new Set<number>();
  const titleQuote = /(?:\btitled?\b|\bentitled\b|\bheading\b|\bheadline\b)\s*(?:card|is|says|reads|:|called)?\s*§(\d+)/.exec(low);
  if (titleQuote) {
    const q = Number(titleQuote[1]);
    used.add(q);
    brief.generators.push({ kind: "title", text: quotes[q].slice(0, 80) });
    low = blank(low, titleQuote.index, titleQuote.index + titleQuote[0].length);
    work = blank(work, titleQuote.index, titleQuote.index + titleQuote[0].length);
  }
  const tag = /(?:name\s*tag|lower[\s-]?third)\s*(?:saying|says|reads|for|:|with)?\s*§(\d+)/.exec(low);
  if (tag) {
    const q = Number(tag[1]);
    used.add(q);
    brief.generators.push({ kind: "lowerThird", name: quotes[q].slice(0, 40) });
    low = blank(low, tag.index, tag.index + tag[0].length);
    work = blank(work, tag.index, tag.index + tag[0].length);
  }

  // 2. drawings
  [low, work] = takeNumberLine(low, work, brief.generators, brief.notes);
  [low, work] = takeChart(low, work, brief.generators, brief.notes);
  [low, work] = takeGraph(low, work, brief.generators, brief.notes);
  [low, work] = takeDiagram(low, work, brief.generators);
  if (brief.generators.length > MAX_GENERATORS) {
    brief.generators.length = MAX_GENERATORS;
    brief.notes.push(`Only the first ${MAX_GENERATORS} drawings were made.`);
  }

  // 3. look, format, camera, sky, weather, place, length
  // Resolve dimension first so phrases such as "flat canvas" are not consumed as artistic-look words.
  const dimension = pickDimension(low);
  low = dimension.low;
  if (dimension.key) brief.dimension = dimension.key;
  const look = pickLook(low);
  low = look.low;
  if (look.key) brief.look = look.key;
  if (look.note) brief.notes.push(look.note);
  const format = pick<FormatName>(low, FORMAT_WORDS);
  low = format.low;
  if (format.key) brief.format = format.key;
  const camera = pick<Exclude<CameraName, "auto">>(low, CAMERA_WORDS);
  low = camera.low;
  if (camera.key) brief.camera = camera.key;
  const sky = pick<Exclude<EnvironmentPresetName, "none" | "studio">>(low, SKY_WORDS);
  low = sky.low;
  if (sky.key) brief.sky = sky.key;
  for (const hit of findPhrases(low, WEATHER_WORDS)) {
    if (!brief.weather.includes(hit.key as WeatherName)) brief.weather.push(hit.key as WeatherName);
    low = blank(low, hit.index, hit.index + hit.phrase.length);
  }
  let placeAt = Infinity;
  for (const place of PLACES) {
    for (const w of place.words) {
      const m = phraseRegex(w).exec(low);
      if (m && (m.index ?? 0) < placeAt) {
        placeAt = m.index ?? 0;
        brief.place = w;
        brief.ground = place.ground;
      }
    }
  }
  if (brief.place) low = low.replace(phraseRegex(brief.place), (m) => " ".repeat(m.length));
  const seconds = new RegExp(`(${NUMBER})\\s*-?\\s*(seconds?|secs?|s|minutes?|mins?)(?![a-z])`).exec(low);
  if (seconds) {
    const value = num(seconds[1]) * (/^m/.test(seconds[2]) ? 60 : 1);
    brief.duration = Math.min(120, Math.max(2, value));
    low = blank(low, seconds.index, seconds.index + seconds[0].length);
  } else {
    const minute = /\b(half a minute|a minute|one minute)\b/.exec(low);
    if (minute) {
      brief.duration = minute[1].startsWith("half") ? 30 : 60;
      low = blank(low, minute.index, minute.index + minute[0].length);
    }
  }
  if (/\b(?:captions?|subtitles?)\b/.test(low)) brief.captions = true;

  // 4. nouns, verbs, names and quotes, in the order they were written
  const tokens = tokenize(work.length === low.length ? mergeBlank(work, low) : work);
  const mentions: Mention[] = [];
  const subjects = new Map<string, BriefSubject>();
  const order: string[] = [];

  const accepted = new Set<number>();
  const nameCandidate = (i: number): boolean => tokens[i] !== undefined && /^[A-Z][a-z]{1,11}$/.test(tokens[i].orig) && !isKnownWord(tokens[i].text);
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < tokens.length; i++) {
      if (accepted.has(i) || !nameCandidate(i)) continue;
      const prev = tokens[i - 1]?.text;
      const next = tokens[i + 1]?.text;
      const viaVerb = next !== undefined && VERB_INDEX.has(next);
      const named = prev === "named" || prev === "called";
      const joined = (prev === "and" || prev === ",") && accepted.has(i - 2);
      const joining = (next === "and" || next === ",") && nameCandidate(i + 2) && (VERB_INDEX.has(tokens[i + 3]?.text ?? "") || accepted.has(i + 2));
      if (viaVerb || named || joined || joining) accepted.add(i);
    }
  }

  const subjectKey = (entry: NounEntry, colour: string | undefined, name: string | undefined): string => (name ? `name:${name.toLowerCase()}` : `${entry.id}|${colour ?? ""}`);
  const addSubject = (entry: NounEntry, count: number, colour: string | undefined, scale: number | undefined, name: string | undefined, appearance?: FigureAppearance): string => {
    let key = subjectKey(entry, colour, name);
    if (!name && colour === undefined) {
      // "the dog" after "a dog": the same one
      const same = order.find((k) => subjects.get(k)!.noun === entry.id && subjects.get(k)!.name === undefined);
      if (same) key = same;
    }
    const existing = subjects.get(key);
    if (existing) {
      if (count > existing.count) existing.count = count;
      if (colour !== undefined && existing.colour === undefined) existing.colour = colour;
      if (scale !== undefined && existing.scale === undefined) existing.scale = scale;
      if (appearance) existing.appearance = { ...existing.appearance, ...appearance };
      return key;
    }
    const subject: BriefSubject = { noun: entry.id, count };
    if (colour !== undefined) subject.colour = colour;
    if (scale !== undefined) subject.scale = scale;
    if (name !== undefined) subject.name = name;
    if (appearance) subject.appearance = appearance;
    subjects.set(key, subject);
    order.push(key);
    return key;
  };

  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i];
    if (/^§\d+$/.test(t.text)) {
      const q = Number(t.text.slice(1));
      if (!used.has(q)) mentions.push({ kind: "quote", at: i, quote: q });
      i++;
      continue;
    }
    if (/^[,.;!?:]$/.test(t.text) || BOUNDARY_WORDS.has(t.text)) {
      mentions.push({ kind: "boundary", at: i });
      i++;
      continue;
    }
    if (PRONOUNS.has(t.text)) {
      mentions.push({ kind: "pronoun", at: i });
      i++;
      continue;
    }
    if (accepted.has(i)) {
      const prevNoun = mentions[mentions.length - 1];
      // "a girl named Mia" or "my dog Max": the noun and the name are one subject
      const canBeNamed = prevNoun?.kind === "noun" && (prevNoun.entry!.role === "actor" || prevNoun.entry!.role === "standin");
      const prevIsNamed = canBeNamed && (tokens[i - 1]?.text === "named" || tokens[i - 1]?.text === "called" || prevNoun.end === i);
      if (prevIsNamed && prevNoun.subject !== undefined) {
        // "a girl named Mia": the girl is Mia
        const old = subjects.get(prevNoun.subject)!;
        subjects.delete(prevNoun.subject);
        order.splice(order.indexOf(prevNoun.subject), 1);
        const key = `name:${t.orig.toLowerCase()}`;
        subjects.set(key, { ...old, count: 1, name: t.orig });
        order.push(key);
        prevNoun.subject = key;
      } else {
        const key = addSubject(NOUN_BY_ID.get("person")!, 1, undefined, undefined, t.orig, appearanceFromTokens(tokens, i, i + 1));
        mentions.push({ kind: "name", at: i, subject: key, entry: NOUN_BY_ID.get("person") });
      }
      i++;
      continue;
    }
    if (t.text === "named" || t.text === "called") {
      i++;
      continue;
    }
    // a noun phrase, longest first
    let matched: { entry: NounEntry; plural: boolean; len: number } | null = null;
    for (const phrase of PHRASE_TOKENS.get(t.text) ?? []) {
      if (phrase.every((w, k) => tokens[i + k]?.text === w)) {
        const hit = NOUN_INDEX.map.get(phrase.join(" "))!;
        matched = { ...hit, len: phrase.length };
        break;
      }
    }
    // "a giant man" / "a giant boy": giant is a size here, the noun is the person after it
    if (matched && matched.entry.id === "giant") {
      for (let look = i + matched.len; look < Math.min(tokens.length, i + matched.len + 3); look++) {
        const next = (PHRASE_TOKENS.get(tokens[look].text) ?? []).some((phrase) => {
          if (!phrase.every((word, offset) => tokens[look + offset]?.text === word)) return false;
          const hit = NOUN_INDEX.map.get(phrase.join(" "));
          return (hit?.entry.role === "actor" || hit?.entry.role === "standin") && hit.entry.id !== "giant";
        });
        if (next) { matched = null; break; }
        if (!DETERMINERS.has(tokens[look].text) && !FILLER_ADJECTIVES.has(tokens[look].text) && !Object.prototype.hasOwnProperty.call(COLOURS, tokens[look].text) && !Object.prototype.hasOwnProperty.call(SIZE_WORDS, tokens[look].text)) break;
      }
    }
    // "a man with a big chest", "his head": a part of a person's body, not a treasure chest or a statue's head
    if (matched && matched.entry.type === "asset" && matched.len === 1 && BODY_PART_NOUNS.has(t.text) && isBodyPartMention(tokens, i, mentions)) {
      i++;
      continue;
    }
    if (matched) {
      // In "a tower of five wooden crates", tower describes the group of crates. Keep "tower" as an
      // arrangement instruction; composing a separate catalogue tower would add an unwanted extra subject.
      // This grouping rule applies only when "of" introduces the actual noun phrase; standalone towers remain nouns.
      const following = tokens[i + matched.len]?.text;
      const groupingWord = t.text === "tower" || GROUPING_NOUNS.has(t.text) ||
        GROUPING_NOUNS.has(matched.entry.assetQuery ?? "");
      if (following === "of" && groupingWord) {
        i += matched.len;
        continue;
      }
      // words just before the noun say how many, what colour and how big
      let count: number | undefined;
      let colour: string | undefined;
      let scale: number | undefined;
      let hasA = false;
      for (let b = i - 1; b >= 0 && b >= i - 6; b--) {
        const w = tokens[b].text;
        if (Object.prototype.hasOwnProperty.call(COLOURS, w)) colour ??= COLOURS[w];
        else if (Object.prototype.hasOwnProperty.call(SIZE_WORDS, w)) scale ??= SIZE_WORDS[w];
        else if (/^\d+$/.test(w)) count ??= Math.min(MAX_COUNT, Math.max(1, Number(w)));
        else if (w === "a" || w === "an") hasA = true;
        else if (Object.prototype.hasOwnProperty.call(NUMBER_WORDS, w)) count ??= NUMBER_WORDS[w];
        else if (!DETERMINERS.has(w) && !FILLER_ADJECTIVES.has(w) && w !== "of") break;
      }
      const resolved = count ?? (matched.plural ? 3 : hasA ? 1 : 1);
      const appearance = matched.entry.type === "character" ? appearanceFromTokens(tokens, i, i + matched.len) : undefined;
      const key = addSubject(matched.entry, Math.min(MAX_COUNT, Math.max(1, resolved)), colour, scale, undefined, appearance);
      mentions.push({ kind: "noun", at: i, end: i + matched.len, subject: key, entry: matched.entry });
      i += matched.len;
      continue;
    }
    const verb = VERB_INDEX.get(t.text);
    if (verb) mentions.push({ kind: "verb", at: i, behaviour: verb.behaviour, relational: verb.relational });
    i++;
  }

  // 5. who does what
  const fits = (entry: NounEntry, b: Behaviour): Behaviour | null => {
    if (b === "throw") return entry.role === "actor" || entry.role === "standin" ? "throw" : null;
    if (entry.role === "actor") {
      if (b === "bounce") return "jump";
      if (b === "roll") return "slide";
      if (b === "float") return "swim";
      if (b === "stack" || b === "grow") return null;
      return b;
    }
    if (entry.role === "water") return null;
    if (entry.role === "standin") return ["walk", "run", "chase", "follow", "jump", "stand", "spin", "fall", "appear", "float", "slide", "sit"].includes(b) ? b : b === "bounce" ? "jump" : null;
    // props and shapes
    if (b === "walk" || b === "run" || b === "chase" || b === "follow") return entry.role === "shape" ? "roll" : entry.type === "car" ? "slide" : null;
    if (b === "jump") return entry.role === "shape" ? "bounce" : null;
    if (["fall", "bounce", "roll", "float", "slide", "spin", "stack", "grow", "appear"].includes(b)) return b;
    return null;
  };

  const subjectOf = (m: Mention): BriefSubject | undefined => (m.subject ? subjects.get(m.subject) : undefined);
  let lastSubjects: Mention[] = [];
  const speakers = new Map<number, string>();
  let clauseStart = 0;
  const clauseEnds: number[] = [];
  mentions.forEach((m, k) => {
    if (m.kind === "boundary") clauseEnds.push(k);
  });
  clauseEnds.push(mentions.length);
  for (const end of clauseEnds) {
    const clause = mentions.slice(clauseStart, end);
    clauseStart = end + 1;
    if (clause.length === 0) continue;
    const verbs = clause.filter((m) => m.kind === "verb");
    const nouns = clause.filter((m) => m.kind === "noun" || m.kind === "name");
    const quotesHere = clause.filter((m) => m.kind === "quote");
    let carry: Mention[] = [];
    let previousVerbAt = -1;
    const actorsInClause = nouns.filter((m) => m.entry!.role === "actor" || m.entry!.role === "standin");
    for (let v = 0; v < verbs.length; v++) {
      const verb = verbs[v];
      let subs = clause.filter((m) => (m.kind === "noun" || m.kind === "name") && m.at < verb.at && m.at > previousVerbAt);
      if (subs.length === 0 && carry.length > 0) subs = carry;
      if (subs.length === 0) {
        const pronoun = clause.find((m) => m.kind === "pronoun" && m.at < verb.at);
        if (pronoun || (v === 0 && lastSubjects.length > 0 && nouns.every((n) => n.at > verb.at))) subs = lastSubjects;
      }
      if (subs.length === 0 && v === 0 && nouns.length > 0 && !verb.relational) subs = [nouns[0]];
      const nextVerbAt = verbs[v + 1]?.at ?? Infinity;
      const after = nouns.filter((m) => m.at > verb.at && m.at < nextVerbAt);
      if (verb.behaviour === "talk") {
        const who = subs[0] ?? actorsInClause[0];
        const q = quotesHere.find((m) => m.at > verb.at) ?? quotesHere.find((m) => m.at < verb.at && !speakers.has(m.quote!));
        if (q && !speakers.has(q.quote!)) speakers.set(q.quote!, who?.subject ?? "narrator");
        if (who) {
          const s = subjectOf(who);
          if (s && who.entry!.role === "actor" && s.behaviour === undefined) s.behaviour = "talk";
        }
      } else {
        for (const sm of subs) {
          const s = subjectOf(sm);
          if (!s || sm.entry === undefined) continue;
          const b = fits(sm.entry, verb.behaviour as Behaviour);
          if (b !== null && (s.behaviour === undefined || s.behaviour === "talk" || s.behaviour === "stand")) s.behaviour = b;
        }
        if (verb.relational && after.length > 0 && subs.length > 0) {
          const target = subjectOf(after[0]);
          if (target) {
            for (const sm of subs) {
              const s = subjectOf(sm);
              if (s && s !== target) s.target = target.noun;
            }
            // the one being chased runs away; the one being followed walks on; the one being kicked or thrown rolls away
            if (target.behaviour === undefined || target.behaviour === "stand") {
              const tentry = NOUN_BY_ID.get(target.noun)!;
              target.behaviour = verb.behaviour === "chase" ? "run" : verb.behaviour === "throw" ? (tentry.role === "actor" || tentry.role === "standin" ? "fall" : "roll") : "walk";
            }
          }
        }
      }
      carry = subs;
      previousVerbAt = verb.at;
      if (subs.length > 0) lastSubjects = subs;
    }
    if (nouns.length > 0 && verbs.length === 0) lastSubjects = nouns;
    // quotes with no "said": the nearest person before it speaks
    for (const q of quotesHere) {
      if (speakers.has(q.quote!)) continue;
      const before = [...actorsInClause].reverse().find((m) => m.at < q.at) ?? actorsInClause[0] ?? lastSubjects.find((m) => m.entry?.role === "actor");
      speakers.set(q.quote!, before?.subject ?? "narrator");
      if (before) {
        const s = subjectOf(before);
        if (s && s.behaviour === undefined) s.behaviour = "talk";
      }
    }
  }
  // quotes inside a clause that has no mentions at all
  for (const m of mentions) if (m.kind === "quote" && !speakers.has(m.quote!)) speakers.set(m.quote!, lastSubjects[0]?.subject ?? "narrator");

  for (const key of order.slice(0, MAX_SUBJECTS)) brief.subjects.push(subjects.get(key)!);
  const nameOfKey = (key: string): string => {
    const s = subjects.get(key);
    return key === "narrator" || !s ? "narrator" : (s.name ?? s.noun);
  };
  for (const [q, key] of [...speakers.entries()].sort((a, b) => a[0] - b[0])) {
    if (brief.speech.length >= MAX_SPEECH) break;
    const line = quotes[q].slice(0, MAX_SPEECH_CHARS);
    if (line !== "") {
      const speaker = nameOfKey(key);
      const voice = requestedSpeechVoice(work, speaker);
      brief.speech.push({ speaker, text: line, ...(voice ? { voice } : {}) });
    }
  }
  if (brief.speech.length > 0) brief.captions = true;

  // 6. what the words imply
  const hasThings = brief.subjects.length > 0;
  if (brief.generators.length > 0 && !hasThings && look.key === null) {
    brief.look = "flat";
    brief.notes.push("This looks like a lesson, so I used the flat look. Say pencil, cartoon or ink to change it.");
  }
  if (!hasThings && brief.generators.length === 0 && brief.speech.length === 0) {
    brief.subjects.push({ noun: "person", count: 1, behaviour: "wave" });
    brief.notes.push("I did not recognise any people or things in your description, so I started with a person waving. Name what you want to see, for example \"a girl and a dog in the park\".");
  }
  return brief;
}

/** The words with everything the earlier steps blanked out of `low` blanked out here too, keeping the original capitals. */
function mergeBlank(work: string, low: string): string {
  let out = "";
  for (let k = 0; k < work.length; k++) out += low[k] === " " && work[k] !== " " ? " " : work[k];
  return out;
}
