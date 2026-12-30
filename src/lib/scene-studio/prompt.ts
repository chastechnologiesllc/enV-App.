import { bundledAssets } from "./assets.ts";
import { SCENE_STUDIO_ASSET_COUNT, searchSceneStudioAssets, sceneStudioAssetLabel } from "./asset-catalog.ts";
import { SCENE_STUDIO_SOUND_COUNT, searchSceneStudioSounds, sceneStudioSoundLabel } from "./sound-library.ts";
import type { AssetManifest } from "./assets.ts";
import { CAMERA_PROPERTIES, CAPTION_PLACEMENTS, CAPTION_STYLES, EASINGS, ENVIRONMENT_PRESETS, FONTS, LAYER_PROPERTIES, LAYER_TYPES, LIMITS, LOOK_DIMENSIONS, LOOK_LINE_WEIGHT, LOOK_PRESET_DEFAULTS, LOOK_PRESETS, MOTION_PRESETS, OBJECT_PROPERTIES, PAPER_PRESETS, PHYSICS_BODIES, ROTATION_ORDERS, SCENE_FORMAT_VERSION, TONE_MAPPINGS } from "./constants.ts";
import type { LookPresetName } from "./constants.ts";
import { CAPTION_POSITIONS, DEPTH_MOVES, MEDIA_FITS, MEDIA_MOTIONS, MEDIA_RANGES, MEDIA_TRANSITIONS, RESTYLE_NAMES, SEQUENCE_DEFAULTS } from "./media-types.ts";
import { DEPTH_DEFAULT_AMOUNT } from "./depth-plan.ts";
import { effectiveMedia } from "./sequence-plan.ts";
import { MATERIAL_NAMES } from "./physics-materials.ts";
import { PHYSICS_TYPES } from "./physics-shapes.ts";
import { BUILDERS, GENERATORS } from "./registry.ts";
import type { ParamSpec } from "./registry.ts";
import type { SceneIssue } from "./types.ts";
import { catalogue } from "./kits/catalogue.ts";
import { ACTIONS } from "./character-kit/motion.ts";
import { GESTURE_NAMES } from "./direct.ts";

/** Small examples shown to the chatbot. A test checks that each one passes the validator. */
export const EXAMPLE_3D = {
  version: SCENE_FORMAT_VERSION,
  settings: { width: 1080, height: 1920, fps: 30, duration: 8 },
  look: { preset: "realistic", dimension: "3d" },
  camera: { position: [0, 2, 8], lookAt: [0, 1, 0], fov: 45 },
  environment: { preset: "sunset", intensity: 1 },
  post: { bloom: 0.3, vignette: 0.25 },
  objects: [
    { id: "ground", type: "plane", color: "#6b8f5a", size: [40, 40, 1], rotation: [-90, 0, 0] },
    { id: "hero", type: "character", style: "simple", color: "#f4b942", position: [-3, 0, 0], clip: "Walk" },
    { id: "tree1", type: "tree", position: [4, 0, -3], params: { variant: "oak", height: 6 } },
  ],
  animations: [{ target: "hero", property: "position", easing: "linear", keyframes: [{ time: 0, value: [-3, 0, 0] }, { time: 6, value: [3, 0, 0] }] }],
  dialogue: [{ speaker: "hero", text: "What a beautiful evening.", start: 1 }],
  captions: { style: "pop", placement: "bottomCenter" },
  export: { format: "mp4", quality: "high" },
} as const;

export const EXAMPLE_2D = {
  version: SCENE_FORMAT_VERSION,
  settings: { width: 1080, height: 1920, fps: 30, duration: 5, background: "#101a3a" },
  look: { preset: "flat", dimension: "2d" },
  layers: [
    { id: "title", type: "text", text: "Grand Opening", position: [540, 960], font: "display", fontSize: 120, color: "#ffffff", strokeColor: "#d90429", strokeWidth: 8 },
  ],
  animations: [{ target: "title", property: "opacity", easing: "easeOut", keyframes: [{ time: 0, value: 0 }, { time: 1, value: 1 }] }],
  captions: { enabled: false },
} as const;

/** A 1D mathematical scene: line-only axes, a function trace and a number line. */
export const EXAMPLE_1D = {
  version: SCENE_FORMAT_VERSION,
  settings: { width: 1920, height: 1080, fps: 30, duration: 6, background: "#ffffff" },
  look: { preset: "ink", dimension: "1d", paper: "white" },
  camera: { type: "orthographic", position: [0, 0, 10], lookAt: [0, 0, 0], fov: 40 },
  objects: [
    { id: "axis", type: "generator", generator: "axis", position: [0, 0, 0], size: [15, 7, 1], params: { xMin: -5, xMax: 5, yMin: -1, yMax: 1, xStep: 1, yStep: 1, grid: false } },
    { id: "number-line", type: "generator", generator: "numberLine", position: [0, -2.5, 0], size: [15, 1.4, 1], params: { from: -5, to: 5, marks: [-2, 0, 3], numbers: true } },
  ],
  captions: { enabled: false },
} as const;

/** A hand-drawn pencil animation: a ball that bounces across a sheet of paper. */
export const EXAMPLE_PENCIL = {
  version: SCENE_FORMAT_VERSION,
  settings: { width: 1920, height: 1080, fps: 24, duration: 4 },
  look: { preset: "pencil", dimension: "2d" },
  camera: { position: [0, 1.5, 7], lookAt: [0, 1, 0], fov: 40 },
  objects: [
    { id: "ground", type: "plane", color: "#d8d8d4", size: [30, 30, 1], rotation: [-90, 0, 0] },
    { id: "ball", type: "sphere", color: "#e4572e", size: [1, 1, 1], position: [-3, 0.5, 0], motion: "bounce" },
  ],
  animations: [{ target: "ball", property: "position", easing: "linear", keyframes: [{ time: 0, value: [-3, 0.5, 0] }, { time: 4, value: [3, 0.5, 0] }] }],
  captions: { enabled: false },
} as const;

/**
 * A flat picture made of SVG drawings, with depth: a sky, hills and a boy slide past each other as the camera drifts right (2.5D).
 * Inside the SVG strings attributes use single quotes, so the text sits inside JSON without any escaping.
 */
export const EXAMPLE_SVG = {
  version: SCENE_FORMAT_VERSION,
  settings: { width: 1280, height: 720, fps: 30, duration: 6, background: "#e8f6ff" },
  look: { preset: "flat", dimension: "2d" },
  camera: { position: [0, 0, 10], lookAt: [0, 0, 0] },
  layers: [
    {
      id: "sky",
      type: "svg",
      depth: 1,
      svg: "<svg viewBox='0 0 160 90'><defs><linearGradient id='s' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#7ec8ff'/><stop offset='1' stop-color='#e8f6ff'/></linearGradient></defs><rect width='160' height='90' fill='url(#s)'/><circle cx='125' cy='22' r='9' fill='#fff3b0'/></svg>",
    },
    {
      id: "hills",
      type: "svg",
      depth: 0.7,
      position: [640, 360],
      size: [1920, 720],
      svg: "<svg viewBox='0 0 240 90'><path d='M0 90 L0 60 Q40 30 80 58 T160 56 T240 52 L240 90 Z' fill='#8fbf6a'/><path d='M0 90 L0 74 Q50 56 100 72 T240 68 L240 90 Z' fill='#5f9f4a'/></svg>",
    },
    {
      id: "boy",
      type: "svg",
      depth: 0.25,
      position: [640, 480],
      size: [220, 440],
      svg: "<svg viewBox='0 0 100 200'><ellipse cx='50' cy='194' rx='26' ry='5' fill='#000000' fill-opacity='.18'/><rect x='34' y='120' width='13' height='68' rx='6' fill='#2f3b52'/><rect x='53' y='120' width='13' height='68' rx='6' fill='#2f3b52'/><path d='M33 76 L14 108 M67 76 L86 108' stroke='#e0b48f' stroke-width='11' stroke-linecap='round'/><path d='M30 62 Q50 52 70 62 L74 126 L26 126 Z' fill='#e4572e'/><path d='M29 60 L10 90 L24 99 L40 70 Z M71 60 L90 90 L76 99 L60 70 Z' fill='#e4572e'/><circle cx='50' cy='38' r='20' fill='#e0b48f'/><path d='M29 40 C26 12 74 12 71 40 C66 28 58 24 50 24 C42 24 34 28 29 40 Z' fill='#2b2118'/><circle cx='43' cy='41' r='2.5' fill='#222222'/><circle cx='57' cy='41' r='2.5' fill='#222222'/><path d='M43 50 Q50 56 57 50' stroke='#222222' stroke-width='2' fill='none' stroke-linecap='round'/></svg>",
    },
    { id: "title", type: "text", text: "A summer day", position: [640, 90], font: "display", fontSize: 72, color: "#ffffff", strokeColor: "#2f3b52", strokeWidth: 6 },
  ],
  animations: [{ target: "camera", property: "position", easing: "easeInOut", keyframes: [{ time: 0, value: [0, 0, 10] }, { time: 6, value: [3, 0, 10] }] }],
  captions: { enabled: false },
} as const;

