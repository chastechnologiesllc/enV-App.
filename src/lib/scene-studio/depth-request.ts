/**
 * 2.5D asked for in ordinary words ("make my photos 2.5D with a slow push in"), and reading or setting it on a story
 * that is already written as JSON (the + menu). It is deliberately careful: words inside quotes, lines that describe
 * one photo or clip, and anything phrased as "not" are left alone.
 */
import { MOVE_WORDS, depthMoveOf } from "./depth-words.ts";
import { parseMediaScript } from "./media-script.ts";
import { DEPTH_ALIASES, DEPTH_MOVES } from "./media-types.ts";
import type { DepthMove } from "./media-types.ts";
import { readStory } from "./restyle-words.ts";

const NAMED = /(?<![\w.])2\.5[\s-]?d\b|\bparallax\b|\b3d photos?\b|\bdepth (?:camera|effect|motion|movement)\b/;
const MOVE = new RegExp(`\\b(?:${MOVE_WORDS})\\b`);
const INTENT = /\b(?:make|turn|convert|change|want|need|create|give|use|add|apply|show|animate|have|in|with|as|into)\b/;
const OBJECT = /\b(?:photos?|photographs?|pictures?|pics?|images?|videos?|clips?|footage|screenshots?|selfies?|story|slideshow|them|it|everything|these|this|all)\b/;
const NOT = /\b(?:no|not|don't|dont|do not|never|without|avoid|instead of|remove)\b/;
/** "Photo 2: ...", "Video 1 ...", "Title: ...": one beat, read by the script reader, not a wish for the whole story. */
const BEAT_LINE = /^(?:[-*•]\s*)?(?:the\s+)?(?:(?:photo|picture|pic|image|video|clip|screenshot|shot|slide|music|song|sound|voice)s?\s*(?:no\.?\s*|number\s*|#\s*)?(?:\d|one\b|two\b|three\b|four\b|five\b|first\b|last\b|final\b)|(?:title|intro|opening|chapter|ending|outro|caption|say|text)\s*[:=\-–—])/;

/** The 2.5D move a description asks for the whole story: the script's exact forms first, then ordinary words. */
export function requestedDepth(text: string): DepthMove | undefined {
  let found: DepthMove | undefined;
  const unquoted = text.replace(/"[^"]*"|“[^”]*”|‘[^’]*’/g, " ").replace(/’/g, "'").toLowerCase();
  for (const line of unquoted.split(/[\r\n]+/)) {
    if (BEAT_LINE.test(line.trim())) continue;
    // a full stop between digits is part of a number ("2.5d")
    for (const sentence of line.split(/[!?;]+|\.(?!\d)/)) {
      const m = sentence.match(NAMED);
      if (!m) continue;
      const before = sentence.slice(0, m.index);
      if (NOT.test(before.split(/,|\bbut\b|\band\b/).pop() ?? "")) continue;
      // a passing mention ("a talk about how parallax works") is not a request
      if (sentence.split(/\s+/).filter(Boolean).length > 6 && !(INTENT.test(sentence) && OBJECT.test(sentence))) continue;
      found = depthMoveOf(sentence.match(MOVE)?.[0]);
    }
  }
  return parseMediaScript(text).sequence.depth?.move ?? found;
}

const moveName = (value: unknown): DepthMove | "" => {
  const raw = typeof value === "string" ? value : value === true ? "2.5d" : value !== null && typeof value === "object" ? (value as { move?: unknown }).move : undefined;
  if (typeof raw !== "string") return "";
  const w = raw.trim().toLowerCase().replace(/[\s_-]+/g, " ");
  if ((DEPTH_MOVES as readonly string[]).includes(w)) return w as DepthMove;
  return Object.prototype.hasOwnProperty.call(DEPTH_ALIASES, w) ? DEPTH_ALIASES[w] : "";
};

/** The camera move set for the whole story, "" for none, or null when the text is not a story as JSON. */
export function storyDepth(sceneText: string): DepthMove | "" | null {
  const read = readStory(sceneText);
  if (!read) return null;
  const move = moveName(read.story.sequence.depth);
  return move === "none" ? "" : move;
}

/** The same story with that camera move for all its photos and clips ("" takes it off), or null as above. */
export function withStoryDepth(sceneText: string, move: DepthMove | ""): string | null {
  const read = readStory(sceneText);
  if (!read) return null;
  const current = read.story.sequence.depth;
  if (move === "" || move === "none") delete read.story.sequence.depth;
  // keep the strength the story already had
  else read.story.sequence.depth = current !== null && typeof current === "object" ? { ...current, move } : { move };
  return JSON.stringify(read.root, null, 2);
}
