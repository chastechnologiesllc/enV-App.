import type { ToolMeta } from "@/types/tool";
import {
  ACCESSIBILITY_HUB_CLUSTERS,
  ACCESSIBILITY_HUB_CONTENT,
  accessibilityStudioDiscoveryForId,
} from "@/lib/accessibility-discovery";
import { toolPath } from "@/lib/registry";
import { accessibilityStudioGuideForId } from "@/lib/accessibility-studio-guides";

const WCAG_CRITERION_ANCHORS: Record<string, string> = {
  "1.1.1": "non-text-content",
  "1.3.1": "info-and-relationships",
  "1.4.3": "contrast-minimum",
  "1.4.4": "resize-text",
  "1.4.11": "non-text-contrast",
  "1.4.12": "text-spacing",
  "2.1.1": "keyboard",
  "2.1.2": "no-keyboard-trap",
  "2.2.2": "pause-stop-hide",
  "2.3.1": "three-flashes-or-below-threshold",
  "2.3.3": "animation-from-interactions",
  "2.4.3": "focus-order",
  "2.4.7": "focus-visible",
  "2.4.11": "focus-not-obscured-minimum",
  "2.4.12": "focus-not-obscured-enhanced",
  "2.4.13": "focus-appearance",
  "3.1.5": "reading-level",
  "3.3.1": "error-identification",
  "3.3.2": "labels-or-instructions",
  "3.3.3": "error-suggestion",
  "4.1.2": "name-role-value",
  "4.1.3": "status-messages",
};

const WORKFLOW_LINKS = [
  { label: "Check", description: "Compare colors", href: "/tools/accessibility/color-contrast-studio?mode=checker" },
  { label: "Generate", description: "Create focus CSS", href: "/tools/accessibility/focus-state-studio?mode=generator" },
  { label: "Fix", description: "Review a suggested fix", href: "/tools/accessibility/focus-state-studio?mode=helper" },
  { label: "Preview", description: "Inspect an ARIA pattern", href: "/tools/accessibility/aria-studio?mode=preview" },
  { label: "Simulate", description: "Test reduced motion", href: "/tools/accessibility/motion-reduced-motion-studio?mode=simulator" },
];

