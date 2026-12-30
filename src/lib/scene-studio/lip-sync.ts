/**
 * Lip sync: which mouth shape a speaker has at any moment.
 *
 * Pure arithmetic on the speech timing (no clock, no randomness), so any frame can be drawn in any order, an export
 * repeats exactly, and Android and iOS can reproduce the same numbers.
 *
 * Mouth shapes use the 15 Oculus visemes (the set many speech engines report). Each shape is two numbers:
 *  - `open` 0 (lips together) to 1 (wide open jaw);
 *  - `wide` 0 (rounded, pursed) to 1 (stretched sideways).
 * When an engine reports real viseme timing it is used as is. When it does not (the silent engine, recorded audio,
 * an engine without timing), shapes are estimated from the letters of each spoken word, spread over the word's time.
 */
import type { SpokenLine } from "./captions.ts";
import { VISEMES } from "./constants.ts";

export { VISEMES };
export type VisemeId = (typeof VISEMES)[number];

export interface MouthShape {
  open: number;
  wide: number;
}

export const CLOSED_MOUTH: MouthShape = { open: 0, wide: 0.5 };

/** The shape of each viseme. A design table (not measured): lips closed for P/B/M, jaw open for "aa", round for "O"/"U". */
export const MOUTH_SHAPES: Record<VisemeId, MouthShape> = {
  sil: { open: 0, wide: 0.5 },
  PP: { open: 0, wide: 0.45 },
  FF: { open: 0.12, wide: 0.55 },
  TH: { open: 0.22, wide: 0.55 },
  DD: { open: 0.3, wide: 0.55 },
  kk: { open: 0.3, wide: 0.5 },
  CH: { open: 0.3, wide: 0.3 },
  SS: { open: 0.15, wide: 0.75 },
  nn: { open: 0.22, wide: 0.5 },
  RR: { open: 0.3, wide: 0.35 },
  aa: { open: 1, wide: 0.55 },
  E: { open: 0.55, wide: 0.8 },
  I: { open: 0.4, wide: 0.95 },
  O: { open: 0.8, wide: 0.1 },
  U: { open: 0.45, wide: 0.0 },
};

export function isViseme(value: unknown): value is VisemeId {
  return typeof value === "string" && (VISEMES as readonly string[]).includes(value);
}

/** Viseme from what an engine reports: its name ("aa") or its Oculus number (10). Anything else gives null. */
export function parseViseme(value: unknown): VisemeId | null {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value < VISEMES.length) return VISEMES[value];
  if (isViseme(value)) return value;
  if (typeof value === "string") {
    const hit = VISEMES.find((v) => v.toLowerCase() === value.toLowerCase());
    if (hit) return hit;
  }
  return null;
}

/** A mouth shape held from `start` to `end`, in scene seconds. */
export interface VisemeEvent {
  viseme: VisemeId;
  start: number;
  end: number;
}

// ---- estimating shapes from letters ----------------------------------------------------------

const VOWEL_WEIGHT = 2;
const CONSONANT_WEIGHT = 1;

interface Piece {
  viseme: VisemeId;
  weight: number;
}

/** Letters → viseme pieces for one word. Rough by design: enough that the mouth opens on vowels and closes on P, B, M. */
export function visemesForWord(word: string): Piece[] {
  const w = word.toLowerCase().replace(/[^a-z]/g, "");
  const out: Piece[] = [];
  const push = (viseme: VisemeId, weight: number) => {
    const last = out[out.length - 1];
    if (last && last.viseme === viseme) last.weight = Math.max(last.weight, weight);
    else out.push({ viseme, weight });
  };
  for (let i = 0; i < w.length; i++) {
    const c = w[i];
    const next = w[i + 1] ?? "";
    const pair = c + next;
    if (pair === "th") { push("TH", CONSONANT_WEIGHT); i++; continue; }
    if (pair === "sh" || pair === "ch") { push("CH", CONSONANT_WEIGHT); i++; continue; }
    if (pair === "ph") { push("FF", CONSONANT_WEIGHT); i++; continue; }
    if (pair === "ng") { push("nn", CONSONANT_WEIGHT); i++; continue; }
    if (pair === "ck") { push("kk", CONSONANT_WEIGHT); i++; continue; }
    if (pair === "qu") { push("kk", CONSONANT_WEIGHT); push("U", VOWEL_WEIGHT); i++; continue; }
    if (pair === "oo" || pair === "ou" || pair === "ow") { push(pair === "oo" ? "U" : "O", VOWEL_WEIGHT); i++; continue; }
    if (pair === "ee" || pair === "ea" || pair === "ie") { push("I", VOWEL_WEIGHT); i++; continue; }
    if (pair === "ai" || pair === "ay") { push("E", VOWEL_WEIGHT); i++; continue; }
    switch (c) {
      case "a": push("aa", VOWEL_WEIGHT); break;
      case "e": push("E", VOWEL_WEIGHT); break;
      case "i": case "y": push("I", VOWEL_WEIGHT); break;
      case "o": push("O", VOWEL_WEIGHT); break;
      case "u": push("U", VOWEL_WEIGHT); break;
      case "w": push("U", CONSONANT_WEIGHT); break;
      case "p": case "b": case "m": push("PP", CONSONANT_WEIGHT); break;
      case "f": case "v": push("FF", CONSONANT_WEIGHT); break;
      case "s": case "z": case "x": push("SS", CONSONANT_WEIGHT); break;
      case "c": push(next === "e" || next === "i" || next === "y" ? "SS" : "kk", CONSONANT_WEIGHT); break;
      case "j": push("CH", CONSONANT_WEIGHT); break;
      case "t": case "d": case "l": push("DD", CONSONANT_WEIGHT); break;
      case "k": case "g": case "q": push("kk", CONSONANT_WEIGHT); break;
      case "n": push("nn", CONSONANT_WEIGHT); break;
      case "r": push("RR", CONSONANT_WEIGHT); break;
      default: break; // "h" and anything else: no visible mouth shape of its own
    }
  }
  return out;
}

