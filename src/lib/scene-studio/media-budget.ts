/**
 * How much picture memory a media sequence may hold at once, and which pictures it needs now and soon.
 *
 * A phone with 2 GB of RAM cannot keep 40 photos decoded: a 12-megapixel photo is 48 MB once decoded. A frame of a
 * sequence only ever shows the few photos alive at that moment, so the loader decodes each one at about the size of the
 * frame (never the camera's size), keeps the few that are showing or about to show, and lets the rest go. These are the
 * numbers and the choices, as plain functions the browser side calls.
 */
import { drawAt } from "./sequence-plan.ts";
import type { SequencePlan } from "./sequence-plan.ts";

export interface PixelSize {
  width: number;
  height: number;
}

const finite = (v: number, fallback: number): number => (Number.isFinite(v) ? v : fallback);

/**
 * The size to decode a picture at. A picture that fills the frame (or zooms a little past it) needs only
 * `headroom` times the frame; a bigger source is shrunk to that, a smaller one is left as it is.
 */
export function fitDecodeSize(srcWidth: number, srcHeight: number, frame: PixelSize, headroom = 1.3): PixelSize {
  const w = Math.max(1, Math.round(finite(srcWidth, 1)));
  const h = Math.max(1, Math.round(finite(srcHeight, 1)));
  const maxW = Math.max(1, Math.ceil(frame.width * headroom));
  const maxH = Math.max(1, Math.ceil(frame.height * headroom));
  // a cover crop can need the picture's short side to reach the frame's, so keep the larger of the two scales
  const scale = Math.min(1, Math.max(maxW / w, maxH / h));
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

export const megapixels = (size: PixelSize): number => (size.width * size.height) / 1e6;

export interface NeededKeys {
  /** Files drawn at this moment. */
  now: string[];
  /** Files that start within the look-ahead. */
  soon: string[];
}

/** The pictures and clips a moment needs, and the ones that will be needed in the next `lookahead` seconds. */
export function neededKeys(plan: SequencePlan, time: number, frame: PixelSize, lookahead: number): NeededKeys {
  const now: string[] = [];
  for (const d of drawAt(plan, time, frame).draws) if (d.kind !== "card" && d.key !== "" && !now.includes(d.key)) now.push(d.key);
  const soon: string[] = [];
  // beats are sorted by start: look at the ones starting inside the window
  let lo = 0;
  let hi = plan.beats.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (plan.beats[mid].start <= time) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo; i < plan.beats.length && plan.beats[i].start <= time + lookahead; i++) {
    const key = plan.beats[i].media?.file;
    if (key !== undefined && plan.beats[i].kind !== "card" && !now.includes(key) && !soon.includes(key)) soon.push(key);
  }
  return { now, soon };
}

export interface HeldPicture {
  key: string;
  megapixels: number;
  /** Larger = needed more recently. */
  lastNeeded: number;
}

export const DEFAULT_PIXEL_BUDGET_MP = 48;
export const LOW_MEMORY_PIXEL_BUDGET_MP = 24;

/** The pictures to let go so the rest fit the budget: least recently needed first; the ones showing now never go. */
export function pickEvictions(held: readonly HeldPicture[], keep: ReadonlySet<string>, budgetMegapixels: number): string[] {
  let total = held.reduce((sum, h) => sum + h.megapixels, 0);
  const out: string[] = [];
  for (const h of [...held].sort((a, b) => a.lastNeeded - b.lastNeeded)) {
    if (total <= budgetMegapixels) break;
    if (keep.has(h.key)) continue;
    out.push(h.key);
    total -= h.megapixels;
  }
  return out;
}
