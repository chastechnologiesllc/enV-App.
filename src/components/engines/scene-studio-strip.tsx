/**
 * The strip of added files that sits in the scene card directly above the + / voice / build buttons: one small tile for
 * each photo, clip, sound or other file, in the order the story will use them, each labelled with the name the story
 * calls it ("Photo 3", "Clip 1", "Music 1"). Tap a tile to see or play it bigger; the x removes it.
 *
 * Tiles show a tiny picture made by the file probe (never the full-size file), so a hundred photos stay light.
 */
import { useEffect, useState } from "react";
import { FileText, Film, Music, Sparkles, X, Mic, Volume2 } from "lucide-react";
import type { MediaKind } from "@/lib/scene-studio/media-types";
import { sceneStudioSoundByFile, sceneStudioSoundUrl } from "@/lib/scene-studio/sound-library";

export interface StripItem {
  name: string;
  /** What the story calls it: "Photo 3". Empty for a file the story cannot use. */
  label: string;
  kind: MediaKind | "file";
  bytes: number;
  /** A small picture of it (object URL). */
  thumb?: string;
  /** Seconds, for clips and sounds. */
  duration?: number;
  /** A built-in library sound named by the scene (not an upload): plays from the library URL and is removed from the JSON. */
  library?: boolean;
}

const WORDS: Record<MediaKind, [string, string]> = {
  image: ["photo", "photos"],
  video: ["clip", "clips"],
  music: ["music", "music"],
  sound: ["sound", "sounds"],
  voice: ["voice note", "voice notes"],
};

const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

