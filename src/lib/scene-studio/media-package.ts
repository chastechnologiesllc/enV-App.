/**
 * Arranging a package of files into a story, the way a person would lay them out by hand.
 *
 * The person drops photos, clips, music, sounds and voice recordings (loose or from one zip), and may describe how the
 * story should flow (in the prompt, or in a `script.txt`, a `captions.csv`, a `.srt` subtitle file, a note beside each
 * picture, or folders that name chapters). This turns all of it into one ordinary scene: a `media` list with short ids
 * and a `sequence` of beats that points at each file. The scene is plain JSON the person can read and edit, and the same
 * thing an AI writes when it follows the instructions, so there is only one way a story is stored.
 *
 * Pure: names, sizes and small text files in, a scene out. No browser, no file bytes.
 */
import { LIMITS } from "./constants.ts";
import { captionFromName, parseSubtitles, parseTable, sectionTitle } from "./media-text.ts";
import { looksLikeScript, parseMediaScript } from "./media-script.ts";
import { guessMediaKind, naturalCompare, resolveMediaRef } from "./media-refs.ts";
import { requestedDepth } from "./depth-request.ts";
import { requestedLook } from "./restyle-words.ts";
import { CAPTION_POSITIONS, MEDIA_FITS, MEDIA_MOTIONS, MEDIA_RANGES, MEDIA_TRANSITIONS, SEQUENCE_DEFAULTS } from "./media-types.ts";
import type { MediaInfo, MediaInfoMap, MediaKind, DepthMove, RestyleName, SceneBeat, SceneMedia } from "./media-types.ts";
import { effectiveMedia, planSequence, withMusic } from "./sequence-plan.ts";
import { validateScene } from "./validate.ts";

export interface PackageFile {
  /** The file's name or its path inside the zip. */
  name: string;
  bytes?: number;
  /** The text of a small text file (.txt, .md, .csv, .tsv, .srt, .vtt). Read by the caller; the rest of the file is never needed here. */
  text?: string;
  /** What the browser found out about a picture, clip or sound (sizes and lengths). */
  info?: MediaInfo;
}

export interface ArrangeInput {
  files: readonly PackageFile[];
  /** What the person typed: it may describe the story ("Photo 1: ..., 4 seconds"), or be free words that are only kept for the AI Director. */
  prompt?: string;
  title?: string;
  /** A drawn look chosen from the menu, for all the photos and clips. It wins over one asked for in words. */
  look?: RestyleName;
  /** A 2.5D camera move chosen from the menu, for all the photos and clips. It wins over one asked for in words. */
  depth?: DepthMove;
}

export interface Arranged {
  scene: Record<string, unknown>;
  sceneText: string;
  /** Plain words about what was done. */
  notes: string[];
  /** Things the person can fix. */
  problems: string[];
  counts: Record<MediaKind, number>;
  /** Seconds the story takes. */
  seconds: number;
}

const TEXT_FILE = /\.(txt|md|csv|tsv|srt|vtt)$/i;
const SCRIPT_NAME = /^(script|story|storyboard|manifest|timeline|beats|plan|flow|description|directions?)\.(txt|md)$/i;
const CAPTIONS_NAME = /^(captions?|labels?|text)\.(txt|md)$/i;
const baseOf = (name: string): string => name.slice(name.lastIndexOf("/") + 1);
const stemOf = (name: string): string => baseOf(name).replace(/\.[^.]+$/, "");
const folderOf = (name: string): string => (name.includes("/") ? name.slice(0, name.lastIndexOf("/")) : "");
const clampNumber = (v: number, [lo, hi]: readonly [number, number]): number => Math.min(hi, Math.max(lo, v));

const kindOf = (f: PackageFile): MediaKind | undefined => f.info?.kind ?? guessMediaKind(f.name, f.info?.duration);

/**
 * True when `arrangePackage` reads this text file itself (subtitles, a table, a note beside a picture, a script, a list of
 * captions), so the screen does not need to copy its words into the text box as well.
 */
export function isArrangerTextFile(file: PackageFile, allNames: readonly string[]): boolean {
  if (!TEXT_FILE.test(file.name) || file.text === undefined) return false;
  if (/\.(srt|vtt|csv|tsv)$/i.test(file.name)) return true;
  const key = `${folderOf(file.name)}/${stemOf(file.name).toLowerCase()}`;
  if (allNames.some((n) => guessMediaKind(n) !== undefined && `${folderOf(n)}/${stemOf(n).toLowerCase()}` === key)) return true;
  return SCRIPT_NAME.test(baseOf(file.name)) || CAPTIONS_NAME.test(baseOf(file.name)) || looksLikeScript(file.text);
}

