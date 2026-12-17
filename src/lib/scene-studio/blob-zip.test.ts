import assert from "node:assert/strict";
import test from "node:test";
import { listBlobZip, MEDIA_ZIP_LIMITS, readBlobZipEntry, writeBlobZip } from "./blob-zip.ts";

const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());
const text = (s: string) => new TextEncoder().encode(s);

const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
const crc32 = (b: Uint8Array) => {
  let c = 0xffffffff;
  for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const deflateRaw = async (b: Uint8Array) => new Uint8Array(await new Response(new Blob([b as BlobPart]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());

interface RawEntry { name: string; data: Uint8Array; method: 0 | 8; crc: number; size: number; flags?: number }
/** Build zip bytes by hand so a test can lie about anything. */
function buildZip(entries: RawEntry[]): Uint8Array {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = text(e.name);
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, e.flags ?? 0, true); lv.setUint16(8, e.method, true);
    lv.setUint32(14, e.crc, true); lv.setUint32(18, e.data.length, true); lv.setUint32(22, e.size, true); lv.setUint16(26, name.length, true);
    local.set(name, 30);
    const cd = new Uint8Array(46 + name.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, e.flags ?? 0, true); cv.setUint16(10, e.method, true);
    cv.setUint32(16, e.crc, true); cv.setUint32(20, e.data.length, true); cv.setUint32(24, e.size, true); cv.setUint16(28, name.length, true); cv.setUint32(42, offset, true);
    cd.set(name, 46);
    parts.push(local, e.data);
    central.push(cd);
    offset += local.length + e.data.length;
  }
  const dirSize = central.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, entries.length, true); ev.setUint16(10, entries.length, true); ev.setUint32(12, dirSize, true); ev.setUint32(16, offset, true);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of all) { out.set(p, at); at += p.length; }
  return out;
}
const stored = (name: string, data: Uint8Array): RawEntry => ({ name, data, method: 0, crc: crc32(data), size: data.length });
const deflated = async (name: string, data: Uint8Array): Promise<RawEntry> => ({ name, data: await deflateRaw(data), method: 8, crc: crc32(data), size: data.length });

test("a zip written by writeBlobZip lists and reads back byte for byte", async () => {
  const photo = new Uint8Array(200_000).map((_, i) => (i * 7) % 251);
  const zip = await writeBlobZip([{ name: "photos/IMG_1.jpg", data: new Blob([photo as BlobPart]) }, { name: "script.txt", data: text("Photo 1: hello") }]);
  const listing = await listBlobZip(zip);
  assert.ok(listing.ok);
  if (!listing.ok) return;
  assert.deepEqual(listing.entries.map((e) => e.name), ["photos/IMG_1.jpg", "script.txt"]);
  const read = await readBlobZipEntry(zip, listing.entries[0]);
  assert.ok(read.ok);
  if (read.ok) assert.deepEqual(await bytesOf(read.blob), photo);
});

test("a deflated entry is inflated as a stream and checked", async () => {
  const data = text("caption ".repeat(5000));
  const zip = new Blob([buildZip([await deflated("a.txt", data), stored("b.bin", text("xyz"))]) as BlobPart]);
  const listing = await listBlobZip(zip);
  assert.ok(listing.ok);
  if (!listing.ok) return;
  const a = await readBlobZipEntry(zip, listing.entries[0]);
  assert.ok(a.ok);
  if (a.ok) assert.deepEqual(await bytesOf(a.blob), data);
});

test("a wrong checksum, a lying size and a truncated file are refused in plain words", async () => {
  const data = text("hello hello hello hello");
  const badCrc = new Blob([buildZip([{ ...stored("a.txt", data), crc: 1234 }]) as BlobPart]);
  const l1 = await listBlobZip(badCrc);
  assert.ok(l1.ok);
  if (l1.ok) { const r = await readBlobZipEntry(badCrc, l1.entries[0], { verify: true }); assert.equal(r.ok, false); }
  const liar = await deflated("big.txt", text("x".repeat(100_000)));
  const lying = new Blob([buildZip([{ ...liar, size: 10 }]) as BlobPart]);
  const l2 = await listBlobZip(lying);
  if (l2.ok) { const r = await readBlobZipEntry(lying, l2.entries[0]); assert.equal(r.ok, false, "inflates to more than it says"); }
  const whole = buildZip([stored("a.txt", data)]);
  const cut = await listBlobZip(new Blob([whole.slice(0, whole.length - 10) as BlobPart]));
  assert.equal(cut.ok, false);
});

test("a cut-short zip is called damaged; a file that is not a zip at all is called that; an empty zip lists nothing", async () => {
  const whole = buildZip([stored("a.txt", text("hello hello hello hello")), stored("b.txt", text("second file"))]);
  const cut = await listBlobZip(new Blob([whole.slice(0, whole.length - 40) as BlobPart]));
  assert.equal(cut.ok, false);
  if (!cut.ok) assert.match(cut.problem, /damaged.*cut short|damaged.*did not finish/i);
  const words = await listBlobZip(new Blob([text("this is only some words, long enough to pass the size check") as BlobPart]));
  assert.equal(words.ok, false);
  if (!words.ok) assert.match(words.problem, /not a zip file/i);
  const empty = await listBlobZip(new Blob([buildZip([]) as BlobPart]));
  assert.ok(empty.ok);
  if (empty.ok) assert.equal(empty.entries.length, 0);
});

test("unsafe names, encryption and bombs never get through", async () => {
  const data = text("hi");
  for (const name of ["../x.txt", "/etc/passwd", "a/../../b", "C:\\evil.txt"]) {
    const l = await listBlobZip(new Blob([buildZip([stored(name, data)]) as BlobPart]));
    assert.ok(!l.ok || l.entries.length === 0, `unsafe name ${name} is dropped or refused`);
  }
  const enc = await listBlobZip(new Blob([buildZip([{ ...stored("a.txt", data), flags: 1 }]) as BlobPart]));
  assert.ok(!enc.ok || enc.entries.length === 0, "an encrypted entry is not opened");
  const bomb = await deflated("zeros.bin", new Uint8Array(30 * 1024 * 1024));
  const l = await listBlobZip(new Blob([buildZip([bomb]) as BlobPart]));
  assert.ok(!l.ok || l.entries.length === 0, "a 30 MB file inside a few KB is refused by the expansion limit");
  const dup = await listBlobZip(new Blob([buildZip([stored("a.txt", data), stored("a.txt", data)]) as BlobPart]));
  assert.ok(!dup.ok || dup.entries.length <= 1, "duplicate names do not both survive");
});

test("hundreds of entries are listed fast and junk files are skipped", async () => {
  const entries = Array.from({ length: 600 }, (_, i) => stored(`photos/IMG_${String(i).padStart(4, "0")}.jpg`, text(`photo ${i}`)));
  entries.push(stored("__MACOSX/._IMG_0001.jpg", text("x")), stored(".DS_Store", text("x")));
  const started = Date.now();
  const listing = await listBlobZip(new Blob([buildZip(entries) as BlobPart]));
  assert.ok(listing.ok);
  if (!listing.ok) return;
  assert.equal(listing.entries.length, 600);
  assert.ok(listing.skipped.length >= 2);
  assert.ok(Date.now() - started < 1500);
  assert.ok(MEDIA_ZIP_LIMITS.maxEntries >= 600);
});
