/**
 * The ground: what a field, a beach or a snowfield looks like up close and far away, worked out as plain numbers.
 *
 *  - `groundTexture` is a small picture that tiles without a seam (grass blades, sand grains, snow sparkle, dirt, rock). It averages
 *    about 0.9 in brightness, so the ground's own colour (the scene's `color`) stays the colour you see and the picture only adds the
 *    detail.
 *  - `terrainHeight` is gentle hills. The area round the stage (14 m) stays dead flat, because people's feet, the physics and the
 *    camera all assume the floor is at height 0 there; farther out it rises, which gives the scene a horizon with depth and not a
 *    hard line where a flat plane meets the sky. Trees and rocks stand on the same height, so nothing floats or sinks.
 *  - `groundMesh` is the triangles of that ground, with a slow patchwork of lighter and darker (so the tiling never shows far away).
 *
 * Everything is a pure function of its numbers, so a scene looks the same on every device and in every exported frame. The renderer
 * (babylon-builders.ts) only turns these arrays into a mesh and a texture.
 */

export const GROUND_SURFACES = ["flat", "grass", "sand", "snow", "dirt", "rock"] as const;
export type GroundSurface = (typeof GROUND_SURFACES)[number];
export const isGroundSurface = (value: unknown): value is GroundSurface => typeof value === "string" && (GROUND_SURFACES as readonly string[]).includes(value);

/** Within this distance of the middle the ground is exactly flat. */
export const FLAT_RADIUS = 14;
/** From this distance on, the hills have their full height. */
export const FULL_RADIUS = 80;
/** How many metres one copy of the texture covers. */
export const TEXTURE_METRES: Readonly<Record<GroundSurface, number>> = { flat: 1, grass: 5, sand: 4, snow: 6, dirt: 4, rock: 6 };
/** The average brightness of every texture. */
export const TEXTURE_MEAN = 0.9;

// ---- noise -------------------------------------------------------------------------------------

