import type {
  CAMERA_PROPERTIES,
  CAMERA_TYPES,
  CAPTION_PLACEMENTS,
  CAPTION_STYLES,
  EASINGS,
  ENVIRONMENT_PRESETS,
  EXPORT_FORMATS,
  FONTS,
  LAYER_PLANES,
  LAYER_PROPERTIES,
  LAYER_TYPES,
  LIGHT_TYPES,
  LOOK_DIMENSIONS,
  LOOK_PRESETS,
  MOTION_PRESETS,
  OBJECT_PROPERTIES,
  PAPER_PRESETS,
  PHYSICS_BODIES,
  QUALITIES,
  ROTATION_ORDERS,
  TONE_MAPPINGS,
  VISEMES,
} from "./constants.ts";
import type { SceneMedia, SceneSequence } from "./media-types.ts";

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];
/** Quaternion [x, y, z, w], always unit length after validation (glTF convention). */
export type Vec4 = [number, number, number, number];
export type Easing = (typeof EASINGS)[number];
export type Quality = (typeof QUALITIES)[number];
/** A flat list of numbers or short text (v1.1), for generators: marks on a number line, a data series. */
export type ParamList = readonly (string | number)[];
export type ParamValue = string | number | boolean | ParamList;
export type TrackValue = number | Vec2 | Vec3 | Vec4 | string | boolean;

/**
 * 3D coordinate system — the glTF 2.0 / three.js convention (also stated in the chatbot prompt template):
 * right-handed, +Y up, units are metres, cameras look down their local -Z, a model's front faces +Z.
 * Rotations: either `quaternion` [x, y, z, w] (glTF native) or Euler `rotation` in degrees with an explicit
 * `rotationOrder` (default "XYZ", the Blender and three.js default). Positive angles are counter-clockwise
 * looking down the axis toward the origin (right-hand rule). Babylon renders with useRightHandedSystem = true.
 * 2D layers use the Lottie/SVG/canvas convention instead: pixels, origin top-left, +y down, clockwise degrees.
 */
export interface SceneSettings {
  width: number;
  height: number;
  fps: number;
  /** Seconds. Scene time is always frame / fps, never the wall clock. */
  duration: number;
  background: string;
  /** Seed for any randomness a builder uses, so every frame is reproducible. */
  seed: number;
}

export interface SceneCamera {
  type: (typeof CAMERA_TYPES)[number];
  position: Vec3;
  lookAt: Vec3;
  /** Vertical field of view in degrees (perspective only). */
  fov: number;
  /** Deterministic handheld shake. amount 0 = steady. */
  shake: { amount: number; speed: number };
}

/** A camera that takes over from `start` seconds until the next shot starts (a hard cut). */
export interface SceneShot extends SceneCamera {
  id: string;
  start: number;
}

export interface MaterialSettings {
  metallic: number;
  roughness: number;
  emissive?: string;
  emissiveIntensity: number;
  /** Texture asset name (library or uploaded image). */
  texture?: string;
  doubleSided: boolean;
}

export interface SceneEnvironment {
  preset: (typeof ENVIRONMENT_PRESETS)[number];
  /** Image-based lighting strength. */
  intensity: number;
  /** Optional HDRI asset (library or uploaded). Overrides the preset's lighting image. */
  hdri?: string;
  /** Draw the environment as the sky instead of the flat background colour. */
  skybox: boolean;
  fog: { color: string; density: number };
}

/** Post-processing, kept flat and bounded so chatbots get it right. 0 / 1 values leave the picture unchanged. */
export interface ScenePost {
  bloom: number;
  bloomThreshold: number;
  vignette: number;
  grain: number;
  /** Depth-of-field blur strength; 0 is off. */
  depthOfField: number;
  /** Distance in metres that stays sharp when depthOfField is on. */
  focusDistance: number;
  toneMapping: (typeof TONE_MAPPINGS)[number];
  exposure: number;
  contrast: number;
  saturation: number;
}

