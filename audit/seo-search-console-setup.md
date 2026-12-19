# enV search-engine and AI-search setup

This runbook covers the external ownership and monitoring steps for the SEO/GEO work in this repository. The application now generates its public robots.txt, XML sitemap, and llms.txt during the production build. Route-level titles, descriptions, canonical URLs, structured data, public-tool filtering, and noindex policies are managed in source.

## 1. Verify the canonical domain

Use https://envtools.store as the only canonical website origin. The application source, canonical URLs, social-card URLs, robots.txt, sitemap.xml and llms.txt must all use this exact origin. The only redirect hosts checked by the SEO release gate are www.envtools.store and the project's legacy envtool.vercel.app alias; both must return one permanent redirect directly to https://envtools.store while preserving the requested path. Do not create, submit or monitor alternate website-domain properties for enV. The product subdomains under envtools.store remain separate product services and are not alternate canonical website hosts.

## 2. Google Search Console

1. Add a Domain property for envtools.store in Google Search Console.
2. Complete the DNS TXT ownership check at the registrar or DNS host. The application does not need access to the DNS token.
3. Submit https://envtools.store/sitemap.xml in the Sitemaps report.
4. Inspect the homepage, /tools, representative category pages, individual tools, and their /blog/tool-{tool-id} guides with URL Inspection.
5. Review Page indexing, duplicate/canonical selection, crawl stats, Core Web Vitals, and manual-action/security reports.
6. Open **Settings → Search generative AI** for the `envtools.store` Domain property. Confirm the setting is **Include my site's links and content in Search generative AI features**, or confirm that an inherited parent property is set to Include. Do not choose Exclude if enV is intended to appear in Google AI Overviews, AI Mode, and the covered Google Discover generative AI features. Google's control is available worldwide and defaults to Include unless a parent property's setting is inherited. This is an account-level Search Console control; repository code cannot set or verify it.

A URL listed in the sitemap is only a discovery hint. Google decides independently whether a URL is eligible, indexed, or shown for a query.

## 3. Bing Webmaster Tools

1. Add https://envtools.store in Bing Webmaster Tools. Importing the verified Google Search Console property is an option where available.
2. Complete the site ownership check using the method Bing provides.
3. Submit https://envtools.store/sitemap.xml.
4. Review crawl errors, indexed URLs, canonical selection, search performance, and Copilot-related citation/grounding reports where the account exposes them.

## IndexNow URL notifications

The production build now supports IndexNow notifications for participating search engines. Microsoft recommends IndexNow for automated URL changes; the protocol requires a domain-owned UTF-8 key file and accepts up to 10,000 URLs per POST.

- The production Vercel project stores `INDEXNOW_KEY` as a sensitive, production-only environment variable. Do not commit the key or put it in a browser-visible variable.
- The SEO build publishes the matching verification file at `https://envtools.store/<INDEXNOW_KEY>.txt`.
- After the key file is live, subsequent production builds compare the deployed source revision with its predecessor, select affected canonical public URLs, include URLs removed from the previous sitemap where that sitemap is available, and send batches to `https://api.indexnow.org/indexnow`.
- Notifications are not sent from preview or development builds. A failed or not-yet-live key-file check defers submission; an IndexNow notification failure does not block the website deployment.
- **Initial full-site synchronization completed on 5 December 2026.** The public key-file URL returned HTTP 200 with the expected 32-byte contents. The canonical sitemap returned HTTP 200 and contained 10,270 unique URLs. The IndexNow endpoint accepted two batches (10,000 and 270 URLs), each with HTTP 200. The one-time `INDEXNOW_SUBMIT_ALL` setting was reset to `false` afterward. Do not enable it again for routine deployments; changed and removed canonical URLs are handled by the incremental notifier.
- HTTP 200 means IndexNow received the URL list; HTTP 202 means it was accepted while key validation is pending. The notifier retries transient network, HTTP 429 and HTTP 5xx failures with bounded backoff, but does not retry permanent client errors. Neither accepted response proves that a search engine crawled, indexed, ranked or displayed those pages. Google does not participate in IndexNow; keep Google Search Console sitemap submission and URL Inspection as separate steps.

The build does not generate sitemap `lastmod` values from build time. Google says `lastmod` should reflect the last significant page update and should be consistently verifiable; a deployment timestamp is not a substitute. Add per-route timestamps only when the content system can provide trustworthy values.

## 4. Optional HTML verification meta tags

For URL-prefix verification, the root route emits provider verification tags at build time. Child routes inherit the root document's single verification tag; do not add route-level duplicates.

