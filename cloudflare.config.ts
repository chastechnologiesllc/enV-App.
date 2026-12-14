import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/server.ts" with { type: "cf-worker" };
import { apiWorker } from "./cloudflare-api/cloudflare.config.ts";

/**
 * Cloudflare Vite plugin v2 configuration for the parallel staging host.
 *
 * The existing Nitro/H3 route tree is an internal Worker connected through a
 * Cloudflare service binding. Unsupported runtime paths fail closed in staging.
 */
const hyperdriveId = process.env.ENV_HYPERDRIVE_ID?.trim();

export default defineConfig({
  accountId: "6c1f2eb77317404c722a6469ec7d8791",
  worker: {
    name: "envtools-staging",
    entrypoint,
    compatibilityDate: "2026-12-13",
    workersDev: true,
    observability: {
      enabled: true,
    },
    assets: {
      runWorkerFirst: ["/api/*", "/og/*", "/_serverFn/*", "/models/*"],
    },
    env: {
      API: bindings.worker({ worker: apiWorker }),
      MODEL_WEIGHTS: bindings.r2({ name: "env-model-weights" }),
      ...(hyperdriveId
        ? { HYPERDRIVE: bindings.hyperdrive({ id: hyperdriveId }) }
        : {}),
    },
  },
});
