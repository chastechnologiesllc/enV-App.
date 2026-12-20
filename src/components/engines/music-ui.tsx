/**
 * Building blocks for the music tool cards. The rules they enforce:
 *  - Pure interface: labels, icons and controls only. No helper sentences, hints or descriptions.
 *  - Laid out like a design studio: the card is exactly one screen tall. The top bar, the tabs and the action bar stay fixed and
 *    only the centre (ToolBody) scrolls, always fitted to the screen width. The page itself never scrolls because of the card.
 *  - The extras (noise, tuning, EQ, analysis ...) open as bottom sheets (Sheet) from a grid of tiles (ToolTile), so the centre
 *    stays short.
 *  - The next action is always in thumb reach (ActionBar at the bottom of the card).
 *  - Only colour names this app's theme defines (bg, fg, muted, surface, surface-2, border, border-strong, accent, accent-soft,
 *    accent-fg, danger): Tailwind silently drops unknown names such as text-muted-foreground or bg-primary.
 *
 * The card height is the screen height minus the page chrome above the card. Set --tool-offset on the page (default 4rem)
 * if your header is taller or shorter.
 */
import { createContext, useContext, useEffect, useRef, type ReactNode } from "react";
import { Check, X } from "lucide-react";

/** Panels rendered inside a Sheet drop their own card, icon and heading: the sheet title already names them. */
export const PanelBareContext = createContext(false);
export const usePanelBare = () => useContext(PanelBareContext);

/** The card: exactly one screen tall, with a header, a flexible middle and a bottom action bar. */
export function ToolFrame({ labelledBy, children }: { labelledBy: string; children: ReactNode }) {
  return <section aria-labelledby={labelledBy} className="relative mx-auto flex h-[calc(100dvh-var(--tool-offset,4rem))] min-h-[28rem] w-full max-w-2xl flex-col gap-3 overflow-hidden md:max-w-4xl lg:max-w-6xl motion-reduce:transition-none">{children}</section>;
}

/** The scrolling centre of the card. It scrolls by itself, back to the top whenever resetKey changes (a new step or tab). */
export function ToolBody({ resetKey, children }: { resetKey?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (ref.current) ref.current.scrollTop = 0; }, [resetKey]);
  return <div ref={ref} className="relative min-h-0 flex-1 space-y-3 overflow-y-auto overflow-x-hidden overscroll-contain [scrollbar-width:thin]">{children}</div>;
}

/** One line: the tool name on the left, icon buttons on the right. */
export function TopBar({ id, title, children }: { id: string; title: string; children?: ReactNode }) {
  return <header className="flex min-h-11 shrink-0 items-center justify-between gap-3">
    <h2 id={id} className="truncate text-lg font-semibold tracking-tight">{title}</h2>
    <div className="flex shrink-0 items-center gap-1">{children}</div>
  </header>;
}

/** A round icon button for a top bar or an overlay. The label is read aloud, not shown. */
export function IconButton({ label, onClick, href, disabled, children }: { label: string; onClick?: () => void; href?: string; disabled?: boolean; children: ReactNode }) {
  const cls = "grid size-11 shrink-0 place-items-center rounded-full text-muted transition hover:bg-surface-2 hover:text-fg disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none";
  return href ? <a href={href} aria-label={label} title={label} className={cls}>{children}</a>
    : <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className={cls}>{children}</button>;
}

export interface StepDef<T extends string> { id: T; label: string; done?: boolean }

