import { Fragment } from "react";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  FileText,
} from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { ACCESSIBILITY_STUDIO_CONTENT } from "@/lib/accessibility-discovery";
import { accessibilityStudioGuideForId } from "@/lib/accessibility-studio-guides";
import { AccessibilityStudioGuide } from "@/components/blog/accessibility-studio-guide";
import { getBlogArticle, type BlogArticle } from "@/data/blog-articles";
import {
  getRelatedTools,
  getSearchableTools,
  getToolsByCategory,
  getToolById,
  toolPath,
} from "@/lib/registry";
import {
  getToolDocumentation,
  toolCategoryLabel,
  toolDocumentationPath,
  toolDocumentationSummary,
  toolExecutionLabel,
  toolStatusLabel,
} from "@/lib/tool-documentation";
import type { ToolMeta } from "@/types/tool";
import { seoPageHead, articleSchema, technicalArticleSchema, isIndexableTool, articleSeoTitle, toolGuideSeoTitle, toolGuideSeoDescription, canonicalSeoTools, createCanonicalSeoToolResolver, withFaqPageSchema } from "@/lib/seo-metadata";
import { toolSocialCard, articleSocialCard } from "@/lib/seo-social-cards";

const seoGuideCandidateMap = new Map(getSearchableTools().map((tool) => [tool.id, tool]));
for (const tool of getToolsByCategory("accessibility")) seoGuideCandidateMap.set(tool.id, tool);
const CANONICAL_SEO_GUIDES = canonicalSeoTools([...seoGuideCandidateMap.values()]);
const resolveCanonicalSeoGuide = createCanonicalSeoToolResolver(CANONICAL_SEO_GUIDES);

export const Route = createFileRoute("/blog/$slug")({
  loader: ({ params }) => {
    const article = getBlogArticle(params.slug);
    if (article) return { kind: "article" as const, article };

    if (params.slug.startsWith("tool-")) {
      const toolId = params.slug.slice("tool-".length);
      // Resolve through the public list as a fallback: every result shown by the
      // guide index must map to a guide, including generated virtual tools.
      const tool = getToolById(toolId)
        ?? getSearchableTools().find((candidate) => candidate.id === toolId);
      if (tool) {
        return {
          kind: "tool" as const,
          tool,
          related: getRelatedTools(tool, 8).slice().sort((a, b) =>
            a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true })
            || a.id.localeCompare(b.id),
          ),
        };
      }
    }

    throw notFound();
  },
  head: ({ loaderData, params }) => {
    if (!loaderData) return { meta: [{ name: "robots", content: "noindex,follow" }] };
    if (loaderData.kind === "article") {
      const path = "/blog/" + params.slug;
      return seoPageHead({
        title: articleSeoTitle(loaderData.article.title),
        description: loaderData.article.summary,
        path,
        type: "article",
        ...articleSocialCard(loaderData.article),
        structuredData: (() => {
          const schema = articleSchema(loaderData.article.title, loaderData.article.summary, path, loaderData.article.category);
          const visibleFaqs = loaderData.article.sections.flatMap((section) => section.faqs ?? []);
          return visibleFaqs.length ? withFaqPageSchema(schema, visibleFaqs) : schema;
        })()
      });
    }
    const path = "/blog/tool-" + loaderData.tool.id;
    const description = toolGuideSeoDescription(loaderData.tool, CANONICAL_SEO_GUIDES);
    if (!isIndexableTool(loaderData.tool)) {
      return seoPageHead({
        title: toolGuideSeoTitle(loaderData.tool),
        description,
        path,
        type: "article",
        robots: "noindex,follow",
        ...toolSocialCard(loaderData.tool, CANONICAL_SEO_GUIDES, "guides"),
      });
    }
    const canonicalGuideTool = resolveCanonicalSeoGuide(loaderData.tool);
    if (!canonicalGuideTool) {
      return seoPageHead({
        title: toolGuideSeoTitle(loaderData.tool),
        description,
        path,
        type: "article",
        robots: "noindex,follow",
        ...toolSocialCard(loaderData.tool, CANONICAL_SEO_GUIDES, "guides"),
      });
    }
    if (canonicalGuideTool.id !== loaderData.tool.id) {
      const head = seoPageHead({
        title: toolGuideSeoTitle(loaderData.tool),
        description,
        path,
        type: "article",
        robots: "noindex,follow",
        ...toolSocialCard(loaderData.tool, CANONICAL_SEO_GUIDES, "guides"),
      });
      return {
        ...head,
        links: [{ rel: "canonical", href: "https://envtools.store/blog/tool-" + canonicalGuideTool.id }],
      };
    }
    return seoPageHead({
      title: toolGuideSeoTitle(loaderData.tool, CANONICAL_SEO_GUIDES),
      description,
      path,
      type: "article",
      ...toolSocialCard(loaderData.tool, CANONICAL_SEO_GUIDES, "guides"),
      structuredData: (() => {
        const schema = technicalArticleSchema(loaderData.tool, description, path);
        const studioCopy = ACCESSIBILITY_STUDIO_CONTENT[loaderData.tool.id];
        const studioGuide = loaderData.tool.category === "accessibility"
          ? accessibilityStudioGuideForId(loaderData.tool.id)
          : undefined;
        const visibleFaqs = [...(studioCopy?.faqs ?? []), ...(studioGuide?.faqs ?? [])];
        return visibleFaqs.length ? withFaqPageSchema(schema, visibleFaqs) : schema;
      })()
    });
  },
  component: BlogResourcePage,
});

