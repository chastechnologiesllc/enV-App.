/**
 * One fixed-height bar for every message Scene Studio has for the person (errors, files left out, notes, "done").
 *
 * The bar shows a heading, a one-line preview of the first message and a View button; the whole list opens in a
 * panel that floats over the page instead of pushing it, so the scene card never changes size when a message arrives.
 */
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { CircleCheck, Info, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { groupNotices, summariseNotices } from "@/lib/scene-studio/notice-groups";
import type { Notice, NoticeKind } from "@/lib/scene-studio/notice-groups";

/** Height of the bar (h-10 = 2.5rem) plus the space-y-3 gap (0.75rem) it takes in the card: what the text box gives up. */
export const NOTICE_BAR_SLOT_REM = 3.25;

const ICONS: Record<NoticeKind, typeof Info> = { problem: TriangleAlert, note: Info, ok: CircleCheck };

export function NoticeBar({
  notices,
  placement = "above",
  panelClassName,
  onDismiss,
}: {
  notices: readonly Notice[];
  /** Which side of the bar the list opens on: "above" for a bar near the bottom of a card, "below" for one near the top. */
  placement?: "above" | "below";
  /** Extra classes for the floating list, e.g. a smaller maximum height inside a card that clips its content. */
  panelClassName?: string;
  /** Clears the messages that can be cleared (one-off messages, not the state of the scene). */
  onDismiss?: () => void;
}) {
  const groups = useMemo(() => groupNotices(notices), [notices]);
  const summary = useMemo(() => summariseNotices(groups), [groups]);
  const [open, setOpen] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const visible = summary !== null;

  useEffect(() => {
    if (!visible) setOpen(false);
  }, [visible]);

  useEffect(() => {
    if (!open) return;
    closeButton.current?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !wrapper.current?.contains(event.target)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (!summary) return null;
  const problem = summary.kind === "problem";
  const Icon = ICONS[summary.kind];
  const anyDismissible = !!onDismiss && groups.some((group) => group.dismissible);

  return (
    <div ref={wrapper} className="relative" data-scene-studio-notices="true">
      <div
        className={cn(
          "flex h-10 items-center gap-2 rounded-lg border px-3 text-xs",
          problem ? "border-danger/40 bg-danger/5 text-danger" : "border-border bg-surface-2/40 text-muted",
        )}
      >
        <Icon className="size-4 shrink-0" aria-hidden="true" />
        <span className={cn("max-w-[42%] shrink-0 truncate font-semibold", problem ? "text-danger" : "text-fg")}>{summary.heading}</span>
        <span
          role={problem ? "alert" : "status"}
          aria-live={problem ? "assertive" : "polite"}
          title={summary.preview}
          className="min-w-0 flex-1 truncate"
        >
          {summary.preview}
        </span>
        <Button
          ref={trigger}
          size="sm"
          variant="ghost"
          className="h-8 shrink-0 rounded-md px-2 text-xs font-semibold"
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={summary.total > 1 ? "View all " + summary.total + " messages" : "View message"}
          onClick={() => setOpen((current) => !current)}
        >
          View{summary.total > 1 ? " " + summary.total : ""}
        </Button>
      </div>

      {open && (
        <section
          id={panelId}
          role="dialog"
          aria-modal="false"
          aria-label="Messages"
          className={cn(
            "absolute inset-x-0 z-40 max-h-[min(24rem,60vh)] overflow-y-auto rounded-2xl border border-border bg-surface p-3 shadow-2xl",
            placement === "above" ? "bottom-full mb-2" : "top-full mt-2",
            panelClassName,
          )}
        >
          <header className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-fg">Messages</h3>
            <Button ref={closeButton} size="sm" variant="ghost" className="h-9 w-9 p-0" aria-label="Close messages" onClick={() => { setOpen(false); trigger.current?.focus(); }}>
              <X className="size-4" />
            </Button>
          </header>
          <div className="space-y-3">
            {groups.map((group) => (
              <section key={group.kind + ":" + group.heading} aria-label={group.heading} className="space-y-1">
                <h4 className={cn("text-xs font-semibold", group.kind === "problem" ? "text-danger" : "text-fg")}>
                  {group.heading}{group.items.length > 1 ? " (" + group.items.length + ")" : ""}
                </h4>
                <ul className="list-disc space-y-1 pl-4 text-xs text-muted">
                  {group.items.map((item) => <li key={item} className="whitespace-pre-line break-words">{item}</li>)}
                </ul>
              </section>
            ))}
          </div>
          {anyDismissible && (
            <footer className="mt-3 flex justify-end border-t border-border pt-2">
              <Button size="sm" variant="outline" className="h-9 text-xs" onClick={() => { onDismiss?.(); setOpen(false); }}>Dismiss</Button>
            </footer>
          )}
        </section>
      )}
    </div>
  );
}
