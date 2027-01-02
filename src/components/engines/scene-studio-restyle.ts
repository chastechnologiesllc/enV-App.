/**
 * Browser-only: redraws one picture or clip frame in a restyle (src/lib/scene-studio/restyle-plan.ts) and leaves it in a canvas
 * of the same size.
 *
 * - One small WebGL context does all of them (a browser only allows a few), with textures whose size follows the picture.
 * - Without WebGL, or if the context is lost, the same arithmetic runs in plain code on a smaller copy of the picture, so it
 *   still works, only much slower and a little softer. `slow` says so, and the loader tells the person once.
 * - Where the detectors found faces, their features are drawn on top (lib/scene-studio/face-art.ts).
 * - Lines come from a small line-finding network run on the same chip (scene-studio-lines.ts) where the device can run it.
 *   The same lines keep colour from flowing across edges when it is laid flat.
 * - Frames of a clip drawn one after another are steadied against each other, so the drawing does not crawl.
 */
import { facesCamera, faceShapes } from "@/lib/scene-studio/face-art";
import type { FaceShape, Point, Rgb } from "@/lib/scene-studio/face-art";
import { restylePixels } from "@/lib/scene-studio/restyle-cpu";
import type { GuidePicture } from "@/lib/scene-studio/restyle-cpu";
import { ART_CODES, FAINT_BOOST, FLAT_REACH, STEADY_GAP, STEADY_NEW, paintNumbers, workSize } from "@/lib/scene-studio/restyle-plan";
import type { FaceLook, RestyleUniforms } from "@/lib/scene-studio/restyle-plan";
import {
  RESTYLE_ABS_SHADER, RESTYLE_ABS_UNIFORMS, RESTYLE_CEL_SHADER, RESTYLE_CEL_UNIFORMS, RESTYLE_CLEAR_SHADER, RESTYLE_CLEAR_UNIFORMS, RESTYLE_DOG_SHADER,
  RESTYLE_DOG_UNIFORMS, RESTYLE_FLAT_SHADER, RESTYLE_FLAT_UNIFORMS, RESTYLE_HALF_SHADER, RESTYLE_HALF_UNIFORMS, RESTYLE_HAZE_SHADER, RESTYLE_HAZE_UNIFORMS, RESTYLE_LINES_SHADER,
  RESTYLE_LINES_UNIFORMS, RESTYLE_PREP_SHADER, RESTYLE_PREP_UNIFORMS, RESTYLE_SMOOTH_SHADER, RESTYLE_SMOOTH_UNIFORMS, RESTYLE_SOFT_SHADER,
  RESTYLE_SOFT_UNIFORMS, RESTYLE_STEADY_SHADER, RESTYLE_STEADY_UNIFORMS, RESTYLE_STYLE_SHADER, RESTYLE_STYLE_UNIFORMS, RESTYLE_TENSOR_SHADER, RESTYLE_TENSOR_UNIFORMS, RESTYLE_VERTEX_SHADER,
} from "@/lib/scene-studio/restyle-shader";
import { LineFinder, lineWeightsNow } from "./scene-studio-lines";
import { FACE_OVAL, facePoints } from "@/lib/scene-studio/swap-guide";

/** The longest side the plain-code version works on: beyond this a frame takes seconds. */
const CPU_MAX_SIDE = 640;

/** What is known about who is in one picture, and how its faces are to be drawn. */
export interface Sight {
  /** The guide as a small picture (swap-guide.ts `guidePicture`). */
  guide?: GuidePicture;
  /** Each face's points, as fractions of the picture. */
  faces?: Float32Array[];
  face?: FaceLook;
  /** For a frame of a clip: which clip it is from and its moment in it, in seconds. */
  clip?: { key: string; time: number };
}

interface Program {
  program: WebGLProgram;
  uniforms: Record<string, WebGLUniformLocation | null>;
}