/** Steps shown once, as tabs. Panels carry the matching ids (see stepPanelProps) and are hidden, not unmounted, when inactive. */
export function StepTabs<T extends string>({ label, steps, current, onChange, idPrefix }: { label: string; steps: ReadonlyArray<StepDef<T>>; current: T; onChange: (id: T) => void; idPrefix: string }) {
  return <nav aria-label={label} className="shrink-0">
    <div role="tablist" className="grid gap-2" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
      {steps.map((step, index) => {
        const active = step.id === current;
        return <button key={step.id} id={`${idPrefix}-tab-${step.id}`} role="tab" type="button" aria-selected={active} aria-controls={`${idPrefix}-panel-${step.id}`} onClick={() => onChange(step.id)}
          className={`flex min-h-12 min-w-0 items-center justify-center gap-2 rounded-xl border px-2 text-sm font-semibold transition ${active ? "border-accent bg-accent-soft text-fg" : "border-border text-muted hover:bg-surface-2"}`}>
          <span aria-hidden="true" className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs ${step.done || active ? "bg-accent text-accent-fg" : "border border-border-strong"}`}>{step.done && !active ? <Check size={14} /> : index + 1}</span>
          <span className="truncate">{step.label}</span>
        </button>;
      })}
    </div>
  </nav>;
}

export function stepPanelProps<T extends string>(idPrefix: string, id: T, current: T) {
  return { id: `${idPrefix}-panel-${id}`, role: "tabpanel" as const, "aria-labelledby": `${idPrefix}-tab-${id}`, hidden: current !== id };
}

/** Bottom bar of the card: the next action, always in reach. */
export function ActionBar({ children }: { children: ReactNode }) {
  return <div className="flex shrink-0 items-center gap-2 rounded-2xl border border-border-strong bg-surface p-2">{children}</div>;
}

/** A square tool button that opens a sheet. A dot shows when the tool is switched on. */
export function ToolTile({ icon, label, active, disabled, onClick }: { icon: ReactNode; label: string; active?: boolean; disabled?: boolean; onClick: () => void }) {
  return <button type="button" disabled={disabled} onClick={onClick}
    className={`relative flex min-h-[4.5rem] min-w-0 flex-col items-center justify-center gap-1.5 rounded-2xl border px-2 text-xs font-medium transition disabled:opacity-50 ${active ? "border-accent bg-accent-soft text-fg" : "border-border bg-surface text-muted hover:bg-surface-2 hover:text-fg"}`}>
    {icon}<span className="max-w-full truncate">{label}</span>
    {active ? <span aria-hidden="true" className="absolute right-2 top-2 size-2 rounded-full bg-accent" /> : null}
  </button>;
}

export function ToolGrid({ children, columns = 3 }: { children: ReactNode; columns?: 2 | 3 | 4 }) {
  return <div className={`grid shrink-0 gap-2 ${columns === 2 ? "grid-cols-2" : columns === 4 ? "grid-cols-4" : "grid-cols-3"}`}>{children}</div>;
}

/** A bottom sheet. It sits over the card, scrolls inside itself and closes with the X, the backdrop or Escape. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return <div className="fixed inset-0 z-50 flex items-end justify-center" role="dialog" aria-modal="true" aria-label={title}>
    <button type="button" aria-label="Close" tabIndex={-1} className="absolute inset-0 bg-black/60" onClick={onClose} />
    <div className="relative flex max-h-[88dvh] w-full max-w-2xl flex-col rounded-t-3xl border border-border-strong bg-bg shadow-2xl">
      <div className="flex shrink-0 items-center justify-between px-4 py-2">
        <h3 className="text-base font-semibold">{title}</h3>
        <button type="button" autoFocus aria-label="Close" onClick={onClose} className="grid size-11 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-fg"><X size={20} /></button>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-6">
        <PanelBareContext.Provider value={true}>{children}</PanelBareContext.Provider>
      </div>
    </div>
  </div>;
}

export function Segmented<T extends string>({ label, options, value, onChange, disabled }: { label: string; options: ReadonlyArray<{ id: T; label: string }>; value: T; onChange: (id: T) => void; disabled?: boolean }) {
  return <div role="radiogroup" aria-label={label} className="grid shrink-0 auto-cols-fr grid-flow-col gap-1 rounded-xl bg-surface-2 p-1">
    {options.map((option) => <button key={option.id} type="button" role="radio" aria-checked={value === option.id} disabled={disabled} onClick={() => onChange(option.id)}
      className={`min-h-10 rounded-lg px-3 text-sm font-medium transition disabled:opacity-60 ${value === option.id ? "bg-accent-soft text-accent ring-1 ring-accent/40" : "text-muted hover:text-fg"}`}>{option.label}</button>)}
  </div>;
}

/** A small on/off or value tag. */
export function Badge({ children, tone = "plain" }: { children: ReactNode; tone?: "plain" | "on" }) {
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${tone === "on" ? "bg-accent-soft text-accent" : "bg-surface-2 text-muted"}`}>{children}</span>;
}
