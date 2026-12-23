/**
 * Browser-only half of 2.5D (the maths is in src/lib/scene-studio/depth-plan.ts).
 *
 * - `prepareDepth` runs once, before the video is made: it estimates how near everything is in each photo (and, twice a
 *   second or so, in each clip) with a small model in a worker, keeps only tiny depth maps, and then ends the worker so
 *   the model's memory is free again for the encoder.
 * - `DepthWarper` moves the camera over one picture for one frame, on the GPU when there is one.
 */
import { abortError } from "@/lib/scene-studio/bounded-wait";
import { DEPTH_MODEL, DEPTH_ORT_BASE } from "@/lib/scene-studio/depth-model";
import type { DepthModelSpec } from "@/lib/scene-studio/depth-model";
import { DepthStore, depthInputSize, depthRange, depthRequests, softenDepth, toDepthMap, toDepthTensor, warpPixels, withoutDepth } from "@/lib/scene-studio/depth-plan";
import type { DepthCamera, DepthMap, DepthRequest } from "@/lib/scene-studio/depth-plan";
import { DEPTH_FRAGMENT_SHADER, DEPTH_UNIFORMS, DEPTH_VERTEX_SHADER } from "@/lib/scene-studio/depth-shader";
import { imageSizeOf } from "@/lib/scene-studio/image-size";
import type { SequencePlan } from "@/lib/scene-studio/sequence-plan";
import type { DepthWorkerReply, DepthWorkerRequest } from "@/workers/scene-depth.worker";

/** The longest side the plain-code camera works on: beyond this a frame takes seconds. */
const CPU_MAX_SIDE = 640;
/** Moments of video clips estimated in one build (more clip than this is sampled more thinly). */
const VIDEO_FRAMES = 48;
const LOW_VIDEO_FRAMES = 24;
/** The longest the model may stay silent (loading it, or one picture) before it is given up on. */
const SILENCE_MS = 3 * 60_000;
const SEEK_TIMEOUT_MS = 2500;

// ---- the camera ----------------------------------------------------------------------------------------------------

interface Gpu {
  gl: WebGLRenderingContext;
  canvas: HTMLCanvasElement;
  program: WebGLProgram;
  uniforms: Record<string, WebGLUniformLocation | null>;
  image: WebGLTexture;
  depth: WebGLTexture;
  buffer: WebGLBuffer;
}

type Source = CanvasImageSource & { width: number; height: number };

function createGpu(): Gpu | null {
  const canvas = document.createElement("canvas");
  canvas.width = 2;
  canvas.height = 2;
  // alpha is kept, so a cut-out picture stays see-through round its edges
  const options = { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: "low-power" as const };
  const gl = (canvas.getContext("webgl2", options) ?? canvas.getContext("webgl", options)) as WebGLRenderingContext | null;
  if (!gl) return null;
  const shader = (type: number, text: string): WebGLShader | null => {
    const made = gl.createShader(type);
    if (!made) return null;
    gl.shaderSource(made, text);
    gl.compileShader(made);
    return gl.getShaderParameter(made, gl.COMPILE_STATUS) ? made : null;
  };
  const vertex = shader(gl.VERTEX_SHADER, DEPTH_VERTEX_SHADER);
  const fragment = shader(gl.FRAGMENT_SHADER, DEPTH_FRAGMENT_SHADER);
  const program = gl.createProgram();
  if (!vertex || !fragment || !program) return null;
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.bindAttribLocation(program, 0, "aPosition");
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  const texture = (): WebGLTexture | null => {
    const made = gl.createTexture();
    if (!made) return null;
    gl.bindTexture(gl.TEXTURE_2D, made);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return made;
  };
  const image = texture();
  const depth = texture();
  const buffer = gl.createBuffer();
  if (!image || !depth || !buffer) return null;
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const uniforms: Gpu["uniforms"] = {};
  for (const name of DEPTH_UNIFORMS) uniforms[name] = gl.getUniformLocation(program, name);
  return { gl, canvas, program, uniforms, image, depth, buffer };
}

export class DepthWarper {
  private gpu: Gpu | null | undefined;
  private scratch: HTMLCanvasElement | null = null;
  /** True once a picture has had to be moved in plain code. */
  slow = false;

