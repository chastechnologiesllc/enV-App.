import test from "node:test";
import assert from "node:assert/strict";
import {
  createProject,
  duplicateProject,
  parseProjectBundle,
  serializeProjectBundle,
  touchProject,
  validateProject,
} from "./project.ts";
import type { MusicProject, TrackSettings } from "./project.ts";

function fullTrack(): TrackSettings {
  return {
    id: "track-1",
    name: "Vocals",
    volume: 110,
    muted: false,
    solo: true,
    pan: -0.25,
    eqLowDb: 2,
    eqMidDb: -1,
    eqHighDb: 3.5,
    clips: [
      {
        id: "clip-1",
        sourceId: "stem-vocals",
        startSeconds: 4,
        offsetSeconds: 1.5,
        durationSeconds: 8,
        fadeInSeconds: 0.5,
        fadeOutSeconds: 1,
        gainDb: -3,
      },
    ],
  };
}

function fullProject(): MusicProject {
  return createProject({
    id: "project-1",
    name: "Midnight Demo",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
    sourceName: "song.mp3",
    sourceDurationSeconds: 213.4,
    tempo: 1.1,
    pitchSemitones: -2,
    masterVolume: 90,
    loop: { enabled: true, startSeconds: 10, endSeconds: 26 },
    metronomeBpm: 128,
    lyrics: "la la",
    separationMode: "2",
    tracks: [fullTrack()],
    synthPattern: { steps: [1, 0, 1, 0], waveform: "sawtooth" },
  });
}

test("createProject fills defaults, generates ids and matching timestamps", () => {
  const project = createProject();
  assert.equal(project.schemaVersion, 1);
  assert.equal(project.name, "Untitled project");
  assert.equal(project.sourceName, null);
  assert.equal(project.sourceDurationSeconds, null);
  assert.equal(project.tempo, 1);
  assert.equal(project.pitchSemitones, 0);
  assert.equal(project.masterVolume, 100);
  assert.deepEqual(project.loop, { enabled: false, startSeconds: 0, endSeconds: 0 });
  assert.equal(project.metronomeBpm, 120);
  assert.equal(project.lyrics, "");
  assert.equal(project.separationMode, "4");
  assert.deepEqual(project.tracks, []);
  assert.equal(project.synthPattern, null);
  assert.ok(project.id.length > 0);
  assert.equal(project.createdAt, project.updatedAt);
  assert.ok(!Number.isNaN(Date.parse(project.createdAt)));
  assert.notEqual(createProject().id, project.id);
});

test("createProject applies partial fields and clamps out-of-range values", () => {
  const project = createProject({ name: "  Song  ", tempo: 99, masterVolume: -5 });
  assert.equal(project.name, "Song");
  assert.equal(project.tempo, 1.5);
  assert.equal(project.masterVolume, 0);
  // Structurally invalid partials fall back to defaults instead of throwing.
  const fallback = createProject({ name: "Kept", tempo: Number.NaN });
  assert.equal(fallback.name, "Kept");
  assert.equal(fallback.tempo, 1);
});

test("validateProject round-trips a full project unchanged", () => {
  const project = fullProject();
  const result = validateProject(JSON.parse(JSON.stringify(project)) as unknown);
  assert.ok(result.ok);
  assert.deepEqual(result.project, project);
});

test("validateProject clamps numbers to their ranges", () => {
  const result = validateProject({
    tempo: 0.1,
    pitchSemitones: 99,
    masterVolume: 999,
    metronomeBpm: 1000,
    loop: { enabled: true, startSeconds: 30, endSeconds: 10 },
    tracks: [
      {
        volume: 999,
        pan: -42,
        eqLowDb: -99,
        eqMidDb: 99,
        eqHighDb: 16,
        clips: [
          {
            startSeconds: -1,
            offsetSeconds: -2,
            durationSeconds: 4,
            fadeInSeconds: 3,
            fadeOutSeconds: 3,
            gainDb: 99,
          },
        ],
      },
    ],
  });
  assert.ok(result.ok);
  const p = result.project;
  assert.equal(p.tempo, 0.5);
  assert.equal(p.pitchSemitones, 12);
  assert.equal(p.masterVolume, 125);
  assert.equal(p.metronomeBpm, 300);
  assert.deepEqual(p.loop, { enabled: true, startSeconds: 30, endSeconds: 30 });
  const track = p.tracks[0]!;
  assert.equal(track.volume, 150);
  assert.equal(track.pan, -1);
  assert.equal(track.eqLowDb, -15);
  assert.equal(track.eqMidDb, 15);
  assert.equal(track.eqHighDb, 15);
  const clip = track.clips[0]!;
  assert.equal(clip.startSeconds, 0);
  assert.equal(clip.offsetSeconds, 0);
  // Fades scaled proportionally so fadeIn + fadeOut == duration.
  assert.equal(clip.fadeInSeconds, 2);
  assert.equal(clip.fadeOutSeconds, 2);
  assert.equal(clip.gainDb, 24);
});

test("validateProject migrates legacy projects and drops unknown fields", () => {
  const result = validateProject({
    name: "Old save",
    separationMode: 2,
    bogusTopLevel: true,
    tracks: [{ name: "Drums", bogusTrackField: 1, clips: [{ durationSeconds: 2, bogusClipField: "x" }] }],
  });
  assert.ok(result.ok);
  const p = result.project;
  assert.equal(p.schemaVersion, 1);
  assert.equal(p.name, "Old save");
  assert.equal(p.separationMode, "2");
  assert.equal(p.tempo, 1);
  assert.ok(p.id.length > 0);
  assert.ok(!("bogusTopLevel" in p));
  assert.ok(!("bogusTrackField" in p.tracks[0]!));
  assert.ok(!("bogusClipField" in p.tracks[0]!.clips[0]!));
  assert.equal(p.tracks[0]!.volume, 100);
  assert.equal(p.tracks[0]!.clips[0]!.durationSeconds, 2);
});

