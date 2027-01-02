/**
 * The GPU side of the restyle (restyle-plan.ts says what the numbers mean). Small programs, all GLSL ES 1.00 so they run on
 * WebGL 1 and 2 alike:
 *   - a vertex shader that covers the picture with one triangle;
 *   - `RESTYLE_PREP_SHADER`: the tone correction;
 *   - `RESTYLE_HAZE_SHADER` and `RESTYLE_CLEAR_SHADER`: how much pale air lies over each place, clearing it, and bringing up
 *     the faint detail of blurred places;
 *   - `RESTYLE_STEADY_SHADER`: in a clip, what has not moved since the frame before is held steady;
 *   - `RESTYLE_HALF_SHADER`: a smaller copy, which the painting is worked out on;
 *   - `RESTYLE_TENSOR_SHADER` and `RESTYLE_SOFT_SHADER`: which way the edges run at each place (the flow);
 *   - `RESTYLE_SMOOTH_SHADER`: the painterly smoothing, stretched along the flow;
 *   - `RESTYLE_FLAT_SHADER` and `RESTYLE_CEL_SHADER`: the paint laid flat between the lines, with hard shadows and glints;
 *   - `RESTYLE_ABS_SHADER`: that painting brought back to full size along the sharp picture's edges;
 *   - `RESTYLE_DOG_SHADER` and `RESTYLE_LINES_SHADER`: clean lines drawn along the flow, and pencil strokes;
 *   - `RESTYLE_STYLE_SHADER`: the look itself.
 *
 * `uFlip` says which way up a pass reads: every pass but the last reads and writes textures with the picture's first row at
 * the start; the last writes the canvas, whose first row is the bottom.
 * restyle-cpu.ts does the same arithmetic on plain arrays, and a test compares the two in a real browser.
 */
import { FAINT_ALIKE, LINE_EDGES, STEADY_MOVES, WALL_EDGES } from "./restyle-plan.ts";

export const RESTYLE_VERTEX_SHADER = `
attribute vec2 aPosition;
uniform float uFlip;
varying vec2 vUV;
void main(void) {
  vUV = vec2(aPosition.x * 0.5 + 0.5, mix(aPosition.y * 0.5 + 0.5, 0.5 - aPosition.y * 0.5, uFlip));
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`;

export const RESTYLE_PREP_UNIFORMS = ["uTex", "uLevels", "uFlip"] as const;

/** Black point, white point and gamma (`uLevels`), applied to every colour. */
export const RESTYLE_PREP_SHADER = `
precision highp float;
varying vec2 vUV;
uniform sampler2D uTex;
uniform vec3 uLevels;

void main(void) {
  vec3 c = texture2D(uTex, vUV).rgb;
  c = clamp((c - uLevels.x) / max(uLevels.y - uLevels.x, 0.01), 0.0, 1.0);
  gl_FragColor = vec4(pow(c, vec3(uLevels.z)), 1.0);
}
`;

export const RESTYLE_HAZE_UNIFORMS = ["uTex", "uStep", "uAir", "uFlip"] as const;

/** How much pale air lies over each place: the darkest colour near it (`uStep` apart), against the colour of the air. */
export const RESTYLE_HAZE_SHADER = `
precision highp float;
varying vec2 vUV;
uniform sampler2D uTex;
uniform vec2 uStep;
uniform vec3 uAir;

void main(void) {
  float dark = 1.0;
  for (int j = -2; j <= 2; j++) {
    for (int i = -2; i <= 2; i++) {
      vec3 c = texture2D(uTex, vUV + vec2(float(i), float(j)) * uStep).rgb / uAir;
      dark = min(dark, min(c.r, min(c.g, c.b)));
    }
  }
  gl_FragColor = vec4(vec3(dark), 1.0);
}
`;

export const RESTYLE_CLEAR_UNIFORMS = ["uTex", "uDark", "uSmall", "uGuide", "uAir", "uHaze", "uSmallSize", "uBoost", "uMask", "uFlip"] as const;

/**
 * Takes the pale air away: the further a place is washed towards the air's colour, the more its own differences are opened
 * up again. Nothing is darkened by more than a sixth, or white shirts and walls would turn grey; people (`uMask` says there
 * is a person mask) by hardly any, or a face in front of a bright sky turns into a dark patch. Then faint detail is brought
 * up: what differs only softly from its surroundings, as the features of a blurred face do, is enlarged by `uBoost`, most
 * on people. Only surroundings of about the same tone are compared with, or a face against a bright sky would count as one
 * big dark detail and be driven darker.
 */
export const RESTYLE_CLEAR_SHADER = `
precision highp float;
varying vec2 vUV;
uniform sampler2D uTex;
uniform sampler2D uDark;
uniform sampler2D uSmall;
uniform sampler2D uGuide;
uniform vec3 uAir;
uniform float uHaze;
uniform vec2 uSmallSize;
uniform float uBoost;
uniform float uMask;

void main(void) {
  vec3 c = texture2D(uTex, vUV).rgb;
  vec3 seen = texture2D(uGuide, vUV).rgb;
  float through = max(1.0 - uHaze * texture2D(uDark, vUV).r, 0.45);
  vec3 clear = max((c - uAir) / through + uAir, c - mix(0.17, 0.05, seen.r * uMask));
  // the light is opened up fully but the colour only partly: taken whole, a bluish sky light turns skin and white cloth violet
  vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
  vec3 kept = vec3(dot(clear, LUMA)) + (c - vec3(dot(c, LUMA))) * (1.0 + uHaze / 3.0);
  // taken wide enough that the square blocks of a squeezed video are not brought up along with the features
  vec2 e = vec2(2.5) / uSmallSize;
  float fine = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      float k = (i == 0 ? 0.5 : 0.25) * (j == 0 ? 0.5 : 0.25);
      fine += k * dot(texture2D(uSmall, vUV + vec2(float(i), float(j)) * e).rgb, LUMA);
    }
  }
  // pairs of places on opposite sides, at two distances, counted by how near they are in tone: taken in pairs, an even
  // slope cancels out, and a pair with one foot on the sky is left out whole
  float sum = 0.0;
  float total = 1.0;
  for (int k = 0; k < 8; k++) {
    float turn = float(k) * 0.7853982 + (k < 4 ? 0.0 : 0.3926991);
    vec2 at = vec2(cos(turn), sin(turn)) * (k < 4 ? 6.0 : 12.0) / uSmallSize;
    float one = dot(texture2D(uSmall, vUV + at).rgb, LUMA) - fine;
    float two = dot(texture2D(uSmall, vUV - at).rgb, LUMA) - fine;
    float w = exp(-max(one * one, two * two) / ${(2 * FAINT_ALIKE * FAINT_ALIKE).toFixed(5)});
    sum += (one + two) * w;
    total += 2.0 * w;
  }
  float band = -sum / total;
  float lift = uBoost * (0.3 + 0.7 * seen.r) * (1.0 + 0.15 * seen.g);
  gl_FragColor = vec4(clamp(mix(clear, kept, 0.6) + lift * band, 0.0, 1.0), 1.0);
}
`;

export const RESTYLE_STEADY_UNIFORMS = ["uTex", "uLast", "uSize", "uScale", "uLow", "uFlip"] as const;

