/**
 * The timeline of a `sequence`: when every beat starts and ends, how it arrives and moves, which words show, what is
 * spoken and which sounds play. Plain arithmetic on plain data, so the same scene gives the same frame on every
 * device, scrubbing is exact, and Kotlin or Swift can follow it.
 *
 * `planSequence` turns the scene's beats and the project's files into a `SequencePlan`.
 * `drawAt` turns a plan and a moment into what to paint (picture draws and text layers).
 * `mixClipInto` adds one planned sound into the final mix, turning the music down under speech.
 *
 * No beat count costs memory: a frame only looks at the few beats alive at that moment (binary search), so 20 photos
 * and 2,000 photos cost the same per frame.
 */
import { estimateSpokenLines } from "./captions.ts";
import type { LayerState } from "./frame-state.ts";
import { bindDeclaredMedia } from "./media-bind.ts";
import { guessMediaKind, isMediaFile, mediaIdFor, naturalCompare, resolveMediaRef } from "./media-refs.ts";
import { resolveLibrarySound } from "./sound-library.ts";
import { MEDIA_RANGES, SEQUENCE_DEFAULTS } from "./media-types.ts";
import type { CaptionPosition, MediaFit, MediaInfoMap, MediaKind, MediaMotion, MediaTransition, SceneBeat, SceneDepth, SceneMedia, SceneRestyle, SceneSequence, SequenceCaptionStyle, SequencePlane } from "./media-types.ts";
import { pickRestyle } from "./restyle-plan.ts";
import { pickDepth } from "./depth-plan.ts";
import type { DialogueLine, Scene, SceneIssue, VoiceSetting } from "./types.ts";
import { LIMITS } from "./constants.ts";

/** `auto` is settled by the painter from the real picture: nearly the frame's shape fills it, any other shape is shown whole over a blurred copy. */
export type PlannedFit = MediaFit;
export type PlannedMotion = Exclude<MediaMotion, "auto">;

export interface PlannedBeat {
  /** Place in `sequence.beats`. */
  index: number;
  /** What the beat draws: a picture, a clip, or a plain colour card. */
  kind: "image" | "video" | "card";
  media?: SceneMedia;
  start: number;
  end: number;
  /** Seconds the beat takes to arrive (it overlaps the one before it by this much). 0 = a cut. */
  enter: number;
  transition: MediaTransition;
  fit: PlannedFit;
  motion: PlannedMotion;
  focus: [number, number];
  caption?: string;
  captionPosition: CaptionPosition;
  title?: string;
  color: string;
  say?: string;
  speaker: string;
  /** Clips: where in the file it starts, and the loudness of its own sound. */
  in: number;
  out?: number;
  volume: number;
  /** A sound or recorded voice that starts with the beat. */
  sound?: SceneMedia;
  soundVolume: number;
  /** Pictures and clips: how the picture is redrawn (absent = as it is). The beat's own, else its file's, else the sequence's. */
  restyle?: SceneRestyle;
  /** Pictures and clips: the 2.5D camera move. The beat's own, else its file's, else the sequence's. */
  depth?: SceneDepth;
  /** The automatic drift was switched off because the 2.5D camera moves instead. */
  stillForDepth?: boolean;
  /** The last beat fades out at the end. */
  last: boolean;
  /** When the next beat has started arriving (the words leave before that). */
  holdEnd: number;
}

export interface SequenceAudioClip {
  file: string;
  role: "music" | "clip" | "sound" | "voice";
  /** Seconds in the scene. */
  start: number;
  /** Seconds into the file. */
  offset: number;
  /** Seconds of the file to play; absent = to its end (or, looping, to the end of the scene). */
  length?: number;
  volume: number;
  loop: boolean;
  fadeIn: number;
  fadeOut: number;
}

export interface SequencePlan {
  beats: PlannedBeat[];
  /** Every file the sequence can use: the scene's own `media` list, then uploads it did not list. */
  media: SceneMedia[];
  /** Seconds from 0 to the end of the last beat. */
  duration: number;
  plane: SequencePlane;
  captions: SequenceCaptionStyle;
  /** Lines the voice should say (from the beats' `say`), timed to their beats. */
  dialogue: DialogueLine[];
  audio: SequenceAudioClip[];
  /** Spans (seconds) in which somebody speaks, so the music can step back. */
  duckRanges: [number, number][];
  duck: boolean;
  issues: SceneIssue[];
}

