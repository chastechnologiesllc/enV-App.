/** Colour conversions shared by the parts of Scene Studio that mix colours in linear light. Pure. */

const HEX = /^#[0-9a-fA-F]{6}$/;

/** #rrggbb → linear-light [r, g, b] in 0..1. A value that is not a colour is mid grey. */
export function hexToLinear(hex: string): [number, number, number] {
  const h = HEX.test(hex) ? hex : "#808080";
  return [1, 3, 5].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }) as [number, number, number];
}

/** Linear-light [r, g, b] in 0..1 → #rrggbb (clamped). */
export function linearToHex(rgb: readonly [number, number, number]): string {
  return `#${rgb
    .map((v) => {
      const c = Math.min(1, Math.max(0, v));
      const s = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
      return Math.round(s * 255).toString(16).padStart(2, "0");
    })
    .join("")}`;
}
