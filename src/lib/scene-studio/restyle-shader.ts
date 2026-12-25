/**
 * The GPU side of the restyle (restyle-plan.ts says what the numbers mean). Small programs, all GLSL ES 1.00 so they run on
 * WebGL 1 and 2 alike:
 *   - a vertex shader that covers the picture with one triangle;
 *   - `RESTYLE_PREP_SHADER`: the tone correction;
 *   - `RESTYLE_BLUR_SHADER`: the edge-keeping smoothing, one direction at a time (`RESTYLE_SMOOTH_SHADER`, a Kuwahara
 *     filter, takes its place for oil paint);
 *   - `RESTYLE_DOG_H_SHADER` and `RESTYLE_DOG_V_SHADER`: the lines, from the difference of two blurs;
 *   - `RESTYLE_STYLE_SHADER`: the look itself.
 *
 * `uFlip` says which way up a pass reads: every pass but the last reads and writes textures with the picture's first row at
 * the start; the last writes the canvas, whose first row is the bottom.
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

export const RESTYLE_BLUR_UNIFORMS = ["uTex", "uStep", "uRadius", "uRange", "uFlip"] as const;

/** Edge-keeping (bilateral) smoothing along one direction: a neighbour counts less the further and the more different it is. */
export const RESTYLE_BLUR_SHADER = `
precision highp float;
varying vec2 vUV;
uniform sampler2D uTex;
uniform vec2 uStep;
uniform float uRadius;
uniform float uRange;

void main(void) {
  vec3 centre = texture2D(uTex, vUV).rgb;
  vec3 sum = centre;
  float total = 1.0;
  float spread = max(uRadius, 1.0);
  for (int i = 1; i <= 6; i++) {
    if (float(i) > uRadius * 2.0 + 0.5) break;
    float near = exp(-float(i * i) / (2.0 * spread * spread));
    vec3 a = texture2D(uTex, vUV + uStep * float(i)).rgb;
    vec3 b = texture2D(uTex, vUV - uStep * float(i)).rgb;
    float wa = near * exp(-dot(a - centre, a - centre) / (2.0 * uRange * uRange));
    float wb = near * exp(-dot(b - centre, b - centre) / (2.0 * uRange * uRange));
    sum += a * wa + b * wb;
    total += wa + wb;
  }
  gl_FragColor = vec4(sum / total, 1.0);
}
`;

export const RESTYLE_DOG_H_UNIFORMS = ["uTex", "uSmooth", "uStep", "uSigma", "uFlip"] as const;

/** First half of the two blurs, kept with 16 bits each (red-green and blue-alpha), because the lines live in small differences. */
export const RESTYLE_DOG_H_SHADER = `
precision highp float;
varying vec2 vUV;
uniform sampler2D uTex;
uniform sampler2D uSmooth;
uniform vec2 uStep;
uniform float uSigma;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

float lumAt(vec2 uv) {
  return dot(mix(texture2D(uTex, uv).rgb, texture2D(uSmooth, uv).rgb, 0.65), LUMA);
}

vec2 pack(float v) {
  float x = clamp(v, 0.0, 0.99999) * 255.0;
  return vec2(floor(x) / 255.0, fract(x));
}

void main(void) {
  float wide = uSigma * 1.6;
  float reach = min(ceil(2.0 * wide), 8.0);
  float centre = lumAt(vUV);
  float a = centre;
  float b = centre;
  float na = 1.0;
  float nb = 1.0;
  for (int i = 1; i <= 8; i++) {
    if (float(i) > reach + 0.5) break;
    float both = lumAt(vUV + uStep * float(i)) + lumAt(vUV - uStep * float(i));
    float wa = exp(-float(i * i) / (2.0 * uSigma * uSigma));
    float wb = exp(-float(i * i) / (2.0 * wide * wide));
    a += both * wa;
    b += both * wb;
    na += 2.0 * wa;
    nb += 2.0 * wb;
  }
  gl_FragColor = vec4(pack(a / na), pack(b / nb));
}
`;

