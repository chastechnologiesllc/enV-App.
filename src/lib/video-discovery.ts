import type { ToolMeta } from "@/types/tool";

export type VideoSeoTier = "A" | "B" | "C";
export type VideoCanonicalKind = "self" | "tool" | "hub" | "redirect";

export type VideoDiscoveryPolicy = {
  tier: VideoSeoTier;
  indexable: boolean;
  canonicalPath: string;
  canonicalKind: VideoCanonicalKind;
  reason: string;
};

export const VIDEO_TIER_A_IDS = [
  "mediarecorder-support-checker",
  "video-aspect-ratio-tool",
  "video-bitrate-calculator",
  "video-compressor",
  "video-crop",
  "video-file-inspector",
  "video-file-size-calculator",
  "video-merger",
  "video-mute",
  "video-resize",
  "video-rotate",
  "video-speed-changer",
  "video-to-gif",
  "video-to-mp3",
  "video-to-mp4",
  "video-to-subtitles",
  "video-to-text",
  "video-trimmer",
] as const;

export const VIDEO_TIER_B_IDS = [
  "discord-bitrate-calculator",
  "discord-export-preset",
  "discord-video-size-calculator",
  "fps-to-frames",
  "instagram-export-preset",
  "tiktok-export-preset",
  "twitch-export-preset",
  "url-media-inspector",
  "video-audio-extractor",
  "video-audio-replacer",
  "video-audio-volume",
  "video-bitrate",
  "video-bitrate-estimator",
  "video-codec-support-checker",
  "video-fps",
  "video-frame-contact-sheet",
  "video-frame-png",
  "video-noise-reducer",
  "video-poster-generator",
  "video-resolution-presets",
  "video-thumbnail-extractor",
  "video-to-avi",
  "video-to-mov",
  "video-to-webm",
  "webcodecs-video-checker",
  "youtube-bitrate-calculator",
  "youtube-export-preset",
  "youtube-video-size-calculator",
] as const;

const TIER_A = new Set<string>(VIDEO_TIER_A_IDS);
const TIER_B = new Set<string>(VIDEO_TIER_B_IDS);
const HUB = "/tools/video";

export const VIDEO_PLATFORM_PRESETS = [
  { id: "discord", name: "Discord", slug: "discord-export-preset", note: "File-size limits and sharing-ready exports" },
  { id: "facebook", name: "Facebook", slug: "facebook-export-preset", note: "Feed and Reels export reference" },
  { id: "instagram", name: "Instagram", slug: "instagram-export-preset", note: "Reels, Stories and feed formats" },
  { id: "linkedin", name: "LinkedIn", slug: "linkedin-export-preset", note: "Professional feed video settings" },
  { id: "pinterest", name: "Pinterest", slug: "pinterest-export-preset", note: "Video dimensions and thumbnail guidance" },
  { id: "snapchat", name: "Snapchat", slug: "snapchat-export-preset", note: "Vertical video and safe-area guidance" },
  { id: "tiktok", name: "TikTok", slug: "tiktok-export-preset", note: "Vertical 9:16 export guidance" },
  { id: "twitch", name: "Twitch", slug: "twitch-export-preset", note: "Stream and clip encoding guidance" },
  { id: "x", name: "X", slug: "x-export-preset", note: "Video export and posting reference" },
  { id: "youtube", name: "YouTube", slug: "youtube-export-preset", note: "Upload, Shorts and bitrate guidance" },
] as const;


export const VIDEO_CLUSTER_DEFINITIONS = [
  {
    id: "convert-format",
    label: "Convert & GIF",
    shortLabel: "Convert",
    description: "Convert video files between common containers or create an animated GIF.",
    toolIds: ["video-to-mp4", "video-to-mov", "video-to-avi", "video-to-webm", "video-to-mp3", "video-to-gif"],
  },
  {
    id: "compress-bitrate",
    label: "Compress, Bitrate & File Size",
    shortLabel: "Compress & bitrate",
    description: "Reduce file size and plan bitrate or output size before re-encoding.",
    toolIds: ["video-compressor", "video-bitrate", "video-bitrate-calculator", "video-bitrate-estimator", "video-file-size-calculator"],
  },
  {
    id: "edit-geometry",
    label: "Edit, Trim & Geometry",
    shortLabel: "Edit & geometry",
    description: "Trim, crop, resize, rotate, merge or change the playback speed of video.",
    toolIds: ["video-trimmer", "video-crop", "video-cropper", "video-resize", "video-resolution-presets", "video-rotate", "video-merger", "video-speed-changer", "video-fps", "scene-studio"],
  },
  {
    id: "audio",
    label: "Audio Tracks",
    shortLabel: "Audio",
    description: "Extract, replace, adjust or remove video audio tracks and check for an audio stream.",
    toolIds: ["video-audio-extractor", "video-audio-replacer", "video-audio-volume", "video-mute", "video-audio-track-checker"],
  },
  {
    id: "speech-captions",
    label: "Transcription, Subtitles & Captions",
    shortLabel: "Transcription & captions",
    description: "Create a local transcript or timed subtitles and browse platform caption helpers.",
    toolIds: [
      "video-to-text", "video-to-subtitles",
      "discord-subtitle-helper", "facebook-subtitle-helper", "instagram-subtitle-helper",
      "linkedin-subtitle-helper", "pinterest-subtitle-helper", "snapchat-subtitle-helper",
      "tiktok-subtitle-helper", "twitch-subtitle-helper", "x-subtitle-helper", "youtube-subtitle-helper",
    ],
  },
  {
    id: "frames-thumbnails",
    label: "Frames, Thumbnails & Denoising",
    shortLabel: "Frames & thumbnails",
    description: "Capture still frames, make contact sheets or posters, and review video noise workflows.",
    toolIds: [
      "video-frame-png", "video-frame-preview", "video-frame-percent", "video-thumbnail-extractor",
      "video-poster-generator", "video-frame-contact-sheet", "video-grain-reducer", "video-noise-reducer",
      "discord-thumbnail-size-helper", "pinterest-thumbnail-size-helper", "snapchat-thumbnail-size-helper",
    ],
  },
  {
    id: "file-url-inspection",
    label: "File & URL Inspection",
    shortLabel: "Inspect",
    description: "Inspect local video properties, public media URL metadata, aspect ratios and frame counts.",
    toolIds: [
      "video-file-inspector", "url-media-inspector", "video-dimensions-tool", "video-duration-tool",
      "video-aspect-ratio-tool", "video-metadata-json", "fps-to-frames",
    ],
  },
  {
    id: "browser-diagnostics",
    label: "Browser & Runtime Diagnostics",
    shortLabel: "Diagnostics",
    description: "Check browser recording, codec, WebCodecs, worker and media runtime support.",
    toolIds: [
      "ffmpeg-runtime-checker", "media-backend-checker", "media-capability-checker",
      "media-runtime-inspector", "media-worker-support-checker", "mediarecorder-support-checker",
      "video-codec-support-checker", "webcodecs-video-checker",
    ],
  },
] as const;