export interface LayerCharacter {
  sex: "female" | "male";
  age: number;
  heightCm?: number;
  weight: number;
  muscle: number;
  skin: number | string;
  hair: string;
  outfit: "casual" | "suit";
  color: string;
  trousers: string;
  accent: string;
  beard: boolean;
  look: string;
  cartoon?: string;
  timeline?: { at: number; action: LayerCharacter["action"]; expression?: LayerCharacter["expression"] }[];
  /** Which way the person faces over time; moving still turns them the way they go. */
  turns?: { at: number; facing: "front" | "back" | "left" | "right" }[];
  pushes?: { at: number; force: number }[];
  wind?: number;
  shape?: Record<string, number | string | boolean>;
  face?: Record<string, number | string | boolean>;
  wear?: Record<string, number | string | boolean>;
  style?: Record<string, number | string | boolean>;
  action: import("./character-kit/motion.ts").Action | "run";
  /** Which way the person faces; walk/run and physics movement face sideways automatically unless set. */
  facing?: "front" | "back" | "left" | "right";
  expression: "neutral" | "happy" | "sad" | "surprised" | "angry";
}

export interface SceneLayer {
  id: string;
  type: (typeof LAYER_TYPES)[number];
  plane: (typeof LAYER_PLANES)[number];
  /** Pixels, origin top-left. */
  position: Vec2;
  /** Width and height in pixels. */
  size: Vec2;
  /** Point inside the layer that position, scale and rotation act around, as 0..1 fractions. */
  anchor: Vec2;
  scale: Vec2;
  /** Clockwise degrees. */
  rotation: number;
  opacity: number;
  /** Seconds the layer is on screen. */
  start: number;
  end: number;
  visible: boolean;
  color?: string;
  text?: string;
  font: (typeof FONTS)[number];
  fontSize: number;
  strokeColor?: string;
  strokeWidth: number;
  asset?: string;
  /** `svg` layers: the picture, as SVG text (a safe subset, see svg-subset.ts). */
  svg?: string;
  /** `animal` layers: a ready-made animal from the kits (kits/animals.ts). */
  animal?: string;
  variant?: string;
  coat?: string;
  pose?: string;
  look?: string;
  turn?: number;
  /** `character` layers: a person drawn by the character kit, standing with the feet at `position`. */
  character?: LayerCharacter;
  /** 2.5D parallax: 0 = nearest (slides most when the camera moves) to 1 = infinitely far (never moves). Unset = pinned to the picture. */
  depth?: number;
  /** Marks the layer as part of the 2D physics simulation (falling, bouncing, landing on other layers). */
  physics?: LayerPhysicsSettings;
}

/** 2D layer physics, in picture pixels. Once any layer is dynamic, every solid layer and the picture edges collide. */
export interface LayerPhysicsSettings {
  body: (typeof PHYSICS_BODIES)[number];
  /** Pixels per second when the simulation starts. */
  velocity: Vec2;
  /** Pixels per second squared, downward. */
  gravity: number;
  /** 0 (lands dead) to 1 (bounces back to the same height). */
  bounce: number;
  /** 0 (ice) to 1 (grips): how fast sideways sliding dies on a surface. */
  friction: number;
}

/** A sound laid out along the time axis (works in any scene; 1D content is line-based, see `look.preset = "line"`). */
export interface AudioTrack {
  id: string;
  asset: string;
  start: number;
  volume: number;
  loop: boolean;
}

export interface SceneLight {
  type: (typeof LIGHT_TYPES)[number];
  intensity: number;
  color: string;
  /** point lights only */
  position: Vec3;
  /** sun lights only: direction the light travels */
  direction: Vec3;
}

export interface SceneObject {
  id: string;
  /** Builder type name. Unknown types fall back at build time, not here. */
  type: string;
  rotationOrder: (typeof ROTATION_ORDERS)[number];
  /** When present it wins over `rotation`. */
  quaternion?: Vec4;
  material?: MaterialSettings;
  /** Initial animation clip name from a GLB (e.g. "Swim"). Switch later with a "clip" track. */
  clip?: string;
  clipSpeed: number;
  asset?: string;
  style?: string;
  color?: string;
  text?: string;
  size?: Vec3;
  params: Record<string, ParamValue>;
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
  visible: boolean;
  opacity: number;
  parent?: string;
  /** v1.1: which built-in generator draws this object (type "generator"). Settings go in `params`. */
  generator?: string;
  /** v1.1: a named animation principle that expands into keyframes. */
  motion?: (typeof MOTION_PRESETS)[number];
  /** v1.1: marks the object as part of the physics simulation. */
  physics?: PhysicsSettings;
}

/** v1.1. `material` is a name from the physics material table (lower-case); the table itself lives with the physics code. */
export interface PhysicsSettings {
  body: (typeof PHYSICS_BODIES)[number];
  material: string;
  /** Metres per second when the simulation starts. */
  velocity: Vec3;
}

