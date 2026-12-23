/**
 * The GPU side of the 2.5D camera (depth-plan.ts says what the numbers mean). GLSL ES 1.00, so it runs on WebGL 1 and 2.
 * `warpPixels` in depth-plan.ts does the same arithmetic on plain arrays, and a browser test compares the two.
 */
import { DEPTH_FOCUS, DEPTH_STEPS } from "./depth-plan.ts";

export const DEPTH_VERTEX_SHADER = `
attribute vec2 aPosition;
varying vec2 vUV;
void main(void) {
  // an uploaded picture's first row is its top; a canvas's first row is its bottom
  vUV = vec2(aPosition.x * 0.5 + 0.5, 0.5 - aPosition.y * 0.5);
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`;

export const DEPTH_UNIFORMS = ["uImage", "uDepth", "uShift", "uZoom", "uOver"] as const;

export const DEPTH_FRAGMENT_SHADER = `
precision highp float;
varying vec2 vUV;
uniform sampler2D uImage;
uniform sampler2D uDepth;
uniform vec2 uShift;
uniform float uZoom;
uniform float uOver;

void main(void) {
  vec2 base = (vUV - 0.5) / uOver;
  vec2 uv = vec2(0.5);
  vec2 last = vec2(0.5);
  float lastGap = 0.0;
  // what shows here is the nearest thing the camera carries onto this pixel: try each depth from near to far
  for (int i = 0; i <= ${DEPTH_STEPS}; i++) {
    float level = 1.0 - float(i) / ${DEPTH_STEPS.toFixed(1)};
    float d = level - ${DEPTH_FOCUS.toFixed(4)};
    uv = base / (1.0 + uZoom * d) + 0.5 - uShift * d;
    float gap = texture2D(uDepth, uv).r - level;
    if (gap >= 0.0) {
      if (i > 0) uv = mix(uv, last, gap / (gap - lastGap));
      break;
    }
    last = uv;
    lastGap = gap;
  }
  gl_FragColor = texture2D(uImage, uv);
}
`;
