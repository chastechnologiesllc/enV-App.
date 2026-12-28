FROM node:22-bookworm-slim

ENV NODE_ENV=production \
    npm_config_update_notifier=false \
    npm_config_fund=false \
    npm_config_audit=false \
    PYTHONDONTWRITEBYTECODE=1 \
    AUDIOMACK_YTDLP_BIN=/opt/env-audiomack/bin/yt-dlp \
    URL_MEDIA_UNIVERSAL=true \
    YTDLP_AUTO_UPDATE=true

# yt-dlp recommends the nightly channel for frequently changing site extractors.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg aria2 python3 python3-pip python3-venv ca-certificates git \
     libcairo2 libpango-1.0-0 libpangocairo-1.0-0 libjpeg62-turbo libgif7 librsvg2-2 \
  && python3 -m pip install --break-system-packages --no-cache-dir --pre "yt-dlp[default,curl-cffi]" \
  && apt-get clean \
  && rm -rf /var/lib/apt/lists/*

# Optional YouTube PO-token provider (yt-dlp plugin + local HTTP server). YouTube increasingly
# demands a "proof of origin" token from datacenter IPs. The plugin and the server must be the
# same version, so the server is built from the tag matching the installed plugin. Everything
# here is best-effort: if any step fails the plugin is removed again and the image still builds,
# just without PO-token support. The server only runs when BGUTIL_POT_ENABLED=true.
RUN python3 -m pip install --break-system-packages --no-cache-dir bgutil-ytdlp-pot-provider \
  && POT_VERSION="$(python3 -m pip show bgutil-ytdlp-pot-provider | awk '/^Version:/{print $2}')" \
  && git clone --depth 1 --branch "$POT_VERSION" https://github.com/Brainicism/bgutil-ytdlp-pot-provider.git /opt/bgutil \
  && cd /opt/bgutil/server \
  && npm ci --include=dev \
  && npx tsc \
  && test -f build/main.js \
  || ( echo "[build] PO-token provider unavailable; continuing without it" \
       && python3 -m pip uninstall --break-system-packages -y bgutil-ytdlp-pot-provider || true )

# Keep Audiomack's public-song extractor in an independent, pinned Python
# environment so provider-specific changes cannot downgrade other sites.
COPY scripts/media/vendor/audiomack.py /opt/env-audiomack-extractor.py
RUN python3 -m venv /opt/env-audiomack \
  && /opt/env-audiomack/bin/python -m pip install --no-cache-dir "yt-dlp==2026.10.21" \
  && /opt/env-audiomack/bin/python -c 'import shutil, yt_dlp.extractor.audiomack as extractor; shutil.copyfile("/opt/env-audiomack-extractor.py", extractor.__file__)' \
  && /opt/env-audiomack/bin/python -m py_compile /opt/env-audiomack/lib/python3.11/site-packages/yt_dlp/extractor/audiomack.py \
  && /opt/env-audiomack/bin/yt-dlp --version

WORKDIR /app
COPY backend/request-body.mjs ./backend/request-body.mjs
COPY backend/media-upload-auth.mjs ./backend/media-upload-auth.mjs
COPY processor/server.mjs ./processor/server.mjs
COPY processor/url-media-route.mjs ./processor/url-media-route.mjs
COPY scripts/media-processor.mjs ./scripts/media-processor.mjs
COPY scripts/url-media-processor.mjs ./scripts/url-media-processor.mjs
COPY scripts/media/processor-admission.mjs ./scripts/media/processor-admission.mjs
COPY scripts/media/provider-registry.mjs ./scripts/media/provider-registry.mjs
COPY scripts/media/audiomack-page-parser.mjs ./scripts/media/audiomack-page-parser.mjs
COPY scripts/media/audiomack-song-page.mjs ./scripts/media/audiomack-song-page.mjs
COPY scripts/media/provider-errors.mjs ./scripts/media/provider-errors.mjs
COPY scripts/media/extraction-strategy.mjs ./scripts/media/extraction-strategy.mjs
COPY scripts/media/public-download-links.mjs ./scripts/media/public-download-links.mjs
COPY scripts/media/archive-org.mjs ./scripts/media/archive-org.mjs
COPY scripts/media/transfer-alternatives.mjs ./scripts/media/transfer-alternatives.mjs
COPY scripts/media/url-security.mjs ./scripts/media/url-security.mjs
COPY scripts/media/yt-dlp-output.mjs ./scripts/media/yt-dlp-output.mjs
COPY scripts/media/url-routing.mjs ./scripts/media/url-routing.mjs
COPY scripts/media/download-plan.mjs ./scripts/media/download-plan.mjs
COPY scripts/media/youtube-strategy.mjs ./scripts/media/youtube-strategy.mjs
COPY scripts/media/egress-guard.mjs ./scripts/media/egress-guard.mjs
COPY scripts/media/ytdlp-updater.mjs ./scripts/media/ytdlp-updater.mjs
COPY scripts/transcription-processor.mjs ./scripts/transcription-processor.mjs
COPY scripts/faster-whisper-runner.py ./scripts/faster-whisper-runner.py

RUN node --check processor/server.mjs \
  && node --check processor/url-media-route.mjs \
  && node --check scripts/media-processor.mjs \
  && node --check scripts/url-media-processor.mjs \
  && node --check scripts/media/audiomack-page-parser.mjs \
  && node --check scripts/media/audiomack-song-page.mjs \
  && node --check scripts/media/provider-errors.mjs \
  && node --check scripts/media/extraction-strategy.mjs \
  && node --check scripts/media/public-download-links.mjs \
  && node --check scripts/media/archive-org.mjs \
  && node --check scripts/media/transfer-alternatives.mjs \
  && node --check scripts/media/url-routing.mjs \
  && node --check scripts/media/download-plan.mjs \
  && node --check scripts/media/youtube-strategy.mjs \
  && node --check scripts/media/egress-guard.mjs \
  && node --check scripts/media/ytdlp-updater.mjs \
  && node --check scripts/media/url-security.mjs \
  && node --check scripts/media/provider-registry.mjs \
  && node --version \
  && ffmpeg -version >/dev/null \
  && yt-dlp --version \
  && aria2c --version >/dev/null

EXPOSE 10000
CMD ["node", "processor/server.mjs"]

# Rebuild trigger: media impersonation pin (chrome-136) in scripts/media/provider-registry.mjs