/** v1.1: the baked physics file that goes with the scene (a binary sidecar, because 1 MB of JSON cannot hold per-frame transforms). */
export interface SimReference {
  file: string;
  /** 64 lower-case hex characters; a sidecar whose hash differs is never used. */
  sha256: string;
}

/** v1.1: how the whole scene is drawn. Always present after validation. */
export interface SceneLook {
  preset: (typeof LOOK_PRESETS)[number];
  dimension: (typeof LOOK_DIMENSIONS)[number];
  /** Pixels at a frame height of 1080, scaled with the frame. */
  lineWeight: number;
  paper: (typeof PAPER_PRESETS)[number];
  /** Hand-drawn line wobble, 0 (none) to 1 (very shaky). */
  wobble: number;
  /** Redraw the wobble only every second frame, like hand-drawn animation. */
  onTwos: boolean;
}

export interface Keyframe {
  time: number;
  value: TrackValue;
  easing?: Easing;
}

export interface AnimationTrack {
  /** An object id, a layer id, a shot id, or "camera". */
  target: string;
  property: (typeof OBJECT_PROPERTIES)[number] | (typeof CAMERA_PROPERTIES)[number] | (typeof LAYER_PROPERTIES)[number];
  easing: Easing;
  loop: boolean;
  keyframes: Keyframe[];
}

/** v1.1: one spoken word, in seconds from the start of its dialogue line. */
export interface DialogueWord {
  text: string;
  start: number;
  end: number;
}

/** v1.1: a mouth shape held for a while, in seconds from the start of its dialogue line. */
export interface DialogueViseme {
  viseme: (typeof VISEMES)[number];
  start: number;
  end: number;
}

export interface DialogueLine {
  speaker: string;
  text: string;
  /** Seconds from scene start. */
  start: number;
  /** v1.1: real word timing, written by the voice engine when speech is baked. Absent means "estimate from the text". */
  words?: DialogueWord[];
  /** v1.1: real mouth shapes, written by the voice engine when speech is baked. */
  visemes?: DialogueViseme[];
}

export interface VoiceSetting {
  voice: string;
  speed: number;
}

export interface CaptionSettings {
  enabled: boolean;
  style: (typeof CAPTION_STYLES)[number];
  placement: (typeof CAPTION_PLACEMENTS)[number];
  highlightColor: string;
  wordsPerGroup: number;
  /** Vertical position of the caption block for bottomCenter placement, as a fraction of frame height from the top. */
  anchorY: number;
  /** Multiplier on the automatic caption font size. */
  fontScale: number;
  speakerColors: Record<string, string>;
}

export interface ExportSettings {
  format: (typeof EXPORT_FORMATS)[number];
  quality: Quality;
}

/** A fully defaulted, validated scene. Every optional field has a value. */
export interface Scene {
  version: string;
  settings: SceneSettings;
  camera: SceneCamera;
  shots: SceneShot[];
  lights: SceneLight[];
  environment: SceneEnvironment;
  post: ScenePost;
  objects: SceneObject[];
  layers: SceneLayer[];
  audio: AudioTrack[];
  animations: AnimationTrack[];
  dialogue: DialogueLine[];
  voices: Record<string, VoiceSetting>;
  captions: CaptionSettings;
  export: ExportSettings;
  /** v1.1: how the scene is drawn. Scenes without a `look` block get the realistic look. */
  look: SceneLook;
  /** v1.1: the baked physics file, when the scene has one. */
  sim?: SimReference;
  /** Optional: the photos, clips and sounds the scene may use, by short id (media-types.ts). */
  media?: SceneMedia[];
  /** Optional: what is shown and heard, beat by beat, from those files (media-types.ts). */
  sequence?: SceneSequence;
}

export type IssueSeverity = "error" | "warning";

/** Plain-words problem report. `fix` is written so it can be pasted back to a chatbot. */
export interface SceneIssue {
  severity: IssueSeverity;
  /** Stable machine code, e.g. "unknown-field". */
  code: string;
  /** JSON path such as `$.objects[2].position`. */
  path: string;
  message: string;
  fix: string;
}

export interface ValidationResult {
  ok: boolean;
  /** Present only when ok is true. */
  scene: Scene | null;
  issues: SceneIssue[];
}

export interface ValidateOptions {
  /** Builder registry type names. When given, other types produce a fallback warning. */
  knownTypes?: readonly string[];
}
