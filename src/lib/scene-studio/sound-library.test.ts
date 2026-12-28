import assert from "node:assert/strict";
import { readdirSync, statSync } from "node:fs";
import test from "node:test";
import { buildAiInstructions } from "./prompt.ts";
import { planSequence, withMusic } from "./sequence-plan.ts";
import {
  SCENE_STUDIO_SOUNDS,
  SCENE_STUDIO_SOUND_COUNT,
  fetchSceneStudioSound,
  getSceneStudioSound,
  isLibrarySoundId,
  resolveLibrarySound,
  sceneStudioSoundByFile,
  sceneStudioSoundTrackId,
  sceneStudioSoundUrl,
  searchSceneStudioSounds,
} from "./sound-library.ts";
import { parseScene } from "./validate.ts";

test("the built-in sound catalogue has unique safe ids and files", () => {
  assert.ok(SCENE_STUDIO_SOUND_COUNT >= 1000, `expected 1000+ sounds, got ${SCENE_STUDIO_SOUND_COUNT}`);
  assert.equal(SCENE_STUDIO_SOUNDS.length, SCENE_STUDIO_SOUND_COUNT);
  const ids = SCENE_STUDIO_SOUNDS.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length, "ids must be unique");
  assert.ok(ids.every((id) => /^sound\/[a-z0-9][a-z0-9_]*$/.test(id)), "every id must match sound/<slug>");
  const files = SCENE_STUDIO_SOUNDS.map((s) => s.file);
  assert.equal(new Set(files.map((f) => f.toLowerCase())).size, files.length, "files must be unique");
  assert.ok(files.every((f) => /^[a-z0-9][a-z0-9_]*\.(mp3|wav|ogg|m4a|flac|aac|opus)$/.test(f)), "every file must be a plain library file name");
  assert.ok(SCENE_STUDIO_SOUNDS.every((s) => s.durationSeconds === null || (s.durationSeconds > 0 && Number.isFinite(s.durationSeconds))));
});

test("every catalogue entry has a committed file of the recorded size", () => {
  const dir = new URL("../../../training/data/env-sounds/", import.meta.url);
  const onDisk = new Set(readdirSync(dir));
  assert.equal(onDisk.size, SCENE_STUDIO_SOUND_COUNT);
  for (const sound of SCENE_STUDIO_SOUNDS) {
    assert.ok(onDisk.has(sound.file), sound.id);
    assert.equal(statSync(new URL(sound.file, dir)).size, sound.bytes, sound.id);
  }
});

test("library sounds resolve by id, short id, file name and plain words", () => {
  assert.equal(getSceneStudioSound("sound/music_bgm_carefree")?.kind, "music");
  assert.equal(getSceneStudioSound("music_bgm_carefree")?.id, "sound/music_bgm_carefree");
  assert.equal(sceneStudioSoundByFile("music_bgm_carefree.mp3")?.id, "sound/music_bgm_carefree");
  assert.equal(sceneStudioSoundByFile("/some/path/music_bgm_carefree.mp3")?.id, "sound/music_bgm_carefree");
  assert.equal(isLibrarySoundId("sound/music_bgm_carefree"), true);
  assert.equal(isLibrarySoundId("sound/not-a-real-sound"), false);
  assert.equal(isLibrarySoundId("../etc/passwd"), false);
  assert.equal(resolveLibrarySound("sound/music_bgm_carefree")?.id, "sound/music_bgm_carefree");
  assert.equal(resolveLibrarySound("music_bgm_carefree.mp3")?.id, "sound/music_bgm_carefree");
  assert.equal(resolveLibrarySound("door creak")?.kind, "sound");
  assert.equal(resolveLibrarySound("cheerful background music", "music")?.kind, "music");
  assert.equal(resolveLibrarySound("footstep wood")?.id, "sound/kenney_impact_footstep_wood_000");
});