export function AccessibilityCategoryDiscovery({ tools }: { tools: ToolMeta[] }) {
  const toolsById = new Map(tools.map((tool) => [tool.id, tool]));

  return (
    <div className="mt-7 space-y-8">
      <section aria-labelledby="accessibility-hub-intro">
        <h2 id="accessibility-hub-intro" className="text-xl font-semibold">Eight focused Studios for practical accessibility work</h2>
        <p className="mt-2 max-w-4xl text-sm leading-7 text-muted">{ACCESSIBILITY_HUB_CONTENT.intro}</p>
        <nav className="mt-4 flex flex-wrap gap-2" aria-label="Jump to an Accessibility Studio workflow">
          {WORKFLOW_LINKS.map((item) => (
            <a
              key={item.label}
              href={item.href}
              title={item.description}
              className="inline-flex min-h-10 items-center rounded-full border border-border bg-surface px-3 py-2 text-sm font-medium text-fg hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {item.label}
            </a>
          ))}
        </nav>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        {ACCESSIBILITY_HUB_CLUSTERS.map((cluster) => (
          <section key={cluster.title} aria-labelledby={"accessibility-cluster-" + cluster.studioIds[0]} className="rounded-2xl border border-border bg-surface p-4">
            <h2 id={"accessibility-cluster-" + cluster.studioIds[0]} className="text-base font-semibold">{cluster.title}</h2>
            <p className="mt-1 text-sm leading-6 text-muted">{cluster.description}</p>
            <ul className="mt-3 space-y-2">
              {cluster.studioIds.map((id) => {
                const tool = toolsById.get(id);
                if (!tool) return null;
                return (
                  <li key={tool.id}>
                    <a
                      href={toolPath(tool)}
                      className="group block rounded-lg border border-border bg-surface-2 p-3 hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      <span className="font-semibold text-fg group-hover:text-accent">{tool.name}</span>
                      <span className="mt-1 block text-sm leading-6 text-muted">{accessibilityStudioDiscoveryForId(tool.id)?.seoDescription ?? tool.description}</span>
                      <span className="mt-2 inline-flex text-xs font-semibold text-accent">Open Studio <span aria-hidden="true" className="ml-1">→</span></span>
                    </a>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

      <section aria-labelledby="accessibility-hub-faq">
        <h2 id="accessibility-hub-faq" className="text-xl font-semibold">Accessibility questions</h2>
        <dl className="mt-3 divide-y divide-border rounded-xl border border-border bg-surface px-4">
          {ACCESSIBILITY_HUB_CONTENT.faqs.map((faq) => (
            <div key={faq.question} className="py-4">
              <dt className="font-semibold text-fg">{faq.question}</dt>
              <dd className="mt-2 text-sm leading-6 text-muted">{faq.answer}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="accessibility-adjacent-tools">
        <h2 id="accessibility-adjacent-tools" className="text-base font-semibold">Related enV categories</h2>
        <p className="mt-1 text-sm leading-6 text-muted">Continue with focused tools for design systems, CSS implementation, and clear writing.</p>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2 text-sm">
          <a className="font-medium text-accent underline underline-offset-4" href="/tools/design">Design tools</a>
          <a className="font-medium text-accent underline underline-offset-4" href="/tools/developer">Developer tools</a>
          <a className="font-medium text-accent underline underline-offset-4" href="/tools/text">Text tools</a>
        </div>
      </section>
    </div>
  );
}

export function AccessibilityStudioDiscovery({ tool }: { tool: ToolMeta }) {
  const copy = accessibilityStudioDiscoveryForId(tool.id);
  const guide = accessibilityStudioGuideForId(tool.id);
  if (!copy || !guide) return null;
  const faqs = [...copy.faqs, ...guide.faqs];

  return (
    <section className="mt-9 space-y-7 border-t border-border pt-7" aria-labelledby="accessibility-studio-guidance">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-accent">Accessibility reference</p>
        <h2 id="accessibility-studio-guidance" className="mt-1 text-xl font-semibold">What this Studio checks and where it helps</h2>
        <p className="mt-3 max-w-4xl text-sm leading-7 text-fg">{copy.answer}</p>
      </div>

      <section aria-labelledby="accessibility-studio-intro">
        <h3 id="accessibility-studio-intro" className="text-base font-semibold">When to use this Studio</h3>
        <p className="mt-2 max-w-4xl text-sm leading-7 text-muted">{guide.intro}</p>
      </section>

      <section aria-labelledby="accessibility-studio-how-to">
        <h3 id="accessibility-studio-how-to" className="text-base font-semibold">How to use this Studio</h3>
        <ol className="mt-3 list-decimal space-y-3 pl-5 text-sm leading-7 text-muted">
          {guide.howTo.map((step, index) => (
            <li key={index}>{step}</li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="accessibility-studio-capabilities">
        <h3 id="accessibility-studio-capabilities" className="text-base font-semibold">Studio capabilities</h3>
        <ul className="mt-3 grid gap-3 sm:grid-cols-2">
          {copy.capabilities.map((capability) => (
            <li key={capability} className="rounded-xl border border-border bg-surface p-3 text-sm leading-6 text-muted">
              {capability}
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="accessibility-studio-criteria">
        <h3 id="accessibility-studio-criteria" className="text-base font-semibold">Relevant WCAG 2.2 success criteria</h3>
        <p className="mt-1 text-sm leading-6 text-muted">These references identify review areas related to this Studio; they are not a claim that an automated result certifies conformance.</p>
        <ul className="mt-3 flex flex-wrap gap-2">
          {copy.criteria.map((criterion) => (
            <li key={criterion.id}>
              <a
                href={"https://www.w3.org/TR/WCAG22/#" + WCAG_CRITERION_ANCHORS[criterion.id]}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-sm hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <span className="font-mono font-semibold">{criterion.id}</span>
                <span>{criterion.name}</span>
                <span className="text-xs text-muted">Level {criterion.level}</span>
              </a>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="accessibility-studio-use-cases">
        <h3 id="accessibility-studio-use-cases" className="text-base font-semibold">Practical use cases</h3>
        <ul className="mt-3 grid gap-3 sm:grid-cols-2">
          {guide.useCases.map((useCase) => (
            <li key={useCase} className="rounded-xl border border-border bg-surface p-3 text-sm leading-6 text-muted">{useCase}</li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="accessibility-studio-examples">
        <h3 id="accessibility-studio-examples" className="text-base font-semibold">Example inputs and expected output</h3>
        <div className="mt-3 grid gap-3">
          {guide.examples.map((example) => (
            <article key={example.title} className="rounded-xl border border-border bg-surface p-4">
              <h4 className="font-semibold text-fg">{example.title}</h4>
              <dl className="mt-3 grid gap-3 text-sm">
                <div>
                  <dt className="font-medium text-fg">Input / action</dt>
                  <dd className="mt-1 overflow-x-auto rounded-lg bg-surface-2 p-3 font-mono text-xs leading-6 text-muted whitespace-pre-wrap">{example.input}</dd>
                </div>
                <div>
                  <dt className="font-medium text-fg">Expected result</dt>
                  <dd className="mt-1 leading-6 text-muted">{example.expectedOutput}</dd>
                </div>
              </dl>
              <p className="mt-3 text-xs leading-5 text-muted">{example.note}</p>
            </article>
          ))}
        </div>
      </section>

      <section aria-labelledby="accessibility-studio-limitations">
        <h3 id="accessibility-studio-limitations" className="text-base font-semibold">Limitations and review boundaries</h3>
        <p className="mt-2 max-w-4xl text-sm leading-7 text-muted">{guide.limitations}</p>
      </section>

      <section aria-labelledby="accessibility-studio-privacy">
        <h3 id="accessibility-studio-privacy" className="text-base font-semibold">How this Studio handles your input</h3>
        <p className="mt-2 max-w-4xl text-sm leading-7 text-muted">{guide.privacy}</p>
      </section>

      <section aria-labelledby="accessibility-studio-faq">
        <h3 id="accessibility-studio-faq" className="text-base font-semibold">Common questions</h3>
        <dl className="mt-3 divide-y divide-border rounded-xl border border-border bg-surface px-4">
          {faqs.map((faq) => (
            <div key={faq.question} className="py-4">
              <dt className="font-semibold text-fg">{faq.question}</dt>
              <dd className="mt-2 text-sm leading-6 text-muted">{faq.answer}</dd>
            </div>
          ))}
        </dl>
      </section>

      <p className="text-sm leading-6 text-muted">
        A clean snippet is not proof of conformance. Review the complete page and its interactive states with keyboard navigation and assistive technology, then
        <a href="/tools/accessibility" className="ml-1 font-semibold text-accent underline underline-offset-4">return to the Accessibility hub</a>
        {" "}to choose another Studio.
      </p>
    </section>
  );
}
