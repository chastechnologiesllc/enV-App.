import { execFileSync } from "node:child_process";
import { bindings } from "cf/config";
import { defineConfig } from "vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
// @ts-expect-error JavaScript plugin alongside the TypeScript Vite config
import { siteMetaPlugin } from "./scripts/site-meta-plugin.mjs";
// @ts-expect-error JavaScript plugin alongside the TypeScript Vite config
import { appEnvPlugin } from "./scripts/app-env-plugin.mjs";

/**
 * Parallel Cloudflare staging build.
 *
 * Keep vite.config.ts as the current Vercel/Nitro production configuration
 * until the Cloudflare staging build and route checks pass. The legacy Nitro
 * Existing Nitro/H3 API routes run in an internal auxiliary Worker through a
 * service binding. Endpoints still excluded for Worker compatibility fail closed.
 */
const BUILD_COMMIT_SHA = (
  process.env.GITHUB_SHA
  ?? process.env.VERCEL_GIT_COMMIT_SHA
  ?? (() => {
    try {
      return execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    } catch {
      return "local";
    }
  })()
).trim() || "local";
const hyperdriveId = process.env.ENV_HYPERDRIVE_ID?.trim();

export default defineConfig({
  define: {
    __ENV_BUILD_SHA__: JSON.stringify(BUILD_COMMIT_SHA),
  },
  resolve: { tsconfigPaths: true },
  plugins: [
    cloudflare({
      viteEnvironment: { name: "ssr" },
      auxiliaryWorkers: [{
        config: {
          name: "envtools-api-staging",
          entrypoint: "./cloudflare-api/worker.ts",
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
        },
      }],
    }),
    appEnvPlugin(),
    siteMetaPlugin(),
    tailwindcss(),
    tanstackStart(),
    viteReact(),
  ],
});
