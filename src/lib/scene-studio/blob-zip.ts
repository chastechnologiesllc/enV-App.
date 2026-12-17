/**
 * Zip files that stay on disk.
 *
 * bundle.ts reads a small project zip by holding all of its bytes in memory, which is right for a scene and a few
 * models but wrong for a folder of photos, clips and sounds on a phone with 2 GB of RAM. Here a zip is a `Blob` (a `File`
 * the person picked): only the end record and the file list are read, each file is a slice of the zip that is not
 * copied, and a compressed file is inflated as a stream into more blobs, a few megabytes at a time. Writing works the
 * same way: the media blobs go into the new zip as parts, so the heap never holds them.
 *
 * The same rules as bundle.ts apply, checked before anything is opened: safe plain names, no encryption, no Zip64, no
 * split archives, no two files sharing bytes, sizes that add up, and no file that expands more than 100 times. A
 * hostile zip gets a plain-words problem back; nothing here throws on bad input (only `writeBlobZip` throws, for
 * things the caller got wrong: too many files, a zip that could not hold them).
 */
import { cleanEntryName } from "./bundle.ts";

const MiB = 1024 * 1024;
const GiB = 1024 * MiB;

export interface BlobZipLimits {
  /** Zip64 is not read, so an archive is below 4 GiB. */
  maxArchiveBytes: number;
  maxEntries: number;
  /** The size of one file when opened. */
  maxEntryBytes: number;
  /** Everything in the zip, when opened. */
  maxTotalBytes: number;
  /** A file bigger than `ratioFloorBytes` may not expand more than this many times. */
  maxInflateRatio: number;
  ratioFloorBytes: number;
  maxNameLength: number;
}

export const MEDIA_ZIP_LIMITS: BlobZipLimits = {
  maxArchiveBytes: 4 * GiB - 1,
  maxEntries: 5000,
  maxEntryBytes: 600 * MiB,
  maxTotalBytes: 6 * GiB,
  maxInflateRatio: 100,
  ratioFloorBytes: MiB,
  maxNameLength: 512,
};

export interface BlobZipEntry {
  /** The cleaned name inside the zip, such as "photos/IMG_001.jpg". */
  name: string;
  /** 0 = stored (a slice of the zip), 8 = deflated (inflated as a stream when read). */
  method: 0 | 8;
  compressedSize: number;
  size: number;
  crc32: number;
  /** Where the entry's local header starts in the zip. */
  headerOffset: number;
  /** The first byte after this entry's data may not be passed: the next entry's header, or the file list. */
  dataLimit: number;
}

export type BlobZipListing =
  | {
      ok: true;
      entries: BlobZipEntry[];
      /** Folders, macOS and Windows leftovers and hidden files, which are not files the person added. */
      skipped: string[];
      /** The one folder every file sits in ("My trip/"), which "compress this folder" adds; "" when there is none. Strip it to get the person's own paths. */
      wrapper: string;
    }
  | { ok: false; problem: string };

export type BlobZipRead = { ok: true; blob: Blob } | { ok: false; problem: string };

const SIG_EOCD = 0x06054b50;
const SIG_EOCD64_LOCATOR = 0x07064b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;
const MAX_FILE_LIST_BYTES = 32 * MiB;
const FLUSH_BYTES = 8 * MiB;
const DOS_DATE = 0x0021; // 1980-01-01, so the same files always give the same zip

// ---- CRC-32, in pieces ---------------------------------------------------------------------------------------------
// bundle.ts exports `crc32(data)` for one whole buffer; a file that is read in chunks needs the running value, so the
// same table is built here (copied, not imported, because bundle.ts keeps its table private).

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** Feed a chunk into a running CRC (start from 0xffffffff, finish with `crcDone`). */
function crcUpdate(state: number, chunk: Uint8Array): number {
  let c = state;
  for (let i = 0; i < chunk.length; i++) c = CRC_TABLE[(c ^ chunk[i]) & 0xff] ^ (c >>> 8);
  return c;
}
const crcDone = (state: number): number => (state ^ 0xffffffff) >>> 0;
const CRC_START = 0xffffffff;

