/**
 * Media in a scene: photos, video clips, sounds, music and recorded voices that the person added (loose or in a zip),
 * and the `sequence` that says what is shown and heard, beat by beat.
 *
 * The scene JSON refers to a file by a short id ("p3"), by its file name ("IMG_0042.jpg"), or by plain order
 * ("photo 3"), so a small AI model or a person writing by hand never has to repeat a long name. Everything here is plain
 * data and plain arithmetic: no browser, no files. The browser side (loading, decoding, drawing) lives in
 * src/components/engines/scene-studio-media.ts and reads these shapes.
 *
 * The scene is the only thing a native reader has to understand to play a media scene once it knows these two
 * blocks; the blocks are optional, so every scene that has none is unchanged.
 */

export const MEDIA_KINDS = ["image", "video", "music", "sound", "voice"] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];

/** How a picture or clip fills the frame. `blur` = the whole picture, with a blurred copy of it filling the bars. */
export const MEDIA_FITS = ["auto", "cover", "contain", "blur"] as const;
export const MEDIA_MOTIONS = ["auto", "none", "zoomIn", "zoomOut", "panLeft", "panRight", "panUp", "panDown"] as const;
export const MEDIA_TRANSITIONS = ["cut", "fade", "dip", "slideLeft", "slideRight", "slideUp", "slideDown", "zoom"] as const;
export const CAPTION_POSITIONS = ["bottom", "center", "top"] as const;
export const SEQUENCE_PLANES = ["back", "front"] as const;

export type MediaFit = (typeof MEDIA_FITS)[number];
export type MediaMotion = (typeof MEDIA_MOTIONS)[number];
export type MediaTransition = (typeof MEDIA_TRANSITIONS)[number];
export type CaptionPosition = (typeof CAPTION_POSITIONS)[number];
export type SequencePlane = (typeof SEQUENCE_PLANES)[number];

/**
 * How a photo or clip is redrawn on the device (the `restyle` field). `none` keeps the picture as it is. `line` is the 1D
 * look (outlines only), `flat` and `cartoon` are the 2D looks, `anime` is two-tone shading with large drawn eyes,
 * `watercolour` and `oil` are painted, `pencil` and `ink` are hand-drawn on paper, `comic` is colour with ink lines and
 * printed dots, `popart` is bold colour and big dots, `pixel` is blocks, `neon` is glowing lines on black and `chalk` is
 * a blackboard drawing. The drawing itself is plain per-pixel work (no picture-making AI). Where the video is made, two
 * small detectors also find people and faces so that faces are drawn with care (swap-model.ts); without them the looks
 * still work.
 */
export const RESTYLE_NAMES = ["none", "cartoon", "anime", "flat", "comic", "watercolour", "oil", "popart", "pixel", "neon", "chalk", "pencil", "ink", "line"] as const;
export type RestyleName = (typeof RESTYLE_NAMES)[number];

/** Other words a person or a small model may write for a restyle; the validator reads them as the name on the right. */
export const RESTYLE_ALIASES: Readonly<Record<string, RestyleName>> = {
  sketch: "pencil",
  graphite: "pencil",
  "pencil drawing": "pencil",
  toon: "cartoon",
  "anime character": "anime",
  "anime style": "anime",
  watercolor: "watercolour",
  "water colour": "watercolour",
  "water color": "watercolour",
  "oil painting": "oil",
  "oil paint": "oil",
  painting: "oil",
  "pop art": "popart",
  "pixel art": "pixel",
  pixelated: "pixel",
  "8 bit": "pixel",
  glow: "neon",
  chalkboard: "chalk",
  blackboard: "chalk",
  outline: "line",
  outlines: "line",
  lines: "line",
  "line art": "line",
  "1d": "line",
  "2d": "flat",
  poster: "flat",
  halftone: "comic",
  off: "none",
  normal: "none",
  original: "none",
  photo: "none",
  realistic: "none",
};

/**
 * 2.5D (the `depth` field): a small on-device model estimates how near each part of a photo or clip is, and a camera
 * moves a little, so near things shift more than far ones. The person's own pixels, not a 3D model.
 */
export const DEPTH_MOVES = ["none", "orbit", "sway", "push", "rise"] as const;
export type DepthMove = (typeof DEPTH_MOVES)[number];

export const DEPTH_ALIASES: Readonly<Record<string, DepthMove>> = {
  "2.5d": "orbit",
  "3d photo": "orbit",
  parallax: "orbit",
  depth: "orbit",
  on: "orbit",
  circle: "orbit",
  pan: "sway",
  "side to side": "sway",
  dolly: "push",
  zoom: "push",
  "push in": "push",
  up: "rise",
  off: "none",
};

export interface SceneDepth {
  move: DepthMove;
  /** How far the camera goes, 0..1. Left out: 0.5. */
  amount?: number;
}

/** The tunes of a restyle. Each is 0..1; left out, the style's own value is used. */
export interface SceneRestyle {
  style: RestyleName;
  /** How strong and how many outlines (0 = none). */
  lines?: number;
  /** How much of the small detail stays (0 = broad flat shapes, 1 = fine). */
  detail?: number;
  /** Hand-drawn shake of the lines, redrawn on twos (0 = steady). */
  wobble?: number;
  /** The paper the drawing sits on. */
  paper?: "none" | "white" | "cream" | "grey" | "kraft";
}

