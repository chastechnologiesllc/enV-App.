/**
 * Music Studio project model: creation, validation/migration, and import/export bundles.
 *
 * A project is plain JSON data (no audio buffers; source audio is referenced by name/duration
 * only), so it can live in IndexedDB, be exported as a file, and be diffed in tests.
 * `synthPattern` is opaque instrument state owned by the synth UI; this module only guarantees
 * it stays JSON-serialisable.
 *
 * Validation policy: missing fields are filled with defaults (legacy projects migrate forward),
 * finite numbers outside their range are clamped, unknown fields are dropped, and present-but-
 * wrong-typed or non-finite values are reported as errors. Nothing here throws on bad input
 * except `serializeProjectBundle`, which refuses to export an invalid project.
 */

export type ClipEdit = {
  id: string;
  sourceId: string;
  startSeconds: number;
  offsetSeconds: number;
  durationSeconds: number;
  fadeInSeconds: number;
  fadeOutSeconds: number;
  gainDb: number;
};

export type TrackSettings = {
  id: string;
  name: string;
  volume: number;
  muted: boolean;
  solo: boolean;
  pan: number;
  eqLowDb: number;
  eqMidDb: number;
  eqHighDb: number;
  clips: ClipEdit[];
};

export type MusicProject = {
  schemaVersion: 1;
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  sourceName: string | null;
  sourceDurationSeconds: number | null;
  tempo: number;
  pitchSemitones: number;
  masterVolume: number;
  loop: { enabled: boolean; startSeconds: number; endSeconds: number };
  metronomeBpm: number;
  lyrics: string;
  separationMode: "2" | "4";
  tracks: TrackSettings[];
  synthPattern: unknown | null;
};

const BUNDLE_KIND = "env-music-studio-project";
const MAX_BUNDLE_CHARS = 5 * 1024 * 1024;
const MAX_SYNTH_PATTERN_CHARS = 2 * 1024 * 1024;
const MAX_TRACKS = 256;
const MAX_CLIPS_PER_TRACK = 4096;
const MAX_ERRORS = 50;
const DEFAULT_NAME = "Untitled project";

const KNOWN_PROJECT_KEYS = [
  "schemaVersion", "id", "name", "createdAt", "updatedAt", "sourceName", "sourceDurationSeconds",
  "tempo", "pitchSemitones", "masterVolume", "loop", "metronomeBpm", "lyrics", "separationMode",
  "tracks", "synthPattern",
] as const;

let fallbackIdCounter = 0;