/**
 * A clip's compression noise makes a drawing crawl from frame to frame. Where a small patch looks the same as in the steadied
 * frame before, most of that frame is kept (`uLow` is how much of the new one gets in); where anything moved, the new frame
 * is taken whole, so nothing smears. The see-through channel keeps how much was new, for the line finder's answer.
 */
export const RESTYLE_STEADY_SHADER = `
precision highp float;
varying vec2 vUV;
uniform sampler2D uTex;
uniform sampler2D uLast;
uniform vec2 uSize;
uniform float uScale;
uniform float uLow;

void main(void) {
  vec2 reach = vec2(1.5 * max(uScale, 0.5)) / uSize;
  vec3 now = vec3(0.0);
  vec3 before = vec3(0.0);
  float moved = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 at = vUV + vec2(float(i), float(j)) * reach;
      vec3 a = texture2D(uTex, at).rgb;
      vec3 b = texture2D(uLast, at).rgb;
      moved += dot(abs(a - b), vec3(1.0 / 3.0));
      if (i == 0 && j == 0) {
        now = a;
        before = b;
      }
    }
  }
  float fresh = mix(uLow, 1.0, smoothstep(${STEADY_MOVES[0]}, ${STEADY_MOVES[1]}, moved / 9.0));
  gl_FragColor = vec4(mix(before, now, fresh), fresh);
}
`;

/** Shared by several passes: light, the flow stored by the tensor passes, and which colours are handled gently. */
const COMMON = `
precision highp float;
varying vec2 vUV;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
`;

/** The flow at a place: cosine and sine of the direction the light changes in, how strong the edges are, how ordered. */
const FLOW = `
uniform sampler2D uTensor;
vec4 flowAt(vec2 uv) {
  vec4 t = texture2D(uTensor, uv);
  vec2 v = (t.rg * 255.0 - 128.0) / 127.0;
  float len = length(v);
  float theta = len > 0.004 ? 0.5 * atan(v.y, v.x) : 0.0;
  return vec4(cos(theta), sin(theta), t.b, clamp(len / (t.b + 0.02), 0.0, 1.0));
}
`;

/** Muted warm colours: skin of every shade, wood, sand. They are sharpened, stepped and coloured less than the rest. */
const GENTLE = `
float gentleColour(vec3 c) {
  float chroma = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
  return smoothstep(-0.09, -0.01, c.r - c.b) * smoothstep(-0.04, 0.02, c.r - c.g) * smoothstep(0.02, 0.06, chroma)
    * (1.0 - smoothstep(0.36, 0.55, chroma)) * (1.0 - smoothstep(0.82, 0.93, dot(c, LUMA)));
}
`;

export const RESTYLE_HALF_UNIFORMS = ["uTex", "uStep", "uFlip"] as const;

/** Half size (or less): the mean of four places around each new pixel. */
export const RESTYLE_HALF_SHADER = `${COMMON}
uniform sampler2D uTex;
uniform vec2 uStep;

void main(void) {
  vec3 sum = texture2D(uTex, vUV + uStep).rgb + texture2D(uTex, vUV - uStep).rgb
    + texture2D(uTex, vUV + vec2(uStep.x, -uStep.y)).rgb + texture2D(uTex, vUV + vec2(-uStep.x, uStep.y)).rgb;
  gl_FragColor = vec4(sum * 0.25, 1.0);
}
`;

export const RESTYLE_TENSOR_UNIFORMS = ["uTex", "uSize", "uFlip"] as const;

/** Which way the light changes at each pixel, kept as a doubled angle so that neighbours can simply be averaged. */
export const RESTYLE_TENSOR_SHADER = `${COMMON}
uniform sampler2D uTex;
uniform vec2 uSize;

vec3 tap(float x, float y) {
  return texture2D(uTex, vUV + vec2(x, y) / uSize).rgb;
}

void main(void) {
  vec3 a = tap(-1.0, -1.0);
  vec3 b = tap(0.0, -1.0);
  vec3 c = tap(1.0, -1.0);
  vec3 d = tap(-1.0, 0.0);
  vec3 f = tap(1.0, 0.0);
  vec3 g = tap(-1.0, 1.0);
  vec3 h = tap(0.0, 1.0);
  vec3 i = tap(1.0, 1.0);
  vec3 gx = (c + 2.0 * f + i - a - 2.0 * d - g) * 0.25;
  vec3 gy = (g + 2.0 * h + i - a - 2.0 * b - c) * 0.25;
  float e = dot(gx, gx);
  float j = dot(gy, gy);
  float m = sqrt(sqrt(e + j + 1e-12));
  vec2 v = vec2(e - j, 2.0 * dot(gx, gy)) / (m * m * m);
  gl_FragColor = vec4((clamp(v, -1.0, 1.0) * 127.0 + 128.0) / 255.0, clamp(m, 0.0, 1.0), 1.0);
}
`;

export const RESTYLE_SOFT_UNIFORMS = ["uTex", "uStep", "uFlip"] as const;

/** A plain soft blur in one direction, for the flow and for the broad light. */
export const RESTYLE_SOFT_SHADER = `${COMMON}
uniform sampler2D uTex;
uniform vec2 uStep;

void main(void) {
  vec3 sum = texture2D(uTex, vUV).rgb;
  float total = 1.0;
  for (int i = 1; i <= 4; i++) {
    float w = exp(-float(i * i) / 8.0);
    sum += (texture2D(uTex, vUV + uStep * float(i)).rgb + texture2D(uTex, vUV - uStep * float(i)).rgb) * w;
    total += 2.0 * w;
  }
  gl_FragColor = vec4(sum / total, 1.0);
}
`;

export const RESTYLE_SMOOTH_UNIFORMS = ["uTex", "uTensor", "uSize", "uRadius", "uFlip"] as const;

/**
 * The painterly smoothing (anisotropic Kuwahara with polynomial weights): around each pixel, eight slices of an ellipse
 * that lies along the edge; the calmest slices win. Grain, blotches and busy cloth become even paint, edges stay.
 */
