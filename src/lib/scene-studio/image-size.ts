/**
 * How big is this picture, how long is this sound: answered from a file's first bytes, with nothing decoded.
 *
 * A 12-megapixel photo is 48 MB once a browser has decoded it, so measuring a hundred photos by loading them would
 * crash a phone with 2 GB of RAM. Every common format keeps its width and height in the first bytes, and so does a
 * WAV file its length; the callers pass `await blob.slice(0, 65536).arrayBuffer()`.
 *
 * Pure and total: any bytes at all give an answer or `null`, never an exception.
 */

export interface ImageSize {
  width: number;
  height: number;
}

/** No phone photo is wider than this; a larger number is a broken or hostile header. */
const MAX_SIDE = 65535;

const ascii = (b: Uint8Array, at: number, s: string): boolean => at >= 0 && at + s.length <= b.length && [...s].every((ch, i) => b[at + i] === ch.charCodeAt(0));

function sized(width: number, height: number): ImageSize | null {
  return Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0 && width <= MAX_SIDE && height <= MAX_SIDE ? { width, height } : null;
}

const u16be = (b: Uint8Array, at: number): number => (b[at] << 8) | b[at + 1];
const u16le = (b: Uint8Array, at: number): number => b[at] | (b[at + 1] << 8);
const u32be = (b: Uint8Array, at: number): number => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
const u32le = (b: Uint8Array, at: number): number => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0;

/** Width and height as a person sees the picture (a phone photo taken sideways is already turned), or null when unknown. */
export function imageSizeOf(bytes: Uint8Array): ImageSize | null {
  try {
    if (bytes.length < 10) return null;
    if (bytes[0] === 0x89 && ascii(bytes, 1, "PNG")) return png(bytes);
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return jpeg(bytes);
    if (ascii(bytes, 0, "RIFF") && ascii(bytes, 8, "WEBP")) return webp(bytes);
    if (ascii(bytes, 0, "GIF8")) return sized(u16le(bytes, 6), u16le(bytes, 8));
    if (ascii(bytes, 0, "BM")) return bmp(bytes);
    if (ascii(bytes, 4, "ftyp")) return isobmff(bytes);
    return null;
  } catch {
    return null;
  }
}

function png(b: Uint8Array): ImageSize | null {
  if (b.length < 24 || !ascii(b, 12, "IHDR")) return null;
  return sized(u32be(b, 16), u32be(b, 20));
}

/** Turn a JPEG's EXIF orientation (1 to 8) into "the picture is shown on its side": 5, 6, 7 and 8 swap width and height. */
function jpeg(b: Uint8Array): ImageSize | null {
  let at = 2;
  let orientation = 1;
  while (at + 4 <= b.length) {
    if (b[at] !== 0xff) return null;
    while (at < b.length && b[at] === 0xff) at++; // fill bytes
    if (at >= b.length) return null;
    const marker = b[at++];
    if (marker === 0xd9 || marker === 0xda) return null; // end of image, or the picture data begins with no size seen
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue; // markers with no length
    if (at + 2 > b.length) return null;
    const length = u16be(b, at);
    if (length < 2) return null;
    const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof) {
      if (at + 7 > b.length) return null;
      const height = u16be(b, at + 3);
      const width = u16be(b, at + 5);
      return orientation >= 5 ? sized(height, width) : sized(width, height);
    }
    if (marker === 0xe1 && at + 2 + 6 <= b.length && ascii(b, at + 2, "Exif\0\0")) {
      orientation = exifOrientation(b, at + 8, Math.min(b.length, at + length)) ?? orientation;
    }
    at += length;
  }
  return null;
}

/** The orientation tag from a TIFF header that starts at `tiff` and may not run past `end`. */
function exifOrientation(b: Uint8Array, tiff: number, end: number): number | null {
  if (tiff + 8 > end) return null;
  const little = b[tiff] === 0x49 && b[tiff + 1] === 0x49;
  if (!little && !(b[tiff] === 0x4d && b[tiff + 1] === 0x4d)) return null;
  const u16 = (at: number) => (little ? u16le(b, at) : u16be(b, at));
  const u32 = (at: number) => (little ? u32le(b, at) : u32be(b, at));
  if (u16(tiff + 2) !== 42) return null;
  const ifd = tiff + u32(tiff + 4);
  if (ifd < tiff || ifd + 2 > end) return null;
  const count = Math.min(u16(ifd), 256);
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > end) return null;
    if (u16(entry) === 0x0112) {
      const value = u16(entry + 8);
      return value >= 1 && value <= 8 ? value : null;
    }
  }
  return null;
}

