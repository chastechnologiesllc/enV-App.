/**
 * What a 3D scene's people are doing over time: how they move across the ground, and the action that goes with it. A person
 * who is moved walks or runs, turns the way they go, and eases from one action to the next.
 */
import { sampleTrack } from "./animation.ts";
import type { Action, Beat } from "./character-kit/motion.ts";
import type { Scene, SceneObject } from "./types.ts";

/** Clip names, however a model writes them, to the person kit's actions. */
const CLIP_WORDS: readonly (readonly [RegExp, Action])[] = [
  [/run|sprint|jog/, "run"],
  [/walk|stroll|march/, "walk"],
  [/wave/, "wave"],
  [/jump|hop|leap|fall/, "jump"],
  [/talk|speak|say/, "talk"],
  [/flex/, "flex"],
  [/cheer|clap|celebrat|victory/, "cheer"],
  [/point/, "point"],
  [/shrug/, "shrug"],
  [/think|wonder/, "think"],
  [/laugh|giggle/, "laugh"],
  [/hips/, "hips"],
  [/sit|seat/, "sit"],
  [/crouch|squat|kneel|duck/, "crouch"],
  [/dance/, "dance"],
];

export function actionForClip(clip: string | undefined): Action {
  const name = (clip ?? "").toLowerCase();
  return CLIP_WORDS.find(([word]) => word.test(name))?.[1] ?? "idle";
}

export interface Walk {
  /** Metres covered along the ground so far, and metres a second right now. */
  travelled: number;
  speed: number;
  /** The way they are going (or went, just now), as x and z of length 1. */
  heading?: [number, number];
  action: Action;
}

export interface Performance {
  beats: Beat[];
  /** True when the person goes somewhere during the scene, so steps should follow the ground. */
  travels: boolean;
  at(time: number): Walk;
}

/** Slower than this (metres a second) is drift, not walking. */
const STILL = 0.15;

export function performanceOf(scene: Scene, object: SceneObject, height: number): Performance {
  const fps = scene.settings.fps;
  const frames = Math.max(1, Math.round(scene.settings.duration * fps) + 1);
  const track = (property: string) => scene.animations.find((a) => a.target === object.id && a.property === property);
  const moves = track("position"),
    clips = track("clip");

  const x = new Float64Array(frames),
    z = new Float64Array(frames),
    travelled = new Float64Array(frames);
  const headingX = new Float64Array(frames),
    headingZ = new Float64Array(frames);
  for (let f = 0; f < frames; f++) {
    const v = moves ? sampleTrack(moves, f / fps) : undefined;
    const at = Array.isArray(v) && v.length === 3 ? v : object.position;
    x[f] = at[0];
    z[f] = at[2];
    if (f === 0) continue;
    const dx = x[f] - x[f - 1],
      dz = z[f] - z[f - 1],
      far = Math.hypot(dx, dz);
    // most of a body height between two frames is a cut to a new spot, not a step
    const step = far < height * 0.5 ? far : 0;
    travelled[f] = travelled[f - 1] + step;
    const real = step * fps >= STILL;
    headingX[f] = real ? dx / far : headingX[f - 1];
    headingZ[f] = real ? dz / far : headingZ[f - 1];
  }

  const clamp = (f: number) => Math.max(0, Math.min(frames - 1, f));
  const walks: Walk[] = [];
  const beats: Beat[] = [];
  for (let f = 0; f < frames; f++) {
    const from = clamp(f - Math.round(0.15 * fps)),
      to = clamp(f + Math.round(0.1 * fps));
    const speed = to > from ? ((travelled[to] - travelled[from]) * fps) / (to - from) : 0;
    const v = clips ? sampleTrack(clips, f / fps) : undefined;
    let action = actionForClip(typeof v === "string" ? v : object.clip);
    // moved while standing about: walk, or run when faster than their own height a second
    if (speed >= STILL && action === "idle") action = speed > height ? "run" : "walk";
    const justMoved = travelled[to] - travelled[clamp(f - Math.round(0.5 * fps))] > height * 0.02;
    const heading =
      (justMoved || action === "walk" || action === "run") && (headingX[to] || headingZ[to])
        ? ([headingX[to], headingZ[to]] as [number, number])
        : undefined;
    walks.push({ travelled: travelled[f], speed, action, ...(heading ? { heading } : {}) });
    if (beats.length === 0 || beats[beats.length - 1].action !== action) beats.push({ at: f / fps, action });
  }

  return {
    beats,
    travels: travelled[frames - 1] > height * 0.25,
    at: (time) => walks[clamp(Math.round(time * fps))],
  };
}