/** A short maths lesson drawn with generators in the flat look: a title, a graph that draws itself, a name tag. Offered as a ready-made example in the screen, not in the chatbot text. */
export const EXAMPLE_LESSON = {
  version: SCENE_FORMAT_VERSION,
  settings: { width: 1280, height: 720, fps: 30, duration: 8, background: "#ffffff" },
  look: { preset: "flat", dimension: "2d" },
  camera: { type: "orthographic", position: [0, 0, 10], lookAt: [0, 0, 0] },
  objects: [
    { id: "heading", type: "generator", generator: "title", position: [0, 3.45, 0], size: [14, 1.5, 1], params: { text: "Squaring a number", draw: 1 } },
    { id: "plot", type: "generator", generator: "graph", position: [0, -0.35, 0], size: [10.5, 5.6, 1], params: { expression: "x^2 - 3", xMin: -4, xMax: 4, yMin: -4, yMax: 10, yStep: 2, start: 1, draw: 3 } },
    { id: "who", type: "generator", generator: "lowerThird", position: [0, 0, 0.1], size: [16.6, 9.33, 1], params: { name: "Ms Okafor", subtitle: "Maths teacher", start: 4.5, draw: 0.6 } },
  ],
  dialogue: [{ speaker: "teacher", text: "Square a number and the answer is never below zero, then take three away.", start: 0.8 }],
  captions: { style: "classic", placement: "bottomCenter" },
} as const;

const LOOK_WORDS: Record<LookPresetName, string> = {
  realistic: "natural materials, believable lighting and solid depth; a photographic or cinematic art treatment",
  cartoon: "expressive shapes, bold outlines, simplified colours and stepped toon shading",
  pencil: "graphite or coloured-pencil marks, paper texture, soft hatching and controlled hand-drawn wobble",
  ink: "strong black-ink contours, crisp silhouettes, deliberate cross-hatching and comic/woodcut contrast",
  flat: "clean vector-like colour areas, simplified shapes and minimal shading",
  line: "unfilled contour and technical linework, with no interior colour fills",
};

const DIMENSION_GUIDE: Record<(typeof LOOK_DIMENSIONS)[number], string> = {
  "1d": "a line-based visual: number lines, axes, curves, traces and outline-only forms; no filled surfaces or perspective depth",
  "2d": "a flat picture plane: layers and filled shapes viewed orthographically, with no perspective convergence",
  "3d": "a spatial world: objects with width, height and depth, perspective camera, real geometry, lighting and spatial staging",
};

const MOTION_WORDS: Record<(typeof MOTION_PRESETS)[number], string> = {
  bounce: "hops up and down and squashes a little when it lands (a ball, a jumping character)",
  squash: "squashes when it hits something and springs back (use it on things that fall or collide)",
  stretch: "stretches in the direction it is moving when it moves fast (a dash, a fall)",
  anticipate: "winds back and crouches a moment before it starts to move, then launches",
};

const fmtParam = (p: ParamSpec): string => {
  switch (p.kind) {
    case "number":
      return `${p.name} (${p.min} to ${p.max}, default ${p.default}): ${p.description}`;
    case "choice":
      return `${p.name} (${p.choices.join(" | ")}, default ${p.default}): ${p.description}`;
    case "boolean":
      return `${p.name} (true or false, default ${p.default}): ${p.description}`;
    case "text":
      return `${p.name} (text up to ${p.maxLength} characters, default ${JSON.stringify(p.default)}): ${p.description}`;
    case "list":
      return `${p.name} (a list of up to ${p.maxItems} ${p.item === "number" ? "numbers" : "words or numbers"}, default ${JSON.stringify(p.default)}): ${p.description}`;
    default:
      return `${p.name} (hex colour, default ${p.default}): ${p.description}`;
  }
};

const list = (xs: readonly string[]) => xs.map((x) => `"${x}"`).join(", ");
const code = (value: unknown, pretty = false) => `\`\`\`json\n${JSON.stringify(value, null, pretty ? 2 : undefined)}\n\`\`\``;

/** Photos, a clip, music and a spoken line told as one story. A test checks that it passes the validator. */
export const EXAMPLE_SEQUENCE = {
  version: SCENE_FORMAT_VERSION,
  settings: { width: 720, height: 1280, duration: 1, background: "#101010" },
  sequence: {
    music: "music 1",
    musicVolume: 0.25,
    captions: { position: "bottom" },
    beats: [
      { title: "Class of 2014", duration: 3 },
      { media: "photo 1", caption: "First day at school", motion: "zoomIn" },
      { media: "photo 2", caption: "With Tunde and Ada", transition: "slideLeft" },
      { media: "video 1", in: 2, out: 8 },
      { media: "photo 3", say: "We graduated together.", motion: "panRight" },
    ],
  },
} as const;

/** The files the person added, with the short names a scene calls them by (so the model never has to repeat a long file name). */
function mediaFileList(uploads: readonly string[] | undefined, max: number): string {
  const media = effectiveMedia(undefined, uploads ?? []);
  if (media.length === 0) return "  none added yet. The person may add some; write the scene with the names above anyway (photo 1, photo 2...), in the order they should appear.";
  const lines = media.slice(0, max).map((m) => `  ${m.id} = ${m.file}`);
  if (media.length > max) lines.push(`  ...and ${media.length - max} more, numbered on in the same way (${media[max].id} to ${media[media.length - 1].id}).`);
  return lines.join("\n");
}

/**
 * How to use the person's photos, clips, music, sounds and voice recordings. Written once for both tiers of the instructions, from the same
 * constants the validator and the planner use.
 */