export const RESTYLE_DOG_V_UNIFORMS = ["uTex", "uStep", "uSigma", "uEdge", "uFlip"] as const;

/** Second half of the two blurs and the line itself: ink where the finer blur is darker than the wider one. */
export const RESTYLE_DOG_V_SHADER = `
precision highp float;
varying vec2 vUV;
uniform sampler2D uTex;
uniform vec2 uStep;
uniform float uSigma;
uniform vec4 uEdge;

vec2 pair(vec2 uv) {
  vec4 p = texture2D(uTex, uv);
  return vec2(p.r + p.g / 255.0, p.b + p.a / 255.0);
}

void main(void) {
  float wide = uSigma * 1.6;
  float reach = min(ceil(2.0 * wide), 8.0);
  vec2 centre = pair(vUV);
  float a = centre.x;
  float b = centre.y;
  float na = 1.0;
  float nb = 1.0;
  for (int i = 1; i <= 8; i++) {
    if (float(i) > reach + 0.5) break;
    vec2 both = pair(vUV + uStep * float(i)) + pair(vUV - uStep * float(i));
    float wa = exp(-float(i * i) / (2.0 * uSigma * uSigma));
    float wb = exp(-float(i * i) / (2.0 * wide * wide));
    a += both.x * wa;
    b += both.y * wb;
    na += 2.0 * wa;
    nb += 2.0 * wb;
  }
  float d = a / na - 0.985 * (b / nb);
  float ink = smoothstep(uEdge.y * 0.08, uEdge.z * 0.08, -d) * uEdge.x;
  gl_FragColor = vec4(ink, ink, ink, 1.0);
}
`;

export const RESTYLE_STYLE_UNIFORMS = [
  "uTex", "uLines", "uGuide", "uBase", "uSize", "uFlip", "uTone", "uArt", "uBands", "uSaturation", "uLineColour", "uHatch",
  "uHatchParams", "uHalftone", "uPaperColour", "uGrain", "uWobble", "uPhase", "uInk", "uScale", "uRing",
] as const;

