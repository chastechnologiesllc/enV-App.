/**
 * The GPU side of the restyle (restyle-plan.ts says what the numbers mean). Three small programs, all GLSL ES 1.00 so they
 * run on WebGL 1 and 2 alike:
 *   - a vertex shader that covers the picture with one triangle;
 *   - pass 1 `RESTYLE_SMOOTH_SHADER`: the Kuwahara smoothing;
 *   - pass 2 `RESTYLE_STYLE_SHADER`: outlines (Sobel), steps of light, graphite, ink, printed dots, paper grain, wobble.
 *
 * `uFlip` says which way up a pass reads: pass 1 reads the uploaded picture (its first row is the top) and writes a texture
 * with the same orientation; pass 2 reads that texture and writes the canvas, whose first row is the bottom.
 * restyle-cpu.ts does the same arithmetic on plain arrays, and a test compares the two in a real browser.
 */
export const RESTYLE_VERTEX_SHADER = `
attribute vec2 aPosition;
uniform float uFlip;
varying vec2 vUV;
void main(void) {
  vUV = vec2(aPosition.x * 0.5 + 0.5, mix(aPosition.y * 0.5 + 0.5, 0.5 - aPosition.y * 0.5, uFlip));
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`;

export const RESTYLE_SMOOTH_UNIFORMS = ["uTex", "uSize", "uRadius", "uFlip"] as const;

/** Kuwahara: the average of whichever of the four windows around the pixel varies least. `uRadius` 0 copies the picture. */
export const RESTYLE_SMOOTH_SHADER = `
precision highp float;
varying vec2 vUV;
uniform sampler2D uTex;
uniform vec2 uSize;
uniform float uRadius;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

vec4 tap(vec2 uv) {
  vec3 c = texture2D(uTex, uv).rgb;
  float l = dot(c, LUMA);
  return vec4(c, l * l);
}

void main(void) {
  if (uRadius < 0.5) {
    gl_FragColor = vec4(texture2D(uTex, vUV).rgb, 1.0);
    return;
  }
  vec2 texel = 1.0 / uSize;
  vec4 a0 = vec4(0.0);
  vec4 a1 = vec4(0.0);
  vec4 a2 = vec4(0.0);
  vec4 a3 = vec4(0.0);
  for (int i = 0; i < 4; i++) {
    if (float(i) > uRadius + 0.5) break;
    for (int j = 0; j < 4; j++) {
      if (float(j) > uRadius + 0.5) break;
      vec2 o = vec2(float(i), float(j)) * texel;
      a0 += tap(vUV + vec2(-o.x, -o.y));
      a1 += tap(vUV + vec2(o.x, -o.y));
      a2 += tap(vUV + vec2(-o.x, o.y));
      a3 += tap(vUV + vec2(o.x, o.y));
    }
  }
  float n = (uRadius + 1.0) * (uRadius + 1.0);
  float m0 = dot(a0.rgb, LUMA) / n;
  float m1 = dot(a1.rgb, LUMA) / n;
  float m2 = dot(a2.rgb, LUMA) / n;
  float m3 = dot(a3.rgb, LUMA) / n;
  float v0 = a0.a / n - m0 * m0;
  float v1 = a1.a / n - m1 * m1;
  float v2 = a2.a / n - m2 * m2;
  float v3 = a3.a / n - m3 * m3;
  vec3 best = a0.rgb;
  float low = v0;
  if (v1 < low) { low = v1; best = a1.rgb; }
  if (v2 < low) { low = v2; best = a2.rgb; }
  if (v3 < low) { low = v3; best = a3.rgb; }
  gl_FragColor = vec4(best / n, 1.0);
}
`;

export const RESTYLE_STYLE_UNIFORMS = [
  "uTex", "uSize", "uFlip", "uTone", "uBands", "uSaturation", "uEdge", "uLineColour", "uHatch", "uHatchParams", "uHalftone",
  "uPaperColour", "uGrain", "uWobble", "uPhase", "uInk",
] as const;