function mediaInstructions(tier: "full" | "short" | "joined", uploads: readonly string[] | undefined): string {
  const r = MEDIA_RANGES;
  const files = `THE PERSON'S FILES (use these ids, or "photo 1", "video 1"...)\n${mediaFileList(uploads, tier === "full" ? 80 : 40)}`;
  const featuredMusic = searchSceneStudioSounds("music background cheerful calm", { kind: "music", limit: 4 });
  const featuredSfx = searchSceneStudioSounds("whoosh click pop door", { kind: "sound", limit: 4 });
  const libraryLines = [
    ...featuredMusic.map((s) => `  music: ${s.id} (${sceneStudioSoundLabel(s)})`),
    ...featuredSfx.map((s) => `  effect: ${s.id} (${sceneStudioSoundLabel(s)})`),
  ].join("\n");
  const libraryNote = `BUILT-IN SOUND LIBRARY (${SCENE_STUDIO_SOUND_COUNT} sounds: music tracks, sound effects and voice recordings, no upload needed)
Scene Studio ships its own sounds. Name one by its library id, its file name, or plain words for what it should sound like, and it will be downloaded and played:
- Music bed: "sequence": { "music": "sound/music_bgm_carefree" } — or plain words: "music": "cheerful background music".
- Effect on one beat: { "media": "photo 1", "sound": "sound/kenney_impact_footstep_wood_000" } — or plain words: "sound": "door creak".
- Standalone track: "audio": [ { "id": "bed", "asset": "sound/music_bgm_carefree", "start": 0, "volume": 0.35, "loop": true } ].
- Also a "media" entry works: { "id": "s1", "file": "music_bgm_carefree.mp3", "kind": "music", "loop": true }.
Examples from the library:
${libraryLines}
Prefer the person's own uploaded sounds when they added one for the job; use the built-in library when they ask for music or an effect and added none. Never invent a library id: use an example above, a file name from the library, or plain words ("rain", "applause", "whoosh", "footsteps").`;
  if (tier !== "full") {
    return `PHOTOS AND VIDEOS THE PERSON ADDED (any number; also music, sounds and voice recordings)
Show them with a "sequence". Name a file as "photo 1", "photo 2" (in file-name order), "video 1", "music 1", "sound 1", "voice 1". One beat per photo or clip, in the order they should appear.
${code(EXAMPLE_SEQUENCE)}
- A beat can have: "media", "caption" (words on screen), "say" (words a voice speaks), "title" (big words; a title card when there is no media), "duration" (seconds; leave it out unless asked, it is worked out), "motion" (${list(MEDIA_MOTIONS.filter((m) => m !== "auto"))}), "transition" (${list(MEDIA_TRANSITIONS)}), "in" and "out" (seconds of a video), "sound" ("sound 1"), "restyle" (redraw it as a drawing: ${list(RESTYLE_NAMES.filter((n) => n !== "none"))}), "depth" (2.5D camera move: ${list(DEPTH_MOVES.filter((m) => m !== "none"))}).
- In "sequence": "music": "music 1", "captions": { "position": ${list(CAPTION_POSITIONS)} }, "photoSeconds": ${SEQUENCE_DEFAULTS.photoSeconds}, "restyle": "pencil" (only if they ask for a drawn look; it redraws all their photos and videos), "depth": "orbit" (only if they ask for 2.5D, parallax or depth; a camera moves through all their photos and videos). Write a small "duration" in "settings" (like 1): the scene is made as long as the story needs.
- Never write a file's contents, base64 or a web address. ${tier === "joined" ? "Only use the files listed in section 2, where the built-in sounds are too." : `Only use the files below.\n${libraryNote}\n${files}`}`;
  }
  return `PHOTOS, VIDEOS, MUSIC, SOUNDS AND VOICE RECORDINGS THE PERSON ADDED
The person can add any number of photos (screenshots too), video clips, music, sound effects and voice recordings, loose or in one zip. Scene Studio keeps the files; you never write their contents, only WHICH one to show or play and WHEN. A "sequence" does that. It can stand alone (a slideshow, a story told with pictures) or sit in the same scene as 3D "objects", 2D "layers", "dialogue" and "audio".
${code(EXAMPLE_SEQUENCE)}
HOW TO NAME A FILE (in a beat's "media" or "sound", and in "music")
- By id: "p3". Files are numbered by kind in the order a person counts them (IMG_2 comes before IMG_10): photos p1, p2...; videos v1, v2...; music m1...; sound effects s1...; voice recordings r1...
- In words: "photo 3", "the third picture", "last photo", "video 2", "music 1", "voice 1". Or the exact file name, or the name without its extension.
- Built-in library sounds (no upload needed): by library id ("sound/music_bgm_carefree"), by file name, or by plain words ("door creak", "cheerful background music"). See BUILT-IN SOUND LIBRARY below.
- Never invent a file, and never write file contents, base64 or web addresses.
"media" (optional): [ { "id": "p1", "file": "IMG_0042.jpg", "kind": "image", "caption": "words shown with it", "focus": [0.5, 0.4] } ]. Only needed to give a file a caption, a point to keep in view (a face), a start and stop ("in", "out") or a volume. Files you do not list are still numbered and usable.
"sequence": { "beats": [...], "plane": "back" or "front" (back = behind the 3D picture; default "${SEQUENCE_DEFAULTS.plane}"), "fit": ${list(MEDIA_FITS)}, "motion": ${list(MEDIA_MOTIONS)}, "transition": ${list(MEDIA_TRANSITIONS)}, "transitionTime": ${r.transitionTime[0]} to ${r.transitionTime[1]}, "photoSeconds": ${r.photoSeconds[0]} to ${r.photoSeconds[1]} (default ${SEQUENCE_DEFAULTS.photoSeconds}), "captions": { "position": ${list(CAPTION_POSITIONS)}, "size": ${r.captionSize[0]} to ${r.captionSize[1]}, "color": "#ffffff", "box": true }, "music": "music 1", "musicVolume": 0 to 1, "duck": true (music gets quieter while someone speaks), "startAt": seconds, "tail": seconds, "restyle": see DRAWN LOOKS, "depth": see 2.5D CAMERA }
A beat is one photo or clip with its words and movement (or just the text "photo 3"). Beats play in order, each arriving over the one before it. Beat fields, all optional:
- "media": the file. Leave it out for a title card.  "title": big words (on a plain "color" card, or over the picture).
- "duration": seconds (${r.duration[0]} to ${r.duration[1]}). Leave it out: it is worked out from the caption's reading time, the narration, a clip's length or a recorded voice's length.
- "caption": words shown on screen (not spoken).  "captionPosition": ${list(CAPTION_POSITIONS)}.  "say": words the voice speaks over the beat (they are also shown as captions).  "speaker": which voice (default "narrator").
- "motion": ${list(MEDIA_MOTIONS)} ("auto" cycles gentle zooms and pans so still photos move).  "fit": ${list(MEDIA_FITS)} ("auto" fills the frame when the shape is close, else shows the whole picture over a blurred copy).  "focus": [x, y] from 0 to 1, the point that must stay in view.
- "transition": how it arrives, ${list(MEDIA_TRANSITIONS)}; "transitionTime" in seconds.
- Clips: "in" and "out" are seconds of the file; "volume" ${r.volume[0]} to ${r.volume[1]} is the clip's own sound (0 mutes it).  "sound": a sound or voice recording (id or words) that starts with the beat; "soundVolume".
- "at": seconds from the start, to place a beat exactly; otherwise it follows the one before.
- "restyle": redraw this photo or clip as a drawing (see DRAWN LOOKS).
- "depth": move a camera through this photo or clip (see 2.5D CAMERA).
DRAWN LOOKS FOR THEIR PHOTOS AND VIDEOS ("restyle")
- Names: ${list(RESTYLE_NAMES)}. "anime" is two-tone shading with large drawn eyes, "line" is outlines only (1D), "flat" and "cartoon" are 2D, "watercolour" and "oil" are painted, "popart" is bold colour and big dots, "pixel" is blocks, "neon" is glowing lines on black, "chalk" is a blackboard drawing, "pencil" and "ink" are hand-drawn on paper, "comic" has ink lines and printed dots, "none" keeps the picture as it is.
- Put it in "sequence" for every photo and video, on a "media" entry for one file, or on a beat for one moment. The beat wins, then the file, then the sequence.
- Or tune it (each 0 to 1): { "style": "pencil", "lines": 0.7, "detail": 0.4, "wobble": 0.3, "paper": "cream" }. "paper": "none", "white", "cream", "grey" or "kraft".
- It redraws the pixels of the person's own photos and videos. It does not turn them into 3D characters or change what they show. The "look" block changes only 3D objects and drawn layers, never their files.
2.5D CAMERA FOR THEIR PHOTOS AND VIDEOS ("depth")
- Moves: ${list(DEPTH_MOVES)}. "orbit" circles gently, "sway" goes side to side, "push" moves in (near things grow faster), "rise" moves up, "none" switches it off.
- Put it in "sequence" for every photo and video, on a "media" entry for one file, or on a beat for one moment. The beat wins, then the file, then the sequence. true means "orbit"; { "move": "push", "amount": 0.8 } sets how far (0 to 1, default ${DEPTH_DEFAULT_AMOUNT}).
- Only add it when the person asks for 2.5D, parallax or depth: it downloads a small depth model the first time and takes a while for many pictures. It works with "restyle". It does not turn anything into a 3D model, and the camera only moves a little.
RULES FOR A STORY MADE OF THE PERSON'S FILES
- One beat for each photo or clip, in the order the person describes. Follow their order, their captions and their timing exactly; do not drop files unless they say so.
- Write the person's own words as "caption" (or "say" if they should be spoken). Do not invent captions about people or places you cannot see.
- Do not write "duration" on a beat unless the person gave a time. For a pure slideshow write a small "duration" in "settings" (such as 1): the scene is made as long as the story needs. Scenes can be ${LIMITS.maxDurationSeconds} seconds at most and have up to ${LIMITS.maxBeats} beats.
- Vertical (9:16) is 720 x 1280, landscape is 1280 x 720, square is 720 x 720. Use the shape of most of the photos.
- Use "dip" or "fade" for a calm story, "slideLeft" for a lively one, "cut" for a fast one. Keep one style unless the person asks for variety.
- Voice recordings the person added are played as they are (their words cannot be read back by Scene Studio), so give those beats a "caption" with the words.
${libraryNote}
${files}`;
}