export interface PlanInput {
  sequence: SceneSequence | undefined;
  media: readonly SceneMedia[] | undefined;
  /** The scene's own length: a last beat holds until it, so a photo behind a 3D animation stays for all of it. */
  sceneDuration: number;
  voices?: Readonly<Record<string, VoiceSetting>>;
  /** Names of the files the person added. */
  files: Iterable<string>;
  /** The picture's size, to settle `fit: "auto"` from a file's known shape. */
  frame?: { width: number; height: number };
  info?: MediaInfoMap;
}

const clamp = (v: number, lo: number, hi: number): number => (Number.isNaN(v) ? lo : Math.min(hi, Math.max(lo, v)));
const smooth = (x: number): number => {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
};
const round3 = (v: number): number => Math.round(v * 1000) / 1000;
const wordCount = (text: string): number => (text.trim().match(/\S+/g) ?? []).length;
/** Seconds a person needs to read a caption. */
export const readSeconds = (text: string): number => clamp(0.9 + 0.3 * wordCount(text), 1, 12);
const NARRATION_SLACK = 1.12;

/** The scene's own media list followed by every uploaded picture, clip and sound it did not list (in the order a person counts). */
export function effectiveMedia(declared: readonly SceneMedia[] | undefined, files: Iterable<string>, info?: MediaInfoMap): SceneMedia[] {
  const list: SceneMedia[] = [...(declared ?? [])];
  const known = new Set(list.map((m) => m.file));
  const usedIds = new Set(list.map((m) => m.id.toLowerCase()));
  const counts: Record<MediaKind, number> = { image: 0, video: 0, music: 0, sound: 0, voice: 0 };
  for (const m of list) counts[m.kind]++;
  const extra = [...files].filter((f) => !known.has(f) && isMediaFile(f)).sort(naturalCompare);
  for (const file of extra) {
    const probed = info?.get(file);
    const kind = probed?.kind ?? guessMediaKind(file, probed?.duration);
    if (!kind) continue;
    let id = mediaIdFor(kind, ++counts[kind]);
    while (usedIds.has(id.toLowerCase())) id = mediaIdFor(kind, ++counts[kind]);
    usedIds.add(id.toLowerCase());
    list.push({ id, file, kind });
  }
  return list;
}

const AUTO_MOTIONS: readonly PlannedMotion[] = ["zoomIn", "panRight", "zoomOut", "panLeft", "zoomIn", "panUp", "zoomOut", "panDown"];