interface Gpu {
  gl: WebGLRenderingContext;
  canvas: HTMLCanvasElement;
  programs: Record<"prep" | "haze" | "clear" | "steady" | "half" | "tensor" | "soft" | "smooth" | "flat" | "cel" | "abs" | "dog" | "lines" | "style", Program>;
  /** `FULL` ones are the picture's size, `WORK` ones half of it, `BROAD` ones an eighth; `source` and `guide` are uploaded. */
  textures: Record<"source" | "guide" | (typeof FULL)[number] | (typeof WORK)[number] | (typeof BROAD)[number], WebGLTexture>;
  frame: WebGLFramebuffer;
  buffer: WebGLBuffer;
  size: string;
  /** The line finder, made once its numbers have arrived; null where this chip cannot run it. */
  lines?: LineFinder | null;
  /** For each clip being drawn: the steadied picture of its last frame, and that frame's moment. */
  clips: Map<string, { texture: WebGLTexture; time: number; size: string }>;
}

/** The most clips whose last frame is kept. */
const MOST_CLIPS = 3;

type Source = CanvasImageSource & { width: number; height: number };

const FULL = ["raw", "base", "abs", "dog", "lines"] as const;
const WORK = ["small", "tensorA", "tensorB", "paintA", "paintB", "flatA", "flatB", "flatC"] as const;
const BROAD = ["broadA", "broadB"] as const;

function compile(gl: WebGLRenderingContext, vertex: string, fragment: string, names: readonly string[]): Program | null {
  const make = (type: number, text: string): WebGLShader | null => {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  };
  const vs = make(gl.VERTEX_SHADER, vertex);
  const fs = make(gl.FRAGMENT_SHADER, fragment);
  const program = gl.createProgram();
  if (!vs || !fs || !program) return null;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.bindAttribLocation(program, 0, "aPosition");
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  const uniforms: Program["uniforms"] = {};
  for (const name of names) uniforms[name] = gl.getUniformLocation(program, name);
  return { program, uniforms };
}

function texture(gl: WebGLRenderingContext): WebGLTexture | null {
  const t = gl.createTexture();
  if (!t) return null;
  gl.bindTexture(gl.TEXTURE_2D, t);
  // any size, not only powers of two: clamp the edges and use no mipmaps
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return t;
}

function createGpu(): Gpu | null {
  const canvas = document.createElement("canvas");
  canvas.width = 2;
  canvas.height = 2;
  const options = { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: "low-power" as const };
  const gl = (canvas.getContext("webgl2", options) ?? canvas.getContext("webgl", options)) as WebGLRenderingContext | null;
  if (!gl) return null;
  const make = (fragment: string, names: readonly string[]) => compile(gl, RESTYLE_VERTEX_SHADER, fragment, names);
  const programs = {
    prep: make(RESTYLE_PREP_SHADER, RESTYLE_PREP_UNIFORMS),
    haze: make(RESTYLE_HAZE_SHADER, RESTYLE_HAZE_UNIFORMS),
    clear: make(RESTYLE_CLEAR_SHADER, RESTYLE_CLEAR_UNIFORMS),
    steady: make(RESTYLE_STEADY_SHADER, RESTYLE_STEADY_UNIFORMS),
    half: make(RESTYLE_HALF_SHADER, RESTYLE_HALF_UNIFORMS),
    tensor: make(RESTYLE_TENSOR_SHADER, RESTYLE_TENSOR_UNIFORMS),
    soft: make(RESTYLE_SOFT_SHADER, RESTYLE_SOFT_UNIFORMS),
    smooth: make(RESTYLE_SMOOTH_SHADER, RESTYLE_SMOOTH_UNIFORMS),
    flat: make(RESTYLE_FLAT_SHADER, RESTYLE_FLAT_UNIFORMS),
    cel: make(RESTYLE_CEL_SHADER, RESTYLE_CEL_UNIFORMS),
    abs: make(RESTYLE_ABS_SHADER, RESTYLE_ABS_UNIFORMS),
    dog: make(RESTYLE_DOG_SHADER, RESTYLE_DOG_UNIFORMS),
    lines: make(RESTYLE_LINES_SHADER, RESTYLE_LINES_UNIFORMS),
    style: make(RESTYLE_STYLE_SHADER, RESTYLE_STYLE_UNIFORMS),
  };
  const textures = Object.fromEntries(["source", "guide", ...FULL, ...WORK, ...BROAD].map((name) => [name, texture(gl)]));
  const frame = gl.createFramebuffer();
  const buffer = gl.createBuffer();
  if (Object.values(programs).some((p) => !p) || Object.values(textures).some((t) => !t) || !frame || !buffer) return null;
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  // one triangle that covers the whole picture
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  return { gl, canvas, programs: programs as Gpu["programs"], textures: textures as Gpu["textures"], frame, buffer, size: "", clips: new Map() };
}

