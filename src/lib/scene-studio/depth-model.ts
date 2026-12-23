/**
 * The depth model 2.5D uses, pinned to one revision and checked by size and hash after download.
 *
 * Depth Anything V2 **Small** (Apache-2.0), 8-bit ONNX. Only the Small size: the larger ones are licensed for
 * non-commercial use. It runs in a worker with onnxruntime-web, loaded the same way the song separation tool does.
 */
export interface DepthModelSpec {
  url: string;
  bytes: number;
  /** Lower-case hex. */
  sha256: string;
  /** The long side given to the model, normally and on a phone with little memory. */
  longSide: number;
  lowLongSide: number;
  /** Both sides must be a multiple of this. */
  multiple: number;
  /** A model that only takes one square size. */
  fixedSide?: number;
  mean: [number, number, number];
  std: [number, number, number];
}

export const DEPTH_MODEL: DepthModelSpec = {
  url: "https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/4472b7362082ad9968fee890ca0f1e5aca36b93d/onnx/model_quantized.onnx",
  bytes: 27_258_801,
  sha256: "fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d",
  longSide: 518,
  lowLongSide: 392,
  multiple: 14,
  mean: [0.485, 0.456, 0.406],
  std: [0.229, 0.224, 0.225],
};

export const DEPTH_ORT_BASE = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/";
