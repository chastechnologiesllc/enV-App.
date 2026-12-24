/**
 * Scene Studio scene format — shared constants.
 *
 * Status: DRAFT. The format stays a draft until the owner approves
 * the JSON Schema (apps/shared/scene-studio/scene-v1.schema.json). Kotlin and
 * Swift ports must mirror these values; a test keeps the JSON Schema and this
 * file in step.
 *
 * Version 1.1 only ADDS optional fields to 1.0 (look, generator objects, motion presets, physics and sim, speech
 * timing), so every 1.0 scene is still valid and unchanged. Version 1.0 scenes are read without any warning.
 */
export const SCENE_FORMAT_VERSION = "1.1";
export const SCENE_SCHEMA_LOCKED = false;

/** Limits are assumptions chosen for low-end Android phones; owner may tune them. */
export const LIMITS = {
  maxJsonBytes: 1_048_576,
  maxObjects: 200,
  maxLights: 8,
  maxLayers: 100,
  maxShots: 50,
  maxAudioTracks: 16,
  /** Photos, clips and sounds a scene may list, and the beats of its sequence (media-types.ts). Held by id, so the count is not what costs memory. */
  maxMedia: 2000,
  maxBeats: 2000,
  maxAnimations: 400,
  maxKeyframesPerTrack: 500,
  maxDialogueLines: 200,
  maxTextLength: 500,
  /** A 2D `svg` layer's drawing, as SVG text (see svg-subset.ts). */
  maxSvgLength: 60_000,
  maxParams: 32,
  maxDurationSeconds: 300,
  maxFps: 60,
  maxFrames: 9000,
  minDimension: 64,
  maxDimension: 4096,
  maxCoordinate: 10_000,
  maxIdLength: 64,
  /** Speech timing a dialogue line may carry (v1.1), so one very long line cannot fill the 1 MB of JSON. */
  maxWordsPerLine: 120,
  maxVisemesPerLine: 600,
  maxNameLength: 32,
  /** v1.1: a parameter may be a flat list (marks on a number line, a data series), kept short and simple. */
  maxParamListItems: 100,
  maxParamListItemLength: 64,
} as const;

export const EASINGS = ["linear", "easeIn", "easeOut", "easeInOut", "step"] as const;
/** 3D object tracks. "quaternion" is glTF-native (slerp); "clip" switches a GLB animation clip (step). */
export const OBJECT_PROPERTIES = ["position", "rotation", "quaternion", "scale", "color", "opacity", "visible", "clip"] as const;
/** Tracks for the base camera and for every shot. */
export const CAMERA_PROPERTIES = ["position", "lookAt", "fov"] as const;
/** 2D layer tracks (pixels, origin top-left, +y down, rotation clockwise degrees). */
export const LAYER_PROPERTIES = ["position", "scale", "rotation", "opacity", "color", "visible"] as const;
/**
 * Euler rotation orders, as named by three.js and Blender ("XYZ" is the default of both).
 * "XYZ" means R = Rx · Ry · Rz, i.e. a vector is rotated about Z first, then Y, then X (extrinsic axes).
 */
export const ROTATION_ORDERS = ["XYZ", "XZY", "YXZ", "YZX", "ZXY", "ZYX"] as const;
export const ENVIRONMENT_PRESETS = ["studio", "day", "sunset", "night", "overcast", "none"] as const;
export type EnvironmentPresetName = (typeof ENVIRONMENT_PRESETS)[number];
export const TONE_MAPPINGS = ["aces", "neutral", "none"] as const;
export const LAYER_TYPES = ["solid", "rect", "ellipse", "text", "image", "svg", "animal", "character"] as const;
export const LAYER_PLANES = ["front", "back"] as const;
export const FONTS = ["sans", "serif", "display", "mono"] as const;
export const LIGHT_TYPES = ["sun", "ambient", "point"] as const;
export const CAMERA_TYPES = ["perspective", "orthographic"] as const;
export const CAPTION_STYLES = ["pop", "classic"] as const;
export const CAPTION_PLACEMENTS = ["belowSpeaker", "bottomCenter"] as const;
export const EXPORT_FORMATS = ["mp4", "webm"] as const;
export const QUALITIES = ["low", "medium", "high"] as const;

