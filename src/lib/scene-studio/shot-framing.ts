/**
 * How far back the camera stands so the people in a scene fill the picture instead of being a speck in it.
 *
 * The Director used to put every camera 12 m from the middle of the stage, which is right for something that walks
 * across the screen and wrong for "a boy standing": a 1.4 m boy is then about a tenth of the picture. This works out
 * the distance from the tallest thing, how wide the group is, the lens and the shape of the frame. Pure maths, so a
 * test can check it without a browser.
 */

export interface FramingInput {
  /** Height in metres of the tallest subject. */
  height: number;
  /** Width in metres the group of subjects spans (one person is about 0.8). */
  width: number;
  /** Vertical field of view in degrees (Babylon's convention). */
  fov: number;
  /** Frame width divided by frame height. */
  aspect: number;
  /** How much of the frame's height the tallest subject should fill, 0.2 to 0.95. */
  fill?: number;
}

export interface Framing {
  /** Metres from the camera to the line the subjects stand on. */
  distance: number;
  /** Camera height in metres. */
  eye: number;
  /** The height the camera looks at. */
  lookAt: number;
}

/** Closest the camera may be, so the lens never sits inside someone's face. */
export const MIN_SHOT_DISTANCE = 2.2;

/** A number that is not a number (NaN) becomes `lo`, so a bad input gives a sensible shot instead of NaN everywhere. */
const clamp = (v: number, lo: number, hi: number): number => (Number.isNaN(v) ? lo : Math.min(hi, Math.max(lo, v)));

export function frameSubjects(input: FramingInput): Framing {
  const fill = clamp(input.fill ?? 0.55, 0.2, 0.95);
  const tanHalf = Math.tan((clamp(input.fov, 10, 120) * Math.PI) / 360);
  const height = clamp(input.height, 0.2, 40);
  const aspect = clamp(input.aspect, 0.3, 4);
  // Tall enough for the person's height at that fill, and wide enough for everybody with a margin.
  const forHeight = height / fill / (2 * tanHalf);
  const forWidth = (clamp(input.width, 0.4, 200) * 1.35) / (2 * tanHalf * aspect);
  const distance = Math.max(MIN_SHOT_DISTANCE, forHeight, forWidth);
  // A touch below the head and aimed at the middle of the body, so there is sky behind the head and ground at the feet.
  const eye = clamp(height * 0.72, 0.5, 6);
  const lookAt = clamp(height * 0.5, 0.3, 5);
  return { distance: round3(distance), eye: round3(eye), lookAt: round3(lookAt) };
}

const round3 = (v: number): number => Math.round(v * 1000) / 1000;
