/**
 * Browser-only: redraws one picture or clip frame in a restyle (src/lib/scene-studio/restyle-plan.ts) and leaves it in a canvas
 * of the same size.
 *
 * - One small WebGL context does all of them (a browser only allows a few), with two textures whose size follows the picture.
 * - Without WebGL, or if the context is lost, the same arithmetic runs in plain code on a smaller copy of the picture, so it
 *   still works, only much slower and a little softer. `slow` says so, and the loader tells the person once.
 */
import { restylePixels } from "@/lib/scene-studio/restyle-cpu";
import type { RestyleUniforms } from "@/lib/scene-studio/restyle-plan";
import { RESTYLE_SMOOTH_SHADER, RESTYLE_SMOOTH_UNIFORMS, RESTYLE_STYLE_SHADER, RESTYLE_STYLE_UNIFORMS, RESTYLE_VERTEX_SHADER } from "@/lib/scene-studio/restyle-shader";

/** The longest side the plain-code version works on: beyond this a frame takes seconds. */
const CPU_MAX_SIDE = 640;

interface Program {
  program: WebGLProgram;
  uniforms: Record<string, WebGLUniformLocation | null>;
}

interface Gpu {
  gl: WebGLRenderingContext;
  canvas: HTMLCanvasElement;
  smooth: Program;
  style: Program;
  source: WebGLTexture;
  middle: WebGLTexture;
  frame: WebGLFramebuffer;
  buffer: WebGLBuffer;
  size: string;
}

type Source = CanvasImageSource & { width: number; height: number };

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
  const smooth = compile(gl, RESTYLE_VERTEX_SHADER, RESTYLE_SMOOTH_SHADER, RESTYLE_SMOOTH_UNIFORMS);
  const style = compile(gl, RESTYLE_VERTEX_SHADER, RESTYLE_STYLE_SHADER, RESTYLE_STYLE_UNIFORMS);
  const source = texture(gl);
  const middle = texture(gl);
  const frame = gl.createFramebuffer();
  const buffer = gl.createBuffer();
  if (!smooth || !style || !source || !middle || !frame || !buffer) return null;
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  // one triangle that covers the whole picture
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  return { gl, canvas, smooth, style, source, middle, frame, buffer, size: "" };
}

export class Restyler {
  private gpu: Gpu | null | undefined;
  private scratch: HTMLCanvasElement | null = null;
  /** True once a picture has had to be drawn in plain code. */
  slow = false;

  /** Draws `source` restyled into `out` (which is given the source's size). False when nothing could be drawn. */
  render(source: Source, uniforms: RestyleUniforms, out: HTMLCanvasElement): boolean {
    const width = source.width;
    const height = source.height;
    if (!(width > 0) || !(height > 0)) return false;
    if (out.width !== width) out.width = width;
    if (out.height !== height) out.height = height;
    const target = out.getContext("2d");
    if (!target) return false;
    try {
      if (this.gpu === undefined) this.gpu = createGpu();
      if (this.gpu && !this.gpu.gl.isContextLost() && this.draw(this.gpu, source, uniforms, width, height)) {
        target.drawImage(this.gpu.canvas, 0, 0);
        return true;
      }
    } catch {
      /* fall through to the plain-code version */
    }
    return this.drawPlain(source, uniforms, out, target);
  }

  private draw(gpu: Gpu, source: Source, u: RestyleUniforms, width: number, height: number): boolean {
    const gl = gpu.gl;
    const limit = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    if (width > limit || height > limit) return false;
    const size = `${width}x${height}`;
    if (gpu.size !== size) {
      gpu.canvas.width = width;
      gpu.canvas.height = height;
      gl.bindTexture(gl.TEXTURE_2D, gpu.middle);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, gpu.frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, gpu.middle, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return false;
      gpu.size = size;
    }
    gl.viewport(0, 0, width, height);
    gl.bindBuffer(gl.ARRAY_BUFFER, gpu.buffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.activeTexture(gl.TEXTURE0);

    // pass 1: the picture, smoothed, into the middle texture
    gl.bindTexture(gl.TEXTURE_2D, gpu.source);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source as TexImageSource);
    gl.bindFramebuffer(gl.FRAMEBUFFER, gpu.frame);
    gl.useProgram(gpu.smooth.program);
    const a = gpu.smooth.uniforms;
    gl.uniform1i(a.uTex, 0);
    gl.uniform2f(a.uSize, width, height);
    gl.uniform1f(a.uRadius, u.radius);
    gl.uniform1f(a.uFlip, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // pass 2: the style, onto the canvas
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, gpu.middle);
    gl.useProgram(gpu.style.program);
    const b = gpu.style.uniforms;
    gl.uniform1i(b.uTex, 0);
    gl.uniform2f(b.uSize, width, height);
    gl.uniform1f(b.uFlip, 1);
    gl.uniform1f(b.uTone, u.tone);
    gl.uniform1f(b.uBands, u.bands);
    gl.uniform1f(b.uSaturation, u.saturation);
    gl.uniform4f(b.uEdge, u.edge[0], u.edge[1], u.edge[2], u.edge[3]);
    gl.uniform3f(b.uLineColour, u.lineColour[0], u.lineColour[1], u.lineColour[2]);
    gl.uniform1f(b.uHatch, u.hatch);
    gl.uniform4f(b.uHatchParams, u.hatchParams[0], u.hatchParams[1], u.hatchParams[2], u.hatchParams[3]);
    gl.uniform2f(b.uHalftone, u.halftone[0], u.halftone[1]);
    gl.uniform3f(b.uPaperColour, u.paperColour[0], u.paperColour[1], u.paperColour[2]);
    gl.uniform1f(b.uGrain, u.grain);
    gl.uniform2f(b.uWobble, u.wobble[0], u.wobble[1]);
    gl.uniform2f(b.uPhase, u.phase[0], u.phase[1]);
    gl.uniform1f(b.uInk, u.ink);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return !gl.isContextLost();
  }

  /** The plain-code version, on a copy no larger than `CPU_MAX_SIDE`, stretched back over the picture. */
  private drawPlain(source: Source, u: RestyleUniforms, out: HTMLCanvasElement, target: CanvasRenderingContext2D): boolean {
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
        edge: [u.edge[0], u.edge[1], u.edge[2], Math.max(1, u.edge[3] * shrink)],
        hatchParams: [Math.max(3, u.hatchParams[0] * shrink), Math.max(1, u.hatchParams[1] * shrink), u.hatchParams[2], u.hatchParams[3]],
        halftone: [u.halftone[0], Math.max(4, u.halftone[1] * shrink)],
        wobble: [u.wobble[0] * shrink, u.wobble[1] * shrink],
      };
      pixels.data.set(restylePixels(pixels.data, w, h, small));
      ctx.putImageData(pixels, 0, 0);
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
