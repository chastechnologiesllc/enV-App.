import test from "node:test";
import assert from "node:assert/strict";
import { imageSizeOf, wavInfo } from "./image-size.ts";

const enc = new TextEncoder();
const cat = (...parts: (Uint8Array | number[])[]): Uint8Array => Uint8Array.from(parts.flatMap((p) => [...p]));
const ascii = (s: string) => [...enc.encode(s)];
const be16 = (n: number) => [(n >> 8) & 255, n & 255];
const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const le16 = (n: number) => [n & 255, (n >> 8) & 255];
const le32 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
const pad = (b: Uint8Array, to: number) => (b.length >= to ? b : cat(b, new Array(to - b.length).fill(0)));

const png = (w: number, h: number) => cat([0x89, ...ascii("PNG"), 0x0d, 0x0a, 0x1a, 0x0a], be32(13), ascii("IHDR"), be32(w), be32(h), [8, 2, 0, 0, 0], be32(0));

/** A JPEG with an optional EXIF orientation (either byte order) before its SOF0 segment. */
function jpeg(w: number, h: number, orientation?: number, littleEndian = false, sof = 0xc0): Uint8Array {
  const u16 = littleEndian ? le16 : be16;
  const u32 = littleEndian ? le32 : be32;
  const tiff = cat(ascii(littleEndian ? "II" : "MM"), u16(42), u32(8), u16(2), [...u16(0x010f), ...u16(2), ...u32(1), ...u32(0)], [...u16(0x0112), ...u16(3), ...u32(1), ...u16(orientation ?? 1), 0, 0], u32(0));
  const exif = orientation === undefined ? [] : [...cat([0xff, 0xe1], be16(2 + 6 + tiff.length), ascii("Exif"), [0, 0], tiff)];
  const jfif = cat([0xff, 0xe0], be16(16), ascii("JFIF"), [0, 1, 1, 0], be16(1), be16(1), [0, 0]);
  return cat([0xff, 0xd8], jfif, exif, [0xff, sof], be16(17), [8], be16(h), be16(w), [3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1], [0xff, 0xd9]);
}

test("PNG, GIF and BMP sizes come from their headers", () => {
  assert.deepEqual(imageSizeOf(png(1080, 2400)), { width: 1080, height: 2400 });
  assert.deepEqual(imageSizeOf(cat(ascii("GIF89a"), le16(320), le16(200), new Array(20).fill(0))), { width: 320, height: 200 });
  const bmp = (dib: Uint8Array | number[], w: number, h: number) => pad(cat(ascii("BM"), le32(100), le32(0), le32(54), dib), 60);
  const info = (w: number, h: number) => cat(le32(40), le32(w), le32(h), le16(1), le16(24), new Array(24).fill(0));
  assert.deepEqual(imageSizeOf(bmp(info(640, 480), 640, 480)), { width: 640, height: 480 });
  assert.deepEqual(imageSizeOf(bmp(info(640, (-480) >>> 0), 640, 480)), { width: 640, height: 480 }, "a top-down BMP has a negative height");
  assert.deepEqual(imageSizeOf(pad(cat(ascii("BM"), le32(100), le32(0), le32(26), le32(12), le16(33), le16(44), le16(1), le16(24)), 40)), { width: 33, height: 44 });
});

test("JPEG: the size is read past other segments, and a sideways photo is turned the way it is shown", () => {
  assert.deepEqual(imageSizeOf(jpeg(4000, 3000)), { width: 4000, height: 3000 });
  assert.deepEqual(imageSizeOf(jpeg(4000, 3000, 1)), { width: 4000, height: 3000 });
  for (const little of [false, true]) {
    for (const o of [2, 3, 4]) assert.deepEqual(imageSizeOf(jpeg(4000, 3000, o, little)), { width: 4000, height: 3000 }, `orientation ${o}`);
    for (const o of [5, 6, 7, 8]) assert.deepEqual(imageSizeOf(jpeg(4000, 3000, o, little)), { width: 3000, height: 4000 }, `orientation ${o} ${little ? "II" : "MM"}`);
  }
  // progressive and other frame types
  assert.deepEqual(imageSizeOf(jpeg(800, 600, undefined, false, 0xc2)), { width: 800, height: 600 });
  // a stray 0xc4 (Huffman table) is not a size
  assert.equal(imageSizeOf(cat([0xff, 0xd8, 0xff, 0xc4], be16(6), [1, 2, 3, 4])), null);
  // the segment runs past the bytes given: unknown, not a guess
  assert.equal(imageSizeOf(cat([0xff, 0xd8, 0xff, 0xe2], be16(60000), new Array(100).fill(0))), null);
});

