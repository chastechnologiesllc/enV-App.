/**
 * Narrow adapter for the user-supplied human2.py GLB kit. This is intentionally not a
 * general human-model resolver: it recognizes the kit's default adult scene and authored
 * animation namespace only. The mesh/material rights are not verified for library bundling.
 */
interface GltfNode { name?: unknown }
interface GltfScene { name?: unknown; nodes?: unknown }
interface GltfAnimation { name?: unknown }
interface GltfDocument {
  asset?: { version?: unknown; generator?: unknown };
  scene?: unknown;
  scenes?: unknown;
  nodes?: unknown;
  animations?: unknown;
}

export interface SuppliedHumanKitProfile {
  /** Names in the source document that identify adult-authored actions. */
  adultAnimationNames: string[];
}

const GLB_MAGIC = 0x46546c67;
const GLB_JSON_CHUNK = 0x4e4f534a;
const HUMAN2_MARKER = new TextEncoder().encode("human2.py");
const REQUIRED_SCENES = ["adult", "cage_adult", "child", "cage_child", "wardrobe"] as const;
const REQUIRED_ADULT_ROOTS = ["motion", "adult_body", "adult_eyes"] as const;

function containsBytes(haystack: Uint8Array, needle: Uint8Array): boolean {
  outer: for (let i = 0; i <= haystack.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) if (haystack[i + j] !== needle[j]) continue outer;
    return true;
  }
  return false;
}

function glbJson(bytes: Uint8Array): GltfDocument | undefined {
  if (bytes.byteLength < 20) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== GLB_MAGIC || view.getUint32(4, true) !== 2 || view.getUint32(8, true) !== bytes.byteLength) return undefined;
  const jsonLength = view.getUint32(12, true);
  if (view.getUint32(16, true) !== GLB_JSON_CHUNK || jsonLength > bytes.byteLength - 20) return undefined;
  const jsonBytes = bytes.subarray(20, 20 + jsonLength);
  // Most uploaded GLBs do not use this maker. Avoid decoding/parsing their JSON chunks.
  if (!containsBytes(jsonBytes, HUMAN2_MARKER)) return undefined;
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(jsonBytes).replace(/[\u0000\u0020]+$/g, ""));
    return value && typeof value === "object" ? value as GltfDocument : undefined;
  } catch {
    return undefined;
  }
}

/** Recognize only the supplied kit's distinctive generator, scene set, default scene and paired clips. */
export function inspectSuppliedHumanKit(bytes: Uint8Array): SuppliedHumanKitProfile | undefined {
  const document = glbJson(bytes);
  if (!document || document.asset?.version !== "2.0" || document.asset.generator !== "human2.py") return undefined;
  if (!Array.isArray(document.scenes) || !Array.isArray(document.nodes) || !Array.isArray(document.animations)) return undefined;
  const scenes = document.scenes as GltfScene[];
  const nodes = document.nodes as GltfNode[];
  const animations = document.animations as GltfAnimation[];
  if (!REQUIRED_SCENES.every((name) => scenes.some((scene) => scene?.name === name))) return undefined;
  const defaultIndex = typeof document.scene === "number" ? document.scene : 0;
  const defaultScene = scenes[defaultIndex];
  if (defaultScene?.name !== "adult" || !Array.isArray(defaultScene.nodes)) return undefined;
  const rootNames = defaultScene.nodes
    .filter((index): index is number => Number.isInteger(index) && index >= 0 && index < nodes.length)
    .map((index) => nodes[index]?.name);
  if (!REQUIRED_ADULT_ROOTS.every((name) => rootNames.includes(name))) return undefined;
  const animationNames = animations.map((animation) => animation?.name).filter((name): name is string => typeof name === "string");
  if (!animationNames.includes("adult:walk") || !animationNames.includes("child:walk")) return undefined;
  return { adultAnimationNames: selectHumanKitAdultAnimationNames(animationNames) };
}

/** Strict namespace filter: child actions and unrelated groups never enter the adult adapter. */
export function selectHumanKitAdultAnimationNames(names: readonly string[]): string[] {
  return names.filter((name) => /^adult:[a-z][a-z0-9_]*$/i.test(name));
}
