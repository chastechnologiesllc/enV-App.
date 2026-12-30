/**
 * "What is on screen at frame N": the one place that turns a validated scene plus a frame number into concrete
 * values (camera, every object's transform, every visible 2D layer). The Babylon renderer only applies this
 * result, and Kotlin/Swift reproduce it and are checked against apps/shared/scene-studio/frame-vectors.json.
 *
 * Rules:
 *  - time = frame / fps; nothing reads a clock.
 *  - Rotation: animated quaternion > animated Euler rotation > the object's quaternion > its Euler rotation.
 *    Euler angles are degrees; `rotationOrder` "XYZ" means q = qx ⊗ qy ⊗ qz (three.js and Blender).
 *  - Camera: the active shot (latest started) replaces the base camera completely, including shake.
 *    Tracks aimed at "camera" apply to the base camera only; tracks aimed at a shot id apply to that shot.
 *    Shake moves the camera position by 5 cm × the noise value in x and y and rolls it by 0.5° × the third value.
 *    An orthographic camera shows the same height as a perspective one would at the look-at distance:
 *    2 × distance × tan(fov / 2). The 2d and 1d looks (v1.1) draw with an orthographic camera whatever the scene's
 *    camera type says, with that same height.
 *  - Physics (v1.1): an object whose physics body is "dynamic" takes its position and rotation from the baked
 *    simulation (`options.sim`) when the file has a track for it; its own fields and animation then do not apply.
 *  - Motion presets (v1.1, motion.ts): an object with `motion` gets a small shift of position and a factor on scale on
 *    top of everything above (its animation or its baked physics), a function of time alone.
 *  - Clips: playback time is seconds since the clip was switched on (0 at the start, or the time of the latest
 *    "clip" keyframe) × clipSpeed. Renderers loop it by the clip's length.
 */
import { activeShotAt, cameraShake, layerOnScreen, sampleTrack, timeAtFrame } from "./animation.ts";
import { simulateLayerPhysics } from "./layer-physics.ts";
import { lookIsOrthographic } from "./look-plan.ts";
import { createMotion, motionBodyOf } from "./motion.ts";
import type { MotionPose } from "./motion.ts";
import type { SimPlayback } from "./sim-file.ts";
import type { AnimationTrack, Scene, SceneLayer, SceneObject, TrackValue, Vec2, Vec3, Vec4 } from "./types.ts";

const DEG = Math.PI / 180;

export type RotationOrder = Scene["objects"][number]["rotationOrder"];