test("plain words 'rain' and 'applause' resolve to real catalogue sound ids", () => {
  const rain = resolveLibrarySound("rain");
  assert.ok(rain, "'rain' must resolve to a catalogue sound");
  assert.equal(rain.kind, "sound");
  assert.ok(SCENE_STUDIO_SOUNDS.some((s) => s.id === rain.id), `rain id ${rain.id} must exist in the catalogue`);
  assert.match(rain.id, /rain/, `rain should map to a rain sound, got ${rain.id}`);

  const applause = resolveLibrarySound("applause");
  assert.ok(applause, "'applause' must resolve to a catalogue sound");
  assert.equal(applause.kind, "sound");
  assert.ok(SCENE_STUDIO_SOUNDS.some((s) => s.id === applause.id), `applause id ${applause.id} must exist in the catalogue`);
  assert.match(applause.id, /applause/, `applause should map to an applause sound, got ${applause.id}`);
});

test("order words and unrelated phrases do not resolve to a library sound", () => {
  // "music 1" / "sound 2" belong to the scene's own upload list, never the library.
  assert.equal(resolveLibrarySound("music 1"), undefined);
  assert.equal(resolveLibrarySound("sound 2"), undefined);
  assert.equal(resolveLibrarySound("photo 1"), undefined);
  assert.equal(resolveLibrarySound(""), undefined);
  assert.equal(resolveLibrarySound("zzzzqqqq nonsense"), undefined);
  assert.equal(resolveLibrarySound("my-own-voice-note-zzzz.wav"), undefined, "an unknown upload filename must not fuzzy-match a generic voice-library word");
});

test("search ranks music for music words and effects for effect words", () => {
  const music = searchSceneStudioSounds("cheerful background music", { kind: "music", limit: 4 });
  assert.ok(music.length > 0 && music.every((s) => s.kind === "music"));
  const sfx = searchSceneStudioSounds("door creak", { kind: "sound", limit: 4 });
  assert.ok(sfx.length > 0 && sfx.every((s) => s.kind === "sound"));
  assert.ok(searchSceneStudioSounds("rain").length > 0);
  assert.equal(searchSceneStudioSounds("zzzzqqqq").length, 0);
});

test("a sequence can name library music and beat sounds in JSON", () => {
  const parsed = parseScene(JSON.stringify({
    version: "1.1",
    settings: { width: 720, height: 1280, duration: 1 },
    sequence: {
      music: "sound/music_bgm_carefree",
      beats: [
        { media: "photo 1", sound: "sound/kenney_impact_footstep_wood_000" },
        { media: "photo 2", sound: "door creak" },
      ],
    },
  }));
  assert.ok(parsed.scene, JSON.stringify(parsed.issues));
  const plan = withMusic(
    planSequence({ sequence: parsed.scene.sequence, media: parsed.scene.media, sceneDuration: 1, files: ["a.jpg", "b.jpg"] }),
    parsed.scene.sequence,
  );
  const musicClip = plan.audio.find((a) => a.role === "music");
  assert.ok(musicClip, "library music bed must be planned");
  assert.equal(musicClip.file, "music_bgm_carefree.mp3");
  assert.equal(musicClip.loop, true);
  const soundClips = plan.audio.filter((a) => a.role === "sound");
  assert.equal(soundClips.length, 2, "both beat sounds must be planned");
  assert.match(soundClips[0].file, /^kenney_impact_footstep_wood_000\.(mp3|ogg|wav)$/);
  assert.ok(plan.media.some((m) => m.file === "music_bgm_carefree.mp3" && m.kind === "music"));
  assert.equal(plan.issues.filter((i) => i.severity === "error").length, 0);
});

test("plain-word library references in a sequence also plan", () => {
  const parsed = parseScene(JSON.stringify({
    version: "1.1",
    settings: { width: 720, height: 1280, duration: 1 },
    sequence: {
      music: "cheerful background music",
      beats: [{ media: "photo 1", caption: "Morning" }],
    },
  }));
  assert.ok(parsed.scene, JSON.stringify(parsed.issues));
  const plan = withMusic(
    planSequence({ sequence: parsed.scene.sequence, media: parsed.scene.media, sceneDuration: 1, files: ["a.jpg"] }),
    parsed.scene.sequence,
  );
  assert.ok(plan.audio.some((a) => a.role === "music"), "plain-word music must plan a bed");
});