export type VideoToolCluster = {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
  tools: ToolMeta[];
};

export function videoToolClusters(videoTools: readonly ToolMeta[]): VideoToolCluster[] {
  const assigned = new Set<string>();
  const clusters: VideoToolCluster[] = VIDEO_CLUSTER_DEFINITIONS.map((definition) => {
    const clusterTools = definition.toolIds.map((id) => {
      const tool = videoTools.find((candidate) => candidate.id === id);
      if (!tool) throw new Error("Video cluster " + definition.id + " is missing tool " + id + ".");
      if (assigned.has(id)) throw new Error("Video tool belongs to more than one discovery cluster: " + id);
      assigned.add(id);
      return tool;
    });
    return {
      id: definition.id,
      label: definition.label,
      shortLabel: definition.shortLabel,
      description: definition.description,
      tools: clusterTools,
    };
  });
  const platformTools = videoTools
    .filter((tool) => !assigned.has(tool.id))
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  for (const tool of platformTools) assigned.add(tool.id);
  clusters.push({
    id: "platform-presets",
    label: "Platform Calculators, Presets & Downloaders",
    shortLabel: "Platform presets",
    description: "Platform-specific calculators, export settings and supported public media URL tools.",
    tools: platformTools,
  });
  if (assigned.size !== videoTools.length) {
    throw new Error("Video clusters must cover every registry record exactly once.");
  }
  return clusters;
}

export const VIDEO_PLATFORM_REFERENCE_DATA = [
  {
    id: "discord",
    title: "Discord file upload allowances",
    columns: ["Account", "Upload allowance"],
    rows: [
      ["Non-Nitro", "20 MB"],
      ["Nitro Basic", "50 MB"],
      ["Nitro", "Up to 1 GB"],
    ],
    note: "Discord says it is experimenting with upload limits. Its FAQ also explains that the stated limit is checked before compression, so practical results can vary by platform and source file.",
    sourceLabel: "Discord File Attachments FAQ · updated September 30, 2026",
    sourceUrl: "https://support.discord.com/hc/en-us/articles/25444343291031-File-Attachments-FAQ",
  },
  {
    id: "youtube",
    title: "YouTube recommended upload video bitrates",
    columns: ["Resolution", "SDR · 24–30 fps", "SDR · 48–60 fps", "HDR · 24–30 fps", "HDR · 48–60 fps"],
    rows: [
      ["360p", "1 Mbps", "1.5 Mbps", "Not supported", "Not supported"],
      ["480p", "2.5 Mbps", "4 Mbps", "Not supported", "Not supported"],
      ["720p", "5 Mbps", "7.5 Mbps", "6.5 Mbps", "9.5 Mbps"],
      ["1080p", "8 Mbps", "12 Mbps", "10 Mbps", "15 Mbps"],
      ["1440p", "16 Mbps", "24 Mbps", "20 Mbps", "30 Mbps"],
      ["2160p / 4K", "35–45 Mbps", "53–68 Mbps", "44–56 Mbps", "66–85 Mbps"],
      ["8K", "80–160 Mbps", "120–240 Mbps", "100–200 Mbps", "150–300 Mbps"],
    ],
    note: "YouTube recommends matching the source frame rate. These are recommended upload bitrates, not guaranteed file-size estimates; the guide also specifies MP4, H.264 and audio settings.",
    sourceLabel: "YouTube recommended upload encoding settings",
    sourceUrl: "https://support.google.com/youtube/answer/1722171",
  },
  {
    id: "twitch",
    title: "Twitch broadcast bitrate examples",
    columns: ["Stream profile", "Bitrate", "Rate control", "Frame rate", "Keyframe interval"],
    rows: [
      ["1080p60", "6,000 kbps", "CBR", "50 or 60 fps", "2 seconds"],
      ["1080p30", "4,500 kbps", "CBR", "25 or 30 fps", "2 seconds"],
    ],
    note: "Twitch lists encoder-specific broadcast guidance. Treat these as examples from the published guidelines, not a universal cap for every encoder, account or network.",
    sourceLabel: "Twitch Broadcasting Guidelines",
    sourceUrl: "https://help.twitch.tv/s/article/broadcasting-guidelines",
  },
] as const;