export interface InstructionOptions {
  manifest?: AssetManifest;
  /** Names of files the user has uploaded to this project, so the chatbot can use them. */
  uploads?: readonly string[];
  /** Scene description words used to select matching models from the on-demand catalogue. */
  assetQuery?: string;
}

/**
 * The "Copy AI instructions" text. Everything that can change (types, limits, options) is read from the
 * same constants the validator uses, so the instructions cannot drift from what the app accepts.
 */
export function buildAiInstructions(options: InstructionOptions = {}, joined = false): string {
  const models = options.manifest ? bundledAssets(options.manifest, "model") : [];
  const catalogueModels = searchSceneStudioAssets(options.assetQuery?.trim() || "human tree animal", 36);
  const hdris = options.manifest ? bundledAssets(options.manifest, "hdri") : [];
  const audio = options.manifest ? bundledAssets(options.manifest, "audio") : [];
  const names = (xs: { id: string; clips?: string[] }[]) => (xs.length ? xs.map((a) => (a.clips?.length ? `${a.id} (clips: ${a.clips.join(", ")})` : a.id)).join("\n  ") : "none are bundled yet");
  const out: string[] = [];
  out.push(`${joined ? "" : `You are a scene director for Scene Studio. The person talking to you is not technical. Turn what they describe into ONE JSON scene that Scene Studio will play and turn into a video.

HOW TO ANSWER
- Reply with a single JSON object in one code block, then one short plain sentence about what you made. Nothing else.
- JSON only inside the block: double quotes on every key, no comments, no trailing commas.
- Never ask technical questions. If something is unclear, choose something sensible and mention it in your sentence.
- Never use web addresses. Only use asset names listed below, or names of files the person uploaded.
- Stay inside the limits: at most ${LIMITS.maxObjects} objects, ${LIMITS.maxLayers} layers, ${LIMITS.maxShots} shots, ${LIMITS.maxDialogueLines} dialogue lines, ${LIMITS.maxDurationSeconds} seconds, ${LIMITS.maxFps} fps, ${LIMITS.maxKeyframesPerTrack} keyframes per animation, text up to ${LIMITS.maxTextLength} characters.
- Every field except "version" is optional and has a default, so leave out what you do not need.

`}THREE INDEPENDENT SPATIAL MODES
The "dimension" chooses the structure of the scene. The "look.preset" independently chooses its artistic treatment. Never infer one from the other when the person has specified both.
- 1D: ${DIMENSION_GUIDE["1d"]}. Use line-compatible generators such as "numberLine", "axis" and "graph"; fills are suppressed even when the chosen art look is pencil, ink, cartoon or realistic.
- 2D: ${DIMENSION_GUIDE["2d"]}. Use 2D "layers" for text, shapes and images, and 2D generators for charts and diagrams.
- 3D: ${DIMENSION_GUIDE["3d"]}. Use "objects", catalogue GLBs, materials, physics, lights and a perspective "camera".
- A 3D scene may also use front-plane 2D "layers" for titles, subtitles, labels and lower-thirds. Keep those as screen-space overlays, not panels placed behind the actors.
- Audio, dialogue and captions can accompany all three dimensions.
- "line art", "line drawing" and "wireframe" are artistic looks, not automatic requests for a 1D scene. "Pencil" and "ink" are artistic looks too, not dimension choices.

TOP-LEVEL FIELDS
"version": "${SCENE_FORMAT_VERSION}" (required)
"settings": { "width": 1080, "height": 1920, "fps": 30, "duration": 8, "background": "#101826", "seed": 1 }  (vertical 9:16 by default; use 1920 x 1080 for landscape)
"camera": { "type": "perspective" | "orthographic", "position": [0, 2, 8], "lookAt": [0, 1, 0], "fov": 45, "shake": { "amount": 0 to 1, "speed": 0.1 to 20 } }  (shake gives a handheld feel)
"shots": [ { "id": "wide", "start": 0, ...same fields as camera } ]  (from "start" seconds a shot replaces the camera: a hard cut. Use shots for film-style editing.)
"lights": [ { "type": ${list(["sun", "ambient", "point"])}, "intensity": 1, "color": "#ffffff", "position": [0, 5, 0], "direction": [-0.4, -1, -0.3] } ]
"environment": { "preset": ${list(ENVIRONMENT_PRESETS)}, "intensity": 1, "skybox": false, "fog": { "color": "#8a9bb0", "density": 0 to 1 } }
"post": { "bloom": 0 to 3, "bloomThreshold": 0 to 1, "vignette": 0 to 1, "grain": 0 to 1, "depthOfField": 0 to 1, "focusDistance": metres, "toneMapping": ${list(TONE_MAPPINGS)}, "exposure": 0.1 to 4, "contrast": 0.5 to 2, "saturation": 0 to 2 }
"objects": [ ... ]   "layers": [ ... ]   "audio": [ ... ]   "animations": [ ... ]   "sequence": { ... }  (photos, videos and sounds the person added: see PHOTOS, VIDEOS... below)
"dialogue": [ { "speaker": "hero", "text": "Hello", "start": 1 } ]   "voices": { "hero": { "voice": "default", "speed": 1 } }
- In the "voices" map, use one entry for each exact dialogue speaker name. The "voice" may be "female", "male", "british female", "british male", "default", or an exact voice id (for example "zoey", "easton", "maeve", "hugh", or a character voice such as "grub-the-ogre"); "speed" is 0.5 to 2.
- Follow natural-language requests such as "use a female narrator", "make the hero male", or "switch between female and male voices for different speakers". Keep each speaker voice stable across all its lines; use "default" when gender is not specified.
"captions": { "enabled": true, "style": ${list(CAPTION_STYLES)}, "placement": ${list(CAPTION_PLACEMENTS)}, "anchorY": 0.1 to 0.95, "fontScale": 0.5 to 2, "wordsPerGroup": 1 to 6, "highlightColor": "#ffd400", "speakerColors": { "hero": "#ffd400" } }  (captions show a few words at a time, timed to the speech)
"export": { "format": "mp4" | "webm", "quality": "low" | "medium" | "high" }

3D WORLD RULES (same as glTF, Blender export and three.js)
- Metres. Right-handed. +Y is up. The camera looks down its own -Z. A model's front faces +Z.
- "position": [x, y, z]. The ground is y = 0. A person is about 1.75 tall.
- Rotation: either "quaternion": [x, y, z, w] or Euler "rotation": [x, y, z] in degrees with "rotationOrder" (one of ${list(ROTATION_ORDERS)}, default "XYZ"). Positive angles turn counter-clockwise looking down the axis toward the origin. To lay a plane flat as a floor use rotation [-90, 0, 0].
- "scale": a number or [x, y, z]. "size": [width, height, depth] in metres for shapes.
- "parent": the id of another object, so it moves with it (for example a hat on a head).
- "material": { "metallic": 0 to 1, "roughness": 0 to 1, "emissive": "#hex", "emissiveIntensity": 0 to 20, "texture": "name", "doubleSided": true or false }
- "clip": the name of an animation to play (for example "Walk"). Change it over time with an animation on "clip".
- Every object needs a unique "id" (letters, digits, _ and -; starts with a letter) and a "type". Objects, layers and shots share one id space. "camera" is reserved.

2D LAYER RULES (same as Lottie, SVG and canvas)
- Pixels. Origin is the top-left corner. +x is right, +y is DOWN. Rotation is in degrees, clockwise.
- Layer types: ${list(LAYER_TYPES)}. Fields: "plane": "front" | "back", "position": [x, y], "size": [w, h], "anchor": [0 to 1, 0 to 1] (default centre), "scale": number or [x, y], "rotation", "opacity" 0 to 1, "start" and "end" in seconds, "color", "text", "font" (${list(FONTS)}), "fontSize", "strokeColor", "strokeWidth", "asset" (for images), "svg" (the drawing, for layers of type "svg"), "depth" (0 to 1, for parallax).
- Layers are drawn in list order; later layers sit on top. "solid" fills the whole canvas.
- "character" layers draw a person with the character kit. Use { "id": "woman", "type": "character", "character": { "sex": "female", "age": 28 }, "do": [ "wave", { "say": "Hello!" } ] }. "do" lists what they do in order and the app animates it (see PEOPLE AND ANIMALS); prefer it to keyframes, "action" or "timeline". "position" is where the feet stand and the second "size" number is how tall in pixels a 180 cm person is; leave both out and they stand on the floor. Optional "character" fields: "sex" ("female" | "male"), "age", "heightCm", "weight" (-1 to 1), "muscle" (0 to 1), "skin" (1 to 10 or a colour), "hair", "outfit" ("casual" | "suit"), "color", "trousers", "accent", "beard", "look", "action" (${list(ACTIONS)}), "facing" ("front" | "back" | "left" | "right"), "timeline" ([{ "at": seconds, "action": action }]), "pushes" ([{ "at": seconds, "force": -5 to 5 }], about 3 knocks an adult over and they get up), "wind" (-1 to 1) and "expression" ("neutral" | "happy" | "sad" | "surprised" | "angry"). A person moved by animation or layer physics walks and turns the way they go.
- "animal" layers draw a ready-made animal: { "id": "rex", "type": "animal", "animal": "dog", "pose": "walk" }. Never draw these animals yourself. "animal" is one of: ${catalogue().filter((a) => a.status === "ready").map((a) => a.name).join(", ")}. Optional: "variant" ("female", "young"), "coat", "pose" ("stand", "walk"; "fly" for most birds; "swim" for fish and sea mammals; "sit" or "stand" for the cat), "look" ("realistic", "flat", "ink", "pencil", "line"), "turn" (0 faces right, 90 faces the viewer, 180 faces left). "position" is where its feet stand (its middle when flying or for a water animal), "size" is its box; move it with "do": [ { "walkTo": 200 } ] or "position" keyframes.

WHICH FORMAT FOR WHICH DIMENSION
The scene is always one JSON object. JSON holds the structure, positions, timing and settings; a picture inside it can be drawn in the format that suits its dimension. Use the simplest format that fits, and write only the fields that dimension needs.
- 1D (a line, numbers, a trace): generators ("numberLine", "axis", "graph", "chart") with their data as short lists of numbers in "params". Changes over time are "animations": a list of { "time": seconds, "value": number } keyframes (a curve).
- 2D (a flat picture): "layers". Draw shapes, characters, scenery, logos and icons as "svg" layers (SVG text inside the JSON). Use "text" layers for words and "image" layers only for an uploaded picture.
- 2.5D (flat layers with depth): several "svg" or "image" layers, each with a "depth" from 0 (nearest) to 1 (far away, never moves), then animate the "camera" "position" with keyframes. Near layers slide more than far ones, like parallax in a film. A layer with no "depth" stays fixed to the picture (use that for titles).
- 3D (a world): "objects" (built-in types and catalogue models in "asset"), "lights", "camera" and "environment". People, animals and plants are shaped with "params" (height, build, chest, legLength...), not new geometry.
- 4D (3D over time): the same objects with "animations" (keyframe curves), "clip" (a model's own animation), "motion" and "physics".
- Tables and data (more than 4 numbers per item): generator "params" take lists, such as the values of a "chart".
- Node graphs, Lottie, USD, OBJ, STL, MIDI and subtitle files are not accepted. Say what you want in the formats above.

SVG DRAWINGS (for layers of type "svg")
- The drawing is SVG text in the layer's "svg" field. Write it on ONE line and use SINGLE quotes for every attribute inside it, never double quotes, so the JSON stays valid. Example: "svg": "<svg viewBox='0 0 100 100'><circle cx='50' cy='50' r='40' fill='#e4572e'/></svg>"
- Always give a viewBox. The picture keeps its shape and is centred inside the layer's "size". A layer with no "size" and no "position" fills the whole picture, centred.
- Allowed: path (M L H V C S Q T A Z), rect (with rx), circle, ellipse, line, polyline, polygon, text, g, linearGradient, radialGradient, stop. Attributes: fill, stroke, stroke-width, stroke-linecap, stroke-linejoin, stroke-dasharray, opacity, fill-opacity, stroke-opacity, fill-rule, transform (translate, scale, rotate, skewX, skewY, matrix), style='fill:#ff0000', font-size, font-family, font-weight, text-anchor. Colours are #hex, rgb() or basic names. A gradient fill is fill='url(#id)' with the gradient inside <defs>.
- NOT allowed (left out): script, style sheets, class, mask, use, image, links, animation tags. Animate the layer from JSON instead: "animations" on the layer's "position", "scale", "rotation" or "opacity".
- Draw on a simple grid such as 0 0 100 100 and build things from a few shapes: a head is a circle, a body is a rounded rect or a path, arms and legs are thick lines with stroke-linecap='round'. Keep it under about 40 shapes.
- To make a part move on its own (an arm, a wheel, a cloud), draw it as its own "svg" layer and animate that layer.

ANIMATION
"animations": [ { "target": id, "property": name, "easing": ${list(EASINGS)}, "loop": false, "keyframes": [ { "time": seconds, "value": ... } ] } ]
- target is an object id, a layer id, a shot id, or "camera".
- 3D objects can animate: ${list(OBJECT_PROPERTIES)}. Layers: ${list(LAYER_PROPERTIES)} (layer position is [x, y]; layer rotation is one number). Camera and shots: ${list(CAMERA_PROPERTIES)}.
- Keyframe times must not go backwards. Values: position, rotation, lookAt are [x, y, z]; quaternion is [x, y, z, w]; scale is a number or a list; color is "#rrggbb"; opacity is 0 to 1; visible is true or false; clip is a clip name.
- "easeIn" starts slow, "easeOut" ends slow, "easeInOut" does both, "step" jumps. Time is in seconds from the start of the scene.

PHYSICS (things that fall, bounce, slide, float or get pushed; it is worked out for you, so there is nothing to animate)
- Add "physics": { "body": ${list(PHYSICS_BODIES)}, "material": "wood", "velocity": [x, y, z] } to an object. "velocity" is its speed in metres per second at the start and is optional.
- "dynamic" moves by itself under gravity and collisions (a ball, a crate). "static" is fixed and solid (the floor, a wall, a table). "kinematic" is moved only by your own "animations" but is solid, so it can shove dynamic things (a moving platform, a bulldozer blade).
- Once anything is dynamic, everything solid collides on its own: catalogue models (measured from their own files), trees, cars, houses, characters, roads and every placed scatter model are solid with their natural material, and animated ones push what they hit. You only name "physics" on the things that should fall; a floor plane or road is solid automatically.
- Never animate the position or rotation of a dynamic object: the physics decides where it goes.
- Physics works on these types: ${PHYSICS_TYPES.join(", ")}. A cylinder, cone, capsule or ring acts like a box and a rock like a ball.
- 2D layers fall too: add "physics": { "body": "dynamic", "velocity": [x, y], "bounce": 0.35, "friction": 0.6 } to a character, animal, svg, image or text layer (pixels per second). Once a layer falls, every solid layer and the edges of the picture collide, and an animated layer is a moving platform.
- Weight comes from the material and the size, never from numbers you type. Materials: ${MATERIAL_NAMES.join(", ")}. A "foam" ball is light, an "iron" ball is heavy, "rubber" bounces, "ice" slides.
- A "water" object makes dynamic things float or sink by their material: wood, pine, foam and ice float; iron, steel, stone and lead sink.
- Do not write a "sim" field: Scene Studio works the motion out itself.

LOOK (art treatment, separate from dimension)
"look": { "preset": one of ${list(LOOK_PRESETS)}, "dimension": one of ${list(LOOK_DIMENSIONS)}, "lineWeight": ${LOOK_LINE_WEIGHT.min} to ${LOOK_LINE_WEIGHT.max}, "paper": one of ${list(PAPER_PRESETS)}, "wobble": 0 to 1, "onTwos": true or false }
${LOOK_PRESETS.map((p) => `- "${p}": ${LOOK_WORDS[p]}. Default dimension "${LOOK_PRESET_DEFAULTS[p].dimension}", lineWeight ${LOOK_PRESET_DEFAULTS[p].lineWeight}, paper "${LOOK_PRESET_DEFAULTS[p].paper}", wobble ${LOOK_PRESET_DEFAULTS[p].wobble}.`).join("\n")}
- Every art look is supported in 1D, 2D and 3D. "dimension" is never changed because of the chosen art preset.
- "paper" selects the drawing surface. "wobble" controls hand-drawn line movement; "onTwos" redraws the wobble every second frame.
- In 1D, only linework is drawn and fills are suppressed. In 2D, the camera is orthographic. In 3D, perspective and solid depth remain.
- "line" is the line-art treatment; choosing it does not prevent a 2D or 3D scene. Conversely, dimension "1d" makes output line-only even with pencil, ink or cartoon styling.
- Preserve the user's subjects, movement, colours and timing. Do not change the scene merely to satisfy an art preset.

MOTION (a one-word animation principle on an object; never write keyframes for these)
"motion": one of ${list(MOTION_PRESETS)}, on any object.
${MOTION_PRESETS.map((m) => `- "${m}": ${MOTION_WORDS[m]}.`).join("\n")}
- A motion works on top of the object's own "animations" or "physics", so a bouncing ball can also travel across the scene.

OBJECT TYPES (use exactly these names in "type"; extra settings go in "params")`);
  const drawnGenerators = GENERATORS.filter((g) => g.ready);
  for (const b of BUILDERS) {
    if (b.type === "generator" && drawnGenerators.length === 0) continue; // nothing to offer yet: never send a chatbot to a placeholder
    const bits = [`- "${b.type}": ${b.description}`];
    if (b.uses.length) bits.push(`  uses: ${b.uses.join(", ")}`);
    for (const p of b.params) bits.push(`  params.${fmtParam(p)}`);
    if (b.clips) bits.push(`  built-in clips: ${b.clips.join(", ")}`);
    out.push(bits.join("\n"));
  }
  if (drawnGenerators.length) out.push(`GENERATORS (for type "generator"; "generator" must be exactly one of these names, settings go in "params")\n${drawnGenerators.map((g) => [`- "${g.name}" (${g.dimensions.join(", ")}): ${g.description}`, ...g.params.map((p) => `    params.${fmtParam(p)}`)].join("\n")).join("\n")}\nA generator is drawn on a flat sheet standing in the world like a "plane": "size" is [width, height, 1] in metres (default [8, 4.5, 1]), "position" and "rotation" place it, and "color" tints it. Only these generators exist: never write code.`);
  out.push(`ASSETS YOU MAY USE: ASSET ADDRESSING AND SCENE REFERENCES (follow exactly)
Bundled manifest models:
  ${names(models)}
On-demand 3D model catalogue (${SCENE_STUDIO_ASSET_COUNT} indexed models; exact ids selected for this description):
  ${catalogueModels.map((asset) => asset.id + " — " + sceneStudioAssetLabel(asset) + " (" + asset.group + ")").join("\n  ") || "no catalogue match; omit the asset id and use a supported built-in shape instead"}
- Keep the two identifiers separate: "id" is your unique name for this instance inside this scene (for example "oak_tree_1"); "asset" is the exact library/file reference that supplies its geometry (for example "library/nature_batch2_0001_birchtree_1"). Never put a library id in the object's "id" field.
- For every visible 3D animal, plant, vehicle, piece of furniture, prop or scenery object with a matching catalogue entry, set that exact catalogue id in the object's "asset" field. A person is never a catalogue model: use a "character" layer (the character kit) for a drawn person, or a "character" object with appearance "params" for a person in a 3D world (the same character kit, standing in the world), and never put a library id in a person's "asset" field. Use the proper built-in "type" for its behaviour (for example "tree", "character", "car", "box") and put only that builder's supported values in "params". Use type "asset" when there is no more suitable built-in type; type "asset" requires an "asset" field.
- Catalogue ids must be copied exactly, including the "library/" prefix and lower-case spelling. Do not use a display label, shortened file name, guessed id, fabricated path or URL as an asset id.
- There are no human library models. The old "library/people_human_*" ids were removed and must not be used; a saved scene naming one falls back to the character kit. There is one human: the character kit (a "character" layer in 2D, a "character" object in a 3D world, facing front/back/left/right with walk and run actions), plus a human model the user uploads. The built-in figure generator draws the 1D / stylised 2D person.
- Models are loaded on demand only for objects that reference them. Reuse a model id for repeated instances, but give every instance a different object "id"; never put the entire catalogue into one scene.
- Use an uploaded file only by its exact filename from the list below. Do not invent an upload name or fetch remote content.
- Asset fields depend on the asset kind: GLB model -> object "asset"; image -> image layer "asset" or "billboard" object "asset"; texture -> "material.texture"; HDRI -> "environment.hdri"; sound -> "audio[].asset". Do not put audio or image filenames in a model object's "asset" field unless that is the actual uploaded model.
- Every "parent" must name an existing object "id". Every animation "target" must name an existing object, layer, shot or "camera". Every dialogue "speaker" must match the intended character/object id or "narrator". Do not reference a made-up id.
- Keep requested composition, scale, location, facing, actions and timing. Use "clip" only when its clip name is listed for that model; when a model has no verified clip, animate its root position/rotation instead of inventing a clip.
Skies (environment "hdri"):
  ${names(hdris)}
Sounds (for "audio"):
  ${names(audio)}
Uploaded by the person:
  ${options.uploads?.length ? options.uploads.join("\n  ") : "none"}
If no listed model matches, use a supported built-in type or an exact uploaded asset instead.

MAKING IT LOOK GOOD
- Cinematic night scene: environment "night", fog density 0.03 to 0.06, post bloom 0.5 to 0.9, vignette 0.3 to 0.5, grain 0.15 to 0.3, contrast about 1.15, saturation about 0.85, camera shake amount 0.2 to 0.4.
- Bright friendly scene: environment "day" or "sunset", bloom 0.2, saturation 1.1.
- Use "shots" to cut between a wide view and close-ups every 2 to 4 seconds. Animate each shot's position slowly (a push-in) with "easeOut".
- Hand-drawn pencil explainer: look { "preset": "pencil" }, a few simple objects, "motion": "bounce" or "anticipate" on the characters, no sky.
- Funny cartoon: look { "preset": "cartoon" }, bright colours, "motion": "bounce" and "squash" on the main objects.
- Maths or lesson video: look { "preset": "flat" } with "generator" objects (graph, numberLine, chart, title, lowerThird) and a light background.
- Put captions near the lower third: placement "bottomCenter", anchorY about 0.78, wordsPerGroup 3.
- Add "audio" ambience (rain, music) quietly (volume 0.3 to 0.5) under speech.

${joined ? "" : `${DO_LISTS()}\n\n`}${mediaInstructions("full", options.uploads)}

${joined ? "" : `EXAMPLE (3D)
${code(EXAMPLE_3D, true)}

EXAMPLE (2D)
${code(EXAMPLE_2D, true)}

`}EXAMPLE (2D drawing with SVG and depth)
${code(EXAMPLE_SVG, !joined)}

EXAMPLE (hand-drawn pencil look)
${code(EXAMPLE_PENCIL, !joined)}

Now wait for the person to describe the scene they want.`);
  return out.join("\n");
}