function BlogResourcePage() {
  const resource = Route.useLoaderData();
  if (resource.kind === "tool") {
    return <ToolGuidePage tool={resource.tool} related={resource.related} />;
  }
  return <BlogArticlePage article={resource.article} />;
}

function BlogArticlePage({ article }: { article: BlogArticle }) {
  return (
    <AppShell>
      <article className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
        <Link to="/blog" search={{ view: undefined }} className="inline-flex items-center gap-2 text-sm text-muted hover:text-fg">
          <ArrowLeft size={16} aria-hidden="true" /> Blogs &amp; Guides
        </Link>
        <header className="mt-6 border-b border-border pb-6">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <span className="rounded-full bg-surface-2 px-2.5 py-1 font-medium">{article.category}</span>
            <span>{article.publishedLabel}</span>
          </div>
          <h1 className="mt-4 text-3xl font-semibold leading-tight tracking-tight text-fg sm:text-4xl">{article.title}</h1>
          <p className="mt-4 text-base leading-7 text-muted">{article.summary}</p>
        </header>
        <div className="mt-8 space-y-8">
          {article.sections.map((section) => (
            <section key={section.heading} className="space-y-3">
              <h2 className="text-xl font-semibold text-fg">{section.heading}</h2>
              {section.paragraphs.map((paragraph, paragraphIndex) => (
                <Fragment key={section.heading + "-p-" + paragraphIndex}>
                  <p className="text-base leading-7 text-muted">{paragraph}</p>
                </Fragment>
              ))}
              {section.bullets ? (
                <ul className="list-disc space-y-2 pl-5 text-sm leading-6 text-muted">
                  {section.bullets.map((item) => <li key={item}>{item}</li>)}
                </ul>
              ) : null}
              {section.links?.length ? (
                <ul className="grid gap-3 sm:grid-cols-2">
                  {section.links.map((item) => (
                    <li key={item.href + item.label} className="rounded-xl border border-border bg-surface p-3">
                      <a href={item.href} className="font-semibold text-accent underline-offset-4 hover:underline">{item.label}</a>
                      {item.description ? <p className="mt-1 text-sm leading-6 text-muted">{item.description}</p> : null}
                    </li>
                  ))}
                </ul>
              ) : null}
              {section.faqs?.length ? (
                <dl className="divide-y divide-border rounded-xl border border-border bg-surface px-4">
                  {section.faqs.map((faq) => (
                    <div key={faq.question} className="py-4">
                      <dt className="font-semibold text-fg">{faq.question}</dt>
                      <dd className="mt-2 text-sm leading-6 text-muted">{faq.answer}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
            </section>
          ))}
        </div>
        <aside className="mt-10 rounded-2xl border border-border bg-surface-2 p-5">
          <h2 className="font-semibold text-fg">Need a hand?</h2>
          <p className="mt-2 text-sm leading-6 text-muted">
            Visit the help center for practical answers, or contact enV support if something is not covered.
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            <Link to="/help" className="text-sm font-semibold text-accent underline underline-offset-4">Help center</Link>
            <Link to="/contact" className="text-sm font-semibold text-accent underline underline-offset-4">Contact support</Link>
          </div>
        </aside>
      </article>
    </AppShell>
  );
}

function ToolGuidePage({ tool, related }: { tool: ToolMeta; related: ToolMeta[] }) {
  const sections = getToolDocumentation(tool);

  return (
    <AppShell>
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
        <nav className="flex flex-wrap items-center gap-2 text-xs text-muted" aria-label="Breadcrumb">
          <Link to="/" className="hover:text-fg">Home</Link>
          <span aria-hidden="true">/</span>
          <Link to="/blog" search={{ view: undefined }} className="hover:text-fg">Blogs &amp; Guides</Link>
          <span aria-hidden="true">/</span>
          <span className="text-fg">Tool documentation</span>
        </nav>

        <header className="mt-6 border-b border-border pb-7">
          <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-border bg-surface-2 px-3 py-1 text-xs font-medium text-muted">
            <BookOpen size={14} aria-hidden="true" /> Complete tool reference
          </div>
          <h1 className="max-w-4xl text-3xl font-semibold leading-tight tracking-tight text-fg sm:text-4xl">
            {tool.name}: documentation and usage guide
          </h1>
          <p className="mt-4 max-w-3xl text-base leading-7 text-muted">{toolDocumentationSummary(tool)}</p>
          <div className="mt-4 flex flex-wrap gap-2 text-xs">
            <span className="rounded-full border border-border px-3 py-1.5 text-muted">{toolCategoryLabel(tool)}</span>
            <span className="rounded-full border border-border px-3 py-1.5 text-muted">{toolStatusLabel(tool)}</span>
            <span className="rounded-full border border-border px-3 py-1.5 text-muted">{toolExecutionLabel(tool)}</span>
            {tool.requiresAuth ? <span className="rounded-full border border-border px-3 py-1.5 text-muted">Sign-in required</span> : null}
          </div>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link
              to={toolPath(tool)}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-white hover:opacity-90"
            >
              Open {tool.name} <ArrowUpRight size={16} aria-hidden="true" />
            </Link>
          </div>
        </header>

        <div className="mt-8 grid gap-8 lg:grid-cols-[14rem_minmax(0,1fr)]">
          <aside className="h-fit rounded-2xl border border-border bg-surface p-4 lg:sticky lg:top-24">
            <h2 className="text-sm font-semibold text-fg">On this page</h2>
            <nav aria-label="On this page" className="mt-3">
              <ul className="space-y-1.5">
                {sections.map((section) => (
                  <li key={section.id}>
                    <a
                      href={"#" + section.id}
                      className="block rounded-lg px-2 py-1.5 text-sm leading-5 text-muted hover:bg-surface-2 hover:text-fg"
                    >
                      {section.heading}
                    </a>
                  </li>
                ))}
                {tool.category === "accessibility" ? (
                  <li>
                    <a href="#accessibility-studio-reference" className="block rounded-lg px-2 py-1.5 text-sm leading-5 text-muted hover:bg-surface-2 hover:text-fg">
                      Accessibility Studio reference
                    </a>
                  </li>
                ) : null}
              </ul>
            </nav>
            <div className="mt-5 border-t border-border pt-4">
              <p className="text-xs leading-5 text-muted">
                This guide is derived from enV's current tool catalogue. The tool page is the source of truth for live controls, accepted formats, service notices, and limits.
              </p>
            </div>
          </aside>

          <article className="min-w-0">
            <div className="space-y-9">
              {sections.map((section) => (
                <section key={section.id} id={section.id} className="scroll-mt-24 space-y-3" aria-labelledby={section.id + "-heading"}>
                  <h2 id={section.id + "-heading"} className="text-xl font-semibold tracking-tight text-fg">{section.heading}</h2>
                  {section.paragraphs.map((paragraph, index) => (
                    <p key={section.id + "-p-" + index} className="text-base leading-7 text-muted">{paragraph}</p>
                  ))}
                  {section.steps ? (
                    <ol className="list-decimal space-y-2 pl-5 text-sm leading-6 text-muted">
                      {section.steps.map((step, index) => <li key={section.id + "-step-" + index}>{step}</li>)}
                    </ol>
                  ) : null}
                  {section.bullets ? (
                    <ul className="list-disc space-y-2 pl-5 text-sm leading-6 text-muted">
                      {section.bullets.map((item, index) => <li key={section.id + "-b-" + index}>{item}</li>)}
                    </ul>
                  ) : null}
                </section>
              ))}
            </div>
            {tool.category === "accessibility" ? <AccessibilityStudioGuide tool={tool} /> : null}
            {tool.category === "ai" ? (
              <section className="mt-10 rounded-xl border border-border bg-surface p-5" aria-labelledby="ai-category-guide-heading">
                <h2 id="ai-category-guide-heading" className="font-semibold text-fg">Explore the AI category guide</h2>
                <p className="mt-2 text-sm leading-6 text-muted">
                  Read the category overview for practical guidance on choosing an AI micro-tool, checking its processing notes, and reviewing generated drafts.
                </p>
                <Link
                  to="/blog/$slug"
                  params={{ slug: "ai-micro-tools-guide" }}
                  className="mt-3 inline-flex text-sm font-semibold text-accent underline underline-offset-4"
                >
                  Read the AI micro-tools category guide
                </Link>
              </section>
            ) : null}

            <section className="mt-10 border-t border-border pt-7" aria-labelledby="related-tools-heading">
              <h2 id="related-tools-heading" className="text-xl font-semibold text-fg">Related tools and next steps</h2>
              <p className="mt-2 text-sm leading-6 text-muted">
                Use a related tool when the task needs a different input, output, or operation. Each resource opens a tool page or its own documentation entry.
              </p>
              {related.length > 0 ? (
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {related.map((item) => (
                    <article key={item.id} className="rounded-xl border border-border bg-surface p-4">
                      <h3 className="font-semibold text-fg">{item.name}</h3>
                      <p className="mt-1 text-sm leading-5 text-muted">{toolDocumentationSummary(item)}</p>
                      <div className="mt-3 flex flex-wrap gap-3">
                        <a href={toolDocumentationPath(item)} className="text-sm font-semibold text-accent">
                          Read the full guide
                        </a>
                        <Link to={toolPath(item)} className="text-sm font-medium text-muted hover:text-fg">
                          Open tool
                        </Link>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <p className="mt-4 text-sm text-muted">There are no additional related tools listed in the current catalogue.</p>
              )}
            </section>

            <aside className="mt-10 rounded-2xl border border-border bg-surface-2 p-5">
              <div className="flex gap-3">
                <FileText size={20} className="mt-0.5 shrink-0 text-muted" aria-hidden="true" />
                <div>
                  <h2 className="font-semibold text-fg">Report missing or unclear instructions</h2>
                  <p className="mt-2 text-sm leading-6 text-muted">
                    Tell support the tool name, the step that failed, and any non-sensitive error message. Do not send passwords, private keys, or confidential source files.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-3">
                    <Link to="/help" className="text-sm font-semibold text-accent underline underline-offset-4">Help center</Link>
                    <Link to="/contact" className="text-sm font-semibold text-accent underline underline-offset-4">Contact support</Link>
                    <Link to={toolPath(tool)} className="inline-flex items-center gap-1 text-sm font-semibold text-accent underline underline-offset-4">
                      Return to tool <ArrowUpRight size={13} aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              </div>
            </aside>
          </article>
        </div>
      </main>
    </AppShell>
  );
}