/** A hash of a whole-number point and a seed, 0 up to (not including) 1. */
function hash(ix: number, iy: number, seed: number): number {
  let h = (Math.imul(ix | 0, 374761393) + Math.imul(iy | 0, 668265263) + Math.imul(seed | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);
const mod = (a: number, n: number): number => ((a % n) + n) % n;

/** Value noise on a lattice, 0 to 1. With a period (whole numbers), the pattern repeats every `px` by `py` cells without a seam. */
export function valueNoise(x: number, y: number, seed: number, px = 0, py = 0): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = fade(x - x0);
  const fy = fade(y - y0);
  const at = (ix: number, iy: number): number => hash(px > 0 ? mod(ix, px) : ix, py > 0 ? mod(iy, py) : iy, seed);
  const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * fx;
  const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * fx;
  return a + (b - a) * fy;
}

/** Layers of value noise (each twice as fine and half as strong), 0 to 1, with a period at the coarsest layer. */
export function fbm(x: number, y: number, seed: number, octaves: number, px = 0, py = 0): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise(x * f, y * f, seed + o * 101, px > 0 ? px * f : 0, py > 0 ? py * f : 0);
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

// ---- texture -----------------------------------------------------------------------------------

interface SurfaceRecipe {
  /** A colour multiplier per channel: how much the picture leans toward a hue (1 = none). */
  tint: readonly [number, number, number];
  /** How much brighter and darker the picture goes around its average. */
  contrast: number;
  /** The pattern, 0 to 1, at a point (u, v in 0..1 over the tile) of a `size`-pixel picture. */
  pattern(u: number, v: number, size: number, seed: number): number;
}

const RECIPES: Readonly<Record<Exclude<GroundSurface, "flat">, SurfaceRecipe>> = {
  grass: {
    tint: [0.96, 1, 0.9],
    contrast: 0.55,
    // patches of lighter and darker turf, then fine grass (noise that is the same in every direction, so nothing looks streaked when it is
    // seen at a slant) and a few soft dark clumps
    pattern: (u, v, size, seed) => {
      const patch = fbm(u * 4, v * 4, seed, 4, 4, 4);
      const blades = valueNoise(u * 128, v * 128, seed + 7, 128, 128) * 0.55 + valueNoise(u * 256, v * 256, seed + 9, 256, 256) * 0.45;
      const clump = Math.max(0, valueNoise(u * 12, v * 12, seed + 13, 12, 12) - 0.62) * 1.6;
      return 0.35 + patch * 0.4 + blades * 0.3 - clump * 0.15;
    },
  },
  sand: {
    tint: [1, 0.98, 0.93],
    contrast: 0.32,
    // wind ripples (bent stripes), and fine grains
    pattern: (u, v, size, seed) => {
      const bend = (fbm(u * 3, v * 3, seed, 3, 3, 3) - 0.5) * 2.2;
      const ripple = 0.5 + 0.5 * Math.sin((u * 7 + bend) * Math.PI * 2);
      const grain = valueNoise(u * size, v * size, seed + 5, size, size);
      return 0.35 + ripple * 0.2 + grain * 0.35 + fbm(u * 5, v * 5, seed + 3, 3, 5, 5) * 0.2;
    },
  },
  snow: {
    tint: [0.97, 0.99, 1],
    contrast: 0.14,
    // soft drifts, with the odd bright sparkle
    pattern: (u, v, size, seed) => {
      const drift = fbm(u * 3, v * 3, seed, 4, 3, 3);
      const spark = valueNoise(u * size, v * size, seed + 17, size, size);
      return 0.55 + drift * 0.35 + (spark > 0.93 ? 0.3 : 0) + spark * 0.08;
    },
  },
  dirt: {
    tint: [1, 0.95, 0.88],
    contrast: 0.5,
    // blotches of damp and dry earth with small stones
    pattern: (u, v, size, seed) => {
      const blotch = fbm(u * 5, v * 5, seed, 5, 5, 5);
      const pebble = valueNoise(u * 48, v * 48, seed + 23, 48, 48);
      return 0.25 + blotch * 0.55 + (pebble > 0.86 ? 0.28 : 0) + valueNoise(u * size, v * size, seed + 29, size, size) * 0.12;
    },
  },
  rock: {
    tint: [0.98, 0.98, 1],
    contrast: 0.6,
    // ridged noise: bright ridges and dark cracks, so the ground reads as rock
    pattern: (u, v, size, seed) => {
      const ridge = 1 - Math.abs(fbm(u * 4, v * 4, seed, 4, 4, 4) * 2 - 1);
      const fine = fbm(u * 24, v * 24, seed + 31, 3, 24, 24);
      return 0.2 + ridge * ridge * 0.5 + fine * 0.3;
    },
  },
};

/**
 * RGBA bytes of a tiling picture, `size` by `size`. Its average brightness is `TEXTURE_MEAN` (so multiplying by a colour keeps that colour
 * as the average) and its left edge continues into its right edge, and its top into its bottom, so copies side by side show no seam.
 */
export function groundTexture(surface: GroundSurface, size: number, seed: number): Uint8Array {
  const n = Math.max(8, Math.min(1024, Math.floor(size)));
  const out = new Uint8Array(n * n * 4);
  if (surface === "flat") {
    out.fill(255);
    return out;
  }
  const recipe = RECIPES[surface];
  const values = new Float64Array(n * n);
  let sum = 0;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const value = recipe.pattern(x / n, y / n, n, seed);
      values[y * n + x] = value;
      sum += value;
    }
  }
  const mean = sum / (n * n);
  // spread about the average by the contrast, so the picture has the strength the surface wants, then settle its average on TEXTURE_MEAN
  let spread = 0;
  for (let i = 0; i < values.length; i++) spread += (values[i] - mean) ** 2;
  const sd = Math.sqrt(spread / values.length) || 1;
  const gain = (recipe.contrast * 0.25) / sd;
  const tinted = recipe.tint;
  const bytes = new Float64Array(n * n * 3);
  let total = 0;
  for (let i = 0; i < values.length; i++) {
    const v = TEXTURE_MEAN + (values[i] - mean) * gain;
    for (let c = 0; c < 3; c++) {
      const s = Math.min(1, Math.max(0, v * tinted[c]));
      bytes[i * 3 + c] = s;
      total += s;
    }
  }
  // the tint and the clamp move the average a little: put it back
  const fix = TEXTURE_MEAN / (total / (n * n * 3));
  for (let i = 0; i < values.length; i++) {
    out[i * 4] = Math.round(Math.min(1, bytes[i * 3] * fix) * 255);
    out[i * 4 + 1] = Math.round(Math.min(1, bytes[i * 3 + 1] * fix) * 255);
    out[i * 4 + 2] = Math.round(Math.min(1, bytes[i * 3 + 2] * fix) * 255);
    out[i * 4 + 3] = 255;
  }
  return out;
}

// ---- hills -------------------------------------------------------------------------------------

const smooth = (t: number): number => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/** The height of the ground at a point (x, z in metres, the stage at 0, 0). `relief` is the hills' height in metres; 0 is dead flat. */
export function terrainHeight(x: number, z: number, relief: number, seed: number): number {
  if (!(relief > 0)) return 0;
  const reach = smooth((Math.hypot(x, z) - FLAT_RADIUS) / (FULL_RADIUS - FLAT_RADIUS));
  if (reach <= 0) return 0;
  const broad = fbm(x / 70 + 11.3, z / 70 - 4.7, seed, 4);
  // 0.4 lifts the average above the stage's level, so the land rises toward the horizon more than it dips below it
  return Math.round(relief * reach * ((broad - 0.5) * 2 + 0.4) * 1000) / 1000;
}