  /** Draws `source` as the camera sees it into `out` (which is given the source's size). False when nothing could be drawn. */
  render(source: Source, depth: DepthMap, camera: DepthCamera, out: HTMLCanvasElement): boolean {
    const width = source.width;
    const height = source.height;
    if (!(width > 0) || !(height > 0)) return false;
    if (out.width !== width) out.width = width;
    if (out.height !== height) out.height = height;
    const target = out.getContext("2d");
    if (!target) return false;
    try {
      if (this.gpu === undefined) this.gpu = createGpu();
      if (this.gpu && !this.gpu.gl.isContextLost() && this.draw(this.gpu, source, depth, camera, width, height)) {
        target.clearRect(0, 0, width, height);
        target.drawImage(this.gpu.canvas, 0, 0);
        return true;
      }
    } catch {
      /* fall through to the plain-code version */
    }
    return this.drawPlain(source, depth, camera, out, target);
  }

  private draw(gpu: Gpu, source: Source, depth: DepthMap, camera: DepthCamera, width: number, height: number): boolean {
    const gl = gpu.gl;
    const limit = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    if (width > limit || height > limit) return false;
    if (gpu.canvas.width !== width) gpu.canvas.width = width;
    if (gpu.canvas.height !== height) gpu.canvas.height = height;
    gl.viewport(0, 0, width, height);
    gl.useProgram(gpu.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gpu.buffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, gpu.image);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source as TexImageSource);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, gpu.depth);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, depth.width, depth.height, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, depth.map);
    gl.uniform1i(gpu.uniforms.uImage, 0);
    gl.uniform1i(gpu.uniforms.uDepth, 1);
    gl.uniform2f(gpu.uniforms.uShift, camera.x, camera.y);
    gl.uniform1f(gpu.uniforms.uZoom, camera.zoom);
    gl.uniform1f(gpu.uniforms.uOver, camera.over);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return !gl.isContextLost();
  }

  /** The plain-code version, on a copy no larger than `CPU_MAX_SIDE`, stretched back over the picture. */
  private drawPlain(source: Source, depth: DepthMap, camera: DepthCamera, out: HTMLCanvasElement, target: CanvasRenderingContext2D): boolean {
    const shrink = Math.min(1, CPU_MAX_SIDE / Math.max(source.width, source.height));
    const w = Math.max(2, Math.round(source.width * shrink));
    const h = Math.max(2, Math.round(source.height * shrink));
    const scratch = (this.scratch ??= document.createElement("canvas"));
    if (scratch.width !== w) scratch.width = w;
    if (scratch.height !== h) scratch.height = h;
    const ctx = scratch.getContext("2d", { willReadFrequently: true });
    if (!ctx) return false;
    try {
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(source, 0, 0, w, h);
      const pixels = ctx.getImageData(0, 0, w, h);
      const moved = ctx.createImageData(w, h);
      warpPixels(pixels.data, w, h, depth, camera, moved.data, w, h);
      ctx.putImageData(moved, 0, 0);
      target.clearRect(0, 0, out.width, out.height);
      target.drawImage(scratch, 0, 0, out.width, out.height);
      this.slow = true;
      return true;
    } catch {
      return false;
    }
  }

  dispose(): void {
    if (this.gpu) {
      this.gpu.gl.getExtension("WEBGL_lose_context")?.loseContext();
      this.gpu.canvas.width = 1;
      this.gpu.canvas.height = 1;
    }
    this.gpu = null;
    this.scratch = null;
  }
}

// ---- the model -----------------------------------------------------------------------------------------------------

/** The model itself failed or stopped: there is no point giving it the next picture. */
class ModelError extends Error {}

/** A request without its number, which the sender adds. */
type Question = DepthWorkerRequest extends infer R ? (R extends { id: number } ? Omit<R, "id"> : never) : never;

/** One question at a time to the depth worker, with a time limit on silence and an immediate end on Cancel. */
class DepthWorker {
  private readonly worker: Worker;
  private nextId = 1;
  private waiting: { id: number; resolve: (reply: DepthWorkerReply) => void; reject: (error: Error) => void; heard: (reply: DepthWorkerReply) => void } | null = null;
  private dead: Error | null = null;
  private readonly signal?: AbortSignal;
  private readonly onAbort = () => this.end(abortError());