const VIDEO_REFERENCE_TABLES_BY_TOOL: Record<string, readonly string[]> = {
  "video-bitrate-calculator": ["discord", "youtube", "twitch"],
  "video-file-size-calculator": ["discord", "youtube"],
  "discord-export-preset": ["discord"],
  "discord-bitrate-calculator": ["discord"],
  "discord-video-size-calculator": ["discord"],
  "youtube-export-preset": ["youtube"],
  "youtube-bitrate-calculator": ["youtube"],
  "youtube-video-size-calculator": ["youtube"],
  "twitch-export-preset": ["twitch"],
};

export function videoPlatformReferencesForTool(toolId: string) {
  const ids = VIDEO_REFERENCE_TABLES_BY_TOOL[toolId] ?? [];
  return VIDEO_PLATFORM_REFERENCE_DATA.filter((item) => ids.includes(item.id));
}

const VIDEO_PLATFORM_TIER_B_IDS = [
  "discord-bitrate-calculator",
  "discord-export-preset",
  "discord-video-size-calculator",
  "instagram-export-preset",
  "tiktok-export-preset",
  "twitch-export-preset",
  "youtube-bitrate-calculator",
  "youtube-export-preset",
  "youtube-video-size-calculator",
] as const;

const VIDEO_RELATED_OVERRIDES: Record<string, string[]> = {
  "video-compressor": ["video-bitrate-calculator", "video-file-size-calculator", "discord-export-preset"],
  "video-to-text": ["video-to-subtitles", "video-audio-extractor"],
  "video-to-subtitles": ["video-to-text", "video-audio-extractor"],
  "video-bitrate-calculator": ["video-file-size-calculator", "video-bitrate", "youtube-export-preset"],
  "video-file-size-calculator": ["video-bitrate-calculator", "video-bitrate-estimator", "discord-video-size-calculator"],
  "video-to-gif": ["video-trimmer", "video-resize", "video-compressor"],
  "mediarecorder-support-checker": ["video-codec-support-checker", "webcodecs-video-checker", "video-file-inspector"],
  "discord-bitrate-calculator": ["discord-video-size-calculator", "discord-export-preset", "video-compressor"],
  "discord-video-size-calculator": ["discord-bitrate-calculator", "discord-export-preset", "video-file-size-calculator"],
  "discord-export-preset": ["discord-bitrate-calculator", "discord-video-size-calculator", "video-compressor"],
  "youtube-bitrate-calculator": ["youtube-video-size-calculator", "youtube-export-preset", "video-bitrate-calculator"],
  "youtube-video-size-calculator": ["youtube-bitrate-calculator", "youtube-export-preset", "video-file-size-calculator"],
  "youtube-export-preset": ["youtube-bitrate-calculator", "youtube-video-size-calculator", "video-resolution-presets"],
  "instagram-export-preset": ["video-resize", "video-aspect-ratio-tool", "video-bitrate-calculator"],
  "tiktok-export-preset": ["video-resize", "video-aspect-ratio-tool", "video-compressor"],
  "twitch-export-preset": ["video-bitrate", "video-resolution-presets", "video-file-size-calculator"],
};

export function videoRelatedToolIds(toolId: string): string[] {
  if (!TIER_A.has(toolId) && !TIER_B.has(toolId)) return [];
  const explicit = VIDEO_RELATED_OVERRIDES[toolId] ?? [];
  const cluster = VIDEO_CLUSTER_DEFINITIONS.find((definition) => (definition.toolIds as readonly string[]).includes(toolId));
  const clusterPeers = (cluster?.toolIds ?? [])
    .filter((id) => id !== toolId && (TIER_A.has(id) || TIER_B.has(id)));
  const platformPeers = VIDEO_PLATFORM_TIER_B_IDS.includes(toolId as (typeof VIDEO_PLATFORM_TIER_B_IDS)[number])
    ? VIDEO_PLATFORM_TIER_B_IDS.filter((id) => id !== toolId)
    : [];
  const related = [...new Set([...explicit, ...clusterPeers, ...platformPeers])]
    .filter((id) => id !== toolId && (TIER_A.has(id) || TIER_B.has(id)))
    .slice(0, 3);
  if (related.length < 2) {
    const fallback = ["video-file-inspector", "video-bitrate-calculator", "video-file-size-calculator"]
      .filter((id) => id !== toolId && (TIER_A.has(id) || TIER_B.has(id)));
    return [...new Set([...related, ...fallback])].slice(0, 3);
  }
  return related;
}

export const VIDEO_CATEGORY_VISIBLE_DESCRIPTION = "Tools for editing, converting and working with video.";

