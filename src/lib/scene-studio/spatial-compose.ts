/**
 * Enforces the spatial meaning of the Director's 1D/2D/3D dimension.
 *
 * A camera projection alone is not a dimension constraint: a scene can look orthographic while objects still occupy
 * different depths, fall out of the picture plane or spin around 3D axes. This pass constrains object transforms,
 * animation keyframes, physics velocities and camera framing after composition.
 */
import type { LookDimensionName } from "./constants.ts";

type Row = Record<string, unknown>;
type Vec3 = [number, number, number];
const record = (value: unknown): Row | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Row : null;

const vector3 = (value: unknown): Vec3 | null => {
  if (!Array.isArray(value) || value.length < 3) return null;
  const v = value.slice(0, 3).map(Number);
  return v.every(Number.isFinite) ? [v[0], v[1], v[2]] : null;
};

const clamp = (value: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, value));
const PARTICLE_TYPES = new Set(["rain", "snow", "smoke", "fire", "sparks", "dust", "splash"]);
const isGenerator = (object: Row): boolean => object.type === "generator";

function zOnlyRotation(value: unknown, dimension: LookDimensionName): Vec3 {
  if (dimension === "1d") return [0, 0, 0];
  const r = vector3(value) ?? [0, 0, 0];
  return [0, 0, r[2]];
}

function zOnlyQuaternion(value: unknown, dimension: LookDimensionName): [number, number, number, number] {
  if (dimension === "1d") return [0, 0, 0, 1];
  if (!Array.isArray(value) || value.length < 4) return [0, 0, 0, 1];
  const [x, y, z, w] = value.map(Number);
  if (![x, y, z, w].every(Number.isFinite)) return [0, 0, 0, 1];
  const angle = Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z));
  return [0, 0, Math.sin(angle / 2), Math.cos(angle / 2)];
}

function flattenPosition(value: unknown, dimension: LookDimensionName): Vec3 | null {
  const p = vector3(value);
  if (!p) return null;
  return dimension === "1d" ? [p[0], 0, 0] : [p[0], p[1], 0];
}

function objectSize(object: Row): Vec3 {
  const size = vector3(object.size);
  if (size) return size.map((v) => Math.abs(v)) as Vec3;
  const params = record(object.params);
  const height = typeof params?.height === "number" && Number.isFinite(params.height) ? Math.abs(params.height) : 1;
  return [1, height, 1];
}

/** A character's origin is its feet (a box's is its middle), so the middle of a person is half their height above the position. */
const originAtFeet = (object: Row): boolean => object.type === "character";
const middleOf = (object: Row, p: Vec3): Vec3 => (originAtFeet(object) ? [p[0], p[1] + objectSize(object)[1] / 2, p[2]] : p);

function getLayoutBounds(objects: readonly Row[], animations: readonly Row[], dimension: LookDimensionName) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const include = (p: Vec3, size: Vec3 = [0, 0, 0]) => {
    minX = Math.min(minX, p[0] - size[0] / 2);
    maxX = Math.max(maxX, p[0] + size[0] / 2);
    if (dimension === "2d") {
      minY = Math.min(minY, p[1] - size[1] / 2);
      maxY = Math.max(maxY, p[1] + size[1] / 2);
    }
  };
  const objectById = new Map<string, Row>();
  for (const object of objects) {
    if (isGenerator(object) || ["ground", "floor", "water"].includes(String(object.id))) continue;
    if (PARTICLE_TYPES.has(String(object.type))) continue;
    if (typeof object.id === "string") objectById.set(object.id, object);
    const p = vector3(object.position);
    if (p) include(middleOf(object, p), objectSize(object));
  }
  for (const track of animations) {
    if (track.property !== "position" || typeof track.target !== "string" || track.target === "camera") continue;
    const target = objectById.get(track.target);
    if (!target) continue;
    const frames = Array.isArray(track.keyframes) ? track.keyframes : [];
    for (const frameValue of frames) {
      const frame = record(frameValue);
      const p = vector3(frame?.value);
      if (p) include(middleOf(target, p), objectSize(target));
    }
  }
  if (!Number.isFinite(minX) || !Number.isFinite(maxX)) {
    minX = -2;
    maxX = 2;
  }
  if (dimension === "1d" || !Number.isFinite(minY) || !Number.isFinite(maxY)) {
    minY = 0;
    maxY = 0;
  }
  return {
    minX, maxX, minY, maxY,
    centerX: (minX + maxX) / 2,
    centerY: (minY + maxY) / 2,
    spanX: clamp(maxX - minX + 2, 4, 200),
  };
}

