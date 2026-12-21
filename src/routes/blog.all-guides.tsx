import { useMemo } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { AppShell } from "@/components/layout/app-shell";
import { CATEGORIES } from "@/data/categories";
import { BLOG_ARTICLES } from "@/data/blog-articles";
import { getSearchableTools, getToolsByCategory } from "@/lib/registry";
import { canonicalSeoTools, pageSchema, seoPageHead } from "@/lib/seo-metadata";

export const Route = createFileRoute("/blog/all-guides")({
  head: () => seoPageHead({
    title: "All enV Guides | Category and Tool Documentation Directory",
    description: "Browse enV category guides and the complete alphabetical, category-organised directory of tool documentation.",
    path: "/blog/all-guides",
    structuredData: pageSchema(
      "All enV Guides",
      "A directory of public enV category guides and tool documentation.",
      "/blog/all-guides",
      "CollectionPage",
    ),
  }),
  component: AllToolGuides,
});

function AllToolGuides() {
  const guides = useMemo(() => canonicalSeoTools([
    ...getSearchableTools(),
    ...getToolsByCategory("accessibility"),
  ]).slice().sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true })
      || a.id.localeCompare(b.id),
  ), []);

  const categoryGuides = BLOG_ARTICLES.filter((article) => article.kind === "category-guide");

  const groups = CATEGORIES
    .map((category) => ({
      id: category.id,
      name: category.name,
      tools: guides.filter((tool) => tool.category === category.id),
    }))
    .filter((group) => group.tools.length > 0);

  return (
    <AppShell>
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
        <header className="max-w-3xl space-y-4">
          <Link to="/blog" search={{ view: undefined }} className="text-sm font-semibold text-accent underline underline-offset-4">
            Blogs &amp; Guides
          </Link>
          <h1 className="text-3xl font-semibold tracking-tight text-fg sm:text-4xl">
            All enV guides
          </h1>
          <p className="text-base leading-7 text-muted">
            Browse category-level guidance and every public enV tool guide. Category guides explain the wider workflow; tool guides cover each catalogue tool.
          </p>
          <p className="text-sm text-muted" data-guide-directory-count={guides.length}>
            {guides.length.toLocaleString()} public tool guides
          </p>
        </header>

        {categoryGuides.length > 0 ? (
          <section className="mt-8" aria-labelledby="category-guide-directory">
            <div className="mb-3 border-b border-border pb-3">
              <h2 id="category-guide-directory" className="text-xl font-semibold text-fg">Category guides</h2>
              <p className="mt-1 text-sm leading-6 text-muted">Long-form guidance for complete tool categories, alongside each individual tool's reference page.</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {categoryGuides.map((article) => (
                <article key={article.slug} className="rounded-xl border border-border bg-surface p-4">
                  <h3 className="font-semibold text-fg">
                    <Link to="/blog/$slug" params={{ slug: article.slug }} className="hover:text-accent">{article.title}</Link>
                  </h3>
                  <p className="mt-2 text-sm leading-6 text-muted">{article.summary}</p>
                  <Link to="/blog/$slug" params={{ slug: article.slug }} className="mt-3 inline-flex text-sm font-semibold text-accent underline underline-offset-4">
                    Read category guide
                  </Link>
                </article>
              ))}
            </div>
          </section>
        ) : null}

        <nav aria-label="Guide categories" className="mt-8 flex flex-wrap gap-2">
          {groups.map((group) => (
            <a
              key={group.id}
              href={"#guide-category-" + group.id}
              className="rounded-full border border-border px-3 py-1.5 text-sm text-muted hover:bg-surface-2 hover:text-fg"
            >
              {group.name} ({group.tools.length.toLocaleString()})
            </a>
          ))}
        </nav>

        <div className="mt-8 space-y-10">
          {groups.map((group) => (
            <section key={group.id} id={"guide-category-" + group.id} aria-labelledby={"guide-heading-" + group.id}>
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-3">
                <h2 id={"guide-heading-" + group.id} className="text-xl font-semibold text-fg">
                  {group.name}
                </h2>
                <span className="text-xs text-muted">{group.tools.length.toLocaleString()} guides</span>
              </div>
              <ul className="grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
                {group.tools.map((tool) => (
                  <li key={tool.id} className="min-w-0">
                    <a
                      href={"/blog/tool-" + tool.id}
                      className="block rounded-lg px-2 py-2 text-sm font-medium text-accent hover:bg-surface-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      {tool.name}
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <footer className="mt-10 border-t border-border pt-5">
          <Link to="/blog" search={{ view: undefined }} className="text-sm font-semibold text-accent underline underline-offset-4">
            Return to Blogs &amp; Guides
          </Link>
        </footer>
      </main>
    </AppShell>
  );
}
