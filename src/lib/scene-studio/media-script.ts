/**
 * Reads a person's description of how a media sequence should flow, written the way people write it:
 *
 *   Photo 1: "First day at school", 4 seconds, zoom in
 *   Photo 2 - caption: My best friend Tunde; slide from the left
 *   Photos 3 to 5, 2 seconds each
 *   Video 1 from 3s to 9s, muted
 *   Title: Class of 2014
 *   Video 2 as a pencil drawing        (or "Style: cartoon" for every photo and video)
 *   Music 1 quiet
 *   Captions at the top, big. Vertical.
 *
 * It does not need to be exact: clauses can come in any order, in any of the usual words, and a line it does not
 * understand is reported, never fatal. The result is the same `beats` and `sequence` settings the JSON uses, so
 * "typed it" and "wrote JSON" end up in one place. Plain data in, plain data out.
 */
import { depthClause, wholeStoryDepth } from "./depth-words.ts";
import { RESTYLE_ALIASES, RESTYLE_NAMES } from "./media-types.ts";
import type { CaptionPosition, MediaFit, MediaMotion, MediaTransition, RestyleName, SceneBeat, SceneSequence } from "./media-types.ts";

export interface ScriptResult {
  beats: SceneBeat[];
  /** Settings the text asked for: only the ones it mentioned. */
  sequence: Partial<Omit<SceneSequence, "beats" | "captions">> & { captions?: Partial<SceneSequence["captions"]> };
  /** A picture size the text asked for (vertical, widescreen, square). */
  frame?: { width: number; height: number };
  noCaptions: boolean;
  noMusic: boolean;
  /** The text said to use only the files it names. */
  onlyMentioned: boolean;
  /** Lines it could not use (at most the first few are worth showing). */
  ignored: string[];
  /** Things that are wrong in a way the person can fix. */
  problems: string[];
}

const WORD_NUMBERS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8,
  ninth: 9, tenth: 10, eleventh: 11, twelfth: 12,
};
const NUM = `\\d+|last|final|${Object.keys(WORD_NUMBERS).join("|")}`;
const placeOf = (token: string | undefined): number | undefined => {
  if (token === undefined) return undefined;
  const t = token.toLowerCase();
  if (t === "last" || t === "final") return -1;
  return /^\d+$/.test(t) ? Number(t) : WORD_NUMBERS[t];
};

const KINDS = {
  image: "photos?|pictures?|pics?|images?|img|screenshots?|shots?|slides?",
  video: "videos?|clips?|movies?",
  music: "music|songs?|tracks?|bgm|soundtrack",
  sound: "sounds?|sfx|audio|effects?",
  voice: "voices?|recordings?|voice-?overs?|narrations?",
  title: "title|intro|opening|chapter|section|heading|ending|outro|end|credits?",
};

const COLOURS: Record<string, string> = {
  white: "#ffffff", yellow: "#ffd60a", black: "#000000", red: "#ff453a", orange: "#ff9f0a", green: "#30d158", blue: "#0a84ff", pink: "#ff6ec7", purple: "#bf5af2", cyan: "#64d2ff", gold: "#ffd700",
};
const colourOf = (word: string): string | undefined => COLOURS[word.toLowerCase()];

const FOCUS_WORDS: Record<string, [number, number]> = {
  left: [0.25, 0.42], right: [0.75, 0.42], top: [0.5, 0.2], bottom: [0.5, 0.7], center: [0.5, 0.5], centre: [0.5, 0.5], middle: [0.5, 0.5],
  "top left": [0.25, 0.2], "top right": [0.75, 0.2], "bottom left": [0.25, 0.7], "bottom right": [0.75, 0.7],
};

const seconds = (token: string): number | undefined => {
  const clock = token.match(/^(\d+):(\d{1,2})(?:\.(\d+))?$/);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]) + (clock[3] ? Number(`0.${clock[3]}`) : 0);
  const n = Number(token.replace(/s(ec(ond)?s?)?$/i, ""));
  return Number.isFinite(n) ? n : undefined;
};

type Patch = Partial<SceneBeat>;

/** A drawn look by name ("sketch" is pencil), or undefined: the caller only asks when the words say it is a look. */
const restyleWord = (word: string): RestyleName | undefined => {
  const w = word.trim().toLowerCase().replace(/[\s-]+/g, " ");
  if ((RESTYLE_NAMES as readonly string[]).includes(w)) return w as RestyleName;
  return Object.prototype.hasOwnProperty.call(RESTYLE_ALIASES, w) ? RESTYLE_ALIASES[w] : undefined;
};

