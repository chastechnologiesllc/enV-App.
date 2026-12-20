import type { ToolMeta } from "@/types/tool";
import { accessibilityStudioDiscoveryForId } from "@/lib/accessibility-discovery";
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

export function AccessibilityStudioGuide({ tool }: { tool: ToolMeta }) {
  const copy = accessibilityStudioDiscoveryForId(tool.id);
  const guide = accessibilityStudioGuideForId(tool.id);
  if (!copy || !guide) return null;

  const faqs = [...copy.faqs, ...guide.faqs];

  return (
    <section
      id="accessibility-studio-reference"
      className="mt-10 space-y-8 border-t border-border pt-8"
      aria-labelledby="accessibility-studio-reference-heading"
    >
      <header className="space-y-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-accent">Accessibility reference guide</p>
        <h2 id="accessibility-studio-reference-heading" className="text-2xl font-semibold tracking-tight text-fg">
          {tool.name}: full Studio guidance
        </h2>
        <p className="max-w-4xl text-base leading-7 text-muted">{copy.answer}</p>
        <p className="text-sm leading-6 text-muted">
          This detailed reference belongs to the enV Blogs &amp; Guides library. The tool interface remains focused on the task; this page carries the supporting instructions and standards.
        </p>
      </header>

      <section className="space-y-3" aria-labelledby="accessibility-studio-when-to-use">
        <h3 id="accessibility-studio-when-to-use" className="text-xl font-semibold text-fg">When to use this Studio</h3>
        <p className="max-w-4xl text-base leading-7 text-muted">{guide.intro}</p>
      </section>

      <section className="space-y-3" aria-labelledby="accessibility-studio-how-to-use">
        <h3 id="accessibility-studio-how-to-use" className="text-xl font-semibold text-fg">How to use this Studio</h3>
        <ol className="list-decimal space-y-3 pl-5 text-sm leading-7 text-muted">
          {guide.howTo.map((step, index) => <li key={tool.id + "-step-" + index}>{step}</li>)}
        </ol>
      </section>

      <section className="space-y-3" aria-labelledby="accessibility-studio-capabilities">
        <h3 id="accessibility-studio-capabilities" className="text-xl font-semibold text-fg">Studio capabilities</h3>
        <ul className="grid gap-3 sm:grid-cols-2">
          {copy.capabilities.map((capability) => (
            <li key={capability} className="rounded-xl border border-border bg-surface p-4 text-sm leading-6 text-muted">
              {capability}
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-3" aria-labelledby="accessibility-studio-wcag">
        <h3 id="accessibility-studio-wcag" className="text-xl font-semibold text-fg">Relevant WCAG 2.2 success criteria</h3>
        <p className="text-sm leading-6 text-muted">
          These references identify review areas related to this Studio. They do not mean that an automated result certifies a page or product as conformant.
        </p>
        <ul className="flex flex-wrap gap-2">
          {copy.criteria.map((criterion) => {
            const anchor = WCAG_CRITERION_ANCHORS[criterion.id];
            return (
              <li key={criterion.id}>
                <a
                  href={"https://www.w3.org/TR/WCAG22/#" + (anchor ?? criterion.id.replaceAll(".", ""))}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-sm hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <span className="font-mono font-semibold text-fg">{criterion.id}</span>
                  <span className="text-muted">{criterion.name}</span>
                  <span className="text-xs text-muted">Level {criterion.level}</span>
                </a>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="space-y-3" aria-labelledby="accessibility-studio-use-cases">
        <h3 id="accessibility-studio-use-cases" className="text-xl font-semibold text-fg">Practical use cases</h3>
        <ul className="grid gap-3 sm:grid-cols-2">
          {guide.useCases.map((useCase) => (
            <li key={useCase} className="rounded-xl border border-border bg-surface p-4 text-sm leading-6 text-muted">{useCase}</li>
          ))}
        </ul>
      </section>

      <section className="space-y-3" aria-labelledby="accessibility-studio-examples">
        <h3 id="accessibility-studio-examples" className="text-xl font-semibold text-fg">Example inputs and expected output</h3>
        <div className="grid gap-3">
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

      <section className="space-y-3" aria-labelledby="accessibility-studio-limitations">
        <h3 id="accessibility-studio-limitations" className="text-xl font-semibold text-fg">Limitations and review boundaries</h3>
        <p className="max-w-4xl text-base leading-7 text-muted">{guide.limitations}</p>
      </section>

      <section className="space-y-3" aria-labelledby="accessibility-studio-privacy">
        <h3 id="accessibility-studio-privacy" className="text-xl font-semibold text-fg">How this Studio handles your input</h3>
        <p className="max-w-4xl text-base leading-7 text-muted">{guide.privacy}</p>
      </section>

      <section className="space-y-3" aria-labelledby="accessibility-studio-faqs">
        <h3 id="accessibility-studio-faqs" className="text-xl font-semibold text-fg">Common questions</h3>
        <dl className="divide-y divide-border rounded-xl border border-border bg-surface px-4">
          {faqs.map((faq) => (
            <div key={faq.question} className="py-4">
              <dt className="font-semibold text-fg">{faq.question}</dt>
              <dd className="mt-2 text-sm leading-6 text-muted">{faq.answer}</dd>
            </div>
          ))}
        </dl>
      </section>

      <p className="text-sm leading-6 text-muted">
        A clean snippet is not proof of conformance. Review the complete page and interactive states with keyboard navigation and assistive technology. Read the
        <a href="/blog/accessibility-studios-guide" className="ml-1 font-semibold text-accent underline underline-offset-4">Accessibility Studios overview</a>
        {" "}to choose another Studio.
      </p>
    </section>
  );
}