test("WebP: lossy, lossless and extended headers", () => {
  const riff = (chunk: number[]) => cat(ascii("RIFF"), le32(chunk.length + 4), ascii("WEBP"), chunk);
  assert.deepEqual(imageSizeOf(riff([...ascii("VP8 "), ...le32(10), 0, 0, 0, 0x9d, 0x01, 0x2a, ...le16(640), ...le16(360), 0, 0, 0, 0])), { width: 640, height: 360 });
  const bits = (299 | (199 << 14)) >>> 0;
  assert.deepEqual(imageSizeOf(riff([...ascii("VP8L"), ...le32(5), 0x2f, ...le32(bits), 0, 0, 0, 0, 0, 0])), { width: 300, height: 200 });
  const x = (w: number, h: number) => [...ascii("VP8X"), ...le32(10), 0, 0, 0, 0, (w - 1) & 255, ((w - 1) >> 8) & 255, ((w - 1) >> 16) & 255, (h - 1) & 255, ((h - 1) >> 8) & 255, ((h - 1) >> 16) & 255];
  assert.deepEqual(imageSizeOf(riff(x(1920, 1080))), { width: 1920, height: 1080 });
  assert.equal(imageSizeOf(riff([...ascii("VP8 "), ...le32(10), 0, 0, 0, 1, 1, 1, ...le16(640), ...le16(360), 0, 0, 0, 0])), null, "no start code");
});

test("AVIF and HEIC: the largest ispe, turned by irot", () => {
  const box = (type: string, ...body: (Uint8Array | number[])[]) => {
    const inner = cat(...body);
    return cat(be32(8 + inner.length), ascii(type), inner);
  };
  const ispe = (w: number, h: number) => box("ispe", [0, 0, 0, 0], be32(w), be32(h));
  const file = (brand: string, ...props: Uint8Array[]) => cat(box("ftyp", ascii(brand), be32(0), ascii(brand)), box("meta", [0, 0, 0, 0], box("hdlr", new Array(24).fill(0)), box("iprp", box("ipco", ...props))));
  assert.deepEqual(imageSizeOf(file("avif", ispe(4032, 3024))), { width: 4032, height: 3024 });
  assert.deepEqual(imageSizeOf(file("heic", ispe(512, 512), ispe(4032, 3024), ispe(320, 240))), { width: 4032, height: 3024 }, "tiles and thumbnails are smaller");
  assert.deepEqual(imageSizeOf(file("avif", ispe(4032, 3024), box("irot", [1]))), { width: 3024, height: 4032 });
  assert.deepEqual(imageSizeOf(file("avif", ispe(4032, 3024), box("irot", [2]))), { width: 4032, height: 3024 });
  assert.equal(imageSizeOf(file("avif")), null, "no ispe in the bytes given");
  assert.equal(imageSizeOf(file("mp42", ispe(10, 10))), null, "a video is not a picture");
});

test("absurd or zero sizes are not sizes", () => {
  assert.equal(imageSizeOf(png(0, 100)), null);
  assert.equal(imageSizeOf(png(100, 0)), null);
  assert.equal(imageSizeOf(png(70000, 100)), null);
  assert.equal(imageSizeOf(png(0xffffffff, 0xffffffff)), null);
  assert.equal(imageSizeOf(jpeg(0, 10)), null);
  assert.equal(imageSizeOf(new Uint8Array(0)), null);
  assert.equal(imageSizeOf(enc.encode("hello world, this is text")), null);
});