// ---- the quick start: a fixed route to a valid scene ---------------------------------------------------------------

/** A story worked example: people and an animal say what they do, and the app works out how. */
export const COMPACT_STORY = {
  version: SCENE_FORMAT_VERSION,
  settings: { width: 1280, height: 720, background: "#cfe8ff" },
  layers: [
    { id: "grass", type: "rect", plane: "back", position: [640, 690], size: [1280, 100], color: "#8fbf6a" },
    { id: "ada", type: "character", character: { sex: "female", age: 28 }, do: [{ enter: "left" }, "wave", { say: "Hi Ben!" }, { say: "Look at this.", mood: "happy" }, { walkTo: "right" }, "cheer"] },
    { id: "ben", type: "character", character: { sex: "male", age: 34 }, do: [{ say: "Hello Ada." }, { say: "What is it?" }, "think"] },
    { id: "rex", type: "animal", animal: "dog", position: [1150, 650], size: [220, 180], do: [{ wait: 6 }, { say: "Woof!" }] },
  ],
} as const;

/** How people and animals are written, for every model: what they do, in order. */
const DO_WORDS = GESTURE_NAMES.filter((n) => n !== "talk" && n !== "idle").map((n) => `"${n}"`).join(", ");
const DO_LISTS = () => `PEOPLE AND ANIMALS: SAY WHAT THEY DO (for every scene with people or animals)
Give each one a "do" list of steps, in order. The app animates walking, gestures, mouths, turns to talk, facing, timing and length. Do not write keyframes, "dialogue" or "duration".
STORY EXAMPLE
${code(COMPACT_STORY)}
- Steps: { "say": "words" }, { "enter": "left" }, { "exit": "right" }, { "walkTo": 640 }, { "runTo": "right" }, { "wait": 2 }, { "face": "left" }, { "mood": "happy" }.
- "walkTo" and "runTo" take a number across the picture, [x, y], "left", "center", "right", "offLeft", "offRight" or another one's id. In 3D: a number (x) or [x, z] in metres.
- One word is a step too: ${DO_WORDS}. To set how long: { "wave": 3 }. "face" takes left, right, front, back or an id; "mood" takes happy, sad, surprised, angry or neutral.
- Lines are spoken in turns: everyone's first "say", then everyone's second. Add "wait" for a pause.
- A person is a "character" layer with "character": { "sex": "female" or "male", "age": 30 }. An animal is an "animal" layer with "animal": "dog"; animals walk, run, wait and speak. Leave "position" out to stand them side by side, or give [x, y] where the feet are.
- A car or ball layer moves too: "do": [ { "walkTo": "right" } ].`;