/** Reserved animation target for the scene camera. Objects, layers and shots may not use this id. */
export const CAMERA_TARGET = "camera";
export const ID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]*$/;

// ---- version 1.1 ---------------------------------------------------------------------------------------------------

/** How a scene is drawn (the scene-level `look` block). A look is a way of drawing the same scene, not a different scene. */
export const LOOK_PRESETS = ["realistic", "cartoon", "pencil", "ink", "flat", "line"] as const;
/** Scene dimension is independent of artistic look: 1d is line-only, 2d is orthographic, 3d is perspective. */
export const LOOK_DIMENSIONS = ["1d", "2d", "3d"] as const;
export const PAPER_PRESETS = ["none", "white", "cream", "grey", "kraft"] as const;

export type LookPresetName = (typeof LOOK_PRESETS)[number];
export type LookDimensionName = (typeof LOOK_DIMENSIONS)[number];

/**
 * Default artistic treatment for each look. The look and scene dimension are independent: every look is supported in
 * 1d, 2d and 3d. Dimension controls spatial presentation; the preset controls mark-making and shading.
 * `lineWeight` is in pixels at a frame height of 1080 and scales with the frame. These values are design choices, not
 * measurements; Kotlin and Swift must give the same numbers (apps/shared/scene-studio/v1-1-vectors.json).
 */
export const LOOK_PRESET_DEFAULTS: Record<LookPresetName, { dimension: LookDimensionName; allowed: readonly LookDimensionName[]; lineWeight: number; paper: (typeof PAPER_PRESETS)[number]; wobble: number; onTwos: boolean }> = {
  realistic: { dimension: "3d", allowed: ["1d", "2d", "3d"], lineWeight: 2, paper: "none", wobble: 0, onTwos: false },
  cartoon: { dimension: "3d", allowed: ["1d", "2d", "3d"], lineWeight: 4, paper: "none", wobble: 0, onTwos: false },
  pencil: { dimension: "2d", allowed: ["1d", "2d", "3d"], lineWeight: 2, paper: "cream", wobble: 0.4, onTwos: true },
  ink: { dimension: "2d", allowed: ["1d", "2d", "3d"], lineWeight: 4, paper: "white", wobble: 0.25, onTwos: true },
  flat: { dimension: "2d", allowed: ["1d", "2d", "3d"], lineWeight: 2, paper: "none", wobble: 0, onTwos: false },
  line: { dimension: "1d", allowed: ["1d", "2d", "3d"], lineWeight: 3, paper: "none", wobble: 0, onTwos: false },
};
export const LOOK_LINE_WEIGHT = { min: 0.5, max: 12 } as const;

/** Named animation principles that expand into keyframes (so a small model does not have to write dozens). */
export const MOTION_PRESETS = ["bounce", "squash", "stretch", "anticipate"] as const;

/** Physics bodies. dynamic: moved by the simulation. static: never moves (floors, walls). kinematic: follows its animation tracks and pushes dynamic bodies. */
export const PHYSICS_BODIES = ["dynamic", "static", "kinematic"] as const;
/** The material used when `physics.material` is left out. The material table itself lives with the physics code. */
export const DEFAULT_PHYSICS_MATERIAL = "default";

/**
 * Built-in generators: content that code prints, the same output for the same inputs. This is the plan's starting
 * proposal. A scene may name any of them; the ones not drawn yet are marked in registry.ts and show a placeholder with
 * a note. Pasted code is never run: a missing recipe is added here, not executed.
 */
export const GENERATOR_NAMES = ["numberLine", "axis", "graph", "chart", "title", "caption", "lowerThird", "diagram", "floorPlan", "map", "lsystem", "molecule", "solid", "graph3d", "shaderArt", "figure"] as const;

/** The physics sidecar named by a scene's `sim` block: a plain file name next to scene.json, never a path. */
export const SIM_FILE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\.sim$/;
export const SHA256_PATTERN = /^[0-9a-f]{64}$/;

/** The 15 mouth shapes speech engines report (Oculus visemes). The shapes themselves are in lip-sync.ts. */
export const VISEMES = ["sil", "PP", "FF", "TH", "DD", "kk", "CH", "SS", "nn", "RR", "aa", "E", "I", "O", "U"] as const;