- **Bing Webmaster Tools:** the owner-supplied `msvalidate.01` marker is included as the public fallback in `src/lib/seo-metadata.ts`. The root route emits it as `<meta name="msvalidate.01" content="…">`. The matching XML ownership file is published at `/BingSiteAuth.xml`.
- **Google Search Console:** set `VITE_GOOGLE_SITE_VERIFICATION` in the Vercel project's required deployment environments, using only the exact content value from Google.
- `VITE_BING_SITE_VERIFICATION` remains supported as an optional Vercel build-time override for future Bing token rotation; it is not required for the current owner-supplied value.

Environment-variable changes are applied at build time and require a new deployment. These verification markers are public page metadata, not credentials.

### Vercel configuration audit snapshot — updated 5 December 2026

The connected `envtools` production project was checked without decrypting or displaying secret values:

- `INDEXNOW_KEY`: present as a sensitive Production-only variable.
- `INDEXNOW_SUBMIT_ALL`: present as a plain Production-only variable set to `false` after the one-time full sync. This is the correct routine setting; do not enable full-site submission on every deployment.
- `VITE_GOOGLE_SITE_VERIFICATION`: not configured.
- `VITE_BING_SITE_VERIFICATION`: no production override is configured; the owner-supplied source fallback emits the current Bing tag without an environment variable.

The production build generated the canonical robots, sitemap and LLM discovery files. The public IndexNow key-file response and first full-site endpoint receipts were verified on 5 December 2026 as recorded above. This verifies publication and URL-list receipt only; record crawling, indexing and ranking separately from Google Search Console and Bing Webmaster Tools.

A Bing verification marker in rendered HTML, or the XML file being served, does not itself prove provider ownership. Close the external verification step only after Bing Webmaster Tools reports successful ownership verification and sitemap processing. The owner stated that Google Search Console and Bing Webmaster ownership had been submitted; account-level status remains to be confirmed from the respective consoles.

DNS verification is often preferable because it is independent of application deployments.

## 5. Crawler policy

The generated robots policy allows documented search/index crawlers including Googlebot, Bingbot, DuckDuckBot, ExaSearchBot, OAI-SearchBot, PerplexityBot, Applebot, Amzn-SearchBot, and MistralAI-Index to access public pages while keeping /api/ routes out of crawl paths. Google-Extended is a separate Google product-use token and is explicitly allowed for public-page grounding and model use outside Search, with /api/ still excluded. Explicit user-directed retrieval agents are also allowed where their provider documents robots support; the separate training-oriented crawler agents GPTBot, ClaudeBot, Applebot-Extended, Amazonbot, and MistralAI-Training remain disallowed.

The crawler tokens have different purposes:

- OAI-SearchBot is the crawler OpenAI uses to surface pages in ChatGPT Search. GPTBot is a separate training crawler and remains disallowed.
- Claude-SearchBot is used to improve Claude search results; Claude-User supports user-directed retrieval. ClaudeBot is a separate training crawler and remains disallowed.
- PerplexityBot supports Perplexity search discovery; Perplexity-User is for user-directed requests.
- Applebot supports Apple search discovery. Applebot-Extended is a separate extended/model-related control and remains disallowed.
- DuckDuckBot crawls for DuckDuckGo search. `DuckAssistBot` is a separate DuckDuckGo crawler for AI-assisted answers and source citations; both are allowed. Brave Search does not expose a separate differentiated crawler user-agent: its crawler can discover pages when they are crawlable by Googlebot, so do not invent a `Bravebot` robots group.
- Exa uses `ExaSearchBot` to discover and index public pages for Exa search and retrieval, and `ExaSearchBot-Images` to crawl images; both are allowed. Exa signs `ExaSearchBot` requests with Web Bot Auth (HTTP Message Signatures, RFC 9421), so verify signed requests or use a supported edge integration rather than trusting the User-Agent string alone. `ExaUser` fetches pages on demand for user requests and is not used for automatic search indexing; its requests may not follow robots.txt and do not determine Exa search inclusion.
- `CCBot` is Common Crawl's open-web crawler. It is explicitly allowed for public pages; Common Crawl datasets may be used by independent researchers and downstream AI/data projects. This is not an AI answer engine or a guarantee that any particular model will ingest or cite enV.
- Mistral uses `MistralAI-Index` for automated search indexing and `MistralAI-User` for user-directed page retrieval. Both are allowed; `MistralAI-Training` is explicitly disallowed and is separate from Mistral search indexing.
- Amazon uses `Amzn-SearchBot` for Amazon/Alexa search discovery and `Amzn-User` for user-directed retrieval. Both are allowed; Amazon says `Amzn-SearchBot` is not used for generative-model training. `Amazonbot` may be used to train Amazon AI models, so it is explicitly disallowed. Amazon notes user-triggered `Amzn-User` requests may not always follow robots rules.
- `ChatGPT-User`, `Claude-User`, `Perplexity-User`, `MistralAI-User` and `Amzn-User` represent user-directed retrieval, not automatic search indexing. Their inclusion in the live delivery smoke checks only verifies public-page HTTP delivery under the supplied User-Agent; it does not prove that these requests are robots-governed or authenticate the real provider.
- Google-Extended is explicitly allowed for public enV pages, with `/api/` blocked. This permits the broader non-Search Gemini uses associated with Google-Extended, including Gemini app grounding and model-improvement/training use of accessible public content. It is not a Google Search crawler and does not change Googlebot Search indexing or rankings; Google Search AI Overviews and AI Mode remain governed by the separate Search generative AI setting in Search Console.
- The current `robots.txt` generator does **not** emit a shared `User-agent: __usage_ai-training` group. That broader preference was evaluated in an earlier branch iteration but is not an active or approved enV policy in this release. The explicit provider-specific controls remain in place: GPTBot, ClaudeBot, Applebot-Extended, Amazonbot and MistralAI-Training remain disallowed independently of the search/retrieval rules. Google-Extended is now separately allowed for public pages. Any future shared signal requires separate product-owner approval and implementation review; it must not replace the explicit vendor-specific rules or be treated as a request-blocking, authentication or compliance-enforcement mechanism.
- The token describes a use preference, not a crawl restriction. The IETF draft says consumers continue evaluating their own crawler product-token rules independently. It does not stop requests, authenticate visitors, guarantee compliance, or replace server-side access controls.