export const RESTYLE_SMOOTH_SHADER = `${COMMON}
uniform sampler2D uTex;
uniform vec2 uSize;
uniform float uRadius;
${FLOW}
void main(void) {
  vec3 centre = texture2D(uTex, vUV).rgb;
  vec4 flow = flowAt(vUV);
  float a = uRadius * clamp(1.0 + flow.w, 1.0, 2.0);
  float b = uRadius * clamp(1.0 / (1.0 + flow.w), 0.5, 1.0);
  float c = -flow.y;
  float s = flow.x;
  float reach = min(6.0, ceil(2.0 * uRadius));
  float zeta = 2.0 / uRadius;
  float eta = (zeta + 0.92387953) / 0.14644661;
  vec4 m[8];
  vec3 q[8];
  for (int k = 0; k < 8; k++) {
    m[k] = vec4(0.0);
    q[k] = vec3(0.0);
  }
  for (int j = -6; j <= 6; j++) {
    if (abs(float(j)) > reach) continue;
    for (int i = -6; i <= 6; i++) {
      if (abs(float(i)) > reach) continue;
      vec2 o = vec2(float(i), float(j));
      vec2 p = vec2((o.x * c + o.y * s) / a, (o.y * c - o.x * s) / b) * 0.5;
      float rr = dot(p, p);
      if (rr > 0.25) continue;
      vec3 col = texture2D(uTex, vUV + o / uSize).rgb;
      float w[8];
      float xx = zeta - eta * p.x * p.x;
      float yy = zeta - eta * p.y * p.y;
      float z = max(0.0, p.y + xx); w[0] = z * z;
      z = max(0.0, -p.x + yy); w[2] = z * z;
      z = max(0.0, -p.y + xx); w[4] = z * z;
      z = max(0.0, p.x + yy); w[6] = z * z;
      vec2 r = 0.70710678 * vec2(p.x - p.y, p.x + p.y);
      xx = zeta - eta * r.x * r.x;
      yy = zeta - eta * r.y * r.y;
      z = max(0.0, r.y + xx); w[1] = z * z;
      z = max(0.0, -r.x + yy); w[3] = z * z;
      z = max(0.0, -r.y + xx); w[5] = z * z;
      z = max(0.0, r.x + yy); w[7] = z * z;
      float g = exp(-3.125 * rr) / (w[0] + w[1] + w[2] + w[3] + w[4] + w[5] + w[6] + w[7] + 1e-9);
      for (int k = 0; k < 8; k++) {
        float wk = w[k] * g;
        m[k] += vec4(col * wk, wk);
        q[k] += col * col * wk;
      }
    }
  }
  vec3 sum = vec3(0.0);
  float total = 0.0;
  for (int k = 0; k < 8; k++) {
    if (m[k].a > 1e-6) {
      vec3 mean = m[k].rgb / m[k].a;
      vec3 spread = abs(q[k] / m[k].a - mean * mean);
      float w = 1.0 / (1.0 + pow(1000.0 * (spread.r + spread.g + spread.b), 4.0));
      sum += mean * w;
      total += w;
    }
  }
  gl_FragColor = vec4(total > 1e-12 ? sum / total : centre, 1.0);
}
`;

const WHITE = `
float whiteness(vec3 c) {
  float chroma = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
  return smoothstep(0.76, 0.86, dot(c, LUMA)) * (1.0 - smoothstep(0.14, 0.22, chroma));
}
`;

const FINE = `
// how much a place is part of a fine stroke: lighter or darker than what lies on both sides of it
float fineStroke(vec2 uv) {
  vec2 reach = vec2(max(1.0, 1.6 * uScale)) / uSize;
  float l0 = dot(texture2D(uBase, uv).rgb, LUMA);
  float strength = 0.0;
  for (int k = 0; k < 4; k++) {
    vec2 way = k == 0 ? vec2(1.0, 0.0) : k == 1 ? vec2(0.0, 1.0) : k == 2 ? vec2(0.7, 0.7) : vec2(0.7, -0.7);
    float a = dot(texture2D(uBase, uv + way * reach).rgb, LUMA) - l0;
    float b = dot(texture2D(uBase, uv - way * reach).rgb, LUMA) - l0;
    strength = max(strength, max(min(a, b), min(-a, -b)));
  }
  return smoothstep(0.16, 0.34, strength);
}
`;

export const RESTYLE_FLAT_UNIFORMS = ["uTex", "uEdges", "uGuide", "uSize", "uGap", "uReach", "uWalls", "uFlip"] as const;

/**
 * One pass of laying colour flat (run several times with wider gaps): a place takes the mean of the places `uGap` away whose
 * colour is near its own (`uReach`), and never from across a line the finder saw (`uEdges`). Wide areas become one colour
 * while eyes, lips, folds and outlines stay.
 */
export const RESTYLE_FLAT_SHADER = `${COMMON}
uniform sampler2D uTex;
uniform sampler2D uEdges;
uniform sampler2D uGuide;
uniform vec2 uSize;
uniform float uGap;
uniform float uReach;
uniform float uWalls;

float wallAt(vec2 uv) {
  return uWalls * smoothstep(${WALL_EDGES[0]}, ${WALL_EDGES[1]}, texture2D(uEdges, uv).r);
}

void main(void) {
  vec3 centre = texture2D(uTex, vUV).rgb;
  // faces are laid a little flatter: the blocks of a squeezed video show there first
  float reach = uReach * (1.0 + 0.35 * texture2D(uGuide, vUV).g);
  vec3 sum = centre * 0.25;
  float total = 0.25;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      if (i == 0 && j == 0) continue;
      vec2 o = vec2(float(i), float(j)) * uGap / uSize;
      vec3 c = texture2D(uTex, vUV + o).rgb;
      vec3 d = c - centre;
      float shut = max(wallAt(vUV + o * 0.5), wallAt(vUV + o));
      float w = (i == 0 || j == 0 ? 0.125 : 0.0625) * exp(-dot(d, d) / (reach * reach)) * (1.0 - 0.96 * shut);
      sum += c * w;
      total += w;
    }
  }
  gl_FragColor = vec4(sum / total, 1.0);
}
`;

export const RESTYLE_CEL_UNIFORMS = ["uTex", "uRegion", "uGuide", "uSize", "uShade", "uTint", "uGlint", "uFlip"] as const;

/**
 * Cel shading: where a place is darker than its surroundings (`uRegion`) it gets one hard shadow colour, where it is
 * lighter it gets a glint. Faces are shaded gently, and what is already deep in shadow is left alone.
 */
export const RESTYLE_CEL_SHADER = `${COMMON}
uniform sampler2D uTex;
uniform sampler2D uRegion;
uniform sampler2D uGuide;
uniform vec2 uSize;
uniform float uShade;
uniform vec3 uTint;
uniform float uGlint;
${GENTLE}
void main(void) {
  vec3 c = texture2D(uTex, vUV).rgb;
  vec2 e = vec2(0.75) / uSize;
  float here = dot(texture2D(uTex, vUV + e).rgb + texture2D(uTex, vUV - e).rgb
    + texture2D(uTex, vUV + vec2(e.x, -e.y)).rgb + texture2D(uTex, vUV + vec2(-e.x, e.y)).rgb, LUMA) * 0.25;
  float around = dot(texture2D(uRegion, vUV).rgb, LUMA);
  vec3 seen = texture2D(uGuide, vUV).rgb;
  // far darker than around is another surface, a head against the sky say, and that is no shadow
  float lower = around - here;
  float shadow = smoothstep(0.022, 0.08, lower) * (1.0 - smoothstep(0.16, 0.3, lower)) * uShade * (1.0 - 0.55 * seen.g) * smoothstep(0.07, 0.25, here) * (0.6 + 0.4 * seen.r);
  // a painter shades skin warm, whatever colour the other shadows are
  float shade = dot(uTint, LUMA);
  c *= mix(vec3(1.0), mix(uTint, vec3(1.1, 0.93, 0.86) * shade, max(seen.g, gentleColour(c) * seen.r)), shadow);
  float glint = smoothstep(0.035, 0.095, here - around) * uGlint;
  gl_FragColor = vec4(1.0 - (1.0 - c) * (1.0 - glint), 1.0);
}
`;

export const RESTYLE_ABS_UNIFORMS = ["uTex", "uSmall", "uBase", "uBroad", "uSize", "uSmallSize", "uPunch", "uScale", "uMode", "uKeep", "uFlip"] as const;

