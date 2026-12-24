/**
 * Physics for 2D layers: the character kit, the animal kits, SVG drawings, pictures and text can fall,
 * bounce, slide and land on each other and on the floor of the picture, the way the 3D bodies do in
 * physics-solver.ts. Deterministic and a pure function of the scene: the whole run is worked out once
 * when the frame sampler is made, so preview, export and phone show the same motion and scrubbing
 * backwards is exact.
 *
 * A layer takes part by naming "physics": { "body": "dynamic", "velocity": [px/s, px/s] }. Once any
 * layer falls, every other solid layer is a static collider (animated ones are kinematic platforms
 * that carry what lands on them), and the bottom and sides of the picture are solid. Scenes with no
 * dynamic layer are untouched.
 */
import type { LayerPhysicsSettings, Scene, SceneLayer, Vec2 } from "./types.ts";

export type { LayerPhysicsSettings };

export const LAYER_PHYSICS_DEFAULTS: LayerPhysicsSettings = {
  body: "dynamic",
  velocity: [0, 0],
  gravity: 2400,
  bounce: 0.35,
  friction: 0.6,
};

interface Box { x: number; y: number; w: number; h: number }

/** The solid box of a layer in picture pixels: a character's real height from the kit, an animal's frame, else size and anchor. */
export function layerBox(layer: SceneLayer, position: Vec2 = layer.position): Box {
  if (layer.type === "character" && layer.character) {
    const height = (layer.size[1] * (layer.character.heightCm ?? 170)) / 180;
    const width = height * 0.42;
    return { x: position[0] - width / 2, y: position[1] - height, w: width, h: height };
  }
  const w = Math.abs(layer.size[0] * layer.scale[0]) || 1;
  const h = Math.abs(layer.size[1] * layer.scale[1]) || 1;
  return { x: position[0] - w * layer.anchor[0], y: position[1] - h * layer.anchor[1], w, h };
}

const SOLID = new Set(["rect", "ellipse", "text", "image", "svg", "animal", "character"]);

interface Body {
  layer: SceneLayer;
  kind: "dynamic" | "static" | "kinematic";
  /** Offset from the layer's position to its box's top-left, so physics moves the position the painter reads. */
  dx: number;
  dy: number;
  w: number;
  h: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  bounce: number;
  friction: number;
  asleep: boolean;
  /** Kinematic platform velocity this step, so riders are carried. */
  platformVx: number;
}

/**
 * Work out where every dynamic layer is at every frame. Returns positions by layer id, one per frame
 * (frame 0 first), or an empty map when nothing falls.
 */
export function simulateLayerPhysics(
  scene: Pick<Scene, "layers" | "settings" | "animations">,
  animatedPosition: (layer: SceneLayer, time: number) => Vec2,
): Map<string, Vec2[]> {
  const dynamics = scene.layers.filter((l) => l.physics?.body === "dynamic" && SOLID.has(l.type));
  const out = new Map<string, Vec2[]>();
  if (dynamics.length === 0) return out;
  const { width, height, fps, duration } = scene.settings;
  const frames = Math.max(1, Math.round(duration * fps) + 1);
  const moved = new Set(scene.animations.filter((t) => t.property === "position").map((t) => t.target));

  const bodies: Body[] = [];
  for (const layer of scene.layers) {
    if (!SOLID.has(layer.type) || layer.visible === false) continue;
    const kind = layer.physics?.body ?? (moved.has(layer.id) ? "kinematic" : "static");
    const start = kind === "dynamic" ? layer.position : animatedPosition(layer, 0);
    const box = layerBox(layer, start);
    const settings = layer.physics ?? LAYER_PHYSICS_DEFAULTS;
    bodies.push({
      layer, kind, dx: box.x - start[0], dy: box.y - start[1], w: box.w, h: box.h,
      x: box.x, y: box.y,
      vx: kind === "dynamic" ? settings.velocity[0] : 0,
      vy: kind === "dynamic" ? settings.velocity[1] : 0,
      gravity: settings.gravity, bounce: settings.bounce, friction: settings.friction,
      asleep: false, platformVx: 0,
    });
    if (kind === "dynamic") out.set(layer.id, []);
  }

  const sub = 4;
  const dt = 1 / (fps * sub);
  const record = () => {
    for (const b of bodies) if (b.kind === "dynamic") out.get(b.layer.id)!.push([b.x - b.dx, b.y - b.dy]);
  };
  record();

  for (let frame = 1; frame < frames; frame++) {
    for (let s = 0; s < sub; s++) {
      const t = ((frame - 1) * sub + s + 1) * dt;
      // Kinematic platforms follow their animation; remember their speed to carry riders.
      for (const b of bodies) {
        if (b.kind !== "kinematic") continue;
        const pos = animatedPosition(b.layer, t);
        const nx = pos[0] + b.dx;
        const ny = pos[1] + b.dy;
        b.platformVx = (nx - b.x) / dt;
        b.x = nx;
        b.y = ny;
      }
      for (const b of bodies) {
        if (b.kind !== "dynamic" || b.asleep) continue;
        b.vy += b.gravity * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        // Picture edges are solid: floor, then walls.
        if (b.y + b.h > height) {
          b.y = height - b.h;
          if (Math.abs(b.vy) > 60) b.vy = -b.vy * b.bounce;
          else { b.vy = 0; b.vx *= Math.max(0, 1 - b.friction * 8 * dt); if (Math.abs(b.vx) < 4) { b.vx = 0; b.asleep = true; } }
        }
        if (b.x < 0) { b.x = 0; b.vx = Math.abs(b.vx) * b.bounce; }
        if (b.x + b.w > width) { b.x = width - b.w; b.vx = -Math.abs(b.vx) * b.bounce; }
        if (b.y < 0) { b.y = 0; b.vy = Math.abs(b.vy) * b.bounce; }
      }
      // Collisions: dynamic against everything solid, resolved along the smaller overlap.
      for (const b of bodies) {
        if (b.kind !== "dynamic") continue;
        for (const other of bodies) {
          if (other === b) continue;
          const overlapX = Math.min(b.x + b.w, other.x + other.w) - Math.max(b.x, other.x);
          const overlapY = Math.min(b.y + b.h, other.y + other.h) - Math.max(b.y, other.y);
          if (overlapX <= 0 || overlapY <= 0) continue;
          b.asleep = false;
          if (overlapY <= overlapX) {
            const fromAbove = b.y + b.h / 2 < other.y + other.h / 2;
            if (fromAbove) {
              b.y = other.y - b.h;
              if (b.vy > 60) b.vy = -b.vy * b.bounce;
              else {
                b.vy = 0;
                // Ride a moving platform; friction pulls the body towards the platform's speed.
                b.vx += (other.platformVx - b.vx) * Math.min(1, b.friction * 10 * dt);
                if (other.kind === "dynamic" && Math.abs(b.vx) < 4) b.asleep = true;
              }
            } else {
              b.y = other.y + other.h;
              b.vy = Math.max(b.vy, 0) + Math.abs(b.vy) * b.bounce;
            }
          } else {
            const fromLeft = b.x + b.w / 2 < other.x + other.w / 2;
            b.x = fromLeft ? other.x - b.w : other.x + other.w;
            b.vx = (fromLeft ? -Math.abs(b.vx) : Math.abs(b.vx)) * b.bounce;
            if (other.kind === "dynamic") other.vx += (fromLeft ? 1 : -1) * Math.abs(b.vx) * 0.5;
          }
        }
      }
    }
    record();
  }
  return out;
}