function fittedOrthographicDistance(scene: Row, bounds: ReturnType<typeof getLayoutBounds>, dimension: LookDimensionName, fov: number): number {
  const settings = record(scene.settings);
  const width = typeof settings?.width === "number" && settings.width > 0 ? settings.width : 1920;
  const height = typeof settings?.height === "number" && settings.height > 0 ? settings.height : 1080;
  const aspect = clamp(width / height, 0.25, 4);
  const horizontalHeight = bounds.spanX / aspect;
  const verticalHeight = dimension === "1d" ? 1 : Math.max(2, bounds.maxY - bounds.minY + 1.5);
  const neededHeight = dimension === "1d" ? Math.max(1.5, horizontalHeight) : Math.max(horizontalHeight, verticalHeight);
  // Frame at least 10% clear space around the furthest object/keyframe.
  const orthoHeight = neededHeight * 1.1;
  const halfFovTangent = Math.tan((clamp(fov, 15, 90) * Math.PI) / 360);
  return Math.max(2, orthoHeight / Math.max(0.01, 2 * halfFovTangent));
}

/**
 * Mutates a newly composed JSON scene so its spatial data matches its selected dimension.
 * 3D scenes are returned untouched. 2D scenes keep X/Y motion and planar physics; 1D scenes keep only X and
 * translate vertical/falling motion into travel along X because a second axis and gravity are not available there.
 */
