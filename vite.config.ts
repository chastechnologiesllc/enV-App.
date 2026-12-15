import { readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { access } from "node:fs/promises";
import { join } from "node:path";
import type { Plugin } from "vite";
import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { nitro } from "nitro/vite";
// @ts-expect-error JavaScript plugin alongside the TypeScript Vite config
import { siteMetaPlugin } from "./scripts/site-meta-plugin.mjs";
// @ts-expect-error JavaScript plugin alongside the TypeScript Vite config
import { appEnvPlugin } from "./scripts/app-env-plugin.mjs";
import { isMigrationFile } from "./scripts/migration-plan.mjs";
// @ts-expect-error JavaScript build hook alongside the TypeScript Vite config
import { copyPgliteRuntimeAssets } from "./scripts/pglite-runtime-assets.mjs";

function hasMigrations(root: string): boolean {
  try {
    return readdirSync(join(root, "migrations")).some(isMigrationFile);
  } catch {
    return false;
  }
}

function pgliteBootstrapPlugin(): Plugin {
  return {
    name: "env:pglite-bootstrap",
    apply: "serve",
    async configureServer(server) {
      if (!hasMigrations(server.config.root)) return;
      try {
        const mod = (await server.ssrLoadModule("/src/lib/db.ts")) as { ensureDbReady?: () => Promise<void> };
        if (typeof mod.ensureDbReady === "function") await mod.ensureDbReady();
      } catch (error) {
        console.error("[enV] database bootstrap failed:", error);
        throw error;
      }
    },
  };
}

const BUILD_COMMIT_SHA = (
  process.env.VERCEL_GIT_COMMIT_SHA
  ?? process.env.GITHUB_SHA
  ?? (() => {
    try {
      return execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    } catch {
      return "local";
    }
  })()
).trim() || "local";

export default defineConfig(({ command, isPreview }) => ({
  define: {
    __ENV_BUILD_SHA__: JSON.stringify(BUILD_COMMIT_SHA),
  },
  server: { host: "0.0.0.0", port: 8080, strictPort: true },
  preview: { host: "127.0.0.1", port: 8081, strictPort: true },
  resolve: { tsconfigPaths: true },
  plugins: [
    pgliteBootstrapPlugin(),
    appEnvPlugin(),
    siteMetaPlugin(),
    tailwindcss(),
    // The src/server.ts file is reserved for the Cloudflare Worker build.
    // Pin the Vercel/dev runtime to the Node-compatible TanStack server entry.
    tanstackStart({
      server: {
        entry: "./server.vercel.ts",
      },
    }),
    ...(command === "build" || isPreview
      ? [nitro({
          preset: "vercel",
          serverDir: "./server",
          vercel: {
            functionRules: {
              "/api/billing/reconcile": { maxDuration: 240 },
            },
          },
          modules: [{
          name: "env:pglite-runtime-assets",
          setup(nitro) {
            // Register alongside the preset; a config-level compiled hook replaces it.
            nitro.hooks.hook("compiled", async () => {
              await access(join(nitro.options.output.dir, "config.json"));
              await access(join(nitro.options.output.serverDir, ".vc-config.json"));
              await copyPgliteRuntimeAssets(nitro.options.output.serverDir);
            });
          },
        }] })]
      : []),
    viteReact(),
  ],
}));
