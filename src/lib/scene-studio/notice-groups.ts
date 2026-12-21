// Messages shown to the person while they work (errors, notes, "done"): one list, sorted into headed groups,
// so the screen can show a single fixed-height bar and open the full list on request instead of growing.

export type NoticeKind = "problem" | "note" | "ok";

export interface Notice {
  kind: NoticeKind;
  heading: string;
  text: string;
  // can the person clear it (a one-off message) or does it describe the scene as it is now
  dismissible?: boolean;
}

export interface NoticeGroup {
  kind: NoticeKind;
  heading: string;
  items: string[];
  dismissible: boolean;
}

export interface NoticeSummary {
  kind: NoticeKind;
  heading: string;
  preview: string;
  total: number;
  groups: number;
}

const KIND_RANK: Record<NoticeKind, number> = { problem: 0, note: 1, ok: 2 };

// a sentence about one file that was dropped on purpose reads very differently from a real failure
export function headingForProblem(line: string): string {
  if (/\b(?:was|were) left out because\b/i.test(line)) return "Files left out";
  if (/\bwas skipped\b|\bwere skipped\b/i.test(line)) return "Files skipped";
  return "Needs attention";
}

const LEFT_OUT = /^"(.+?)" in "(.+?)" was left out because Scene Studio does not use (\.[^\s"]+|this kind of) files\.$/;
const LEFT_OUT_MIN = 3;
const LEFT_OUT_NAMES = 4;

// A zip with a dozen .py files would give a dozen identical lines: three or more files of one kind from one zip become one line.
export function collapseLeftOut(lines: readonly string[]): string[] {
  const groups = new Map<string, { zip: string; ext: string; names: string[] }>();
  for (const line of lines) {
    const hit = LEFT_OUT.exec(line);
    if (!hit) continue;
    const key = hit[2] + "\u0000" + hit[3];
    const group = groups.get(key) ?? { zip: hit[2] ?? "", ext: hit[3] ?? "", names: [] };
    group.names.push(hit[1] ?? "");
    groups.set(key, group);
  }
  const out: string[] = [];
  const written = new Set<string>();
  for (const line of lines) {
    const hit = LEFT_OUT.exec(line);
    const group = hit ? groups.get(hit[2] + "\u0000" + hit[3]) : undefined;
    if (!hit || !group || group.names.length < LEFT_OUT_MIN) {
      out.push(line);
      continue;
    }
    const key = hit[2] + "\u0000" + hit[3];
    if (written.has(key)) continue;
    written.add(key);
    const shown = group.names.slice(0, LEFT_OUT_NAMES).map((name) => '"' + name + '"').join(", ");
    const more = group.names.length > LEFT_OUT_NAMES ? " and " + (group.names.length - LEFT_OUT_NAMES) + " more" : "";
    const kindOfFile = group.ext === "this kind of" ? "files" : group.ext + " files";
    out.push(group.names.length + " " + kindOfFile + ' in "' + group.zip + '" were left out because Scene Studio does not use ' + (group.ext === "this kind of" ? "this kind of file" : group.ext + " files") + " (" + shown + more + ").");
  }
  return out;
}

// a one-off message from the engine ("a\nb\nc") becomes one notice per line, empty lines dropped
export function noticesFromFlash(kind: "ok" | "problem", text: string): Notice[] {
  const lines = collapseLeftOut(text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== ""));
  return lines.map((line): Notice => ({
    kind: kind === "problem" ? "problem" : "ok",
    heading: kind === "problem" ? headingForProblem(line) : "Done",
    text: line,
    dismissible: true,
  }));
}

// problems first, then notes, then "done"; inside a kind the order in which the headings first appeared; repeats removed
export function groupNotices(notices: readonly Notice[]): NoticeGroup[] {
  const groups: NoticeGroup[] = [];
  for (const notice of notices) {
    const text = notice.text.trim();
    if (text === "") continue;
    let group = groups.find((candidate) => candidate.kind === notice.kind && candidate.heading === notice.heading);
    if (!group) {
      group = { kind: notice.kind, heading: notice.heading, items: [], dismissible: true };
      groups.push(group);
    }
    if (!group.items.includes(text)) group.items.push(text);
    if (!notice.dismissible) group.dismissible = false;
  }
  return groups
    .map((group, index) => ({ group, index }))
    .sort((a, b) => KIND_RANK[a.group.kind] - KIND_RANK[b.group.kind] || a.index - b.index)
    .map((entry) => entry.group);
}

export function summariseNotices(groups: readonly NoticeGroup[]): NoticeSummary | null {
  const top = groups[0];
  if (!top || top.items.length === 0) return null;
  return {
    kind: top.kind,
    heading: top.heading,
    preview: top.items[0] ?? "",
    total: groups.reduce((sum, group) => sum + group.items.length, 0),
    groups: groups.length,
  };
}
