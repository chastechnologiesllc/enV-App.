/**
 * Makes the stock people models (the library's two rigged bodies) look like the person that was asked for: a boy is slimmer with a
 * bigger head, wears a shirt, shorts and shoes, has hair and the skin colour that was named, and every part of the body (chest, legs,
 * arms, neck, head, hands, feet...) can be tuned. The maths is in body-tune.ts, body-look.ts and body-garments.ts (tested without a
 * browser); this file only applies it to the loaded Babylon model: the reshaped skin goes into the vertex buffers, the reshaped
 * skeleton into the bone nodes, and the same skeleton is handed back for the pose retarget and the physics.
 *
 * NOTE: needs a browser with WebGL and the `babylonjs` package, so it is not run by the Node tests.
 */
import * as B from "babylonjs";
import { BEARD_PIECE, HAIR_PIECE, STOCK_HAIR_BASE, STOCK_SKIN_BASE, tintToward } from "./body-look.ts";
import type { HumanLook } from "./body-look.ts";
import { STOCK_BODY_HEIGHT, buildGarment, landmarksOf, outfitBoxes } from "./body-garments.ts";
import { buildSkirt } from "./body-skirt.ts";
import type { BodyGeometry, Garment } from "./body-garments.ts";
import { boneShapes, bodyMassKg, extentY, shapeBody, tuneSkeleton } from "./body-tune.ts";
import type { BodyTune, ShapedBody, TunedSkeleton } from "./body-tune.ts";
import { bindSkeletonFromGlb, prepareHumanoid } from "./humanoid-retarget.ts";
import type { Humanoid } from "./humanoid-retarget.ts";

export interface PersonEnvironment {
  scene: B.Scene;
  shadows: B.ShadowGenerator | null;
  /** The bytes of a library model (the hair pieces), or null when they are not available. */
  getBytes(name: string): Promise<Uint8Array | null>;
}

export interface DressedPerson {
  /** The lowest and highest point of the tuned skin in the model's own units. */
  extent: { minY: number; maxY: number };
  /** The model's own height with the build and age's shape but none of the person's own adjustments: `height` is the person's height with this shape, so the fit scales by `height / referenceHeight`. */
  referenceHeight: number;
  /** The tuned skeleton, ready for the pose retarget and the ragdoll (humanoid-retarget.ts, physics-ragdoll.ts). */
  humanoid: Humanoid;
  /** The model's bone nodes in the order of `humanoid.bind.names`. */
  joints: (B.TransformNode | undefined)[];
  /** The body's weight for the physics, in kilograms. */
  massKg: number;
  /** The shirt's material, so a colour animation recolours the shirt and never the skin. */
  shirt?: B.PBRMaterial;
  /** Materials made here: the character's root disposes the meshes (they hang under it), but not these. */
  disposables: { dispose(): void }[];
  /** What was done, in plain words, for the notes. */
  applied: string[];
}