/**
 * "style: pencil", "drawn as a cartoon", "as a sketch", "pencil style", "comic look". The words must clearly name a look
 * ("style", "as a ...", or a look word such as "drawing"), so a caption that merely says "line" or "ink" stays a caption.
 */
function lookClause(low: string): RestyleName | undefined {
  const m =
    low.match(/^(?:restyle|style|look|drawn\s+(?:as|in)|draw(?:\s+(?:it|them))?\s+(?:as|in))\s*[:=\-]?\s*(?:an?\s+)?(.+?)(?:\s+(?:style|look|drawing|sketch|art|effect|filter)s?)?$/) ??
    low.match(/^(?:(?:as|in)\s+(?:an?\s+)?)?(cartoon|toon|flat|pencil|ink|comic|line[\s-]art)\s+(?:style|look|drawing|sketch|art|effect|filter)s?$/) ??
    low.match(/^as\s+(?:an?\s+)?(cartoon|sketch|comic)(?:e?s)?$/);
  return m ? restyleWord(m[1]) : undefined;
}

/** One comma-separated piece of a beat line, when it says something other than words to show. */
function clausePatch(raw: string): Patch | null {
  const c = raw.trim().replace(/^(?:and|with|then|also|plus)\s+/i, "").replace(/[.!]+$/, "");
  const low = c.toLowerCase();
  let m: RegExpMatchArray | null;

  if ((m = low.match(/^(?:for\s+|lasting\s+|stays?\s+(?:for\s+)?|show(?:n)?\s+(?:for\s+)?|hold\s+(?:for\s+)?)?(\d+(?:\.\d+)?)\s*(?:s|secs?|seconds?)(?:\s+each)?$/))) return { duration: Number(m[1]) };
  if ((m = low.match(/^from\s+([\d:.]+)\s*(?:s|secs?|seconds?)?\s*(?:to|until|till|-|–)\s*([\d:.]+)\s*(?:s|secs?|seconds?)?$/))) {
    const a = seconds(m[1]);
    const b = seconds(m[2]);
    return a !== undefined && b !== undefined ? { in: a, out: b } : null;
  }
  if ((m = low.match(/^(?:starting\s+)?(?:from|at|start(?:ing)?\s+at)\s+([\d:.]+)\s*(?:s|secs?|seconds?)$/))) {
    const a = seconds(m[1]);
    return a !== undefined ? { in: a } : null;
  }
  if ((m = low.match(/^(?:(?:a\s+)?(?:slow|gentle|slight|soft|fast)\s+)?(?:a\s+)?(zoom(?:ing)?\s*in|zoom(?:ing)?\s*out|pan(?:ning)?\s*(?:to\s+the\s+|to\s+)?(left|right|up|down)|no\s+(?:motion|zoom|movement|move)|still|static|ken\s*burns)(?:\s+(?:effect|motion))?$/))) {
    const word = m[1].replace(/\s+/g, "");
    let motion: MediaMotion;
    if (word.startsWith("zoomin") || word.startsWith("zoomingin")) motion = "zoomIn";
    else if (word.startsWith("zoomout") || word.startsWith("zoomingout")) motion = "zoomOut";
    else if (m[2]) motion = ({ left: "panLeft", right: "panRight", up: "panUp", down: "panDown" } as const)[m[2] as "left"];
    else if (word.startsWith("kenburns")) motion = "auto";
    else motion = "none";
    return { motion };
  }
  if ((m = low.match(/^(?:a\s+)?slide(?:\s+in)?(?:\s+(from))?(?:\s+the)?\s+(left|right|top|bottom|up|down)$/))) {
    const origin = m[1] !== undefined;
    const dir = m[2];
    const transition: MediaTransition = origin
      ? ({ left: "slideRight", right: "slideLeft", top: "slideDown", bottom: "slideUp", up: "slideDown", down: "slideUp" } as const)[dir as "left"]
      : ({ left: "slideLeft", right: "slideRight", up: "slideUp", down: "slideDown", top: "slideUp", bottom: "slideDown" } as const)[dir as "left"];
    return { transition };
  }
  if ((m = low.match(/^(?:a\s+)?(cross\s*fade|fade|dissolve|hard\s+cut|cut|dip(?:\s+to\s+(?:black|white))?|zoom\s+transition)(?:\s+(?:in|transition))?$/))) {
    const word = m[1].replace(/\s+/g, " ");
    const transition: MediaTransition = /fade|dissolve/.test(word) ? "fade" : /cut/.test(word) ? "cut" : word.startsWith("dip") ? "dip" : "zoom";
    return { transition };
  }
  if ((m = low.match(/^(fill(?:\s+the\s+(?:screen|frame))?|cover|crop|fit|whole(?:\s+(?:picture|photo|image))?|full\s+(?:picture|photo|image)|contain|blur(?:red)?(?:\s+(?:background|edges|bars))?)$/))) {
    const word = m[1];
    const fit: MediaFit = /^(fill|cover|crop)/.test(word) ? "cover" : /^blur/.test(word) ? "blur" : "contain";
    return { fit };
  }
  if ((m = low.match(/^(?:focus(?:ed)?|face|keep|centre|center)(?:\s+(?:on|at|the))*\s*\(?\s*(\d+(?:\.\d+)?)\s*(%?)\s*[, ]\s*(\d+(?:\.\d+)?)\s*(%?)\s*\)?$/))) {
    const x = Number(m[1]) / (m[2] === "%" || Number(m[1]) > 1 ? 100 : 1);
    const y = Number(m[3]) / (m[4] === "%" || Number(m[3]) > 1 ? 100 : 1);
    return { focus: [Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))] };
  }
  if ((m = low.match(/^(?:focus(?:ed)?|face|keep(?:\s+the\s+face)?)(?:\s+(?:on|at|in|the))*\s+(top\s+left|top\s+right|bottom\s+left|bottom\s+right|left|right|top|bottom|centre|center|middle)$/))) {
    return { focus: FOCUS_WORDS[m[1].replace(/\s+/g, " ")] };
  }
  if ((m = low.match(/^(?:caption(?:s)?\s+)?(?:at|on|in)\s+(?:the\s+)?(top|bottom|centre|center|middle)$/))) {
    return { captionPosition: ((m[1] === "centre" || m[1] === "middle" ? "center" : m[1]) as CaptionPosition) };
  }
  const look = lookClause(low);
  if (look) return { restyle: { style: look } };
  const move = depthClause(low);
  if (move) return { depth: { move } };
  if (/^(?:mute|muted|no\s+sound|silent|without\s+sound|sound\s+off)$/.test(low)) return { volume: 0 };
  if ((m = low.match(/^(?:(quiet|soft|low)|(loud|full))(?:\s+(?:sound|volume))?$/))) return { volume: m[1] ? 0.5 : 1 };
  if ((m = low.match(new RegExp(`^(?:play\\s+)?(${KINDS.sound}|${KINDS.voice})\\s*(?:no\\.?\\s*|number\\s*|#\\s*)?(${NUM})?$`)))) return { sound: `${m[1].replace(/s$/, "")}${m[2] ? ` ${m[2]}` : ""}` };
  return null;
}