// ---- names -----------------------------------------------------------------------------------------------------------

// (bundle.ts keeps `isJunk` private, so its rules are repeated here, plus hidden files.)
function isLeftover(name: string): boolean {
  const base = name.slice(name.lastIndexOf("/") + 1);
  return name.startsWith("__MACOSX/") || name.includes("/__MACOSX/") || base === "Thumbs.db" || base.startsWith(".");
}

const mb = (n: number) => `${Math.round(n / MiB)} MB`;
const sizeWords = (n: number) => (n >= MiB ? mb(n) : `${n} bytes`);

// ---- listing ---------------------------------------------------------------------------------------------------------

const damaged = (what: string): { ok: false; problem: string } => ({ ok: false, problem: `This zip file is damaged (${what}). Make the zip again from the original folder, or download it again.` });
const unsupported = (what: string): { ok: false; problem: string } => ({ ok: false, problem: `${what}` });

async function bytesOf(blob: Blob, start: number, end: number): Promise<Uint8Array> {
  return new Uint8Array(await blob.slice(start, end).arrayBuffer());
}

/**
 * Read a zip's file list without reading its files. Only the last 64 KiB and the file list itself are loaded.
 * A zip that breaks a rule comes back as `{ ok: false, problem }` in plain words; nothing is thrown.
 */
export async function listBlobZip(blob: Blob, limits: BlobZipLimits = MEDIA_ZIP_LIMITS): Promise<BlobZipListing> {
  try {
    return await list(blob, limits);
  } catch {
    // reading a file the browser can no longer reach (deleted, or the phone ran out of space) ends up here
    return { ok: false, problem: "This zip file could not be read. Choose it again." };
  }
}

