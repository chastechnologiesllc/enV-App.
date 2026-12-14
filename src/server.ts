import process from "node:process";

interface HyperdriveBinding {
  connectionString: string;
}

interface ApiWorkerBinding {
  fetch(request: Request): Promise<Response>;
}

interface CloudflareEnv {
  MODEL_WEIGHTS: R2Bucket;
  HYPERDRIVE?: HyperdriveBinding;
  API?: ApiWorkerBinding;
}

type StartHandler = typeof import("@tanstack/react-start/server-entry")["default"];
let startHandlerPromise: Promise<StartHandler> | undefined;

/**
 * The database module reads DATABASE_URL during module initialization.
 * Set it from the Hyperdrive binding before importing TanStack's server entry
 * so the existing pg-based Supabase connection is initialized only after the
 * Worker has supplied its pooled connection string.
 */
function getStartHandler(env: CloudflareEnv): Promise<StartHandler> {
  if (!startHandlerPromise) {
    if (env.HYPERDRIVE?.connectionString) {
      process.env.DATABASE_URL = env.HYPERDRIVE.connectionString;
    }
    startHandlerPromise = import("@tanstack/react-start/server-entry").then((module) => module.default);
  }
  return startHandlerPromise;
}

const LEGACY_API_PREFIXES = ["/api/", "/og/"];
const SECURITY_HEADERS: ReadonlyArray<[string, string]> = [
  ["X-Content-Type-Options", "nosniff"],
  ["X-Frame-Options", "SAMEORIGIN"],
  ["Referrer-Policy", "strict-origin-when-cross-origin"],
  ["Strict-Transport-Security", "max-age=31536000; includeSubDomains"],
  ["Permissions-Policy", "camera=(self), geolocation=(), microphone=(self)"],
];

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of SECURITY_HEADERS) {
    if (!headers.has(name)) headers.set(name, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function rewriteHostRoute(request: Request): Request | Response {
  const url = new URL(request.url);
  const host = url.hostname.toLowerCase();

  if (host === "www.envtools.store") {
    const canonical = new URL(url.pathname + url.search, "https://envtools.store");
    return Response.redirect(canonical.toString(), 308);
  }

  if (url.pathname === "/") {
    const homeRoutes: Record<string, string> = {
      "android.envtools.store": "/platform/android",
      "ios.envtools.store": "/platform/ios",
      "feedback.envtools.store": "/feedback",
      "updates.envtools.store": "/updates",
      "userbehavior.envtools.store": "/userbehavior",
    };
    const destination = homeRoutes[host];
    if (destination) {
      url.pathname = destination;
      return new Request(url.toString(), request);
    }
  }

  if (url.pathname === "/admin" && (host === "feedback.envtools.store" || host === "updates.envtools.store")) {
    url.pathname = "/developer";
    return new Request(url.toString(), request);
  }

  return request;
}

function legacyApiPath(pathname: string): boolean {
  return pathname === "/api" || LEGACY_API_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function unportedLegacyApiResponse(): Response {
  return Response.json(
    {
      ok: false,
      error: "CLOUDFLARE_ROUTE_NOT_MIGRATED",
      message: "This endpoint is not yet available on the Cloudflare staging runtime.",
    },
    { status: 503, headers: { "Cache-Control": "no-store" } },
  );
}

function parseByteRange(value: string, size: number): { offset: number; length: number; start: number; end: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(value.trim());
  if (!match || size <= 0) return null;

  let start: number;
  let end: number;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return null;
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Number(match[2]) : size - 1;
  }

  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || start >= size) return null;
  end = Math.min(end, size - 1);
  return { offset: start, length: end - start + 1, start, end };
}

async function serveModelObject(request: Request, env: CloudflareEnv): Promise<Response> {
  let key: string;
  try {
    key = decodeURIComponent(new URL(request.url).pathname.slice("/models/".length));
  } catch {
    return new Response("Not found", { status: 404 });
  }
  if (!key || key.startsWith("/") || key.split("/").some((segment) => segment === "." || segment === "..")) {
    return new Response("Not found", { status: 404 });
  }

  const metadata = await env.MODEL_WEIGHTS.head(key);
  if (!metadata) return new Response("Not found", { status: 404 });

  const rangeHeader = request.headers.get("range");
  const range = rangeHeader ? parseByteRange(rangeHeader, metadata.size) : null;
  const headers = new Headers();
  metadata.writeHttpMetadata(headers);
  headers.set("ETag", metadata.httpEtag);
  headers.set("Accept-Ranges", "bytes");
  headers.set("Cache-Control", "public, max-age=31536000, immutable");
  headers.set("Access-Control-Allow-Origin", "*");
  headers.set("Access-Control-Expose-Headers", "Accept-Ranges, Content-Range, Content-Length, ETag");
  headers.set("X-Content-Type-Options", "nosniff");

  if (rangeHeader && !range) {
    headers.set("Content-Range", `bytes */${metadata.size}`);
    return new Response(null, { status: 416, headers });
  }

  if (request.method === "HEAD") {
    headers.set("Content-Length", String(range?.length ?? metadata.size));
    if (range) headers.set("Content-Range", `bytes ${range.start}-${range.end}/${metadata.size}`);
    return new Response(null, { status: range ? 206 : 200, headers });
  }

  const object = await env.MODEL_WEIGHTS.get(
    key,
    range ? { range: { offset: range.offset, length: range.length } } : undefined,
  );
  if (!object) return new Response("Not found", { status: 404 });
  headers.set("Content-Length", String(range?.length ?? metadata.size));
  if (range) headers.set("Content-Range", `bytes ${range.start}-${range.end}/${metadata.size}`);
  return new Response(object.body, { status: range ? 206 : 200, headers });
}

export default {
  async fetch(request: Request, env: CloudflareEnv, ctx: ExecutionContext): Promise<Response> {
    const rewritten = rewriteHostRoute(request);
    if (rewritten instanceof Response) return withSecurityHeaders(rewritten);

    const url = new URL(rewritten.url);

    if (url.pathname === "/models") {
      return withSecurityHeaders(Response.redirect(new URL("/models/", url).toString(), 308));
    }
    if (url.pathname.startsWith("/models/")) {
      if (rewritten.method === "OPTIONS") {
        return new Response(null, {
          status: 204,
          headers: {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
            "Access-Control-Allow-Headers": "Range, If-None-Match",
            "Access-Control-Max-Age": "86400",
          },
        });
      }
      if (rewritten.method !== "GET" && rewritten.method !== "HEAD") {
        return withSecurityHeaders(new Response("Method not allowed", { status: 405 }));
      }
      return withSecurityHeaders(await serveModelObject(rewritten, env));
    }

    if (legacyApiPath(url.pathname)) {
      if (!env.API) {
        return withSecurityHeaders(unportedLegacyApiResponse());
      }
      try {
        return withSecurityHeaders(await env.API.fetch(rewritten));
      } catch {
        return withSecurityHeaders(Response.json(
          {
            ok: false,
            error: "CLOUDFLARE_API_WORKER_UNAVAILABLE",
            message: "The API service is temporarily unavailable on this staging deployment.",
          },
          { status: 503, headers: { "Cache-Control": "no-store" } },
        ));
      }
    }

    // A Cloudflare-hosted production deployment must use the configured
    // PostgreSQL service. Never let the app silently fall back to in-memory
    // PGlite, which would look healthy but lose data between Worker isolates.
    const databaseUrl = process.env.DATABASE_URL?.trim();
    if (!env.HYPERDRIVE?.connectionString && !databaseUrl) {
      return withSecurityHeaders(Response.json(
        {
          ok: false,
          error: "CLOUDFLARE_DATABASE_NOT_CONFIGURED",
          message: "Configure the Supabase Hyperdrive binding before serving the application.",
        },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      ));
    }

    const startHandler = await getStartHandler(env);
    return withSecurityHeaders(await startHandler.fetch(rewritten));
  },
};
