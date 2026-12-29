# enV backend gateway

This folder contains the server-side integration boundary for the existing Render API deployment. The Nitro routes in `server/routes/api/backend` are deployed as Vercel Functions together with the website; no second deployment is required.

## Routing contract

The Web client calls the same-origin Vercel routes at `/api/backend/*` and `/api/ai/*`. This is required for the browser same-origin and CSRF protections. Android and iOS remain independent native clients and use the configured `https://env-app.onrender.com` application API base. The Render URL is the downstream processor host for server-to-server media processing; the Vercel gateway adds `PROCESSOR_SHARED_SECRET` and keeps it out of browser and native builds.

## Routes

- `GET /api/backend/health` reports whether the configured processors and secure direct-media upload path are configured (it never exposes secrets).
- `POST /api/backend/media` proxies small FFmpeg file-processing requests through Vercel.
- `POST /api/backend/media-upload-token` issues a short-lived, single-use HMAC grant so browser uploads larger than the 4 MB gateway threshold can go directly to the configured Render `/media` endpoint. The processor shared secret remains server-only.
- `POST /api/backend/url-media/info` proxies metadata inspection for supported public URLs.
- `POST /api/backend/url-media/download` proxies downloads for supported public URLs, including YouTube, TikTok, Facebook, Instagram, and X when the upstream processor supports them.
- `POST /api/backend/transcribe` proxies audio/video transcription.

Small media jobs (up to 4 MiB) use the same-origin Vercel gateway. Larger media jobs request a two-minute, single-use HMAC grant and upload directly to the configured Render `MEDIA_PROCESSOR_URL`; the browser never receives `PROCESSOR_SHARED_SECRET`. The Render processor validates the grant, enforces a 50 MiB combined input-file cap, and accepts up to 2 MiB of multipart framing overhead. URL-media and transcription continue through their configured same-origin gateway routes.

## Vercel environment variables

Set these in the existing Vercel project, for Production and Preview as appropriate:

- `MEDIA_PROCESSOR_URL`: external FFmpeg processor endpoint (the endpoint that accepts the existing multipart `/media` contract).
- `URL_MEDIA_PROCESSOR_URL`: external URL-media processor base URL (it must provide `/info` and `/download`).
- `TRANSCRIBE_URL`: external transcription processor base URL (it must provide `/transcribe`).
- `BACKEND_ALLOWED_ORIGIN`: optional allowed origin; leave unset for the default permissive CORS behavior used by the existing standalone processors.
- `PROCESSOR_SHARED_SECRET`: server-only secret shared by Vercel and the Render processor. Render's Blueprint generates it for the processor; copy the same value into the Vercel project without exposing it as `VITE_*`.

The Vercel gateway intentionally does not run FFmpeg, yt-dlp, or Whisper itself. Vercel Functions are request handlers with temporary writable storage and execution limits; those processor binaries belong in the configured external service. The Web frontend calls these same-origin routes by default when the corresponding public `VITE_*` URL is not set, so processor URLs and credentials remain server-side.

The repository includes a Render-ready processor in `processor/` and `render.yaml`. It packages the existing FFmpeg and yt-dlp implementations into one HTTPS service. Render Free is appropriate for initial testing but may sleep after inactivity, has limited CPU/RAM, and has no persistent filesystem; Blob remains the durable file store.

For direct media uploads, keep `MEDIA_PROCESSOR_URL` and the identical `PROCESSOR_SHARED_SECRET` configured in Vercel and Render; direct-upload authorization will fail closed if either is missing.

## Active backend-tool coverage

The catalog currently has **33 active tools** that use the gateway:

- **25 FFmpeg tools**: 9 audio conversions/merges and 16 video conversions/edits. They all use `MEDIA_PROCESSOR_URL`.
- **8 URL-media tools**: YouTube audio/video, Facebook, Instagram, TikTok, X, generic URL downloads, and URL inspection. They all use `URL_MEDIA_PROCESSOR_URL`.

The catalog also contains planned OCR, document conversion, DNS/WHOIS, screenshot, and transcription entries. They are not silently treated as working; they remain planned until their real processor is connected. `TRANSCRIBE_URL` is ready for the transcription route when those tools are promoted.

### Important Vercel boundary

Vercel hosts the gateway and API responses in this repository. It does not automatically provide FFmpeg, yt-dlp/social-platform extraction, or Whisper. Heavy processing belongs in the configured processor services. The gateway intentionally does not create public file objects or expose uploaded media through a public Blob URL.
