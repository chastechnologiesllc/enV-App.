/**
 * The look of the world round the stage, drawn with Babylon.js: a textured, gently rolling ground, and "scatter" objects, which are many
 * copies of one kind of scenery (pines, rocks, grass, clouds...) taken from the asset library's own models.
 *
 * The maths lives in ground-surface.ts, scatter-plan.ts and scenery-assets.ts (pure, tested in Node). This file only turns it into
 * meshes, so it needs a browser with WebGL and is not run by the Node tests.
 *
 * Each distinct model is downloaded and read once, then every copy of it is an instance of the same geometry and materials: sixty pines
 * cost the memory and draw calls of a handful of trees, which is what makes a wood affordable on a phone with 2 GB of memory.
 */
import * as B from "babylonjs";
import "babylonjs-loaders";
import type { BuildContext } from "./babylon-builders.ts";
import type { ObjectPlan } from "./object-plan.ts";
import { groundMesh, groundTexture, isGroundSurface, TEXTURE_METRES, terrainHeight } from "./ground-surface.ts";
import { planScatter } from "./scatter-plan.ts";
import type { Disc, Placement } from "./scatter-plan.ts";
import { getKit, isKitName } from "./scenery-assets.ts";
import type { Kit, KitModel } from "./scenery-assets.ts";
import type { SceneObject } from "./types.ts";

/** The flat list [x, z, radius, x, z, radius, ...] as discs. */
export function avoidDiscs(value: unknown): Disc[] {
  if (!Array.isArray(value)) return [];
  const out: Disc[] = [];
  for (let i = 0; i + 2 < value.length; i += 3) {
    const [x, z, r] = [value[i], value[i + 1], value[i + 2]];
    if (typeof x === "number" && typeof z === "number" && typeof r === "number") out.push({ x, z, r });
  }
  return out;
}

/** What a builder gives these functions to work with: where it is drawing, what it parents things to, and where to put things to throw away. */
export interface SceneryHost {
  ctx: BuildContext;
  root: B.TransformNode;
  disposables: { dispose(): void }[];
}

const num = (p: ObjectPlan, name: string): number => p.params[name] as number;

/** How much of a scatter's count each quality draws (the first ones of the layout, so a lower quality is the same wood with fewer trees). */
export const SCATTER_SHARE = { low: 0.35, medium: 0.7, high: 1 } as const;
/** How many squares each side of the ground is cut into, and how big its picture is, by quality. */
const GROUND_DETAIL = { low: { segments: 48, texture: 128 }, medium: { segments: 80, texture: 256 }, high: { segments: 112, texture: 256 } } as const;

const isFloor = (o: SceneObject): boolean => {
  const r = o.rotation ?? [0, 0, 0];
  return Math.abs(r[0] + 90) < 1 && Math.abs(r[1]) < 1 && Math.abs(r[2]) < 1;
};

/** The ground's own triangles and picture, for a floor with a surface or hills. Null for a plain flat sheet. */
export function buildGroundSurface(host: SceneryHost, o: SceneObject, p: ObjectPlan): { mesh: B.Mesh; texture: B.RawTexture | null } | null {
  if (p.type !== "plane") return null;
  const surface = isGroundSurface(p.params.surface) ? p.params.surface : "flat";
  const relief = isFloor(o) ? num(p, "relief") : 0;
  if (surface === "flat" && !(relief > 0)) return null;
  const { ctx } = host;
  const detail = GROUND_DETAIL[ctx.qualityName];
  const size = o.size ?? [1, 1, 1];
  const position = o.position ?? [0, 0, 0];
  const seed = Math.floor(num(p, "seed"));
  const data = groundMesh({
    width: size[0], depth: size[1], segments: detail.segments, relief, seed,
    origin: [position[0], position[2]], tileMetres: TEXTURE_METRES[surface],
  }, size[2] || 1);
  const mesh = new B.Mesh(o.id, ctx.scene);
  const vertexData = new B.VertexData();
  vertexData.positions = data.positions;
  vertexData.normals = data.normals;
  vertexData.colors = data.colors;
  vertexData.uvs = data.uvs;
  vertexData.indices = data.indices as unknown as B.IndicesArray;
  vertexData.applyToMesh(mesh);
  let texture: B.RawTexture | null = null;
  if (surface !== "flat") {
    texture = B.RawTexture.CreateRGBATexture(groundTexture(surface, detail.texture, seed), detail.texture, detail.texture, ctx.scene, true, false, B.Texture.TRILINEAR_SAMPLINGMODE);
    texture.wrapU = B.Texture.WRAP_ADDRESSMODE;
    texture.wrapV = B.Texture.WRAP_ADDRESSMODE;
    texture.anisotropicFilteringLevel = ctx.qualityName === "high" ? 8 : 4;
    // the picture is a brightness multiplier (it averages 0.9), not a photograph, so it is read as it is and not converted from sRGB
    texture.gammaSpace = false;
    host.disposables.push(texture);
  }
  return { mesh, texture };
}

interface LoadedModel {
  container: B.AssetContainer;
  /** Height of one in the model's own units and where its feet are, measured once. */
  height: number;
  minY: number;
}