test("validateProject regenerates duplicate track and clip ids", () => {
  const result = validateProject({
    tracks: [
      { id: "same", clips: [{ id: "clip" }, { id: "clip" }] },
      { id: "same", clips: [] },
    ],
  });
  assert.ok(result.ok);
  const [first, second] = result.project.tracks;
  assert.equal(first!.id, "same");
  assert.notEqual(second!.id, "same");
  assert.notEqual(first!.clips[0]!.id, first!.clips[1]!.id);
});

test("validateProject rejects invalid input with errors and never throws", () => {
  const invalid: unknown[] = [
    null,
    undefined,
    42,
    "project",
    [],
    { schemaVersion: 2 },
    { schemaVersion: "1" },
    { tempo: "fast" },
    { tempo: Number.NaN },
    { pitchSemitones: Number.POSITIVE_INFINITY },
    { name: 7 },
    { createdAt: "not a date" },
    { separationMode: "3" },
    { loop: "yes" },
    { loop: { enabled: "yes" } },
    { tracks: {} },
    { tracks: [{ volume: "loud" }] },
    { tracks: [{ muted: "yes" }] },
    { tracks: [{ clips: "none" }] },
    { tracks: ["not a track"] },
    { synthPattern: () => 1 },
    { synthPattern: { cycle: null as unknown } },
  ];
  // Make the last synthPattern genuinely cyclic.
  const cyclic: Record<string, unknown> = {};
  cyclic["self"] = cyclic;
  invalid[invalid.length - 1] = { synthPattern: cyclic };

  invalid.forEach((input, index) => {
    const result = validateProject(input);
    assert.equal(result.ok, false, `expected rejection for invalid[${index}]`);
    if (!result.ok) assert.ok(result.errors.length > 0);
  });

  const hostile = {};
  Object.defineProperty(hostile, "name", {
    get() {
      throw new Error("boom");
    },
  });
  assert.equal(validateProject(hostile).ok, false);
});

test("bundle serialise/parse round-trips, and bare project JSON is accepted", () => {
  const project = fullProject();
  const bundle = serializeProjectBundle(project);
  const parsedBundle = JSON.parse(bundle) as Record<string, unknown>;
  assert.equal(parsedBundle["kind"], "env-music-studio-project");
  assert.equal(parsedBundle["schemaVersion"], 1);
  assert.ok(typeof parsedBundle["exportedAt"] === "string");

  const fromBundle = parseProjectBundle(bundle);
  assert.ok(fromBundle.ok);
  assert.deepEqual(fromBundle.project, project);

  const fromBare = parseProjectBundle(JSON.stringify(project));
  assert.ok(fromBare.ok);
  assert.deepEqual(fromBare.project, project);
});

test("parseProjectBundle rejects bad JSON, wrong kinds, non-projects and oversize input", () => {
  for (const text of [
    "not json {",
    "",
    "42",
    '"hello"',
    "[]",
    "{}",
    '{"unrelated": true}',
    '{"kind": "someone-elses-format", "project": {}}',
    '{"kind": "env-music-studio-project", "schemaVersion": 99, "project": {}}',
    '{"kind": "env-music-studio-project"}',
    '{"kind": "env-music-studio-project", "project": {"tempo": "fast"}}',
  ]) {
    const result = parseProjectBundle(text);
    assert.equal(result.ok, false, `expected rejection for ${text}`);
  }
  const oversize = `{"name": "${"x".repeat(5 * 1024 * 1024)}"}`;
  const result = parseProjectBundle(oversize);
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.errors.join(" "), /too large/);
});

test("serializeProjectBundle refuses an invalid project", () => {
  const broken = { ...fullProject(), tempo: Number.NaN };
  assert.throws(() => serializeProjectBundle(broken), /invalid project/);
});

test("touchProject bumps updatedAt immutably", () => {
  const project = fullProject();
  const touched = touchProject(project, new Date("2026-06-01T12:00:00.000Z"));
  assert.equal(touched.updatedAt, "2026-06-01T12:00:00.000Z");
  assert.equal(project.updatedAt, "2026-01-02T00:00:00.000Z");
  assert.notEqual(touched, project);
  assert.notEqual(touched.tracks, project.tracks);
  assert.notEqual(touched.tracks[0]!.clips, project.tracks[0]!.clips);
  assert.equal(touched.createdAt, project.createdAt);
});

test("duplicateProject copies deeply with a fresh id, name suffix and timestamps", () => {
  const project = fullProject();
  const copy = duplicateProject(project, new Date("2026-06-01T12:00:00.000Z"));
  assert.notEqual(copy.id, project.id);
  assert.equal(copy.name, "Midnight Demo copy");
  assert.equal(copy.createdAt, "2026-06-01T12:00:00.000Z");
  assert.equal(copy.updatedAt, "2026-06-01T12:00:00.000Z");
  assert.deepEqual(copy.tracks, project.tracks);
  assert.notEqual(copy.tracks[0], project.tracks[0]);
  assert.deepEqual(copy.synthPattern, project.synthPattern);
  assert.notEqual(copy.synthPattern, project.synthPattern);
});