/** Estimated mouth shapes for every spoken line, one sorted list per speaker. Between words the mouth is closed. */
export function estimateVisemes(lines: readonly SpokenLine[]): Record<string, VisemeEvent[]> {
  const bySpeaker: Record<string, VisemeEvent[]> = {};
  for (const line of lines) {
    const list = (bySpeaker[line.speaker] ??= []);
    for (const word of line.words) {
      const pieces = visemesForWord(word.text);
      const total = pieces.reduce((s, p) => s + p.weight, 0);
      const span = word.end - word.start;
      if (total <= 0 || !(span > 0)) continue;
      let at = word.start;
      for (const p of pieces) {
        const length = (span * p.weight) / total;
        list.push({ viseme: p.viseme, start: at, end: at + length });
        at += length;
      }
    }
  }
  for (const list of Object.values(bySpeaker)) list.sort((a, b) => a.start - b.start || a.end - b.end);
  return bySpeaker;
}

// ---- sampling ---------------------------------------------------------------------------------

/** Seconds a mouth takes to move from one shape to the next. */
export const MOUTH_BLEND_SECONDS = 0.05;

const mix = (a: MouthShape, b: MouthShape, t: number): MouthShape => ({ open: a.open + (b.open - a.open) * t, wide: a.wide + (b.wide - a.wide) * t });

/** First index whose event could still be active at `time` (events sorted by start, ends non-decreasing is not assumed). */
function lastStartedBefore(events: readonly VisemeEvent[], time: number): number {
  let lo = 0;
  let hi = events.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (events[mid].start <= time) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/**
 * The mouth at `time`. Inside an event the mouth moves toward that event's shape over {@link MOUTH_BLEND_SECONDS};
 * after the last event it eases closed over the same time. `events` must be sorted by start.
 */
export function mouthAt(events: readonly VisemeEvent[], time: number): MouthShape {
  if (events.length === 0 || !Number.isFinite(time)) return CLOSED_MOUTH;
  const i = lastStartedBefore(events, time);
  if (i < 0) return CLOSED_MOUTH;
  const current = events[i];
  const target = MOUTH_SHAPES[current.viseme];
  if (time >= current.end) {
    // the event is over: ease toward closed (a following event that starts later is handled by the caller's list order)
    const gone = (time - current.end) / MOUTH_BLEND_SECONDS;
    return gone >= 1 ? CLOSED_MOUTH : mix(target, CLOSED_MOUTH, gone);
  }
  const age = (time - current.start) / MOUTH_BLEND_SECONDS;
  if (age >= 1) return target;
  // coming from the previous shape: the previous event if it just ended, otherwise a closed mouth
  const before = i > 0 ? events[i - 1] : null;
  const from = before && current.start - before.end <= MOUTH_BLEND_SECONDS ? MOUTH_SHAPES[before.viseme] : CLOSED_MOUTH;
  return mix(from, target, age);
}

/** Mouth events for each speaker, ready to sample. */
export type MouthTrack = Readonly<Record<string, readonly VisemeEvent[]>>;

/** The mouth shape of every speaker at `time`. Speakers with nothing to say are left out. */
export function mouthsAt(track: MouthTrack, time: number): Record<string, MouthShape> {
  const out: Record<string, MouthShape> = {};
  for (const [speaker, events] of Object.entries(track)) out[speaker] = mouthAt(events, time);
  return out;
}

/** The speaker whose name is this object id: exact first, then ignoring capitals (the same rule captions use). */
export function speakerForObject(track: MouthTrack, objectId: string): string | undefined {
  if (Object.prototype.hasOwnProperty.call(track, objectId)) return objectId;
  const lower = objectId.toLowerCase();
  return Object.keys(track).find((s) => s.toLowerCase() === lower);
}

/** A measured mouth shape as the closest of the drawn person's mouths. */
export function visemeForMouth(shape: { open: number; wide: number }): "rest" | "A" | "E" | "O" | "MBP" {
  if (shape.open < 0.08) return "rest";
  if (shape.open > 0.55) return "A";
  return shape.wide > 0.55 ? "E" : "O";
}