/** Work out the timeline. Never throws: a beat that cannot be used becomes a warning and is skipped or shown as a card. */
export function planSequence(input: PlanInput): SequencePlan {
  const seq = input.sequence;
  const issues: SceneIssue[] = [];
  const files = [...input.files];
  const media = effectiveMedia(input.media, files, input.info);
  const fileSet = new Set(files);
  const empty: SequencePlan = { beats: [], media, duration: 0, plane: seq?.plane ?? SEQUENCE_DEFAULTS.plane, captions: seq?.captions ?? SEQUENCE_DEFAULTS.captions, dialogue: [], audio: [], duckRanges: [], duck: seq?.duck ?? SEQUENCE_DEFAULTS.duck, issues };
  if (!seq || seq.beats.length === 0) return empty;

  const infoOf = (m: SceneMedia | undefined) => (m ? input.info?.get(m.file) : undefined);
  const warn = (code: string, path: string, message: string, fix: string) => issues.push({ severity: "warning", code, path, message, fix });
  // Built-in library sounds: a beat may name one by library id ("sound/..."), by its file name, or by plain
  // words ("door creak"). Uploaded files always win; the library is the fallback, so existing scenes are unchanged.
  const libraryMedia = (ref: string, kind?: MediaKind): SceneMedia | undefined => {
    const hit = resolveLibrarySound(ref, kind);
    if (!hit) return undefined;
    const declared = media.find((m) => m.file === hit.file);
    if (declared) return declared;
    const entry: SceneMedia = { id: hit.id, file: hit.file, kind: hit.kind, ...(hit.kind === "music" ? { loop: true } : {}) };
    media.push(entry);
    return entry;
  };
  const find = (ref: string, path: string): SceneMedia | undefined => {
    const r = resolveMediaRef(ref, media);
    if (r.ok) {
      if (fileSet.size > 0 && !fileSet.has(r.media.file)) warn("media-missing", path, `"${r.media.file}" is in the scene but was not added, so a grey card is shown in its place.`, `Add "${r.media.file}" to the project, or change the beat.`);
      return r.media;
    }
    const lib = libraryMedia(ref);
    if (lib) return lib;
    warn("unknown-media", path, `${r.reason}${r.suggestions.length > 0 ? ` Did you mean ${r.suggestions.map((s) => `"${s}"`).join(", ")}?` : ""}`, `Use an id from "media" (such as "p1"), a file name, or an order such as "photo 3".`);
    return undefined;
  };

  type Raw = { beat: SceneBeat; index: number; media?: SceneMedia; sound?: SceneMedia };
  const raws: Raw[] = seq.beats.map((beat, index) => {
    const base = `$.sequence.beats[${index}]`;
    const m = beat.media !== undefined ? find(beat.media, `${base}.media`) : undefined;
    // A beat sound may be a library sound named in words; try the library with the sound kinds before the generic lookup.
    let sound = beat.sound !== undefined ? libraryMedia(beat.sound, "sound") ?? find(beat.sound, `${base}.sound`) : undefined;
    if (sound && (sound.kind === "image" || sound.kind === "video")) {
      warn("not-a-sound", `${base}.sound`, `"${beat.sound}" is a ${sound.kind}, not a sound, so it is not played.`, `Point "sound" at a sound, music or voice file.`);
      return { beat, index, media: m };
    }
    return { beat, index, media: m, sound };
  });

  const planned: PlannedBeat[] = [];
  let imageCount = 0;
  let prevEnd = seq.startAt;
  let prevDuration = 0;
  const dialogue: DialogueLine[] = [];
  raws.forEach((raw, n) => {
    const { beat, media: m } = raw;
    const base = `$.sequence.beats[${raw.index}]`;
    // a beat that names a picture or clip that cannot be found still shows its words, on a plain card
    const asCard = m === undefined || m.kind === "music" || m.kind === "sound" || m.kind === "voice";
    if (m && asCard && beat.media !== undefined) warn("not-visual", `${base}.media`, `"${beat.media}" is a ${m.kind} file, not a picture or clip, so the beat is shown as a card.`, `Put sounds in "sound", and pictures or clips in "media".`);
    const kind: PlannedBeat["kind"] = asCard ? "card" : m.kind === "video" ? "video" : "image";
    if (asCard && beat.caption === undefined && beat.title === undefined && beat.say === undefined && !raw.sound) return; // nothing to show or say
    const probe = infoOf(m);
    const clipIn = beat.in ?? (kind === "video" ? m?.in : undefined) ?? 0;
    const clipOut = beat.out ?? (kind === "video" ? m?.out : undefined);
    // length
    let duration: number;
    if (beat.duration !== undefined) duration = beat.duration;
    else if (kind === "video") duration = (clipOut !== undefined ? clipOut - clipIn : probe?.duration !== undefined ? probe.duration - clipIn : 5);
    else {
      const read = beat.caption ? readSeconds(beat.caption) : 0;
      const title = beat.title ? readSeconds(beat.title) : 0;
      duration = kind === "card" ? Math.max(seq.photoSeconds * 0.7, read, title) : Math.max(seq.photoSeconds, read);
    }
    let sayEnd = 0;
    if (beat.say !== undefined && beat.say.trim() !== "") {
      const lines = estimateSpokenLines([{ speaker: beat.speaker ?? "narrator", text: beat.say, start: 0 }], input.voices ?? {});
      sayEnd = (lines[lines.length - 1]?.end ?? 0) * NARRATION_SLACK;
      if (beat.duration === undefined && kind !== "video") duration = Math.max(duration, 0.3 + sayEnd + 0.5);
    }
    if (raw.sound && beat.duration === undefined && kind !== "video") {
      const soundLength = infoOf(raw.sound)?.duration;
      const wanted = raw.sound.out !== undefined ? raw.sound.out - (raw.sound.in ?? 0) : soundLength !== undefined ? soundLength - (raw.sound.in ?? 0) : 0;
      if (raw.sound.kind === "voice" && wanted > 0) duration = Math.max(duration, wanted + 0.4);
    }
    duration = round3(clamp(duration, MEDIA_RANGES.duration[0], MEDIA_RANGES.duration[1]));

    // arrival
    const transition = beat.transition ?? seq.transition;
    const wanted = beat.transitionTime ?? seq.transitionTime;
    const first = n === 0;
    const explicitAt = beat.at !== undefined;
    let enter = transition === "cut" ? 0 : wanted;
    if (first || explicitAt) enter = first && !explicitAt && transition !== "cut" ? Math.min(wanted, 0.5) : 0;
    else enter = Math.min(enter, 0.4 * prevDuration, 0.4 * duration);
    const overlap = first || explicitAt ? 0 : enter;
    const start = round3(beat.at ?? (first ? seq.startAt : prevEnd - overlap));
    const end = round3(start + duration);
    prevEnd = end;
    prevDuration = duration;

    const depth = asCard ? undefined : pickDepth(beat.depth, m?.depth, seq.depth);
    let motion: PlannedMotion;
    const autoMotion = (beat.motion === undefined || beat.motion === "auto") && seq.motion === "auto";
    if (beat.motion !== undefined && beat.motion !== "auto") motion = beat.motion;
    else if (seq.motion !== "auto") motion = seq.motion;
    // the 2.5D camera is the movement, so no automatic drift is added on top of it
    else motion = kind === "image" && !depth ? AUTO_MOTIONS[imageCount % AUTO_MOTIONS.length] : "none";
    if (kind === "image") imageCount++;
    const speaker = beat.speaker ?? "narrator";
    const restyle = asCard ? undefined : pickRestyle(beat.restyle, m?.restyle, seq.restyle);
    const pb: PlannedBeat = {
      index: raw.index, kind, ...(m && !asCard ? { media: m } : {}), start, end, enter: round3(enter), transition,
      fit: resolveFit(beat.fit ?? seq.fit, probe?.width, probe?.height, input.frame ?? { width: 1080, height: 1920 }),
      motion,
      focus: beat.focus ?? m?.focus ?? [0.5, 0.42],
      ...(beat.caption !== undefined && beat.caption.trim() !== "" ? { caption: beat.caption } : m?.caption && kind !== "card" ? { caption: m.caption } : {}),
      captionPosition: beat.captionPosition ?? seq.captions.position,
      ...(beat.title !== undefined ? { title: beat.title } : {}),
      color: beat.color ?? "#111827",
      ...(beat.say !== undefined && beat.say.trim() !== "" ? { say: beat.say } : {}),
      speaker,
      in: clipIn,
      ...(clipOut !== undefined ? { out: clipOut } : {}),
      volume: beat.volume ?? (kind === "video" ? m?.volume ?? 1 : 1),
      ...(raw.sound ? { sound: raw.sound } : {}),
      soundVolume: beat.soundVolume ?? raw.sound?.volume ?? 1,
      ...(restyle ? { restyle } : {}),
      ...(depth ? { depth, ...(autoMotion && kind === "image" ? { stillForDepth: true } : {}) } : {}),
      last: false,
      holdEnd: end,
    };
    planned.push(pb);
    if (pb.say !== undefined && dialogue.length < LIMITS.maxDialogueLines) dialogue.push({ speaker, text: pb.say, start: round3(start + 0.3) });
    else if (pb.say !== undefined) warn("too-many-spoken", base, `More than ${LIMITS.maxDialogueLines} beats have "say"; the rest are shown as captions only if captions are on.`, `Say fewer lines, or split the story into parts.`);
  });

  if (planned.length === 0) return { ...empty, issues, media };
  // the last beat holds until the scene's own length, then fades out
  const lastEnd = Math.max(...planned.map((b) => b.end));
  const tail = seq.tail;
  const finalEnd = round3(Math.max(lastEnd + tail, input.sceneDuration));
  for (const b of planned) if (b.end === lastEnd) { b.end = finalEnd; b.last = true; }
  // each beat's words must be gone before the next picture arrives
  const byStart = [...planned].sort((a, b) => a.start - b.start || a.index - b.index);
  byStart.forEach((b, i) => {
    const next = byStart[i + 1];
    b.holdEnd = next && next.start < b.end ? Math.max(b.start, Math.min(b.end, next.start)) : b.end;
  });

  const { audio, duckRanges } = planAudio(planned, input.info, dialogue, input.voices ?? {});
  return { beats: byStart, media, duration: finalEnd, plane: seq.plane, captions: seq.captions, dialogue, audio, duckRanges, duck: seq.duck, issues };
}