/** True when the names look like a package of media (and not a project with its own scene.json). */
export function looksLikeMediaPackage(names: readonly string[]): boolean {
  if (names.some((n) => /(^|\/)scene\.json$/i.test(n))) return false;
  return names.some((n) => guessMediaKind(n) !== undefined);
}

const ENUMS = { motion: MEDIA_MOTIONS, transition: MEDIA_TRANSITIONS, fit: MEDIA_FITS, captionPosition: CAPTION_POSITIONS } as const;

/**
 * Whether the words ask for file names to be written on the pictures ("use the file names as captions"). Otherwise a file's
 * name is never put on the picture: most are not meant to be read by anyone ("final edit v2", "my dance").
 */
export function wantsFileNames(text: string): boolean {
  return text
    .split(/[\r\n!?;]+|\.(?=\s|$)/)
    .some((s) => /\bfile[\s_-]?names?\b/i.test(s) && /\b(?:captions?|titles?|labels?|text|write|show|put)\b/i.test(s) && !/\b(?:no|not|don't|dont|never|without|remove|hide|stop)\b/i.test(s.replace(/’/g, "'")));
}

/** One row of a captions table, as a beat. */
function beatFromRow(row: Record<string, string>, problems: string[], line: number): SceneBeat {
  const beat: SceneBeat = {};
  if (row.file) beat.media = row.file;
  if (row.title) beat.title = row.title;
  if (row.caption) beat.caption = row.caption;
  if (row.say) beat.say = row.say;
  if (row.sound) beat.sound = row.sound;
  if (row.color && /^#[0-9a-f]{6}$/i.test(row.color)) beat.color = row.color;
  const num = (key: string, range: readonly [number, number]): number | undefined => {
    if (row[key] === undefined) return undefined;
    const n = Number(row[key].replace(/s(ec(onds?)?)?$/i, ""));
    if (!Number.isFinite(n)) {
      problems.push(`Row ${line}: "${row[key]}" is not a number for ${key}.`);
      return undefined;
    }
    return clampNumber(n, range);
  };
  const duration = num("duration", MEDIA_RANGES.duration);
  if (duration !== undefined) beat.duration = duration;
  const volume = num("volume", MEDIA_RANGES.volume);
  if (volume !== undefined) beat.volume = volume;
  for (const key of ["in", "out"] as const) {
    const v = row[key] === undefined ? undefined : Number(row[key].replace(/s$/i, ""));
    if (v !== undefined && Number.isFinite(v) && v >= 0) beat[key] = v;
  }
  for (const key of Object.keys(ENUMS) as (keyof typeof ENUMS)[]) {
    const raw = row[key === "captionPosition" ? "position" : key];
    if (raw === undefined) continue;
    const match = (ENUMS[key] as readonly string[]).find((o) => o.toLowerCase() === raw.toLowerCase().replace(/[\s_-]/g, ""));
    if (match) (beat as Record<string, unknown>)[key] = match;
    else problems.push(`Row ${line}: "${raw}" is not a ${key} Scene Studio knows (${(ENUMS[key] as readonly string[]).join(", ")}).`);
  }
  return beat;
}

export function arrangePackage(input: ArrangeInput): Arranged {
  const notes: string[] = [];
  const problems: string[] = [];
  const info: Map<string, MediaInfo> = new Map();
  const mediaFiles: PackageFile[] = [];
  const texts: PackageFile[] = [];
  for (const f of input.files) {
    const kind = kindOf(f);
    if (kind) {
      mediaFiles.push(f);
      if (f.info) info.set(f.name, { ...f.info, kind });
    } else if (TEXT_FILE.test(f.name) && f.text !== undefined) texts.push(f);
  }
  mediaFiles.sort((a, b) => naturalCompare(a.name, b.name));
  const names = mediaFiles.map((f) => f.name);
  const media: SceneMedia[] = effectiveMedia(undefined, names, info as MediaInfoMap);
  const counts: Record<MediaKind, number> = { image: 0, video: 0, music: 0, sound: 0, voice: 0 };
  for (const m of media) counts[m.kind]++;
  const visuals = media.filter((m) => m.kind === "image" || m.kind === "video").sort((a, b) => naturalCompare(a.file, b.file));

  // ---- the person's words: script files first, then the prompt (which wins where both say something)
  const scriptTexts: string[] = [];
  const captionLists: string[][] = [];
  const tables: ReturnType<typeof parseTable>[] = [];
  const subtitleCues: ReturnType<typeof parseSubtitles>[] = [];
  const sidecar = new Map<string, string>();
  const mediaStems = new Map<string, string>(); // folder/stem -> media file
  for (const m of media) mediaStems.set(`${folderOf(m.file)}/${stemOf(m.file).toLowerCase()}`, m.file);
  const leftOut: string[] = [];
  for (const t of texts) {
    const text = t.text ?? "";
    const base = baseOf(t.name);
    if (/\.(srt|vtt)$/i.test(t.name)) {
      const cues = parseSubtitles(text);
      if (cues.length > 0) subtitleCues.push(cues);
      continue;
    }
    if (/\.(csv|tsv)$/i.test(t.name)) {
      const table = parseTable(text);
      if (table.rows.length > 0) tables.push(table);
      continue;
    }
    const partner = mediaStems.get(`${folderOf(t.name)}/${stemOf(t.name).toLowerCase()}`);
    if (partner) {
      sidecar.set(partner, text.replace(/\s+/g, " ").trim().slice(0, 240));
      continue;
    }
    if (SCRIPT_NAME.test(base) || looksLikeScript(text)) scriptTexts.push(text);
    else if (CAPTIONS_NAME.test(base)) captionLists.push(text.split(/\r?\n/).map((l) => l.trim().replace(/^(?:[-*•]\s+|\d+\s*[.):\-]\s*)/, "")).filter((l) => l !== ""));
    else leftOut.push(base);
  }
  if (input.prompt && looksLikeScript(input.prompt)) scriptTexts.push(input.prompt);
  const script = parseMediaScript(scriptTexts.join("\n"));
  for (const message of script.problems) problems.push(message);
  // a look asked for in ordinary words ("make my photos pencil drawings") counts even when the rest is not a script
  const allWords = [...scriptTexts, input.prompt && !scriptTexts.includes(input.prompt) ? input.prompt : ""].join("\n");
  const asked = requestedLook(allWords);
  const askedDepth = requestedDepth(allWords);
  const fileNames = wantsFileNames(allWords);
  const unused = script.ignored.filter((l) => !requestedLook(l).look && !requestedLook(l).notYet && !requestedDepth(l) && !wantsFileNames(l));
  if (unused.length > 0) notes.push(`These lines of your description were not used as instructions: ${unused.slice(0, 3).map((l) => `"${l}"`).join(", ")}${unused.length > 3 ? ` and ${unused.length - 3} more` : ""}.`);
  if (leftOut.length > 0) notes.push(`${leftOut.slice(0, 3).join(", ")} ${leftOut.length === 1 ? "was" : "were"} not used (a text file with no matching picture and no instructions in it).`);

  // ---- the beats
  let beats: SceneBeat[] = [];
  const used = new Set<string>();
  const markUsed = (ref: string | undefined): void => {
    if (!ref) return;
    const r = resolveMediaRef(ref, media);
    if (r.ok) used.add(r.media.file);
  };
  if (script.beats.length > 0) {
    beats = script.beats.map((b) => ({ ...b }));
    for (const b of beats) {
      markUsed(b.media);
      if (b.media) {
        const r = resolveMediaRef(b.media, media);
        if (!r.ok) problems.push(`"${b.media}": ${r.reason}${r.suggestions.length ? ` Did you mean ${r.suggestions.join(", ")}?` : ""}`);
      }
    }
    const rest = visuals.filter((m) => !used.has(m.file));
    if (rest.length > 0 && !script.onlyMentioned) {
      for (const m of rest) beats.push({ media: m.id });
      notes.push(`${rest.length} ${rest.length === 1 ? "file was" : "files were"} not described, so ${rest.length === 1 ? "it follows" : "they follow"} at the end. Say "only these" to leave ${rest.length === 1 ? "it" : "them"} out.`);
    } else if (rest.length > 0) notes.push(`${rest.length} ${rest.length === 1 ? "file was" : "files were"} left out because you asked for only the ones you described.`);
  } else if (tables.length > 0 && tables[0].rows.some((r) => r.file || r.caption || r.title || r.say)) {
    const table = tables[0];
    const byRef = table.rows.some((r) => r.file);
    table.rows.forEach((row, i) => {
      const beat = beatFromRow(row, problems, i + 2);
      if (!byRef) beat.media = visuals[i]?.id;
      if (beat.media === undefined && beat.title === undefined && beat.caption === undefined) return;
      markUsed(beat.media);
      if (beat.media) {
        const r = resolveMediaRef(beat.media, media);
        if (!r.ok) problems.push(`Row ${i + 2}: "${beat.media}": ${r.reason}`);
        else beat.media = r.media.id;
      }
      beats.push(beat);
    });
    const rest = visuals.filter((m) => !used.has(m.file));
    for (const m of rest) beats.push({ media: m.id });
    if (rest.length > 0) notes.push(`${rest.length} ${rest.length === 1 ? "file is" : "files are"} not in your table, so ${rest.length === 1 ? "it follows" : "they follow"} at the end.`);
  } else {
    const list = captionLists[0];
    const cues = subtitleCues.find((c) => c.length === visuals.length);
    if (subtitleCues.length > 0 && !cues) notes.push(`A subtitle file has ${subtitleCues[0].length} lines but there are ${visuals.length} pictures, so its lines were not matched to them.`);
    const folders = new Set(visuals.map((m) => folderOf(m.file)));
    const sections = folders.size > 1;
    let lastFolder: string | undefined;
    visuals.forEach((m, i) => {
      if (sections && folderOf(m.file) !== lastFolder) {
        lastFolder = folderOf(m.file);
        if (lastFolder !== "") beats.push({ title: sectionTitle(lastFolder), duration: 2.5 });
      }
      const beat: SceneBeat = { media: m.id };
      const caption = list?.[i] ?? cues?.[i]?.text ?? sidecar.get(m.file) ?? (fileNames ? captionFromName(m.file) : undefined);
      if (caption) beat.caption = caption;
      if (cues?.[i]) beat.duration = clampNumber(cues[i].end - cues[i].start, MEDIA_RANGES.duration);
      beats.push(beat);
    });
    if (sections) notes.push(`Folders became chapters: ${[...folders].filter((f) => f !== "").slice(0, 4).map(sectionTitle).join(", ")}${folders.size > 5 ? "..." : ""}.`);
    if (list && list.length !== visuals.length) notes.push(`The captions file has ${list.length} lines for ${visuals.length} pictures: ${list.length < visuals.length ? "the last pictures have no caption" : "the extra lines were not used"}.`);
  }
  if (input.title && !beats.some((b) => b.title !== undefined && b.media === undefined && beats.indexOf(b) === 0)) beats.unshift({ title: input.title, duration: 3 });

  // ---- recorded voices: one for each picture, or one voice-over for the whole story
  const voices = media.filter((m) => m.kind === "voice");
  const pictureBeats = beats.filter((b) => b.media !== undefined && resolveMediaRef(b.media, media).ok && (resolveMediaRef(b.media, media) as { ok: true; media: SceneMedia }).media.kind === "image");
  let photoSeconds: number | undefined = script.sequence.photoSeconds;
  if (voices.length > 1 && voices.length === pictureBeats.length) {
    pictureBeats.forEach((b, i) => {
      if (b.sound === undefined) b.sound = voices[i].id;
    });
    notes.push(`${voices.length} voice recordings were matched to the ${voices.length} pictures in order.`);
  } else if (voices.length >= 1 && beats.length > 0) {
    const first = beats.find((b) => b.sound === undefined);
    if (first && !beats.some((b) => b.sound !== undefined)) first.sound = voices[0].id;
    const seconds = info.get(voices[0].file)?.duration;
    if (voices.length === 1 && seconds && pictureBeats.length > 0 && photoSeconds === undefined) {
      photoSeconds = clampNumber(seconds / pictureBeats.length, MEDIA_RANGES.photoSeconds);
      notes.push(`The voice recording (${Math.round(seconds)} s) plays from the start and the pictures are spread over it.`);
    }
  }

  // ---- music, sequence settings, frame size
  const music = script.noMusic ? undefined : script.sequence.music ?? media.find((m) => m.kind === "music")?.id;
  const sequence: Record<string, unknown> = { beats };
  if (music) sequence.music = music;
  for (const [key, value] of Object.entries(script.sequence)) {
    if (key === "music" || key === "captions" || value === undefined) continue;
    sequence[key] = value;
  }
  if (photoSeconds !== undefined) sequence.photoSeconds = clampNumber(photoSeconds, MEDIA_RANGES.photoSeconds);
  const look = input.look ?? (sequence.restyle ? undefined : asked.look);
  if (look) {
    sequence.restyle = { style: look };
    notes.push(look === "none" ? "Your photos and clips are shown as they are." : `Drawn look: ${look}, for your photos and clips. You can change it in the + menu.`);
  }
  const depth = input.depth ?? (sequence.depth ? undefined : askedDepth);
  if (depth && depth !== "none") sequence.depth = { move: depth };
  const moved = [sequence, ...beats].some((b) => {
    const d = (b as { depth?: { move?: string } }).depth;
    return d !== undefined && d.move !== "none";
  });
  if (moved) notes.push("2.5D camera: it moves through your photos and clips. The first video that uses it downloads about 30 MB (the depth model and what runs it). You can change it in the + menu.");
  // said out loud rather than quietly swapped for something else
  if (asked.notYet && !look) problems.push(`${asked.notYet} is not possible for photos and clips yet, so no look was added. The drawn looks in the + menu are anime, cartoon, comic, 2D flat colour, watercolour, oil painting, pop art, pixel art, neon, chalkboard, pencil, ink and 1D line art.`);
  if (script.sequence.captions && Object.keys(script.sequence.captions).length > 0) sequence.captions = script.sequence.captions;
  if (script.noCaptions) {
    for (const b of beats) delete b.caption;
    notes.push("Captions are off, as you asked.");
  }
  if (media.some((m) => m.kind === "sound")) notes.push(`${counts.sound} sound ${counts.sound === 1 ? "file is" : "files are"} ready to use: write "sound 1" in a beat to play it there.`);

  let frame = script.frame;
  if (!frame) {
    let portrait = 0;
    let landscape = 0;
    let square = 0;
    for (const m of visuals) {
      const i = info.get(m.file);
      if (!i?.width || !i.height) continue;
      if (i.height > i.width * 1.1) portrait++;
      else if (i.width > i.height * 1.1) landscape++;
      else square++;
    }
    frame = portrait > landscape && portrait >= square ? { width: 720, height: 1280 } : square > landscape && square > portrait ? { width: 720, height: 720 } : { width: 1280, height: 720 };
    if (portrait + landscape + square > 0) notes.push(`Picture shape: ${frame.width > frame.height ? "landscape" : frame.width < frame.height ? "vertical" : "square"} (${frame.width} x ${frame.height}), matching most of your pictures.`);
  }

  // ---- put it together, and work the length out from the real plan
  const settings = { width: frame.width, height: frame.height, fps: 30, duration: 1, background: "#000000" };
  const scene: Record<string, unknown> = {
    version: "1.1",
    settings,
    media: media.map((m) => ({ id: m.id, file: m.file, kind: m.kind })),
    sequence,
  };
  if (script.noCaptions) scene.captions = { enabled: false };
  const lengthOf = (): number => {
    const checked = validateScene(JSON.parse(JSON.stringify(scene)));
    if (!checked.ok || !checked.scene?.sequence) {
      if (!checked.ok) for (const i of checked.issues.filter((x) => x.severity === "error").slice(0, 3)) problems.push(`${i.message} ${i.fix}`);
      return 0;
    }
    const plan = withMusic(planSequence({ sequence: checked.scene.sequence, media: checked.scene.media, sceneDuration: 1, files: names, info: info as MediaInfoMap, frame: { width: frame.width, height: frame.height }, voices: checked.scene.voices }), checked.scene.sequence);
    return plan.duration;
  };
  let seconds = lengthOf();
  if (seconds > LIMITS.maxDurationSeconds && sequence.photoSeconds === undefined) {
    const fitted = clampNumber(SEQUENCE_DEFAULTS.photoSeconds * (LIMITS.maxDurationSeconds / seconds) * 0.97, MEDIA_RANGES.photoSeconds);
    sequence.photoSeconds = Math.round(fitted * 100) / 100;
    notes.push(`Each picture was shortened to ${sequence.photoSeconds} seconds so the story fits in ${LIMITS.maxDurationSeconds} seconds.`);
    seconds = lengthOf();
  }
  if (seconds > LIMITS.maxDurationSeconds) problems.push(`The story takes ${Math.round(seconds)} seconds and one scene can be ${LIMITS.maxDurationSeconds} seconds at most, so the end is cut off. Split the files into parts, or shorten the times.`);
  settings.duration = Math.max(1, Math.min(LIMITS.maxDurationSeconds, Math.ceil(seconds * 10) / 10));
  if (beats.length > LIMITS.maxBeats) problems.push(`There are ${beats.length} beats and a scene can have ${LIMITS.maxBeats} at most.`);

  const pictures = counts.image;
  const parts = [pictures > 0 ? `${pictures} ${pictures === 1 ? "picture" : "pictures"}` : "", counts.video > 0 ? `${counts.video} ${counts.video === 1 ? "clip" : "clips"}` : "", counts.music > 0 ? `${counts.music} music` : "", counts.voice > 0 ? `${counts.voice} ${counts.voice === 1 ? "voice recording" : "voice recordings"}` : ""].filter((p) => p !== "");
  notes.unshift(`Arranged ${parts.join(", ") || "your files"} in file-name order (IMG_2 before IMG_10)${script.beats.length > 0 ? ", following your description" : ""}. About ${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")} long.`);
  return { scene, sceneText: JSON.stringify(scene, null, 2), notes, problems, counts, seconds };
}