/** 1D worked example for the quick start: a curve drawn on axes. */
export const COMPACT_1D = {
  version: SCENE_FORMAT_VERSION,
  settings: { width: 1280, height: 720, duration: 6, background: "#ffffff" },
  look: { preset: "flat", dimension: "1d" },
  camera: { type: "orthographic", position: [0, 0, 10], lookAt: [0, 0, 0] },
  objects: [{ id: "plot", type: "generator", generator: "graph", position: [0, 0, 0], size: [10, 5.6, 1], params: { expression: "x^2 - 3", xMin: -4, xMax: 4, yMin: -4, yMax: 10, yStep: 2, draw: 3 } }],
} as const;

/** 2D worked example for the quick start: a drawing made of SVG shapes, with a title. */
export const COMPACT_2D = {
  version: SCENE_FORMAT_VERSION,
  settings: { width: 1280, height: 720, duration: 4, background: "#bfe6ff" },
  look: { preset: "flat", dimension: "2d" },
  layers: [
    { id: "sun", type: "svg", position: [1000, 140], size: [160, 160], svg: "<svg viewBox='0 0 100 100'><circle cx='50' cy='50' r='34' fill='#ffd23f'/></svg>" },
    { id: "house", type: "svg", position: [400, 470], size: [360, 300], svg: "<svg viewBox='0 0 120 100'><rect x='15' y='45' width='90' height='50' fill='#e4572e'/><polygon points='5,48 60,8 115,48' fill='#7a3b1d'/><rect x='50' y='62' width='20' height='33' fill='#ffe8c2'/></svg>" },
    { id: "title", type: "text", text: "Our house", position: [640, 80], font: "display", fontSize: 72, color: "#ffffff", strokeColor: "#2f3b52", strokeWidth: 6 },
  ],
  animations: [{ target: "sun", property: "position", easing: "easeInOut", keyframes: [{ time: 0, value: [1000, 140] }, { time: 4, value: [1000, 110] }] }],
} as const;

