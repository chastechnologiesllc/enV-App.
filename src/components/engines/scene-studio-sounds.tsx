/**
 * The built-in sound library picker: search 1,070 sounds by what they are
 * ("door creak", "cheerful music", "rain", "whoosh"), listen, then add one to
 * the scene. Adding writes the library id into the scene JSON (an audio track
 * for music/effects, or a beat sound when a sequence is showing), so the same
 * scene works for the user, the AI Director and the native readers.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Music, Play, Plus, Search, Volume2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  SCENE_STUDIO_SOUND_COUNT,
  fetchSceneStudioSound,
  sceneStudioSoundLabel,
  searchSceneStudioSounds,
} from "@/lib/scene-studio/sound-library";
import type { SceneStudioSoundEntry } from "@/lib/scene-studio/sound-library";

const clock = (seconds: number | null): string =>
  seconds === null ? "" : `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

function KindIcon({ kind }: { kind: SceneStudioSoundEntry["kind"] }) {
  const props = { className: "size-5 shrink-0 text-muted", "aria-hidden": true } as const;
  return kind === "music" ? <Music {...props} /> : <Volume2 {...props} />;
}

export function SoundLibraryPicker({ onClose, onAdd }: {
  onClose: () => void;
  /** Add this sound to the scene (the engine writes the JSON). */
  onAdd: (sound: SceneStudioSoundEntry) => void;
}) {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<"all" | "music" | "sound" | "voice">("all");
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [addedId, setAddedId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    return () => {
      audioRef.current?.pause();
      audioRef.current = null;
    };
  }, []);

  const results = useMemo(
    () => searchSceneStudioSounds(query, kind === "all" ? { limit: 24 } : { kind, limit: 24 }),
    [query, kind],
  );

  const preview = async (sound: SceneStudioSoundEntry) => {
    if (playingId === sound.id) {
      audioRef.current?.pause();
      setPlayingId(null);
      return;
    }
    const blob = await fetchSceneStudioSound(sound).catch(() => null);
    if (!blob) return;
    const audio = audioRef.current ?? new Audio();
    audioRef.current = audio;
    audio.src = URL.createObjectURL(blob);
    audio.onended = () => setPlayingId(null);
    await audio.play().catch(() => setPlayingId(null));
    setPlayingId(sound.id);
  };

  return (
    <section role="dialog" aria-modal="true" aria-label="Built-in sounds" className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div className="max-h-[88vh] w-full max-w-lg space-y-3 overflow-y-auto rounded-t-2xl border border-border bg-surface p-4 shadow-2xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-semibold text-fg">Built-in sounds</h3>
          <span className="text-xs text-muted">{SCENE_STUDIO_SOUND_COUNT} sounds · music, effects &amp; voices</span>
          <Button size="sm" variant="ghost" className="h-9 w-9 shrink-0 p-0" aria-label="Close sounds" onClick={onClose}>
            <X className="size-5" />
          </Button>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Try “door creak”, “cheerful music”, “rain”, “whoosh”…"
            aria-label="Search sounds"
            className="h-11 w-full rounded-xl border border-border bg-surface-2 pl-9 pr-3 text-sm text-fg placeholder:text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          />
        </div>

        <div className="flex gap-1.5" role="group" aria-label="Sound type">
          {(["all", "music", "sound", "voice"] as const).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
              className={"rounded-full px-3 py-1.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent " + (kind === k ? "bg-accent text-white" : "bg-surface-2 text-muted hover:text-fg")}
            >
              {k === "all" ? "All" : k === "music" ? "Music" : k === "sound" ? "Effects" : "Voices"}
            </button>
          ))}
        </div>

        {results.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted">No built-in sound matches “{query}”. Try fewer words, or add your own file with +.</p>
        ) : (
          <ul className="space-y-1.5" aria-label="Sounds">
            {results.map((sound) => (
              <li key={sound.id} className="flex items-center gap-2 rounded-xl border border-border bg-surface-2 px-3 py-2">
                <KindIcon kind={sound.kind} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-fg" title={sound.id}>{sceneStudioSoundLabel(sound)}</p>
                  <p className="truncate text-[11px] text-muted">
                    {sound.kind === "music" ? "Music" : sound.kind === "voice" ? "Voice" : "Sound effect"}
                    {sound.durationSeconds !== null ? ` · ${clock(sound.durationSeconds)}` : ""}
                    {sound.author ? ` · ${sound.author}` : ""}
                    {sound.attributionRequired ? " · credit needed" : ""}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={playingId === sound.id ? `Stop ${sceneStudioSoundLabel(sound)}` : `Play ${sceneStudioSoundLabel(sound)}`}
                  onClick={() => void preview(sound)}
                  className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface text-fg hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  {playingId === sound.id ? <X className="size-4" /> : <Play className="size-4" />}
                </button>
                <button
                  type="button"
                  aria-label={`Add ${sceneStudioSoundLabel(sound)} to scene`}
                  onClick={() => { onAdd(sound); setAddedId(sound.id); }}
                  className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-white hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  {addedId === sound.id ? <Check className="size-4" /> : <Plus className="size-4" />}
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="text-[11px] leading-4 text-muted">
          Adding a sound writes its library name into the scene JSON, so the AI Director can use it too — for example{" "}
          <code className="text-fg">{"{ \"sound\": \"sound/music_bgm_carefree\" }"}</code> on a beat, or{" "}
          <code className="text-fg">{"{ \"asset\": \"sound/...\", \"loop\": true }"}</code> as an audio track.
        </p>
      </div>
    </section>
  );
}