const sizeWords = (bytes: number): string => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(bytes >= 10485760 ? 0 : 1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/** "20 photos · 2 clips · music". */
function stripSummary(items: readonly StripItem[]): string {
  const counts = new Map<StripItem["kind"], number>();
  for (const item of items) counts.set(item.kind, (counts.get(item.kind) ?? 0) + 1);
  const parts: string[] = [];
  for (const kind of ["image", "video", "music", "voice", "sound"] as const) {
    const n = counts.get(kind);
    if (n) parts.push(`${n} ${WORDS[kind][n === 1 ? 0 : 1]}`);
  }
  const other = counts.get("file");
  if (other) parts.push(`${other} other ${other === 1 ? "file" : "files"}`);
  return parts.join(" · ");
}

function KindIcon({ kind }: { kind: StripItem["kind"] }) {
  const props = { className: "size-6 text-muted", "aria-hidden": true } as const;
  if (kind === "video") return <Film {...props} />;
  if (kind === "music") return <Music {...props} />;
  if (kind === "voice") return <Mic {...props} />;
  if (kind === "sound") return <Volume2 {...props} />;
  return <FileText {...props} />;
}

function Expanded({ item, getBlob, onClose }: { item: StripItem; getBlob: (name: string) => Blob | undefined; onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (item.library) {
      const sound = sceneStudioSoundByFile(item.name);
      setUrl(sound ? sceneStudioSoundUrl(sound) : null);
      return;
    }
    const blob = item.kind === "file" ? undefined : getBlob(item.name);
    if (!blob) {
      setUrl(null);
      return;
    }
    const made = URL.createObjectURL(blob);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [item.name, item.kind, item.library, getBlob]);
  return (
    <div className="relative rounded-xl border border-border bg-surface-2 p-2" role="group" aria-label={`Preview of ${item.name}`}>
      <div className="mb-1 flex items-center gap-2 pr-8 text-[11px] text-muted">
        <span className="truncate font-medium text-fg" title={item.name}>{item.name}</span>
        {item.label !== "" && <span className="shrink-0">{item.label}</span>}
        <span className="shrink-0">{sizeWords(item.bytes)}</span>
        {item.library && <span className="shrink-0 rounded bg-black/65 px-1 text-[9px] font-medium leading-4 text-white">Built-in sound</span>}
      </div>
      <button type="button" aria-label="Close preview" onClick={onClose}
        className="absolute right-1.5 top-1.5 flex size-7 items-center justify-center rounded-full text-muted hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
        <X className="size-4" />
      </button>
      {item.kind === "image" && url && <img src={url} alt={`Preview of ${item.name}`} className="max-h-56 w-full rounded-lg object-contain" />}
      {item.kind === "video" && url && <video src={url} controls playsInline preload="metadata" className="max-h-56 w-full rounded-lg bg-black" aria-label={`Preview of ${item.name}`} />}
      {(item.kind === "music" || item.kind === "voice" || item.kind === "sound") && url && <audio src={url} controls preload="metadata" className="w-full" aria-label={`Preview of ${item.name}`} />}
      {item.kind === "file" && <p className="text-xs text-muted">This file is kept with the project. It has no preview.</p>}
    </div>
  );
}

export function MediaStrip({ items, expanded, getBlob, onExpand, onRemove, onClear, onArrange }: {
  items: readonly StripItem[];
  expanded: string | null;
  getBlob: (name: string) => Blob | undefined;
  onExpand: (name: string | null) => void;
  onRemove: (name: string) => void;
  onClear: () => void;
  /** Lay the photos and clips out as a story. Omit when there are none. */
  onArrange?: () => void;
}) {
  if (items.length === 0) return null;
  const open = expanded === null ? undefined : items.find((item) => item.name === expanded);
  return (
    <div className="space-y-2" aria-label="Added files">
      <div className="flex items-start justify-between gap-2 text-[11px] text-muted">
        <span className="min-w-0 leading-4" role="status">{stripSummary(items)}</span>
        <span className="flex shrink-0 items-center gap-3 leading-4">
          {onArrange && (
            <button type="button" onClick={onArrange} className="flex items-center gap-1 rounded font-medium text-fg hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
              <Sparkles className="size-3.5" aria-hidden /> Arrange
            </button>
          )}
          <button type="button" onClick={onClear} className="rounded hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">Clear files</button>
        </span>
      </div>
      {open && <Expanded item={open} getBlob={getBlob} onClose={() => onExpand(null)} />}
      <ul className="flex gap-2 overflow-x-auto pb-1 pr-1.5 pt-2" aria-label="Added scene files">
        {items.map((item) => (
          <li key={item.name} className="relative shrink-0">
            <button type="button" onClick={() => onExpand(expanded === item.name ? null : item.name)} aria-pressed={expanded === item.name}
              aria-label={`${expanded === item.name ? "Hide" : "Show"} ${item.label !== "" ? item.label + ", " : ""}${item.name}`}
              className={"relative flex h-[72px] w-[72px] items-center justify-center overflow-hidden rounded-xl border bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent " + (expanded === item.name ? "border-accent" : "border-border")}>
              {item.thumb ? <img src={item.thumb} alt="" className="h-full w-full object-cover" draggable={false} /> : <KindIcon kind={item.kind} />}
              {item.kind === "video" && item.thumb && <Film className="absolute left-1 top-1 size-3.5 text-white drop-shadow" aria-hidden />}
              {item.label !== "" && <span className="absolute bottom-0 left-0 max-w-full truncate rounded-tr-md bg-black/65 px-1 text-[9px] font-medium leading-4 text-white">{item.label}</span>}
              {item.duration !== undefined && <span className="absolute bottom-0 right-0 rounded-tl-md bg-black/65 px-1 text-[9px] leading-4 text-white">{clock(item.duration)}</span>}
              {item.kind === "file" && <span className="absolute inset-x-0 bottom-0 truncate bg-black/55 px-1 text-center text-[9px] leading-4 text-white">{(item.name.split(".").pop() ?? "").toUpperCase().slice(0, 5)}</span>}
            </button>
            <button type="button" aria-label={`Remove ${item.name}`} onClick={() => onRemove(item.name)}
              className="absolute -right-1 -top-1 flex size-6 items-center justify-center rounded-full border border-border bg-surface text-muted shadow hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
              <X className="size-3.5" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
