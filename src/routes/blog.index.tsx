import { Fragment, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, ChevronDown, Search } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { BLOG_ARTICLES } from "@/data/blog-articles";
import { getSearchableTools, categoryLabel, toolPath } from "@/lib/registry";
import { searchTools } from "@/lib/search";
import {
  toolCategoryLabel,
  toolDocumentationSummary,
  toolExecutionLabel,
  toolStatusLabel,
} from "@/lib/tool-documentation";
import { seoPageHead, pageSchema } from "@/lib/seo-metadata";
import { blogIndexSocialCard } from "@/lib/seo-social-cards";

export const Route = createFileRoute("/blog/")({
  validateSearch: (search: Record<string, unknown>) => ({
    view: search.view === "articles" ? "articles" as const : undefined,
  }),
  head: () => seoPageHead({
    title: "enV Blogs & Guides | Category Guides and Tool Documentation",
    description: "Read category guides for Accessibility and AI, complete enV tool instructions, and product articles about privacy, usage, and the platform.",
    path: "/blog",
    ...blogIndexSocialCard(),
    structuredData: pageSchema("enV Blogs and Guides", "Category guides, practical tool documentation, and product articles from enV.", "/blog", "CollectionPage")
  }),
  component: BlogIndex,
});

type LibraryView = "tools" | "articles";
const PAGE_SIZE = 24;

function compareToolNames(a: { name: string; id: string }, b: { name: string; id: string }) {
  return a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true })
    || a.id.localeCompare(b.id);
}