async function loadKitModel(ctx: BuildContext, model: KitModel): Promise<LoadedModel | null> {
  const bytes = await ctx.assets.get(model.id);
  if (!bytes) return null;
  const container = await B.SceneLoader.LoadAssetContainerAsync("", bytes as unknown as ArrayBufferView, ctx.scene, undefined, ".glb");
  for (const material of container.materials) if (material instanceof B.PBRMaterial) {
    material.usePhysicalLightFalloff = false;
    material.useGLTFLightFalloff = false;
    // the pack's clouds are a grey-green; clouds are white with a soft grey underside, lit from within so they never go dark at dusk
    if (model.id.includes("_cloud_")) {
      material.albedoColor = new B.Color3(0.95, 0.96, 0.98);
      material.emissiveColor = new B.Color3(0.32, 0.33, 0.36);
      material.roughness = 1;
      material.metallic = 0;
    }
  }
  // measure one copy at the origin
  const probe = container.instantiateModelsToScene((name) => `${name}-probe`, false);
  let minY = Infinity;
  let maxY = -Infinity;
  for (const root of probe.rootNodes) {
    const meshes = [...(root instanceof B.AbstractMesh ? [root] : []), ...root.getChildMeshes(false)];
    for (const mesh of meshes) {
      if (mesh.getTotalVertices() === 0) continue;
      mesh.computeWorldMatrix(true);
      const box = mesh.getBoundingInfo().boundingBox;
      minY = Math.min(minY, box.minimumWorld.y);
      maxY = Math.max(maxY, box.maximumWorld.y);
    }
  }
  for (const root of probe.rootNodes) root.dispose(false, false);
  if (!(maxY - minY > 1e-4)) {
    container.dispose();
    return null;
  }
  return { container, height: maxY - minY, minY };
}

/** Builds a scatter: reads the layout, loads each model once, and puts an instance of it at every spot. */
export async function buildScatter(host: SceneryHost, o: SceneObject, p: ObjectPlan): Promise<void> {
  const { ctx, root } = host;
  if (ctx.look.preset !== "realistic") {
    ctx.notes.push(`The ${ctx.look.preset} look is drawn with lines and flat colour, so the scenery models of "${o.id}" are not drawn.`);
    return;
  }
  const name = p.params.kit;
  if (!isKitName(name)) return;
  const kit: Kit = getKit(name);
  if (kit.models.length === 0) {
    ctx.notes.push(`The asset library has no models for "${name}", so "${o.id}" is empty.`);
    return;
  }
  const count = Math.max(1, Math.round(num(p, "count") * SCATTER_SHARE[ctx.qualityName]));
  const placements = planScatter({
    kit, count,
    innerRadius: num(p, "innerRadius"), outerRadius: num(p, "outerRadius"), arc: num(p, "arc"),
    seed: Math.floor(num(p, "seed")), sizeScale: num(p, "sizeScale"), nearBias: num(p, "nearBias"),
    zMin: num(p, "zMin"), zMax: num(p, "zMax"), avoid: avoidDiscs(p.params.avoid),
  });
  if (placements.length === 0) return;

  // load every model the layout uses, a few at a time
  const used = [...new Set(placements.map((q) => q.model))];
  const loaded = new Map<number, LoadedModel>();
  let failed = 0;
  const queue = [...used];
  const worker = async (): Promise<void> => {
    for (let index = queue.shift(); index !== undefined; index = queue.shift()) {
      try {
        const model = await loadKitModel(ctx, kit.models[index] as KitModel);
        if (model) {
          loaded.set(index, model);
          host.disposables.push({ dispose: () => model.container.dispose() });
        } else failed++;
      } catch {
        failed++;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, used.length) }, worker));
  if (loaded.size === 0) {
    ctx.notes.push(`The ${name} models could not be downloaded, so "${o.id}" is empty.`);
    return;
  }
  if (failed > 0) ctx.notes.push(`${failed} of the ${used.length} ${name} models could not be downloaded, so "${o.id}" has fewer.`);

  const position = o.position ?? [0, 0, 0];
  const relief = num(p, "relief");
  const terrainSeed = Math.floor(num(p, "terrainSeed"));
  const shadowed = ctx.qualityName === "high";
  placements.forEach((q: Placement, n) => {
    const model = loaded.get(q.model);
    if (!model) return;
    const entries = model.container.instantiateModelsToScene((source) => `${o.id}-${n}-${source}`, false);
    const holder = new B.TransformNode(`${o.id}-${n}`, ctx.scene);
    holder.parent = root;
    for (const node of entries.rootNodes) node.parent = holder;
    const scale = kit.native ? q.scale : q.height / model.height;
    // Everything stands on the ground, a little way into it so a tree on a slope never stands on its toes. Clouds hang where the object is
    // (its height is how high up they float) and are not hazed by the fog, which would make them vanish.
    const sky = kit.name === "cloud";
    const ground = sky ? 0 : terrainHeight(position[0] + q.x, position[2] + q.z, relief, terrainSeed) - position[1];
    holder.position.set(q.x, ground - model.minY * scale - (kit.native || sky ? 0 : q.height * 0.015), q.z);
    if (sky) for (const mesh of holder.getChildMeshes(false)) mesh.applyFog = false;
    holder.rotation.y = q.yaw;
    holder.scaling.setAll(scale);
    for (const mesh of holder.getChildMeshes(false)) mesh.receiveShadows = shadowed;
  });
}