/**
 * The smoothed paint brought back to full size along the sharp picture's edges, with a little more local contrast. The
 * see-through channel marks thin bright strokes, from which the burned-in captions are found.
 */
export const RESTYLE_ABS_SHADER = `${COMMON}
uniform sampler2D uTex;
uniform sampler2D uSmall;
uniform sampler2D uBase;
uniform sampler2D uBroad;
uniform vec2 uSize;
uniform vec2 uSmallSize;
uniform float uPunch;
uniform float uScale;
uniform float uMode;
uniform float uKeep;
${GENTLE}
${FINE}
${WHITE}
void main(void) {
  vec3 sharp = texture2D(uBase, vUV).rgb;
  vec3 paint = sharp;
  if (uMode > 0.5) {
    vec2 q = vUV * uSmallSize - 0.5;
    vec2 near = floor(q + 0.5);
    vec3 sum = vec3(0.0);
    float total = 0.0;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 at = near + vec2(float(i), float(j));
        vec2 d = at - q;
        vec2 uv = (at + 0.5) / uSmallSize;
        vec3 seen = texture2D(uSmall, uv).rgb - sharp;
        float w = exp(-dot(d, d) / 1.2) * exp(-dot(seen, seen) / 0.045) + 1e-5;
        sum += texture2D(uTex, uv).rgb * w;
        total += w;
      }
    }
    paint = sum / total;
    float more = clamp((dot(paint, LUMA) - dot(texture2D(uBroad, vUV).rgb, LUMA)) * uPunch * mix(1.0, 0.3, gentleColour(paint)), -0.12, 0.12);
    paint = clamp(paint + more, 0.0, 1.0);
    // fine strokes (small print, stripes, lashes): the smoothing is taken back there
    paint = mix(paint, sharp, fineStroke(vUV) * uKeep);
  }
  // thin bright strokes: white, with something darker on both sides, as subtitle letters are even with a soft shadow
  float l0 = dot(sharp, LUMA);
  float white = whiteness(sharp);
  float ridge = 0.0;
  if (white > 0.0) {
    for (int r = 0; r < 2; r++) {
      vec2 reach = vec2(max(1.0, (r == 0 ? 2.0 : 4.0) * uScale)) / uSize;
      for (int k = 0; k < 4; k++) {
        vec2 way = k == 0 ? vec2(1.0, 0.0) : k == 1 ? vec2(0.0, 1.0) : k == 2 ? vec2(0.7, 0.7) : vec2(0.7, -0.7);
        float a = l0 - dot(texture2D(uBase, vUV + way * reach).rgb, LUMA);
        float b = l0 - dot(texture2D(uBase, vUV - way * reach).rgb, LUMA);
        ridge = max(ridge, min(a, b));
      }
    }
  }
  gl_FragColor = vec4(paint, white * smoothstep(0.05, 0.15, ridge));
}
`;

export const RESTYLE_DOG_UNIFORMS = ["uTex", "uBase", "uTensor", "uSize", "uSigma", "uFlip"] as const;

/** The difference of two blurs taken across the edge only, relative to the light there; kept with 16 bits. */
export const RESTYLE_DOG_SHADER = `${COMMON}
uniform sampler2D uTex;
uniform sampler2D uBase;
uniform vec2 uSize;
uniform float uSigma;
${FLOW}
float lightAt(vec2 uv) {
  return dot(mix(texture2D(uTex, uv).rgb, texture2D(uBase, uv).rgb, 0.3), LUMA);
}

void main(void) {
  vec4 flow = flowAt(vUV);
  vec2 across = flow.xy / uSize;
  float wide = uSigma * 1.6;
  float reach = min(ceil(2.0 * wide), 6.0);
  float centre = lightAt(vUV);
  float a = centre;
  float b = centre;
  float na = 1.0;
  float nb = 1.0;
  for (int i = 1; i <= 6; i++) {
    if (float(i) > reach + 0.5) break;
    float both = lightAt(vUV + across * float(i)) + lightAt(vUV - across * float(i));
    float wa = exp(-float(i * i) / (2.0 * uSigma * uSigma));
    float wb = exp(-float(i * i) / (2.0 * wide * wide));
    a += both * wa;
    b += both * wb;
    na += 2.0 * wa;
    nb += 2.0 * wb;
  }
  float d = (a / na - 0.985 * (b / nb)) / (b / nb + 0.35);
  float x = clamp(d * 2.0 + 0.5, 0.0, 0.99999) * 255.0;
  gl_FragColor = vec4(floor(x) / 255.0, fract(x), 0.0, 1.0);
}
`;

export const RESTYLE_LINES_UNIFORMS = ["uTex", "uTensor", "uCaption", "uLearned", "uLearnedOn", "uSize", "uStep", "uEdge", "uStroke", "uBrush", "uScale", "uSeed", "uFlip"] as const;

/**
 * Red: the lines. Where the line finder ran (`uLearnedOn`, see line-model.ts) they are its lines; otherwise they are worked
 * out from the light and gathered along the flow so that they run on instead of breaking into dots. Green and blue: pencil
 * strokes (noise smeared along the flow where there is one, at a set slant where the picture is flat). The see-through
 * channel: patches of lettering, where many thin bright strokes turn on and off along more than one row.
 */