/** `auto` stays `auto` unless the file's shape is already known (the painter decides from the real picture otherwise). */
function resolveFit(fit: MediaFit, width: number | undefined, height: number | undefined, frame: { width: number; height: number }): PlannedFit {
  if (fit !== "auto" || !(width && height && width > 0 && height > 0)) return fit;
  const ratio = width / height / (frame.width / frame.height);
  return ratio > 0.87 && ratio < 1.15 ? "cover" : "blur";
}

/** The sounds of the sequence, and the spans in which the music should step back. */
function planAudio(
  beats: readonly PlannedBeat[],
  info: MediaInfoMap | undefined,
  dialogue: readonly DialogueLine[],
  voices: Readonly<Record<string, VoiceSetting>>,
): { audio: SequenceAudioClip[]; duckRanges: [number, number][] } {
  const audio: SequenceAudioClip[] = [];
  const duckRanges: [number, number][] = [];
  for (const b of beats) {
    const length = b.end - b.start;
    if (b.kind === "video" && b.media && b.volume > 0 && info?.get(b.media.file)?.hasAudio !== false) {
      audio.push({ file: b.media.file, role: "clip", start: b.start, offset: b.in, length, volume: b.volume, loop: false, fadeIn: 0.04, fadeOut: Math.min(0.25, b.end - b.holdEnd + 0.1) });
      duckRanges.push([b.start, b.end]);
    }
    if (b.sound) {
      const start = round3(b.start + 0.1);
      const offset = b.sound.in ?? 0;
      const own = b.sound.out !== undefined ? b.sound.out - offset : undefined;
      const known = info?.get(b.sound.file)?.duration;
      const playFor = own ?? (known !== undefined ? known - offset : undefined);
      audio.push({ file: b.sound.file, role: b.sound.kind === "voice" ? "voice" : "sound", start, offset, ...(own !== undefined ? { length: own } : {}), volume: b.soundVolume, loop: false, fadeIn: 0.02, fadeOut: 0.05 });
      if (b.sound.kind === "voice") duckRanges.push([start, start + (playFor ?? length)]);
    }
  }
  for (const line of estimateSpokenLines(dialogue, voices)) duckRanges.push([line.start, line.end * NARRATION_SLACK]);
  return { audio, duckRanges: mergeRanges(duckRanges) };
}