test("standalone audio tracks naming library sounds pass the validator", () => {
  const parsed = parseScene(JSON.stringify({
    version: "1.1",
    settings: { width: 720, height: 1280, duration: 8 },
    audio: [{ id: "bed", asset: "sound/music_bgm_carefree", start: 0, volume: 0.35, loop: true }],
  }));
  assert.ok(parsed.scene, JSON.stringify(parsed.issues));
  assert.equal(parsed.scene.audio[0].asset, "sound/music_bgm_carefree");
  assert.equal(parsed.scene.audio[0].loop, true);
});

test("picker track ids stay within the validator id limit and never clash", () => {
  const longest = SCENE_STUDIO_SOUNDS.reduce((a, b) => (b.id.length > a.id.length ? b : a));
  const first = sceneStudioSoundTrackId(longest);
  assert.ok(first.length <= 64, first);
  const second = sceneStudioSoundTrackId(longest, [first]);
  assert.notEqual(second, first);
  assert.ok(second.length <= 64);
});

test("licence metadata travels with every entry; attribution-required sounds say so", () => {
  for (const sound of SCENE_STUDIO_SOUNDS) {
    assert.ok(typeof sound.licence === "string" && sound.licence.length > 0, sound.id);
    if (sound.attributionRequired) {
      assert.ok(sound.attribution.length > 0, sound.id + " must carry its attribution text");
    }
  }
  assert.ok(SCENE_STUDIO_SOUNDS.some((s) => s.attributionRequired), "catalogue should contain CC BY sounds");
});

test("sound downloads come from the committed library copy and are cached", async () => {
  const sound = getSceneStudioSound("sound/music_bgm_carefree")!;
  assert.match(sceneStudioSoundUrl(sound), /\/training\/data\/env-sounds\/music_bgm_carefree\.mp3$/);
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
  }) as typeof fetch;
  try {
    const a = await fetchSceneStudioSound(sound);
    const b = await fetchSceneStudioSound(sound);
    assert.ok(a && a.size === 3);
    assert.equal(b, a, "second fetch must return the cached blob");
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("AI instructions teach the built-in sound library JSON", () => {
  const text = buildAiInstructions();
  assert.match(text, /BUILT-IN SOUND LIBRARY/);
  assert.match(text, /sound\/music_bgm_carefree/);
  assert.match(text, /"sound": "sound\/kenney_impact_footstep_wood_000"/);
  assert.match(text, /"asset": "sound\/music_bgm_carefree"/);
});

test("a sound download falls back to main when the build ref cannot serve it, and failures are not cached", async () => {
  const { clearSceneStudioSoundCache, sceneStudioSoundUrls } = await import("./sound-library.ts");
  const sound = getSceneStudioSound("sound/music_bgm_decisions")!;
  assert.ok(sound, "decisions bed must be in the catalogue");
  const urls = sceneStudioSoundUrls(sound);
  assert.ok(urls.length >= 1 && urls[urls.length - 1].includes("/main/training/data/env-sounds/music_bgm_decisions.mp3"), urls.join(" "));
  const originalFetch = globalThis.fetch;
  const seen: string[] = [];
  let failFirst = true;
  globalThis.fetch = (async (input: unknown) => {
    const url = String(input);
    seen.push(url);
    if (failFirst && !url.includes("/main/")) return new Response("nope", { status: 404 });
    if (failFirst) { failFirst = false; return new Response(new Uint8Array([9, 9]), { status: 200 }); }
    return new Response(new Uint8Array([9, 9]), { status: 200 });
  }) as typeof fetch;
  try {
    clearSceneStudioSoundCache();
    const blob = await fetchSceneStudioSound(sound);
    assert.ok(blob && blob.size === 2, "fallback to main must deliver the sound");
    // a total failure must not poison the cache: the next try downloads again
    clearSceneStudioSoundCache();
    globalThis.fetch = (async () => new Response("nope", { status: 404 })) as typeof fetch;
    assert.equal(await fetchSceneStudioSound(sound), null);
    globalThis.fetch = (async () => new Response(new Uint8Array([7]), { status: 200 })) as typeof fetch;
    const retry = await fetchSceneStudioSound(sound);
    assert.ok(retry && retry.size === 1, "retry after failure must download, not return cached null");
  } finally {
    globalThis.fetch = originalFetch;
    clearSceneStudioSoundCache();
  }
});