export const VIDEO_CATEGORY_CONTENT = {
  title: "Online Video Tools — Compress, Convert, Trim & Inspect | enV",
  description: "Use enV video tools to compress, convert, trim, crop, transcribe and inspect videos. Check each tool for local or server processing and access details.",
  intro: "The enV Video workspace brings editing and conversion tools together with bitrate and file-size calculators, browser codec diagnostics, transcription and social export presets. Start with a flagship workflow, compare supporting tools, or browse grouped platform helpers. Processing varies by tool: some operations run in your browser or on-device, while others use an enV server or media service.",
  directAnswer: "enV brings browser-based video utilities together for editing, conversion, file inspection, speech transcription and platform export preparation. Choose a flagship workflow below or use a platform preset to check dimensions, frame rate, bitrate and file-size requirements. Processing may run in the browser, on this device with Whisper, or through an enV service; check each tool's own access and privacy notice before selecting media.",
  faqs: [
    {
      question: "Which video tools run locally and which send media to enV?",
      answer: "The processing path varies by tool. Browser-local inspectors and supported browser workflows run on your device; FFmpeg-backed edits and conversions use the configured enV media processor; URL inspectors and downloaders use the enV media service. Video to Text uses on-device Whisper transcription according to its tool configuration. Check the chosen tool's notice before selecting a file or URL.",
    },
    {
      question: "Do I need an account or tokens to use video tools?",
      answer: "Access conditions can differ by tool and deployment. Some actions may show sign-in, wallet or token requirements; the access notice on the selected tool page is authoritative. Do not assume every video operation is free, anonymous or available without a configured processor.",
    },
    {
      question: "Which video and audio formats can I use, and how are transcripts different from subtitles?",
      answer: "The category includes separate workflows for MP4, WebM, MOV, AVI, MP3 audio and animated GIF, as well as file inspection and frame extraction. Video to Text produces a written transcript; Video to Subtitles targets timed caption cues synchronized with playback. Accepted inputs and exported outputs vary by workflow and browser or processor support.",
    },
    {
      question: "How do I choose bitrate and export settings for Discord, YouTube or TikTok?",
      answer: "Start with the matching platform preset, then use the bitrate or file-size calculator to estimate a target. Discord's current FAQ lists 20 MB for non-Nitro, 50 MB for Nitro Basic and up to 1 GB for Nitro while noting upload-limit experiments. YouTube publishes separate SDR/HDR bitrates by resolution and frame rate. TikTok's preset helps plan vertical 9:16 exports. Compare your account and encoder requirements, leave margin for container overhead, and verify current platform rules before publishing.",
    },
  ],
} as const;

const PLATFORM_CANONICALS: Record<string, string> = {
  "discord-aspect-ratio-helper": "video-aspect-ratio-tool",
  "facebook-aspect-ratio-helper": "video-aspect-ratio-tool",
  "linkedin-aspect-ratio-helper": "video-aspect-ratio-tool",
  "pinterest-aspect-ratio-helper": "video-aspect-ratio-tool",
  "snapchat-aspect-ratio-helper": "video-aspect-ratio-tool",
  "x-aspect-ratio-helper": "video-aspect-ratio-tool",
  "instagram-aspect-ratio-helper": "instagram-export-preset",
  "tiktok-aspect-ratio-helper": "tiktok-export-preset",
  "youtube-aspect-ratio-helper": "youtube-export-preset",
  "discord-duration-calculator": "discord-video-size-calculator",
  "instagram-duration-calculator": "instagram-export-preset",
  "tiktok-duration-calculator": "tiktok-export-preset",
  "twitch-duration-calculator": "twitch-export-preset",
  "youtube-duration-calculator": "youtube-video-size-calculator",
  "facebook-duration-calculator": "video-file-size-calculator",
  "linkedin-duration-calculator": "video-file-size-calculator",
  "pinterest-duration-calculator": "video-file-size-calculator",
  "snapchat-duration-calculator": "video-file-size-calculator",
  "x-duration-calculator": "video-file-size-calculator",
  "discord-thumbnail-size-helper": "discord-export-preset",
  "pinterest-thumbnail-size-helper": "HUB#platform-presets",
  "snapchat-thumbnail-size-helper": "HUB#platform-presets",
  "discord-video-size-calculator": "discord-video-size-calculator",
  "facebook-video-size-calculator": "video-file-size-calculator",
  "instagram-video-size-calculator": "video-file-size-calculator",
  "linkedin-video-size-calculator": "video-file-size-calculator",
  "pinterest-video-size-calculator": "video-file-size-calculator",
  "snapchat-video-size-calculator": "video-file-size-calculator",
  "tiktok-video-size-calculator": "video-file-size-calculator",
  "twitch-video-size-calculator": "twitch-export-preset",
  "x-video-size-calculator": "video-file-size-calculator",
};

function platformCanonical(id: string): string | undefined {
  if (PLATFORM_CANONICALS[id]) return PLATFORM_CANONICALS[id];
  if (/^(discord|facebook|instagram|linkedin|pinterest|snapchat|tiktok|twitch|x|youtube)-(fps|frame)-calculator$/.test(id)) return "fps-to-frames";
  if (/^(discord|facebook|instagram|linkedin|pinterest|snapchat|tiktok|twitch|x|youtube)-subtitle-helper$/.test(id)) return "video-to-subtitles";
  if (/^(facebook|linkedin|pinterest|snapchat|x)-export-preset$/.test(id)) return "HUB#platform-presets";
  if (/^(facebook|instagram|linkedin|pinterest|snapchat|tiktok|x)-bitrate-calculator$/.test(id)) return "video-bitrate-calculator";
  return undefined;
}

