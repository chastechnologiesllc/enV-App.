/**
 * Runs the simulation once and records it ("bake"): scene in, a .sim file (sim-file.ts) and the scene with its `sim`
 * reference out. Playback then only reads the file, on every platform, so the preview, the export and the phone all
 * show the same motion and nothing is simulated while a video renders.
 *
 * Time: the world steps at SOLVER_HZ (240, or the nearest multiple of the frame rate above it) and a pose is recorded at
 * every frame of the scene. Kinematic bodies (moved by the scene's own animation) are read from the frame sampler, so
 * a pusher or a rising flood in the scene moves things exactly as drawn.
 */
import { frameCount } from "./animation.ts";
import { createFrameSampler, eulerToQuaternion } from "./frame-state.ts";
import { WATER_DENSITY, getMaterial } from "./physics-materials.ts";
import { SOLVER_VERSION, physicsInputHash, planPhysics } from "./physics-plan.ts";
import { shapeVolume } from "./physics-shapes.ts";
import type { PhysicsPlan, PlannedBody } from "./physics-plan.ts";
import { PhysicsWorld, quatToMat } from "./physics-solver.ts";
import type { Body, Fluid } from "./physics-solver.ts";
import { encodeSim } from "./sim-file.ts";
import type { SimData, SimRun, SimTrack } from "./sim-file.ts";
import { sha256Hex } from "./sha256.ts";
import type { Scene, SceneIssue, SimReference, Vec3, Vec4 } from "./types.ts";
import { waveHeightAt } from "./water.ts";

export { SOLVER_VERSION };
/** The solver's step rate: the lowest multiple of the scene's frame rate that is at least this. */
export const SOLVER_HZ = 240;
export const DEFAULT_SIM_FILE = "physics.sim";

export interface BakeResult {
  ok: true;
  /** The scene with `sim` set to the new file. */
  scene: Scene;
  /** The exact bytes of the file the `sim` reference describes. */
  bytes: Uint8Array;
  data: SimData;
  reference: SimReference;
  /** Plain-words things to know (approximated shapes, ignored animation, a body that went unstable). */
  issues: SceneIssue[];
  stats: { frames: number; bodies: number; recordedFrames: number; bytes: number; solverHz: number };
}
export type BakeOutcome = BakeResult | { ok: false; reason: string };

export interface BakeOptions {
  /** The file name the scene will point at (default "physics.sim"). */
  fileName?: string;
}