const wav = (opts: { sampleRate?: number; channels?: number; bits?: number; dataBytes?: number; declared?: number; before?: number[] } = {}) => {
  const sampleRate = opts.sampleRate ?? 44100;
  const channels = opts.channels ?? 1;
  const bits = opts.bits ?? 16;
  const dataBytes = opts.dataBytes ?? 88200;
  const fmt = cat(ascii("fmt "), le32(16), le16(1), le16(channels), le32(sampleRate), le32((sampleRate * channels * bits) / 8), le16((channels * bits) / 8), le16(bits));
  return { header: cat(ascii("RIFF"), le32(36 + dataBytes), ascii("WAVE"), fmt, opts.before ?? [], ascii("data"), le32(opts.declared ?? dataBytes)), total: 12 + fmt.length + (opts.before?.length ?? 0) + 8 + dataBytes };
};

test("WAV: the length comes from the data chunk", () => {
  const w = wav({ sampleRate: 44100, dataBytes: 88200 * 3 });
  assert.deepEqual(wavInfo(w.header), { duration: 3, sampleRate: 44100, channels: 1 });
  const stereo = wav({ sampleRate: 48000, channels: 2, dataBytes: 48000 * 4 * 2 });
  assert.deepEqual(wavInfo(stereo.header), { duration: 2, sampleRate: 48000, channels: 2 });
  // a data size that is bigger than the file is cut to the file
  const lying = wav({ dataBytes: 88200, declared: 88200 * 100 });
  assert.equal(wavInfo(lying.header, lying.total)?.duration, 1);
  // a recorder that left the size blank
  const blank = wav({ dataBytes: 88200 * 2, declared: 0xffffffff });
  assert.equal(wavInfo(blank.header), null);
  assert.equal(wavInfo(blank.header, blank.total)?.duration, 2);
});

test("WAV: a long chunk before the data is stepped over, or estimated from the file size", () => {
  const list = [...ascii("LIST"), ...le32(20), ...new Array(20).fill(1)];
  const w = wav({ before: list, dataBytes: 44100 * 2 });
  assert.equal(wavInfo(w.header)?.duration, 1);
  const hugeList = [...ascii("LIST"), ...le32(200000)];
  const cut = wav({ before: hugeList, dataBytes: 0 });
  // the bytes end inside the LIST chunk, the file is 200,000 + 44,100 bytes of data beyond it
  const head = cut.header.subarray(0, 12 + 24 + hugeList.length);
  assert.equal(wavInfo(head), null);
  const estimate = wavInfo(head, 12 + 24 + 8 + 200000 + 8 + 88200);
  assert.ok(estimate && Math.abs(estimate.duration - 1) < 0.01, `estimated ${estimate?.duration}`);
  assert.equal(wavInfo(enc.encode("RIFF....WAVEjunk junk junk junk")), null);
  assert.equal(wavInfo(wav({ channels: 0 }).header), null);
  assert.equal(wavInfo(wav({ sampleRate: 0 }).header), null);
});

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

test("fuzz: random bytes, and every valid file cut short or mutated, never throw", () => {
  const rand = rng(7);
  for (let i = 0; i < 5000; i++) {
    const b = new Uint8Array(Math.floor(rand() * 200));
    for (let k = 0; k < b.length; k++) b[k] = Math.floor(rand() * 256);
    // sometimes start like a real format so the format code is reached
    const starts = [[0x89, 0x50, 0x4e, 0x47], [0xff, 0xd8, 0xff, 0xe1], ascii("RIFF"), ascii("GIF8"), ascii("BM"), [0, 0, 0, 0x18, ...ascii("ftypavif")]];
    if (i % 2 === 0 && b.length > 12) b.set(starts[i % starts.length].slice(0, 12));
    const r = imageSizeOf(b);
    assert.ok(r === null || (r.width > 0 && r.height > 0 && r.width <= 65535 && r.height <= 65535));
    wavInfo(b, i % 3 === 0 ? 1e6 : undefined);
  }
  const valid = [png(10, 20), jpeg(100, 50, 6), jpeg(100, 50, 8, true), wav().header];
  for (const file of valid) {
    for (let cut = 0; cut <= file.length; cut++) {
      imageSizeOf(file.subarray(0, cut));
      wavInfo(file.subarray(0, cut), file.length + 1000);
    }
    for (let i = 0; i < 400; i++) {
      const m = Uint8Array.from(file);
      for (let k = 0; k < 3; k++) m[Math.floor(rand() * m.length)] = Math.floor(rand() * 256);
      imageSizeOf(m);
      wavInfo(m, 5000);
    }
  }
});