/** Add the music bed once the caller has resolved it (the plan knows the list of files, the caller knows which one is music). */
export function withMusic(plan: SequencePlan, seq: SceneSequence | undefined, issues?: SceneIssue[]): SequencePlan {
  if (!seq?.music) return plan;
  const r = resolveMediaRef(seq.music, plan.media);
  // The music bed may be a built-in library track named by id, file name or words ("cheerful background music").
  if (!r.ok) {
    const hit = resolveLibrarySound(seq.music, "music");
    if (hit) {
      const entry: SceneMedia = plan.media.find((m) => m.file === hit.file) ?? { id: hit.id, file: hit.file, kind: hit.kind, loop: true };
      if (!plan.media.some((m) => m.file === hit.file)) plan.media.push(entry);
      const clip: SequenceAudioClip = { file: hit.file, role: "music", start: 0, offset: 0, volume: clamp(seq.musicVolume * 1, 0, 2), loop: true, fadeIn: 0.8, fadeOut: Math.min(1.5, plan.duration / 3) };
      return { ...plan, audio: [clip, ...plan.audio] };
    }
  }
  if (!r.ok) {
    (issues ?? plan.issues).push({ severity: "warning", code: "unknown-media", path: "$.sequence.music", message: `${r.reason}${r.suggestions.length > 0 ? ` Did you mean ${r.suggestions.map((s) => `"${s}"`).join(", ")}?` : ""}`, fix: `Set "music" to an id from "media" or a music file name.` });
    return plan;
  }
  if (r.media.kind === "image" || r.media.kind === "video") {
    plan.issues.push({ severity: "warning", code: "not-a-sound", path: "$.sequence.music", message: `"${seq.music}" is a ${r.media.kind}, not music, so there is no music bed.`, fix: `Set "music" to a sound file.` });
    return plan;
  }
  const clip: SequenceAudioClip = { file: r.media.file, role: "music", start: 0, offset: r.media.in ?? 0, ...(r.media.out !== undefined ? { length: r.media.out - (r.media.in ?? 0) } : {}), volume: clamp(seq.musicVolume * (r.media.volume ?? 1), 0, 2), loop: r.media.loop ?? true, fadeIn: 0.8, fadeOut: Math.min(1.5, plan.duration / 3) };
  return { ...plan, audio: [clip, ...plan.audio] };
}

function mergeRanges(ranges: readonly [number, number][]): [number, number][] {
  const sorted = ranges.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  const out: [number, number][] = [];
  for (const [a, b] of sorted) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + 0.25) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

// ---- drawing a moment -----------------------------------------------------------------------------------------------

/** One picture, clip or colour to paint: everything the painter needs except the pixels. */
export interface MediaDraw {
  /** The beat's place in `sequence.beats`. */
  beat: number;
  kind: "image" | "video" | "card";
  /** The file name (image and video), used to look up the loaded picture. */
  key: string;
  plane: SequencePlane;
  fit: PlannedFit;
  opacity: number;
  /** 1 = the fitted size; 1.1 = ten percent closer. */
  zoom: number;
  /** Drift, in frame widths and heights, of the picture inside the frame. */
  panX: number;
  panY: number;
  /** Slide, in pixels of the frame. */
  slideX: number;
  slideY: number;
  focus: [number, number];
  color?: string;
  /** Clips: the second of the file to show. */
  mediaTime?: number;
  /** Redraw the picture this way; the loader keeps the redrawn copy under `restyleKey(key, restyle)`. */
  restyle?: SceneRestyle;
  /** Move a camera through the picture; the loader keeps the moved copy under `depthViewKey(...)`. */
  depth?: SceneDepth;
  /** How far through its beat this draw is, 0..1 (set with `depth`). */
  progress?: number;
}