function pathForCanonicalTarget(target: string): string {
  if (target === "HUB") return HUB;
  if (target.startsWith("HUB#")) return HUB + target.slice(3);
  return HUB + "/" + target;
}

export function videoDiscoveryPolicy(id: string): VideoDiscoveryPolicy {
  if (TIER_A.has(id)) {
    return { tier: "A", indexable: true, canonicalPath: HUB + "/" + id, canonicalKind: "self", reason: "Flagship task page" };
  }
  if (TIER_B.has(id)) {
    return { tier: "B", indexable: true, canonicalPath: HUB + "/" + id, canonicalKind: "self", reason: "Supporting task page" };
  }
  if (id === "video-cropper") {
    return { tier: "C", indexable: false, canonicalPath: HUB + "/video-crop", canonicalKind: "redirect", reason: "Duplicate cropper alias; permanently redirect to the canonical crop page" };
  }
  if (id === "scene-studio") {
    return { tier: "C", indexable: false, canonicalPath: HUB + "/scene-studio", canonicalKind: "self", reason: "Retain access while capabilities and editorial copy are audited" };
  }
  const platformTarget = platformCanonical(id);
  if (platformTarget) {
    const hubOnly = platformTarget.startsWith("HUB");
    return {
      tier: "C",
      indexable: false,
      canonicalPath: pathForCanonicalTarget(platformTarget),
      canonicalKind: hubOnly ? "hub" : "tool",
      reason: hubOnly ? "Keep this preset detail accessible from the platform section of the Video hub" : "Consolidate a templated platform variant into its parent utility",
    };
  }
  const canonicalByCoreId: Record<string, string> = {
    "ffmpeg-runtime-checker": "mediarecorder-support-checker",
    "media-backend-checker": "mediarecorder-support-checker",
    "media-capability-checker": "mediarecorder-support-checker",
    "media-worker-support-checker": "mediarecorder-support-checker",
    "media-runtime-inspector": HUB + "/media-runtime-inspector",
    "video-audio-track-checker": "video-file-inspector",
    "video-dimensions-tool": "video-file-inspector",
    "video-duration-tool": "video-file-inspector",
    "video-metadata-json": "video-file-inspector",
    "video-frame-percent": "video-frame-png",
    "video-frame-preview": "video-frame-png",
    "video-grain-reducer": "video-noise-reducer",
    "facebook-video-downloader": HUB + "/facebook-video-downloader",
    "instagram-video-downloader": HUB + "/instagram-video-downloader",
    "tiktok-video-downloader": HUB + "/tiktok-video-downloader",
    "x-video-downloader": HUB + "/x-video-downloader",
    "youtube-video-downloader": HUB + "/youtube-video-downloader",
    "video-url-downloader": HUB + "/video-url-downloader",
  };
  const target = canonicalByCoreId[id] ?? "HUB";
  if (target === "HUB") {
    return { tier: "C", indexable: false, canonicalPath: HUB, canonicalKind: "hub", reason: "Utility remains discoverable from the Video hub; not an independent search landing page" };
  }
  if (target.startsWith(HUB)) {
    return { tier: "C", indexable: false, canonicalPath: target, canonicalKind: "self", reason: "Cautionary or diagnostic utility remains available but is not promoted as an indexed landing page" };
  }
  return { tier: "C", indexable: false, canonicalPath: pathForCanonicalTarget(target), canonicalKind: "tool", reason: "Consolidate a companion utility under its canonical tool page" };
}

export function videoCanonicalPath(tool: ToolMeta): string {
  return tool.category === "video" ? videoDiscoveryPolicy(tool.id).canonicalPath : "/tools/" + tool.category + "/" + tool.slug;
}

export function isVideoIndexable(tool: ToolMeta): boolean {
  return tool.category !== "video" || videoDiscoveryPolicy(tool.id).indexable;
}

export function getVideoTier(tool: ToolMeta): VideoSeoTier | null {
  return tool.category === "video" ? videoDiscoveryPolicy(tool.id).tier : null;
}

