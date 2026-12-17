/**
 * Small readers for the text files that come with a media package: subtitle files (.srt, .vtt), tables (.csv, .tsv) and
 * the words in a file name. Plain strings in, plain data out; nothing here throws.
 */

export interface SubtitleCue {
  /** Seconds. */
  start: number;
  end: number;
  text: string;
}

const TIME = /(?:(\d{1,3}):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?/;

const toSeconds = (match: RegExpMatchArray): number => {
  const frac = match[4] ? Number(match[4].padEnd(3, "0")) / 1000 : 0;
  return Number(match[1] ?? 0) * 3600 + Number(match[2]) * 60 + Number(match[3]) + frac;
};

/** Cues of an SRT or WebVTT file, in order. Markup tags are removed; broken blocks are skipped. */
export function parseSubtitles(text: string): SubtitleCue[] {
  const cues: SubtitleCue[] = [];
  const blocks = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n").split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split("\n").map((l) => l.trim()).filter((l) => l !== "");
    const at = lines.findIndex((l) => l.includes("-->"));
    if (at < 0) continue;
    const [a, b] = lines[at].split("-->");
    const start = a?.match(TIME);
    const end = b?.trim().match(TIME);
    if (!start || !end) continue;
    const words = lines.slice(at + 1).join(" ").replace(/<[^>]*>/g, "").replace(/\{\\[^}]*\}/g, "").replace(/\s+/g, " ").trim();
    if (words === "") continue;
    const s = toSeconds(start);
    const e = toSeconds(end);
    if (!(e > s)) continue;
    cues.push({ start: s, end: e, text: words });
  }
  return cues;
}

export interface Table {
  header: string[];
  rows: Record<string, string>[];
}

const splitLine = (line: string, delimiter: string): string[] => {
  const out: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === delimiter) {
      out.push(cell.trim());
      cell = "";
    } else cell += c;
  }
  out.push(cell.trim());
  return out;
};

/** Names a column may be called, mapped to the one name this code uses. */
const COLUMN_ALIASES: Record<string, string> = {
  file: "file", files: "file", filename: "file", photo: "file", picture: "file", image: "file", media: "file", name: "file", clip: "file", video: "file", screenshot: "file", ref: "file", id: "file",
  caption: "caption", captions: "caption", text: "caption", words: "caption", label: "caption", description: "caption", note: "caption",
  title: "title", heading: "title", chapter: "title", section: "title",
  say: "say", narration: "say", narrate: "say", voiceover: "say", script: "say", speech: "say",
  duration: "duration", seconds: "duration", length: "duration", time: "duration", secs: "duration", sec: "duration",
  motion: "motion", move: "motion", movement: "motion", animation: "motion", effect: "motion",
  transition: "transition", fit: "fit", position: "position", sound: "sound", voice: "sound", audio: "sound", music: "sound",
  start: "in", in: "in", from: "in", end: "out", out: "out", to: "out", volume: "volume", focus: "focus", color: "color", colour: "color",
};

const columnName = (raw: string): string => COLUMN_ALIASES[raw.toLowerCase().replace(/[^a-z]/g, "")] ?? raw.toLowerCase().replace(/[^a-z0-9]+/g, "_");

/** A CSV or TSV (or semicolon) table with a header row. Column names are normalised ("Photo" → file, "Seconds" → duration). */
export function parseTable(text: string): Table {
  const lines = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n").split("\n").filter((l) => l.trim() !== "");
  if (lines.length === 0) return { header: [], rows: [] };
  const first = lines[0];
  const delimiter = [",", "\t", ";"].map((d) => ({ d, n: first.split(d).length })).sort((a, b) => b.n - a.n)[0].d;
  const header = splitLine(first, delimiter).map(columnName);
  const rows: Record<string, string>[] = [];
  for (const line of lines.slice(1)) {
    const cells = splitLine(line, delimiter);
    const row: Record<string, string> = {};
    header.forEach((name, i) => {
      if (name !== "" && cells[i] !== undefined && cells[i] !== "") row[name] = cells[i];
    });
    if (Object.keys(row).length > 0) rows.push(row);
  }
  return { header, rows };
}

const CAMERA_NAME = /^(img|dsc|dscn|dscf|pxl|mvimg|vid|mov|pic|image|photo|screenshot|screen[ _-]?shot|whatsapp|signal|snapchat|received|wp|cam|capture|scan|picture)\b/i;

/** The words in a file name, when it has some ("first-day-at-school.jpg" → "First day at school"); undefined for "IMG_0042.jpg". */
export function captionFromName(file: string): string | undefined {
  const base = file.slice(file.lastIndexOf("/") + 1).replace(/\.[^.]+$/, "");
  const cleaned = base
    .replace(/^[\s\d]+[.)_\-\s]+(?=\D)/, "") // a leading number: "01 - "
    .replace(/[_\-.]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned === "" || CAMERA_NAME.test(cleaned)) return undefined;
  const words = cleaned.match(/[\p{L}]{3,}/gu) ?? [];
  if (words.length === 0) return undefined;
  if (/^[\p{L}]+\s?\d+$/u.test(cleaned) && words.length === 1) return undefined; // "photo 12", "slide3"
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

/** A folder's name as a section title ("02_High school" → "High school"). */
export function sectionTitle(folder: string): string {
  const last = folder.replace(/\/+$/, "").split("/").pop() ?? folder;
  const cleaned = last.replace(/^[\s\d]+[.)_\-\s]+(?=\D)/, "").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();
  const words = cleaned === "" ? last : cleaned;
  return words.charAt(0).toUpperCase() + words.slice(1);
}