export interface SequenceFrame {
  draws: MediaDraw[];
  /** Words (and the bands behind them) as ordinary text and rectangle layers. */
  layers: LayerState[];
}

const SLIDES: Partial<Record<MediaTransition, [number, number]>> = { slideLeft: [1, 0], slideRight: [-1, 0], slideUp: [0, 1], slideDown: [0, -1] };

/** What to paint at `time`. Cheap: it looks only at the beats alive now. */
export function drawAt(plan: SequencePlan, time: number, frame: { width: number; height: number }): SequenceFrame {
  const out: SequenceFrame = { draws: [], layers: [] };
  const beats = plan.beats;
  if (beats.length === 0 || !(time >= 0)) return out;
  // beats are sorted by start: find the ones that have started, then keep those not yet over
  let lo = 0;
  let hi = beats.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (beats[mid].start <= time) lo = mid + 1;
    else hi = mid;
  }
  const alive: PlannedBeat[] = [];
  for (let i = lo - 1; i >= 0 && alive.length < 6; i--) {
    if (beats[i].end > time || (beats[i].last && time <= plan.duration)) alive.push(beats[i]);
    else if (alive.length > 0 && beats[i].end < time - 130) break;
    else if (alive.length === 0 && lo - 1 - i > 4000) break;
  }
  alive.reverse();
  const W = frame.width;
  const H = frame.height;
  alive.forEach((b, n) => {
    const incoming = alive[n + 1];
    const length = Math.max(0.001, b.end - b.start);
    const u = clamp((time - b.start) / length, 0, 1);
    let opacity = 1;
    let slideX = 0;
    let slideY = 0;
    let zoomExtra = 1;
    // arriving
    if (b.enter > 0) {
      const e = smooth((time - b.start) / b.enter);
      if (b.transition === "fade") opacity *= e;
      else if (b.transition === "dip") opacity *= clamp((e - 0.5) * 2, 0, 1);
      else if (b.transition === "zoom") {
        opacity *= e;
        zoomExtra = 1.25 - 0.25 * e;
      } else if (SLIDES[b.transition]) {
        const [dx, dy] = SLIDES[b.transition]!;
        slideX += dx * (1 - e) * W;
        slideY += dy * (1 - e) * H;
      }
    }
    // the next beat arriving over this one
    if (incoming && incoming.enter > 0 && time >= incoming.start) {
      const e = smooth((time - incoming.start) / incoming.enter);
      if (incoming.transition === "dip") opacity *= 1 - clamp(e * 2, 0, 1);
      else if (SLIDES[incoming.transition]) {
        const [dx, dy] = SLIDES[incoming.transition]!;
        slideX -= dx * e * W * 0.35;
        slideY -= dy * e * H * 0.35;
      }
    }
    // leaving at the very end
    if (b.last) {
      const fadeLength = Math.min(0.6, Math.max(0.2, (plan.duration - b.start) * 0.15));
      opacity *= clamp((plan.duration - time) / fadeLength, 0, 1);
    }
    if (opacity <= 0.001) return;

    let zoom = 1;
    let panX = 0;
    let panY = 0;
    const pan = 0.05;
    switch (b.motion) {
      case "zoomIn": zoom = 1 + 0.1 * u; break;
      case "zoomOut": zoom = 1.1 - 0.1 * u; break;
      case "panLeft": zoom = 1.1; panX = -(u - 0.5) * 2 * pan; break;
      case "panRight": zoom = 1.1; panX = (u - 0.5) * 2 * pan; break;
      case "panUp": zoom = 1.1; panY = -(u - 0.5) * 2 * pan; break;
      case "panDown": zoom = 1.1; panY = (u - 0.5) * 2 * pan; break;
      default: break;
    }
    zoom *= zoomExtra;
    if (b.kind === "card") out.draws.push({ beat: b.index, kind: "card", key: "", plane: plan.plane, fit: "cover", opacity, zoom: 1, panX: 0, panY: 0, slideX, slideY, focus: b.focus, color: b.color });
    else if (b.media) {
      const draw: MediaDraw = { beat: b.index, kind: b.kind, key: b.media.file, plane: plan.plane, fit: b.fit, opacity, zoom, panX, panY, slideX, slideY, focus: b.focus };
      if (b.kind === "video") draw.mediaTime = b.out !== undefined ? Math.min(b.out, b.in + (time - b.start)) : b.in + Math.max(0, time - b.start);
      if (b.restyle) draw.restyle = b.restyle;
      if (b.depth) {
        draw.depth = b.depth;
        draw.progress = u;
      }
      out.draws.push(draw);
    }
    out.layers.push(...textLayers(b, time, opacity, plan.captions, W, H));
  });
  return out;
}

