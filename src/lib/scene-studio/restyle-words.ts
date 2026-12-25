/**
 * A drawn look asked for in ordinary words ("make my photos pencil drawings", "turn this video into a cartoon"), and
 * reading or setting that choice on a story that is already written as JSON. The script reader handles the exact forms
 * ("Style: ink", "Video 1 comic style"); this is for everyone who just says what they want. It is deliberately careful:
 * words inside quotes, lines that describe one photo or clip, and anything phrased as "not" are left alone.
 */
import { parseMediaScript } from "./media-script.ts";
import { RESTYLE_ALIASES, RESTYLE_NAMES } from "./media-types.ts";
import type { RestyleName } from "./media-types.ts";

export interface RequestedLook {
  look?: RestyleName;
  /** Asked for something that cannot be done to a photo or clip yet. */
  notYet?: "3D";
}

// The first match wins, so the more exact names come first ("line art" before "cartoon", "cartoon" before "drawing").
const TARGETS: ReadonlyArray<readonly [RegExp, RestyleName | "3D"]> = [
  [/(?<![\w.])3[\s-]?d\b|\bthree[\s-]dimensional\b/, "3D"],
  [/\bline[\s-]?(?:art|drawings?)\b|\boutline drawings?\b|\boutlines only\b|(?<![\w.])1[\s-]?d\b/, "line"],
  [/\banime\b/, "anime"],
  [/\bwater[\s-]?colou?r(?:ed|s)?\b/, "watercolour"],
  [/\bpop[\s-]?art\b/, "popart"],
  [/\bpixel(?:[\s-]?art|l?ated)?\b|\b8[\s-]?bit\b/, "pixel"],
  [/\bneon\b/, "neon"],
  [/\bchalk(?:[\s-]?board)?\b|\bblackboard\b/, "chalk"],
  [/\boil[\s-]?paint(?:ing|ed)?s?\b|\bpaint(?:ing|ed)s?\b/, "oil"],
  [/\bpen[\s-]and[\s-]ink\b|\binked\b|\bink\b/, "ink"],
  [/\bpencil(?:led)?\b|\bsketch(?:es|ed|y)?\b|\bgraphite\b/, "pencil"],
  [/\bcomics?(?:[\s-]books?)?\b|\bmanga\b|\bhalftone\b/, "comic"],
  [/\bcartoons?\b|\bcartooni[sz]ed?\b|\btoon(?:ed)?\b|\banimation\b|\banimated\b/, "cartoon"],
  [/(?<![\w.])2[\s-]?d\b|\bflat\b|\bposter\b/, "flat"],
  [/\bdrawings?\b|\bhand[\s-]?drawn\b|\bdrawn\b/, "pencil"],
];

