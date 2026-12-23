/**
 * The words for a 2.5D camera move in a script line or a beat ("2.5d", "parallax with a slow push in", "Depth: orbit").
 * Pure and small, so the script reader can use it. Ordinary sentences are read by depth-request.ts.
 */
import type { DepthMove } from "./media-types.ts";

const THING = "(?:2\\.5\\s*-?\\s*d|parallax|3d\\s+photo|depth\\s+(?:camera|effect|motion|move(?:ment)?))";
const EXTRA = "(?:\\s+(?:camera|effect|motion|move(?:ment)?|look|style))?";
const SOFT = "(?:(?:an?\\s+)?(?:(?:slow|gentle|soft|slight)\\s+)?)";
/** The words that name a move. */
export const MOVE_WORDS = "orbit(?:ing)?|circl(?:e|ing)|sway(?:ing)?|side[\\s-]to[\\s-]side|push(?:ing)?(?:[\\s-]in)?|dolly(?:ing)?(?:[\\s-]in)?|zoom(?:ing)?(?:[\\s-]in)?|rise|rising";

export function depthMoveOf(word: string | undefined): DepthMove {
  const w = (word ?? "").toLowerCase();
  if (/^(?:off|none)/.test(w)) return "none";
  if (/^(?:sway|side)/.test(w)) return "sway";
  if (/^(?:push|dolly|zoom)/.test(w)) return "push";
  if (/^ris/.test(w)) return "rise";
  return "orbit";
}

const FORMS: readonly RegExp[] = [
  // "2.5d", "in 2.5d", "Camera: 2.5d", "parallax with a slow push in", "2.5d: rise", "2.5d off"
  new RegExp(`^(?:camera\\s*[:=]\\s*|(?:in|as|with|add|use)\\s+)?${SOFT}${THING}${EXTRA}(?:\\s*(?:[:=\\-]|with|and)?\\s*${SOFT}(${MOVE_WORDS}|off|none|on))?$`),
  // "Depth: orbit"
  new RegExp(`^depth\\s*[:=]\\s*${SOFT}(${MOVE_WORDS}|off|none|on|2\\.5\\s*-?\\s*d|parallax)$`),
  // "push in 2.5d", "orbit in 2.5d"
  new RegExp(`^${SOFT}(${MOVE_WORDS})\\s+(?:in\\s+|with\\s+)?${THING}$`),
];
const OFF = new RegExp(`^(?:no|without|skip)\\s+(?:${THING}|depth)${EXTRA}$`);

/** The move a short phrase names, or undefined when it is not about 2.5D at all (so "sway" alone stays a caption). */
export function depthClause(low: string): DepthMove | undefined {
  const text = low.trim().replace(/[.!]+$/, "");
  if (OFF.test(text)) return "none";
  for (const form of FORMS) {
    const m = text.match(form);
    if (m) return depthMoveOf(m[1]);
  }
  return undefined;
}

// "All photos in 2.5d", "Make everything 2.5d", "Photos: parallax"
const FOR_ALL = /^(?:(?:make|turn|show|give|use|add|apply)\s+)?(?:(?:(?:them\s+)?(?:all|every|each|everything)|them)(?:\s+(?:of\s+)?(?:the\s+|my\s+)?(?:photos?|pictures?|videos?|clips?|files?)(?:\s+and\s+(?:videos?|clips?))?)?|(?:(?:the|my|these)\s+)?(?:photos|pictures|videos|clips))\s*(?:into|as|in|with|:)?\s+(.+)$/;
// "Add 2.5d to all the photos"
const ON_ALL = /^(?:use|add|apply)\s+(.+?)\s+(?:to|on|for)\s+(?:all|every|each|everything)(?:\s+(?:of\s+)?(?:the\s+|my\s+)?(?:photos?|pictures?|videos?|clips?))?$/;

/** The move a whole line asks for, for every picture and clip. */
export function wholeStoryDepth(line: string): DepthMove | undefined {
  const low = line.trim().toLowerCase().replace(/[.!]+$/, "");
  const direct = depthClause(low);
  if (direct) return direct;
  const m = low.match(ON_ALL) ?? low.match(FOR_ALL);
  return m ? depthClause(m[1]) : undefined;
}