async function list(blob: Blob, limits: BlobZipLimits): Promise<BlobZipListing> {
  if (blob.size > limits.maxArchiveBytes) return { ok: false, problem: `This zip is ${mb(blob.size)}; the limit is ${mb(limits.maxArchiveBytes)}. Split the photos and clips over several zips.` };
  if (blob.size < 22) return damaged("it is too short to be a zip");

  const tailStart = Math.max(0, blob.size - 65_557);
  const tail = await bytesOf(blob, tailStart, blob.size);
  const tv = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  // the end record: prefer the one whose comment runs exactly to the end of the file (a comment may contain a look-alike)
  let eocd = -1;
  let fallback = -1;
  for (let at = tail.length - 22; at >= 0; at--) {
    if (tv.getUint32(at, true) !== SIG_EOCD) continue;
    if (fallback < 0) fallback = at;
    if (at + 22 + tv.getUint16(at + 20, true) === tail.length) {
      eocd = at;
      break;
    }
  }
  if (eocd < 0) eocd = fallback;
  if (eocd < 0) {
    // a zip that starts like one but has no end was cut short (a download that stopped, a copy that ran out of space)
    const head = await bytesOf(blob, 0, 4);
    const startsLikeZip = head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
    return startsLikeZip ? damaged("the end of the file is missing, so it was cut short or did not finish downloading") : { ok: false, problem: "This file is not a zip file. Choose a .zip file." };
  }
  const eocdAbs = tailStart + eocd;

  const disk = tv.getUint16(eocd + 4, true);
  const dirDisk = tv.getUint16(eocd + 6, true);
  const count = tv.getUint16(eocd + 10, true);
  const dirSize = tv.getUint32(eocd + 12, true);
  const dirOffset = tv.getUint32(eocd + 16, true);
  if (disk !== 0 || dirDisk !== 0 || tv.getUint16(eocd + 8, true) !== count) return unsupported("This zip is split over several files, which is not supported. Make one single .zip file.");
  const hasLocator64 = eocd >= 20 && tv.getUint32(eocd - 20, true) === SIG_EOCD64_LOCATOR;
  if (hasLocator64 || count === 0xffff || dirSize === 0xffffffff || dirOffset === 0xffffffff) return unsupported("This zip uses the very-large-file format (Zip64), which is not supported. Make smaller zips.");
  if (count > limits.maxEntries * 2 + 50) return { ok: false, problem: `This zip has ${count} entries; the limit is ${limits.maxEntries} files. Remove files you do not need.` };
  if (dirOffset + dirSize > eocdAbs) return damaged("its file list is out of place");
  if (dirSize > MAX_FILE_LIST_BYTES) return damaged("its file list is far too long");

  const dir = await bytesOf(blob, dirOffset, dirOffset + dirSize);
  const dv = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
  const decoder = new TextDecoder("utf-8");
  type Raw = { rawName: string; name: string; flags: number; method: number; crc: number; compressed: number; size: number; offset: number; nameLength: number };
  const raws: Raw[] = [];
  let cursor = 0;
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > dir.length || dv.getUint32(cursor, true) !== SIG_CENTRAL) return damaged("its file list is broken");
    const nameLength = dv.getUint16(cursor + 28, true);
    const extraLength = dv.getUint16(cursor + 30, true);
    const commentLength = dv.getUint16(cursor + 32, true);
    const end = cursor + 46 + nameLength + extraLength + commentLength;
    if (end > dir.length) return damaged("a file entry is cut off");
    const raw: Raw = {
      rawName: decoder.decode(dir.subarray(cursor + 46, cursor + 46 + nameLength)),
      name: "",
      flags: dv.getUint16(cursor + 8, true),
      method: dv.getUint16(cursor + 10, true),
      crc: dv.getUint32(cursor + 16, true),
      compressed: dv.getUint32(cursor + 20, true),
      size: dv.getUint32(cursor + 24, true),
      offset: dv.getUint32(cursor + 42, true),
      nameLength,
    };
    if (raw.compressed === 0xffffffff || raw.size === 0xffffffff || raw.offset === 0xffffffff) return unsupported("This zip uses the very-large-file format (Zip64), which is not supported. Make smaller zips.");
    raws.push(raw);
    cursor = end;
  }
  if (cursor !== dir.length) return damaged("its file list has the wrong length");

  // names: safety first, before anything is looked at
  for (const e of raws) {
    if (e.rawName.length > limits.maxNameLength) return { ok: false, problem: `The zip contains a file with a name that is ${e.rawName.length} characters long; the limit is ${limits.maxNameLength}.` };
    const cleaned = cleanEntryName(e.rawName);
    if ("unsafe" in cleaned) return { ok: false, problem: `The zip contains a file called "${e.rawName.slice(0, 80)}" that is not allowed: ${cleaned.unsafe}. Make the zip again from a normal folder.` };
    e.name = cleaned.name;
  }

  const skipped: string[] = [];
  const files = raws.filter((e) => {
    if (e.name.endsWith("/")) return false;
    if (isLeftover(e.name)) {
      skipped.push(e.name);
      return false;
    }
    return true;
  });
  if (files.length > limits.maxEntries) return { ok: false, problem: `This zip has ${files.length} files; the limit is ${limits.maxEntries}. Split them over several zips.` };

  const seen = new Map<string, string>();
  for (const e of files) {
    const key = e.name.toLowerCase();
    const other = seen.get(key);
    if (other !== undefined) return { ok: false, problem: other === e.name ? `The zip contains "${e.name}" twice.` : `The zip contains "${other}" and "${e.name}", which differ only by capital letters. Rename or remove one of them.` };
    seen.set(key, e.name);
  }

  // sizes: declared limits, before anything is opened
  let total = 0;
  for (const e of files) {
    if (e.flags & 1) return { ok: false, problem: `"${e.name}" is password-protected, which is not supported. Make the zip again without a password.` };
    if (e.method !== 0 && e.method !== 8) return unsupported(`"${e.name}" uses a compression method that is not supported. Make the zip again with normal (deflate) compression.`);
    if (e.size > limits.maxEntryBytes) return { ok: false, problem: `"${e.name}" is ${sizeWords(e.size)}; the limit for one file is ${sizeWords(limits.maxEntryBytes)}. Trim or compress that clip first.` };
    if (e.method === 0 && e.compressed !== e.size) return damaged(`the size of "${e.name}" does not add up`);
    if (e.size > limits.ratioFloorBytes && e.compressed > 0 && e.size / e.compressed > limits.maxInflateRatio) return { ok: false, problem: `"${e.name}" expands more than ${limits.maxInflateRatio} times when opened, which looks like a zip bomb. Remove that file.` };
    if (e.size > 0 && e.compressed === 0) return damaged(`"${e.name}" has no data`);
    total += e.size;
    if (total > limits.maxTotalBytes) return { ok: false, problem: `Everything in this zip adds up to more than ${mb(limits.maxTotalBytes)} when opened. Split it over several zips.` };
  }

  // where each entry sits: inside the file, before the file list, and no two on the same bytes. The least an entry can
  // take is its 30-byte header, its name and its data; a longer local "extra" field only makes it take more.
  const located = files.map((e) => ({ e, start: e.offset, least: e.offset + 30 + e.nameLength + e.compressed }));
  const byStart = [...located].sort((a, b) => a.start - b.start);
  for (let i = 0; i < byStart.length; i++) {
    if (byStart[i].least > dirOffset) return damaged(`"${byStart[i].e.name}" is cut off`);
    if (i > 0 && byStart[i].start < byStart[i - 1].least) return damaged("two files share the same bytes");
  }
  const limitOf = new Map<Raw, number>();
  byStart.forEach((x, i) => limitOf.set(x.e, i + 1 < byStart.length ? byStart[i + 1].start : dirOffset));

  const entries: BlobZipEntry[] = files.map((e) => ({
    name: e.name,
    method: e.method as 0 | 8,
    compressedSize: e.compressed,
    size: e.size,
    crc32: e.crc,
    headerOffset: e.offset,
    dataLimit: limitOf.get(e) ?? dirOffset,
  }));

  // "compress this folder" wraps everything in one folder
  let wrapper = "";
  if (entries.length > 0 && entries.every((e) => e.name.includes("/"))) {
    const first = entries[0].name.slice(0, entries[0].name.indexOf("/") + 1);
    if (entries.every((e) => e.name.startsWith(first))) wrapper = first;
  }
  return { ok: true, entries, skipped, wrapper };
}