export const RESTYLE_LINES_SHADER = `${COMMON}
uniform sampler2D uTex;
uniform sampler2D uCaption;
uniform sampler2D uLearned;
uniform float uLearnedOn;
uniform vec2 uSize;
uniform float uStep;
uniform vec4 uEdge;
uniform float uStroke;
uniform float uBrush;
uniform float uScale;
uniform vec2 uSeed;
${FLOW}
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

float edgeAt(vec2 uv) {
  vec4 p = texture2D(uTex, uv);
  return (p.r + p.g / 255.0 - 0.5) * 0.5;
}

// one slanted stroke direction: the flow's where it is strong and ordered, else the set angle
float stroke(vec2 px, vec4 flow, float order, float fixedAngle) {
  // a painter's dabs turn about as they cover a wide flat place; a pencil's shading keeps its slant
  float broad = step(1.5, uBrush);
  fixedAngle += broad * vnoise(px / (70.0 * uScale) + uSeed) * 1.6;
  float follow = smoothstep(0.14, 0.3, flow.z) * smoothstep(0.35, 0.75, order);
  float along = atan(flow.x, -flow.y);
  vec2 v = follow * vec2(cos(2.0 * along), sin(2.0 * along)) + (1.0 - follow) * vec2(cos(2.0 * fixedAngle), sin(2.0 * fixedAngle));
  float angle = 0.5 * atan(v.y, v.x);
  float gap = max(1.0, 0.9 * uScale) * mix(1.0, 0.5 * uBrush, broad);
  float cell = max(1.2, 0.9 * uScale) * uBrush;
  vec2 dir = vec2(cos(angle), sin(angle)) * gap;
  float sum = 0.0;
  for (int i = -8; i <= 8; i++) sum += vnoise((px + dir * float(i)) / cell + uSeed);
  return clamp(0.5 + sum / 17.0 * 1.8, 0.0, 1.0);
}

void main(void) {
  vec4 flow = flowAt(vUV);
  vec2 along = vec2(-flow.y, flow.x);
  float acc = edgeAt(vUV);
  float den = 1.0;
  for (int side = 0; side < 2; side++) {
    vec2 dir = side == 0 ? along : -along;
    vec2 at = vUV;
    for (int i = 1; i <= 6; i++) {
      at += dir * uStep / uSize;
      float w = exp(-float(i * i) / 18.0);
      acc += edgeAt(at) * w;
      den += w;
      vec4 f = flowAt(at);
      vec2 next = vec2(-f.y, f.x);
      dir = dot(next, dir) < 0.0 ? -next : next;
    }
  }
  // busy cloth and leaves have no one direction: their lines are faded, long edges keep theirs
  vec2 far = vec2(max(3.0, 6.0 * uScale)) / uSize;
  float order = (flow.w + flowAt(vUV + far).w + flowAt(vUV - far).w + flowAt(vUV + vec2(far.x, -far.y)).w + flowAt(vUV + vec2(-far.x, far.y)).w) * 0.2;
  float d = acc / den * (0.35 + 0.65 * smoothstep(0.25, 0.6, order));
  float eps = max(uEdge.y * 0.1, 0.001);
  float ink = smoothstep(0.35 * eps, 1.35 * eps, -d) * uEdge.x;
  float one = 0.5;
  float two = 0.5;
  if (uStroke > 0.5) {
    vec2 px = vUV * uSize;
    one = stroke(px, flow, order, -0.95);
    two = stroke(px, flow, order, 0.75);
  }
  float total = 0.0;
  float busy = 0.0;
  vec2 gap = vec2(max(1.0, 3.0 * uScale)) / uSize;
  for (int j = -2; j <= 2; j++) {
    float last = 0.0;
    float changes = 0.0;
    for (int i = -3; i <= 3; i++) {
      float s = texture2D(uCaption, vUV + vec2(float(i), float(j)) * gap).a;
      total += s;
      float tone = s > 0.5 ? 1.0 : s < 0.15 ? -1.0 : 0.0;
      if (tone != 0.0) {
        if (last != 0.0 && tone != last) changes += 1.0;
        last = tone;
      }
    }
    if (changes > 1.5) busy += 1.0;
  }
  float region = smoothstep(0.05, 0.12, total / 35.0) * min(1.0, busy * 0.5);
  if (uLearnedOn > 0.5) {
    // the line finder's lines take over, but none are drawn through lettering
    ink = smoothstep(${LINE_EDGES[0]}, ${LINE_EDGES[1]}, texture2D(uLearned, vUV).r) * uEdge.x * (1.0 - smoothstep(0.0, 0.3, region));
  }
  gl_FragColor = vec4(ink, one, two, region);
}
`;

export const RESTYLE_STYLE_UNIFORMS = [
  "uTex", "uLines", "uGuide", "uBase", "uBroad", "uSize", "uFlip", "uTone", "uArt", "uBands", "uSaturation", "uLineColour",
  "uHatch", "uHalftone", "uPaperColour", "uGrain", "uWobble", "uPhase", "uInk", "uScale", "uRing", "uEdge", "uLearnedOn",
  "uShade", "uOutline", "uSky", "uMask", "uSource",
] as const;