const TOOL_SUMMARIES: Record<string, string> = {
  "mediarecorder-support-checker": "Check which video and audio recording MIME types the current browser exposes through MediaRecorder before building or starting a recording workflow.",
  "video-aspect-ratio-tool": "Read a local video's dimensions and reduce its width-to-height ratio to a simple proportion for editing and publishing.",
  "video-bitrate-calculator": "Calculate an average video bitrate from the file size and duration you provide, with units shown for the result.",
  "video-compressor": "Reduce the size of a selected video using the browser media pipeline when the required browser capabilities are available.",
  "video-crop": "Crop a video to a selected rectangular frame region with the configured enV FFmpeg media processor.",
  "video-file-inspector": "Inspect a local video's duration, width, height, aspect ratio, file size and MIME type in the browser.",
  "video-file-size-calculator": "Estimate video file size from duration and bitrate values so you can compare output sizes before exporting.",
  "video-merger": "Join multiple video files in sequence using the configured enV FFmpeg media processor.",
  "video-mute": "Remove the audio track from a video with the configured enV FFmpeg media processor.",
  "video-resize": "Resize a video to exact output dimensions while preserving its aspect ratio with padding through FFmpeg.",
  "video-rotate": "Rotate a video by 90, 180 or 270 degrees using the configured enV FFmpeg media processor.",
  "video-speed-changer": "Change a video's playback speed locally and export the browser-native WebM output.",
  "video-to-gif": "Turn a selected video segment into an animated GIF using the configured enV media-processing pipeline.",
  "video-to-mp3": "Extract and convert a video's audio track to MP3 with the configured enV FFmpeg media processor.",
  "video-to-mp4": "Convert a local video to MP4 with the configured enV FFmpeg media processor when that service is configured.",
  "video-to-subtitles": "Create timed subtitles from speech in a video through the configured transcription pipeline.",
  "video-to-text": "Transcribe speech from a video on this device with the multilingual Whisper Base Q5_1 model; the selected media is not uploaded for transcription.",
  "video-trimmer": "Trim a local video to a selected start and end time and export browser-native video when the browser supports the required capture APIs.",
  "discord-bitrate-calculator": "Estimate a Discord video's bitrate from the values you enter and the target file-size constraints you need to meet.",
  "discord-export-preset": "Review Discord video export guidance and compare file-size targets before preparing a clip for sharing.",
  "discord-video-size-calculator": "Estimate whether a Discord video fits a selected file-size allowance using its duration and bitrate.",
  "fps-to-frames": "Convert a duration and frame rate into a total frame count for editing, animation and video timing.",
  "instagram-export-preset": "Review Instagram Reels, Stories and feed export guidance, including aspect-ratio and safe-area considerations.",
  "tiktok-export-preset": "Review TikTok vertical video export guidance, including a 9:16 frame and publishing-safe composition.",
  "twitch-export-preset": "Review Twitch stream and clip encoding settings, including resolution and bitrate considerations.",
  "url-media-inspector": "Inspect a supported public media URL for metadata such as title, uploader, duration, thumbnail, codecs and resolution without downloading the media.",
  "video-audio-extractor": "Capture the audio track from a local video in the browser when the device exposes a supported media-capture API.",
  "video-audio-replacer": "Replace a video's audio track with a selected audio file through the configured enV FFmpeg media processor.",
  "video-audio-volume": "Adjust a video's audio level with the configured enV FFmpeg processor, including a mute workflow.",
  "video-bitrate": "Re-encode a video at a selected bitrate with the configured enV FFmpeg media processor.",
  "video-bitrate-estimator": "Estimate average bitrate from a local video's file size and playable duration.",
  "video-codec-support-checker": "Check browser support for common video MIME types that can be recorded with MediaRecorder.",
  "video-fps": "Convert a video to a selected frame rate using the configured enV FFmpeg media processor.",
  "video-frame-contact-sheet": "Create a nine-frame contact sheet from a local video to review its visual content at selected points in the timeline.",
  "video-frame-png": "Capture a selected frame from a local video and export it as a downloadable PNG image.",
  "video-noise-reducer": "Reduce temporal or spatial video noise with a real FFmpeg denoise operation when the media processor is available.",
  "video-poster-generator": "Create a poster image from a selected frame of a local video.",
  "video-resolution-presets": "Export video at common 360p, 480p, 720p, 1080p, 1440p or 4K dimensions with FFmpeg.",
  "video-thumbnail-extractor": "Capture a JPEG thumbnail from a selected timestamp in a local video.",
  "video-to-avi": "Convert a local video to AVI through the configured enV FFmpeg media processor.",
  "video-to-mov": "Convert a local video to QuickTime MOV through the configured enV FFmpeg media processor.",
  "video-to-webm": "Convert a local video to WebM through the configured enV FFmpeg media processor.",
  "webcodecs-video-checker": "Check whether the current browser exposes WebCodecs video encoding and decoding APIs.",
  "youtube-bitrate-calculator": "Review YouTube video bitrate recommendations and estimate an upload bitrate from the settings you provide.",
  "youtube-export-preset": "Review YouTube upload and encoding guidance for common resolutions, frame rates and SDR or HDR exports.",
  "youtube-video-size-calculator": "Estimate YouTube video file size from duration and bitrate values before uploading.",
};

export function videoToolSummary(tool: ToolMeta): string {
  return TOOL_SUMMARIES[tool.id] ?? tool.description;
}

export function videoProcessingLabel(tool: ToolMeta): string {
  const id = tool.id;
  if (id === "video-to-text") return "On-device Whisper";
  if (id === "scene-studio") return "Capabilities under review";
  if (id === "video-noise-reducer" || id === "video-grain-reducer") return "Processor availability varies";
  if (tool.engine.type === "calculator"
    || /-(aspect-ratio-helper|bitrate-calculator|duration-calculator|fps-calculator|frame-calculator|video-size-calculator|export-preset|subtitle-helper|thumbnail-size-helper)$/.test(id)
    || id === "discord-video-size-calculator"
    || id === "fps-to-frames") return "Calculator / reference";
  if (tool.engine.type === "url-media" || tool.engine.type === "url-media-info") return "enV media service";
  if (tool.requiresBackend) return "enV media processor";
  if (tool.clientSide) return "Browser / local";
  return "Runtime-dependent";
}

export function videoToolDirectAnswer(tool: ToolMeta): string {
  const processing = videoProcessingLabel(tool);
  return videoToolSummary(tool)
    + " Use the controls shown on the page to supply the requested file, values or public URL, then check the result before using it elsewhere. "
    + "Processing path: " + processing + ". Supported formats, file limits and device requirements vary by operation and service availability.";
}

