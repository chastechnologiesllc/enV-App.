# Cloudflare hosting migration — staging phase

Status: **staging implementation only**. This branch does not change the live Vercel build, production DNS, Render services, or Supabase configuration.

## Scope

- Cloudflare Workers with Static Assets hosts a parallel copy of the enV website.
- TanStack's `/_serverFn/*` server functions execute inside the Cloudflare Worker and connect to the existing Supabase project through Hyperdrive.
- The existing Render media processor remains in place for its current FFmpeg, URL-media and transcription workloads. It is not being replaced or expanded into a general API host.
- The existing Nitro/H3 `/api/*` routes are compiled as a separate Cloudflare Worker from the original `server/routes/` tree and connected to the website Worker by an internal service binding. The first build includes 87 of the 100 route files; 13 files with Python/subprocess, local filesystem, Node DNS, native canvas, oversized PDF-upload, or unbounded/queued World Lab compute requirements are excluded until Worker-safe implementations and limits exist. The Nitro API Worker is connected to the website Worker through an internal Cloudflare service binding during staging builds. There is no public API origin. The API wrapper checks for the database binding before importing server modules, copies configured string secrets into the Worker runtime, and returns a controlled 503 for the 13 excluded route files. The Open Graph (`/og/*`) paths remain fail-closed until their native canvas renderer is replaced. This binding is built for staging only and is not deployed or connected to production traffic.
- The four current Vercel Cron jobs remain unchanged in production until their handlers are ported to Cloudflare and validated.
- Large model weights are kept outside the Worker deployment bundle in R2.

## Why this is staged

The app combines TanStack Start with Nitro's separate `server/routes/` tree. The website Vite build does not automatically include those 100 Nitro/H3 handlers. A dedicated `cloudflare-api/nitro.config.ts` builds the existing route tree with Nitro's `cloudflare_module` preset into `.cloudflare-api-output/`; `cloudflare-api/worker.ts` initialises the existing environment and database binding before dynamically loading the Nitro output. The website Worker invokes this Worker through the typed `API` service binding. This reuses the repository's route wrappers and business logic rather than introducing a separate Node server or public API host. The first-pass exclusions are `backend/barcodes`, `backend/documents`, `backend/images`, `backend/network`, `backend/ocr`, `backend/pdf`, `backend/screenshots`, `world-lab/calculate`, all `world-lab/jobs` endpoints, and `og/*`. Python/child-process routes cannot execute in Workers, the DNS route uses Node's DNS resolver, the Open Graph renderer imports native `@napi-rs/canvas`, the current PDF route accepts uploads up to 100 MiB (unsafe against the Worker memory ceiling), and World Lab compute/queued jobs need CPU budgets and a Cloudflare-native job consumer. Their paths remain unavailable on the Cloudflare staging host until equivalent Worker-safe implementations are tested. This migration does not create a second general-purpose Node server.

## Staging safety defaults

The Cloudflare staging host routes supported Nitro `/api/*` handlers through its internal API Worker and returns a controlled 503 for the 13 excluded Nitro route files and the `/og/*` paths that have not yet been ported. Do not point these paths at the Render media processor: it is a separate, purpose-built service and does not implement the full Nitro API. TanStack server functions use Hyperdrive to connect to the existing Supabase database. The production website continues to use Vercel until the Cloudflare route set has passed parity tests.

## Cloudflare CLI v2 setup

This branch targets the provided Cloudflare account ID in `cloudflare.config.ts` (the ID is an identifier, not an access credential). It uses the Cloudflare Vite plugin v2 and `cf` CLI. V2 reads `cloudflare.config.ts`, generates runtime and binding types under `.cloudflare/types/`, writes Build Output to `.cloudflare/output/`, and deploys with `cf deploy`. It does not read `wrangler.jsonc` and is not deployed with `wrangler deploy`.

The existing Vercel config remains at `vite.config.ts`; the Cloudflare staging build is isolated in `vite.config.cloudflare.ts`.

Commands:

```sh
npm ci
npm run dev:cloudflare
npm run build:cloudflare
npm run preview:cloudflare
```

After Cloudflare account access and the staging resources are prepared:

```sh
cf auth login
ENV_HYPERDRIVE_ID=<existing-supabase-hyperdrive-id> npm run deploy:cloudflare
```

The deploy script builds both the Nitro API Worker and the website Worker, then deploys the prebuilt Cloudflare configuration. The API Worker is invoked internally through a service binding; it does not need a public API hostname. GitHub Actions only builds and checks the branch; production deployment and DNS are not automated.

## Existing Supabase database

