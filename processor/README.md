# enV Render media processor

This service is the heavy-processing companion for the Vercel enV deployment. Vercel remains responsible for the website, gateway routes, Blob upload authorization, and result storage. Render runs FFmpeg and yt-dlp inside this Docker image.

## Deploy on Render Free

1. Open Render and choose **New → Blueprint**.
2. Select the enV GitHub repository and the `render.yaml` file.
3. Keep the service on the **Free** plan.
4. Render builds `processor/Dockerfile` and gives the service an HTTPS URL such as `https://env-app.onrender.com`.
5. Copy the generated `PROCESSOR_SHARED_SECRET` from the Render service environment settings. Do not commit it or send it in chat.

The service intentionally uses Vercel Blob for durable inputs and outputs. Its local filesystem is temporary and is only used while FFmpeg or yt-dlp runs.

## Connect Vercel

Set these Production and Preview variables in the existing Vercel project:

```text
MEDIA_PROCESSOR_URL=https://env-app.onrender.com/media
URL_MEDIA_PROCESSOR_URL=https://env-app.onrender.com
PROCESSOR_SHARED_SECRET=<the same secret as Render>
```

For files larger than the Vercel request-body limit, the browser requests a short-lived single-use upload token from `/api/backend/media-upload-token` and sends the multipart file directly to Render's `/media` endpoint. The token is HMAC-signed by the server using `PROCESSOR_SHARED_SECRET`; the shared secret is never exposed to browser code. Same-origin gateway requests continue using the server-side `X-Processor-Key`.

`TRANSCRIBE_URL` is intentionally not set in the first deployment. Whisper models are large and Render Free has only 512MB RAM. Transcription can be enabled later with a separately sized service and model configuration.

## What the downloader accepts

`POST /info` and `POST /download` accept **any public `http(s)` link**, routed in three tiers:

1. **A direct media file** (`.mp3`, `.m4a`, `.flac`, `.mp4`, `.webm`, … or a link whose `Content-Type` is audio/video) uses the hardened fetch downloader: DNS and every redirect are validated, size is bounded, the response must really be media.
2. **A known provider** (YouTube, YouTube Music, SoundCloud, Bandcamp, Audiomack, TikTok, Instagram, …) uses that provider's cookie/proxy settings and, for YouTube, the client ladder below.
3. **Any other page** goes to yt-dlp's full extractor set plus its generic extractor (embedded `<video>`/`<audio>`, HLS `.m3u8`, DASH `.mpd`, OpenGraph media). Because yt-dlp, not enV, opens these URLs, the processor forces it through a local **egress guard** proxy that resolves DNS itself and only connects to public IP addresses. Loopback, private, link-local and cloud-metadata addresses are refused at connect time, so redirects and embedded player URLs cannot reach the processor's network. Set `URL_MEDIA_UNIVERSAL=false` to go back to registered providers only.

Request options (all validated, unknown values are rejected with `INVALID_REQUEST_BODY`):

| field | values | default |
| --- | --- | --- |
| `format` | audio: `mp3` `m4a` `aac` `opus` `ogg` `flac` `wav` · video: `mp4` `webm` `mkv` | `mp3` |
| `audioOnly` | `true` for audio formats | derived from `format` |
| `quality` | video height cap: `144` … `2160` or `best` | `best` |
| `audioBitrate` | `64` `96` `128` `160` `192` `256` `320` (lossy formats only) | `192` |
| `embedThumbnail` | `true` to embed cover art (retried without it if the container refuses) | `false` |

Live streams and over-length media are skipped (the download fails with `NO_DOWNLOADABLE_FORMAT` and says why; `/info` reports `live`), and duration/size limits apply to every format.

## YouTube reliability

YouTube is the hardest source: it changes its player every few weeks and challenges datacenter IPs. The processor uses these layers, in order of effort:

- **Current yt-dlp.** The image installs the nightly channel with the `default` extra (which brings the EJS challenge solver) and, with `YTDLP_AUTO_UPDATE=true` (set in the Dockerfile and `render.yaml`), upgrades it at start-up and every `YTDLP_UPDATE_INTERVAL_HOURS` (12). A failed upgrade is logged and ignored. Node.js is passed as the JavaScript runtime for the solver.
- **Client ladder.** `URL_MEDIA_YOUTUBE_CLIENTS` (default `default;android_vr,web_embedded,tv;mweb`) lists up to three yt-dlp player-client sets. When one fails with a bot check, 403 or missing formats the next is tried; the one that worked is remembered for 30 minutes. Private, removed, region-locked, premium, rate-limited and timed-out items are never retried.
- **PO-token provider (optional).** With `BGUTIL_POT_ENABLED=true`, `server.mjs` runs the [bgutil-ytdlp-pot-provider](https://github.com/Brainicism/bgutil-ytdlp-pot-provider) HTTP server on `127.0.0.1:4416` and yt-dlp's plugin uses it automatically. It needs about 150 MB more RAM than Render Free offers, so it is off by default.
- **Cookies and proxy (optional, operator-owned).** `URL_MEDIA_YOUTUBE_COOKIES_FILE` and `URL_MEDIA_PROXY` / `URL_MEDIA_YOUTUBE_PROXY`. A residential/ISP proxy or a cookie file from an account you control is the most dependable fix when YouTube blocks the host's IP range.

None of this bypasses sign-in, age, DRM or membership gates. When every attempt fails, the API returns a retryable `SOURCE_CHALLENGE` (HTTP 503) that says so plainly instead of claiming the user must sign in.

`GET /health` reports the downloader version, JavaScript runtime, whether cookies/proxy/PO tokens are configured (never their values), the preferred YouTube client set, and the number of active downloads.

## Provider access

The processor installs `yt-dlp[default,curl-cffi]` and uses Chrome request impersonation for TikTok and unregistered sites. Instagram, TikTok, or YouTube may still require a logged-in session or block requests from the processor's network. These provider restrictions cannot be fixed by changing the web, Android, or iOS client.

If the service owner chooses to enable authenticated extraction, mount a provider-specific Netscape-format cookies file as a Render Secret File and set the matching server-only variable to its path: `URL_MEDIA_YOUTUBE_COOKIES_FILE`, `URL_MEDIA_INSTAGRAM_COOKIES_FILE`, or `URL_MEDIA_TIKTOK_COOKIES_FILE`. The file is copied per job, so yt-dlp refreshing it never touches the secret. Do not put cookie contents in source control, `VITE_` variables, client requests, or chat. Cookies grant account access; use only an account you control and be aware the platform may revoke or restrict it. Leaving these variables unset keeps requests anonymous.

Only download media you own or have permission to download, and respect each site's terms.

## Routes

- `GET /health`
- `POST /media`
- `POST /info`
- `POST /download`

Media input is limited to 50 MiB combined per job. The HTTP body parser allows 2 MiB of multipart framing overhead. Render Free can sleep after inactivity, so the first request after sleeping may take about a minute. Results are returned through the Vercel Blob-backed gateway.