/** Characters that fit across a line, for sizing the band behind a caption without a canvas. */
const charsPerLine = (width: number, fontSize: number): number => Math.max(6, Math.floor(width / (fontSize * 0.55)));

function textLayers(b: PlannedBeat, time: number, beatOpacity: number, style: SequenceCaptionStyle, W: number, H: number): LayerState[] {
  const layers: LayerState[] = [];
  const base = (id: string, text: string, y: number, fontSize: number, opacity: number, color: string, stroke: number): LayerState => ({
    id, type: "text", plane: "front", position: [W / 2, y], size: [W * 0.86, 0], anchor: [0.5, 0.5], scale: [1, 1], rotation: 0, opacity, color, text, font: "sans", fontSize, strokeColor: "#000000", strokeWidth: stroke,
  });
  // the words come a moment after the picture and leave before the next one arrives
  const appear = smooth((time - (b.start + 0.12)) / 0.3);
  const leave = 1 - smooth((time - (b.holdEnd - 0.3)) / 0.25);
  const wordsAlpha = b.last ? appear * beatOpacity : appear * leave * beatOpacity;
  if (wordsAlpha <= 0.001) return layers;
  const placeY = (position: CaptionPosition, lines: number, size: number): number => {
    const half = (lines * size * 1.2) / 2;
    return position === "top" ? H * 0.09 + half : position === "center" ? H * 0.5 : H * 0.9 - half;
  };
  if (b.title !== undefined) {
    const size = Math.round(H * (b.kind === "card" ? 0.075 : 0.07));
    const lines = Math.ceil(b.title.length / charsPerLine(W * 0.86, size));
    const y = b.kind === "card" && b.caption ? H * 0.42 : placeY("center", lines, size);
    if (b.kind !== "card" && style.box) layers.push(box(`seq-${b.index}-title-box`, W / 2, y, W * 0.94, lines * size * 1.2 + size * 0.7, wordsAlpha * 0.5));
    layers.push(base(`seq-${b.index}-title`, b.title, y, size, wordsAlpha, "#ffffff", Math.max(2, size * (style.box ? 0.04 : 0.09))));
  }
  if (b.caption !== undefined) {
    const size = Math.round(H * style.size);
    const lines = Math.ceil(b.caption.length / charsPerLine(W * 0.86, size));
    const y = b.title !== undefined && b.kind === "card" ? H * 0.62 : placeY(b.captionPosition, lines, size);
    if (style.box) layers.push(box(`seq-${b.index}-cap-box`, W / 2, y, W * 0.94, lines * size * 1.2 + size * 0.8, wordsAlpha * 0.5));
    layers.push(base(`seq-${b.index}-cap`, b.caption, y, size, wordsAlpha, style.color, Math.max(2, size * (style.box ? 0.04 : 0.1))));
  }
  return layers;
}

function box(id: string, x: number, y: number, w: number, h: number, opacity: number): LayerState {
  return { id, type: "rect", plane: "front", position: [x, y], size: [w, h], anchor: [0.5, 0.5], scale: [1, 1], rotation: 0, opacity, color: "#000000", font: "sans", fontSize: 24, strokeWidth: 0 };
}

// ---- mixing a planned sound ------------------------------------------------------------------------------------------

const DUCK_LEVEL = 0.28;
const DUCK_ATTACK = 0.25;
const DUCK_RELEASE = 0.6;

/** The music's loudness over time (1 = untouched) as samples at 100 per second, stepping back under the given spans. */
export function duckEnvelope(ranges: readonly [number, number][], seconds: number): Float32Array {
  const n = Math.max(2, Math.ceil(seconds * 100) + 2);
  const gain = new Float32Array(n).fill(1);
  for (const [a, b] of ranges) {
    const i0 = Math.max(0, Math.floor((a - DUCK_ATTACK) * 100));
    const i1 = Math.min(n - 1, Math.ceil((b + DUCK_RELEASE) * 100));
    for (let i = i0; i <= i1; i++) {
      const t = i / 100;
      const down = smooth((t - (a - DUCK_ATTACK)) / DUCK_ATTACK);
      const up = 1 - smooth((t - b) / DUCK_RELEASE);
      const g = 1 - (1 - DUCK_LEVEL) * Math.min(down, up);
      if (g < gain[i]) gain[i] = g;
    }
  }
  return gain;
}