export const RESTYLE_STYLE_SHADER = `
precision highp float;
varying vec2 vUV;
uniform sampler2D uTex;
uniform sampler2D uLines;
uniform sampler2D uGuide;
uniform sampler2D uBase;
uniform vec2 uSize;
uniform float uTone;
uniform float uArt;
uniform float uBands;
uniform float uSaturation;
uniform vec3 uLineColour;
uniform float uHatch;
uniform vec4 uHatchParams;
uniform vec2 uHalftone;
uniform vec3 uPaperColour;
uniform float uGrain;
uniform vec2 uWobble;
uniform vec2 uPhase;
uniform float uInk;
uniform float uScale;
uniform float uRing;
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

// short pencil strokes: noise drawn out along one direction
float strokes(vec2 px, float angle, float length, float width) {
  vec2 along = vec2(cos(angle), sin(angle));
  return smoothstep(-0.1, 0.5, vnoise(vec2(dot(px, along) / length, dot(px, vec2(-along.y, along.x)) / width)));
}

// steps of light with a short soft join between them, so grain in the picture does not become speckle
float stepped(float lum, float count) {
  float x = lum * count;
  return (floor(x) + smoothstep(0.4, 0.6, fract(x))) / count;
}

// the darkest step is lifted a little, so shadows keep their colour instead of turning into black holes
float toneStep(float lum, float count) {
  float lift = 0.5 / count;
  return lift + (1.0 - lift) * stepped(lum, count);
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

vec2 ringDir(float i) {
  float a = i * 0.785398163;
  return vec2(cos(a), sin(a));
}

float lumAt(vec2 uv) {
  return dot(texture2D(uTex, uv).rgb, LUMA);
}

float baseAt(vec2 uv) {
  return dot(texture2D(uBase, uv).rgb, LUMA);
}

float ringLum(vec2 uv, float radius) {
  float sum = 0.0;
  for (int i = 0; i < 8; i++) sum += lumAt(uv + ringDir(float(i)) * radius / uSize);
  return sum / 8.0;
}

float inkAt(vec2 uv) {
  return texture2D(uLines, uv).r;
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

  vec3 rgb = texture2D(uTex, uv).rgb;
  float lum = dot(rgb, LUMA);
  vec3 seen = texture2D(uGuide, uv).rgb;
  float person = seen.r;
  float face = seen.g;
  float back = 1.0 - person;

  // lines, a pixel thicker than the difference of blurs draws them; gentler on faces and behind people
  vec2 t = 1.0 / uSize;
  float line = max(inkAt(uv), max(max(inkAt(uv + vec2(t.x, 0.0)), inkAt(uv - vec2(t.x, 0.0))), max(inkAt(uv + vec2(0.0, t.y)), inkAt(uv - vec2(0.0, t.y)))));
  float calmer = (1.0 - 0.35 * face) * (0.45 + 0.55 * person);
  line *= calmer;

  // a clean line round the people
  float low = person;
  float high = person;
  for (int i = 0; i < 8; i++) {
    float p = texture2D(uGuide, uv + ringDir(float(i)) * (2.0 * uScale + 0.5) / uSize).r;
    low = min(low, p);
    high = max(high, p);
  }
  float outline = smoothstep(0.35, 0.65, high - low);

  // fine dark detail on faces (glasses, beard, hairline) that smoothing and steps of light would lose
  float detail = 0.0;
  if (uRing > 0.5 && face > 0.01) detail = smoothstep(0.06, 0.15, ringLum(uv, uRing) - baseAt(uv)) * face * (1.0 - seen.b) * 0.9;

  float paperLum = max(dot(uPaperColour, LUMA), 0.05);
  vec3 outc = rgb;
  float stroke = max(line, max(outline, detail));

  if (uTone < 0.5) {
    if (uArt < 0.5) {
      // cartoon, 2D and comic: steps of light (more and gentler on faces, so skin never breaks into patches)
      if (uBands > 0.5) {
        // the step is chosen from the light round the pixel too, so grain does not turn band edges into speckle
        float broad = mix(lum, ringLum(uv, 3.0 * uScale), 0.6);
        float target = mix(toneStep(broad, uBands), toneStep(broad, floor(uBands * 1.6 + 0.5)), face);
        rgb = clamp(relight(rgb, lum, target), 0.0, 1.0);
        lum = target;
      }
      rgb = clamp(mix(vec3(lum), rgb, vivid(rgb, uSaturation)), 0.0, 1.0);
      rgb = mix(rgb, mix(rgb, vec3(dot(rgb, LUMA)), 0.2) * 0.84 + 0.16, back);
      if (uHalftone.x > 0.0) rgb = mix(rgb, rgb * 0.4, dots(px, uHalftone.y, clamp((0.62 - lum) / 0.62, 0.0, 1.0)) * uHalftone.x);
      outc = rgb;
    } else if (uArt < 1.5) {
      // anime: a light tone and a shadow for each colour, decided by the broad light
      float broad = mix(lum, ringLum(uv, 5.0 * uScale), 0.5) + 0.06 * face;
      float lit = smoothstep(0.42, 0.5, broad);
      float mid = smoothstep(0.3, 0.38, broad);
      // what is dark stays dark (hair, dark clothes); the middle and the light become one tone each
      float target = clamp(mix(mix(broad * 0.8 + 0.03, 0.56, mid), 0.82, lit) + (broad - 0.5) * 0.12, 0.0, 1.0);
      rgb = clamp(relight(rgb, lum, target), 0.0, 1.0);
      rgb = clamp(mix(vec3(target), rgb, vivid(rgb, uSaturation)), 0.0, 1.0);
      rgb = mix(rgb, rgb * vec3(0.96, 0.92, 1.05), mid * (1.0 - lit));
      float glow = 0.0;
      for (int i = 0; i < 8; i++) glow += max(lumAt(uv + ringDir(float(i)) * 7.0 * uScale / uSize) - 0.72, 0.0);
      rgb = 1.0 - (1.0 - clamp(rgb, 0.0, 1.0)) * (0.96 - min(glow * 0.12, 0.3));
      outc = mix(rgb, rgb * 0.82 + vec3(0.86, 0.93, 1.0) * 0.18, back);
      stroke = max(line, max(outline, detail * 0.8));
    } else if (uArt < 2.5) {
      // watercolour: thin washes on paper, darker where a wash ends
      float target = mix(lum, toneStep(lum, uBands), 0.6);
      rgb = clamp(relight(rgb, lum, target), 0.0, 1.0);
      rgb = clamp(mix(vec3(target), rgb, vivid(rgb, uSaturation)), 0.0, 1.0);
      rgb = 1.0 - (1.0 - rgb) * 0.86;
      vec2 e = vec2(3.0 * uScale) / uSize;
      float change = abs(lumAt(uv + vec2(e.x, 0.0)) - lumAt(uv - vec2(e.x, 0.0))) + abs(lumAt(uv + vec2(0.0, e.y)) - lumAt(uv - vec2(0.0, e.y)));
      rgb *= 1.0 - 0.28 * smoothstep(0.03, 0.22, change);
      float grainy = vnoise(px / (2.5 * uScale)) * 0.4 + vnoise(px / (23.0 * uScale)) * 0.6;
      rgb = clamp(rgb + grainy * 0.06 * (1.1 - target), 0.0, 1.0);
      outc = mix(rgb, vec3(1.0), back * 0.25) * uPaperColour;
      stroke = max(line * 0.6, max(outline * 0.35, detail * 0.6));
    } else if (uArt < 3.5) {
      // oil: brushed colour with raised ridges and the weave of a canvas
      vec2 e = vec2(1.5 * uScale) / uSize;
      float relief = lumAt(uv - e) - lumAt(uv + e);
      rgb = clamp(mix(vec3(lum), rgb, uSaturation), 0.0, 1.0);
      rgb = (rgb - 0.5) * 1.12 + 0.5 + clamp(relief * 0.45, -0.05, 0.05);
      rgb += sin(px.x * 2.1 / uScale) * sin(px.y * 2.1 / uScale) * 0.025;
      outc = clamp(rgb, 0.0, 1.0);
      stroke = 0.0;
    } else if (uArt < 4.5) {
      // pop art: bold flat colour and big printed dots; a flat bright ground behind people
      float target = toneStep(lum, uBands);
      rgb = clamp(relight(rgb, lum, target), 0.0, 1.0);
      rgb = clamp(mix(vec3(target), rgb, vivid(rgb, uSaturation)), 0.0, 1.0);
      float ground = smoothstep(0.4, 0.6, back);
      vec3 bold = target > 0.38 ? vec3(1.0, 0.84, 0.14) : vec3(0.86, 0.16, 0.44);
      rgb = mix(rgb, bold, ground);
      if (uHalftone.x > 0.0) {
        float spot = dots(px, uHalftone.y * 1.4, mix(clamp((0.75 - target) / 0.75, 0.0, 1.0), 0.3, ground));
        rgb = mix(rgb, mix(rgb * 0.45, vec3(1.0), ground * 0.7), spot * uHalftone.x);
      }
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
      stroke = step(0.5, max(line, max(crossed * calmer, outline))) * 0.75;
    } else {
      float top = max(rgb.r, max(rgb.g, rgb.b));
      float bottom = min(rgb.r, min(rgb.g, rgb.b));
      vec3 glowing = (top - bottom) > 0.08 ? (rgb - bottom) / (top - bottom) : mix(vec3(0.1, 0.9, 1.0), vec3(1.0, 0.25, 0.8), vUV.x);
      glowing = mix(glowing, vec3(1.0), 0.12);
      if (uArt < 6.5) {
        // neon: glowing tubes along the lines, the picture only just showing in the dark
        float halo = 0.0;
        for (int i = 0; i < 8; i++) halo += inkAt(uv + ringDir(float(i)) * 3.0 * uScale / uSize) + inkAt(uv + ringDir(float(i) + 0.5) * 7.0 * uScale / uSize);
        halo = clamp(halo * 0.14, 0.0, 1.0) * (0.45 + 0.55 * person);
        outc = clamp(uPaperColour + rgb * (0.16 + 0.42 * person) + glowing * halo * 0.9, 0.0, 1.0);
        outc = mix(outc, mix(glowing, uLineColour, 0.55), max(line, max(outline, detail * 0.8)));
      } else {
        // chalk: pale lines and light shading on a blackboard, broken by the grain of the board
        float shading = uHatch > 0.0 ? 0.3 + 0.6 * stripes(px, 0.9, 4.0 * uScale + 1.0, 2.0 * uScale) * uHatch : 0.5;
        float fill = smoothstep(0.05, 0.75, lum) * mix(shading, 0.85, face) * (0.07 + 0.93 * person) + 0.06 * person;
        float amount = max(fill, max(line, max(outline, detail)) * 0.95);
        amount *= 0.62 + 0.38 * clamp(vnoise(px / (1.3 * uScale)) + 0.6, 0.0, 1.0);
        outc = mix(uPaperColour + vnoise(px / (60.0 * uScale)) * 0.025, mix(uLineColour, glowing, 0.22), clamp(amount, 0.0, 1.0));
      }
      stroke = 0.0;
    }
  } else if (uTone < 1.5) {
    // graphite: a pencil sketch of the fine edges, then soft shading with strokes where it is dark
    float around = 0.0;
    for (int i = 0; i < 8; i++) around += baseAt(uv + ringDir(float(i)) * 5.0 * uScale / uSize) + baseAt(uv + ringDir(float(i) + 0.5) * 2.5 * uScale / uSize);
    float sketch = pow(clamp(baseAt(uv) / max(around / 16.0, 0.02), 0.0, 1.0), 2.2);
    float shade = clamp((0.78 - lum / paperLum) / 0.78, 0.0, 1.0);
    if (uHatch > 0.0) {
      float angle = uHatchParams.z + 0.12;
      float run = uHatchParams.x * 2.6;
      float wide = max(1.7, uHatchParams.y * 1.8);
      float s1 = strokes(px, angle, run, wide);
      float s2 = strokes(px, angle - 1.3, run, wide) * step(0.6, shade);
      shade *= mix(1.0, 0.72 + 0.45 * max(s1, s2), uHatch * (1.0 - 0.7 * face));
    }
    float graphite = max((1.0 - sketch) * 0.9, shade) * (0.35 + 0.65 * person);
    outc = mix(uPaperColour, uLineColour, clamp(graphite, 0.0, 1.0) * 0.95);
  } else if (uTone < 2.5) {
    // ink: black and paper only; the half-dark is shaded with pen strokes (never on faces)
    float rel = clamp(lum / paperLum, 0.0, 1.0);
    float shade = 1.0 - smoothstep(uInk - 0.04, uInk + 0.04, rel);
    if (uHatch > 0.0) {
      float solid = 1.0 - smoothstep(uInk * 0.5 - 0.03, uInk * 0.5 + 0.03, rel);
      shade = max(solid, shade * stripes(px, uHatchParams.z, uHatchParams.x, uHatchParams.y * 1.5) * uHatch * (1.0 - face));
    }
    outc = mix(uPaperColour, uLineColour, shade * (0.35 + 0.65 * person));
  } else {
    outc = uPaperColour;
  }

  outc = mix(outc, uLineColour, clamp(stroke, 0.0, 1.0));
  if (uGrain > 0.0) {
    float grain = (hash21(floor(px / 1.5)) - 0.5) * uGrain * 0.14;
    outc = clamp(outc + grain, 0.0, 1.0);
  }
  gl_FragColor = vec4(clamp(outc, 0.0, 1.0), 1.0);
}
`;