/** Split on commas and semicolons that are not inside a quotation (quotes were replaced by placeholders before this). */
const clausesOf = (text: string): string[] => text.split(/[;,|]|\s+[–—]\s+|\s+-\s+(?=\D)/).map((p) => p.trim()).filter((p) => p !== "");

const QUOTE = /"([^"]*)"|“([^”]*)”|‘([^’]*)’/g;
const PLACE = (i: number) => `\u0001${i}\u0001`;

/** The beat described by the text after the file reference. */
function readBeatRest(rest: string, problems: string[], lineNo: number): Patch {
  const quotes: string[] = [];
  const withHoles = rest.replace(QUOTE, (_all, a: string | undefined, b: string | undefined, c: string | undefined) => {
    quotes.push((a ?? b ?? c ?? "").trim());
    return PLACE(quotes.length - 1);
  });
  const restore = (s: string): string => {
    const text = s.replace(/\u0001(\d+)\u0001/g, (_m, i: string) => quotes[Number(i)] ?? "").trim();
    return /^'[^']+'$/.test(text) ? text.slice(1, -1).trim() : text; // 'Me and Ada' (single quotes are only removed around the whole text, so don't stays don't)
  };
  const patch: Patch = {};
  const text: string[] = [];
  const stripLead = (s: string) => s.replace(/^[\s:=\-–—]+/, "");
  for (const piece of clausesOf(stripLead(withHoles))) {
    let m: RegExpMatchArray | null;
    if ((m = piece.match(/^(?:say|says|saying|narrate|narrates|narration|voice-?over|voice\s+over|speak|speaks|read|reads)\s*[:=\-]?\s*(.+)$/i)) && !/^\d+$/.test(m[1])) {
      patch.say = restore(m[1]);
      continue;
    }
    if ((m = piece.match(/^(?:caption|captions|text|words|label|subtitle)\s*[:=\-]\s*(.+)$/i)) || (m = piece.match(/^caption\s+(.+)$/i))) {
      patch.caption = restore(m[1]);
      continue;
    }
    if ((m = piece.match(/^title\s*[:=\-]\s*(.+)$/i))) {
      patch.title = restore(m[1]);
      continue;
    }
    if (piece.startsWith("\u0001") && /^\u0001\d+\u0001$/.test(piece)) {
      text.push(restore(piece));
      continue;
    }
    const clause = clausePatch(restore(piece));
    if (clause) Object.assign(patch, clause);
    else text.push(restore(piece));
  }
  if (text.length > 0 && patch.caption === undefined) patch.caption = text.join(", ");
  else if (text.length > 0) problems.push(`Line ${lineNo}: "${text.join(", ").slice(0, 40)}" was not used (it already has a caption).`);
  return patch;
}