function webp(b: Uint8Array): ImageSize | null {
  if (b.length < 30) return null;
  if (ascii(b, 12, "VP8X")) return sized(1 + (b[24] | (b[25] << 8) | (b[26] << 16)), 1 + (b[27] | (b[28] << 8) | (b[29] << 16)));
  if (ascii(b, 12, "VP8L")) {
    if (b[20] !== 0x2f) return null;
    const bits = u32le(b, 21);
    return sized((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
  }
  if (ascii(b, 12, "VP8 ")) {
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
    return sized(u16le(b, 26) & 0x3fff, u16le(b, 28) & 0x3fff);
  }
  return null;
}

function bmp(b: Uint8Array): ImageSize | null {
  if (b.length < 26) return null;
  const header = u32le(b, 14);
  if (header === 12) return sized(u16le(b, 18), u16le(b, 20));
  if (header < 40) return null;
  const width = u32le(b, 18) | 0;
  const height = u32le(b, 22) | 0; // negative = stored top-down
  return sized(Math.abs(width), Math.abs(height));
}

const ISO_BRANDS = ["avif", "avis", "mif1", "msf1", "heic", "heix", "hevc", "heim", "heis"];

/** AVIF and HEIC: boxes inside boxes; the size is in `ispe` (the largest one is the whole picture, the rest are tiles and thumbnails). */
function isobmff(b: Uint8Array): ImageSize | null {
  const brand = String.fromCharCode(b[8], b[9], b[10], b[11]);
  if (!ISO_BRANDS.includes(brand)) return null;
  let best: ImageSize | null = null;
  let turned = false;
  const walk = (from: number, to: number, depth: number) => {
    let at = from;
    while (at + 8 <= to && at + 8 <= b.length) {
      let size = u32be(b, at);
      const type = String.fromCharCode(b[at + 4], b[at + 5], b[at + 6], b[at + 7]);
      let header = 8;
      if (size === 1) {
        if (at + 16 > b.length || u32be(b, at + 8) !== 0) return; // a box over 4 GB cannot be a header box
        size = u32be(b, at + 12);
        header = 16;
      } else if (size === 0) size = to - at;
      if (size < header) return;
      const end = Math.min(to, at + size);
      if (type === "meta" && depth < 4) walk(at + header + 4, end, depth + 1); // a "full box": 4 bytes of version and flags first
      else if ((type === "iprp" || type === "ipco") && depth < 6) walk(at + header, end, depth + 1);
      else if (type === "ispe" && at + header + 12 <= b.length) {
        const found = sized(u32be(b, at + header + 4), u32be(b, at + header + 8));
        if (found && (!best || found.width * found.height > best.width * best.height)) best = found;
      } else if (type === "irot" && at + header + 1 <= b.length) turned = (b[at + header] & 3) % 2 === 1;
      at += size;
    }
  };
  walk(0, b.length, 0);
  const result = best as ImageSize | null;
  if (!result) return null;
  return turned ? { width: result.height, height: result.width } : result;
}

// ---- sound -----------------------------------------------------------------------------------------------------------

export interface WavInfo {
  /** Seconds. */
  duration: number;
  sampleRate: number;
  channels: number;
}

/**
 * The length of a WAV file from its header. Give `totalBytes` (the file's size) so a file whose `data` chunk header lies
 * beyond the bytes passed, or whose data size was left blank by a streaming recorder, still gets a length.
 */
export function wavInfo(bytes: Uint8Array, totalBytes?: number): WavInfo | null {
  try {
    if (bytes.length < 20 || !ascii(bytes, 0, "RIFF") || !ascii(bytes, 8, "WAVE")) return null;
    let at = 12;
    let format: { channels: number; sampleRate: number; byteRate: number } | null = null;
    while (at + 8 <= bytes.length) {
      const id = String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
      const size = u32le(bytes, at + 4);
      const body = at + 8;
      if (id === "fmt ") {
        if (body + 16 > bytes.length) return null;
        format = { channels: u16le(bytes, body + 2), sampleRate: u32le(bytes, body + 4), byteRate: u32le(bytes, body + 8) };
        if (format.channels < 1 || format.channels > 64 || format.sampleRate < 1 || format.sampleRate > 768_000 || format.byteRate < 1) return null;
      } else if (id === "data") {
        if (!format) return null;
        let dataBytes = size;
        // a recorder that did not know the length yet writes 0 or all ones
        const blank = size === 0 || size === 0xffffffff;
        if (totalBytes !== undefined && Number.isFinite(totalBytes)) dataBytes = blank ? Math.max(0, totalBytes - body) : Math.min(size, Math.max(0, totalBytes - body));
        else if (blank) return null;
        return { duration: dataBytes / format.byteRate, sampleRate: format.sampleRate, channels: format.channels };
      }
      at = body + size + (size & 1);
    }
    // the data chunk begins past the bytes given (a long LIST or ID3 chunk came first): assume it is the next chunk
    if (format && totalBytes !== undefined && Number.isFinite(totalBytes) && at + 8 <= totalBytes) {
      return { duration: Math.max(0, totalBytes - at - 8) / format.byteRate, sampleRate: format.sampleRate, channels: format.channels };
    }
    return null;
  } catch {
    return null;
  }
}