const c3 = (hex: string): B.Color3 => B.Color3.FromHexString(/^#[0-9a-fA-F]{6}$/.test(hex) ? hex : "#808080");

function cloth(scene: B.Scene, name: string, hex: string, roughness: number): B.PBRMaterial {
  const mat = new B.PBRMaterial(name, scene);
  mat.usePhysicalLightFalloff = false;
  mat.useGLTFLightFalloff = false;
  mat.albedoColor = c3(hex);
  mat.metallic = 0;
  mat.roughness = roughness;
  // Open edges (a hem, a sleeve) show the inside of the cloth, and the winding of a mirrored model must not matter.
  mat.backFaceCulling = false;
  mat.twoSidedLighting = true;
  mat.maxSimultaneousLights = 8;
  return mat;
}

/** Loads a .glb from bytes into the scene; every top-level node is parented to `parent`. */
async function importPiece(scene: B.Scene, bytes: Uint8Array, parent: B.TransformNode): Promise<B.ISceneLoaderAsyncResult | null> {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "model/gltf-binary" }));
  try {
    const result = await B.SceneLoader.ImportMeshAsync("", "", url, scene, undefined, ".glb");
    for (const n of [...result.meshes, ...result.transformNodes]) if (!n.parent) n.parent = parent;
    return result;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The body: the skinned mesh with the most vertices (the eyes and eyebrows are skinned too, but small). */
function pickBody(meshes: readonly B.AbstractMesh[]): B.Mesh | undefined {
  let best: B.Mesh | undefined;
  for (const m of meshes) {
    if (!(m instanceof B.Mesh) || !m.skeleton) continue;
    if (!best || m.getTotalVertices() > best.getTotalVertices()) best = m;
  }
  return best && best.getTotalVertices() > 2000 ? best : undefined;
}

function readGeometry(mesh: B.Mesh): BodyGeometry | undefined {
  const positions = mesh.getVerticesData(B.VertexBuffer.PositionKind);
  const joints = mesh.getVerticesData(B.VertexBuffer.MatricesIndicesKind);
  const weights = mesh.getVerticesData(B.VertexBuffer.MatricesWeightsKind);
  const indices = mesh.getIndices();
  if (!positions || !joints || !weights || !indices) return undefined;
  // more than four influences per vertex would need the "extra" buffers, which this fitting does not read
  if (mesh.getVerticesData(B.VertexBuffer.MatricesIndicesExtraKind)) return undefined;
  const n = positions.length / 3;
  if (joints.length !== n * 4 || weights.length !== n * 4) return undefined;
  let normals = mesh.getVerticesData(B.VertexBuffer.NormalKind);
  if (!normals || normals.length !== positions.length) {
    const computed: number[] = [];
    B.VertexData.ComputeNormals(positions, indices, computed);
    normals = computed;
  }
  return {
    positions: positions instanceof Float32Array ? positions : Float32Array.from(positions),
    normals: normals instanceof Float32Array ? normals : Float32Array.from(normals),
    indices,
    joints,
    weights,
  };
}

function garmentMesh(env: PersonEnvironment, body: B.Mesh, name: string, g: Garment, material: B.Material): B.Mesh {
  const mesh = new B.Mesh(name, env.scene);
  const data = new B.VertexData();
  data.positions = g.positions;
  data.normals = g.normals;
  data.indices = g.indices;
  data.applyToMesh(mesh, false);
  mesh.setVerticesData(B.VertexBuffer.MatricesIndicesKind, Float32Array.from(g.joints), false);
  mesh.setVerticesData(B.VertexBuffer.MatricesWeightsKind, g.weights, false);
  mesh.numBoneInfluencers = 4;
  mesh.skeleton = body.skeleton;
  mesh.parent = body.parent;
  mesh.position.copyFrom(body.position);
  mesh.scaling.copyFrom(body.scaling);
  if (body.rotationQuaternion) mesh.rotationQuaternion = body.rotationQuaternion.clone();
  else mesh.rotation.copyFrom(body.rotation);
  mesh.material = material;
  mesh.receiveShadows = true;
  // a skinned mesh's resting bounds are not where it ends up when posed
  mesh.alwaysSelectAsActiveMesh = true;
  env.shadows?.addShadowCaster(mesh);
  return mesh;
}

/** Tints a model material that carries a texture so that the texture's average colour comes out as `target`. */
function tintMaterial(material: B.Material | null, base: string, target: string): boolean {
  if (!(material instanceof B.PBRMaterial)) return false;
  const [r, g, b] = tintToward(base, target);
  material.albedoColor = new B.Color3(r, g, b);
  return true;
}

/** Reshapes one skinned mesh in place with the tuned skin. Returns the shaped result, or undefined when the mesh could not be read. */
function reshape(mesh: B.Mesh, shapes: ReturnType<typeof boneShapes>, sk: TunedSkeleton): ShapedBody | undefined {
  const geometry = readGeometry(mesh);
  if (!geometry) return undefined;
  const shaped = shapeBody(geometry, shapes, sk.delta);
  mesh.setVerticesData(B.VertexBuffer.PositionKind, shaped.rest, false);
  if (shaped.normals) mesh.setVerticesData(B.VertexBuffer.NormalKind, shaped.normals, false);
  mesh.refreshBoundingInfo();
  mesh.alwaysSelectAsActiveMesh = true;
  return shaped;
}

/**
 * Dresses a loaded stock body. Returns undefined when the model is not one it can fit (no skeleton the retarget understands, a
 * skin it cannot read), in which case the caller keeps the model as it was.
 *
 * @param result     the loaded body model (its top-level nodes are already under `fit`)
 * @param bytes      the file's bytes, for reading the skeleton
 * @param request    which colours the person actually asked for (the rest keep the model's own look)
 */
export async function dressPerson(
  env: PersonEnvironment,
  result: B.ISceneLoaderAsyncResult,
  bytes: Uint8Array,
  look: HumanLook,
  request: { skin: boolean; hairColor: boolean },
  fit: B.TransformNode,
): Promise<DressedPerson | undefined> {
  const bind = bindSkeletonFromGlb(bytes);
  if (!bind.ok) return undefined;
  const prepared = prepareHumanoid(bind.bind);
  if (!prepared.ok) return undefined;
  const rig = prepared.humanoid;
  const body = pickBody(result.meshes);
  if (!body) return undefined;
  const geometry = readGeometry(body);
  if (!geometry) return undefined;

  const applied: string[] = [];
  const disposables: { dispose(): void }[] = [];
  const landmarks = landmarksOf(rig, geometry);
  const byName = new Map<string, B.TransformNode>();
  for (const n of result.transformNodes) if (!byName.has(n.name)) byName.set(n.name, n);
  const joints = bind.bind.names.map((name) => byName.get(name));
  const headNode = joints[rig.map.head];

  // 1. the shape: what the build and age make of the body (which `height` refers to) and then the person's own adjustments on top
  const geometryForShape = { positions: geometry.positions, joints: geometry.joints, weights: geometry.weights, normals: geometry.normals };
  const shapeFor = (tune: BodyTune): { shapes: ReturnType<typeof boneShapes>; sk: TunedSkeleton; shaped: ShapedBody } => {
    const shapes = boneShapes(rig, tune);
    const sk = tuneSkeleton(rig, shapes, tune);
    return { shapes, sk, shaped: shapeBody(geometryForShape, shapes, sk.delta) };
  };
  const same = (Object.keys(look.tune) as (keyof BodyTune)[]).every((k) => Math.abs(look.tune[k] - look.preset[k]) < 1e-9);
  const final = shapeFor(look.tune);
  const reference = same ? final : shapeFor(look.preset);
  const referenceHeight = (() => {
    const e = extentY(reference.shaped.final);
    return e.maxY - e.minY;
  })();

  // 1a. hair and beard are separate meshes that ride on the head bone: put them under the head while the skeleton is still in the stock
  // pose (a parent change keeps where a node is), and size them with the head
  const pieces: string[] = [];
  if (look.hair !== "bald") pieces.push(HAIR_PIECE[look.hair]);
  if (look.beard) pieces.push(BEARD_PIECE);
  if (headNode) {
    const hairMaterial = cloth(env.scene, "hair-material", look.hairColor, 0.55);
    disposables.push(hairMaterial);
    for (const id of pieces) {
      const pieceBytes = await env.getBytes(id);
      if (!pieceBytes) continue;
      const piece = await importPiece(env.scene, pieceBytes, fit);
      if (!piece) continue;
      for (const m of piece.meshes) {
        const old = m.material;
        if (m.getTotalVertices() === 0) continue;
        m.material = hairMaterial;
        old?.dispose(true, true); // the grey hair textures are large and the flat colour does not need them
        m.receiveShadows = true;
        env.shadows?.addShadowCaster(m);
        m.alwaysSelectAsActiveMesh = true;
      }
      const top = piece.meshes.find((m) => m.parent === fit);
      top?.computeWorldMatrix(true);
      headNode.computeWorldMatrix(true);
      top?.setParent(headNode);
      // the head grows about its own joint, which is the head node's origin, so the piece's place and size grow with it
      if (top && look.tune.headSize !== 1) {
        top.position.scaleInPlace(look.tune.headSize);
        top.scaling.scaleInPlace(look.tune.headSize);
      }
      applied.push(id === BEARD_PIECE ? "beard" : "hair");
    }
  }

  // 1b. the skin of every skinned mesh (body, eyes, eyebrows...) goes to its new shape, and the bone nodes to their new places
  reshape(body, final.shapes, final.sk);
  for (const m of result.meshes) if (m !== body && m instanceof B.Mesh && m.skeleton) reshape(m, final.shapes, final.sk);
  joints.forEach((node, i) => {
    if (!node) return;
    const t = final.sk.bind.translations[i] as readonly [number, number, number];
    const o = bind.bind.translations[i] as readonly [number, number, number];
    if (Math.abs(t[0] - o[0]) + Math.abs(t[1] - o[1]) + Math.abs(t[2] - o[2]) > 1e-9) node.position.copyFromFloats(t[0], t[1], t[2]);
  });
  const tunedRig = prepareHumanoid(final.sk.bind);
  const humanoid = tunedRig.ok ? tunedRig.humanoid : rig;
  if (!same || look.tune.headSize !== 1) applied.push("proportions");

  // 2. skin and eyebrows
  if (request.skin && tintMaterial(body.material, STOCK_SKIN_BASE, look.skin)) applied.push("skin");
  for (const m of result.meshes) {
    if (m === body) continue;
    // the eyebrows are the only part of the body model that uses the hair material
    if (m.material && /hair/i.test(m.material.name)) tintMaterial(m.material, STOCK_HAIR_BASE, look.hairColor);
  }

  // 3. clothes, cut from the skin (on the model's own positions, emitted on the shaped skin)
  const surface = { positions: final.shaped.rest, normals: final.shaped.normals ?? geometry.normals };
  const boxes = outfitBoxes(look.top, look.bottom, look.footwear, landmarks);
  const make = (key: "top" | "bottom" | "shoes", name: string, hex: string, roughness: number): B.PBRMaterial | undefined => {
    const box = boxes[key];
    if (!box) return undefined;
    const g = buildGarment(geometry, surface, box);
    if (!g) return undefined;
    const material = cloth(env.scene, `${name}-material`, hex, roughness);
    garmentMesh(env, body, name, g, material);
    disposables.push(material);
    applied.push(key);
    return material;
  };
  const shirt = make("top", "shirt", look.shirt, 0.82);
  if (look.bottom === "skirt" || look.bottom === "gown") {
    const e = extentY(final.shaped.final);
    const g = buildSkirt(rig, { worldPosition: final.sk.worldPosition, delta: final.sk.delta, skin: final.shaped.final }, look.bottom, (e.maxY - e.minY) / STOCK_BODY_HEIGHT);
    if (g) {
      const material = cloth(env.scene, `${look.bottom}-material`, look.pants, look.bottom === "gown" ? 0.6 : 0.78);
      garmentMesh(env, body, look.bottom, g, material);
      disposables.push(material);
      applied.push(look.bottom);
    }
  } else make("bottom", look.bottom === "shorts" ? "shorts" : "trousers", look.pants, 0.78);
  make("shoes", "shoes", look.shoes, 0.55);

  const massKg = bodyMassKg(look.height, look.tune);
  return { extent: extentY(final.shaped.final), referenceHeight, humanoid, joints, massKg, shirt, disposables, applied };
}
