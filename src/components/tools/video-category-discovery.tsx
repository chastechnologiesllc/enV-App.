import { useMemo, useState } from "react";
import { ArrowRight } from "lucide-react";
import type { ToolMeta } from "@/types/tool";
import { toolPath } from "@/lib/registry";
import { videoDiscoveryPolicy } from "@/lib/video-discovery";

export function VideoCategoryDiscovery({ tools }: { tools: ToolMeta[] }) {
  const [query, setQuery] = useState("");
  const filteredTools = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    if (!normalized) return tools;
    return tools.filter((tool) => [
      tool.name,
      tool.slug,
      tool.id,
      tool.description,
      ...(tool.keywords ?? []),
      ...(tool.tags ?? []),
    ].join(" ").toLocaleLowerCase().includes(normalized));
  }, [tools, query]);

  return (
    <section id="platform-presets" aria-label="Video tools directory" className="mt-7">
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div className="w-full max-w-md">
          <label htmlFor="video-tools-search" className="mb-1 block text-xs font-semibold text-muted">Search video tools</label>
          <input
            id="video-tools-search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            placeholder="Search by tool or task"
            className="min-h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent"
          />
        </div>
        <p className="text-xs text-muted" aria-live="polite">{filteredTools.length} of {tools.length} tools</p>
      </div>

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {filteredTools.map((tool) => {
          const policy = videoDiscoveryPolicy(tool.id);
          const href = policy.canonicalKind === "redirect" ? policy.canonicalPath : toolPath(tool);
          return (
            <a
              key={tool.id}
              id={"video-tool-" + tool.id}
              href={href}
              className="group flex min-h-12 items-center justify-between gap-3 rounded-xl border border-border bg-surface px-3 py-3 text-sm font-medium text-fg shadow-[var(--shadow-border)] transition-colors hover:bg-surface-2 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <span>{tool.name}</span>
              <ArrowRight className="size-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
            </a>
          );
        })}
      </div>
      {filteredTools.length === 0 ? (
        <p className="rounded-xl border border-border bg-surface p-5 text-sm text-muted">No video tools match that search.</p>
      ) : null}
    </section>
  );
}