const VIDEO_NO_FILE_DIAGNOSTIC_IDS = new Set([
  "ffmpeg-runtime-checker",
  "media-backend-checker",
  "media-capability-checker",
  "media-runtime-inspector",
  "mediarecorder-support-checker",
  "video-codec-support-checker",
  "media-worker-support-checker",
  "webcodecs-video-checker",
]);

export function videoToolGuideSteps(tool: ToolMeta): string[] {
  if (VIDEO_NO_FILE_DIAGNOSTIC_IDS.has(tool.id)) {
    return [
      "Open this checker in the browser or device you want to assess. No video or audio file is required.",
      "Run the check and review each reported MIME type, browser API, worker capability or processor configuration.",
      "Repeat the check in any other target browser or device, then choose a workflow supported by that environment.",
    ];
  }
  if (tool.id === "video-to-text") {
    return [
      "Review the local-processing notice and complete the one-time Whisper Base model installation if prompted.",
      "Choose a short video sample with a clear, audible speech track.",
      "Select the language or translation option shown by the tool, then start transcription.",
      "Proofread names, numbers, punctuation and timestamps before copying or publishing the transcript.",
    ];
  }
  if (tool.id === "video-compressor") {
    return [
      "Choose a supported video file from your device.",
      "The browser workflow estimates a target video bitrate automatically; there is no separate quality control to configure.",
      "Run compression and review the reported output size.",
      "Save the generated WebM file and test playback in the destination player or platform.",
    ];
  }
  if (tool.id === "video-to-subtitles") {
    return [
      "Choose a supported video file with a clear speech track.",
      "Enter the spoken language or use auto detection, then start the subtitle transcription.",
      "Download the generated SRT file and check the text against the audio.",
      "Correct names, timing, speaker labels and meaningful sound cues before publishing captions.",
    ];
  }
  if (tool.id === "video-trimmer") {
    return [
      "Choose the video to trim and check its playable duration.",
      "Enter the start and end positions in seconds; the end time must not exceed the video's duration.",
      "Run the browser-local trim operation and save the exported WebM file.",
      "Play the output and verify both clip boundaries and audio/video synchronization.",
    ];
  }
  if (tool.id === "video-speed-changer") {
    return [
      "Choose a supported video file from your device.",
      "Select a playback speed from 0.25× to 4× using the visible control.",
      "Run the browser-local conversion and save the exported WebM file.",
      "Check motion, timing and audio in the destination player before sharing it.",
    ];
  }
  if (tool.id === "video-crop") {
    return [
      "Choose the source video and enter the output crop width and height.",
      "Set the X and Y offsets to position the crop rectangle within the source frame.",
      "Run the FFmpeg-backed operation through the configured enV media processor.",
      "Review the MP4 output dimensions and framing; the selected media is sent to that processor.",
    ];
  }
  if (tool.id === "video-resize") {
    return [
      "Choose the source video and enter the output width and height in pixels.",
      "Check the target dimensions before starting the FFmpeg-backed resize operation.",
      "Run the task through the configured enV media processor and save the MP4 output.",
      "Review the resulting frame and padding; the processor preserves the aspect ratio using padding.",
    ];
  }
  if (tool.id === "video-rotate") {
    return [
      "Choose the source video and select 90°, 180° or 270° clockwise rotation.",
      "Run the FFmpeg-backed operation through the configured enV media processor.",
      "Save and play the resulting MP4 file, checking orientation and framing.",
      "The selected media is sent to the configured processor; do not submit confidential footage unless authorized.",
    ];
  }
  if (tool.id === "video-fps") {
    return [
      "Choose the source video and enter a target frame rate from 1 to 120 FPS.",
      "Run the FFmpeg-backed frame-rate conversion through the configured enV media processor.",
      "Review the output playback for motion smoothness and timing.",
      "The selected media is sent to the processor; inspect the resulting file rather than relying only on the progress indicator.",
    ];
  }
  if (tool.id === "video-resolution-presets") {
    return [
      "Choose the source video and select an output preset from 360p through 2160p (4K).",
      "Run the FFmpeg-backed export through the configured enV media processor.",
      "Save the output MP4 and check the reported file size and dimensions.",
      "Confirm that the selected resolution suits the destination platform and the source footage.",
    ];
  }
  if (tool.id === "video-bitrate") {
    return [
      "Choose the source video and enter a target video bitrate in kbps.",
      "Use a value between 100 and 50,000 kbps, then run the FFmpeg-backed conversion.",
      "Save the resulting MP4 and compare its size and visible quality with the source.",
      "The selected media is sent to the configured enV media processor; actual output quality depends on the source and encoder.",
    ];
  }
  if (tool.id === "video-audio-volume") {
    return [
      "Choose the source video and set the audio volume from 0% to 500%.",
      "Run the FFmpeg-backed audio-level operation through the configured enV media processor.",
      "Save the output MP4 and listen for clipping, distortion or an unexpected loudness change.",
      "The selected media is sent to the configured processor; compare the exported result with the original.",
    ];
  }
  const processingLabel = videoProcessingLabel(tool);
  if (processingLabel === "Calculator / reference") {
    return [
      "Enter the numeric values and platform settings requested by the calculator.",
      "Check the displayed units and assumptions before calculating.",
      "Compare the estimate with your target file-size or publishing requirements and leave room for container overhead.",
    ];
  }
  if (processingLabel === "enV media service") {
    return [
      "Enter a supported public media URL that you are authorized to access.",
      "Run the inspection and review the returned title, duration, resolution or other available metadata.",
      "Treat provider availability and returned metadata as dependent on the source URL and access rules.",
    ];
  }
  return [
    "Check the accepted input type and the controls shown in the tool.",
    "Use a representative file or enter the values requested by the workflow.",
    "Review the selected output format, dimensions, timing or quality settings before running the task.",
    "Preview the result and verify it in the app or platform where you intend to use it.",
  ];
}

