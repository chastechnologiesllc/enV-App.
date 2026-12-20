import { useMemo, useState } from "react";
import type { ToolMeta } from "@/types/tool";
import { ToolCard } from "@/components/tools/tool-card";
import { toolPath } from "@/lib/registry";
import {
  VIDEO_CATEGORY_CONTENT,
  VIDEO_PLATFORM_PRESETS,
  getVideoTier,
  videoDiscoveryPolicy,
  videoToolSummary,
  videoToolFaqs,
  videoToolClusters,
  videoProcessingLabel,
  videoToolDirectAnswer,
  videoToolGuideSteps,
  VIDEO_PLATFORM_REFERENCE_DATA,
  videoPlatformReferencesForTool,
} from "@/lib/video-discovery";

function tierSort(a: ToolMeta, b: ToolMeta) {
  return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}

function platformTool(tools: readonly ToolMeta[], slug: string) {
  return tools.find((tool) => tool.slug === slug || tool.id === slug);
}

function VideoPlatformReferenceTable({ item }: { item: (typeof VIDEO_PLATFORM_REFERENCE_DATA)[number] }) {
  return (
    <article className="rounded-xl border border-border bg-surface p-4">
      <h4 className="font-semibold">{item.title}</h4>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[460px] border-collapse text-left text-xs">
          <thead className="bg-surface-2 text-muted">
            <tr>{item.columns.map((column) => <th key={column} scope="col" className="px-3 py-2 font-semibold">{column}</th>)}</tr>
          </thead>
          <tbody>
            {item.rows.map((values, rowIndex) => (
              <tr key={rowIndex} className="border-t border-border">
                {values.map((value, cellIndex) => <td key={cellIndex} className="px-3 py-2 text-muted">{value}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs leading-5 text-muted">{item.note}</p>
      <a className="mt-2 inline-flex min-h-9 items-center text-xs font-semibold text-accent underline underline-offset-4" href={item.sourceUrl} target="_blank" rel="noreferrer">
        {item.sourceLabel}
      </a>
    </article>
  );
}

export function VideoCategoryDiscovery({ tools }: { tools: ToolMeta[] }) {
  const flagship = tools.filter((tool) => getVideoTier(tool) === "A").sort(tierSort);
  const supporting = tools.filter((tool) => getVideoTier(tool) === "B").sort(tierSort);
  const consolidated = tools.filter((tool) => getVideoTier(tool) === "C").sort(tierSort);
  const clusters = useMemo(() => videoToolClusters(tools), [tools]);
  const [supportingQuery, setSupportingQuery] = useState("");
  const filteredSupporting = useMemo(() => {
    const query = supportingQuery.trim().toLocaleLowerCase();
    if (!query) return supporting;
    return supporting.filter((tool) => [
      tool.name,
      tool.description,
      ...(tool.keywords ?? []),
      ...(tool.tags ?? []),
    ].join(" ").toLocaleLowerCase().includes(query));
  }, [supporting, supportingQuery]);
  const platformRecords = VIDEO_PLATFORM_PRESETS.map((preset) => ({
    ...preset,
    tool: platformTool(tools, preset.slug),
  }));

  return (
    <div className="mt-7 space-y-10">
      <section aria-labelledby="video-direct-answer" className="rounded-2xl border border-border bg-surface p-5 sm:p-7">
        <h2 id="video-direct-answer" className="text-xl font-semibold">Find the right video tool</h2>
        <p className="mt-3 max-w-4xl text-sm leading-7 text-muted">{VIDEO_CATEGORY_CONTENT.directAnswer}</p>
        <p className="mt-3 text-sm leading-7 text-muted">{VIDEO_CATEGORY_CONTENT.intro}</p>
        <p className="mt-4 text-xs text-muted">
          {tools.length} registered video tools · {flagship.length} flagship pages · {supporting.length} supporting pages · {consolidated.length} consolidated and hub-only utilities
        </p>
      </section>

      <nav aria-label="Video task clusters" className="flex flex-wrap gap-2">
        {clusters.map((cluster) => (
          <a
            key={cluster.id}
            href={"#video-cluster-" + cluster.id}
            className="inline-flex min-h-10 items-center rounded-full border border-border px-3 py-2 text-xs font-semibold text-fg underline-offset-4 hover:bg-surface-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            title={cluster.label}
          >
            {cluster.shortLabel} ({cluster.tools.length})
          </a>
        ))}
      </nav>

      <section aria-labelledby="video-flagship-tools">
        <div className="mb-4">
          <h2 id="video-flagship-tools" className="text-2xl font-semibold">Flagship video tools</h2>
          <p className="mt-1 text-sm leading-6 text-muted">Start with the main editing, conversion, transcription and file-analysis workflows. Processing labels describe the registered execution path; check the individual tool's runtime notice before using it.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {flagship.map((tool) => (
            <div key={tool.id} id={"video-" + tool.slug}>
              <ToolCard tool={tool} />
              <p className="px-1 pt-2 text-xs text-muted">{videoProcessingLabel(tool)}</p>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="video-supporting-tools">
        <div className="mb-4">
          <h2 id="video-supporting-tools" className="text-2xl font-semibold">Supporting video utilities</h2>
          <p className="mt-1 text-sm leading-6 text-muted">Filter the 28 supporting tools by task, format or platform instead of scanning a second long card grid.</p>
        </div>
        <div className="mb-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
          <div>
            <label htmlFor="video-supporting-filter" className="mb-1 block text-xs font-semibold text-muted">Filter supporting tools</label>
            <input
              id="video-supporting-filter"
              type="search"
              value={supportingQuery}
              onChange={(event) => setSupportingQuery(event.currentTarget.value)}
              placeholder="Search by tool, format or platform"
              className="min-h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent"
            />
          </div>
          <p className="pb-2 text-xs text-muted" aria-live="polite">Showing {filteredSupporting.length} of {supporting.length}</p>
        </div>
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full min-w-[680px] border-collapse text-left text-sm">
            <thead className="bg-surface-2 text-xs text-muted">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold">Tool</th>
                <th scope="col" className="px-4 py-3 font-semibold">What it helps with</th>
                <th scope="col" className="px-4 py-3 font-semibold">Processing path</th>
              </tr>
            </thead>
            <tbody>
              {filteredSupporting.map((tool) => (
                <tr key={tool.id} className="border-t border-border align-top">
                  <td className="px-4 py-3 font-semibold">
                    <a href={toolPath(tool)} className="text-accent underline underline-offset-4">{tool.name}</a>
                  </td>
                  <td className="px-4 py-3 text-muted">{videoToolSummary(tool)}</td>
                  <td className="px-4 py-3 text-muted">{videoProcessingLabel(tool)}</td>
                </tr>
              ))}
              {filteredSupporting.length === 0 ? (
                <tr><td colSpan={3} className="px-4 py-6 text-center text-sm text-muted">No supporting tools match that search.</td></tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>

      <section id="platform-presets" aria-labelledby="video-platform-presets">
        <div className="mb-4">
          <h2 id="video-platform-presets" className="text-2xl font-semibold">Video export presets by platform</h2>
          <p className="mt-1 max-w-4xl text-sm leading-6 text-muted">Use these references to compare aspect ratio, resolution, frame rate, bitrate and file-size considerations. Always recheck the platform's current upload rules before publishing.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {platformRecords.map((preset) => {
            const policy = preset.tool ? videoDiscoveryPolicy(preset.tool.id) : null;
            const href = preset.tool && policy
              ? policy.canonicalKind === "hub" ? "#video-tool-" + preset.tool.id : toolPath(preset.tool)
              : "#video-cluster-platform-presets";
            return (
              <article key={preset.id} className="rounded-xl border border-border bg-surface p-4">
                <h3 className="font-semibold">{preset.name}</h3>
                <p className="mt-1 text-sm text-muted">{preset.note}</p>
                <a className="mt-3 inline-flex min-h-10 items-center text-sm font-semibold text-accent underline underline-offset-4" href={href}>
                  {preset.tool ? "Open " + preset.name + " preset guidance" : "View " + preset.name + " guidance"}
                </a>
              </article>
            );
          })}
        </div>
        <p className="mt-3 text-xs leading-5 text-muted">Platform-specific calculators and helper variants remain in the grouped directory below. A canonical hub anchor is used where the research consolidates a near-duplicate preset.</p>
        <div className="mt-6 space-y-4">
          <h3 className="text-lg font-semibold">Platform upload and encoding references</h3>
          <p className="max-w-4xl text-sm leading-6 text-muted">These source-backed reference values help plan bitrate and output size. Platform limits and recommendations can change, and account or encoder behavior can differ; confirm the current platform rules before exporting.</p>
          <div className="grid gap-4 lg:grid-cols-2">
            {VIDEO_PLATFORM_REFERENCE_DATA.map((item) => <VideoPlatformReferenceTable key={item.id} item={item} />)}
          </div>
        </div>
      </section>

      <section aria-labelledby="video-processing-privacy" className="rounded-2xl border border-border p-5 sm:p-7">
        <h2 id="video-processing-privacy" className="text-xl font-semibold">Processing and privacy</h2>
        <p className="mt-3 max-w-4xl text-sm leading-7 text-muted">
          Processing depends on the tool. Local inspectors and supported browser workflows operate on the selected device; FFmpeg-backed conversion and editing tasks use the configured enV media processor, while URL-based tools use the enV media service. Video to Text runs multilingual Whisper Base on the device and does not upload the selected video for transcription. Numeric calculators and platform references do not need a video upload. Read each tool's processing notice before you choose a file or URL.
        </p>
      </section>

      <section aria-labelledby="video-task-clusters">
        <div className="mb-4">
          <h2 id="video-task-clusters" className="text-xl font-semibold">Browse all video tools by task cluster</h2>
          <p className="mt-1 text-sm leading-6 text-muted">All 138 registry records are grouped into the nine intent clusters in the research. Tier A and B pages are highlighted above; Tier C utilities remain linked here without becoming separate indexed landing pages.</p>
        </div>
        <div className="space-y-3">
          {clusters.map((cluster) => (
            <details key={cluster.id} id={"video-cluster-" + cluster.id} className="rounded-xl border border-border bg-surface">
              <summary className="cursor-pointer px-4 py-4 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                {cluster.label} ({cluster.tools.length})
              </summary>
              <p className="px-4 pb-3 text-sm leading-6 text-muted">{cluster.description}</p>
              <ul className="grid gap-x-8 divide-y divide-border px-4 pb-2 sm:grid-cols-2">
                {cluster.tools.map((tool) => {
                  const policy = videoDiscoveryPolicy(tool.id);
                  const target = policy.canonicalPath;
                  const href = policy.canonicalKind === "redirect" ? target : toolPath(tool);
                  return (
                    <li key={tool.id} id={"video-tool-" + tool.id} className="flex min-w-0 items-start justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <a className="text-sm font-medium text-fg underline underline-offset-4 hover:text-accent" href={href}>{tool.name}</a>
                        <p className="mt-1 text-xs leading-5 text-muted">{videoToolSummary(tool)}</p>
                      </div>
                      <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-muted" title="Search indexing tier">
                        Tier {policy.tier}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </details>
          ))}
        </div>
      </section>

      <section aria-labelledby="video-related-categories" className="border-t border-border pt-7">
        <h2 id="video-related-categories" className="text-lg font-semibold">Related enV tools</h2>
        <p className="mt-2 text-sm leading-6 text-muted">Continue a video workflow with relevant audio, image or design tools when you need to refine the soundtrack, prepare a still frame, or create supporting artwork.</p>
        <ul className="mt-3 flex flex-wrap gap-3 text-sm">
          <li><a className="font-semibold text-accent underline underline-offset-4" href="/tools/audio">Audio tools</a></li>
          <li><a className="font-semibold text-accent underline underline-offset-4" href="/tools/image">Image tools</a></li>
          <li><a className="font-semibold text-accent underline underline-offset-4" href="/tools/design">Design tools</a></li>
        </ul>
      </section>

      <section aria-labelledby="video-faq">
        <h2 id="video-faq" className="mb-4 text-2xl font-semibold">Video tools: common questions</h2>
        <div className="space-y-3">
          {VIDEO_CATEGORY_CONTENT.faqs.map((faq) => (
            <details key={faq.question} className="rounded-xl border border-border bg-surface px-4 py-3">
              <summary className="cursor-pointer font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">{faq.question}</summary>
              <p className="mt-3 text-sm leading-7 text-muted">{faq.answer}</p>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}

export function VideoToolDiscovery({ tool }: { tool: ToolMeta }) {
  const policy = videoDiscoveryPolicy(tool.id);
  if (!policy.indexable) return null;
  const faqs = videoToolFaqs(tool);
  const processing = faqs[0]?.answer ?? "Check this tool's processing notice before selecting a file or URL.";

  return (
    <section aria-labelledby="video-tool-guide" className="mt-8 space-y-5 border-t border-border pt-7">
      <div>
        <h2 id="video-tool-guide" className="text-xl font-semibold">How to use {tool.name}</h2>
        <p className="mt-3 max-w-4xl text-sm leading-7 text-muted">{videoToolDirectAnswer(tool)}</p>
        <p className="mt-3 text-xs font-semibold text-muted">Processing path: {videoProcessingLabel(tool)}</p>
      </div>
      <div>
        <h3 className="font-semibold">Before you start</h3>
        <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm leading-6 text-muted">
          {videoToolGuideSteps(tool).map((step) => <li key={step}>{step}</li>)}
        </ol>
      </div>
      {tool.id === "video-to-subtitles" ? (
        <section aria-labelledby="video-caption-accessibility">
          <h3 id="video-caption-accessibility" className="font-semibold">Caption accessibility</h3>
          <p className="mt-2 text-sm leading-7 text-muted">
            For prerecorded synchronized media, review the captions against W3C WCAG 2.2 Success Criterion 1.2.2. Generated subtitles are a draft: check timing, speaker identification, meaningful sound cues and transcription accuracy before publishing.
          </p>
          <a className="mt-2 inline-flex min-h-9 items-center text-sm font-semibold text-accent underline underline-offset-4" href="https://www.w3.org/WAI/WCAG22/Understanding/captions-prerecorded.html" target="_blank" rel="noreferrer">
            W3C: Understanding Captions (Prerecorded)
          </a>
        </section>
      ) : null}
      {videoPlatformReferencesForTool(tool.id).length > 0 ? (
        <section aria-labelledby="video-tool-platform-references">
          <h3 id="video-tool-platform-references" className="font-semibold">Platform reference data</h3>
          <div className="mt-3 space-y-4">
            {videoPlatformReferencesForTool(tool.id).map((item) => <VideoPlatformReferenceTable key={item.id} item={item} />)}
          </div>
        </section>
      ) : null}
      <section aria-labelledby="video-tool-faq">
        <h3 id="video-tool-faq" className="font-semibold">Common questions about {tool.name}</h3>
        <div className="mt-3 space-y-3">
          {faqs.map((faq) => (
            <details key={faq.question} className="rounded-xl border border-border bg-surface px-4 py-3">
              <summary className="cursor-pointer text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">{faq.question}</summary>
              <p className="mt-3 text-sm leading-7 text-muted">{faq.answer}</p>
            </details>
          ))}
        </div>
      </section>
      <div>
        <h3 className="font-semibold">Processing disclosure</h3>
        <p className="mt-2 text-sm leading-7 text-muted">{processing}</p>
      </div>
    </section>
  );
}