const ASK = /\b(?:make|turn|convert|change|transform|restyle|redraw|draw|render|swap|switch|want|need|create|give)\b/;
const OBJECT = /\b(?:photos?|photographs?|pictures?|pics?|images?|videos?|clips?|footage|movies?|screenshots?|selfies?|them|it|everything|these|this|all)\b/g;
/** "pencil style", "cartoon version", "comic look". */
const SUFFIX = /^(?:[\s-]*)(?:style[ds]?|look|version|effect|filter)\b/;
/** "... drawing of my photos", "... sketch from this clip". */
const OF = /^(?:(?:drawings?|sketch(?:es)?|art)\s+)?(?:out\s+)?(?:of|from)\b/;
const NOT = /\b(?:no|not|don't|dont|do not|never|without|avoid|instead of)\b/;
/** "swap to anime", "change it into a cartoon", "I want anime": nothing is named, because it is whatever was added. */
const BARE_ASK =
  /^(?:(?:please|pls|plz|now|just|so|ok|okay|hey|bro|then|can you|could you)[\s,]+)*(?:(?:swap|change|convert|turn|switch|transform|restyle|redraw)(?:\s+(?:it|this|that|them|these|everything|all(?:\s+of\s+(?:it|them|these))?))?(?:\s+over)?\s+(?:to|into|as|in)|i\s+(?:want|need)|give me|use|apply|make|do)\s+(?:(?:an?|the|this|that)\s+)?(?:[23]d\s+)?$/;
/** What may follow a look asked for that way: "... look please bro". */
const BARE_AFTER = /^(?:[\s-]*(?:drawings?|sketch(?:es)?|art|styled?|look|version|effect|filter|characters?|one))*(?:[\s,]*(?:please|pls|plz|now|thanks|thank you|bro))*[\s.,]*$/;
/** "Photo 2: ...", "Video 1 ...", "Title: ...": one beat, read by the script reader, not a wish for the whole story. */
const BEAT_LINE = /^(?:[-*•]\s*)?(?:the\s+)?(?:(?:photo|picture|pic|image|video|clip|screenshot|shot|slide|music|song|sound|voice)s?\s*(?:no\.?\s*|number\s*|#\s*)?(?:\d|one\b|two\b|three\b|four\b|five\b|first\b|last\b|final\b)|(?:title|intro|opening|chapter|ending|outro|caption|say|text)\s*[:=\-–—])/;

const hasObject = (text: string): boolean => new RegExp(OBJECT.source).test(text);
const words = (s: string): number => s.split(/\s+/).filter(Boolean).length;

/** The look one sentence asks for, if it clearly asks. */
function fromSentence(said: string): RequestedLook {
  // "2.5D" is a camera move, not a look (depth-words.ts reads it), so "2.5D cartoon" still asks for a cartoon
  const sentence = said.replace(/(?<![\w.])2\.5[\s-]?d\b/g, " ").replace(/\s+/g, " ").trim();
  for (const [pattern, name] of TARGETS) {
    const m = sentence.match(pattern);
    if (!m) continue;
    const before = sentence.slice(0, m.index).trim();
    const after = sentence.slice((m.index ?? 0) + m[0].length).trim();
    // "no music, make them cartoons" asks for cartoons; "don't make them cartoons" does not
    if (NOT.test(before.split(/,|\bbut\b|\band\b/).pop() ?? "")) return {};
    // "animation" is also just the video being made: it needs "into", "as" or "look like" in front, or "style" behind
    if (/^animat/.test(m[0]) && !/\b(?:into|to|as|like|look|looks|looking)\s+(?:an?\s+)?(?:[23]d\s+)?$/.test(`${before} `) && !SUFFIX.test(after)) continue;
    const asked =
      // only the look: "cartoon", "as a sketch", "all in pencil please"
      (/^(?:(?:all|everything)\s+)?(?:(?:as|in|into)\s+)?(?:an?\s+)?(?:[23]d\s+)?$/.test(before ? `${before} ` : "") && /^(?:drawings?|sketch(?:es)?|please|[\s-]*(?:style|look|effect|filter))?(?:\s+please)?$/.test(after)) ||
      // a short "... style" phrase: "pencil style please", "comic look for my holiday"
      (SUFFIX.test(after) && words(sentence) <= 8) ||
      // "make a cartoon version of my video", "make an ink drawing from my photos"
      (ASK.test(before) && (SUFFIX.test(after) || OF.test(after)) && hasObject(after)) ||
      // "make my photos pencil drawings", "turn this video into a cartoon"
      (ASK.test(before) && near(before)) ||
      // "swap to anime"
      (BARE_ASK.test(`${before} `) && BARE_AFTER.test(after)) ||
      // "my photos should look like comics"
      (hasObject(before) && /\b(?:look(?:ing)?\s+like|as|into)\s+(?:an?\s+)?$/.test(`${before} `) && words(before) <= 7);
    if (!asked) continue;
    return name === "3D" ? { notYet: name } : { look: name };
  }
  return {};
}

/** True when what is being changed is named just before the look, a few words away at most. */
function near(before: string): boolean {
  const found = [...before.matchAll(OBJECT)].pop();
  return found !== undefined && words(before.slice((found.index ?? 0) + found[0].length)) <= 4;
}

/** The look a description asks for: the script's exact forms ("Style: ink") first, then ordinary words, later ones winning. */
export function requestedLook(text: string): RequestedLook {
  const out: RequestedLook = {};
  const unquoted = text.replace(/"[^"]*"|“[^”]*”|‘[^’]*’/g, " ").replace(/’/g, "'").toLowerCase();
  for (const line of unquoted.split(/[\r\n]+/)) {
    if (BEAT_LINE.test(line.trim())) continue;
    // a full stop between digits is part of a number ("2.5d")
    for (const sentence of line.split(/[!?;]+|\.(?!\d)/)) {
      const found = fromSentence(sentence.trim());
      if (found.look) out.look = found.look;
      if (found.notYet) out.notYet = found.notYet;
    }
  }
  const exact = lookName(parseMediaScript(text).sequence.restyle);
  if (exact) out.look = exact;
  return out;
}

const lookName = (value: unknown): RestyleName | "" => {
  const raw = typeof value === "string" ? value : value !== null && typeof value === "object" ? (value as { style?: unknown }).style : undefined;
  if (typeof raw !== "string") return "";
  const w = raw.trim().toLowerCase().replace(/[\s_-]+/g, " ");
  if ((RESTYLE_NAMES as readonly string[]).includes(w)) return w as RestyleName;
  return Object.prototype.hasOwnProperty.call(RESTYLE_ALIASES, w) ? RESTYLE_ALIASES[w] : "";
};

type Story = { sequence: Record<string, unknown> };

/** The parsed scene and the part of it that holds the story, when the text is a story written as JSON. */
export function readStory(sceneText: string): { root: unknown; story: Story } | null {
  if (!sceneText.trimStart().startsWith("{")) return null;
  let root: unknown;
  try {
    root = JSON.parse(sceneText);
  } catch {
    return null;
  }
  const isStory = (v: unknown): v is Story => {
    const s = (v as Story | null)?.sequence;
    return typeof s === "object" && s !== null && !Array.isArray(s);
  };
  if (isStory(root)) return { root, story: root };
  const inner = (root as { scene?: unknown } | null)?.scene;
  return isStory(inner) ? { root, story: inner } : null;
}

/** The look set for the whole story, "" for none, or null when the text is not a story as JSON. */
export function storyLook(sceneText: string): RestyleName | "" | null {
  const read = readStory(sceneText);
  return read ? lookName(read.story.sequence.restyle) : null;
}

/** The same story with that look for all its photos and clips ("" takes the story's look off), or null as above. */
export function withStoryLook(sceneText: string, look: RestyleName | ""): string | null {
  const read = readStory(sceneText);
  if (!read) return null;
  const current = read.story.sequence.restyle;
  if (look === "") delete read.story.sequence.restyle;
  // keep any fine tuning (line strength, paper...) the story already had
  else read.story.sequence.restyle = current !== null && typeof current === "object" ? { ...current, style: look } : { style: look };
  return JSON.stringify(read.root, null, 2);
}