/** 2.5D worked example for the quick start: far hills, a near tree, a camera that drifts right. */
export const COMPACT_25D = {
  version: SCENE_FORMAT_VERSION,
  settings: { width: 1280, height: 720, duration: 5, background: "#bfe6ff" },
  look: { preset: "flat", dimension: "2d" },
  camera: { position: [0, 0, 10], lookAt: [0, 0, 0] },
  layers: [
    { id: "hills", type: "svg", depth: 0.8, position: [640, 450], size: [1500, 540], svg: "<svg viewBox='0 0 200 72'><path d='M0 72 L0 40 Q50 6 100 38 T200 34 L200 72 Z' fill='#8fbf6a'/></svg>" },
    { id: "tree", type: "svg", depth: 0.2, position: [800, 470], size: [260, 420], svg: "<svg viewBox='0 0 60 100'><rect x='26' y='60' width='8' height='40' fill='#7a3b1d'/><circle cx='30' cy='36' r='28' fill='#2f8f4e'/></svg>" },
  ],
  animations: [{ target: "camera", property: "position", keyframes: [{ time: 0, value: [0, 0, 10] }, { time: 5, value: [3, 0, 10] }] }],
} as const;

/** 3D worked example for the quick start: a tuned character in a meadow with trees from the real model pack. */
export const COMPACT_3D = {
  version: SCENE_FORMAT_VERSION,
  settings: { width: 1280, height: 720, duration: 6, background: "#bfe6ff" },
  camera: { position: [0, 1.5, 6], lookAt: [0, 1, 0], fov: 40 },
  environment: { preset: "day" },
  objects: [
    { id: "ground", type: "plane", color: "#6f9f52", size: [600, 600, 1], rotation: [-90, 0, 0], params: { surface: "grass", relief: 4 } },
    { id: "trees", type: "scatter", params: { kit: "birch", count: 14, innerRadius: 9, outerRadius: 60, arc: 200, avoid: [0, 0, 3] } },
    { id: "boy", type: "character", position: [-2, 0, 0], params: { height: 1.3, sex: "male", age: "child", top: "tshirt", shirt: "#e4572e", hairColor: "#5a3a1a", chest: 1.1, appearanceKeys: ["shirt", "hairColor"] }, do: [{ walkTo: 1 }, "wave", { say: "Hello!" }] },
  ],
} as const;

/** The first sentence of a description, cut short, for the quick start's list of object types. */
const brief = (text: string, max = 78): string => {
  const first = text.split(/(?<=[.!?])\s/)[0].trim();
  return first.length <= max ? first : `${first.slice(0, max - 1).trimEnd()}…`;
};

/**
 * The quick start of the AI instructions: it leaves out everything optional and gives any model a fixed route: pick one kind, copy its
 * skeleton, change the values. The rules that are broken most often (JSON slips, lists, units, SVG quotes) are stated first, and the app
 * repairs the slips it can (repair-scene.ts).
 * Examples are the same objects a test checks against the validator, so this text cannot drift from what the app accepts.
 */