/** A smooth line through points: each one bends the curve, which passes through the middles between them. */
function trace(ctx: CanvasRenderingContext2D, points: readonly Point[], closed: boolean): void {
  const middle = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const n = points.length;
  ctx.beginPath();
  if (closed) {
    ctx.moveTo(...middle(points[n - 1], points[0]));
    for (let i = 0; i < n; i++) ctx.quadraticCurveTo(points[i][0], points[i][1], ...middle(points[i], points[(i + 1) % n]));
    ctx.closePath();
    return;
  }
  ctx.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < n - 1; i++) ctx.quadraticCurveTo(points[i][0], points[i][1], ...middle(points[i], points[i + 1]));
  ctx.lineTo(points[n - 1][0], points[n - 1][1]);
}

const css = (c: Rgb, alpha = 1): string => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${alpha})`;

function paint(ctx: CanvasRenderingContext2D, shape: FaceShape): void {
  ctx.save();
  if (shape.kind !== "glow" && shape.clip) {
    trace(ctx, shape.clip, true);
    ctx.clip();
  }
  if (shape.kind === "fill") {
    trace(ctx, shape.points, true);
    ctx.fillStyle = css(shape.colour);
    ctx.fill();
  } else if (shape.kind === "stroke") {
    trace(ctx, shape.points, false);
    ctx.strokeStyle = css(shape.colour);
    ctx.lineWidth = shape.width;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.stroke();
  } else if (shape.kind === "circle") {
    ctx.beginPath();
    ctx.arc(shape.centre[0], shape.centre[1], shape.radius, 0, Math.PI * 2);
    ctx.fillStyle = css(shape.colour);
    ctx.fill();
  } else {
    const [x, y] = shape.centre;
    const fade = ctx.createRadialGradient(x, y, 0, x, y, shape.radius);
    fade.addColorStop(0, css(shape.colour, shape.alpha));
    fade.addColorStop(1, css(shape.colour, 0));
    ctx.fillStyle = fade;
    ctx.fillRect(x - shape.radius, y - shape.radius, shape.radius * 2, shape.radius * 2);
  }
  ctx.restore();
}

export class Restyler {
  private gpu: Gpu | null | undefined;
  private scratch: HTMLCanvasElement | null = null;
  private crop: HTMLCanvasElement | null = null;
  private layer: HTMLCanvasElement | null = null;
  /** True once a picture has had to be drawn in plain code. */
  slow = false;
  /** Whether the last picture's lines came from the line finder. */
  learned = false;

  /** What the line finder saw in the last picture, for checks of the two drawing paths against each other. */
  lineMap(): { data: Uint8Array; width: number; height: number } | null {
    return this.learned ? this.gpu?.lines?.read() ?? null : null;
  }

  /** Draws `source` restyled into `out` (which is given the source's size). False when nothing could be drawn. */
  render(source: Source, uniforms: RestyleUniforms, out: HTMLCanvasElement, sight: Sight = {}): boolean {
    const width = source.width;
    const height = source.height;
    if (!(width > 0) || !(height > 0)) return false;
    if (out.width !== width) out.width = width;
    if (out.height !== height) out.height = height;
    const target = out.getContext("2d");
    if (!target) return false;
    let drawn = false;
    this.learned = false;
    try {
      if (this.gpu === undefined) this.gpu = createGpu();
      if (this.gpu && !this.gpu.gl.isContextLost() && this.draw(this.gpu, source, uniforms, width, height, sight.guide, sight.clip)) {
        target.drawImage(this.gpu.canvas, 0, 0);
        drawn = true;
      }
    } catch {
      /* fall through to the plain-code version */
    }
    if (!drawn && !this.drawPlain(source, uniforms, out, target, sight.guide)) return false;
    // where the line finder ran it has already drawn turned heads from their own features: only faces looking at us are painted
    const faces = this.learned ? sight.faces?.filter((face) => facesCamera(face, width, height)) : sight.faces;
    if (faces?.length && sight.face && sight.face !== "none") this.drawFaces(source, uniforms, target, faces, sight.face);
    return true;
  }

  private draw(gpu: Gpu, source: Source, u: RestyleUniforms, width: number, height: number, guide: GuidePicture | undefined, clip: Sight["clip"]): boolean {
    const gl = gpu.gl;
    const limit = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    if (width > limit || height > limit) return false;
    const { programs, textures } = gpu;
    const paint = paintNumbers(u);
    const work = workSize(width, height);
    const broad = { width: Math.max(1, Math.round(work.width / 4)), height: Math.max(1, Math.round(work.height / 4)) };
    const size = `${width}x${height}`;
    if (gpu.size !== size) {
      gpu.canvas.width = width;
      gpu.canvas.height = height;
      const give = (names: readonly (keyof Gpu["textures"])[], w: number, h: number): void => {
        for (const name of names) {
          gl.bindTexture(gl.TEXTURE_2D, textures[name]);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        }
      };
      give(FULL, width, height);
      give(WORK, work.width, work.height);
      give(BROAD, broad.width, broad.height);
      gl.bindFramebuffer(gl.FRAMEBUFFER, gpu.frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, textures.base, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return false;
      gpu.size = size;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, gpu.buffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, textures.source);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source as TexImageSource);
    gl.bindTexture(gl.TEXTURE_2D, textures.guide);
    if (guide) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, guide.width, guide.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array((guide.data as Uint8ClampedArray).buffer, (guide.data as Uint8ClampedArray).byteOffset, guide.width * guide.height * 4));
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 0, 0, 255]));

    // one pass: `inputs` are sampled, the result (`to` in size) goes into `into`, or onto the canvas
    const run = (program: Program, into: WebGLTexture | null, to: { width: number; height: number }, inputs: WebGLTexture[], set: (u: Program["uniforms"]) => void): void => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, into ? gpu.frame : null);
      if (into) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, into, 0);
      gl.viewport(0, 0, to.width, to.height);
      gl.useProgram(program.program);
      inputs.forEach((t, i) => {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, t);
      });
      gl.uniform1i(program.uniforms.uTex, 0);
      gl.uniform1f(program.uniforms.uFlip, into ? 0 : 1);
      set(program.uniforms);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    const full = { width, height };
    const step = (x: number, y: number) => (a: Program["uniforms"]) => gl.uniform2f(a.uStep, x, y);
    // a plain soft blur, across and then down, through a second texture of the same size
    const soften = (at: WebGLTexture, spare: WebGLTexture, to: { width: number; height: number }): void => {
      run(programs.soft, spare, to, [at], step(1 / to.width, 0));
      run(programs.soft, at, to, [spare], step(0, 1 / to.height));
    };

    const levelled = (into: WebGLTexture): void => run(programs.prep, into, full, [textures.source], (a) => gl.uniform3f(a.uLevels, u.levels[0], u.levels[1], u.levels[2]));
    // the tone, then any pale air cleared and faint detail brought up; the textures borrowed here are all written again further on
    const corrected = (into: WebGLTexture): void => {
      levelled(textures.abs);
      run(programs.half, textures.small, work, [textures.abs], step(0.25 / work.width, 0.25 / work.height));
      if (u.haze > 0) {
        run(programs.haze, textures.broadA, broad, [textures.small], (a) => {
          gl.uniform2f(a.uStep, 2 / work.width, 2 / work.height);
          gl.uniform3f(a.uAir, u.air[0], u.air[1], u.air[2]);
        });
        soften(textures.broadA, textures.broadB, broad);
      }
      run(programs.clear, into, full, [textures.abs, textures.broadA, textures.small, textures.guide], (a) => {
        gl.uniform1i(a.uDark, 1);
        gl.uniform1i(a.uSmall, 2);
        gl.uniform1i(a.uGuide, 3);
        gl.uniform3f(a.uAir, u.air[0], u.air[1], u.air[2]);
        gl.uniform1f(a.uHaze, u.haze);
        gl.uniform2f(a.uSmallSize, work.width, work.height);
        gl.uniform1f(a.uBoost, FAINT_BOOST);
        gl.uniform1f(a.uMask, guide ? 1 : 0);
      });
    };
    // a frame of a clip that follows the last one drawn is steadied against it
    let held = clip ? gpu.clips.get(clip.key) : undefined;
    if (held && held.size !== size) {
      gl.deleteTexture(held.texture);
      gpu.clips.delete(clip!.key);
      held = undefined;
    }
    const gap = held ? clip!.time - held.time : Number.NaN;
    const follows = gap >= 0 && gap <= STEADY_GAP;
    if (held && follows) {
      corrected(textures.raw);
      run(programs.steady, textures.base, full, [textures.raw, held.texture], (a) => {
        gl.uniform1i(a.uLast, 1);
        gl.uniform2f(a.uSize, width, height);
        gl.uniform1f(a.uScale, u.scale);
        // the very same moment drawn again keeps what it had
        gl.uniform1f(a.uLow, gap === 0 ? 0 : STEADY_NEW);
      });
    } else corrected(textures.base);
    if (clip) {
      if (!held) {
        const made = texture(gl)!;
        gl.bindTexture(gl.TEXTURE_2D, made);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        for (const key of [...gpu.clips.keys()].slice(0, Math.max(0, gpu.clips.size - MOST_CLIPS + 1))) {
          gl.deleteTexture(gpu.clips.get(key)!.texture);
          gpu.clips.delete(key);
        }
        gpu.clips.set(clip.key, (held = { texture: made, time: clip.time, size }));
      }
      held.time = clip.time;
      gl.bindFramebuffer(gl.FRAMEBUFFER, gpu.frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, textures.base, 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, held.texture);
      gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, width, height);
    }
    // where a line belongs, from the line finder; without it the lines are worked out from the light below
    const weights = lineWeightsNow();
    if (weights && gpu.lines === undefined) gpu.lines = LineFinder.create(gl, weights);
    const learned = u.lineSide > 0 ? gpu.lines?.find(textures.base, width, height, u.lineSide, clip ? { key: clip.key, follows } : undefined) ?? null : null;
    // the painting is worked out on a smaller copy, along the flow of its edges
    run(programs.half, textures.small, work, [textures.base], step(0.25 / work.width, 0.25 / work.height));
    run(programs.tensor, textures.tensorA, work, [textures.small], (a) => gl.uniform2f(a.uSize, work.width, work.height));
    soften(textures.tensorA, textures.tensorB, work);
    let painted = textures.small;
    paint.radii.forEach((radius, pass) => {
      const into = pass % 2 ? textures.paintB : textures.paintA;
      run(programs.smooth, into, work, [painted, textures.tensorA], (a) => {
        gl.uniform1i(a.uTensor, 1);
        gl.uniform2f(a.uSize, work.width, work.height);
        gl.uniform1f(a.uRadius, radius);
      });
      painted = into;
    });
    // the drawn looks: the paint is laid flat between the lines, once closely and once widely, then shaded as a cel
    if (u.finish.flat > 0) {
      const flatten = (from: WebGLTexture, into: WebGLTexture, gap: number, reach: number): void =>
        run(programs.flat, into, work, [from, learned ?? textures.guide, textures.guide], (a) => {
          gl.uniform1i(a.uEdges, 1);
          gl.uniform1i(a.uGuide, 2);
          gl.uniform2f(a.uSize, work.width, work.height);
          gl.uniform1f(a.uGap, gap);
          gl.uniform1f(a.uReach, reach * u.finish.flat);
          gl.uniform1f(a.uWalls, learned ? 1 : 0);
        });
      let flat = painted;
      u.flatGaps.base.forEach((gap, i) => {
        const into = i % 2 ? textures.flatB : textures.flatA;
        flatten(flat, into, gap, FLAT_REACH.base * 0.8 ** i);
        flat = into;
      });
      if (u.finish.shade > 0 || u.finish.glint > 0) {
        // the surroundings are worked out in the two textures that do not hold the flat colour
        const spare = [textures.flatC, flat === textures.flatA ? textures.flatB : textures.flatA];
        let around = flat;
        u.flatGaps.region.forEach((gap, i) => {
          const into = spare[i % 2];
          flatten(around, into, gap, FLAT_REACH.region * 0.8 ** i);
          around = into;
        });
        const into = [textures.flatA, textures.flatB, textures.flatC].find((t) => t !== flat && t !== around)!;
        run(programs.cel, into, work, [flat, around, textures.guide], (a) => {
          gl.uniform1i(a.uRegion, 1);
          gl.uniform1i(a.uGuide, 2);
          gl.uniform2f(a.uSize, work.width, work.height);
          gl.uniform1f(a.uShade, u.finish.shade);
          gl.uniform3f(a.uTint, u.finish.tint[0], u.finish.tint[1], u.finish.tint[2]);
          gl.uniform1f(a.uGlint, u.finish.glint);
        });
        flat = into;
      }
      painted = flat;
    }
    run(programs.half, textures.broadA, broad, [painted], step(0.25 / broad.width, 0.25 / broad.height));
    soften(textures.broadA, textures.broadB, broad);
    run(programs.abs, textures.abs, full, [painted, textures.small, textures.base, textures.broadA], (a) => {
      gl.uniform1i(a.uSmall, 1);
      gl.uniform1i(a.uBase, 2);
      gl.uniform1i(a.uBroad, 3);
      gl.uniform2f(a.uSize, width, height);
      gl.uniform2f(a.uSmallSize, work.width, work.height);
      gl.uniform1f(a.uPunch, paint.punch);
      gl.uniform1f(a.uScale, u.scale);
      gl.uniform1f(a.uMode, paint.painted ? 1 : 0);
      gl.uniform1f(a.uKeep, paint.keep);
    });
    // lines: across each edge, then gathered along it
    run(programs.dog, textures.dog, full, [textures.abs, textures.base, textures.tensorA], (a) => {
      gl.uniform1i(a.uBase, 1);
      gl.uniform1i(a.uTensor, 2);
      gl.uniform2f(a.uSize, width, height);
      gl.uniform1f(a.uSigma, paint.lineSigma);
    });
    run(programs.lines, textures.lines, full, [textures.dog, textures.tensorA, textures.abs, learned ?? textures.guide], (a) => {
      gl.uniform1i(a.uTensor, 1);
      gl.uniform1i(a.uCaption, 2);
      gl.uniform1i(a.uLearned, 3);
      gl.uniform1f(a.uLearnedOn, learned ? 1 : 0);
      gl.uniform2f(a.uSize, width, height);
      gl.uniform1f(a.uStep, Math.max(1, paint.lineSigma));
      gl.uniform4f(a.uEdge, u.edge[0], u.edge[1], u.edge[2], u.edge[3]);
      gl.uniform1f(a.uStroke, paint.strokes ? 1 : 0);
      gl.uniform1f(a.uBrush, paint.brush);
      gl.uniform1f(a.uScale, u.scale);
      gl.uniform2f(a.uSeed, paint.seed[0], paint.seed[1]);
    });
    run(programs.style, null, full, [textures.abs, textures.lines, textures.guide, textures.base, textures.broadA, textures.source], (b) => {
      gl.uniform1i(b.uLines, 1);
      gl.uniform1i(b.uGuide, 2);
      gl.uniform1i(b.uBase, 3);
      gl.uniform1i(b.uBroad, 4);
      gl.uniform1i(b.uSource, 5);
      gl.uniform2f(b.uSize, width, height);
      gl.uniform1f(b.uTone, u.tone);
      gl.uniform1f(b.uArt, u.art);
      gl.uniform1f(b.uBands, u.bands);
      gl.uniform1f(b.uSaturation, u.saturation);
      gl.uniform3f(b.uLineColour, u.lineColour[0], u.lineColour[1], u.lineColour[2]);
      gl.uniform1f(b.uHatch, u.hatch);
      gl.uniform2f(b.uHalftone, u.halftone[0], u.halftone[1]);
      gl.uniform3f(b.uPaperColour, u.paperColour[0], u.paperColour[1], u.paperColour[2]);
      gl.uniform1f(b.uGrain, u.grain);
      gl.uniform2f(b.uWobble, u.wobble[0], u.wobble[1]);
      gl.uniform2f(b.uPhase, u.phase[0], u.phase[1]);
      gl.uniform1f(b.uInk, u.ink);
      gl.uniform1f(b.uScale, u.scale);
      gl.uniform1f(b.uRing, u.ring);
      gl.uniform4f(b.uEdge, u.edge[0], u.edge[1], u.edge[2], u.edge[3]);
      gl.uniform1f(b.uLearnedOn, learned ? 1 : 0);
      gl.uniform1f(b.uShade, u.finish.shade);
      gl.uniform1f(b.uOutline, u.finish.outline);
      gl.uniform1f(b.uSky, u.finish.sky);
      // whether the detectors looked: without them nothing is known to be a person, and the light is stepped as ever
      gl.uniform1f(b.uMask, guide ? 1 : 0);
    });
    this.learned = learned !== null;
    gl.activeTexture(gl.TEXTURE0);
    return !gl.isContextLost();
  }

  /** The plain-code version, on a copy no larger than `CPU_MAX_SIDE`, stretched back over the picture. */
  private drawPlain(source: Source, u: RestyleUniforms, out: HTMLCanvasElement, target: CanvasRenderingContext2D, guide: GuidePicture | undefined): boolean {
    const shrink = Math.min(1, CPU_MAX_SIDE / Math.max(source.width, source.height));
    const w = Math.max(2, Math.round(source.width * shrink));
    const h = Math.max(2, Math.round(source.height * shrink));
    const scratch = (this.scratch ??= document.createElement("canvas"));
    scratch.width = w;
    scratch.height = h;
    const ctx = scratch.getContext("2d", { willReadFrequently: true });
    if (!ctx) return false;
    try {
      ctx.drawImage(source, 0, 0, w, h);
      const pixels = ctx.getImageData(0, 0, w, h);
      // the pixel distances in the numbers are for the full picture; the smaller copy needs them shrunk
      const small: RestyleUniforms = {
        ...u,
        size: [w, h],
        radius: Math.min(u.radius, 1),
        passes: Math.min(u.passes, 1),
        sigma: Math.max(0.9, u.sigma * shrink),
        scale: u.scale * shrink,
        ring: u.ring * shrink,
        edge: [u.edge[0], u.edge[1], u.edge[2], Math.max(1, u.edge[3] * shrink)],
        halftone: [u.halftone[0], Math.max(4, u.halftone[1] * shrink)],
        wobble: [u.wobble[0] * shrink, u.wobble[1] * shrink],
      };
      pixels.data.set(restylePixels(pixels.data, w, h, small, guide));
      ctx.putImageData(pixels, 0, 0);
      target.drawImage(scratch, 0, 0, out.width, out.height);
      this.slow = true;
      return true;
    } catch {
      return false;
    }
  }

  /** Draws each face's eyes, brows, nose and mouth over the finished picture, coloured from the untouched one. */
  private drawFaces(source: Source, u: RestyleUniforms, target: CanvasRenderingContext2D, faces: Float32Array[], look: Exclude<FaceLook, "none">): void {
    const { width, height } = source;
    const crop = (this.crop ??= document.createElement("canvas"));
    const ctx = crop.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    const rgb = (c: readonly number[]): Rgb => [c[0] * 255, c[1] * 255, c[2] * 255];
    const levels = { lo: u.levels[0], hi: u.levels[1], gamma: u.levels[2] };
    for (const face of faces) {
      // only the part of the picture round this face is read back
      const oval = facePoints(face, FACE_OVAL, width, height);
      const xs = oval.map((p) => p[0]);
      const ys = oval.map((p) => p[1]);
      const pad = (Math.max(...xs) - Math.min(...xs)) * 0.35;
      const left = Math.max(0, Math.floor(Math.min(...xs) - pad));
      const top = Math.max(0, Math.floor(Math.min(...ys) - pad));
      const w = Math.min(width, Math.ceil(Math.max(...xs) + pad)) - left;
      const h = Math.min(height, Math.ceil(Math.max(...ys) + pad)) - top;
      if (w < 2 || h < 2) continue;
      crop.width = w;
      crop.height = h;
      ctx.drawImage(source, left, top, w, h, 0, 0, w, h);
      const inCrop = face.map((v, i) => (i % 2 === 0 ? (v * width - left) / w : (v * height - top) / h));
      const shapes = faceShapes(ctx.getImageData(0, 0, w, h), inCrop, { look, ink: rgb(u.lineColour), paper: rgb(u.paperColour) }, levels);
      this.lay(target, shapes, u, left, top, w, h);
    }
  }

  /**
   * Puts one face's shapes on the picture in the manner of the style: in blocks for pixel art, let through like a wash for
   * watercolour, and as they are otherwise.
   */
  private lay(target: CanvasRenderingContext2D, shapes: FaceShape[], u: RestyleUniforms, left: number, top: number, w: number, h: number): void {
    const block = u.art === ART_CODES.pixel ? Math.max(2, Math.floor(u.size[1] / 130 + 0.5)) : 1;
    const layer = block > 1 ? (this.layer ??= document.createElement("canvas")) : null;
    const ctx = layer?.getContext("2d");
    target.save();
    if (u.art === ART_CODES.watercolour) target.globalAlpha = 0.72;
    if (layer && ctx) {
      // drawn small on the same grid as the picture's blocks, then enlarged without smoothing
      const x = Math.floor(left / block) * block;
      const y = Math.floor(top / block) * block;
      layer.width = Math.ceil((left + w - x) / block);
      layer.height = Math.ceil((top + h - y) / block);
      ctx.scale(1 / block, 1 / block);
      ctx.translate(left - x, top - y);
      for (const shape of shapes) paint(ctx, shape);
      target.imageSmoothingEnabled = false;
      target.drawImage(layer, x, y, layer.width * block, layer.height * block);
    } else {
      target.translate(left, top);
      for (const shape of shapes) paint(target, shape);
    }
    target.restore();
  }

  dispose(): void {
    if (this.gpu) {
      this.gpu.gl.getExtension("WEBGL_lose_context")?.loseContext();
      this.gpu.canvas.width = 1;
      this.gpu.canvas.height = 1;
    }
    this.gpu = null;
    this.scratch = null;
    this.crop = null;
    this.layer = null;
  }
}