function BlogIndex() {
  const { view: requestedView } = Route.useSearch();
  const view: LibraryView = requestedView === "articles" ? "articles" : "tools";
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [status, setStatus] = useState("all");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const tools = getSearchableTools();

  const categories = useMemo(
    () => [...new Set(tools.map((tool) => tool.category))]
      .sort((a, b) => categoryLabel(a).localeCompare(categoryLabel(b))),
    [tools],
  );

  const matchingTools = useMemo(() => {
    const filtered = tools.filter((tool) =>
      (category === "all" || tool.category === category)
      && (status === "all" || tool.status === status),
    );
    if (!query.trim()) return filtered.slice().sort(compareToolNames);
    return searchTools(filtered, query, filtered.length).slice().sort(compareToolNames);
  }, [tools, query, category, status]);

  const matchingArticles = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    return BLOG_ARTICLES.filter((article) => {
      if (!q) return true;
      const searchable = [
        article.title,
        article.summary,
        article.category,
        article.publishedLabel,
        ...article.sections.flatMap((section) => [
          section.heading,
          ...section.paragraphs,
          ...(section.bullets ?? []),
          ...(section.links ?? []).flatMap((link) => [link.label, link.description ?? ""]),
          ...(section.faqs ?? []).flatMap((faq) => [faq.question, faq.answer]),
        ]),
      ].join(" ").toLocaleLowerCase();
      return searchable.includes(q);
    });
  }, [query]);

  const visibleTools = matchingTools.slice(0, visibleCount);

  function changeQuery(value: string) {
    setQuery(value);
    setVisibleCount(PAGE_SIZE);
  }

  return (
    <AppShell>
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
        <header className="space-y-4">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <h1 className="text-3xl font-semibold tracking-tight text-fg sm:text-4xl">
              Blogs &amp; Guides
            </h1>
            <label className="flex min-h-12 w-full items-center gap-2 rounded-xl border border-border bg-surface px-3 md:w-[24rem] md:shrink-0">
              <Search size={18} className="shrink-0 text-muted" aria-hidden="true" />
              <span className="sr-only">Search blogs, guides, and tools</span>
              <input
                type="search"
                value={query}
                onChange={(event) => changeQuery(event.target.value)}
                placeholder="Search blogs, guides, and tools…"
                className="min-w-0 flex-1 bg-transparent py-3 text-sm text-fg outline-none placeholder:text-subtle"
              />
            </label>
          </div>
          <p className="max-w-3xl text-base leading-7 text-muted">
            Category-level guidance for Accessibility and AI, full documentation for enV tools,
            and product articles about how the toolkit works. Each tool guide is
            linked to the tool's actual catalogue entry.
          </p>
        </header>


        {view === "tools" ? (
          <>
          <section id="tool-documentation-panel" aria-label="Tool documentation" className="pt-6">
            <div className="mb-5 flex justify-end">
              <a
                href="/blog?view=articles"
                className="text-sm font-semibold text-accent underline underline-offset-4 hover:text-fg"
              >
                Browse articles and guides
              </a>
            </div>
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted">Browse the full directory, including guides beyond the first page.</p>
              <Link
                to="/blog/all-guides"
                className="text-sm font-semibold text-accent underline underline-offset-4 hover:text-fg"
              >
                All tool guides
              </Link>
            </div>


            <div className="grid grid-cols-2 gap-2 md:grid-cols-[minmax(0,1fr)_12rem] md:gap-3">
              <label className="flex min-h-12 min-w-0 items-center gap-2 rounded-xl border border-border bg-surface px-3">
                <span className="sr-only">Filter documentation by category</span>
                <select
                  aria-label="Filter by category"
                  value={category}
                  onChange={(event) => { setCategory(event.target.value); setVisibleCount(PAGE_SIZE); }}
                  className="min-w-0 flex-1 bg-transparent py-3 text-sm text-fg outline-none"
                >
                  <option value="all">All categories</option>
                  {categories.map((item) => (
                    <option key={item} value={item}>{categoryLabel(item)}</option>
                  ))}
                </select>
              </label>
              <label className="flex min-h-12 min-w-0 items-center gap-2 rounded-xl border border-border bg-surface px-3">
                <span className="sr-only">Filter tools by status</span>
                <select
                  aria-label="Filter by status"
                  value={status}
                  onChange={(event) => { setStatus(event.target.value); setVisibleCount(PAGE_SIZE); }}
                  className="min-w-0 flex-1 bg-transparent py-3 text-sm text-fg outline-none"
                >
                  <option value="all">All statuses</option>
                  <option value="active">Active</option>
                  <option value="beta">Beta</option>
                  <option value="planned">Planned</option>
                </select>
              </label>
            </div>

            <div className="mt-5 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-fg">Tool reference library</h3>
                <p className="mt-1 text-sm text-muted">
                  Showing {visibleTools.length.toLocaleString()} of {matchingTools.length.toLocaleString()} matching guides
                </p>
              </div>
              {query.trim() || category !== "all" || status !== "all" ? (
                <button
                  type="button"
                  onClick={() => { setQuery(""); setCategory("all"); setStatus("all"); setVisibleCount(PAGE_SIZE); }}
                  className="rounded-lg px-3 py-2 text-sm font-semibold text-accent hover:bg-surface-2"
                >
                  Clear filters
                </button>
              ) : null}
            </div>

            {visibleTools.length > 0 ? (
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {visibleTools.map((tool) => (
                  <Fragment key={tool.id}>
                  <article className="flex min-w-0 flex-col rounded-2xl border border-border bg-surface p-4 sm:p-5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-surface-2 px-2.5 py-1 text-[11px] font-medium text-muted">
                        {toolCategoryLabel(tool)}
                      </span>
                      <span className="rounded-full bg-surface-2 px-2.5 py-1 text-[11px] font-medium text-muted">
                        {toolStatusLabel(tool)}
                      </span>
                    </div>
                    <h4 className="mt-4 text-base font-semibold leading-snug text-fg">
                      <Link
                        to="/blog/$slug"
                        params={{ slug: "tool-" + tool.id }}
                        className="hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      >
                        {tool.name}
                      </Link>
                    </h4>
                    <p className="mt-2 flex-1 text-sm leading-6 text-muted">{toolDocumentationSummary(tool)}</p>
                    <p className="mt-3 text-xs leading-5 text-subtle">
                      Processing: {toolExecutionLabel(tool)}
                    </p>
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                      <Link
                        to="/blog/$slug"
                        params={{ slug: "tool-" + tool.id }}
                        className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent"
                      >
                        Read the full guide <ArrowRight size={14} aria-hidden="true" />
                      </Link>
                      <Link to={toolPath(tool)} className="text-sm font-medium text-muted hover:text-fg">
                        Open tool
                      </Link>
                    </div>
                  </article>
                  </Fragment>
                ))}
              </div>
            ) : (
              <div className="mt-5 rounded-2xl border border-border bg-surface p-6">
                <h4 className="font-semibold text-fg">No matching tool guides</h4>
                <p className="mt-2 text-sm leading-6 text-muted">
                  Try another tool name, a broader keyword, or reset the category and status filters.
                </p>
              </div>
            )}

            {visibleCount < matchingTools.length ? (
              <div className="mt-6 flex justify-center">
                <button
                  type="button"
                  onClick={() => setVisibleCount((count) => Math.min(count + PAGE_SIZE, matchingTools.length))}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-surface px-4 py-2.5 text-sm font-semibold text-fg hover:bg-surface-2"
                >
                  Load more guides <ChevronDown size={16} aria-hidden="true" />
                </button>
              </div>
            ) : null}
          </section>
          <section aria-labelledby="featured-articles-and-guides" className="mt-10 border-t border-border pt-6">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <div>
                <h2 id="featured-articles-and-guides" className="text-xl font-semibold tracking-tight text-fg">Articles and category guides</h2>
                <p className="mt-1 text-sm text-muted">Explore product notes alongside Accessibility and AI category guides.</p>
              </div>
              <a href="/blog?view=articles" className="text-sm font-semibold text-accent underline underline-offset-4">
                Browse articles and guides
              </a>
            </div>
            <ul className="mt-4 grid gap-2 sm:grid-cols-2">
              {BLOG_ARTICLES.map((article) => (
                <li key={article.slug}>
                  <a
                    href={"/blog/" + article.slug}
                    className="block rounded-xl border border-border bg-surface px-4 py-3 text-sm font-medium text-accent hover:bg-surface-2 hover:text-fg"
                  >
                    {article.title}
                  </a>
                </li>
              ))}
            </ul>
          </section>
          </>
        ) : (
          <section id="articles-panel" aria-label="Articles and product guides" className="pt-6">
            <div className="mb-5 flex justify-end">
              <a
                href="/blog"
                className="text-sm font-semibold text-accent underline underline-offset-4 hover:text-fg"
              >
                Back to tool guides
              </a>
            </div>
            <div className="max-w-3xl">
              <h2 className="text-2xl font-semibold tracking-tight text-fg">Articles &amp; category guides</h2>
              <p className="mt-2 text-sm leading-6 text-muted">
                Long-form explanations of enV's product principles, privacy, security, Accessibility workflows, and AI micro-tools.
                Use the search field to find an article by its title or subject.
              </p>
            </div>
            <div className="mt-5 grid gap-4 md:grid-cols-2">
              {matchingArticles.map((article) => (
                <article key={article.slug} className="flex h-full flex-col rounded-2xl border border-border bg-surface p-5 sm:p-6">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                    <span className="rounded-full bg-surface-2 px-2.5 py-1 font-medium">{article.category}</span>
                    <span>{article.publishedLabel}</span>
                  </div>
                  <h3 className="mt-4 text-xl font-semibold leading-snug text-fg">
                    <a href={"/blog/" + article.slug} className="hover:text-accent">
                      {article.title}
                    </a>
                  </h3>
                  <p className="mt-3 flex-1 text-sm leading-6 text-muted">{article.summary}</p>
                  <div className="mt-5 flex justify-end border-t border-border pt-4">
                    <a href={"/blog/" + article.slug} className="inline-flex items-center gap-1.5 font-semibold text-accent">
                      Read article <ArrowRight size={14} aria-hidden="true" />
                    </a>
                  </div>
                </article>
              ))}
            </div>
            {matchingArticles.length === 0 ? (
              <p className="mt-5 rounded-xl border border-border bg-surface p-5 text-sm text-muted">
                No articles match that search. Try another phrase or clear the search field.
              </p>
            ) : null}
          </section>
        )}
      </main>
    </AppShell>
  );
}