export function constrainSceneDimension(scene: Row, dimension: LookDimensionName): string[] {
  if (dimension === "3d") return [];
  const objects = Array.isArray(scene.objects) ? scene.objects.map(record).filter((v): v is Row => v !== null) : [];
  const animations = Array.isArray(scene.animations) ? scene.animations.map(record).filter((v): v is Row => v !== null) : [];
  const notes: string[] = [];
  const objectById = new Map(objects.filter((o) => typeof o.id === "string").map((o) => [String(o.id), o]));
  const originalState = new Map(objects.filter((o) => typeof o.id === "string").map((o) => {
    const physics = record(o.physics);
    const position = vector3(o.position);
    return [String(o.id), {
      physics: physics ? { ...physics, velocity: vector3(physics.velocity) ?? physics.velocity } : null,
      position,
    }] as const;
  }));
  const generatorIds = new Set(objects.filter(isGenerator).map((o) => String(o.id)));
  const bounds = getLayoutBounds(objects, animations, dimension);
  const { centerX, centerY, spanX } = bounds;

  if (dimension === "1d") {
    const kept: Row[] = [];
    for (const object of objects) {
      if (String(object.id) === "floor" || String(object.type) === "water" || PARTICLE_TYPES.has(String(object.type))) {
        continue;
      }
      if (String(object.id) === "ground") {
        object.type = "box";
        object.position = [centerX, 0, 0];
        object.rotation = [0, 0, 0];
        object.size = [spanX, 0.025, 0.025];
        object.scale = [1, 1, 1];
        delete object.physics;
        kept.push(object);
        continue;
      }
      if (!isGenerator(object)) {
        const scale = vector3(object.scale) ?? [1, 1, 1];
        object.scale = [scale[0], Math.max(0.05, Math.abs(scale[1]) * 0.08), Math.max(0.05, Math.abs(scale[2]) * 0.08)];
        delete object.physics;
        delete object.motion;
        object.position = flattenPosition(object.position, dimension) ?? [centerX, 0, 0];
        object.rotation = [0, 0, 0];
        if (object.quaternion !== undefined) object.quaternion = [0, 0, 0, 1];
      }
      kept.push(object);
    }
    scene.objects = kept;

    // Physics bodies become points moving along the only available axis. Falling height becomes X travel.
    for (const object of kept) {
      if (isGenerator(object) || typeof object.id !== "string") continue;
      const original = objectById.get(String(object.id));
      const snapshot = originalState.get(String(object.id));
      const snapshotPhysics = record(snapshot?.physics);
      if (!original || snapshotPhysics?.body !== "dynamic") continue;
      const hasTrack = animations.some((t) => t.target === object.id && t.property === "position");
      if (hasTrack) continue;
      const start = vector3(object.position) ?? [centerX, 0, 0];
      const velocity = vector3(snapshotPhysics.velocity) ?? [0, 0, 0];
      const direction = velocity[0] !== 0 ? velocity[0] : ((kept.indexOf(object) % 2 === 0) ? 1 : -1);
      const distance = velocity[0] !== 0
        ? velocity[0] * Math.max(1, Number(record(scene.settings)?.duration ?? 4))
        : direction * clamp(Math.abs(snapshot?.position?.[1] ?? 0) * 0.6, 0.6, spanX * 0.2);
      const endX = clamp(start[0] + distance, centerX - spanX / 2 + 0.25, centerX + spanX / 2 - 0.25);
      if (Math.abs(endX - start[0]) > 0.01) {
        animations.push({ target: object.id, property: "position", easing: "linear", keyframes: [
          { time: 0, value: start },
          { time: Number(record(scene.settings)?.duration ?? 4), value: [endX, 0, 0] },
        ] });
      }
    }
    if (kept.some((o) => !isGenerator(o))) {
      if (!kept.some((o) => String(o.id) === "ground")) {
        kept.push({ id: "director-axis", type: "box", color: "#737983", size: [spanX, 0.025, 0.025], position: [centerX, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] });
      }
      notes.push("This is a 1D scene: objects are reduced to marks on one X axis. Vertical falls become travel along that axis; depth, gravity, water and 3D weather are not used.");
    }
  } else {
    // 2D keeps the X/Y picture plane. A ground or floor is a thin stage strip, not a horizontal X/Z floor.
    const ground = objects.find((o) => String(o.id) === "ground" || String(o.id) === "floor");
    if (ground) {
      ground.id = "ground";
      ground.type = "box";
      ground.position = [centerX, bounds.minY - 0.06, 0];
      ground.rotation = [0, 0, 0];
      ground.size = [spanX, 0.12, 0.08];
      ground.scale = [1, 1, 1];
      if (objects.some((o) => record(o.physics)?.body === "dynamic")) ground.physics = { body: "static", material: "default" };
    } else if (objects.some((o) => !isGenerator(o))) {
      objects.push({ id: "ground", type: "box", color: "#7d858e", size: [spanX, 0.12, 0.08], position: [centerX, bounds.minY - 0.06, 0], rotation: [0, 0, 0], scale: [1, 1, 1] });
    }
    scene.objects = objects.filter((o) => String(o.id) !== "floor" || String(o.id) === "ground");
    for (const object of objects) {
      if (isGenerator(object)) continue;
      object.position = flattenPosition(object.position, dimension) ?? [centerX, centerY, 0];
      object.rotation = object.type === "water" ? [90, 0, zOnlyRotation(object.rotation, dimension)[2]] : zOnlyRotation(object.rotation, dimension);
      if (object.quaternion !== undefined) object.quaternion = zOnlyQuaternion(object.quaternion, dimension);
      const physics = record(object.physics);
      const velocity = vector3(physics?.velocity);
      if (physics && velocity) physics.velocity = [velocity[0], velocity[1], 0];
    }
  }

  // Keep 2D/1D object keyframes on their plane, and keep camera travel parallel to it.
  for (const track of animations) {
    const target = String(track.target ?? "");
    if (track.property === "position" && Array.isArray(track.keyframes)) {
      const frames = track.keyframes.map(record).filter((v): v is Row => v !== null);
      if (target === "camera") {
        for (const frame of frames) {
          const v = vector3(frame.value);
          if (!v) continue;
          frame.value = [v[0], dimension === "1d" ? 0 : centerY, v[2]];
        }
      } else if (!generatorIds.has(target)) {
        // A vertical-only move in 1D is mapped onto X, preserving the amount of travel.
        if (dimension === "1d" && frames.length >= 2) {
          const first = vector3(frames[0].value);
          const last = vector3(frames[frames.length - 1].value);
          if (first && last && Math.abs(last[0] - first[0]) < 0.001 && Math.abs(last[1] - first[1]) > 0.05) {
            const endX = first[0] + (first[1] - last[1]);
            for (const frame of frames) {
              const v = vector3(frame.value);
              if (v) frame.value = [first[0] + (endX - first[0]) * (Number(frame.time ?? 0) / Math.max(0.001, Number(record(scene.settings)?.duration ?? 1))), 0, 0];
            }
          }
        }
        for (const frame of frames) {
          const v = vector3(frame.value);
          if (v) frame.value = dimension === "1d" ? [v[0], 0, 0] : [v[0], v[1], 0];
        }
      }
    } else if (track.property === "lookAt" && Array.isArray(track.keyframes)) {
      for (const frameValue of track.keyframes) {
        const frame = record(frameValue);
        const v = vector3(frame?.value);
        if (frame && v) frame.value = [v[0], dimension === "1d" ? 0 : centerY, 0];
      }
    } else if (track.property === "rotation" && Array.isArray(track.keyframes)) {
      for (const frameValue of track.keyframes) {
        const frame = record(frameValue);
        if (!frame) continue;
        frame.value = zOnlyRotation(frame.value, dimension);
      }
    } else if (track.property === "quaternion" && Array.isArray(track.keyframes)) {
      for (const frameValue of track.keyframes) {
        const frame = record(frameValue);
        if (!frame) continue;
        frame.value = zOnlyQuaternion(frame.value, dimension);
      }
    }
  }

  const camera = record(scene.camera);
  const focusY = dimension === "1d" ? 0 : centerY;
  const sceneFov = typeof camera?.fov === "number" && Number.isFinite(camera.fov) ? camera.fov : 40;
  const fittedDistance = fittedOrthographicDistance(scene, bounds, dimension, sceneFov);
  if (camera) {
    camera.position = [centerX, focusY, fittedDistance];
    camera.lookAt = [centerX, focusY, 0];
  }
  if (Array.isArray(scene.shots)) {
    for (const shotValue of scene.shots) {
      const shot = record(shotValue);
      if (!shot) continue;
      const look = vector3(shot.lookAt) ?? [centerX, centerY, 0];
      const shotFov = typeof shot.fov === "number" && Number.isFinite(shot.fov) ? shot.fov : sceneFov;
      const shotDistance = fittedOrthographicDistance(scene, bounds, dimension, shotFov);
      shot.lookAt = [look[0], focusY, 0];
      shot.position = [look[0], focusY, shotDistance];
    }
  }
  scene.animations = animations;
  return notes;
}