/** One file the scene may use, with the short name the rest of the scene calls it by. */
export interface SceneMedia {
  /** Letters, digits, `-` and `_`. What a beat's `media` points at. */
  id: string;
  /** The file's name in the project (a loose upload's name, or its path inside a zip). */
  file: string;
  kind: MediaKind;
  /** Words shown with it when a beat gives none. */
  caption?: string;
  /** Pictures: the point (0..1, 0..1) that must stay in view when the picture is cropped or zoomed, such as a face. */
  focus?: [number, number];
  /** Clips and sounds: play from this second of the file. */
  in?: number;
  /** Clips and sounds: stop at this second of the file. */
  out?: number;
  /** 0..2, how loud the file's own sound is (a clip's sound, a music file). */
  volume?: number;
  /** Music: start again when it ends. */
  loop?: boolean;
  /** Pictures and clips: redraw it as a drawing (see `RESTYLE_NAMES`) wherever a beat uses it, unless the beat says otherwise. */
  restyle?: SceneRestyle;
  /** Pictures and clips: the 2.5D camera wherever a beat uses it, unless the beat says otherwise. */
  depth?: SceneDepth;
}

/** One step of the sequence: a picture, a clip, or a title card, with its words, sound and the move into it. */
export interface SceneBeat {
  /** An id from `media`, a file name, or an order such as "photo 3". Leave out for a title card. */
  media?: string;
  /** A title card: big words on a plain colour (when there is no `media`) or over the picture. */
  title?: string;
  /** Seconds this beat lasts. Left out, it is worked out (clip length, spoken length, or the sequence's photo time). */
  duration?: number;
  /** Words shown on screen. Not spoken. */
  caption?: string;
  captionPosition?: CaptionPosition;
  /** Words the voice says over this beat (spoken by the narrator, and shown as captions when captions are on). */
  say?: string;
  /** Which voice says it. Default "narrator". */
  speaker?: string;
  motion?: MediaMotion;
  fit?: MediaFit;
  /** How this beat arrives. */
  transition?: MediaTransition;
  transitionTime?: number;
  /** Clips: start and stop inside the file, in seconds. */
  in?: number;
  out?: number;
  /** 0..2, a clip's own sound level for this beat. 0 mutes it. */
  volume?: number;
  /** A sound or a recorded voice (id, file name or order) that starts with this beat. */
  sound?: string;
  soundVolume?: number;
  /** Pictures: the point to keep in view. */
  focus?: [number, number];
  /** Title cards: the card's colour. */
  color?: string;
  /** Seconds from the start of the scene. Left out, the beat follows the one before it. */
  at?: number;
  /** Pictures and clips: redraw this beat's picture as a drawing. `{ "style": "none" }` turns off a default for this beat. */
  restyle?: SceneRestyle;
  /** Pictures and clips: the 2.5D camera for this beat. `{ "move": "none" }` turns off a default for this beat. */
  depth?: SceneDepth;
}

export interface SequenceCaptionStyle {
  position: CaptionPosition;
  /** Frame heights: 0.03 to 0.12. */
  size: number;
  color: string;
  /** A soft dark band behind the words so they can be read over any picture. */
  box: boolean;
}

export interface SceneSequence {
  beats: SceneBeat[];
  /** Behind the 3D picture (so 3D things can stand in front of the photos) or in front of it. */
  plane: SequencePlane;
  /** Defaults for every beat that does not say otherwise. */
  fit: MediaFit;
  motion: MediaMotion;
  transition: MediaTransition;
  transitionTime: number;
  /** Seconds a photo stays when nothing says how long. */
  photoSeconds: number;
  captions: SequenceCaptionStyle;
  /** Music (id, file name or order) under the whole sequence. */
  music?: string;
  musicVolume: number;
  /** Turn the music down while somebody speaks. */
  duck: boolean;
  /** Seconds of nothing before the first beat, and after the last. */
  startAt: number;
  tail: number;
  /** Every picture and clip is redrawn this way unless its media entry or its beat says otherwise. */
  restyle?: SceneRestyle;
  /** Every picture and clip gets this 2.5D camera unless its media entry or its beat says otherwise. */
  depth?: SceneDepth;
}

/** What the browser found out about a file (sizes from the file's header, durations from the media itself). */
export interface MediaInfo {
  kind: MediaKind;
  bytes: number;
  width?: number;
  height?: number;
  /** Seconds, for clips and sounds. */
  duration?: number;
  /** Clips: the file has a sound track. */
  hasAudio?: boolean;
}

/** Facts about the project's files by file name. */
export type MediaInfoMap = ReadonlyMap<string, MediaInfo>;

/** `lo..hi` of the plain numbers a beat may use. One place, so the validator, the planner and the docs agree. */
export const MEDIA_RANGES = {
  duration: [0.2, 120] as const,
  transitionTime: [0, 3] as const,
  volume: [0, 2] as const,
  photoSeconds: [0.5, 30] as const,
  captionSize: [0.025, 0.12] as const,
  musicVolume: [0, 1] as const,
  startAt: [0, 60] as const,
  tail: [0, 60] as const,
  restyleTune: [0, 1] as const,
} as const;

export const SEQUENCE_DEFAULTS = {
  plane: "back" as SequencePlane,
  fit: "auto" as MediaFit,
  motion: "auto" as MediaMotion,
  transition: "fade" as MediaTransition,
  transitionTime: 0.5,
  photoSeconds: 3.2,
  captions: { position: "bottom", size: 0.05, color: "#ffffff", box: true } as SequenceCaptionStyle,
  musicVolume: 0.35,
  duck: true,
  startAt: 0,
  tail: 0.6,
};