export const RESTYLE_STYLE_SHADER = `
precision highp float;
varying vec2 vUV;
uniform sampler2D uTex;
uniform vec2 uSize;
uniform float uTone;
uniform float uBands;
uniform float uSaturation;
uniform vec4 uEdge;
uniform vec3 uLineColour;
uniform float uHatch;
uniform vec4 uHatchParams;
uniform vec2 uHalftone;
uniform vec3 uPaperColour;
uniform float uGrain;
uniform vec2 uWobble;
uniform vec2 uPhase;
uniform float uInk;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y) * 2.0 - 1.0;
}

float stripes(vec2 px, float angle, float spacing, float width) {
  // a slow drift keeps the strokes from looking ruled (waves, not noise: every GPU gets the same strokes)
  float drift = (sin(px.x / (spacing * 3.7) + 2.0 * sin(px.y / (spacing * 5.3))) + sin(px.y / (spacing * 2.9))) * spacing * 0.2;
  float t = (dot(px, vec2(cos(angle), sin(angle))) + drift) / spacing;
  float d = min(fract(t), 1.0 - fract(t)) * spacing;
  return 1.0 - smoothstep(width * 0.5, width * 0.5 + 1.0, d);
}

// steps of light with a short soft join between them, so grain in the picture does not become speckle
float stepped(float lum, float count) {
  float x = lum * count;
  return (floor(x) + smoothstep(0.4, 0.6, fract(x))) / count;
}

float lumAt(vec2 uv) {
  return dot(texture2D(uTex, uv).rgb, LUMA);
}

void main(void) {
  vec2 px = vUV * uSize;
  vec2 uv = vUV;
  if (uWobble.x > 0.0) {
    vec2 q = px / max(uWobble.y, 1.0) + uPhase;
    uv += vec2(vnoise(q), vnoise(q + vec2(31.7, 17.3))) * uWobble.x / uSize;
  }
  vec3 rgb = texture2D(uTex, uv).rgb;
  float lum = dot(rgb, LUMA);

  // outlines: Sobel on the smoothed light
  vec2 s = uEdge.w / uSize;
  float tl = lumAt(uv + vec2(-s.x, -s.y));
  float tc = lumAt(uv + vec2(0.0, -s.y));
  float tr = lumAt(uv + vec2(s.x, -s.y));
  float ml = lumAt(uv + vec2(-s.x, 0.0));
  float mr = lumAt(uv + vec2(s.x, 0.0));
  float bl = lumAt(uv + vec2(-s.x, s.y));
  float bc = lumAt(uv + vec2(0.0, s.y));
  float br = lumAt(uv + vec2(s.x, s.y));
  float gx = (tr + 2.0 * mr + br) - (tl + 2.0 * ml + bl);
  float gy = (bl + 2.0 * bc + br) - (tl + 2.0 * tc + tr);
  float edge = smoothstep(uEdge.y, uEdge.z, sqrt(gx * gx + gy * gy) * 0.25) * uEdge.x;

  float paperLum = max(dot(uPaperColour, LUMA), 0.05);
  vec3 outc = rgb;
  if (uTone < 0.5) {
    // colour: steps of light, then stronger colour, then printed dots in the shadows
    if (uBands > 0.5) {
      // the darkest step is lifted a little, so shadows keep their colour instead of turning into black holes
      float lift = 0.5 / uBands;
      float target = lift + (1.0 - lift) * stepped(lum, uBands);
      rgb = rgb * min(target / max(lum, 0.02), 3.0);
      lum = target;
    }
    rgb = clamp(mix(vec3(lum), rgb, uSaturation), 0.0, 1.0);
    if (uHalftone.x > 0.0) {
      vec2 r = vec2(0.9659 * px.x + 0.2588 * px.y, -0.2588 * px.x + 0.9659 * px.y) / uHalftone.y;
      float dark = clamp((0.62 - lum) / 0.62, 0.0, 1.0);
      float dotMask = clamp((sqrt(dark) * 0.62 - length(fract(r) - 0.5)) * 8.0, 0.0, 1.0);
      rgb = mix(rgb, rgb * 0.4, dotMask * uHalftone.x);
    }
    outc = rgb;
  } else if (uTone < 1.5) {
    // graphite: light and dark only, hatching where it is dark
    if (uBands > 0.5) lum = stepped(lum, uBands);
    float rel = clamp(lum / paperLum, 0.0, 1.0);
    float darkness = 1.0 - rel;
    float solid = (1.0 - smoothstep(0.04, 0.2, rel)) * 0.85;
    float h1 = stripes(px, uHatchParams.z, uHatchParams.x, uHatchParams.y);
    float h2 = stripes(px, uHatchParams.z + 1.5708, uHatchParams.x, uHatchParams.y) * step(rel, uHatchParams.w);
    float mark = max(h1, h2) * smoothstep(0.12, 0.5, darkness) * uHatch;
    vec3 base = mix(uPaperColour, uLineColour, darkness * 0.5 * (1.0 - 0.6 * uHatch));
    outc = mix(base, uLineColour, max(mark, solid));
  } else if (uTone < 2.5) {
    // ink: black and paper only; the half-dark is shaded with pen strokes
    float rel = clamp(lum / paperLum, 0.0, 1.0);
    float shade = 1.0 - smoothstep(uInk - 0.04, uInk + 0.04, rel);
    if (uHatch > 0.0) {
      float solid = 1.0 - smoothstep(uInk * 0.5 - 0.03, uInk * 0.5 + 0.03, rel);
      shade = max(solid, shade * stripes(px, uHatchParams.z, uHatchParams.x, uHatchParams.y * 1.5) * uHatch);
    }
    outc = mix(uPaperColour, uLineColour, shade);
  } else {
    // line: paper and outlines only
    outc = uPaperColour;
  }
  outc = mix(outc, uLineColour, edge);
  if (uGrain > 0.0) outc = clamp(outc + (hash21(floor(px / 1.5)) - 0.5) * uGrain * 0.14, 0.0, 1.0);
  gl_FragColor = vec4(outc, 1.0);
}
`;