const rotate = (q: Vec4, v: Vec3): Vec3 => {
  const m = quatToMat(q);
  return [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
};
const quaternionOf = (o: Scene["objects"][number]): Vec4 => o.quaternion ?? eulerToQuaternion(o.rotation, o.rotationOrder);

interface Live {
  planned: PlannedBody;
  body: Body;
  track: SimTrack;
  /** Was the body asleep when the last frame was recorded? */
  asleep: boolean;
  lastRecorded: number;
}

/** A bake that can be advanced a few frames at a time, so a screen can show progress and stay responsive. */
export class PhysicsBaker {
  readonly plan: PhysicsPlan;
  readonly frames: number;
  private readonly scene: Scene;
  private readonly fps: number;
  private readonly sub: number;
  private readonly dt: number;
  private readonly world: PhysicsWorld;
  private readonly live: Live[] = [];
  private readonly sampler: ReturnType<typeof createFrameSampler>;
  private readonly kinematic: Live[] = [];
  private readonly fluidFeeds: { index: number; fluid: Fluid; level: { x: number; y: number; z: number }; sizeX: number; sizeZ: number; params: { waveHeight: number; waveSpeed: number; flow: number }; animated: boolean }[] = [];
  private nextFrame = 0;
  private readonly fileName: string;

  constructor(scene: Scene, options: BakeOptions = {}) {
    this.scene = scene;
    this.plan = planPhysics(scene);
    this.fps = scene.settings.fps;
    this.frames = Math.max(1, frameCount(scene.settings));
    this.sub = Math.max(1, Math.ceil(SOLVER_HZ / this.fps));
    this.dt = 1 / (this.fps * this.sub);
    this.fileName = options.fileName ?? DEFAULT_SIM_FILE;
    this.sampler = createFrameSampler(scene, { motion: false });

    const animatedIds = new Set(scene.animations.map((t) => t.target));
    const fluids: Fluid[] = [];
    for (const f of this.plan.fluids) {
      const o = scene.objects[f.index];
      const params = {
        waveHeight: typeof o.params.waveHeight === "number" ? o.params.waveHeight : 0.1,
        waveSpeed: typeof o.params.waveSpeed === "number" ? o.params.waveSpeed : 1,
        flow: typeof o.params.flow === "number" ? o.params.flow : 0,
      };
      const level = { x: o.position[0], y: o.position[1], z: o.position[2] };
      const sizeX = (o.size?.[0] ?? 20) * Math.abs(o.scale[0]);
      const sizeZ = (o.size?.[2] ?? 20) * Math.abs(o.scale[2]);
      const fluid: Fluid = {
        density: WATER_DENSITY,
        minX: level.x - sizeX / 2,
        maxX: level.x + sizeX / 2,
        minZ: level.z - sizeZ / 2,
        maxZ: level.z + sizeZ / 2,
        maxWave: params.waveHeight,
        surface: (x, z, t) => level.y + waveHeightAt(x - level.x, z - level.z, t, params),
      };
      fluids.push(fluid);
      this.fluidFeeds.push({ index: f.index, fluid, level, sizeX, sizeZ, params, animated: animatedIds.has(o.id) });
    }
    this.world = new PhysicsWorld({ fluids });

    for (const planned of this.plan.bodies) {
      const o = scene.objects[planned.index];
      const material = getMaterial(planned.material);
      const q = planned.quaternion ?? quaternionOf(o);
      const centre = this.add(planned.position ?? o.position, rotate(q, planned.shape.offset));
      const body = this.world.addBody({
        id: planned.id,
        kind: planned.kind,
        shape: planned.shape.shape,
        position: centre,
        quaternion: q,
        velocity: planned.kind === "dynamic" ? planned.velocity : undefined,
        density: planned.shape.massKg !== undefined ? planned.shape.massKg / shapeVolume(planned.shape.shape) : material.density,
        friction: material.friction,
        restitution: material.restitution,
        drag: material.drag,
      });
      const entry: Live = { planned, body, track: { id: planned.id, runs: [], positions: [], quaternions: [] }, asleep: false, lastRecorded: -1 };
      if (planned.kind === "dynamic") this.live.push(entry);
      if (planned.kind === "kinematic") this.kinematic.push(entry);
    }
  }

  private add(a: Vec3, b: Vec3): Vec3 {
    return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  }

  /** True when there is something that moves: a falling body to record. */
  get hasWork(): boolean {
    return this.live.length > 0;
  }
  get done(): boolean {
    return this.nextFrame >= this.frames;
  }
  get progress(): number {
    return Math.min(1, this.nextFrame / this.frames);
  }

  /** Bake up to `count` more frames. */
  advance(count: number): void {
    for (let n = 0; n < count && !this.done; n++) {
      this.record(this.nextFrame);
      if (this.nextFrame < this.frames - 1) this.stepFrame(this.nextFrame);
      this.nextFrame++;
    }
  }

  private record(frame: number): void {
    for (const l of this.live) {
      const b = l.body;
      const awakeNow = !b.asleep;
      if (frame === 0 || awakeNow || !l.asleep) {
        const origin = this.originOf(l);
        const runs = l.track.runs;
        const last = runs[runs.length - 1];
        if (last && last.start + last.count === frame) last.count++;
        else runs.push({ start: frame, count: 1 } satisfies SimRun);
        l.track.positions.push(origin[0], origin[1], origin[2]);
        l.track.quaternions.push(b.q[0], b.q[1], b.q[2], b.q[3]);
        l.lastRecorded = frame;
      }
      l.asleep = b.asleep;
    }
  }

  /** Where the object's own origin is, given where its solid's centre is. */
  private originOf(l: Live): Vec3 {
    const o = rotate(l.body.q, l.planned.shape.offset);
    return [l.body.p[0] - o[0], l.body.p[1] - o[1], l.body.p[2] - o[2]];
  }

  private stepFrame(frame: number): void {
    const t0 = frame / this.fps;
    const needSampler = this.kinematic.length > 0 || this.fluidFeeds.some((f) => f.animated);
    for (let s = 0; s < this.sub; s++) {
      const t = t0 + s * this.dt;
      if (needSampler) {
        const state = this.sampler((t + this.dt) * this.fps);
        for (const k of this.kinematic) {
          const st = state.objects[k.planned.index];
          k.body.target = { p: this.add(st.position, rotate(st.quaternion, k.planned.shape.offset)), q: st.quaternion };
        }
        const atStart = this.fluidFeeds.some((f) => f.animated) ? this.sampler(t * this.fps) : state;
        for (const f of this.fluidFeeds) {
          if (!f.animated) continue;
          const st = atStart.objects[f.index];
          f.level.x = st.position[0];
          f.level.y = st.position[1];
          f.level.z = st.position[2];
          f.fluid.minX = st.position[0] - f.sizeX / 2;
          f.fluid.maxX = st.position[0] + f.sizeX / 2;
          f.fluid.minZ = st.position[2] - f.sizeZ / 2;
          f.fluid.maxZ = st.position[2] + f.sizeZ / 2;
        }
      }
      this.world.step(this.dt, t);
    }
  }

  /** Finish: encode the file and attach it to the scene. Call once `done` is true. */
  finish(): BakeOutcome {
    if (this.live.length === 0) return { ok: false, reason: "No object in the scene has a falling (dynamic) physics body, so there is nothing to simulate." };
    const inputHash = physicsInputHash(this.scene);
    const data: SimData = { fps: this.fps, frameCount: this.frames, solverHz: Math.round(this.fps * this.sub), inputHash, tracks: this.live.map((l) => l.track) };
    const bytes = encodeSim(data);
    const reference: SimReference = { file: this.fileName, sha256: sha256Hex(bytes) };
    const issues: SceneIssue[] = [...this.plan.issues];
    for (const note of this.world.notes) issues.push({ severity: "warning", code: "physics-unstable", path: "$.objects", message: note, fix: "Make the object a little larger or heavier, or start it slower, then run again." });
    return {
      ok: true,
      scene: { ...this.scene, sim: reference },
      bytes,
      data,
      reference,
      issues,
      stats: { frames: this.frames, bodies: this.live.length, recordedFrames: this.live.reduce((n, l) => n + l.track.positions.length / 3, 0), bytes: bytes.length, solverHz: data.solverHz },
    };
  }
}

/** Bake the whole scene in one go (tests, tools and short scenes). */
export function bakePhysics(scene: Scene, options: BakeOptions = {}): BakeOutcome {
  const baker = new PhysicsBaker(scene, options);
  if (!baker.hasWork) return baker.finish();
  baker.advance(baker.frames);
  return baker.finish();
}

export interface AsyncBakeOptions extends BakeOptions {
  onProgress?: (fraction: number) => void;
  /** Return true to stop; the promise then resolves to `{ ok: false, reason: "cancelled" }`. */
  shouldCancel?: () => boolean;
  /** Frames to bake between pauses (default 12). */
  chunk?: number;
}

/** Bake without freezing the screen: a short pause between chunks lets the page draw and respond. */
export async function bakePhysicsAsync(scene: Scene, options: AsyncBakeOptions = {}): Promise<BakeOutcome> {
  const baker = new PhysicsBaker(scene, options);
  if (!baker.hasWork) return baker.finish();
  const chunk = options.chunk ?? 12;
  while (!baker.done) {
    if (options.shouldCancel?.()) return { ok: false, reason: "cancelled" };
    baker.advance(chunk);
    options.onProgress?.(baker.progress);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  return baker.finish();
}