  constructor(signal?: AbortSignal) {
    this.signal = signal;
    this.worker = new Worker(new URL("../../workers/scene-depth.worker.ts", import.meta.url), { type: "module" });
    this.worker.onmessage = (event: MessageEvent<DepthWorkerReply>) => {
      const reply = event.data;
      if (!this.waiting || reply.id !== this.waiting.id) return;
      this.waiting.heard(reply);
    };
    this.worker.onerror = () => this.end(new ModelError("the depth model stopped (this device may be out of memory)"));
    signal?.addEventListener("abort", this.onAbort, { once: true });
  }

  ask(message: Question, transfer: Transferable[] = [], onProgress?: (received: number, total: number) => void): Promise<DepthWorkerReply> {
    if (this.signal?.aborted) return Promise.reject(abortError());
    if (this.dead) return Promise.reject(this.dead);
    const id = this.nextId++;
    return new Promise<DepthWorkerReply>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout>;
      const arm = () => {
        clearTimeout(timer);
        timer = setTimeout(() => this.end(new ModelError("the depth model did not answer")), SILENCE_MS);
      };
      const finish = () => {
        clearTimeout(timer);
        this.waiting = null;
      };
      this.waiting = {
        id,
        resolve,
        reject: (error) => {
          finish();
          reject(error);
        },
        heard: (reply) => {
          if (reply.type === "progress") {
            arm();
            onProgress?.(reply.received, reply.total);
            return;
          }
          finish();
          if (reply.type === "error") reject(new ModelError(reply.error));
          else resolve(reply);
        },
      };
      arm();
      this.worker.postMessage({ ...message, id } as DepthWorkerRequest, transfer);
    });
  }

  private end(reason: Error): void {
    if (this.dead) return;
    this.dead = reason;
    this.worker.terminate();
    this.waiting?.reject(reason);
  }

  dispose(): void {
    this.signal?.removeEventListener("abort", this.onAbort);
    this.end(new ModelError("the depth model was closed"));
  }
}

// ---- the pictures the model looks at -------------------------------------------------------------------------------

const canvasOf = (width: number, height: number): CanvasRenderingContext2D => {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("This browser cannot read pictures on a canvas.");
  return ctx;
};

function inputSize(width: number, height: number, model: DepthModelSpec, longSide: number): { width: number; height: number } {
  return model.fixedSide ? { width: model.fixedSide, height: model.fixedSide } : depthInputSize(width, height, longSide, model.multiple);
}

async function photoPixels(blob: Blob, model: DepthModelSpec, longSide: number): Promise<ImageData> {
  let size = imageSizeOf(new Uint8Array(await blob.slice(0, 65536).arrayBuffer()));
  if (!size) {
    const whole = await createImageBitmap(blob, { imageOrientation: "from-image" });
    size = { width: whole.width, height: whole.height };
    whole.close();
  }
  const to = inputSize(size.width, size.height, model, longSide);
  const bitmap = await createImageBitmap(blob, { resizeWidth: to.width, resizeHeight: to.height, resizeQuality: "high", imageOrientation: "from-image" });
  const ctx = canvasOf(to.width, to.height);
  ctx.drawImage(bitmap, 0, 0, to.width, to.height);
  bitmap.close();
  return ctx.getImageData(0, 0, to.width, to.height);
}

/** The asked moments of one clip, one at a time, from a video element that is let go afterwards. */
async function clipPixels(blob: Blob, times: readonly number[], model: DepthModelSpec, longSide: number, each: (time: number, pixels: ImageData) => Promise<void>): Promise<void> {
  const element = document.createElement("video");
  element.muted = true;
  element.playsInline = true;
  element.preload = "auto";
  const url = URL.createObjectURL(blob);
  const once = (type: string, ms: number, start: () => void) =>
    new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        element.removeEventListener(type, done);
        element.removeEventListener("error", done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      element.addEventListener(type, done);
      element.addEventListener("error", done);
      start();
    });
  try {
    await once("loadeddata", 6000, () => {
      element.src = url;
    });
    if (!(element.videoWidth > 0)) throw new Error("this browser cannot open the clip");
    const to = inputSize(element.videoWidth, element.videoHeight, model, longSide);
    const ctx = canvasOf(to.width, to.height);
    for (const time of times) {
      const wanted = Math.max(0, Math.min(time, Number.isFinite(element.duration) ? element.duration - 0.02 : time));
      await once("seeked", SEEK_TIMEOUT_MS, () => {
        element.currentTime = wanted;
      });
      ctx.drawImage(element, 0, 0, to.width, to.height);
      await each(time, ctx.getImageData(0, 0, to.width, to.height));
    }
  } finally {
    element.removeAttribute("src");
    element.load();
    URL.revokeObjectURL(url);
  }
}