export function buildCompactAiInstructions(options: InstructionOptions = {}, joined = false): string {
  const types = BUILDERS.filter((b) => b.type !== "generator" && b.type !== "group" && b.type !== "scatter").map((b) => `- "${b.type}": ${brief(b.description)}`);
  const generators = GENERATORS.filter((g) => g.ready).map((g) => g.name);
  const catalogue = searchSceneStudioAssets(options.assetQuery?.trim() || "human tree animal", 8).map((asset) => `${asset.id} (${sceneStudioAssetLabel(asset)})`);
  const code = (value: unknown) => `\`\`\`json\n${JSON.stringify(value)}\n\`\`\``;
  return [
    `You turn a description into ONE scene for Scene Studio, written as JSON. Answer with one code block of JSON and then one short sentence. Nothing else. Do not ask questions: choose something sensible.`,
    `RULES (the app refuses the scene if you break these)
1. Double quotes on every name and every piece of text. No comments. No trailing commas.
2. Numbers are plain numbers: 90, not "90°" or "90 degrees". Times are seconds.
3. A point is a list: [x, y, z] in 3D, [x, y] in 2D. Never {"x": 1}.
4. Colours are "#rrggbb".
5. Every object and layer has a unique "id": letters, digits, _ or - only, starting with a letter. No spaces.
6. Never write code. Never use web addresses. Only use the names listed here.
7. At most ${LIMITS.maxObjects} objects, ${LIMITS.maxLayers} layers, ${LIMITS.maxDurationSeconds} seconds. Also at most ${LIMITS.maxShots} shots, ${LIMITS.maxDialogueLines} dialogue lines, ${LIMITS.maxFps} fps, ${LIMITS.maxKeyframesPerTrack} keyframes per animation, text up to ${LIMITS.maxTextLength} characters.`,
    DO_LISTS(),
    `STEP 1 - PICK ONE KIND, then copy its example below and change the values. Leave out anything you do not need.
- 1D: a line, numbers, a graph.  Use "objects" with type "generator".  Generators: ${generators.join(", ")}.
- 2D: a flat picture, a poster, a cartoon, a diagram.  Use "layers"; draw things as "svg" layers.
- 2.5D: a flat picture with depth.  2D layers each with "depth" (0 nearest to 1 far), and animate the "camera" "position".
- 3D: a world with people, animals, trees and rooms.  Use "objects".
- A story or a conversation: copy the STORY EXAMPLE above.
- Photos, videos, music or voice recordings the person added: use a "sequence" (see PHOTOS AND VIDEOS below). It can be mixed with any of the above.`,
    `1D EXAMPLE\n${code(COMPACT_1D)}`,
    `2D EXAMPLE\n${code(COMPACT_2D)}`,
    `2.5D EXAMPLE: layers with "depth" and a camera that drifts (near layers slide more)\n${code(COMPACT_25D)}`,
    `3D EXAMPLE\n${code(COMPACT_3D)}`,
    `SVG RULES (for "svg" layers)
- Write the drawing on ONE line inside "svg" and use SINGLE quotes for every attribute inside it, never double quotes.
- Always give a viewBox, like viewBox='0 0 100 100'. The picture is fitted and centred in the layer's "size".
- Use only: path, rect, circle, ellipse, line, polyline, polygon, text, g, linearGradient, radialGradient, stop, clipPath, pattern, filter (feDropShadow, feGaussianBlur). Use fill, stroke, stroke-width, opacity and transform. No script, style, mask, image or use.
- Build things from simple shapes: a head is a circle, a body is a rect, arms and legs are thick lines with stroke-linecap='round'.
- Something that moves on its own is its own "svg" layer, moved by "animations".`,
    `ANIMATION: "animations": [{ "target": "id", "property": "position", "easing": "easeInOut", "keyframes": [{ "time": 0, "value": [0, 0, 0] }, { "time": 4, "value": [3, 0, 0] }] }]
- Properties: position, rotation (degrees), scale, opacity, color, visible. For layers, position is [x, y]. For the camera, target is "camera".
- Keyframe times must go up, never back.`,
    `3D RULES
- Metres. +Y is up. The ground is y = 0. A person is about 1.75 m tall. The camera looks down -Z, so put it at a positive z.
- Always add a ground: { "type": "plane", "rotation": [-90, 0, 0], "size": [600, 600, 1] }. Add "scatter" objects for trees, rocks and grass ("kit": pine, birch, oak, palm, bush, grass, flowers, rock, cactus, cloud).
- A person is { "type": "character", "params": { "height": 1.75, "sex": "female", "age": "adult", "top": "tshirt", "shirt": "#e4572e", "hairColor": "#222222", "appearanceKeys": ["shirt", "hairColor"] }, "do": [ ... ] }. Never a library model: there are no human library models. Change the body with chest, waist, hips, legLength, torsoLength, armLength, shoulderWidth, headSize (1 is normal, 1.3 is bigger, 0.8 is smaller). A giant has a big "height". "bottom" can be trousers, shorts, skirt or gown.`,
    mediaInstructions(joined ? "joined" : "short", options.uploads),
    // joined with the full reference, the lists are there once, not twice
    joined ? "" : `OBJECT TYPES (use exactly these names in "type"; settings go in "params")\n${types.join("\n")}`,
    joined || !catalogue.length ? "" : `MODELS you may put in an object's "asset" field:\n  ${catalogue.join("\n  ")}`,
    `Now wait for the person to describe the scene they want.`,
  ]
    .filter((part) => part !== "")
    .join("\n\n");
}

const WAIT_LINE = /\n*Now wait for the person to describe the scene they want\.\s*$/;

/**
 * The one set of AI instructions, for every model: a quick start (the rules and a worked example for each kind of scene), then the full
 * reference (every option, type and asset). Both are built by the functions above, so each stays accurate; this only joins them under
 * one heading and one closing line. Nothing in the text names a kind of model: every model gets the same file.
 */
export function buildCombinedAiInstructions(options: InstructionOptions = {}): string {
  const quick = buildCompactAiInstructions(options, true).replace(WAIT_LINE, "");
  const full = buildAiInstructions(options, true).replace(WAIT_LINE, "");
  return [
    `SCENE STUDIO: INSTRUCTIONS FOR THE AI`,
    `HOW TO USE THESE INSTRUCTIONS
- Give the WHOLE file to the AI, then describe the scene (or the story told with your photos and videos).
- The AI answers with one JSON code block and one short sentence.
- Section 1, QUICK START, has the rules and a worked example for every kind of scene. Section 2, FULL REFERENCE, lists every option, type and asset. Follow section 1, and look in section 2 for any detail section 1 does not cover. If the two ever seem to differ, the rules in section 1 win.`,
    `================ 1. QUICK START ================\n\n${quick}`,
    `================ 2. FULL REFERENCE ================\n\n${full}`,
    `Now wait for the person to describe the scene they want.`,
  ].join("\n\n");
}

const MAX_ECHO_CHARS = 60_000;

/**
 * The "Copy fix request" text: tells a chatbot exactly what was wrong, in plain words, with paths and fixes,
 * so it can send back a corrected scene. Warnings are listed separately and never block.
 */
export function buildFixRequest(issues: readonly SceneIssue[], sceneText: string): string {
  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");
  const line = (i: SceneIssue, n: number) => `${n}. At ${i.path}: ${i.message} Fix: ${i.fix}`;
  const parts: string[] = [];
  parts.push(errors.length ? `Scene Studio could not use your scene. It found ${errors.length} problem${errors.length === 1 ? "" : "s"}. Please fix ${errors.length === 1 ? "it" : "them"} and reply with the complete corrected JSON in one code block, nothing else.` : `Scene Studio can use your scene, but it has ${warnings.length} thing${warnings.length === 1 ? "" : "s"} worth fixing. Reply with the complete corrected JSON in one code block, nothing else.`);
  if (errors.length) parts.push(`PROBLEMS\n${errors.map((e, i) => line(e, i + 1)).join("\n")}`);
  if (warnings.length) parts.push(`${errors.length ? "ALSO FIX THESE NOTES" : "NOTES"}\n${warnings.map((w, i) => line(w, i + 1)).join("\n")}`);
  parts.push(sceneText.length <= MAX_ECHO_CHARS ? `YOUR SCENE\n${sceneText.trim()}` : `YOUR SCENE is too long to repeat here; use the one earlier in this conversation.`);
  return parts.join("\n\n");
}