function newId(): string {
  const cryptoObject = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (cryptoObject && typeof cryptoObject.randomUUID === "function") {
    try {
      return cryptoObject.randomUUID();
    } catch {
      // Fall through to the non-cryptographic fallback (e.g. insecure context).
    }
  }
  fallbackIdCounter += 1;
  const random = Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, "0");
  return `project-${Date.now().toString(36)}-${fallbackIdCounter.toString(36)}-${random}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function pushError(errors: string[], message: string): void {
  if (errors.length < MAX_ERRORS) errors.push(message);
}

function numberField(
  errors: string[], obj: Record<string, unknown>, key: string, path: string,
  fallback: number, min: number, max: number,
): number {
  const value = obj[key];
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    pushError(errors, `${path} must be a finite number.`);
    return fallback;
  }
  return clamp(value, min, max);
}

function stringField(
  errors: string[], obj: Record<string, unknown>, key: string, path: string,
  fallback: string, maxLength: number,
): string {
  const value = obj[key];
  if (value === undefined) return fallback;
  if (typeof value !== "string") {
    pushError(errors, `${path} must be a string.`);
    return fallback;
  }
  return value.length > maxLength ? value.slice(0, maxLength) : value;
}

function booleanField(
  errors: string[], obj: Record<string, unknown>, key: string, path: string, fallback: boolean,
): boolean {
  const value = obj[key];
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") {
    pushError(errors, `${path} must be a boolean.`);
    return fallback;
  }
  return value;
}

function idField(errors: string[], obj: Record<string, unknown>, key: string, path: string): string {
  const value = obj[key];
  if (value === undefined || value === "") return newId();
  if (typeof value !== "string") {
    pushError(errors, `${path} must be a string.`);
    return newId();
  }
  return value;
}

function isoField(
  errors: string[], obj: Record<string, unknown>, key: string, path: string, fallbackIso: string,
): string {
  const value = obj[key];
  if (value === undefined) return fallbackIso;
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) {
    pushError(errors, `${path} must be an ISO date-time string.`);
    return fallbackIso;
  }
  return new Date(value).toISOString();
}

/** Returns a JSON-detached copy of opaque synth state, or records an error if it cannot round-trip. */
function synthPatternField(errors: string[], obj: Record<string, unknown>): unknown | null {
  const value = obj["synthPattern"];
  if (value === undefined || value === null) return null;
  let json: string | undefined;
  try {
    json = JSON.stringify(value);
  } catch {
    json = undefined;
  }
  if (json === undefined) {
    pushError(errors, "synthPattern must be JSON-serialisable data.");
    return null;
  }
  if (json.length > MAX_SYNTH_PATTERN_CHARS) {
    pushError(errors, "synthPattern is too large to store in a project.");
    return null;
  }
  return JSON.parse(json) as unknown;
}

function validateClip(
  errors: string[], input: unknown, path: string, seenIds: Set<string>,
): ClipEdit | null {
  if (!isRecord(input)) {
    pushError(errors, `${path} must be an object.`);
    return null;
  }
  let id = idField(errors, input, "id", `${path}.id`);
  if (seenIds.has(id)) id = newId();
  seenIds.add(id);
  const durationSeconds = numberField(errors, input, "durationSeconds", `${path}.durationSeconds`, 0, 0, Number.MAX_VALUE);
  let fadeInSeconds = numberField(errors, input, "fadeInSeconds", `${path}.fadeInSeconds`, 0, 0, Number.MAX_VALUE);
  let fadeOutSeconds = numberField(errors, input, "fadeOutSeconds", `${path}.fadeOutSeconds`, 0, 0, Number.MAX_VALUE);
  const fadeTotal = fadeInSeconds + fadeOutSeconds;
  if (fadeTotal > durationSeconds) {
    // Scale both fades down proportionally so their balance survives the clamp.
    const scale = fadeTotal > 0 ? durationSeconds / fadeTotal : 0;
    fadeInSeconds *= scale;
    fadeOutSeconds *= scale;
  }
  return {
    id,
    sourceId: stringField(errors, input, "sourceId", `${path}.sourceId`, "", 500),
    startSeconds: numberField(errors, input, "startSeconds", `${path}.startSeconds`, 0, 0, Number.MAX_VALUE),
    offsetSeconds: numberField(errors, input, "offsetSeconds", `${path}.offsetSeconds`, 0, 0, Number.MAX_VALUE),
    durationSeconds,
    fadeInSeconds,
    fadeOutSeconds,
    gainDb: numberField(errors, input, "gainDb", `${path}.gainDb`, 0, -60, 24),
  };
}

function validateTrack(
  errors: string[], input: unknown, path: string, index: number, seenTrackIds: Set<string>,
): TrackSettings | null {
  if (!isRecord(input)) {
    pushError(errors, `${path} must be an object.`);
    return null;
  }
  let id = idField(errors, input, "id", `${path}.id`);
  if (seenTrackIds.has(id)) id = newId();
  seenTrackIds.add(id);

  const clips: ClipEdit[] = [];
  const rawClips = input["clips"];
  if (rawClips !== undefined) {
    if (!Array.isArray(rawClips)) {
      pushError(errors, `${path}.clips must be an array.`);
    } else if (rawClips.length > MAX_CLIPS_PER_TRACK) {
      pushError(errors, `${path}.clips has too many clips (max ${MAX_CLIPS_PER_TRACK}).`);
    } else {
      const seenClipIds = new Set<string>();
      rawClips.forEach((rawClip, clipIndex) => {
        const clip = validateClip(errors, rawClip, `${path}.clips[${clipIndex}]`, seenClipIds);
        if (clip) clips.push(clip);
      });
    }
  }

  const fallbackName = `Track ${index + 1}`;
  const name = stringField(errors, input, "name", `${path}.name`, fallbackName, 200).trim();
  return {
    id,
    name: name === "" ? fallbackName : name,
    volume: numberField(errors, input, "volume", `${path}.volume`, 100, 0, 150),
    muted: booleanField(errors, input, "muted", `${path}.muted`, false),
    solo: booleanField(errors, input, "solo", `${path}.solo`, false),
    pan: numberField(errors, input, "pan", `${path}.pan`, 0, -1, 1),
    eqLowDb: numberField(errors, input, "eqLowDb", `${path}.eqLowDb`, 0, -15, 15),
    eqMidDb: numberField(errors, input, "eqMidDb", `${path}.eqMidDb`, 0, -15, 15),
    eqHighDb: numberField(errors, input, "eqHighDb", `${path}.eqHighDb`, 0, -15, 15),
    clips,
  };
}

function validateLoop(
  errors: string[], input: unknown,
): { enabled: boolean; startSeconds: number; endSeconds: number } {
  const fallback = { enabled: false, startSeconds: 0, endSeconds: 0 };
  if (input === undefined) return fallback;
  if (!isRecord(input)) {
    pushError(errors, "loop must be an object.");
    return fallback;
  }
  const startSeconds = numberField(errors, input, "startSeconds", "loop.startSeconds", 0, 0, Number.MAX_VALUE);
  const endSeconds = numberField(errors, input, "endSeconds", "loop.endSeconds", 0, 0, Number.MAX_VALUE);
  return {
    enabled: booleanField(errors, input, "enabled", "loop.enabled", false),
    startSeconds,
    endSeconds: Math.max(endSeconds, startSeconds),
  };
}

function validateProjectAt(
  input: unknown, nowIso: string,
): { ok: true; project: MusicProject } | { ok: false; errors: string[] } {
  try {
    if (!isRecord(input)) {
      return { ok: false, errors: ["Project must be an object."] };
    }
    const errors: string[] = [];

    const schemaVersion = input["schemaVersion"];
    if (schemaVersion !== undefined && schemaVersion !== 1) {
      pushError(errors, `Unsupported schemaVersion: ${JSON.stringify(schemaVersion) ?? String(schemaVersion)} (expected 1).`);
    }

    const rawName = stringField(errors, input, "name", "name", DEFAULT_NAME, 500).trim();

    let sourceName: string | null = null;
    const rawSourceName = input["sourceName"];
    if (rawSourceName !== undefined && rawSourceName !== null) {
      sourceName = stringField(errors, input, "sourceName", "sourceName", "", 500);
    }

    let sourceDurationSeconds: number | null = null;
    const rawSourceDuration = input["sourceDurationSeconds"];
    if (rawSourceDuration !== undefined && rawSourceDuration !== null) {
      sourceDurationSeconds = numberField(
        errors, input, "sourceDurationSeconds", "sourceDurationSeconds", 0, 0, Number.MAX_VALUE,
      );
    }

    let separationMode: "2" | "4" = "4";
    const rawSeparationMode = input["separationMode"];
    if (rawSeparationMode !== undefined) {
      // Legacy saves stored the stem count as a number; migrate it.
      if (rawSeparationMode === "2" || rawSeparationMode === 2) separationMode = "2";
      else if (rawSeparationMode === "4" || rawSeparationMode === 4) separationMode = "4";
      else pushError(errors, 'separationMode must be "2" or "4".');
    }

    const tracks: TrackSettings[] = [];
    const rawTracks = input["tracks"];
    if (rawTracks !== undefined) {
      if (!Array.isArray(rawTracks)) {
        pushError(errors, "tracks must be an array.");
      } else if (rawTracks.length > MAX_TRACKS) {
        pushError(errors, `tracks has too many tracks (max ${MAX_TRACKS}).`);
      } else {
        const seenTrackIds = new Set<string>();
        rawTracks.forEach((rawTrack, index) => {
          const track = validateTrack(errors, rawTrack, `tracks[${index}]`, index, seenTrackIds);
          if (track) tracks.push(track);
        });
      }
    }

    const project: MusicProject = {
      schemaVersion: 1,
      id: idField(errors, input, "id", "id"),
      name: rawName === "" ? DEFAULT_NAME : rawName,
      createdAt: isoField(errors, input, "createdAt", "createdAt", nowIso),
      updatedAt: isoField(errors, input, "updatedAt", "updatedAt", nowIso),
      sourceName,
      sourceDurationSeconds,
      tempo: numberField(errors, input, "tempo", "tempo", 1, 0.5, 1.5),
      pitchSemitones: numberField(errors, input, "pitchSemitones", "pitchSemitones", 0, -12, 12),
      masterVolume: numberField(errors, input, "masterVolume", "masterVolume", 100, 0, 125),
      loop: validateLoop(errors, input["loop"]),
      metronomeBpm: numberField(errors, input, "metronomeBpm", "metronomeBpm", 120, 20, 300),
      lyrics: stringField(errors, input, "lyrics", "lyrics", "", Number.MAX_VALUE),
      separationMode,
      tracks,
      synthPattern: synthPatternField(errors, input),
    };

    return errors.length > 0 ? { ok: false, errors } : { ok: true, project };
  } catch {
    // Hostile input (e.g. throwing getters) must never escape validation.
    return { ok: false, errors: ["Project could not be read."] };
  }
}

/**
 * Validates unknown data into a MusicProject. Missing fields get defaults (legacy migration),
 * out-of-range finite numbers are clamped, unknown fields are dropped. Never throws.
 */
export function validateProject(
  input: unknown,
): { ok: true; project: MusicProject } | { ok: false; errors: string[] } {
  return validateProjectAt(input, new Date().toISOString());
}

/**
 * Creates a project from partial fields, filling defaults and clamping values.
 * Structurally invalid partial fields fall back to a fresh default project (keeping a valid
 * name if one was given) rather than throwing.
 */
export function createProject(partial?: Partial<MusicProject>): MusicProject {
  const nowIso = new Date().toISOString();
  const candidate: Record<string, unknown> = {
    ...(partial ?? {}),
    schemaVersion: 1,
    id: partial?.id ?? newId(),
    createdAt: partial?.createdAt ?? nowIso,
    updatedAt: partial?.updatedAt ?? partial?.createdAt ?? nowIso,
  };
  const result = validateProjectAt(candidate, nowIso);
  if (result.ok) return result.project;
  const fallback = validateProjectAt(
    {
      id: newId(),
      name: typeof partial?.name === "string" && partial.name.trim() !== "" ? partial.name : DEFAULT_NAME,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    nowIso,
  );
  // The fallback candidate is built from known-good values, so it always validates.
  if (!fallback.ok) throw new Error("Could not create a default project.");
  return fallback.project;
}

function copyProject(project: MusicProject): MusicProject {
  return {
    ...project,
    loop: { ...project.loop },
    tracks: project.tracks.map((track) => ({
      ...track,
      clips: track.clips.map((clip) => ({ ...clip })),
    })),
    // synthPattern is opaque; share the reference here, duplicateProject detaches it.
    synthPattern: project.synthPattern,
  };
}

function validDateOrNow(now: Date | undefined): Date {
  return now !== undefined && !Number.isNaN(now.getTime()) ? now : new Date();
}

/** Returns an immutable copy of the project with `updatedAt` bumped to `now` (default: now). */
export function touchProject(project: MusicProject, now?: Date): MusicProject {
  const copy = copyProject(project);
  copy.updatedAt = validDateOrNow(now).toISOString();
  return copy;
}

/** Returns a deep copy with a fresh id, " copy" appended to the name, and fresh timestamps. */
export function duplicateProject(project: MusicProject, now?: Date): MusicProject {
  const nowIso = validDateOrNow(now).toISOString();
  const copy = copyProject(project);
  copy.id = newId();
  const baseName = typeof project.name === "string" && project.name.trim() !== "" ? project.name : DEFAULT_NAME;
  copy.name = `${baseName.slice(0, 494)} copy`;
  copy.createdAt = nowIso;
  copy.updatedAt = nowIso;
  if (project.synthPattern !== null && project.synthPattern !== undefined) {
    try {
      copy.synthPattern = JSON.parse(JSON.stringify(project.synthPattern)) as unknown;
    } catch {
      copy.synthPattern = project.synthPattern;
    }
  }
  return copy;
}

/**
 * Serialises a project as an export bundle JSON string. The project is validated (and clamped)
 * first; throws if it is structurally invalid so a broken export is never written silently.
 */
export function serializeProjectBundle(project: MusicProject): string {
  const result = validateProject(project);
  if (!result.ok) {
    throw new Error(`Cannot export an invalid project: ${result.errors.join(" ")}`);
  }
  return JSON.stringify(
    {
      kind: BUNDLE_KIND,
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      project: result.project,
    },
    null,
    2,
  );
}

/**
 * Parses an exported bundle or a bare project JSON string. Rejects oversized input and
 * unrecognised shapes; never throws.
 */
export function parseProjectBundle(
  text: string,
): { ok: true; project: MusicProject } | { ok: false; errors: string[] } {
  try {
    if (typeof text !== "string") {
      return { ok: false, errors: ["Project bundle must be text."] };
    }
    if (text.length > MAX_BUNDLE_CHARS) {
      return { ok: false, errors: [`Project bundle is too large (max ${MAX_BUNDLE_CHARS} characters).`] };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return { ok: false, errors: ["Project bundle is not valid JSON."] };
    }
    if (!isRecord(parsed)) {
      return { ok: false, errors: ["Project bundle must contain a JSON object."] };
    }
    if ("kind" in parsed) {
      if (parsed["kind"] !== BUNDLE_KIND) {
        return { ok: false, errors: [`Unrecognised bundle kind: ${JSON.stringify(parsed["kind"]) ?? "unknown"}.`] };
      }
      const bundleVersion = parsed["schemaVersion"];
      if (bundleVersion !== undefined && bundleVersion !== 1) {
        return { ok: false, errors: [`Unsupported bundle schemaVersion: ${JSON.stringify(bundleVersion) ?? String(bundleVersion)} (expected 1).`] };
      }
      if (!isRecord(parsed["project"])) {
        return { ok: false, errors: ["Project bundle is missing its project object."] };
      }
      return validateProject(parsed["project"]);
    }
    // Bare project JSON: require at least one recognised field so arbitrary JSON
    // (e.g. "{}" or another app's export) is not silently imported as an empty project.
    if (!KNOWN_PROJECT_KEYS.some((key) => key in parsed)) {
      return { ok: false, errors: ["JSON does not look like a Music Studio project."] };
    }
    return validateProject(parsed);
  } catch {
    return { ok: false, errors: ["Project bundle could not be read."] };
  }
}