const SIZE_WORDS = /\b(?:big|large|huge|bigger|larger)\b/i;

export function parseMediaScript(text: string): ScriptResult {
  const out: ScriptResult = { beats: [], sequence: {}, noCaptions: false, noMusic: false, onlyMentioned: false, ignored: [], problems: [] };
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let nextImage = 1;
  let nextVideo = 1;
  const ref = (kind: "photo" | "video", token: string | undefined): string => {
    const place = placeOf(token);
    if (kind === "photo") {
      const n = place ?? nextImage;
      if (place === undefined || place > 0) nextImage = n + 1;
      return place === -1 ? "last photo" : `photo ${n}`;
    }
    const n = place ?? nextVideo;
    if (place === undefined || place > 0) nextVideo = n + 1;
    return place === -1 ? "last video" : `video ${n}`;
  };
  const imageStart = new RegExp(`^(?:[-*•]\\s*)?(?:the\\s+)?(${KINDS.image})\\s*(?:no\\.?\\s*|number\\s*|#\\s*)?(?:(${NUM})(?:\\s*(?:-|–|to|through|until)\\s*(${NUM}))?)?(?![\\p{L}])\\s*(.*)$`, "iu");
  const videoStart = new RegExp(`^(?:[-*•]\\s*)?(?:the\\s+)?(${KINDS.video})\\s*(?:no\\.?\\s*|number\\s*|#\\s*)?(?:(${NUM}))?(?![\\p{L}])\\s*(.*)$`, "iu");
  const musicStart = new RegExp(`^(?:[-*•]\\s*)?(?:background\\s+)?(${KINDS.music})\\s*(?:no\\.?\\s*|number\\s*|#\\s*)?(?:(${NUM}))?(?![\\p{L}])\\s*(.*)$`, "iu");
  const soundStart = new RegExp(`^(?:[-*•]\\s*)?(${KINDS.sound}|${KINDS.voice})\\s*(?:no\\.?\\s*|number\\s*|#\\s*)?(?:(${NUM}))?(?![\\p{L}])\\s*(.*)$`, "iu");
  const titleStart = new RegExp(`^(?:[-*•]\\s*)?(${KINDS.title})\\s*(?:no\\.?\\s*|number\\s*|#\\s*)?(?:\\d+)?\\s*[:=\\-–—]\\s*(.+)$`, "iu");

  lines.forEach((original, index) => {
    const lineNo = index + 1;
    const line = original.trim().replace(/^#+\s*/, "");
    if (line === "" || /^(?:\/\/|--+$|===+$)/.test(line)) return;
    const low = line.toLowerCase();
    let m: RegExpMatchArray | null;

    // ---- title cards: "Title: Class of 2014", "Ending: Thank you"
    if ((m = line.match(titleStart))) {
      out.beats.push({ title: readBeatRest(`"${m[2].replace(/"/g, "'")}"`, out.problems, lineNo).caption });
      return;
    }

    // ---- settings that are not a beat
    if (/^(?:no|without|skip)\s+(?:the\s+)?music\b|^music\s+(?:off|none)\b/.test(low)) {
      out.noMusic = true;
      return;
    }
    if (/^(?:no|without|skip|hide|turn\s+off)\s+(?:the\s+)?captions?\b|^captions?\s+(?:off|none)\b/.test(low)) {
      out.noCaptions = true;
      return;
    }
    if (/\b(?:only|just)\s+(?:use\s+)?(?:the\s+|these\s+)?(?:photos?|pictures?|files?|ones?|these|mentioned|listed|those)\b|\bnothing\s+else\b|\bleave\s+(?:the\s+)?(?:rest|others?)\s+out\b/.test(low) && low.split(/\s+/).length <= 8) {
      out.onlyMentioned = true;
      return;
    }
    // "Style: pencil", "All photos as cartoons", "Make everything a comic": one look for every picture and clip
    if ((m = low.match(/^(?:(?:make|draw|turn)\s+)?(?:(?:them\s+)?(?:all|every|each|everything)|them)\s*(?:(?:of\s+)?(?:the\s+)?(?:photos?|pictures?|videos?|clips?|files?)(?:\s+and\s+(?:videos?|clips?))?)?\s*(?:into|as|in|:)?\s+(?:an?\s+)?(cartoon|toon|flat|pencil|ink|comic|line[\s-]art|sketch)(?:e?s)?(?:\s+(?:style|look|drawing|sketch|art|effect|filter)s?)?[.!]?$/))) {
      const style = restyleWord(m[1]);
      if (style) {
        out.sequence.restyle = { style };
        return;
      }
    }
    if (/^(?:restyle|style|look|drawn\s+(?:as|in))\b/.test(low)) {
      const style = lookClause(low.replace(/[.!]+$/, ""));
      if (style) {
        out.sequence.restyle = { style };
        return;
      }
    }
    // "2.5D", "Depth: orbit", "All photos in 2.5d": the camera move for every picture and clip
    const move = wholeStoryDepth(low);
    if (move) {
      out.sequence.depth = { move };
      return;
    }
    if ((m = low.match(/^(?:each|every|all)\s+(?:of\s+the\s+)?(?:photos?|pictures?|slides?|images?|screenshots?)s?\s*(?:for|lasts?|stays?|is|takes?)?\s*(\d+(?:\.\d+)?)\s*(?:s|secs?|seconds?)/)) || (m = low.match(/^(\d+(?:\.\d+)?)\s*(?:s|secs?|seconds?)\s*(?:per|for\s+each|each|a)\s+(?:photo|picture|slide|image|screenshot)/))) {
      out.sequence.photoSeconds = Number(m[1]);
      return;
    }
    if (low.split(/\s+/).length <= 8 && !imageStart.test(line) && !videoStart.test(line)) {
      if (/\b(?:vertical|portrait|9\s*:\s*16|tiktok|reels?|shorts)\b/.test(low)) {
        out.frame = /\b(?:1080|hd|full\s*hd)\b/.test(low) ? { width: 1080, height: 1920 } : { width: 720, height: 1280 };
        return;
      }
      if (/\b(?:landscape|horizontal|widescreen|16\s*:\s*9|youtube)\b/.test(low)) {
        out.frame = /\b(?:1080|hd|full\s*hd)\b/.test(low) ? { width: 1920, height: 1080 } : { width: 1280, height: 720 };
        return;
      }
      if (/\b(?:square|1\s*:\s*1)\b/.test(low)) {
        out.frame = { width: 720, height: 720 };
        return;
      }
    }
    if (/^captions?\b/.test(low) && !/^captions?\s*[:=]/.test(low)) {
      const caps = (out.sequence.captions ??= {});
      let used = false;
      const at = low.match(/\b(?:at|on|in)\s+(?:the\s+)?(top|bottom|centre|center|middle)\b/);
      if (at) {
        caps.position = at[1] === "centre" || at[1] === "middle" ? "center" : (at[1] as CaptionPosition);
        used = true;
      }
      if (SIZE_WORDS.test(low)) {
        caps.size = 0.075;
        used = true;
      } else if (/\b(?:small|smaller|tiny)\b/.test(low)) {
        caps.size = 0.04;
        used = true;
      }
      for (const word of low.split(/[^a-z]+/)) {
        const colour = colourOf(word);
        if (colour) {
          caps.color = colour;
          used = true;
          break;
        }
      }
      if (/\b(?:no|without)\s+(?:a\s+)?(?:box|band|background)\b/.test(low)) {
        caps.box = false;
        used = true;
      }
      if (used) return;
    }
    if ((m = low.match(/^(?:transitions?|between\s+(?:photos|pictures|slides)|switch(?:ing)?)\s*[:=\-]?\s*(.+)$/)) || /^(?:cross\s*fade|fade|dissolve|hard\s+cuts?|cuts?)\s+between\b/.test(low)) {
      const patch = clausePatch(m ? m[1] : low.replace(/\s+between.*$/, "").replace(/s$/, ""));
      if (patch?.transition) {
        out.sequence.transition = patch.transition;
        return;
      }
    }
    if (/^(?:no|without)\s+(?:motion|zoom|movement)\b|^(?:still|static)\s+(?:photos?|pictures?|images?)\b|^photos?\s+(?:stay|are|stand)\s+(?:still|static)\b/.test(low)) {
      out.sequence.motion = "none";
      return;
    }
    if (/^(?:ken\s*burns|slow\s+zoom|zoom\s+slowly|gentle\s+(?:zoom|motion|movement)|move\s+the\s+photos)/.test(low)) {
      out.sequence.motion = "auto";
      return;
    }

    // ---- music
    if ((m = line.match(musicStart)) && !/[:=]\s*["“]/.test(line)) {
      out.sequence.music = `music${m[2] ? ` ${m[2]}` : ""}`;
      const rest = m[3].toLowerCase();
      if (/\b(?:quiet|soft|low|background|gentle|faint)\b/.test(rest)) out.sequence.musicVolume = 0.2;
      else if (/\b(?:loud|high|full|strong|bold)\b/.test(rest)) out.sequence.musicVolume = 0.7;
      else if (/\bmedium\b/.test(rest)) out.sequence.musicVolume = 0.35;
      if (/\b(?:no|don'?t|do\s+not|without)\s+(?:duck|ducking|lower|dip)|\bkeep\s+(?:it\s+)?steady\b/.test(rest)) out.sequence.duck = false;
      return;
    }

    // ---- a clip
    if ((m = line.match(videoStart))) {
      const patch = readBeatRest(m[3], out.problems, lineNo);
      out.beats.push({ media: ref("video", m[2]), ...patch });
      return;
    }

    // ---- a picture, or a run of them
    if ((m = line.match(imageStart))) {
      const patch = readBeatRest(m[4], out.problems, lineNo);
      const first = placeOf(m[2]);
      const last = placeOf(m[3]);
      if (first !== undefined && first > 0 && last !== undefined && last > first) {
        if (last - first > 499) out.problems.push(`Line ${lineNo}: "${m[1]} ${m[2]} to ${m[3]}" is too long a run; the first 500 are used.`);
        for (let n = first; n <= Math.min(last, first + 499); n++) {
          const beat: SceneBeat = { media: ref("photo", String(n)), ...patch };
          if (n !== first) delete beat.say;
          out.beats.push(beat);
        }
      } else out.beats.push({ media: ref("photo", m[2]), ...patch });
      return;
    }

    // ---- a sound or voice with no picture of its own: it starts with the beat before it
    if ((m = line.match(soundStart))) {
      const previous = out.beats[out.beats.length - 1];
      const kind = m[1].toLowerCase().replace(/s$/, "");
      const word = new RegExp(`^(?:${KINDS.voice})$`, "i").test(m[1]) ? "voice" : kind;
      if (previous && previous.sound === undefined) {
        previous.sound = `${word}${m[2] ? ` ${m[2]}` : ""}`;
        const patch = readBeatRest(m[3], out.problems, lineNo);
        if (patch.volume !== undefined) previous.soundVolume = patch.volume;
      } else out.problems.push(`Line ${lineNo}: "${line.slice(0, 40)}" has no picture to go with. Put it on the same line as the photo it belongs to.`);
      return;
    }

    // ---- "Caption: ..." or "Say: ..." after a photo line: belongs to that photo
    const previous = out.beats[out.beats.length - 1];
    if (previous && (m = line.match(/^(caption|text|say|narration|narrate)\s*[:=\-]\s*(.+)$/i))) {
      const patch = readBeatRest(`${m[1]}: ${m[2]}`, out.problems, lineNo);
      Object.assign(previous, patch);
      return;
    }
    if (previous && /^(?:\d+(?:\.\d+)?\s*(?:s|secs?|seconds?)|zoom|pan|fade|cut|slide|fill|fit|focus|mute)\b/i.test(line)) {
      Object.assign(previous, readBeatRest(line, out.problems, lineNo));
      return;
    }

    out.ignored.push(line.length > 70 ? `${line.slice(0, 67)}...` : line);
  });
  return out;
}

/** True when the text has at least one line this reader understands as a beat (so a prompt can be tried as a script). */
export function looksLikeScript(text: string): boolean {
  const r = parseMediaScript(text);
  return r.beats.length > 0;
}
