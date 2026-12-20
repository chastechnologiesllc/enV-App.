import { createFileRoute } from "@tanstack/react-router";
import { SocialLinks } from "@/components/social/social-links";
import { InfoPage } from "@/components/layout/info-page";
import { seoPageHead, pageSchema, OFFICIAL_BRAND_DESCRIPTION } from "@/lib/seo-metadata";

export const Route = createFileRoute("/about")({
  head: () => seoPageHead({
    title: "About enV | Workspaces and Online Tools",
    description: "enV is a marketplace of workspaces and tools for any kind of work — development, design, audio, video, files, data, and more—available on web, Android, and iOS.",
    path: "/about",
    structuredData: pageSchema("About enV", OFFICIAL_BRAND_DESCRIPTION + " Developed and operated by chAs Technologies LLC.", "/about", "AboutPage")
  }),
  component: About
});

function About() {
  return (
    <InfoPage title="About enV">
      <div className="space-y-8">
        <section className="rounded-2xl border border-border bg-surface-2 p-5 sm:p-8">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">About the platform</p>
          <h2 className="mt-3 max-w-2xl text-2xl font-semibold leading-tight text-fg sm:text-3xl">
            All the tools and workspaces in one place.
          </h2>
          <p className="mt-4 max-w-3xl text-base leading-7 text-muted">
            enV is a marketplace of workspaces and online tools for any kind of work — technical, creative, business, everyday, and more. From development and design to audio, video, files, and data, it brings thousands of focused tools together in one simple, searchable place—available on web, Android, and iOS—with many tools processing your work directly on your device.
          </p>
          <p className="mt-3 max-w-3xl text-sm leading-6 text-muted">
            Use enV across Web, Android and iOS. Each product area is built for its platform, with clear information about the capabilities, supported inputs and processing requirements of individual tools.
          </p>
        </section>

        <section className="grid gap-3 sm:grid-cols-3" aria-label="What enV offers">
          <article className="rounded-xl border border-border bg-surface p-4">
            <h3 className="font-semibold text-fg">Work at every scale</h3>
            <p className="mt-2 text-sm leading-6 text-muted">
              Explore specialist workspaces for development, design, business, commerce and media production, alongside focused tools for specific tasks.
            </p>
          </article>
          <article className="rounded-xl border border-border bg-surface p-4">
            <h3 className="font-semibold text-fg">Use enV across devices</h3>
            <p className="mt-2 text-sm leading-6 text-muted">
              Access the enV platform through the Web experience and dedicated native Android and iOS apps.
            </p>
          </article>
          <article className="rounded-xl border border-border bg-surface p-4">
            <h3 className="font-semibold text-fg">Know how each capability works</h3>
            <p className="mt-2 text-sm leading-6 text-muted">
              From full workspaces to focused utilities, each tool explains its supported inputs, outputs, processing location and important limitations.
            </p>
          </article>
        </section>

        <section className="rounded-2xl border border-border bg-surface p-5 sm:p-6">
          <div className="grid items-center gap-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
            <div className="flex items-center">
              <img
                src="/chas-technologies-logo-transparent.webp"
                alt="chAs Technologies LLC logo"
                width={600}
                height={173}
                className="h-auto w-full object-contain dark:hidden"
              />
              <img
                src="/chas-technologies-logo-dark.webp"
                alt=""
                aria-hidden="true"
                width={600}
                height={173}
                className="hidden h-auto w-full object-contain dark:block"
              />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-accent">The company behind enV</p>
              <h2 className="mt-2 text-xl font-semibold text-fg">chAs Technologies LLC</h2>
              <p className="mt-3 text-sm leading-6 text-muted">
                enV is developed and operated by chAs Technologies LLC, a company registered in Delaware, USA. The company builds practical digital products designed to make useful tools easier to discover and use.
              </p>
              <div className="mt-4 space-y-3 text-sm">
                <div>
                  <p className="font-medium text-fg">Product support</p>
                  <a className="text-accent underline underline-offset-4" href="mailto:envtoolkit@gmail.com">envtoolkit@gmail.com</a>
                </div>
                <div>
                  <p className="font-medium text-fg">Business and partnership inquiries</p>
                  <a className="text-accent underline underline-offset-4" href="mailto:chastechnologiesllc@gmail.com">chastechnologiesllc@gmail.com</a>
                </div>
              </div>
            </div>
          </div>
        </section>

        <SocialLinks brand="env" />
        <SocialLinks brand="chas" />
      </div>
    </InfoPage>
  );
}