export interface PrepareDepthOptions {
  plan: SequencePlan;
  blobs: { get(name: string): Blob | undefined };
  /** A phone with little memory: a smaller picture for the model, and fewer moments of each clip. */
  lowMemory?: boolean;
  signal?: AbortSignal;
  /** What is happening, in words, and how far along (when that is known). */
  onProgress?: (label: string, count?: string) => void;
  model?: DepthModelSpec;
  ortBase?: string;
}

export interface PreparedDepth {
  store: DepthStore;
  /** The plan to draw: beats whose depth could not be worked out move the ordinary way instead. */
  plan: SequencePlan;
  notes: string[];
}

export async function prepareDepth(options: PrepareDepthOptions): Promise<PreparedDepth> {
  const { plan, blobs, signal, lowMemory, onProgress } = options;
  const model = options.model ?? DEPTH_MODEL;
  const longSide = lowMemory ? model.lowLongSide : model.longSide;
  const store = new DepthStore();
  const notes: string[] = [];
  const requests = depthRequests(plan.beats, lowMemory ? LOW_VIDEO_FRAMES : VIDEO_FRAMES);
  const done = () => ({ store, plan: { ...plan, beats: withoutDepth(plan.beats, (file) => store.has(file)) }, notes });
  if (requests.length === 0) return done();

  const total = requests.reduce((sum, r) => sum + r.times.length, 0);
  let finished = 0;
  const worker = new DepthWorker(signal);
  const estimate = async (pixels: ImageData): Promise<{ data: Float32Array; width: number; height: number }> => {
    if (signal?.aborted) throw abortError();
    onProgress?.("Finding depth…", `${finished + 1} of ${total}`);
    const data = toDepthTensor(pixels.data, pixels.width, pixels.height, model.mean, model.std);
    const reply = await worker.ask({ type: "depth", data, width: pixels.width, height: pixels.height }, [data.buffer]);
    if (reply.type !== "depth") throw new ModelError("the depth model returned nothing");
    finished++;
    return reply;
  };
  try {
    onProgress?.("Loading depth model…");
    const megabytes = (n: number) => Math.round(n / 1_000_000);
    await worker.ask({ type: "load", model, ortBase: options.ortBase ?? DEPTH_ORT_BASE }, [], (received, size) => onProgress?.("Depth model, first time only…", `${megabytes(received)} of ${megabytes(size)} MB`));
    for (const request of requests) {
      try {
        await estimateFile(request);
      } catch (error) {
        // a picture that cannot be read is skipped; a model that has failed ends the whole thing
        if (signal?.aborted || error instanceof ModelError) throw error;
        notes.push(`The depth of "${request.file}" could not be worked out, so it moves the ordinary way.`);
      }
    }
  } catch (error) {
    if (signal?.aborted) throw abortError();
    const reason = error instanceof Error ? error.message : "the depth model could not run";
    notes.push(`2.5D could not be used (${reason}), so ${store.has(requests[0].file) ? "some pictures move" : "the pictures move"} the ordinary way.`);
  } finally {
    worker.dispose();
  }
  return done();

  async function estimateFile(request: DepthRequest): Promise<void> {
    const blob = blobs.get(request.file);
    if (!blob) return; // the painter already says the file is missing
    const raws: Array<{ time: number; data: Float32Array; width: number; height: number }> = [];
    const add = async (time: number, pixels: ImageData) => {
      raws.push({ time, ...(await estimate(pixels)) });
    };
    if (request.kind === "image") await add(0, await photoPixels(blob, model, longSide));
    else await clipPixels(blob, request.times, model, longSide, add);
    // one scale for the whole clip, so the depth does not pulse from one moment to the next
    const sample: number[] = [];
    for (const raw of raws) for (let i = 0; i < raw.data.length; i += raws.length > 1 ? 7 : 1) sample.push(raw.data[i]);
    const range = depthRange(sample);
    for (const raw of raws) store.add(request.file, raw.time, softenDepth(toDepthMap(raw.data, range), raw.width, raw.height), raw.width, raw.height);
  }
}