// ---- reading one file --------------------------------------------------------------------------------------------------

export interface BlobZipReadOptions {
  /** Check the file's CRC-32. Default: yes for files up to 16 MiB, no above (a big stored clip is only sliced, not read). */
  verify?: boolean;
  /** A tighter size cap than the limits' `maxEntryBytes`. */
  maxBytes?: number;
  /** The Blob's MIME type, such as "image/jpeg". */
  type?: string;
}

/**
 * One file of the zip as a Blob. A stored file is a slice of the zip, not a copy. A deflated file is inflated as a stream
 * into blobs of a few megabytes, and stopped the moment it would pass its declared size.
 */
export async function readBlobZipEntry(zip: Blob, entry: BlobZipEntry, options: BlobZipReadOptions = {}): Promise<BlobZipRead> {
  try {
    return await readEntry(zip, entry, options);
  } catch {
    return { ok: false, problem: `"${entry.name}" could not be opened (it may be damaged).` };
  }
}

async function readEntry(zip: Blob, entry: BlobZipEntry, options: BlobZipReadOptions): Promise<BlobZipRead> {
  const cap = Math.min(options.maxBytes ?? MEDIA_ZIP_LIMITS.maxEntryBytes, MEDIA_ZIP_LIMITS.maxEntryBytes);
  const bad = (what: string): BlobZipRead => ({ ok: false, problem: `"${entry.name}" is damaged (${what}).` });
  if (entry.method !== 0 && entry.method !== 8) return { ok: false, problem: `"${entry.name}" uses a compression method that is not supported.` };
  if (entry.size > cap) return { ok: false, problem: `"${entry.name}" is ${sizeWords(entry.size)}; the limit is ${sizeWords(cap)}.` };
  if (entry.headerOffset + 30 > zip.size) return bad("it cannot be found inside the zip");

  const head = await bytesOf(zip, entry.headerOffset, entry.headerOffset + 30);
  const hv = new DataView(head.buffer, head.byteOffset, head.byteLength);
  if (hv.getUint32(0, true) !== SIG_LOCAL) return bad("it cannot be found inside the zip");
  const flags = hv.getUint16(6, true);
  const nameLength = hv.getUint16(26, true);
  const extraLength = hv.getUint16(28, true);
  if (flags & 1) return { ok: false, problem: `"${entry.name}" is password-protected, which is not supported.` };
  const nameEnd = entry.headerOffset + 30 + nameLength;
  if (nameEnd > zip.size) return bad("it is cut off");
  const localName = new TextDecoder("utf-8").decode(await bytesOf(zip, entry.headerOffset + 30, nameEnd));
  if ((localName.startsWith("./") ? localName.slice(2) : localName) !== entry.name) return bad("it has two different names inside the zip");
  // with a data descriptor (bit 3) the local sizes are zero and the file list is the truth
  if ((flags & 8) === 0) {
    if (hv.getUint32(14, true) !== entry.crc32 || hv.getUint32(18, true) !== entry.compressedSize || hv.getUint32(22, true) !== entry.size) return bad("the sizes inside the zip disagree with its file list");
  }
  const dataStart = nameEnd + extraLength;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > zip.size || dataEnd > entry.dataLimit) return bad("it is cut off");

  const type = options.type ?? "";
  const stored = zip.slice(dataStart, dataEnd, type);
  if (entry.method === 0) {
    const verify = options.verify ?? entry.size <= 16 * MiB;
    if (verify) {
      const { crc, length } = await crcOfBlob(stored);
      if (length !== entry.size || crc !== entry.crc32) return bad("its contents do not match its checksum");
    }
    return { ok: true, blob: stored };
  }
  return inflateToBlob(stored, entry, type, bad);
}

