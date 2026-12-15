/**
 * Reads the vertex data of a skinned mesh straight out of a .glb file's bytes (positions, normals, indices, joints, weights).
 * The renderer gets the same arrays from Babylon after it has loaded the model; this is for tests and build scripts that have no
 * WebGL, so the body-fitting maths (body-garments.ts) can be checked against the real, checked-in people models.
 */
import { readContainer } from "./glb-inspect.ts";

export interface SkinnedMeshData {
  name: string;
  positions: Float32Array;
  normals: Float32Array;
  /** Triangle corner indices. */
  indices: Uint32Array;
  /** Four joint numbers per vertex (an index into the skin's joint list). */
  joints: Uint16Array;
  /** Four weights per vertex. */
  weights: Float32Array;
  /** The name of the material the mesh uses, when it has one. */
  material?: string;
}

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const COMPONENT_BYTES: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const TYPE_COUNT: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

/** The file's binary chunk. */
function binChunk(data: Uint8Array): Uint8Array {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let offset = 12;
  while (offset + 8 <= data.byteLength) {
    const length = view.getUint32(offset, true);
    const type = view.getUint32(offset + 4, true);
    if (type === 0x004e4942) return data.subarray(offset + 8, offset + 8 + length);
    offset += 8 + length;
  }
  return new Uint8Array(0);
}

function readAccessor(doc: Json, bin: Uint8Array, index: number): { values: Float32Array | Uint32Array | Uint16Array; count: number; width: number } | undefined {
  const accessors = Array.isArray(doc.accessors) ? doc.accessors : [];
  const views = Array.isArray(doc.bufferViews) ? doc.bufferViews : [];
  const acc = accessors[index];
  if (!isObj(acc) || typeof acc.bufferView !== "number") return undefined;
  const view = views[acc.bufferView];
  if (!isObj(view)) return undefined;
  const width = TYPE_COUNT[String(acc.type)] ?? 1;
  const componentType = Number(acc.componentType);
  const bytes = COMPONENT_BYTES[componentType];
  if (!bytes) return undefined;
  const count = Number(acc.count);
  const start = Number(view.byteOffset ?? 0) + Number(acc.byteOffset ?? 0);
  const stride = Number(view.byteStride ?? 0) || width * bytes;
  const dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  const out = componentType === 5126 ? new Float32Array(count * width) : componentType === 5125 ? new Uint32Array(count * width) : new Uint16Array(count * width);
  for (let i = 0; i < count; i++) {
    for (let c = 0; c < width; c++) {
      const at = start + i * stride + c * bytes;
      out[i * width + c] = componentType === 5126 ? dv.getFloat32(at, true) : componentType === 5125 ? dv.getUint32(at, true) : componentType === 5123 ? dv.getUint16(at, true) : dv.getUint8(at);
    }
  }
  return { values: out, count, width };
}

/** Every skinned primitive in the file (one entry per mesh primitive that has joints and weights). */
export function readSkinnedMeshes(data: Uint8Array): SkinnedMeshData[] {
  const container = readContainer(data);
  if (typeof container === "string") return [];
  const doc = container.doc;
  const bin = binChunk(data);
  const out: SkinnedMeshData[] = [];
  const meshes = Array.isArray(doc.meshes) ? doc.meshes : [];
  const materials = Array.isArray(doc.materials) ? doc.materials : [];
  for (const mesh of meshes) {
    if (!isObj(mesh) || !Array.isArray(mesh.primitives)) continue;
    for (const prim of mesh.primitives) {
      if (!isObj(prim) || !isObj(prim.attributes)) continue;
      const a = prim.attributes;
      if (typeof a.POSITION !== "number" || typeof a.JOINTS_0 !== "number" || typeof a.WEIGHTS_0 !== "number") continue;
      const position = readAccessor(doc, bin, a.POSITION);
      const normal = typeof a.NORMAL === "number" ? readAccessor(doc, bin, a.NORMAL) : undefined;
      const joints = readAccessor(doc, bin, a.JOINTS_0);
      const weights = readAccessor(doc, bin, a.WEIGHTS_0);
      const indices = typeof prim.indices === "number" ? readAccessor(doc, bin, prim.indices) : undefined;
      if (!position || !joints || !weights || !indices) continue;
      const material = typeof prim.material === "number" && isObj(materials[prim.material]) ? String((materials[prim.material] as Json).name ?? "") : undefined;
      out.push({
        name: String(mesh.name ?? ""),
        positions: position.values as Float32Array,
        normals: (normal?.values as Float32Array | undefined) ?? new Float32Array(position.values.length),
        indices: Uint32Array.from(indices.values),
        joints: Uint16Array.from(joints.values),
        weights: weights.values as Float32Array,
        material,
      });
    }
  }
  return out;
}