export function videoToolFaqs(tool: ToolMeta) {
  const processingLabel = videoProcessingLabel(tool);
  const processAnswer = tool.id === "video-to-text"
    ? "Video to Text uses the multilingual Whisper Base Q5_1 model on this device. The selected video is not uploaded for transcription; the one-time model download requires an internet connection."
    : tool.id === "media-backend-checker"
      ? "This diagnostic checks the enV media gateway configuration and does not upload a video. Actual processor readiness and upload authorization are confirmed when a media job is submitted."
      : processingLabel === "Calculator / reference"
      ? "This is a calculator or platform reference workflow. It uses the values or settings you enter; a video file is not sent to the enV media processor for this calculation."
      : processingLabel === "Browser / local"
        ? "This workflow is marked for browser-side execution. Processing depends on browser APIs, available codecs and device resources; review the tool's on-screen notice before starting."
        : processingLabel === "enV media service"
          ? "This workflow uses the enV media service to inspect or process a supported public URL. Only submit URLs and media you are authorized to access."
          : processingLabel === "Processor availability varies"
            ? "This operation requires a real video denoising processor when one is configured. Do not assume it runs locally; check the runtime/backend status shown by the tool before choosing a file."
            : "This workflow uses the configured enV media processor. The selected media is sent to that processing endpoint; do not submit confidential files unless you are authorized to do so.";
  const inputAnswer = VIDEO_NO_FILE_DIAGNOSTIC_IDS.has(tool.id)
    ? "No video or audio file is required. Open the checker in the browser or device you want to assess, run it and review the reported MIME types, APIs, workers or processor configuration."
    : processingLabel === "Calculator / reference"
      ? "Use the numeric values and platform settings requested by the visible controls. No video upload is required for a numeric estimate or reference lookup."
      : processingLabel === "enV media service"
        ? "Start with a supported public media URL. The service may return different metadata or availability depending on the provider and the rights or access settings of that media."
        : "Choose a supported video or audio file, then use only the controls displayed by this tool. Input compatibility varies by browser and processing endpoint.";
  return [
    { question: "Does " + tool.name + " upload my video?", answer: processAnswer },
    { question: "What should I prepare before using " + tool.name + "?", answer: inputAnswer },
    { question: "How should I verify the result?", answer: "Review the output file, units, duration and dimensions, then open or play it in the target application. Do not rely only on a successful progress indicator." },
    { question: "What can affect " + tool.name + "?", answer: "Input format, file size, browser codec/API support, device resources, configured media-service availability and the options available in the current tool UI can all affect the result." },
  ];
}

export function videoToolSeoTitle(tool: ToolMeta): string {
  return tool.name + " Online | enV";
}

export function videoToolSeoDescription(tool: ToolMeta): string {
  return TOOL_SUMMARIES[tool.id] ?? tool.description;
}

export function assertVideoDiscoveryCoverage(videoTools: readonly ToolMeta[]): void {
  const ids = new Set(videoTools.map((tool) => tool.id));
  const duplicateIds = videoTools.filter((tool, index) => videoTools.findIndex((candidate) => candidate.id === tool.id) !== index);
  if (duplicateIds.length) throw new Error("Video discovery has duplicate registry IDs: " + duplicateIds.map((tool) => tool.id).join(", "));
  for (const id of [...VIDEO_TIER_A_IDS, ...VIDEO_TIER_B_IDS]) {
    if (!ids.has(id)) throw new Error("Video discovery is missing indexed Tier " + (TIER_A.has(id) ? "A" : "B") + " record: " + id);
  }
  if (videoTools.length !== 138) throw new Error("Video discovery expected 138 runtime records, found " + videoTools.length + ".");
  if (TIER_A.size !== 18 || TIER_B.size !== 28 || TIER_A.size + TIER_B.size !== 46) {
    throw new Error("Video discovery tier matrix must contain exactly 18 Tier A and 28 Tier B records.");
  }
  const unclassified = videoTools.filter((tool) => !TIER_A.has(tool.id) && !TIER_B.has(tool.id) && videoDiscoveryPolicy(tool.id).tier !== "C");
  if (unclassified.length) throw new Error("Video discovery has unclassified records: " + unclassified.map((tool) => tool.id).join(", "));
  const clusters = videoToolClusters(videoTools);
  const clusterCounts = clusters.map((cluster) => cluster.tools.length);
  if (clusters.length !== 9 || clusterCounts.join(",") !== "6,5,10,5,12,11,7,8,74") {
    throw new Error("Video discovery clusters must reconcile to the nine PDF intent clusters (6,5,10,5,12,11,7,8,74). Found " + clusterCounts.join(",") + ".");
  }
  if (videoTools.filter((tool) => videoDiscoveryPolicy(tool.id).indexable).length !== 46) {
    throw new Error("Video discovery must expose exactly 46 indexed tool pages.");
  }
}
