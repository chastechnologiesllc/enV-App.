import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ChevronDown } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { ToolCard } from "@/components/tools/tool-card";
import { SearchBox } from "@/components/tools/search-box";
import { CATEGORIES } from "@/data/categories";
import { getSearchableTools, getToolsByCategory } from "@/lib/registry";
import { searchToolResultsCached } from "@/lib/search-autocomplete";
import { toolIcon } from "@/lib/icons";
import { isIndexableTool, seoPageHead, categorySchema, canonicalSeoTools } from "@/lib/seo-metadata";
import { toolsIndexSocialCard } from "@/lib/seo-social-cards";
import { decodeDiscoveryState } from "@/lib/discovery-filters";

export const Route = createFileRoute("/tools/")({
  validateSearch: (search: Record<string, unknown>) => ({ q: decodeDiscoveryState(search).q }),
  head: () => {
    const alphabeticalCategories = [...CATEGORIES].sort((left, right) =>
      compareAlphabetically(left.name, right.name)
    );
    const visibleTools = alphabeticalCategories.flatMap((category) =>
      canonicalSeoTools(getToolsByCategory(category.id).filter(isIndexableTool)).slice(0, 3)
    );
    return seoPageHead({
      title: "All enV Tools | Workspaces, Studios & Everyday Tools",
      description: "Explore enV's full tools platform: development, design, business, commerce, creative media and productivity workspaces, plus focused everyday tools.",
      path: "/tools",
      ...toolsIndexSocialCard(),
      structuredData: categorySchema("All enV tools", "Explore professional workspaces, specialist studios, business and commerce operations, creative and media production, productivity, and focused everyday tools across enV.", "/tools", visibleTools)
    });
  },
  component: Tools,
});

const alphabeticCollator = new Intl.Collator("en", { sensitivity: "base", numeric: true, ignorePunctuation: true });
const compareAlphabetically = (left: string, right: string) => alphabeticCollator.compare(left, right);

const INITIAL_TOOLS_PER_CATEGORY = 3;
const MORE_TOOLS_PER_CLICK = 6;
function Tools() {
  const all = useMemo(() => getSearchableTools(), []);
  const navigate = useNavigate();
  const { q: query = "" } = Route.useSearch();
  const [visibleByCategory, setVisibleByCategory] = useState<Record<string, number>>({});

  useEffect(() => {
    setVisibleByCategory({});
  }, [query]);
  const resultSet = useMemo(
    () => searchToolResultsCached(all, query, all.length, { includeReasons: false }),
    [all, query],
  );
  const matchingResults = resultSet.matches;
  const sections = useMemo(
    () => [...CATEGORIES]
      .sort((left, right) => compareAlphabetically(left.name, right.name))
      .map((category) => ({
        category,
        matches: matchingResults
          .filter((match) => match.tool.category === category.id)
          .sort((left, right) =>
            compareAlphabetically(left.tool.name, right.tool.name) ||
            left.tool.id.localeCompare(right.tool.id)
          ),
      }))
      .filter((section) => section.matches.length > 0),
    [matchingResults],
  );

  const updateQuery = (value: string) => {
    setVisibleByCategory({});
    void navigate({
      to: "/tools",
      search: { q: value },
      replace: true,
    });
  };

  return (
    <AppShell>
      <section className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <div className="flex items-center gap-4">
          <h1 className="shrink-0 text-2xl font-semibold sm:text-3xl">All tools</h1>
          <div className="ml-auto min-w-0 w-[52vw] shrink-0 max-w-[18rem]">
            <SearchBox
              value={query}
              onEnter={updateQuery}
            />
          </div>
        </div>
        <div className="mt-8 flex flex-wrap items-center justify-between gap-2 text-sm text-muted" aria-live="polite">
          <span>{resultSet.matchCount.toLocaleString()} matching tools</span>
          {query.trim() ? <span>Search: “{query}”</span> : null}
        </div>

        {sections.length === 0 ? (
          <div className="mt-8 rounded-xl bg-surface p-6 text-sm text-muted shadow-[var(--shadow-border)]">
            <p>No tools match this search.</p>
            {query.trim() ? (
              <button type="button" className="mt-3 font-semibold text-accent underline-offset-4 hover:underline" onClick={() => updateQuery("")}>
                Clear search
              </button>
            ) : null}
          </div>
        ) : (
          <div id="all-tools" className="mt-8 space-y-10">
            {sections.map(({ category, matches: categoryMatches }) => {
              const Icon = toolIcon(category.icon);
              const visibleCount = visibleByCategory[category.id] ?? INITIAL_TOOLS_PER_CATEGORY;
              const visibleMatches = categoryMatches.slice(0, visibleCount);
              return (
                <section key={category.id} id={`category-${category.id}`} className="scroll-mt-24">
                  <div className="mb-4 flex items-center gap-3">
                    <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-black dark:text-white">
                      <Icon className="size-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <h2 className="text-lg font-bold text-accent">
                        <a
                          href={"/tools/" + category.id}
                          aria-label={"Browse " + category.name + " tools"}
                          className="rounded-sm underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                        >
                          {category.name}
                        </a>
                      </h2>
                      <p className="text-xs text-muted">{category.id === "celebrations" ? category.description : category.blurb}</p>
                    </div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {visibleMatches.map(({ tool }) => (
                      <div key={tool.id} className="min-w-0">
                        <ToolCard tool={tool} />
                        
                      </div>
                    ))}
                  </div>
                  {visibleCount < categoryMatches.length ? (
                    <div className="mt-3 flex justify-end">
                      <button
                        type="button"
                        onClick={() => setVisibleByCategory((current) => ({
                          ...current,
                          [category.id]: Math.min(visibleCount + MORE_TOOLS_PER_CLICK, categoryMatches.length),
                        }))}
                        className="inline-flex items-center gap-2 rounded-lg bg-surface px-3 py-2 text-sm font-semibold text-accent shadow-[var(--shadow-border)] transition-colors hover:bg-surface-2"
                        aria-label={`See more ${category.name} tools`}
                      >
                        See more tools
                        <ChevronDown className="size-4 text-accent" aria-hidden="true" />
                      </button>
                    </div>
                  ) : null}
                </section>
              );
            })}
          </div>
        )}
      </section>
    </AppShell>
  );
}