/** A slow patchwork of lighter and darker, 0.84 to 1.12, for the vertex colours (it hides the picture's tiling at a distance). */
export function groundPatch(x: number, z: number, seed: number): number {
  return 0.84 + 0.28 * fbm(x / 38 + 3.1, z / 38 + 9.7, seed + 977, 4);
}

// ---- mesh --------------------------------------------------------------------------------------

export interface GroundMeshSpec {
  /** Size of the sheet in metres along its own x and y. */
  width: number;
  depth: number;
  /** Squares along each side (the sheet is made of segments × segments squares). */
  segments: number;
  relief: number;
  seed: number;
  /** Where the sheet's middle is in the world (x, z), so the hills line up with where it really is. */
  origin: readonly [number, number];
  /** The texture repeats once per this many metres. */
  tileMetres: number;
}

export interface GroundMesh {
  /** In the sheet's own space: x across, y along, z up out of its face (the height). Sized as a unit sheet (−0.5..0.5) when `unit` is set. */
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
}

/**
 * A flat sheet of triangles lying in the plane's own space (x across, y along, z = out of the face, so it works with the rotation of
 * [-90, 0, 0] that lays a plane down as a floor: the sheet's +y is the world's −z). Positions are in unit sheet space (−0.5 to 0.5) so the
 * object's size still scales it; the height is in metres, divided by `heightScale` (the object's z size, normally 1).
 */
export function groundMesh(spec: GroundMeshSpec, heightScale = 1): GroundMesh {
  const segs = Math.max(1, Math.min(255, Math.floor(spec.segments)));
  const verts = (segs + 1) * (segs + 1);
  const positions = new Float32Array(verts * 3);
  const colors = new Float32Array(verts * 4);
  const uvs = new Float32Array(verts * 2);
  const heights = new Float64Array(verts);
  const worldAt = (ix: number, iy: number): [number, number] => {
    const u = ix / segs - 0.5;
    const v = iy / segs - 0.5;
    // rotation of −90° about x turns the sheet's +y into the world's −z
    return [spec.origin[0] + u * spec.width, spec.origin[1] - v * spec.depth];
  };
  for (let iy = 0; iy <= segs; iy++) {
    for (let ix = 0; ix <= segs; ix++) {
      const k = iy * (segs + 1) + ix;
      const [wx, wz] = worldAt(ix, iy);
      const h = terrainHeight(wx, wz, spec.relief, spec.seed);
      heights[k] = h;
      positions[k * 3] = ix / segs - 0.5;
      positions[k * 3 + 1] = iy / segs - 0.5;
      positions[k * 3 + 2] = h / Math.max(1e-6, heightScale);
      const patch = groundPatch(wx, wz, spec.seed);
      colors[k * 4] = patch;
      colors[k * 4 + 1] = patch;
      colors[k * 4 + 2] = patch;
      colors[k * 4 + 3] = 1;
      uvs[k * 2] = (ix / segs) * (spec.width / spec.tileMetres);
      uvs[k * 2 + 1] = (iy / segs) * (spec.depth / spec.tileMetres);
    }
  }
  // normals from the slope between neighbours, in metres (the sheet may be stretched), as up = +z of the sheet
  const normals = new Float32Array(verts * 3);
  const stepX = spec.width / segs;
  const stepY = spec.depth / segs;
  for (let iy = 0; iy <= segs; iy++) {
    for (let ix = 0; ix <= segs; ix++) {
      const k = iy * (segs + 1) + ix;
      const left = heights[iy * (segs + 1) + Math.max(0, ix - 1)];
      const right = heights[iy * (segs + 1) + Math.min(segs, ix + 1)];
      const down = heights[Math.max(0, iy - 1) * (segs + 1) + ix];
      const up = heights[Math.min(segs, iy + 1) * (segs + 1) + ix];
      const dx = (right - left) / (stepX * (Math.min(segs, ix + 1) - Math.max(0, ix - 1)));
      const dy = (up - down) / (stepY * (Math.min(segs, iy + 1) - Math.max(0, iy - 1)));
      const len = Math.hypot(dx, dy, 1);
      normals[k * 3] = -dx / len;
      normals[k * 3 + 1] = -dy / len;
      normals[k * 3 + 2] = 1 / len;
    }
  }
  const indices = new Uint32Array(segs * segs * 6);
  let i = 0;
  for (let iy = 0; iy < segs; iy++) {
    for (let ix = 0; ix < segs; ix++) {
      const a = iy * (segs + 1) + ix;
      const b = a + 1;
      const c = a + segs + 1;
      const d = c + 1;
      // counter-clockwise seen from +z (the face a plane shows)
      indices[i++] = a; indices[i++] = b; indices[i++] = d;
      indices[i++] = a; indices[i++] = d; indices[i++] = c;
    }
  }
  return { positions, normals, colors, uvs, indices };
}