ChatGPT-User is intentionally not listed as a search crawler: OpenAI documents it as a user-triggered fetcher, not the agent that determines ChatGPT Search inclusion. Allowing OAI-SearchBot is the relevant Search setting.

A practical monitoring caveat: Cloudflare published its own observations in August 2025 of traffic it attributed to undeclared Perplexity crawlers changing user-agent strings and source networks after network blocks. This is a third-party traffic observation, not a universal statement of Perplexity's published crawler policy. Keep the declared PerplexityBot search-access rule, but use verified bot identification, server logs, rate limits and WAF controls when traffic management or abuse prevention is needed; do not treat a User-Agent string or robots.txt alone as proof of crawler identity.

Private account, wallet, settings, and interaction-only routes receive page-level noindex. A robots disallow rule is not a replacement for noindex; crawlers need to be able to fetch a page to see its indexing directive.

## 6. What to measure

Track outcomes by page group, not only by site-wide average:

- Brand queries: enV, using the exact official product name without invented keyword aliases.
- Non-brand tool queries: each tool's name, category, and the use cases actually represented by its catalogue keywords and guide.
- Discovery health: submitted versus indexed URLs, crawl errors, canonical duplicates, and the ratio of public tool routes with valid guides.
- Search performance: impressions, clicks, click-through rate, query groups, and average position by route group.
- Experience quality: mobile usability, Core Web Vitals, server response errors, and rendered-page accessibility.
- AI visibility: verify actual source citations and mentions in ChatGPT Search, Claude Search, Perplexity, Exa Search, Mistral, and Copilot with repeatable prompts. A crawler being allowed does not guarantee a mention or citation.

## 7. Repeatable AI-search visibility checks

Run the same test set in each search-enabled product being measured. Use its search mode when available, record the product/model and date, and keep the full answer or a screenshot as evidence.

For every canonical public tool and guide in the generated inventory, run at least one neutral discovery prompt and one branded verification prompt:

- **Neutral discovery:** "I need to [state the task described by this tool's public description]. Which online tools can do this? Compare the relevant capabilities and cite the official source pages." Do not mention enV in this prompt; it measures unprompted discovery.
- **Neutral how-to:** "How do I [state the task] safely and correctly? Explain the required inputs, important assumptions, and how to check the output. Cite the official guide."
- **Branded verification:** "Does enV offer a [tool name] for [the task]? Link the exact official tool page and its usage guide, and describe only capabilities stated on those pages."

Record these outcomes separately: tool mentioned, exact canonical tool URL cited, exact guide URL cited, factual description accurate, unsupported capability claimed, and competing sources cited. A name mention without a relevant source URL is not a verified citation. Treat a wrong URL or an unsupported feature claim as a regression to investigate.

Repeat prompts verbatim over time. Do not combine neutral and branded results into one visibility score, and do not infer ranking or citation probability from crawler permissions, structured data, sitemap inclusion, or `llms.txt`.

## 8. Full public rendered-route audit

Run `npm run audit:discovery:full` with the local enV SSR server available at `http://127.0.0.1:8080`. The audit regenerates the source-derived sitemap inventory, then fetches every URL from the canonical public route manifest: tool pages, usage guides, populated category pages, product articles, and public information pages.