export function quatMultiply(a: Vec4, b: Vec4): Vec4 {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

function axisRotation(axis: number, degrees: number): Vec4 {
  const half = degrees * DEG * 0.5;
  const s = Math.sin(half);
  const q: Vec4 = [0, 0, 0, Math.cos(half)];
  q[axis] = s;
  return q;
}

const AXIS: Record<string, number> = { X: 0, Y: 1, Z: 2 };

/** Euler angles in degrees ([x, y, z] about the world axes' named order) to a unit quaternion [x, y, z, w]. */
export function eulerToQuaternion(rotation: Vec3, order: RotationOrder): Vec4 {
  let q: Vec4 = [0, 0, 0, 1];
  for (const letter of order) {
    const axis = AXIS[letter];
    q = quatMultiply(q, axisRotation(axis, rotation[axis]));
  }
  return q;
}

const asVec3 = (v: TrackValue | undefined): Vec3 | undefined => (Array.isArray(v) && v.length === 3 ? (v as Vec3) : undefined);
const asVec2 = (v: TrackValue | undefined): Vec2 | undefined => (typeof v === "number" ? [v, v] : Array.isArray(v) && v.length === 2 ? (v as Vec2) : undefined);
const asScale3 = (v: TrackValue | undefined): Vec3 | undefined => (typeof v === "number" ? [v, v, v] : asVec3(v));
const asNumber = (v: TrackValue | undefined): number | undefined => (typeof v === "number" ? v : undefined);
const asString = (v: TrackValue | undefined): string | undefined => (typeof v === "string" ? v : undefined);
const asBool = (v: TrackValue | undefined): boolean | undefined => (typeof v === "boolean" ? v : undefined);

export interface CameraState {
  type: Scene["camera"]["type"];
  position: Vec3;
  lookAt: Vec3;
  /** Vertical field of view in degrees. */
  fov: number;
  /** Roll in degrees from handheld shake. */
  roll: number;
  /** Visible height in metres for an orthographic camera (0 for perspective). */
  orthoHeight: number;
  /** Index into `scene.shots`, or null when the base camera is used. */
  shotIndex: number | null;
}

export interface ObjectState {
  id: string;
  type: string;
  /** Local to the parent, or to the world when there is no parent. */
  position: Vec3;
  quaternion: Vec4;
  scale: Vec3;
  color?: string;
  opacity: number;
  visible: boolean;
  parent?: string;
  clip?: string;
  /** Seconds into the clip, before looping. */
  clipTime: number;
  /**
   * Mouth shape while this object speaks (see lip-sync.ts): `open` 0 closed to 1 wide open, `wide` 0 pursed to 1 stretched.
   * The frame sampler never sets it; the painter adds it from the speech timing, so frame vectors are unaffected.
   */
  mouth?: { open: number; wide: number };
}

export interface LayerState {
  id: string;
  type: SceneLayer["type"];
  plane: SceneLayer["plane"];
  position: Vec2;
  size: Vec2;
  anchor: Vec2;
  scale: Vec2;
  rotation: number;
  opacity: number;
  color?: string;
  text?: string;
  font: SceneLayer["font"];
  fontSize: number;
  strokeColor?: string;
  strokeWidth: number;
  asset?: string;
  svg?: string;
  animal?: string;
  pose?: string;
  /** With `gait` while the layer travels: pixels covered so far, and 0 (standing) to 1 (full stride). */
  character?: SceneLayer["character"] & { gait?: { travelled: number; strength: number } };
  /** An animal that is moved: pixels covered, pixels a second now, and the way it faces (1 right, -1 left). */
  travel?: { travelled: number; speed: number; heading: -1 | 0 | 1 };
  /** The mouth shape of a drawn person while their line is spoken; added by the painter. */
  mouth?: { open: number; wide: number };
  /** Seconds since the layer appeared, for layers that move by themselves. */
  age?: number;
}

export interface FrameState {
  frame: number;
  time: number;
  camera: CameraState;
  /** Every object in scene order, including hidden ones (renderers decide what to skip). */
  objects: ObjectState[];
  /** Layers that are on screen at this time, in scene order (back to front within each plane). */
  layers: LayerState[];
}

type TrackIndex = Map<string, Map<string, AnimationTrack>>;

function indexTracks(tracks: readonly AnimationTrack[]): TrackIndex {
  const index: TrackIndex = new Map();
  for (const track of tracks) {
    let byProperty = index.get(track.target);
    if (!byProperty) index.set(track.target, (byProperty = new Map()));
    byProperty.set(track.property, track); // a later track replaces an earlier one for the same property
  }
  return index;
}

/**
 * How far a 2.5D layer slides, in pixels, when the camera has moved from its starting place.
 * A metre of sideways camera movement slides the nearest layer (depth 0) by a tenth of the picture's height the other way;
 * a layer at depth 1 is infinitely far and never moves. In between it is linear: depth 0.5 slides half as far.
 * Moving the camera up slides layers down the picture. Moving it forward or back does nothing here (use scale for that).
 */
export const PARALLAX_PICTURE_FRACTION = 0.1;
export function parallax(camera: Vec3, start: Vec3, depth: number, pictureHeight: number): Vec2 {
  const k = (1 - Math.min(1, Math.max(0, depth))) * pictureHeight * PARALLAX_PICTURE_FRACTION;
  return [-(camera[0] - start[0]) * k, (camera[1] - start[1]) * k];
}

const SHAKE_METRES = 0.05;
const SHAKE_ROLL_DEGREES = 0.5;

export interface FrameSamplerOptions {
  /** The decoded physics file for this scene, when it has one. */
  sim?: SimPlayback;
  /** Apply the objects' `motion` presets (default true). The physics bake turns it off: a visual preset never moves a body. */
  motion?: boolean;
}

/** Prepare a scene once; call the returned function for any frame, in any order. */
export function createFrameSampler(scene: Scene, options: FrameSamplerOptions = {}): (frame: number) => FrameState {
  const tracks = indexTracks(scene.animations);

  // The position an object has at any time before its motion preset is added (same rule as in the loop below).
  const positionOf = (o: SceneObject, time: number): Vec3 => {
    const track = tracks.get(o.id)?.get("position");
    let p = (track ? asVec3(sampleTrack(track, time)) : undefined) ?? o.position;
    if (options.sim && o.physics?.body === "dynamic") p = options.sim.sample(o.id, time)?.position ?? p;
    return p;
  };
  // 2D layer physics is worked out once, deterministically, for the whole scene (layer-physics.ts).
  const layerPhysics = simulateLayerPhysics(scene, (layer, time) => {
    const track = tracks.get(layer.id)?.get("position");
    return (track ? asVec2(sampleTrack(track, time)) : undefined) ?? layer.position;
  });
  const motions = new Map<string, (time: number) => MotionPose>();
  if (options.motion !== false) {
    for (const o of scene.objects) {
      if (o.motion) motions.set(o.id, createMotion(o.motion, motionBodyOf(o), (time) => positionOf(o, time), { fps: scene.settings.fps, duration: scene.settings.duration }));
    }
  }

  // only layers that can move need their path worked out, and each only once
  const paths = new Map<string, WalkPath>();
  const pathOf = (layer: SceneLayer): WalkPath | undefined => {
    const simulated = layerPhysics.get(layer.id);
    if (!simulated && !tracks.get(layer.id)?.get("position")) return undefined;
    let path = paths.get(layer.id);
    if (!path) {
      const frames = Math.max(1, Math.round(scene.settings.duration * scene.settings.fps) + 1);
      paths.set(layer.id, (path = walkPath(layer, simulated, tracks, frames, scene.settings.fps)));
    }
    return path;
  };

  const travellingCharacter = (layer: SceneLayer, scale: Vec2, frame: number): LayerState["character"] => {
    const path = pathOf(layer);
    return path ? directedCharacter(layer, path, scale, frame, scene.settings.fps) : layer.character;
  };

  const animalTravel = (layer: SceneLayer, frame: number): LayerState["travel"] => {
    const path = pathOf(layer);
    if (!path) return undefined;
    const last = path.x.length - 1,
      fps = scene.settings.fps;
    if (path.travelled[last] < 8) return undefined;
    const at = (f: number) => Math.max(0, Math.min(last, f));
    const from = at(frame - Math.round(0.15 * fps)),
      to = at(frame + Math.round(0.1 * fps));
    // before it first moves it already looks where it is going to go
    const heading = path.heading[to] || (path.heading.find((h) => h !== 0) ?? 0);
    return {
      travelled: path.travelled[at(frame)],
      speed: to > from ? ((path.travelled[to] - path.travelled[from]) * fps) / (to - from) : 0,
      heading: heading as -1 | 0 | 1,
    };
  };

  return (frame) => {
    const time = timeAtFrame(frame, scene.settings.fps);
    const get = (target: string, property: string): TrackValue | undefined => {
      const track = tracks.get(target)?.get(property);
      return track ? sampleTrack(track, time) : undefined;
    };

    // camera
    const shotIndex = activeShotAt(scene.shots, time);
    const base = shotIndex === null ? scene.camera : scene.shots[shotIndex];
    const targetId = shotIndex === null ? "camera" : scene.shots[shotIndex].id;
    const position = asVec3(get(targetId, "position")) ?? base.position;
    const lookAt = asVec3(get(targetId, "lookAt")) ?? base.lookAt;
    const fov = asNumber(get(targetId, "fov")) ?? base.fov;
    const shake = cameraShake(scene.settings.seed, time, base.shake);
    const shaken: Vec3 = [position[0] + shake[0] * SHAKE_METRES, position[1] + shake[1] * SHAKE_METRES, position[2]];
    const distance = Math.hypot(lookAt[0] - position[0], lookAt[1] - position[1], lookAt[2] - position[2]);
    const flat = base.type === "orthographic" || lookIsOrthographic(scene.look);
    const camera: CameraState = {
      type: flat ? "orthographic" : base.type,
      position: shaken,
      lookAt: [lookAt[0], lookAt[1], lookAt[2]],
      fov,
      roll: shake[2] * SHAKE_ROLL_DEGREES,
      orthoHeight: flat ? 2 * distance * Math.tan(fov * DEG * 0.5) : 0,
      shotIndex,
    };

    // objects
    const objects: ObjectState[] = scene.objects.map((o) => {
      const animatedQuaternion = get(o.id, "quaternion");
      const animatedRotation = asVec3(get(o.id, "rotation"));
      let quaternion: Vec4;
      if (Array.isArray(animatedQuaternion) && animatedQuaternion.length === 4) quaternion = animatedQuaternion as Vec4;
      else if (animatedRotation) quaternion = eulerToQuaternion(animatedRotation, o.rotationOrder);
      else if (o.quaternion) quaternion = o.quaternion;
      else quaternion = eulerToQuaternion(o.rotation, o.rotationOrder);

      let position = asVec3(get(o.id, "position")) ?? o.position;
      if (options.sim && o.physics?.body === "dynamic") {
        const pose = options.sim.sample(o.id, time);
        if (pose) {
          position = pose.position;
          quaternion = pose.quaternion;
        }
      }

      let clip = o.clip;
      let since = 0;
      const clipTrack = tracks.get(o.id)?.get("clip");
      if (clipTrack) {
        clip = asString(sampleTrack(clipTrack, time)) ?? clip;
        for (const k of clipTrack.keyframes) if (k.time <= time && k.time > since) since = k.time;
      }
      const state: ObjectState = {
        id: o.id,
        type: o.type,
        position,
        quaternion,
        scale: asScale3(get(o.id, "scale")) ?? o.scale,
        color: asString(get(o.id, "color")) ?? o.color,
        opacity: asNumber(get(o.id, "opacity")) ?? o.opacity,
        visible: asBool(get(o.id, "visible")) ?? o.visible,
        clip,
        clipTime: clip === undefined ? 0 : Math.max(0, time - since) * o.clipSpeed,
      };
      if (o.parent !== undefined) state.parent = o.parent;
      const motion = motions.get(o.id)?.(time);
      if (motion) {
        state.position = [state.position[0] + motion.offset[0], state.position[1] + motion.offset[1], state.position[2] + motion.offset[2]];
        state.scale = [state.scale[0] * motion.scale[0], state.scale[1] * motion.scale[1], state.scale[2] * motion.scale[2]];
      }
      return state;
    });

    // layers
    const layers: LayerState[] = [];
    for (const l of scene.layers) {
      const visible = asBool(get(l.id, "visible")) ?? l.visible;
      if (!layerOnScreen({ start: l.start, end: l.end, visible }, time)) continue;
      let position = asVec2(get(l.id, "position")) ?? l.position;
      const simulated = layerPhysics.get(l.id);
      if (simulated) position = simulated[Math.min(frame, simulated.length - 1)] ?? position;
      if (l.depth !== undefined) {
        // 2.5D parallax: a layer with a depth slides against the camera's movement, the nearer the more
        const shift = parallax(camera.position, scene.camera.position, l.depth, scene.settings.height);
        position = [position[0] + shift[0], position[1] + shift[1]];
      }
      layers.push({
        id: l.id,
        type: l.type,
        plane: l.plane,
        position,
        size: l.size,
        anchor: l.anchor,
        scale: asVec2(get(l.id, "scale")) ?? l.scale,
        rotation: asNumber(get(l.id, "rotation")) ?? l.rotation,
        opacity: asNumber(get(l.id, "opacity")) ?? l.opacity,
        color: asString(get(l.id, "color")) ?? l.color,
        text: l.text,
        font: l.font,
        fontSize: l.fontSize,
        strokeColor: l.strokeColor,
        strokeWidth: l.strokeWidth,
        asset: l.asset,
        svg: l.svg,
        ...(l.animal === undefined ? {} : { animal: l.animal, pose: l.pose }),
        ...(l.type === "animal" ? ((travel) => (travel ? { travel } : {}))(animalTravel(l, frame)) : {}),
        ...(l.character ? { character: travellingCharacter(l, asVec2(get(l.id, "scale")) ?? l.scale, frame), age: Math.max(0, time - l.start) } : {}),
      });
    }
    return { frame, time, camera, objects, layers };
  };
}

/** Where a layer is sideways at every frame: what its legs need so the steps match the ground they cover. */
interface WalkPath {
  x: Float64Array;
  /** Pixels covered up to each frame, either way. */
  travelled: Float64Array;
  /** The direction of the latest real movement up to each frame: 1, -1, or 0 before the first. */
  heading: Int8Array;
}

/** Slower than this (pixels a second) is drift, not walking. */
const STILL = 24;

function walkPath(layer: SceneLayer, simulated: Vec2[] | undefined, tracks: TrackIndex, frames: number, fps: number): WalkPath {
  const track = tracks.get(layer.id)?.get("position");
  const path: WalkPath = { x: new Float64Array(frames), travelled: new Float64Array(frames), heading: new Int8Array(frames) };
  // moving most of a body height between two frames is a cut to a new spot, not a step
  const cut = Math.max(1, Math.abs(layer.size[1] * layer.scale[1])) * 0.25;
  for (let f = 0; f < frames; f++) {
    const at = simulated ? simulated[Math.min(f, simulated.length - 1)] : track ? asVec2(sampleTrack(track, timeAtFrame(f, fps))) : undefined;
    path.x[f] = (at ?? layer.position)[0];
    if (f === 0) continue;
    const dx = path.x[f] - path.x[f - 1],
      step = Math.abs(dx) < cut ? Math.abs(dx) : 0;
    path.travelled[f] = path.travelled[f - 1] + step;
    path.heading[f] = step * fps >= STILL ? (Math.sign(dx) as 1 | -1) : path.heading[f - 1];
  }
  return path;
}

/** A person who moves faces the way they go and walks or runs it, with steps that fit the distance. */
function directedCharacter(layer: SceneLayer, path: WalkPath, scale: Vec2, frame: number, fps: number): LayerState["character"] {
  if (!layer.character) return layer.character;
  // the way they were last told to face; walking turns them the way they go, below
  const turned = layer.character.turns?.filter((t) => t.at <= timeAtFrame(frame, fps) + 1e-9).pop();
  const character = turned && !layer.character.facing ? { ...layer.character, facing: turned.facing } : layer.character;
  const tall = Math.max(1, Math.abs(layer.size[1] * scale[1]));
  const last = path.x.length - 1;
  // a layer that hardly moves over the whole scene keeps walking on the spot if that is what it asks for
  if (path.travelled[last] < tall * 0.25) return character;
  const at = (f: number) => Math.max(0, Math.min(last, f));
  const now = at(frame),
    from = at(frame - Math.round(0.15 * fps)),
    to = at(frame + Math.round(0.1 * fps));
  const speed = to > from ? ((path.travelled[to] - path.travelled[from]) * fps) / (to - from) : 0;
  const stepping = character.action === "walk" || character.action === "run";
  // standing sideways for half a second after stopping reads better than snapping to the front
  const justMoved = path.travelled[to] - path.travelled[at(frame - Math.round(0.5 * fps))] > tall * 0.02;
  let heading: number = stepping || justMoved || speed >= STILL ? path.heading[to] : 0;
  if (!heading && stepping) heading = path.heading[path.heading.findIndex((h) => h !== 0)] ?? 0;
  let action = character.action;
  if (speed >= STILL) {
    // `tall` is a 180 cm person; faster than your own height a second is running
    const own = (tall * (character.heightCm ?? (character.age !== undefined && character.age < 13 ? 135 : 170))) / 180;
    if (action === undefined || action === "idle") action = speed > own ? "run" : "walk";
    else if (action === "walk" && speed > own * 1.6) action = "run";
  }
  return {
    ...character,
    ...(action === undefined ? {} : { action }),
    ...(!layer.character.facing && heading ? { facing: heading > 0 ? ("right" as const) : ("left" as const) } : {}),
    gait: { travelled: path.travelled[now], strength: Math.max(0, Math.min(1, (speed - 8) / (tall * 0.25))) },
  };
}

/** One-off convenience for tests and tools. */
export const frameStateAt = (scene: Scene, frame: number, options?: FrameSamplerOptions): FrameState => createFrameSampler(scene, options)(frame);