async function crcOfBlob(blob: Blob): Promise<{ crc: number; length: number }> {
  const reader = blob.stream().getReader();
  let state = CRC_START;
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    state = crcUpdate(state, value);
    length += value.length;
  }
  return { crc: crcDone(state), length };
}

async function inflateToBlob(compressed: Blob, entry: BlobZipEntry, type: string, bad: (what: string) => BlobZipRead): Promise<BlobZipRead> {
  if (typeof DecompressionStream === "undefined") return { ok: false, problem: "This browser cannot open compressed zips (no DecompressionStream)." };
  const reader = compressed.stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const blobs: Blob[] = [];
  let pending: Uint8Array[] = [];
  let pendingBytes = 0;
  let produced = 0;
  let state = CRC_START;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      produced += value.length;
      if (produced > entry.size) {
        await reader.cancel().catch(() => undefined);
        return bad("it opens to more than the size the zip says");
      }
      state = crcUpdate(state, value);
      pending.push(value);
      pendingBytes += value.length;
      if (pendingBytes >= FLUSH_BYTES) {
        blobs.push(new Blob(pending as BlobPart[]));
        pending = [];
        pendingBytes = 0;
      }
    }
  } catch {
    return bad("its compressed data is broken");
  }
  if (pending.length > 0) blobs.push(new Blob(pending as BlobPart[]));
  if (produced !== entry.size) return bad("it opens to less than the size the zip says");
  if (crcDone(state) !== entry.crc32) return bad("its contents do not match its checksum");
  return { ok: true, blob: new Blob(blobs, { type }) };
}

// ---- writing ---------------------------------------------------------------------------------------------------------

export interface BlobZipInput {
  name: string;
  data: Blob | Uint8Array;
}

const encoder = new TextEncoder();

