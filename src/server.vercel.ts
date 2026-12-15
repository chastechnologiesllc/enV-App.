/**
 * Node.js server entry for the Vercel/Nitro deployment and the regular Vite
 * development server.
 *
 * Keep this separate from src/server.ts: that file is the Cloudflare Worker
 * entrypoint and expects Worker bindings such as env.HYPERDRIVE and env.API.
 */
import handler, { createServerEntry } from "@tanstack/react-start/server-entry";

export default createServerEntry({
  fetch(request, options) {
    return handler.fetch(request, options);
  },
});