For each rendered page it checks HTTP 200, HTML delivery, one canonical URL on the .store host, indexable robots metadata, title and description quality, route-derived title/description consistency where known, Open Graph and X metadata, JSON-LD schema type, a rendered H1, and the current build SHA. It also reconciles the committed robots, sitemap, sitemap shards, and llms discovery files against the current generated registry. Internal incoming links are counted and zero-inlink tool/guide routes are reported for review; sitemap inclusion alone is not treated as proof of discoverability.

The `Full public discovery audit` GitHub Actions workflow runs for relevant pull requests and main-branch changes, is scheduled weekly, and can be started manually. It uploads `full-public-discovery-audit/report.json` as a workflow artifact. The existing 30-minute production smoke remains a small live check and tests page delivery under Googlebot, Bingbot, DuckDuckBot, DuckAssistBot, ExaSearchBot, OAI-SearchBot, Claude-SearchBot, PerplexityBot and the documented user-directed retrieval agents. ExaSearchBot-Images has an explicit robots rule, but the HTML-page smoke does not pretend to exercise image fetches. That User-Agent smoke does not authenticate the crawler's source IP or replace CDN/WAF provider-IP validation.

This audit validates rendered page delivery and metadata, not that a human can complete every tool workflow. It does not prove Google/Bing indexing, AI citations, real crawler identity, mobile task acceptance, or that every tool has been independently functionally verified.

## 9. Release checklist

Before considering an SEO release complete:

- npm run check:seo passes and generated files are current.
- The rendered SEO route audit passes for indexable and noindex routes.
- Individual tool pages and usage guides return successful server-rendered HTML with unique titles, descriptions, canonicals, and appropriate structured data.
- Public policy, support, platform, and token-guide pages appear in the sitemap.
- Private or interaction-only routes remain noindex.
- The production deployment is READY and the live canonical domain serves the same robots.txt, sitemap, and llms.txt as the committed build.
- The `Production live connectivity smoke` workflow runs every 30 minutes and on manual dispatch. Its `scripts/check-live-seo.mjs` step checks the live robots policy, sitemap and shards, llms.txt, canonical host, required public routes, private-route exclusion, and representative server-rendered page metadata/schema, including crawler User-Agent delivery for the expanded discovery providers.
- Search Console and Bing Webmaster Tools ownership and sitemap processing are external release gates. Close each only after the corresponding provider dashboard shows verified ownership and successful sitemap processing; repository metadata, verification-tag support, and sitemap generation are not substitutes for that evidence.

This setup improves crawlability and clarity. It does not promise rankings, indexing, rich results, AI citations, or traffic.

## 10. External release evidence still required

The repository can generate and test discovery files, route metadata, canonical URLs, and crawler policies. It cannot prove that the owner has completed external webmaster verification or that a search provider has accepted a sitemap. Record the following evidence before closing the SEO release:

| External task | Completion evidence |
| --- | --- |
| Verify the `envtools.store` Domain property in Google Search Console | Search Console reports the property as verified. |
| Submit `https://envtools.store/sitemap.xml` to Google Search Console | The Sitemaps report shows the submitted sitemap and a successful read/processing status. |
| Enable Google Search generative AI features for `envtools.store` | Search Console Settings → Search generative AI shows Include, either directly or through an included parent property. |
| Verify `https://envtools.store` in Bing Webmaster Tools | Bing reports successful site ownership verification. |
| Submit `https://envtools.store/sitemap.xml` to Bing | Bing reports the sitemap as successfully processed. |
| Verify the production deployment | Vercel shows a READY production deployment whose Git SHA matches the intended `main` commit; the live domain serves the same robots, sitemap, and llms files as that build. |
| Establish a search baseline | Record the first available impressions, clicks, indexed-page counts, crawl errors, and query/citation samples by page group. |

Do not place DNS ownership tokens, private API credentials, or account passwords in the repository. HTML verification values may be supplied through the named Vercel environment variables above. A generated sitemap or an allowed crawler is not evidence of indexing, ranking, traffic, or AI citation.

## 11. Crawlable tool guide directory

The public Blogs & Guides index links to `/blog/all-guides`, a category-organised directory containing a direct HTML link to every canonical public tool guide generated by the SEO catalogue resolver. The default `/blog` page also links directly to each published product article, so article detail pages do not depend on the query-string article view being opened first.

The sitemap remains a discovery hint, not a substitute for internal links. The full public discovery audit verifies that each generated guide and article route receives at least one inbound internal HTML link. Keep the directory, sitemap generator, rendered audit route schema, and `scripts/check-blog-guide-navigation.mjs` assertions in sync when changing public guide or article routing.