/** A name that is safe in a zip: plain relative path, no "..", no control characters, no backslashes. Never empty. */
function safeName(raw: string): string {
  const parts = raw
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\\/g, "/")
    .replace(/^[a-zA-Z]:/, "")
    .split("/")
    .filter((p) => p !== "" && p !== "." && p !== "..");
  const name = parts.join("/");
  return name === "" ? "file" : name;
}

/** `photo.jpg` taken twice (ignoring capitals) becomes `photo (2).jpg`, `photo (3).jpg`. */
function uniqueName(name: string, taken: Set<string>): string {
  if (!taken.has(name.toLowerCase())) return name;
  const slash = name.lastIndexOf("/") + 1;
  const dot = name.lastIndexOf(".");
  const stem = dot > slash ? name.slice(0, dot) : name;
  const ext = dot > slash ? name.slice(dot) : "";
  for (let n = 2; ; n++) {
    const candidate = `${stem} (${n})${ext}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

/**
 * Build a zip of stored (not compressed) files, which is what photos, clips and sounds want anyway. The result is a Blob made
 * of the entries' own Blobs plus small headers, so nothing big is copied into memory; each Blob is read once, in chunks,
 * only to work out its CRC-32.
 *
 * Names are made safe (no "..", no leading "/", no backslashes) and a repeated name gets " (2)" added, in the order given.
 * Throws an `Error` with a plain-words message when the files cannot fit a zip: more than 65,535 files, or more than 4 GiB.
 */
export async function writeBlobZip(entries: readonly BlobZipInput[]): Promise<Blob> {
  if (entries.length > 0xfffe) throw new Error("There are too many files to put in one zip.");
  const taken = new Set<string>();
  const parts: (Blob | Uint8Array)[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = uniqueName(safeName(entry.name), taken);
    taken.add(name.toLowerCase());
    const size = entry.data instanceof Blob ? entry.data.size : entry.data.length;
    if (size > 0xfffffff0) throw new Error(`"${entry.name}" is too large for a zip.`);
    const crc = entry.data instanceof Blob ? (await crcOfBlob(entry.data)).crc : crcDone(crcUpdate(CRC_START, entry.data));
    const nameBytes = encoder.encode(name);
    const head = new Uint8Array(30 + nameBytes.length);
    const hv = new DataView(head.buffer);
    hv.setUint32(0, SIG_LOCAL, true);
    hv.setUint16(4, 20, true);
    hv.setUint16(6, 0x0800, true); // names are UTF-8
    hv.setUint16(8, 0, true);
    hv.setUint16(10, 0, true);
    hv.setUint16(12, DOS_DATE, true);
    hv.setUint32(14, crc, true);
    hv.setUint32(18, size, true);
    hv.setUint32(22, size, true);
    hv.setUint16(26, nameBytes.length, true);
    head.set(nameBytes, 30);
    const dir = new Uint8Array(46 + nameBytes.length);
    const dv = new DataView(dir.buffer);
    dv.setUint32(0, SIG_CENTRAL, true);
    dv.setUint16(4, 20, true);
    dv.setUint16(6, 20, true);
    dv.setUint16(8, 0x0800, true);
    dv.setUint16(10, 0, true);
    dv.setUint16(14, DOS_DATE, true);
    dv.setUint32(16, crc, true);
    dv.setUint32(20, size, true);
    dv.setUint32(24, size, true);
    dv.setUint16(28, nameBytes.length, true);
    dv.setUint32(42, offset, true);
    dir.set(nameBytes, 46);
    parts.push(head, entry.data);
    central.push(dir);
    offset += head.length + size;
    if (offset > 0xfffffff0) throw new Error("The files add up to more than a zip can hold (4 GB). Split them over several zips.");
  }
  const dirSize = central.reduce((n, c) => n + c.length, 0);
  if (offset + dirSize > 0xfffffff0) throw new Error("The files add up to more than a zip can hold (4 GB). Split them over several zips.");
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, SIG_EOCD, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, dirSize, true);
  ev.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end] as BlobPart[], { type: "application/zip" });
}
