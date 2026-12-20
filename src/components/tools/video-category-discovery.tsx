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
} from "@/lib/video-discovery";

function tierSort(a: ToolMeta, b: ToolMeta) {
  return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}

function platformTool(tools: readonly ToolMeta[], slug: string) {
  return tools.find((tool) => tool.slug === slug || tool.id === slug);
}

export function VideoCategoryDiscovery({ tools }: { tools: ToolMeta[] }) {
  const flagship = tools.filter((tool) => getVideoTier(tool) === "A").sort(tierSort);
  const supporting = tools.filter((tool) => getVideoTier(tool) === "B").sort(tierSort);
  const consolidated = tools.filter((tool) => getVideoTier(tool) === "C").sort(tierSort);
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

      <section aria-labelledby="video-flagship-tools">
        <div className="mb-4">
          <h2 id="video-flagship-tools" className="text-2xl font-semibold">Flagship video tools</h2>
          <p className="mt-1 text-sm leading-6 text-muted">Start with the main editing, conversion, transcription and file-analysis workflows.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {flagship.map((tool) => (
            <div key={tool.id} id={"video-" + tool.slug}>
              <ToolCard tool={tool} />
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="video-supporting-tools">
        <div className="mb-4">
          <h2 id="video-supporting-tools" className="text-2xl font-semibold">Supporting video utilities</h2>
          <p className="mt-1 text-sm leading-6 text-muted">Focused browser checks, frame utilities, audio workflows, bitrate references and additional output formats.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {supporting.map((tool) => (
            <div key={tool.id} id={"video-" + tool.slug}>
              <ToolCard tool={tool} />
            </div>
          ))}
        </div>
      </section>

      <section id="platform-presets" aria-labelledby="video-platform-presets">
        <div className="mb-4">
          <h2 id="video-platform-presets" className="text-2xl font-semibold">Video export presets by platform</h2>
          <p className="mt-1 max-w-4xl text-sm leading-6 text-muted">Use these references to compare aspect ratio, resolution, frame rate, bitrate and file-size considerations. Always recheck the platform's current upload rules before publishing.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {platformRecords.map((preset) => (
            <article key={preset.id} className="rounded-xl border border-border bg-surface p-4">
              <h3 className="font-semibold">{preset.name}</h3>
              <p className="mt-1 text-sm text-muted">{preset.note}</p>
              {preset.tool ? (
                <a className="mt-3 inline-flex min-h-10 items-center text-sm font-semibold text-accent underline underline-offset-4" href={toolPath(preset.tool)}>
                  Open {preset.name} preset
                </a>
              ) : (
                <a className="mt-3 inline-flex min-h-10 items-center text-sm font-semibold text-accent underline underline-offset-4" href="#platform-presets">
                  View {preset.name} guidance
                </a>
              )}
            </article>
          ))}
        </div>
      </section>

      <section aria-labelledby="video-processing-privacy" className="rounded-2xl border border-border p-5 sm:p-7">
        <h2 id="video-processing-privacy" className="text-xl font-semibold">Processing and privacy</h2>
        <p className="mt-3 max-w-4xl text-sm leading-7 text-muted">
          Processing depends on the tool. Local inspectors and supported browser workflows operate on the selected device; FFmpeg-backed conversion and editing tasks use the configured enV media processor, while URL-based tools use the enV media service. Video to Text runs multilingual Whisper Base on the device and does not upload the selected video for transcription. Read each tool's processing notice before you choose a file or URL.
        </p>
      </section>

      <section aria-labelledby="video-consolidated-tools">
        <div className="mb-4">
          <h2 id="video-consolidated-tools" className="text-xl font-semibold">More video helpers and platform variants</h2>
          <p className="mt-1 text-sm leading-6 text-muted">All remaining registered tools stay available. Closely related calculators and helpers are consolidated under their parent workflow or the platform presets above rather than promoted as near-duplicate search pages.</p>
        </div>
        <details className="rounded-xl border border-border bg-surface">
          <summary className="cursor-pointer px-4 py-4 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
            Browse consolidated utilities ({consolidated.length})
          </summary>
          <ul className="grid gap-x-8 divide-y divide-border px-4 pb-2 sm:grid-cols-2">
            {consolidated.map((tool) => {
              const policy = videoDiscoveryPolicy(tool.id);
              const target = policy.canonicalPath;
              return (
                <li key={tool.id} className="flex min-w-0 items-start justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <a className="text-sm font-medium text-fg underline underline-offset-4 hover:text-accent" href={policy.canonicalKind === "redirect" ? target : toolPath(tool)}>{tool.name}</a>
                    <p className="mt-1 text-xs leading-5 text-muted">{videoToolSummary(tool)}</p>
                  </div>
                  <a className="shrink-0 text-xs font-semibold text-accent underline underline-offset-4" href={target}>Canonical</a>
                </li>
              );
            })}
          </ul>
        </details>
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
  const summary = videoToolSummary(tool);
  const policy = videoDiscoveryPolicy(tool.id);
  if (!policy.indexable) return null;
  const isLocal = tool.id === "video-to-text" || (tool.clientSide && !tool.requiresBackend && tool.id !== "video-noise-reducer");
  const faqs = videoToolFaqs(tool);
  const processing = tool.id === "video-to-text"
    ? "Speech recognition runs locally on this device with the multilingual Whisper Base Q5_1 model. The selected video is not uploaded for transcription; the first model download requires an internet connection."
    : isLocal
      ? "This workflow is marked for browser-side execution. The exact codecs and media APIs available depend on the current browser and device."
      : tool.engine.type === "url-media" || tool.engine.type === "url-media-info"
        ? "This workflow uses the enV media service to inspect or process a supported public media URL. Submit only media you are authorized to access."
        : "This workflow uses the configured enV media processor. The selected media is sent to that endpoint; do not submit confidential files unless you are authorized to do so.";

  return (
    <section aria-labelledby="video-tool-guide" className="mt-8 space-y-5 border-t border-border pt-7">
      <div>
        <h2 id="video-tool-guide" className="text-xl font-semibold">How to use {tool.name}</h2>
        <p className="mt-3 max-w-4xl text-sm leading-7 text-muted">{summary}</p>
      </div>
      <div>
        <h3 className="font-semibold">Before you start</h3>
        <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm leading-6 text-muted">
          <li>Check the accepted input type and the controls shown in the tool.</li>
          <li>Use a representative file or enter the values requested by the workflow.</li>
          <li>Review the selected output format, dimensions, timing or quality settings before running the task.</li>
          <li>Preview the result and verify it in the app or platform where you intend to use it.</li>
        </ol>
      </div>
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