/**
 * Add one planned sound into a mono mix. `samples` is the whole decoded file; the clip says where to start in it, how long
 * to play, how loud, and the fades. Music steps back under `duck` when given.
 */
export function mixClipInto(out: Float32Array, outRate: number, samples: Float32Array, sampleRate: number, clip: SequenceAudioClip, duck?: Float32Array): void {
  if (samples.length === 0 || !(outRate > 0) || !(sampleRate > 0) || !(clip.volume > 0)) return;
  const firstOut = Math.max(0, Math.ceil(clip.start * outRate));
  const fileStart = clamp(Math.floor(clip.offset * sampleRate), 0, samples.length - 1);
  const available = samples.length - fileStart;
  const playSamples = clip.length !== undefined ? Math.min(available, Math.floor(clip.length * sampleRate)) : available;
  if (playSamples <= 0) return;
  const playSeconds = playSamples / sampleRate;
  const lastOut = clip.loop ? out.length : Math.min(out.length, Math.ceil((clip.start + playSeconds) * outRate));
  const total = clip.loop ? out.length / outRate - clip.start : playSeconds;
  for (let i = firstOut; i < lastOut; i++) {
    const t = i / outRate - clip.start;
    let pos = t * sampleRate;
    if (clip.loop) pos %= playSamples;
    const a = Math.floor(pos);
    const frac = pos - a;
    const x = samples[fileStart + a] ?? 0;
    const y = a + 1 < playSamples ? samples[fileStart + a + 1] : clip.loop ? samples[fileStart] : x;
    let g = clip.volume;
    if (clip.fadeIn > 0 && t < clip.fadeIn) g *= t / clip.fadeIn;
    if (clip.fadeOut > 0 && total - t < clip.fadeOut) g *= Math.max(0, (total - t) / clip.fadeOut);
    if (duck && clip.role === "music") {
      const k = (i / outRate) * 100;
      const j = Math.min(duck.length - 2, Math.floor(k));
      g *= duck[j] + (duck[j + 1] - duck[j]) * (k - j);
    }
    out[i] += (x + (y - x) * frac) * g;
  }
}

// ---- the whole scene --------------------------------------------------------------------------------------------------

export interface SceneWithSequence {
  scene: Scene;
  /** Null when the scene has no sequence. */
  plan: SequencePlan | null;
}

/**
 * The scene as it will play: its length stretched to fit the sequence, and the lines the narrator says added to its
 * dialogue, so voice, captions and export need to know nothing about sequences.
 */
export function withSequence(scene: Scene, files: Iterable<string>, info?: MediaInfoMap): SceneWithSequence {
  if (!scene.sequence || scene.sequence.beats.length === 0) return { scene, plan: null };
  // a photo the scene names but the person did not add under that name is matched to the file that means it (and the scene says so)
  const names = [...files];
  const bound = bindDeclaredMedia(scene.media, names, info);
  if (bound.media !== scene.media) scene = { ...scene, media: bound.media };
  let plan = planSequence({ sequence: scene.sequence, media: scene.media, sceneDuration: scene.settings.duration, voices: scene.voices, files: names, info, frame: { width: scene.settings.width, height: scene.settings.height } });
  plan = withMusic(plan, scene.sequence);
  if (bound.issues.length > 0) plan = { ...plan, issues: [...bound.issues, ...plan.issues] };
  if (plan.beats.length === 0) return { scene, plan };
  const duration = Math.min(LIMITS.maxDurationSeconds, Math.max(scene.settings.duration, Math.ceil(plan.duration * 10) / 10));
  if (plan.duration > LIMITS.maxDurationSeconds) {
    plan.issues.push({ severity: "warning", code: "sequence-too-long", path: "$.sequence", message: `The sequence is ${Math.round(plan.duration)} seconds; a scene can be ${LIMITS.maxDurationSeconds} seconds at most, so the end is cut off.`, fix: `Shorten the beats ("photoSeconds" or "duration"), or split the story into parts.` });
  }
  const dialogue = [...scene.dialogue, ...plan.dialogue].slice(0, LIMITS.maxDialogueLines);
  return { scene: { ...scene, settings: { ...scene.settings, duration }, dialogue }, plan };
}