export const RESTYLE_STYLE_SHADER = `${COMMON}
uniform sampler2D uTex;
uniform sampler2D uLines;
uniform sampler2D uGuide;
uniform sampler2D uBase;
uniform sampler2D uBroad;
uniform sampler2D uSource;
uniform vec2 uSize;
uniform float uTone;
uniform float uArt;
uniform float uBands;
uniform float uSaturation;
uniform vec3 uLineColour;
uniform float uHatch;
uniform vec2 uHalftone;
uniform vec3 uPaperColour;
uniform float uGrain;
uniform vec2 uWobble;
uniform vec2 uPhase;
uniform float uInk;
uniform float uScale;
uniform float uRing;
uniform vec4 uEdge;
uniform float uLearnedOn;
uniform float uShade;
uniform float uOutline;
uniform float uSky;
uniform float uMask;
${GENTLE}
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

// steps of light: crisp where the light really changes, soft across a gentle slope so that no rings appear
float softStep(float lum, float count, float slope, float soft) {
  float x = lum * count;
  float half_ = 0.5 - (0.5 - soft) * smoothstep(0.004, 0.015, slope);
  float lift = 0.5 / count;
  return lift + (1.0 - lift) * (floor(x) + smoothstep(0.5 - half_, 0.5 + half_, fract(x))) / count;
}

// brings a colour to another light; in shadows its colour is not stretched with it, so faint noise stays faint
vec3 relight(vec3 rgb, float lum, float target) {
  float k = min(target / max(lum, 0.02), 3.0);
  return vec3(lum * k) + (rgb - vec3(lum)) * mix(min(k, 1.0), k, smoothstep(0.06, 0.4, lum));
}

// more colour for what already has colour; greys, whites and blacks stay as they are
float vivid(vec3 rgb, float amount) {
  return mix(1.0, amount, smoothstep(0.03, 0.2, max(rgb.r, max(rgb.g, rgb.b)) - min(rgb.r, min(rgb.g, rgb.b))));
}

float lumAt(vec2 uv) {
  return dot(texture2D(uTex, uv).rgb, LUMA);
}

float baseAt(vec2 uv) {
  return dot(texture2D(uBase, uv).rgb, LUMA);
}

float inkAt(vec2 uv) {
  return texture2D(uLines, uv).r;
}

// how much a place is on the edge of a figure, looking so many pixels either side in the person mask
float rimAt(vec2 uv, float reach) {
  vec2 r = vec2(max(1.0, reach)) / uSize;
  vec2 slope = vec2(texture2D(uGuide, uv + vec2(r.x, 0.0)).r - texture2D(uGuide, uv - vec2(r.x, 0.0)).r,
    texture2D(uGuide, uv + vec2(0.0, r.y)).r - texture2D(uGuide, uv - vec2(0.0, r.y)).r);
  return smoothstep(0.25, 0.75, length(slope));
}

${FINE}
${WHITE}
// how white a place is, by the softer measure used inside lettering: squeezed video leaves thin letters greyish. Read
// from the frame as it was filmed (uSource): the tone and haze corrections darken a thin greyish stroke
float softWhite(vec2 uv) {
  vec3 c = texture2D(uSource, uv).rgb;
  return smoothstep(0.62, 0.8, dot(c, LUMA)) * (1.0 - smoothstep(0.16, 0.26, max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b))));
}

// a burned-in caption: inside a patch of lettering, x is a letter, y the dark ring around the letters, z the patch
vec3 captionAt(vec2 uv) {
  vec2 wide = vec2(max(1.0, 3.0 * uScale)) / uSize;
  float region = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) region = max(region, texture2D(uLines, uv + vec2(float(i), float(j)) * wide).a);
  }
  region = smoothstep(0.0, 0.6, region);
  if (region <= 0.0) return vec3(0.0);
  vec2 near = vec2(max(1.0, 1.6 * uScale)) / uSize;
  float stroke = 0.0;
  // white places look twice as far too, or a thin letter the detector missed part of loses that part to the painting
  float pale = softWhite(uv);
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 way = vec2(float(i), float(j)) * near;
      stroke = max(stroke, max(texture2D(uTex, uv + way).a, texture2D(uTex, uv + way * 2.0).a * pale));
    }
  }
  stroke = region * smoothstep(0.1, 0.6, stroke);
  if (stroke <= 0.0) return vec3(0.0, 0.0, region);
  // the dark ring follows the shapes of the letters: places with white beside them get it, and so does whatever was
  // already dark there, as the outline of outlined lettering is
  vec2 beside = vec2(max(1.0, 1.2 * uScale)) / uSize;
  float white = pale;
  float letters = white;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) letters = max(letters, softWhite(uv + vec2(float(i), float(j)) * beside));
  }
  letters = max(letters, 1.0 - smoothstep(0.2, 0.45, dot(texture2D(uSource, uv).rgb, LUMA)));
  return vec3(stroke * white, stroke * (1.0 - white) * letters, region);
}

float dots(vec2 px, float spacing, float amount) {
  vec2 r = vec2(0.9659 * px.x + 0.2588 * px.y, -0.2588 * px.x + 0.9659 * px.y) / spacing;
  return clamp((sqrt(amount) * 0.62 - length(fract(r) - 0.5)) * 8.0, 0.0, 1.0);
}

void main(void) {
  vec2 px = vUV * uSize;
  vec2 uv = vUV;
  if (uWobble.x > 0.0) {
    vec2 q = px / max(uWobble.y, 1.0) + uPhase;
    uv += vec2(vnoise(q), vnoise(q + vec2(31.7, 17.3))) * uWobble.x / uSize;
  }
  float block = max(2.0, floor(uSize.y / 130.0 + 0.5));
  if (uArt > 4.5 && uArt < 5.5) {
    // pixel art: everything is read at the middle of its block
    px = (floor(px / block) + 0.5) * block;
    uv = px / uSize;
  } else if (uArt > 1.5 && uArt < 2.5) {
    // watercolour: the colours bleed a little past their edges
    vec2 q = px / (9.0 * uScale);
    uv += vec2(vnoise(q), vnoise(q + vec2(13.1, 7.7))) * 2.5 * uScale / uSize;
  } else if (uArt > 2.5 && uArt < 3.5) {
    // oil: short brush strokes
    vec2 q = px / (6.0 * uScale);
    uv += vec2(vnoise(q), vnoise(q + vec2(41.3, 2.9))) * 3.0 * uScale / uSize;
  }

  vec4 paint = texture2D(uTex, uv);
  vec3 rgb = paint.rgb;
  float lum = dot(rgb, LUMA);
  vec3 seen = texture2D(uGuide, uv).rgb;
  float person = seen.r;
  float face = seen.g;
  float back = 1.0 - person;
  float gentle = max(gentleColour(rgb), face);
  vec4 marks = texture2D(uLines, uv);

  // the lines, a touch thicker for the bold looks (the line finder's are already a full pen wide)
  float rim = uOutline > 0.0 ? rimAt(uv, 3.0 * uScale) : 0.0;
  // away from a figure's outline a painted look is inked finer, so faint flecks of skin and ground are left off; inside a
  // figure the ink is also a shade lighter than the outline
  float inner = uOutline > 0.0 && uTone < 0.5 ? uMask * (1.0 - rim) : 0.0;
  vec2 t = vec2(mix(uEdge.w * 0.55, max(0.0, uEdge.w - 2.2) * 0.6, uLearnedOn)) * (1.0 - inner * person) / uSize;
  float line = max(marks.r, max(max(inkAt(uv + vec2(t.x, 0.0)), inkAt(uv - vec2(t.x, 0.0))), max(inkAt(uv + vec2(0.0, t.y)), inkAt(uv - vec2(0.0, t.y)))));
  // drawn lines would close up small print and other fine strokes, which already carry their own dark, so they are held back
  // the line finder's lines are kept on fine strokes: eyes, nostrils and lips are fine strokes
  line = mix(line, marks.r * 0.3, fineStroke(uv) * (1.0 - uLearnedOn));
  // behind people only clear edges are drawn, so the soft shapes of sky and far walls stay open
  if (uLearnedOn > 0.5 && line > 0.0 && back > 0.0) {
    vec2 r = vec2(max(1.0, 1.5 * uScale)) / uSize;
    float m = baseAt(uv);
    float a = baseAt(uv + vec2(r.x, 0.0));
    float b = baseAt(uv - vec2(r.x, 0.0));
    float c = baseAt(uv + vec2(0.0, r.y));
    float d = baseAt(uv - vec2(0.0, r.y));
    float contrast = max(m, max(max(a, b), max(c, d))) - min(m, min(min(a, b), min(c, d)));
    line *= 1.0 - back * (1.0 - smoothstep(0.09, 0.2, contrast));
    // and the soft edges of clouds, pale on both sides, are barely drawn at all
    line *= 1.0 - 0.85 * back * smoothstep(0.5, 0.72, min(m, min(min(a, b), min(c, d)))) * (1.0 - smoothstep(0.35, 0.75, vUV.y));
  }
  line = mix(line, smoothstep(0.35, 0.95, line) * mix(1.0, 0.82, person), inner);
  // the outside of a figure is drawn with a heavier pen than what is inside it
  if (uOutline > 0.0) {
    if (rim > 0.0) {
      vec2 w = vec2(max(1.0, 2.4 * uScale)) / uSize;
      float wide = max(max(inkAt(uv + vec2(w.x, 0.0)), inkAt(uv - vec2(w.x, 0.0))), max(inkAt(uv + vec2(0.0, w.y)), inkAt(uv - vec2(0.0, w.y))));
      wide = max(wide, max(max(inkAt(uv + w * 0.7), inkAt(uv - w * 0.7)), max(inkAt(uv + vec2(w.x, -w.y) * 0.7), inkAt(uv + vec2(-w.x, w.y) * 0.7))));
      line = max(line, wide * rim * uOutline);
    }
  }
  // where a cel was shaded, the figure already has its tones: stepping it again only blotches skin
  float cel = uShade > 0.0 ? person * uMask : 0.0;
  // and its shadows have their colour: the overall cool cast over dark places is then mostly left out
  float cast_ = uShade > 0.0 ? 0.35 : 1.0;

  float paperLum = max(dot(uPaperColour, LUMA), 0.05);
  vec3 outc = rgb;
  float stroke = line;

  if (uTone < 0.5) {
    // the light around the pixel and how fast it changes, for steps of light without rings
    vec2 e = vec2(1.5) / uSize;
    float east = lumAt(uv + vec2(e.x, 0.0));
    float west = lumAt(uv - vec2(e.x, 0.0));
    float south = lumAt(uv + vec2(0.0, e.y));
    float north = lumAt(uv - vec2(0.0, e.y));
    float broad = (east + west + south + north) * 0.25;
    float slope = length(vec2(east - west, south - north)) / 3.0;
    if (uArt < 0.5) {
      // cartoon, 2D and comic: flat cels of light, gentler on skin
      if (uBands > 0.5) {
        float soft = uHalftone.x > 0.0 || uBands < 4.5 ? 0.06 : 0.12;
        float target = lum + clamp(softStep(broad, uBands, slope, soft) - broad, -0.14, 0.14) * (1.0 - 0.75 * cel);
        rgb = mix(clamp(relight(rgb, lum, target), 0.0, 1.0), rgb, gentle * 0.2);
        lum = dot(rgb, LUMA);
      }
      // white cloth and pale walls are not made more colourful, or the faint tint of the sky light shows on them
      rgb = clamp(mix(vec3(lum), rgb, vivid(rgb, uSaturation - 0.4 * gentle - 0.2 * face - 0.25 * smoothstep(0.55, 0.85, lum))), 0.0, 1.0);
      rgb = pow(rgb, vec3(0.92));
      // a painter's shadows lean cool and lights lean warm; skin of every shade keeps its own colour in the dark
      rgb = mix(rgb, rgb * vec3(0.86, 0.82, 1.08) + vec3(0.0, 0.0, 0.05), (1.0 - smoothstep(0.2, 0.55, lum)) * 0.7 * cast_ * (1.0 - max(gentle, cel)));
      rgb = clamp(rgb + vec3(0.05, 0.025, -0.02) * smoothstep(0.55, 0.85, lum), 0.0, 1.0);
      rgb = mix(rgb, mix(rgb, vec3(dot(rgb, LUMA)), 0.15) * 0.9 + 0.1, back * 0.5);
      if (uHalftone.x > 0.0) {
        // comic print: solid blacks in the deepest places, and the off-white of newsprint
        rgb *= 1.0 - 0.6 * (1.0 - smoothstep(0.1, 0.24, lum)) * (1.0 - max(face, gentle));
        rgb *= vec3(1.0, 0.975, 0.92);
        rgb = clamp((rgb - 0.5) * 1.12 + 0.52, 0.0, 1.0);
        rgb = mix(rgb, rgb * 0.4, dots(px, uHalftone.y, clamp((0.55 - lum) / 0.55, 0.0, 1.0) * (1.0 - 0.6 * gentle)) * uHalftone.x);
      }
      outc = rgb;
    } else if (uArt < 1.5) {
      // anime: a few clean tones, bright and airy, coloured lines
      float target = lum + clamp(softStep(broad, 4.0, slope, 0.08) - broad, -0.14, 0.14) * (1.0 - 0.6 * gentle) * (1.0 - 0.75 * cel);
      rgb = mix(clamp(relight(rgb, lum, target), 0.0, 1.0), rgb, gentle * 0.3);
      lum = dot(rgb, LUMA);
      rgb = clamp(mix(vec3(lum), rgb, vivid(rgb, uSaturation - 0.35 * gentle)), 0.0, 1.0);
      // bright and airy, but skin is not to be lightened
      rgb = mix(pow(1.0 - (1.0 - rgb) * 0.93, vec3(0.9)), rgb, gentle * 0.7);
      // the anime colour script: violet shadows, warm lights
      rgb = mix(rgb, rgb * vec3(0.8, 0.74, 1.12) + vec3(0.03, 0.0, 0.09), (1.0 - smoothstep(0.22, 0.62, lum)) * 0.85 * mix(cast_, 1.0, 0.3) * (1.0 - max(gentle, cel)));
      rgb = clamp(rgb + vec3(0.07, 0.035, -0.02) * smoothstep(0.55, 0.85, lum), 0.0, 1.0);
      float glow = clamp((dot(texture2D(uBroad, uv).rgb, LUMA) - 0.68) * 0.9, 0.0, 0.25);
      rgb = 1.0 - (1.0 - rgb) * (1.0 - glow);
      outc = mix(rgb, rgb * 0.85 + vec3(0.86, 0.93, 1.0) * 0.15, back);
      stroke = line * 0.95;
    } else if (uArt < 2.5) {
      // watercolour: thin washes on paper, darker where a wash ends
      float target = lum + clamp(softStep(broad, uBands, slope, 0.3) - broad, -0.14, 0.14);
      rgb = clamp(relight(rgb, lum, target), 0.0, 1.0);
      rgb = clamp(mix(vec3(target), rgb, vivid(rgb, uSaturation)), 0.0, 1.0);
      rgb = 1.0 - (1.0 - rgb) * 0.82;
      // the lights are left as bare paper
      rgb = mix(rgb, vec3(1.0), smoothstep(0.7, 0.95, lum) * 0.5 * (1.0 - face));
      float grainy = vnoise(px / (2.5 * uScale)) * 0.035 + vnoise(px / (23.0 * uScale)) * 0.055;
      rgb = clamp(rgb + grainy * (1.1 - target), 0.0, 1.0);
      rgb *= 1.0 - 0.3 * smoothstep(0.015, 0.09, slope);
      outc = min(mix(rgb, vec3(1.0), back * 0.2) * uPaperColour * 1.04, vec3(1.0));
      stroke = line * 0.5;
    } else if (uArt < 3.5) {
      // oil: brushed colour with raised ridges and the weave of a canvas
      vec2 ridge = vec2(1.5 * uScale) / uSize;
      float relief = lumAt(uv - ridge) - lumAt(uv + ridge);
      rgb = clamp(mix(vec3(lum), rgb, uSaturation), 0.0, 1.0);
      // brush strokes: streaks of thicker and thinner paint along the shapes, whose ridges catch the light
      float body = texture2D(uLines, vUV).g - 0.5;
      float lit = texture2D(uLines, vUV - ridge).g - texture2D(uLines, vUV + ridge).g;
      // lighter on faces, and on a pale sky where heavy strokes would look like corrugated sheet
      float soft = (1.0 - 0.6 * face) * (1.0 - 0.65 * smoothstep(0.72, 0.95, lum));
      rgb = (rgb - 0.5) * 1.12 + 0.5 + clamp(relief * 0.45, -0.05, 0.05) + (body * 0.075 + clamp(lit * 0.35, -0.055, 0.055)) * soft;
      rgb += sin(px.x * 2.1 / uScale) * sin(px.y * 2.1 / uScale) * 0.025;
      outc = clamp(rgb, 0.0, 1.0);
      stroke = 0.0;
    } else if (uArt < 4.5) {
      // pop art: a few loud inks by how light it is, another set behind people, and big printed dots
      float target = softStep(broad, uBands, slope, 0.06);
      vec3 front = target > 0.74 ? vec3(1.0, 0.92, 0.35) : target > 0.5 ? vec3(1.0, 0.5, 0.15) : target > 0.3 ? vec3(0.86, 0.16, 0.44) : vec3(0.12, 0.09, 0.36);
      vec3 behind = target > 0.74 ? vec3(1.0, 0.84, 0.14) : target > 0.5 ? vec3(0.25, 0.8, 0.85) : target > 0.3 ? vec3(0.15, 0.35, 0.8) : vec3(0.1, 0.08, 0.3);
      vec3 own = clamp(relight(rgb, lum, target), 0.0, 1.0);
      own = clamp(mix(vec3(target), own, vivid(own, uSaturation)), 0.0, 1.0);
      rgb = mix(mix(front, behind, smoothstep(0.35, 0.65, back)), own, 0.45);
      if (uHalftone.x > 0.0) rgb = mix(rgb, rgb * 0.45, dots(px, uHalftone.y * 1.4, clamp((0.75 - target) / 0.75, 0.0, 1.0) * (1.0 - 0.5 * gentle)) * uHalftone.x);
      outc = rgb;
    } else if (uArt < 5.5) {
      // pixel art: few levels for each colour, a little ordered dither, outlines one block wide
      vec2 cell = mod(floor(px / block), 2.0);
      float dither = cell.y < 0.5 ? (cell.x < 0.5 ? -0.375 : 0.125) : (cell.x < 0.5 ? 0.375 : -0.125);
      float steps = max(uBands - 1.0, 1.0);
      // the light and the colour are stepped apart: stepping red, green and blue on their own turns a grey wall into rainbow bands
      // the dither is kept to people: on a plain wall it only looks like dirt
      float light = floor(lum * steps + 0.5 + dither * (uRing > 0.5 ? 0.22 * person : 0.15)) / steps;
      vec3 tint = floor((rgb - vec3(lum)) * vivid(rgb, uSaturation) * 8.0 + 0.5) / 8.0;
      outc = clamp(vec3(light) + tint, 0.0, 1.0);
      vec2 third = vec2(block * 0.33) / uSize;
      float crossed = max(max(inkAt(uv + third), inkAt(uv - third)), max(inkAt(uv + vec2(third.x, -third.y)), inkAt(uv + vec2(-third.x, third.y))));
      stroke = step(0.5, max(line, crossed)) * 0.75;
    } else {
      float top = max(rgb.r, max(rgb.g, rgb.b));
      float bottom = min(rgb.r, min(rgb.g, rgb.b));
      vec3 glowing = (top - bottom) > 0.08 ? (rgb - bottom) / (top - bottom) : mix(vec3(0.1, 0.9, 1.0), vec3(1.0, 0.25, 0.8), vUV.x);
      glowing = mix(glowing, vec3(1.0), 0.12);
      if (uArt < 6.5) {
        // neon: glowing tubes along the lines, the picture only just showing in the dark
        float halo = 0.0;
        // a spiral of places, so that the glow never repeats the line as a second ring
        for (int i = 0; i < 12; i++) {
          float turn = float(i) * 2.3999632;
          float far = sqrt((float(i) + 0.5) / 12.0) * 9.0 * uScale;
          halo += inkAt(uv + vec2(cos(turn), sin(turn)) * far / uSize);
        }
        halo = clamp(halo * 0.22, 0.0, 1.0);
        outc = clamp(uPaperColour + rgb * (0.22 + 0.3 * person) + glowing * halo * 0.8, 0.0, 1.0);
        outc = mix(outc, mix(glowing, uLineColour, 0.55), line);
      } else {
        // chalk: pale lines and light shading on a blackboard, broken by the grain of the board
        float shading = uHatch > 0.0 ? 0.3 + 0.6 * smoothstep(0.4, 0.62, marks.g) * uHatch : 0.5;
        // the figures are filled in solidly enough to be read as people, darker skin included
        float fill = smoothstep(0.12, 0.92, sqrt(lum)) * mix(shading, 0.85, face) * (0.3 + 0.7 * person) + 0.1 * person;
        float amount = max(fill, line * 0.95);
        amount *= 0.62 + 0.38 * clamp(vnoise(px / (1.3 * uScale)) + 0.6, 0.0, 1.0);
        outc = mix(uPaperColour + vnoise(px / (60.0 * uScale)) * 0.025, mix(uLineColour, glowing, 0.35), clamp(amount, 0.0, 1.0));
      }
      stroke = 0.0;
    }
    // faded, open background (a white sky, a bare bright wall) is filled with the colour of a sky, keeping its shapes
    if (uSky > 0.0) {
      float chroma = max(paint.r, max(paint.g, paint.b)) - min(paint.r, min(paint.g, paint.b));
      float open = back * smoothstep(0.62, 0.84, dot(paint.rgb, LUMA)) * (1.0 - smoothstep(0.1, 0.24, chroma)) * (1.0 - smoothstep(0.35, 0.75, vUV.y));
      vec3 sky = mix(vec3(0.6, 0.8, 1.0), vec3(0.92, 0.96, 1.0), smoothstep(0.0, 0.6, vUV.y));
      outc = mix(outc, min(outc * sky * 1.05, vec3(1.0)), open * uSky);
    }
    // neon: the figures stand in their own glow
    if (uOutline > 0.0 && uArt > 5.5 && uArt < 6.5) {
      float glowRim = rimAt(uv, 9.0 * uScale);
      outc = 1.0 - (1.0 - outc) * (1.0 - mix(vec3(0.1, 0.8, 1.0), vec3(1.0, 0.2, 0.75), vUV.y) * glowRim * 0.6 * uOutline);
    }
  } else if (uTone < 1.5) {
    // graphite: the fine grain of the picture, strokes that follow its shapes, and the lines
    vec2 e = vec2(max(1.0, 3.0 * uScale)) / uSize;
    float around = (baseAt(uv + e) + baseAt(uv - e) + baseAt(uv + vec2(e.x, -e.y)) + baseAt(uv + vec2(-e.x, e.y))) * 0.25;
    float fine = clamp((around - baseAt(uv)) * 3.0, 0.0, 1.0);
    float tone = pow(clamp((0.9 - lum / paperLum) / 0.9, 0.0, 1.0), 1.2) * (1.0 - 0.15 * face);
    float graphite = tone * 0.85;
    if (uHatch > 0.0) {
      graphite = tone * clamp(0.62 + 1.3 * (marks.g - 0.5), 0.0, 1.4) + smoothstep(0.5, 0.8, tone) * clamp((marks.b - 0.45) * 1.1, 0.0, 1.0) * 0.45;
    }
    graphite = max(graphite, fine * 0.5);
    outc = mix(uPaperColour, uLineColour, clamp(graphite, 0.0, 1.0) * 0.93);
  } else if (uTone < 2.5) {
    // ink: solid black in the deepest dark, pen strokes in the half-dark (fewer on skin), bare paper in the light
    float rel = clamp(lum / paperLum, 0.0, 1.0);
    float shade = 1.0 - smoothstep(uInk - 0.04, uInk + 0.04, rel);
    if (uHatch > 0.0) {
      float solid = 1.0 - smoothstep(uInk * 0.4 - 0.02, uInk * 0.4 + 0.02, rel);
      float dense = clamp((uInk + 0.06 - rel) / 0.36, 0.0, 1.0) * (1.0 - 0.4 * gentle);
      float pen = smoothstep(-0.04, 0.04, dense - marks.g) * smoothstep(0.0, 0.08, dense);
      shade = max(solid, pen * uHatch);
    }
    outc = mix(uPaperColour, uLineColour, shade);
  } else {
    outc = uPaperColour;
  }

  // no drawn lines through or around lettering: they would outline the letters a second time
  vec3 caption = captionAt(vUV);
  outc = mix(outc, uLineColour, clamp(stroke, 0.0, 1.0) * (1.0 - caption.z));
  if (uGrain > 0.0) {
    float grain = (hash21(floor(px / 1.5)) - 0.5) * uGrain * 0.14;
    outc = clamp(outc + grain, 0.0, 1.0);
  }
  // burned-in captions stay readable; they are white, so no tint of the picture comes with them
  // on bare paper white letters need a firmer edge
  outc = mix(outc, vec3(0.1), caption.y * mix(0.7, 0.95, step(0.5, uTone)));
  outc = mix(outc, vec3(min(1.0, dot(texture2D(uSource, vUV).rgb, LUMA) * 1.1)), caption.x);
  gl_FragColor = vec4(clamp(outc, 0.0, 1.0), 1.0);
}
`;
