import { bindings, defineConfig, defineWorker } from "cf/config";
import * as entrypoint from "./worker.ts" with { type: "cf-worker" };

const hyperdriveId = process.env.ENV_HYPERDRIVE_ID?.trim();

/**
 * Existing Nitro/H3 routes, packaged as an internal Cloudflare Worker.
 * The Hyperdrive binding targets the same existing Supabase Postgres project;
 * no database or Render service is created by this configuration.
 */
export const apiWorker = defineWorker({
  name: "envtools-api-staging",
  entrypoint,
  compatibilityDate: "2026-12-13",
  workersDev: true,
  observability: {
    enabled: true,
  },
  env: {
    ...(hyperdriveId
      ? { HYPERDRIVE: bindings.hyperdrive({ id: hyperdriveId }) }
      : {}),
  },
});

export default defineConfig({
  worker: apiWorker,
});
