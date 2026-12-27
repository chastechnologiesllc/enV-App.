#!/usr/bin/env node
/**
 * Build the committed Scene Studio sound library from the 16-repo sound audit.
 *
 * Copies every UNIQUE sound (by MD5) from the source repositories into
 * training/data/env-sounds/ and writes a small JSON catalogue the app reads:
 * apps/shared/scene-studio/sound-library-index.json
 *
 * The audio files themselves are committed (like the converted GLBs) so users
 * and the AI Director can call them through scene JSON. Only sounds a scene
 * actually names are downloaded at runtime.
 *
 * Usage:
 *   node scripts/build-scene-studio-sounds.mjs [--source-root /path/to/repos] [--check]
 *
 * --check verifies the catalogue matches the files on disk without rewriting.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync, copyFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { join, relative, resolve } from "node:path";

const root = resolve(new URL("..", import.meta.url).pathname);
const args = process.argv.slice(2);
const check = args.includes("--check");
const sourceArg = args.find((a) => a.startsWith("--source-root="));
const SOURCE_ROOT = resolve(sourceArg ? sourceArg.slice("--source-root=".length) : "/home/ubuntu/cartoon-studio/repos");

const OUT_DIR = join(root, "training/data/env-sounds");
const INDEX_FILE = join(root, "apps/shared/scene-studio/sound-library-index.json");
const CREDITS_FILE = join(root, "apps/shared/scene-studio/SOUND-CREDITS.md");

const REPOS = [
  "stickman-video-director", "free_stick_man_video_skill", "Stickman-Studio", "stickman-skill",
  "anime", "two.js", "konva", "GSAP", "zdog", "three.js", "lottie-web", "motion-canvas",
  "matter-js", "p5.js", "remotion", "hyperframes",
];
const EXTS = new Set([".mp3", ".wav", ".ogg", ".m4a", ".flac", ".aac", ".opus"]);

// Files that exist only to break or stress audio decoders. They are not sounds
// a user would ever want in a video, so they stay out of the library.
const EXCLUDE_BASENAMES = new Set([
  "problematic-fragmented.m4a", "mp3-mpeg25.mp3", "mp3-infosection.mp3",
  "syncsafe-id3.mp3", "vbr.mp3", "mp3-f32-audio.mp3", "wave-format-extensible.wav",
  "tone-1k-60s.wav", "sine.wav", "sine-wave.wav", "square-wave.wav", "22khz.wav",
  "audio-48000hz.wav", "chirp.wav", "infinite-audio.mp3", "podcasted-reference.wav",
  "podcasted.wav", "pointfive.wav", "one.wav", "new.wav", "reference.wav",
  "sample.aac", "sample.flac", "sample3.aac", "junk.wav",
]);

// Finished-video mixes and masters are not reusable sounds: they already
// contain voice + music + effects baked together. Excluded outright so no
// catalogue entry labelled "music" is secretly a finished mix.
const EXCLUDE_PATH_MARKERS = [
  "/channel_analysis/videos/", "final_master_audio", "audio_master_20s",
  "narration-unchanged", "/midas-replay-v1/audio/",
  "/projects/mystery_333am/scene/audio.mp3", "/projects/mystery_333am/audio/bed_sfx.wav",
  "/projects/comicron_60s_full/assets/master_audio_65s.mp3",
  "/projects/video_20s_dialogue/assets/voice_track_20s.mp3",
  "/audio-editing-archive/outputs/", "/performance-seed-v3/audio/music.wav",
  "/performance-rain-v3/01-rain/stems/music.wav",
];

const slug = (v) => v.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "sound";
const md5Of = (file) => createHash("md5").update(readFileSync(file)).digest("hex");
const sha256Of = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");

function probeDuration(file) {
  try {
    const out = execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "json", file], { encoding: "utf8", timeout: 30000 });
    const d = JSON.parse(out)?.format?.duration;
    const n = Number(d);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 1000) / 1000 : null;
  } catch { return null; }
}

function* walk(dir) {
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    if (name.name === "node_modules" || name.name === ".git") continue;
    const p = join(dir, name.name);
    if (name.isDirectory()) yield* walk(p);
    else if (name.isFile()) yield p;
  }
}

// ---- Director catalogue (verified licence/author/duration/tags per sound) ----
const directorCatalog = new Map();
{
  const catFile = join(SOURCE_ROOT, "stickman-video-director/skills/directing-stickman-videos/assets/b-audio-library/catalog.json");
  if (existsSync(catFile)) {
    const cat = JSON.parse(readFileSync(catFile, "utf8"));
    for (const a of cat.assets ?? []) {
      if (a.sha256) directorCatalog.set(a.sha256, a);
      if (a.original_sha256) directorCatalog.set(a.original_sha256, a);
    }
  }
}

// ---- pack / licence rules by source path -------------------------------------
function packOf(repo, relPath) {
  const parts = relPath.split("/");
  if (repo === "stickman-video-director") {
    const i = parts.indexOf("audio");
    if (i >= 0 && parts[i + 1]) return slug(parts[i + 1]);
    return "stickman-director";
  }
  if (repo === "stickman-skill") return "stickman-skill-sfx";
  if (repo === "hyperframes") {
    if (relPath.includes("/sfx/")) return "hyperframes-sfx";
    return "hyperframes";
  }
  if (repo === "free_stick_man_video_skill") return "explainer-video";
  if (repo === "three.js") return "threejs-demos";
  if (repo === "p5.js") return "p5js-demos";
  if (repo === "remotion") {
    if (relPath.includes("remotion-media")) return "remotion-media";
    if (relPath.includes("template-recorder")) return "remotion-recorder";
    return "remotion";
  }
  return slug(repo);
}

const PACK_LICENSE = {
  "stickman-skill-sfx": { id: "CC0-1.0", attributionRequired: false, note: "Kenney RPG Audio / Impact Sounds (CC0)" },
  "hyperframes-sfx": { id: "Pixabay License", attributionRequired: false, note: "HyperFrames SFX pack (Pixabay Content License)" },
  "explainer-video": { id: "unknown", attributionRequired: false, note: "Source repo has no licence file; verify before commercial redistribution" },
  "threejs-demos": { id: "MIT", attributionRequired: false, note: "three.js example sounds (MIT)" },
  "p5js-demos": { id: "unknown", attributionRequired: false, note: "p5.js manual-test example sounds; verify before commercial redistribution" },
  "remotion": { id: "unknown", attributionRequired: false, note: "Remotion example/brand audio; verify before commercial redistribution" },
  "remotion-media": { id: "unknown", attributionRequired: false, note: "Remotion media example sounds; verify before commercial redistribution" },
  "remotion-recorder": { id: "unknown", attributionRequired: false, note: "Remotion recorder template audio; verify before commercial redistribution" },
  "hyperframes": { id: "Apache-2.0", attributionRequired: false, note: "HyperFrames repo audio (Apache-2.0 repo licence; per-file rights may differ)" },
};

// ---- kind classification -------------------------------------------------------
const MUSIC_WORDS = /(music|bgm|song|theme|soundtrack|instrumental|melody|lofi|score|beat|track|loop|utop|nature|dance|rhodes)/i;
const VOICE_WORDS = /(voice|narrat|dialogue|podcast|speech|memo|record(ing)?|whatsapp|vo-note)/i;
const TEST_WORDS = /(test|example|demo|sample|dummy|placeholder|lorem)/i;

function classify({ pack, repo, relPath, base, duration, director }) {
  const text = `${pack} ${relPath} ${base}`.toLowerCase();
  const stem = base.replace(/\.[^.]+$/, "").toLowerCase();
  // Finished mixes / demo beds kept for reference: reusable as a one-shot
  // bed, but they are NOT clean looping music tracks, so never label music.
  if (/master|mix|voice_track|bed_sfx|foley/.test(stem)) return "sound";
  if (pack === "explainer-video" && /projects\//.test(relPath)) return "sound";
  if (/player-example|example\/src\/resources|music-visualization/.test(relPath)) return "sound";
  if (director) {
    if (director.kind === "music") return "music";
    if (director.kind === "stinger") return "sound";
    return "sound";
  }
  if (pack === "stickman-skill-sfx" || pack === "hyperframes-sfx") return "sound";
  if (base.startsWith("bgm") || base.startsWith("bgm-") || /\/music\//.test(relPath)) return "music";
  if (MUSIC_WORDS.test(text) && (duration === null || duration >= 8)) return "music";
  if (VOICE_WORDS.test(text)) return "voice";
  if (duration !== null && duration >= 40) return "music";
  if (duration !== null && duration >= 6 && VOICE_WORDS.test(text)) return "voice";
  return "sound";
}

function tagsFor({ pack, relPath, base, director, kind }) {
  const words = new Set();
  const add = (s) => { for (const w of String(s).toLowerCase().split(/[^a-z0-9]+/)) if (w.length > 1 && !/^\d+$/.test(w)) words.add(w); };
  add(pack); add(base.replace(/\.[^.]+$/, ""));
  if (director?.tags) for (const t of director.tags) add(t);
  if (director?.category) add(director.category);
  // folder words carry a lot of meaning (kenney-impact, owlish-home, ...)
  for (const part of relPath.split("/")) add(part);
  words.add(kind);
  if (kind === "music") { words.add("background"); words.add("music"); }
  if (kind === "sound") words.add("sfx");
  return [...words].sort().slice(0, 24);
}

// ---- collect unique sounds ------------------------------------------------------
if (!existsSync(SOURCE_ROOT)) throw new Error(`Source repos not found: ${SOURCE_ROOT}`);
const byMd5 = new Map();
let totalFiles = 0;
for (const repo of REPOS) {
  const repoDir = join(SOURCE_ROOT, repo);
  if (!existsSync(repoDir)) continue;
  for (const file of walk(repoDir)) {
    const ext = file.slice(file.lastIndexOf(".")).toLowerCase();
    if (!EXTS.has(ext)) continue;
    const base = file.slice(file.lastIndexOf("/") + 1);
    if (EXCLUDE_BASENAMES.has(base.toLowerCase())) continue;
    if (base.startsWith("._")) continue; // macOS resource forks
    if (statSync(file).size < 1024) continue; // placeholders / broken downloads, not sounds
    const relSlash = `/${relative(repoDir, file).split("\\").join("/")}`;
    if (EXCLUDE_PATH_MARKERS.some((m) => relSlash.includes(m))) continue;
    totalFiles++;
    const md5 = md5Of(file);
    const relPath = relative(repoDir, file);
    const existing = byMd5.get(md5);
    const cand = { repo, relPath, file, ext };
    if (!existing) { byMd5.set(md5, cand); continue; }
    // Prefer the Director library copy (it carries verified metadata).
    const score = (c) => (c.repo === "stickman-video-director" && c.relPath.includes("b-audio-library") ? 0 : c.repo === "stickman-skill" ? 1 : c.repo === "hyperframes" && c.relPath.includes("/sfx/") ? 2 : 3);
    if (score(cand) < score(existing)) byMd5.set(md5, cand);
  }
}

const uniques = [...byMd5.entries()].map(([md5, c]) => ({ md5, ...c })).sort((a, b) => a.file.localeCompare(b.file));
console.log(`Scanned ${totalFiles} sound files; ${uniques.length} unique (after dedupe + test-fixture exclusion).`);

// ---- build catalogue entries -----------------------------------------------------
const usedIds = new Set();
const entries = [];
let totalBytes = 0;
for (const u of uniques) {
  const sha256 = sha256Of(u.file);
  const director = directorCatalog.get(sha256) ?? null;
  const pack = packOf(u.repo, u.relPath);
  const base = u.file.slice(u.file.lastIndexOf("/") + 1);
  const duration = director?.duration ?? probeDuration(u.file);
  const kind = classify({ pack, repo: u.repo, relPath: u.relPath, base, duration, director });
  const stem = slug(base.replace(/\.[^.]+$/, ""));
  let id = `sound/${slug(pack)}_${stem}`;
  if (usedIds.has(id)) {
    let n = 2;
    while (usedIds.has(`${id}_${n}`)) n++;
    id = `${id}_${n}`;
  }
  usedIds.add(id);
  const bytes = statSync(u.file).size;
  totalBytes += bytes;
  const lic = director?.license
    ? { id: director.license.id ?? "unknown", attributionRequired: !!director.license.attribution_required, attribution: director.license.attribution ?? "", url: director.license.url ?? "" }
    : { ...(PACK_LICENSE[pack] ?? { id: "unknown", attributionRequired: false, note: "" }), attribution: "", url: "" };
  entries.push({
    id,
    file: `${id.slice("sound/".length)}${u.ext}`,
    kind,
    pack,
    sourceRepo: u.repo,
    sourcePath: u.relPath,
    format: u.ext.slice(1),
    bytes,
    durationSeconds: duration,
    loop: kind === "music",
    words: tagsFor({ pack, relPath: u.relPath, base, director, kind }),
    title: director?.title ?? base.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim(),
    author: director?.author ?? "",
    licence: lic.id,
    attributionRequired: lic.attributionRequired,
    attribution: lic.attribution || lic.note || "",
    sourceUrl: director?.source_url ?? "",
    sha256,
    md5: u.md5,
  });
}
entries.sort((a, b) => a.id.localeCompare(b.id));

// ---- copy files -------------------------------------------------------------------
if (!check) {
  mkdirSync(OUT_DIR, { recursive: true });
  const wanted = new Set(entries.map((e) => e.file));
  // remove stale files from earlier builds
  for (const name of readdirSync(OUT_DIR)) {
    if (/\.(mp3|wav|ogg|m4a|flac|aac|opus)$/i.test(name) && !wanted.has(name)) {
      unlinkSync(join(OUT_DIR, name));
    }
  }
  for (const e of entries) {
    const src = join(SOURCE_ROOT, e.sourceRepo, e.sourcePath);
    const dest = join(OUT_DIR, e.file);
    if (!existsSync(dest) || statSync(dest).size !== e.bytes) copyFileSync(src, dest);
  }
}

const byKind = {}, byPack = {}, byLicence = {};
for (const e of entries) {
  byKind[e.kind] = (byKind[e.kind] ?? 0) + 1;
  byPack[e.pack] = (byPack[e.pack] ?? 0) + 1;
  byLicence[e.licence] = (byLicence[e.licence] ?? 0) + 1;
}
const indexDoc = {
  version: 1,
  generatedFrom: "16-repo sound audit (stickman-video-director, stickman-skill, hyperframes, explainer-video, three.js, p5.js, remotion, ...)",
  generatedOn: "2026-12-27",
  recordCount: entries.length,
  totalBytes,
  totalFilesScanned: totalFiles,
  kinds: byKind,
  packs: byPack,
  licences: byLicence,
  notes: [
    "Exact duplicates (same MD5) are stored once; the preferred copy is the Director library copy when present.",
    "Decoder stress-test fixtures (problematic fragments, sine tones, MPEG-2.5 samples) are excluded.",
    "kind music files loop by default (loop: true); sound files are one-shots; voice files are recordings.",
    "Licence and attribution travel with each entry. CC BY music and CC BY effects require the attribution text in the finished video credits.",
    "Files live in training/data/env-sounds/ and are committed like the converted GLBs; the app downloads only the sounds a scene names.",
  ],
  lookup: entries,
};

const indexText = JSON.stringify(indexDoc, null, 2) + "\n";
if (check) {
  const current = existsSync(INDEX_FILE) ? readFileSync(INDEX_FILE, "utf8") : null;
  if (current !== indexText) throw new Error(`Sound catalogue is stale: ${relative(root, INDEX_FILE)} (run: npm run build:scene-studio-sounds)`);
  // verify every catalogued file exists with the right size
  let missing = 0;
  for (const e of entries) {
    const p = join(OUT_DIR, e.file);
    if (!existsSync(p) || statSync(p).size !== e.bytes) { missing++; console.error(`MISSING/MISMATCH: ${e.file}`); }
  }
  if (missing) throw new Error(`${missing} sound file(s) missing or size-mismatched in ${relative(root, OUT_DIR)}`);
  console.log(`Sound catalogue checked: ${entries.length} sounds, ${(totalBytes / 1024 / 1024).toFixed(1)} MB, all files present.`);
} else {
  mkdirSync(join(INDEX_FILE, ".."), { recursive: true });
  writeFileSync(INDEX_FILE, indexText);

  // ---- credits file (CC BY attribution that must travel) ----
  const needsCredit = entries.filter((e) => e.attributionRequired);
  const lines = [
    "# Scene Studio sound credits",
    "",
    "These sounds ship with Scene Studio. Each recording keeps its own licence; the catalogue entry for a sound carries its licence, author and attribution text.",
    "Copy the attribution for any CC BY sound you actually use into your finished video's description or credits, and note the edits you made (trimming, fades, volume, ducking, looping, synchronization).",
    "",
    `Sounds requiring attribution: ${needsCredit.length} of ${entries.length}.`,
    "",
  ];
  for (const e of needsCredit) {
    lines.push(`## ${e.title} — \`${e.id}\``, "");
    if (e.attribution) lines.push(e.attribution, "");
    lines.push(`Licence: ${e.licence}${e.sourceUrl ? ` · Source: ${e.sourceUrl}` : ""}`, "");
  }
  lines.push("## All other sounds", "", "CC0, Pixabay-licensed and MIT sounds need no attribution, though crediting the author is appreciated. Sounds marked licence `unknown` came from example/demo folders whose source repos carry no per-file licence; verify rights before commercial redistribution.", "");
  writeFileSync(CREDITS_FILE, lines.join("\n"));
  console.log(`Sound library built: ${entries.length} sounds, ${(totalBytes / 1024 / 1024).toFixed(1)} MB in ${relative(root, OUT_DIR)}`);
  console.log(`Kinds: ${JSON.stringify(byKind)}`);
  console.log(`Licences: ${JSON.stringify(byLicence)}`);
}