The homepage trending loader and community loader execute TanStack server functions during SSR and read the existing PostgreSQL database. Cloudflare Hyperdrive connects to the existing Supabase Postgres database and provides the connection pool for Workers. Cloudflare's Supabase guide recommends using the Supabase **Direct connection string** for Hyperdrive rather than a Supavisor pooler URL.

Create a Hyperdrive configuration in the Cloudflare dashboard:

1. Open **Workers & Pages → Hyperdrive → Create configuration**.
2. Use the Supabase **Direct connection** string from the Supabase dashboard's Connect dialog. Keep the database username/password inside Cloudflare; do not paste them into GitHub.
3. Name the configuration `envtools-supabase` and create it.
4. Copy its Hyperdrive ID into the local deploy environment as `ENV_HYPERDRIVE_ID`. The Cloudflare config binds it as `HYPERDRIVE`.
5. Supply the current active Better Auth and application secrets to both Cloudflare Workers (website and API) using their respective Cloudflare secret bindings. Service bindings do not copy secrets between Workers. Do not commit or print secret values.

The website Worker sets `process.env.DATABASE_URL` from Hyperdrive before dynamically importing the TanStack server entry. The API Worker does the same for Nitro, and copies configured string environment bindings into `process.env` before loading the existing server modules. That order is important because enV's existing database module reads `DATABASE_URL` at module initialization. Do not deploy until either the Hyperdrive binding or a valid database URL secret is configured. The Worker fails closed rather than falling back to the application's in-memory PGlite preview database. Payment-provider and auth API handlers remain in the current Vercel runtime until their Cloudflare Worker ports are complete. Existing Render processor credentials continue to be used only by the media-processing integration. The four production Vercel schedules remain active until equivalent Cloudflare scheduled handlers have been ported and tested; disable the Vercel schedules only during the final production cutover to avoid missed or duplicate maintenance jobs.

## R2 model storage

Create an R2 bucket named `env-model-weights` in Cloudflare (Cloudflare CLI: `cf r2 buckets create --name env-model-weights`). The Worker config binds it as `MODEL_WEIGHTS` and exposes a versioned fallback endpoint at `/models/<object-key>`. This endpoint supports GET, HEAD, byte-range responses (206), invalid-range responses (416), ETag and immutable caching.

Keep model files out of the Git repository and outside the Worker deployment bundle. For model weights larger than a few hundred megabytes, upload with an S3-compatible multipart tool such as rclone or AWS CLI using Cloudflare's R2 endpoint; the single-object Cloudflare CLI upload API has a 300 MB limit. Use immutable, versioned keys such as:

`scene-studio/director/v1/model.safetensors`

For production model delivery, attach an R2 custom domain such as `models.envtools.store` to the bucket and point model manifests/download URLs directly at that domain. Direct R2 delivery is preferred for large weights because the file bytes do not pass through Worker execution. The `/models/*` Worker endpoint is a staging fallback and small-file verification path. Keep versioned paths so cached URLs never change to different weight bytes.

No model weights are uploaded by this migration commit, and no R2 bucket is created until the Cloudflare account is connected.

## Staging validation checklist

1. Confirm homepage, search, categories and tool pages render on the Cloudflare `workers.dev` staging URL.
2. Confirm homepage/community database-backed loaders use Hyperdrive and return real Supabase data.
3. Verify the existing Render processor integration continues to use its existing Render service for media workloads.
4. Verify the 87 supported Nitro routes through the website Worker's internal API service binding. Confirm request-lifecycle binding and secret initialization, then test authentication, billing, payment webhooks, analytics, community and project routes against the existing Supabase project. The 13 excluded route files must remain fail-closed until individually replaced and tested.
5. Move the four maintenance jobs to Cloudflare scheduled handlers and verify they use the existing CRON_SECRET without duplicate production runs. Do not enable Cloudflare schedules while the production Vercel schedules are still active.
6. Test R2 model GET, HEAD, valid byte-range (206), invalid byte-range (416), ETag and immutable cache headers using a harmless test object.
7. Measure Worker CPU time and memory on representative server-rendered pages.
8. Verify all five configured host mappings (Android, iOS, feedback, updates and user behavior) on staging hostnames before mapping custom domains.
9. Only after parity is proven should custom domains be attached and a production cutover planned.

## Deployment safety

This branch does not connect custom production domains, change DNS, alter the current Vercel project, or disable the Vercel deployment. Render and Supabase are unchanged. The GitHub workflow has no deployment step and does not expose production API credentials. No Supabase project/branch or Render service is created, replaced, or migrated by this work.
