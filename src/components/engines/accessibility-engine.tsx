// @ts-nocheck
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CopyButton } from "@/components/tools/copy-button";
import { ResultPanel } from "@/components/engines/result-panel";
import { useToolExecutionTelemetry } from "@/components/tools/tool-execution-context";
import { Select } from "@/components/ui/select";
import {
  type ContrastTarget,
  contrastRatio,
  evaluateContrast,
  formatColorSummary,
  getContrastTargets,
  parseCssColor,
  suggestContrastCorrections,
  targetLabel,
  toHex,
  type RgbaColor,
  resolveRenderedPair,
} from "@/lib/engines/accessibility-color";

import { type Action, type ColorStudioMode, type Kind, parseToolId } from "./accessibility-engine-utils";
import { auditAccessibilityMarkup, formatAccessibilityAuditCsv, formatAccessibilityAuditJson, scanMarkupWithAxe } from "@/lib/engines/accessibility-audit";
import { accessibilityKindFromToolId, accessibilityModesForKind, accessibilityStudioForKind } from "@/lib/accessibility-studios";
import { apcaContrast } from "@/lib/engines/accessibility-apca";
import { calculateReadabilityMetrics, convertCssFontSize } from "@/lib/engines/accessibility-text";

function StudioModeTabs<T extends string>({ modes, value, onChange, label }: { modes: Array<{ id: T; label: string }>; value: T; onChange: (value: T) => void; label: string }) {
  return (
    <div className="space-y-1">
      <div
        role="group"
        aria-label={label}
        className="flex gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden snap-x snap-mandatory"
      >
        {modes.map((mode) => (
          <button
            key={mode.id}
            type="button"
            aria-pressed={value === mode.id}
            onClick={() => onChange(mode.id)}
            className={`min-h-11 min-w-[5.5rem] shrink-0 snap-start rounded-lg border px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
              value === mode.id
                ? "border-accent bg-accent text-white shadow-sm"
                : "border-border bg-surface hover:bg-surface-2"
            }`}
          >
            {mode.label}
          </button>
        ))}
      </div>
      <p className="text-[11px] text-muted sm:hidden">Swipe modes sideways if needed · active mode is highlighted</p>
    </div>
  );
}

function ColorTokenExport({ foreground, background }: { foreground: string; background: string }) {
  const css = `/* enV Color Contrast Studio · local export
   Re-check every real text size, state, and surface after applying. */
:root {
  --color-text-primary: ${foreground};
  --color-surface-primary: ${background};
  --color-text-on-surface: ${foreground};
  --color-surface: ${background};
}

/* Example usage
.text-primary { color: var(--color-text-primary); }
.bg-surface { background-color: var(--color-surface-primary); }
*/`;
  const tailwind = `// tailwind.config.js · tokens from enV Color Contrast Studio
module.exports = {
  theme: {
    extend: {
      colors: {
        accessible: {
          text: '${foreground}',
          surface: '${background}',
        },
      },
    },
  },
};`;
  const json = JSON.stringify(
    {
      source: "enV Color Contrast Studio",
      localOnly: true,
      tokens: {
        textPrimary: foreground,
        surfacePrimary: background,
      },
      note: "Re-verify contrast in product context before shipping.",
    },
    null,
    2,
  );
  return (
    <section className="space-y-4" aria-labelledby="color-export-title">
      <div>
        <h2 id="color-export-title" className="text-base font-semibold">Copy-ready color tokens</h2>
        <p className="text-sm text-muted">
          Design-system friendly exports generated in this browser from the supplied color values. Re-check every real text size, state, and surface after applying.
        </p>
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-medium">CSS custom properties</h3>
          <CopyButton text={css} />
        </div>
        <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg bg-ink p-4 font-mono text-sm text-bg">{css}</pre>
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-medium">Tailwind extension</h3>
          <CopyButton text={tailwind} />
        </div>
        <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg bg-ink p-4 font-mono text-sm text-bg">{tailwind}</pre>
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-medium">JSON tokens</h3>
          <CopyButton text={json} />
        </div>
        <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg bg-ink p-4 font-mono text-sm text-bg">{json}</pre>
      </div>
    </section>
  );
}
const COLORS = ["#000000", "#111827", "#1f2937", "#374151", "#1d4ed8", "#047857", "#b91c1c", "#7c3aed", "#92400e", "#ffffff", "#f8fafc", "#e5e7eb", "#dbeafe", "#fef3c7"];
function downloadText(text: string, filename: string, mimeType = "text/plain;charset=utf-8") {
  const blob = new Blob([text], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function clamp(n: number, min = 0, max = 255) { return Math.min(max, Math.max(min, n)); }
function hexRgb(hex: string) {
  const clean = hex.trim().replace(/^#/, "");
  if (!/^[0-9a-f]{6}$/i.test(clean)) return null;
  return [parseInt(clean.slice(0, 2), 16), parseInt(clean.slice(2, 4), 16), parseInt(clean.slice(4, 6), 16)] as [number, number, number];
}
function rgbHex(rgb: [number, number, number]) { return `#${rgb.map((v) => clamp(Math.round(v)).toString(16).padStart(2, "0")).join("")}`; }
function linear(v: number) { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }
function luminance(hex: string) {
  const rgb = hexRgb(hex); if (!rgb) return null;
  const [r, g, b] = rgb.map(linear); return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string) {
  const la = luminance(a), lb = luminance(b); if (la === null || lb === null) return null;
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
function contrastText(ratio: number | null) {
  if (ratio === null) return "Invalid color. Use six-digit hexadecimal values such as #112233.";
  return `Contrast ratio: ${ratio.toFixed(2)}:1\nWCAG AA normal text (4.5:1): ${ratio >= 4.5 ? "PASS" : "FAIL"}\nWCAG AA large text (3:1): ${ratio >= 3 ? "PASS" : "FAIL"}\nWCAG AAA normal text (7:1): ${ratio >= 7 ? "PASS" : "FAIL"}`;
}
function plainLanguageDraft(text: string) {
  const changes: Array<[RegExp, string]> = [
    [/\bat this point in time\b/gi, "now"], [/\bin order to\b/gi, "to"], [/\bin the event that\b/gi, "if"], [/\bis able to\b/gi, "can"],
    [/\bmake a decision\b/gi, "decide"], [/\bapproximately\b/gi, "about"], [/\butilize\b/gi, "use"], [/\bassistance\b/gi, "help"],
    [/\bcommence\b/gi, "start"], [/\bdemonstrate\b/gi, "show"], [/\bpurchase\b/gi, "buy"], [/\bprior to\b/gi, "before"],
    [/\bsubsequently\b/gi, "then"], [/\bdetermine\b/gi, "decide"], [/\brequirement\b/gi, "need"], [/\bsufficient\b/gi, "enough"],
    [/\bnumerous\b/gi, "many"], [/\bobtain\b/gi, "get"], [/\bregarding\b/gi, "about"], [/\badditional\b/gi, "more"],
  ];
  let draft = text;
  for (const [pattern, replacement] of changes) draft = draft.replace(pattern, (match) => /^[A-Z]/.test(match) ? replacement[0].toUpperCase() + replacement.slice(1) : replacement);
  return draft;
}
function titleCase(value: string) { return value.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()); }
function parsePx(value: string, rootFontSize = 16) {
  const n = Number.parseFloat(value); if (!Number.isFinite(n)) return null;
  if (/rem$/i.test(value)) return n * rootFontSize;
  return /px$/i.test(value) || /^\d+(?:\.\d+)?$/.test(value.trim()) ? n : null;
}
function simulateColor(hex: string, type: "protanopia" | "deuteranopia" | "tritanopia" | "achromatopsia") {
  const rgb = hexRgb(hex); if (!rgb) return null;
  const [r, g, b] = rgb;
  if (type === "achromatopsia") return rgbHex([0.2126 * r + 0.7152 * g + 0.0722 * b, 0.2126 * r + 0.7152 * g + 0.0722 * b, 0.2126 * r + 0.7152 * g + 0.0722 * b]);
  const matrices = {
    protanopia: [[0.567, 0.433, 0], [0.558, 0.442, 0], [0, 0.242, 0.758]],
    deuteranopia: [[0.625, 0.375, 0], [0.7, 0.3, 0], [0, 0.3, 0.7]],
    tritanopia: [[0.95, 0.05, 0], [0, 0.433, 0.567], [0, 0.475, 0.525]],
  } as const;
  const m = matrices[type];
  return rgbHex([m[0][0] * r + m[0][1] * g + m[0][2] * b, m[1][0] * r + m[1][1] * g + m[1][2] * b, m[2][0] * r + m[2][1] * g + m[2][2] * b]);
}
function analyzeHtml(html: string, kind: Kind) {
  if (!html.trim()) return "Paste HTML/CSS in the field above to run the local check.";
  return auditAccessibilityMarkup(`${kind}-checker`, html).report;
}

function buildOutput(kind: Kind, action: Action, values: { fg: string; bg: string; text: string; size: string; lineHeight: string; html: string; role: string; focusWidth?: string; focusOffset?: string; applySpacingOverrides?: boolean; operation?: string; rootFontSize?: string }) {
  const { fg, bg, text, size, lineHeight, html, role, focusWidth = "3", focusOffset = "3", applySpacingOverrides = false, operation = "plain-language", rootFontSize = "16px" } = values;
  if (action === "helper" && kind === "text-readability" && operation === "font-size") {
    return `TEXT SIZE / RESIZE COACH\n\nUse scalable CSS units and a fluid type scale where useful. Verify text remains readable at 200% resize and the page reflows at 400% zoom without clipped content, lost controls, or unnecessary horizontal scrolling. A font-size value alone is not a WCAG pass/fail result.`;
  }
  if (action === "helper" && kind === "text-readability" && operation === "line-height") {
    return `LINE-HEIGHT / TEXT-SPACING COACH\n\nPrefer a unitless line-height multiplier so text can scale with its font size. Check paragraph spacing and allow user overrides of 1.5 line height, 2em paragraph spacing, 0.12em letter spacing, and 0.16em word spacing. Confirm content remains visible and functional in the real layout.`;
  }
  if (action === "helper") {
    const guidance: Partial<Record<Kind, string>> = {
      "alt-text": "WRITING COACH · Describe the image's purpose in context. Keep essential meaning, omit decorative details, and use alt=\"\" only for decorative images.",
      aria: "ARIA MISTAKE FIXER · Prefer native HTML. Give controls a name, keep referenced IDs unique, expose accurate state, and avoid redundant roles.",
      form: "FORM FIXER · Pair each field with a visible label, associate errors with their field, explain corrections, and preserve keyboard focus.",
      "keyboard-navigation": "KEYBOARD FIXER · Use native controls, natural order, visible focus, and avoid positive tabindex and keyboard traps.",
      "focus-state": "FOCUS FIXER · Keep a high-contrast, unclipped keyboard focus indicator; check sticky content and Windows High Contrast Mode.",
      motion: "MOTION FIXER · Respect reduced-motion preferences, remove non-essential movement, and preserve essential feedback.",
      contrast: "GUIDED COLOR FIXER · Change one color at a time, retain intended hue where possible, and recheck in the actual text/UI context.",
      "accessible-color": "GUIDED COLOR FIXER · Change one color at a time, retain intended hue where possible, and recheck in the actual text/UI context.",
      "font-size": "TYPE FIXER · Prefer scalable units; verify 200% text resize, 400% zoom/reflow, and text-spacing overrides without clipping.",
      "line-height": "TYPE FIXER · Prefer scalable units; verify 200% text resize, 400% zoom/reflow, and text-spacing overrides without clipping.",
      "text-readability": "READABILITY COACH · Split long sentences, explain specialist terms, use descriptive headings, and test with intended readers.",
      "color-blindness": "COLOR-SAFETY HELPER · Never communicate status by color alone; pair colors with text, icons, or patterns and inspect the simulated alternatives.",
    };
    if (kind === "alt-text") {
      const description = text.trim();
      if (!description) return "WRITING COACH\nDescribe the image and its purpose in the surrounding content. The description stays in this browser.\n\nExample: ‘A volunteer uses a laptop to register visitors at a community event.’";
      const phrase = description.replace(/[.!?]+$/g, "").trim();
      const options = [`${phrase}.`, `${phrase}; it helps the reader understand the page content.`, `${phrase}. The image is included to show relevant context for this section.`];
      return `ALT-TEXT WRITING COACH · Drafts, not automatic truth\n\n${options.map((value, i) => `${["Short", "Medium", "Detailed"][i]} (${value.length} characters)\n${value}`).join("\n\n")}\n\nChoose the shortest version that conveys the image's purpose. If nearby text already says this, use alt=\"\" only when the image is decorative. Verify against the actual image.`;
    }
    if (kind === "text-readability" && text.trim()) return `READABILITY COACH · Heuristic draft for review\n\nOriginal:\n${text}\n\nSimpler wording draft:\n${plainLanguageDraft(text)}\n\nThis local word-substitution pass cannot verify meaning or tone. Review every change with intended readers.\n\n${buildOutput(kind, "checker", values)}`;
    const example = kind === "aria" ? `\n\nWRONG\n<div role="button" onclick="save()">Save</div>\nRIGHT\n<button type="button">Save</button>\n\nUse native semantics first; ARIA cannot add keyboard behavior by itself.` : "";
    return `${guidance[kind] ?? "ACCESSIBILITY FIXER · Apply one change at a time and verify with keyboard and assistive technology."}${example}\n\n${buildOutput(kind, "checker", values)}`;
  }
  if (action === "preview") {
    if (kind === "alt-text") {
      const announcements = [...html.matchAll(/<img\b[^>]*>/gi)].map(([tag]) => {
        const alt = tag.match(/\balt\s*=\s*["']([^"']*)["']/i)?.[1];
        return alt === undefined ? "Image (missing alternative)" : alt ? `Image: ${alt}` : "Decorative image (not announced)";
      });
      return `SCREEN-READER ANNOUNCEMENT PREVIEW\n${announcements.join("\n") || "Paste image markup to preview announcements."}\n\nIllustrative text only; real announcements vary by screen reader and context.`;
    }
    if (kind === "aria") return `ACCESSIBILITY TREE PREVIEW\n${analyzeHtml(html, kind)}\n\nInspect the actual browser accessibility tree and test with a screen reader; static markup cannot resolve every computed name or state.`;
    if (kind === "font-size") return `TEXT PREVIEW · 200% RESIZE\nInput size: ${size}\nCompare wrapping, clipping, and overlap at 200% and 400% zoom.`;
    if (kind === "line-height") return `TEXT SPACING PREVIEW\nFont size: ${size} · line-height: ${lineHeight}\nAlso test WCAG text-spacing overrides: 1.5× line height, 2× paragraph spacing, 0.12× letter spacing, and 0.16× word spacing.`;
    if (kind === "text-readability" && operation === "font-size") return `TEXT SIZE PREVIEW\nInput size: ${size}\nAdjust the preview control below, then inspect wrapping and clipping. Test 200% text resize and 400% page zoom in the complete interface.\n\n${buildOutput(kind, "checker", values)}`;
    if (kind === "text-readability" && operation === "line-height") return `LINE-HEIGHT / SPACING PREVIEW\nFont size: ${size} · line height: ${lineHeight}\nEnable the SC 1.4.12 sample override below to test line height, paragraph spacing, letter spacing and word spacing together.\n\n${buildOutput(kind, "checker", values)}`;
    if (kind === "text-readability") return `READABILITY REVIEW\n${buildOutput(kind, "checker", values)}\n\nThe preview shows sample text; a score does not measure comprehension.`;
    if (["contrast", "accessible-color", "color-blindness"].includes(kind)) return `SIDE-BY-SIDE PREVIEW\nOriginal: ${fg} on ${bg}\n\n${buildOutput(kind, "checker", values)}`;
    return `INTERACTIVE PREVIEW\n${analyzeHtml(html, kind)}\n\nStatic preview only; verify with real keyboard and assistive technology.`;
  }
  if (action === "simulator") {
    if (kind === "alt-text") {
      const tags = [...html.matchAll(/<img\b[^>]*>/gi)].map(([tag], i) => {
        const alt = tag.match(/\balt\s*=\s*["']([^"']*)["']/i)?.[1];
        if (alt === undefined) return `${i + 1}. SERIOUS · Missing alt\n   ${tag}\n   Fix: add concise contextual alt text, or alt="" if decorative.`;
        if (/\.(png|jpe?g|gif|webp|svg)$/i.test(alt)) return `${i + 1}. MODERATE · Filename used as alt\n   ${tag}\n   Fix: describe purpose, not the file name.`;
        return `${i + 1}. ${alt ? "REVIEW · Alt present" : "CHECK · Empty alt (decorative)"}\n   ${tag}`;
      });
      return `BULK ALT-TEXT TRIAGE · Local HTML scan\nImages found: ${tags.length}\n\n${tags.join("\n\n") || "Paste 1–50 image tags to scan. This checker evaluates markup patterns, not image pixels or meaning."}\n\nReview every proposed fix in context; valid alt text depends on the image and nearby content.`;
    }
    if (kind === "color-blindness") return `COLOR-VISION SIMULATION (approximate)\n${buildOutput(kind, "checker", values)}\n\nIllustrative only, not clinical or a substitute for user testing.`;
    if (["keyboard-navigation", "focus-state", "aria", "form"].includes(kind)) return `KEYBOARD + ASSISTIVE-TECHNOLOGY WALKTHROUGH\n1. Tab forward and Shift+Tab backward through controls.\n2. Confirm visible focus and logical order.\n3. Activate with Enter/Space; dismiss with Escape where appropriate.\n4. Check names, roles, values, and errors with a screen reader.\n\n${buildOutput(kind, "checker", values)}`;
    if (kind === "text-readability" && operation === "font-size") {
      const rootPx = parsePx(rootFontSize) ?? 16;
      const atDefaultRoot = convertCssFontSize(size, 16);
      const atCurrentRoot = convertCssFontSize(size, rootPx);
      const pxAtDefaultRoot = atDefaultRoot?.pixels ?? null;
      const pxAtCurrentRoot = atCurrentRoot?.pixels ?? null;
      const remEquivalent = atCurrentRoot === null ? "not available" : atCurrentRoot.rem.toFixed(4) + "rem";
      return `PX VS REM + TEXT RESIZE WALKTHROUGH\nInput: ${size || "(empty)"}\nRoot font size: ${rootPx.toFixed(2)}px\nPixel equivalent at 16px root: ${pxAtDefaultRoot === null ? "invalid" : pxAtDefaultRoot.toFixed(2) + "px"}\nPixel equivalent at the entered root size: ${pxAtCurrentRoot === null ? "invalid" : pxAtCurrentRoot.toFixed(2) + "px"}\nREM equivalent at current root: ${remEquivalent}\n\nA px value stays fixed when the root size changes; a rem value scales with the root. Change the root-size input and compare. Then test 200% text resizing and 400% reflow in the actual page. The interactive sample below is not a full-page test.`;
    }
    if (kind === "text-readability" && operation === "line-height") return `TEXT SPACING OVERRIDE WALKTHROUGH\n1. Enable the sample spacing override below.\n2. Check 1.5 line height, 2em paragraph spacing, 0.12em letter spacing, and 0.16em word spacing.\n3. Inspect clipping, overlap, focus order and controls.\n4. Apply the same overrides to the real page and verify content remains available.\n\nThe local sample is not a full-page conformance test.`;
    if (kind === "text-readability") return `READABILITY ESTIMATE WALKTHROUGH\nReview word, sentence, syllable and complex-word estimates alongside the formulas. Compare copy versions, then ask intended readers whether the meaning is clear. Scores do not measure comprehension or WCAG conformance.\n\n${buildOutput(kind, "checker", values)}`;
    if (["font-size", "line-height"].includes(kind)) return `ZOOM SIMULATION CHECKLIST\nAt 200% text resize and 400% viewport zoom, inspect clipping, overlap, horizontal scrolling, and control reachability.\n\n${buildOutput(kind, "preview", values)}`;
    if (kind === "motion") return `REDUCED-MOTION SIMULATION\nEnable the operating-system reduced-motion setting. Confirm non-essential movement stops while essential feedback and meaning remain.\n\n${analyzeHtml(html, kind)}`;
    return `SIMULATION GUIDE\nStatic output cannot reproduce an individual user's assistive technology. Test with real devices and users.\n\n${buildOutput(kind, "checker", values)}`;
  }
  if (kind === "contrast" || kind === "accessible-color") {
    const ratio = contrast(fg, bg);
    if (action === "generator") {
      const base = hexRgb(bg);
      const candidates = COLORS.map((c) => ({ c, ratio: contrast(c, bg) ?? 0 })).filter((x) => x.ratio >= 4.5).sort((a, b) => b.ratio - a.ratio);
      return `ACCESSIBLE PALETTE · WCAG 2.2 AA text pairs\nBase/background: ${bg}\n${base ? candidates.length ? candidates.map((x, i) => `Pair ${i + 1}: ${x.c} on ${bg} · ${x.ratio.toFixed(2)}:1 · ${x.ratio >= 7 ? "AA + AAA normal text" : "AA normal text"}`).join("\n") : "No passing pair in this starter palette. Try a darker or lighter base." : "Enter a valid #RRGGBB base color."}\n\nOnly passing values are listed. This starter palette is not an APCA evaluation; check actual type size, context, and use of color before shipping.`;
    }
    return `${titleCase(kind)} ${action.toUpperCase()}\n\nForeground: ${fg}\nBackground: ${bg}\n\n${contrastText(ratio)}\n\nTip: check the actual text size and UI context before shipping.`;
  }
  if (kind === "color-blindness") {
    if (!hexRgb(fg)) return "Enter a valid six-digit hexadecimal color such as #3366cc.";
    return `COLOR-BLINDNESS SIMULATION\nOriginal: ${fg}\nProtanopia approximation: ${simulateColor(fg, "protanopia") ?? "invalid"}\nDeuteranopia approximation: ${simulateColor(fg, "deuteranopia") ?? "invalid"}\nTritanopia approximation: ${simulateColor(fg, "tritanopia") ?? "invalid"}\n\nThese are mathematical simulations, not a medical diagnosis.`;
  }
  if (kind === "font-size") {
    const px = parsePx(size);
    if (action === "generator") return `FLUID TYPE SCALE · CSS\n:root {\n  --type-body: clamp(1rem, 0.95rem + 0.25vw, 1.125rem);\n  --type-lead: clamp(1.125rem, 1rem + 0.6vw, 1.375rem);\n  --type-heading: clamp(1.75rem, 1.35rem + 1.8vw, 2.5rem);\n}\n\nStart with body 1rem and scale headings proportionally. Test 200% text resize, 400% zoom, and narrow screens; no font size alone guarantees conformance.`;
    return `FONT SIZE CHECK\n\nInput: ${size || "(empty)"}\nEquivalent: ${px === null ? "invalid / unsupported unit" : `${px.toFixed(2)}px`}\n\n${px !== null && px >= 16 ? "The size is at least 16px; verify readability at zoom and on the target device." : "Consider increasing small body text and test at 200% zoom."}`;
  }
  if (kind === "line-height") {
    const lh = Number.parseFloat(lineHeight), px = parsePx(size);
    const ratio = /px$/i.test(lineHeight.trim()) ? (Number.isFinite(lh) && px ? lh / px : Number.NaN) : lh;
    if (action === "generator") return `LINE-HEIGHT SCALE · CSS\n:root {\n  --leading-tight: 1.2;\n  --leading-heading: 1.3;\n  --leading-body: 1.5;\n  --leading-relaxed: 1.75;\n}\n\nbody { line-height: var(--leading-body); }\n\nThese are starting values. Verify user text-spacing overrides and no content is clipped.`;
    return `LINE HEIGHT ${action.toUpperCase()}\n\nFont size: ${size || "16px"}\nLine height: ${lineHeight || "1.5"}\nRatio: ${Number.isFinite(ratio) ? ratio.toFixed(2) : "invalid"}\n\n${Number.isFinite(ratio) && ratio >= 1.5 ? "At or above 1.5× font size; verify the final layout." : "For paragraphs, consider around 1.5× font size or greater."}`;
  }
  if (kind === "text-readability" && operation === "font-size") {
    const rootPx = parsePx(rootFontSize) ?? 16;
    const converted = convertCssFontSize(size, rootPx);
    return `FONT SIZE CONVERSION\n\nInput: ${size || "(empty)"}\nRoot font size: ${rootPx.toFixed(2)}px\nPixel equivalent: ${converted === null ? "invalid / unsupported unit" : converted.pixels.toFixed(2) + "px"}\nREM equivalent: ${converted === null ? "not available" : converted.rem.toFixed(4) + "rem"}\n\nConversion uses the supplied root size. This is a unit converter, not a WCAG pass/fail result. Verify 200% text resize and 400% reflow in your actual page.`;
  }
  if (kind === "text-readability" && operation === "line-height") {
    const rootPx = parsePx(rootFontSize) ?? 16;
    const px = parsePx(size, rootPx);
    const pixelLineHeight = /^\s*\d+(?:\.\d+)?px\s*$/i.test(lineHeight);
    const numericLineHeight = Number.parseFloat(lineHeight);
    const ratio = pixelLineHeight ? (px && px > 0 ? numericLineHeight / px : Number.NaN) : /^\s*\d+(?:\.\d+)?\s*$/.test(lineHeight) ? numericLineHeight : Number.NaN;
    return `LINE HEIGHT CHECK\n\nFont size: ${size || "(empty)"}\nLine height: ${lineHeight || "(empty)"}\nRatio: ${Number.isFinite(ratio) ? ratio.toFixed(2) + "× font size" : "invalid"}\n\nThe supplied ratio is not a WCAG pass/fail threshold. Also test the full SC 1.4.12 text-spacing override in the layout.`;
  }
  if (kind === "text-readability") {
    const r = calculateReadabilityMetrics(text);
    const rootPx = parsePx(rootFontSize) ?? 16;
    const fontPx = parsePx(size, rootPx);
    const unitlessLineHeight = /^\s*\d+(?:\.\d+)?\s*$/.test(lineHeight);
    const pixelLineHeight = /^\s*\d+(?:\.\d+)?px\s*$/i.test(lineHeight);
    const lineHeightPx = pixelLineHeight ? parsePx(lineHeight, rootPx) : null;
    const lineHeightRatio = unitlessLineHeight
      ? Number.parseFloat(lineHeight)
      : pixelLineHeight && fontPx !== null && fontPx > 0 && lineHeightPx !== null
        ? lineHeightPx / fontPx
        : Number.NaN;
    const presentation = [
      "PRESENTATION INPUTS",
      `Font size: ${size || "(empty)"}${fontPx === null ? " (use px or rem)" : ` · ${fontPx.toFixed(2)}px equivalent`}`,
      `Line height: ${lineHeight || "(empty)"}`,
      `Line-height ratio: ${Number.isFinite(lineHeightRatio) ? lineHeightRatio.toFixed(2) + "× font size" : "not evaluated (use a unitless multiplier or px value with a valid font size)"}`,
      `WCAG 2.2 SC 1.4.12 sample override: ${applySpacingOverrides ? "enabled (1.5 line height, 2em paragraph spacing, 0.12em letter spacing, 0.16em word spacing)" : "not enabled"}`,
      "These supplied values and preview settings are not a conformance verdict. Test 200% text resize, 400% viewport zoom/reflow, and text-spacing overrides in the complete page without loss of content or functionality.",
    ].join("\n");
    if (action === "generator") {
      if (operation === "font-size") return `FLUID TYPE SCALE · CSS\n:root {\n  --type-body: clamp(1rem, 0.95rem + 0.25vw, 1.125rem);\n  --type-lead: clamp(1.125rem, 1rem + 0.6vw, 1.375rem);\n  --type-heading: clamp(1.75rem, 1.35rem + 1.8vw, 2.5rem);\n}\n\nStart with body 1rem and scale headings proportionally. Test 200% text resize, 400% zoom/reflow, and narrow screens. These CSS values are a starting point, not a conformance verdict.`;
      if (operation === "line-height") return `LINE-HEIGHT SCALE · CSS\n:root {\n  --leading-tight: 1.2;\n  --leading-heading: 1.3;\n  --leading-body: 1.5;\n  --leading-relaxed: 1.75;\n}\n\nbody { line-height: var(--leading-body); }\n\nThese unitless ratios are starting values. Verify WCAG 2.2 text-spacing overrides and confirm no content is clipped in the real layout.`;
      return text.trim() ? `PLAIN-LANGUAGE DRAFT · Heuristic, not an automatic rewrite\n\nOriginal:\n${text}\n\nSuggested wording:\n${plainLanguageDraft(text)}\n\nReview carefully: automated substitutions can change nuance or technical meaning. Test with intended readers.` : `READABILITY STARTER\n\nPaste English text above to create a reviewable plain-language draft. The local helper only simplifies a small set of common wordy phrases; it does not certify a reading level.\n\nPrefer short sentences, concrete words, descriptive headings, and one main idea per paragraph. Test with intended readers.`;
    }
    if (!r) return `TEXT PRESENTATION REVIEW\n\n${presentation}\n\nPaste English text to calculate Flesch Reading Ease, approximate Flesch-Kincaid grade, and an approximate Gunning Fog Index.`;
    return `TEXT READABILITY\n\nWords: ${r.words}\nSentences: ${r.sentences}\nSyllables: ${r.syllables}\nEstimated 3+ syllable words: ${r.complexWords}\nFlesch Reading Ease: ${r.ease.toFixed(1)}\nApprox. Flesch-Kincaid grade: ${r.grade.toFixed(1)}\nApprox. Gunning Fog Index: ${r.gunningFog.toFixed(1)}\n\n${presentation}\n\nThese English-language formulas are estimates. The Gunning Fog value uses a simple syllable heuristic, and none of the scores measures comprehension or WCAG conformance.`;
  }
  if (["alt-text", "aria", "form", "keyboard-navigation", "focus-state", "motion"].includes(kind)) {
    if (action === "generator") {
      if (kind === "alt-text") return "ALT TEXT TEMPLATE\n\nDescribe the meaningful subject or function of the image, not its visual file details.\n\nExample structure:\n[Subject] + [important context/action] + [relevant outcome].";
      if (kind === "aria") {
        const patterns: Record<string, string> = {
          button: `<button type="button">Save changes</button>`,
          dialog: `<button type="button" aria-haspopup="dialog" aria-controls="settings-dialog">Settings</button>\n<dialog id="settings-dialog" aria-labelledby="settings-title">\n  <h2 id="settings-title">Settings</h2>\n  <button type="button" aria-label="Close settings">Close</button>\n</dialog>`,
          tablist: `<div role="tablist" aria-label="Account sections">\n  <button role="tab" id="profile-tab" aria-selected="true" aria-controls="profile-panel" tabindex="0">Profile</button>\n</div>\n<section role="tabpanel" id="profile-panel" aria-labelledby="profile-tab">Profile settings</section>`,
          disclosure: `<button type="button" aria-expanded="false" aria-controls="details-panel">More details</button>\n<div id="details-panel" hidden>Additional details</div>`,
          checkbox: `<label><input type="checkbox" name="updates"> Email me updates</label>`,
          link: `<a href="/account/settings">Account settings</a>`,
        };
        return `ARIA PATTERN SNIPPET · ${role}\n\n${patterns[role] ?? patterns.button}\n\nPrefer native HTML. For custom interactive patterns, implement and test required keyboard behavior and state changes; this snippet is a starter, not a complete component.`;
      }
      if (kind === "form") return "ACCESSIBLE FORM CHECKLIST\n\n• Associate every control with a visible label.\n• Provide useful error text.\n• Preserve keyboard access.\n• Group related controls with fieldset/legend when appropriate.\n• Do not rely on color alone for required/error state.";
      if (kind === "keyboard-navigation") return "KEYBOARD NAVIGATION CHECKLIST\n\n• All interactive controls reachable with Tab/Shift+Tab.\n• Logical focus order.\n• Visible focus indicator.\n• Enter/Space behavior matches the control.\n• Escape closes dismissible overlays where appropriate.\n• No keyboard trap.";
      if (kind === "focus-state") {
        const w = Math.min(8, Math.max(2, Number(focusWidth) || 3));
        const o = Math.min(10, Math.max(1, Number(focusOffset) || 3));
        return `FOCUS-VISIBLE CSS · production-ready (local generator)
/* Prefer :focus-visible so mouse users are not forced to see the ring */
:focus-visible {
  outline: ${w}px solid ${fg};
  outline-offset: ${o}px;
}

/* Fallback for older browsers that only support :focus */
:focus:not(:focus-visible) {
  outline: none;
}

@media (prefers-color-scheme: dark) {
  :focus-visible {
    outline-color: ${bg};
  }
}

/* Windows High Contrast / forced-colors */
@media (forced-colors: active) {
  :focus-visible {
    outline: 3px solid Highlight;
    outline-offset: 3px;
  }
}

/* Optional: thicker ring for large hit targets */
.button-large:focus-visible,
[data-size="lg"]:focus-visible {
  outline-width: ${Math.min(8, w + 1)}px;
}

/* Verification checklist (do this in your product)
1. Tab through every interactive control
2. Confirm the ring is not clipped by overflow:hidden parents
3. Check contrast of the ring against adjacent surfaces
4. Test forced-colors / Windows High Contrast Mode
5. Confirm mouse click does not leave a persistent ring (focus-visible)
*/`;
      }
      return "REDUCED MOTION CHECKLIST\n\n• Respect prefers-reduced-motion.\n• Remove or reduce non-essential animation.\n• Avoid flashing content.\n• Preserve essential information when animation is disabled.";
    }
    return analyzeHtml(html, kind);
  }
  return "Accessibility utility ready.";
}


function pickerValue(color: RgbaColor | null): string {
  if (!color || color.a < 0.9995) return "#000000";
  return toHex(color).slice(0, 7);
}

function swatchStyle(color: RgbaColor): CSSProperties {
  return { backgroundColor: toHex(color) };
}

function correctionCard(
  label: string,
  before: RgbaColor,
  after: RgbaColor | null,
  background: RgbaColor,
  canvas: RgbaColor,
) {
  if (!after) return null;
  const beforeRatio = contrastRatio(before, background, canvas);
  const afterRatio = contrastRatio(
    label.startsWith("Foreground") ? after : before,
    label.startsWith("Foreground") ? background : after,
    canvas,
  );
  const summary = formatColorSummary(after);
  return { label, beforeRatio, afterRatio, summary };
}

function AccessibleColorChecker({ initialMode = "check" }: { initialMode?: ColorStudioMode }) {
  const [fgInput, setFgInput] = useState("#000000");
  const [bgInput, setBgInput] = useState("#ffffff");
  const [canvasInput, setCanvasInput] = useState("#ffffff");
  const [target, setTarget] = useState<ContrastTarget>("normal-aa");
  const [studioMode, setStudioMode] = useState<ColorStudioMode>(initialMode);
  const modes: Array<{ id: ColorStudioMode; label: string }> = [
    { id: "check", label: "Check" }, { id: "export", label: "Generate" },
    { id: "fix", label: "Coach / fix" }, { id: "preview", label: "Preview" }, { id: "vision", label: "Test" },
  ];

  const fg = useMemo(() => parseCssColor(fgInput), [fgInput]);
  const bg = useMemo(() => parseCssColor(bgInput), [bgInput]);
  const canvas = useMemo(() => parseCssColor(canvasInput), [canvasInput]);

  const allValid = Boolean(fg && bg && canvas);
  const evaluation = useMemo(
    () => (fg && bg && canvas ? evaluateContrast(fg, bg, target, canvas) : null),
    [bg, canvas, fg, target],
  );
  const targets = useMemo(() => getContrastTargets(), []);
  const suggestions = useMemo(
    () => (fg && bg && canvas ? suggestContrastCorrections(fg, bg, target, canvas) : null),
    [bg, canvas, fg, target],
  );

  const corrections = useMemo(() => {
    if (!fg || !bg || !canvas || !suggestions) return [];
    const items = [
      correctionCard("Foreground lightness", fg, suggestions.foreground, bg, canvas),
      correctionCard("Background lightness", bg, suggestions.background, fg, canvas),
      correctionCard("Foreground opacity", fg, suggestions.foregroundOpacity, bg, canvas),
      correctionCard("Background opacity", bg, suggestions.backgroundOpacity, fg, canvas),
    ];
    const seen = new Set<string>();
    return items.filter((item): item is NonNullable<typeof item> => {
      if (!item) return false;
      const key = `${item.summary.hex}:${item.summary.alpha}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 4);
  }, [bg, canvas, fg, suggestions]);

  const rendered = useMemo(() => {
    if (!fg || !bg || !canvas) return null;
    return resolveRenderedPair(fg, bg, canvas);
  }, [bg, canvas, fg]);
  const apcaScore = useMemo(() => fg && bg && canvas ? apcaContrast(fg, bg, canvas) : null, [fg, bg, canvas]);

  const report = useMemo(() => {
    if (!fg || !bg || !canvas || !evaluation || !rendered) {
      return `Accessible Color Checker\n\n${!fg ? `Foreground: invalid (${fgInput})` : ""}\n${!bg ? `Background: invalid (${bgInput})` : ""}\n${!canvas ? `Canvas/base: invalid (${canvasInput})` : ""}`.trim();
    }
    const checks = targets.map((item) => {
      const check = evaluateContrast(fg, bg, item.value, canvas);
      return `${item.label} — ${check.ratio.toFixed(2)}:1 — ${check.passes ? "PASS" : "FAIL"} — WCAG 2.2 ${check.criterion}`;
    }).join("\n");
    const correctionText = corrections.length
      ? corrections.map((item) => `${item.label}: ${item.summary.hex} (${item.afterRatio.toFixed(2)}:1)`).join("\n")
      : "No correction is required for the selected target, or no same-parameter correction was found.";
    return [
      "Accessible Color Checker",
      "",
      `Foreground: ${fgInput}`,
      `Background: ${bgInput}`,
      `Canvas/base: ${canvasInput}`,
      `Rendered foreground: ${formatColorSummary(rendered.foreground).hex}`,
      `Rendered background: ${formatColorSummary(rendered.background).hex}`,
      `Selected target: ${targetLabel(target)}`,
      `Selected ratio: ${evaluation.ratio.toFixed(2)}:1`,
      `Selected result: ${evaluation.passes ? "PASS" : "FAIL"}`,
      `WCAG 2.2 criterion: ${evaluation.criterion}`,
      `Supplementary APCA-W3 0.1.9 score: ${apcaScore === null ? "unavailable" : `${apcaScore.toFixed(1)} Lc${apcaScore < 0 ? " (light text on dark background)" : " (dark text on light background)"}`}`,
      "APCA is developmental guidance, not a WCAG 2.2 conformance criterion or pass/fail result.",
      "",
      "WCAG evaluations:",
      checks,
      "",
      "Suggested corrections:",
      correctionText,
      "",
      "Scope note: a two-color contrast calculation cannot determine WCAG 1.4.1 Use of Color or establish full-page WCAG conformance.",
    ].join("\n");
  }, [bgInput, canvasInput, corrections, evaluation, fgInput, fg, bg, canvas, rendered, target, targets, apcaScore]);

  if (!allValid) {
    return (
      <div className="accessibility-studio space-y-5">
        <StudioModeTabs modes={modes} value={studioMode} onChange={setStudioMode} label="Color Contrast Studio workflow" />
        <p className="text-sm text-muted">
          The color-pair calculation runs in this browser using the foreground, background, and canvas values you enter; it does not inspect a complete page. Enter HEX, RGB/RGBA, or HSL/HSLA. Alpha is composited before the ratio is calculated. The Studio also provides an APCA comparison, approximate color-vision previews, and suggested color corrections.
        </p>
        <ColorInput label="Foreground" value={fgInput} onChange={setFgInput} parsed={fg} />
        <ColorInput label="Background" value={bgInput} onChange={setBgInput} parsed={bg} />
        <ColorInput label="Canvas / underlying color" value={canvasInput} onChange={setCanvasInput} parsed={canvas} />
        <p className="rounded-lg bg-danger/10 px-4 py-3 text-sm text-danger">
          Correct the invalid color input before running the accessibility check.
        </p>
      </div>
    );
  }

  return (
    <div className="accessibility-studio space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-accent">Color Contrast Studio</p>
        <h2 className="mt-1 text-xl font-semibold">Check, improve, and preview a color system</h2>
      </div>
      <StudioModeTabs modes={modes} value={studioMode} onChange={setStudioMode} label="Color Contrast Studio workflow" />
      <p className="text-sm text-muted">
        The color-pair calculation uses the values entered in this browser. It evaluates the supplied pair, not a complete page or full WCAG conformance.
      </p>

      <div className="grid gap-4 lg:grid-cols-3">
        <ColorInput label="Foreground" value={fgInput} onChange={setFgInput} parsed={fg} />
        <ColorInput label="Background" value={bgInput} onChange={setBgInput} parsed={bg} />
        <ColorInput label="Canvas / underlying color" value={canvasInput} onChange={setCanvasInput} parsed={canvas} />
      </div>

      <div className="grid gap-4 sm:grid-cols-[1fr_1fr]">
        <label className="flex flex-col gap-1.5">
          <Label>Recommended correction target</Label>
          <Select value={target} onChange={(event) => setTarget(event.target.value as ContrastTarget)}>
            {targets.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label} · {item.threshold}:1
              </option>
            ))}
          </Select>
          <span className="text-xs text-muted">
            Large text is the WCAG large-scale category; 1.4.11 applies to qualifying UI components and graphics.
          </span>
        </label>
        <div className="rounded-xl border border-border bg-surface-2 p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted">Input formats</p>
          <p className="mt-1 font-mono text-xs leading-5">#RGB · #RGBA · #RRGGBB · #RRGGBBAA<br />rgb()/rgba() · hsl()/hsla()</p>
        </div>
      </div>

      {rendered ? (
        <div className="grid overflow-hidden rounded-2xl border border-border sm:grid-cols-2">
          <div className="min-h-40 p-6" style={swatchStyle(rendered.background)}>
            <div className="max-w-md rounded-xl bg-white/10 p-4" style={{ color: rendered.foreground }}>
              <p className="text-2xl font-semibold">Accessible color preview</p>
              <p className="mt-1 text-sm">The rendered pair used for the deterministic contrast calculation.</p>
              <span
                aria-hidden="true"
                className="mt-4 inline-flex min-h-11 items-center rounded-md border px-3 py-2 text-sm font-medium"
                style={{ borderColor: rendered.foreground, color: rendered.foreground }}
              >
                Sample action
              </span>
            </div>
          </div>
          <div className="flex flex-col justify-center gap-3 bg-surface p-6">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted">WCAG 2.2 · {evaluation?.criterion}</p>
                <p className="text-3xl font-semibold tabular-nums sm:text-4xl">{evaluation?.ratio.toFixed(2)}:1</p>
                <p className={evaluation?.passes ? "text-sm font-medium text-success" : "text-sm font-medium text-danger"}>
                  {evaluation?.passes ? "PASS" : "FAIL"} · needs {evaluation?.threshold.toFixed(1)}:1
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted">APCA-W3 0.1.9</p>
                <p className="text-3xl font-semibold tabular-nums sm:text-4xl">{apcaScore === null ? "—" : `${apcaScore.toFixed(1)}`}</p>
                <p className="text-sm text-muted">{apcaScore === null ? "Unavailable" : `Lc · ${apcaScore < 0 ? "light on dark" : "dark on light"}`}</p>
              </div>
            </div>
            <p className="text-xs text-muted">
              Rendered {formatColorSummary(rendered.foreground).hex} on {formatColorSummary(rendered.background).hex}. APCA is developmental perceptual guidance, not a WCAG pass/fail rule.
            </p>
          </div>
        </div>
      ) : null}

      <p className="text-xs text-muted">APCA-W3 is licensed here for web-content accessibility review only; it is not used in the iOS or Android apps. This developmental score is not a WCAG 2.2 criterion. Read the <a className="underline underline-offset-2" href="/licenses/APCA-W3-LICENSE.md" target="_blank" rel="noreferrer">complete license included with this app</a> and the <a className="underline underline-offset-2" href="https://github.com/Myndex/apca-w3/blob/master/LICENSE.md" target="_blank" rel="noreferrer">upstream terms</a>. No APCA logo is used.</p>
      <section aria-labelledby="wcag-evaluations">
        <div className="flex items-center justify-between gap-3">
          <h2 id="wcag-evaluations" className="text-base font-semibold">WCAG 2.2 evaluations</h2>
          <span className="text-xs text-muted">Ratio is deterministic; applicability still depends on context.</span>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {targets.map((item) => {
            const check = evaluateContrast(fg!, bg!, item.value, canvas!);
            return (
              <div key={item.value} className="rounded-xl border border-border bg-surface-2 p-3">
                <p className="text-xs font-medium text-muted">{item.label}</p>
                <p className="mt-1 text-lg font-semibold tabular-nums">{check.ratio.toFixed(2)}:1</p>
                <p className={check.passes ? "text-xs font-medium text-success" : "text-xs font-medium text-danger"}>
                  {check.passes ? "PASS" : "FAIL"} · {item.threshold}:1
                </p>
                <p className="mt-1 text-[12.2px] text-muted">WCAG 2.2 · {item.criterion}</p>
              </div>
            );
          })}
        </div>
      </section>

      {(studioMode === "fix" || (studioMode === "check" && evaluation && !evaluation.passes && corrections.length > 0)) ? <section aria-labelledby="corrections">
        <h2 id="corrections" className="text-base font-semibold">{studioMode === "check" ? "One-click fixes for the selected target" : "Suggested corrections"}</h2>
        <p className="mt-1 text-sm text-muted">
          The engine first searches HSL lightness while preserving hue/saturation, then checks whether increasing opacity can reach the selected threshold. Apply a suggestion to update the live preview instantly — nothing leaves this device.
        </p>
        {corrections.length === 0 ? (
          <div className="mt-3 rounded-xl border border-border bg-surface-2 p-4 text-sm">
            {evaluation?.passes ? "The selected target already passes, so no correction is necessary." : "No same-parameter correction was found for the selected target. Consider changing the hue/saturation or the base color."}
          </div>
        ) : (
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            {corrections.map((item) => (
              <div key={`${item.label}-${item.summary.hex}-${item.summary.alpha}`} className="rounded-xl border border-border bg-surface-2 p-4">
                <div className="flex items-center gap-3">
                  <span className="size-12 rounded-lg border border-black/10" style={swatchStyle(parseCssColor(item.summary.hex) ?? { r: 0, g: 0, b: 0, a: 1 })} />
                  <div>
                    <p className="text-sm font-medium">{item.label}</p>
                    <p className="font-mono text-xs text-muted">{item.summary.hex}</p>
                  </div>
                </div>
                <p className="mt-3 text-xs text-muted">
                  Before {item.beforeRatio.toFixed(2)}:1 → After <strong>{item.afterRatio.toFixed(2)}:1</strong>
                </p>
                <p className="mt-1 text-xs text-muted">{item.summary.rgb} · {item.summary.hsl} · alpha {item.summary.alpha}</p>
                <Button type="button" variant="outline" className="mt-3 min-h-11 w-full sm:w-auto" onClick={() => {
                  if (item.label.startsWith("Foreground")) setFgInput(item.summary.hex);
                  else setBgInput(item.summary.hex);
                  setStudioMode("check");
                }}>Apply this {item.label.startsWith("Foreground") ? "foreground" : "background"}</Button>
              </div>
            ))}
          </div>
        )}
      </section> : null}

      <section aria-labelledby="scope-notes" className="rounded-xl bg-surface-2 p-4">
        <h2 id="scope-notes" className="text-base font-semibold">What this check can and cannot establish</h2>
        <ul className="mt-2 space-y-1 text-sm text-muted">
          <li><strong className="text-fg">1.4.3 Contrast (Minimum):</strong> evaluates text and images of text at 4.5:1 normal and 3:1 large.</li>
          <li><strong className="text-fg">1.4.6 Contrast (Enhanced):</strong> evaluates 7:1 normal and 4.5:1 large.</li>
          <li><strong className="text-fg">1.4.11 Non-text Contrast:</strong> evaluates the 3:1 threshold for qualifying UI components and graphical objects.</li>
          <li><strong className="text-fg">Not evaluated from colors alone:</strong> WCAG 1.4.1 Use of Color, typography/context exceptions, focus-state context, and full-page conformance.</li>
        </ul>
      </section>

      {studioMode === "preview" ? <ColorContexts foreground={fgInput} background={bgInput} /> : null}
      {(studioMode === "vision" || studioMode === "check") ? <ColorVisionContexts foreground={fgInput} background={bgInput} compact={studioMode === "check"} /> : null}
      {studioMode === "vision" ? <ColorVisionPaletteGenerator /> : null}
      {studioMode === "fix" ? <ColorVisionSafetyGuide /> : null}
      {studioMode === "export" ? <><ColorTokenExport foreground={fgInput} background={bgInput} /><ColorVisionPaletteGenerator /></> : null}
      <ResultPanel
        items={[
          { label: "Selected target", value: targetLabel(target) },
          { label: "Contrast ratio", value: `${evaluation?.ratio.toFixed(2)}:1`, primary: true },
          { label: "Result", value: evaluation?.passes ? "PASS" : "FAIL" },
        ]}
        extraText={report}
        filename="env-accessible-color-checker.txt"
      />
    </div>
  );
}

function ColorInput({
  label,
  value,
  onChange,
  parsed,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  parsed: ReturnType<typeof parseCssColor>;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <Label>{label}</Label>
      <div className="flex gap-2">
        <Input
          type="color"
          value={pickerValue(parsed)}
          onChange={(event) => onChange(event.target.value)}
          className="h-11 w-14 shrink-0 p-1"
          aria-label={`${label} color picker`}
        />
        <Input
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="#000000 or rgb(0 0 0)"
          aria-label={`${label} value`}
          spellCheck={false}
        />
      </div>
      {parsed ? (
        <div className="rounded-lg bg-surface-2 px-3 py-2 text-xs text-muted">
          <span className="font-mono">{formatColorSummary(parsed).hex}</span>
          <span className="mx-2">·</span>
          <span>{formatColorSummary(parsed).rgb}</span>
          <span className="mx-2">·</span>
          <span>{formatColorSummary(parsed).hsl}</span>
        </div>
      ) : (
        <span className="text-xs text-danger">Unsupported color syntax. Use HEX, RGB/RGBA, or HSL/HSLA.</span>
      )}
    </label>
  );
}

function ColorContexts({ foreground, background }: { foreground: string; background: string }) {
  const surfaces = [
    ["Button", <button type="button" className="min-h-11 rounded-lg px-4 font-medium" style={{ backgroundColor: foreground, color: background }}>Continue</button>],
    ["Link", <a href="#color-preview" className="min-h-11 inline-flex items-center underline underline-offset-4" style={{ color: foreground }}>Read more</a>],
    ["Card", <article className="rounded-lg border p-3" style={{ backgroundColor: background, color: foreground }}><strong>Card heading</strong><p className="mt-1 text-sm">Supporting content preview.</p></article>],
    ["Input", <input aria-label="Example text field" className="min-h-11 w-full rounded-md border px-3" style={{ backgroundColor: background, color: foreground }} defaultValue="Example text" />],
    ["Dark surface", <div className="rounded-lg p-3" style={{ backgroundColor: "#111827", color: foreground }}>Dark mode sample</div>],
    ["Light surface", <div className="rounded-lg border p-3" style={{ backgroundColor: "#ffffff", color: foreground }}>Light mode sample</div>],
  ] as const;
  return <section id="color-preview" className="space-y-3" aria-labelledby="color-context-heading"><div><h2 id="color-context-heading" className="text-base font-semibold">Multi-surface preview</h2><p className="text-sm text-muted">Visual context is illustrative. Check actual text size, states, and the surfaces you ship.</p></div><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{surfaces.map(([label, preview]) => <div key={label} className="space-y-2 rounded-xl border border-border p-3"><p className="text-xs font-medium text-muted">{label}</p>{preview}</div>)}</div></section>;
}

function ColorVisionContexts({ foreground, background, compact = false }: { foreground: string; background: string; compact?: boolean }) {
  const modes = [
    ["Original", foreground, background],
    ["Protanopia", simulateColor(foreground, "protanopia"), simulateColor(background, "protanopia")],
    ["Deuteranopia", simulateColor(foreground, "deuteranopia"), simulateColor(background, "deuteranopia")],
    ["Tritanopia", simulateColor(foreground, "tritanopia"), simulateColor(background, "tritanopia")],
    ["Achromatopsia", simulateColor(foreground, "achromatopsia"), simulateColor(background, "achromatopsia")],
  ] as const;
  if (compact) {
    return (
      <section className="space-y-2" aria-labelledby="vision-preview-heading-compact">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="vision-preview-heading-compact" className="text-base font-semibold">Color-vision quick check</h2>
            <p className="text-sm text-muted">Illustrative approximations · never rely on color alone</p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {modes.map(([name, fg, bg]) => (
            <div key={name} className="rounded-lg border border-border p-2">
              <p className="mb-1 truncate text-[11px] font-medium text-muted">{name}</p>
              <div className="flex min-h-12 items-center justify-center rounded-md px-2 py-1 text-xs font-medium" style={{ backgroundColor: bg ?? "#ccc", color: fg ?? "#000" }}>
                Aa
              </div>
            </div>
          ))}
        </div>
      </section>
    );
  }
  return (
    <section className="space-y-3" aria-labelledby="vision-preview-heading">
      <div>
        <h2 id="vision-preview-heading" className="text-base font-semibold">Side-by-side color-vision preview</h2>
        <p className="text-sm text-muted">Color-vision matrix approximations are illustrative, not clinical. They help compare visual differences, but they do not determine whether information is clear. Never communicate meaning by color alone.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {modes.map(([name, fg, bg]) => (
          <div key={name} className="rounded-xl border border-border p-3">
            <p className="mb-2 text-xs font-medium text-muted">{name}</p>
            <div className="flex min-h-20 items-center justify-center gap-3 rounded-lg p-3" style={{ backgroundColor: bg ?? "#ccc", color: fg ?? "#000" }}>
              <span className="rounded border border-current px-3 py-2">Alert</span>
              <span className="rounded-full border border-current px-3 py-2">Ready</span>
            </div>
            <p className="mt-2 font-mono text-xs">{fg} / {bg}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

const COLOR_VISION_STARTER_PALETTE = [
  { name: "Orange", key: "orange", hex: "#E69F00", cue: "Circle", mark: "●" },
  { name: "Sky blue", key: "sky-blue", hex: "#56B4E9", cue: "Square", mark: "■" },
  { name: "Bluish green", key: "bluish-green", hex: "#009E73", cue: "Triangle", mark: "▲" },
  { name: "Yellow", key: "yellow", hex: "#F0E442", cue: "Diamond", mark: "◆" },
  { name: "Blue", key: "blue", hex: "#0072B2", cue: "Cross", mark: "✚" },
  { name: "Vermilion", key: "vermilion", hex: "#D55E00", cue: "Plus", mark: "＋" },
  { name: "Reddish purple", key: "reddish-purple", hex: "#CC79A7", cue: "X", mark: "×" },
  { name: "Black", key: "black", hex: "#000000", cue: "Hollow circle", mark: "○" },
] as const;

function ColorVisionPaletteGenerator() {
  const css = [
    ":root {",
    ...COLOR_VISION_STARTER_PALETTE.map((color) => `  --env-cvd-${color.key}: ${color.hex};`),
    "}",
    "",
  ].join("\n");
  const json = JSON.stringify(COLOR_VISION_STARTER_PALETTE.map(({ name, hex, cue, mark }) => ({ name, hex, cue, mark })), null, 2);
  const transformations = [
    { name: "Original", transform: (value: string) => value },
    { name: "Protanopia", transform: (value: string) => simulateColor(value, "protanopia") ?? value },
    { name: "Deuteranopia", transform: (value: string) => simulateColor(value, "deuteranopia") ?? value },
    { name: "Tritanopia", transform: (value: string) => simulateColor(value, "tritanopia") ?? value },
    { name: "Achromatopsia", transform: (value: string) => simulateColor(value, "achromatopsia") ?? value },
  ];
  return (
    <section className="space-y-3 rounded-xl border border-border p-4" aria-labelledby="cvd-palette-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="cvd-palette-heading" className="text-base font-semibold">Color-vision-aware starter palette</h2>
          <p className="mt-1 max-w-3xl text-sm text-muted">A labelled categorical starter set with a different shape cue for each category. Compare the approximate transformations below, then verify your actual chart, status and component context.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <CopyButton text={css} />
          <Button type="button" size="sm" variant="outline" className="min-h-11" onClick={() => downloadText(css, "env-cvd-starter-palette.css", "text/css;charset=utf-8")}>Download CSS</Button>
          <Button type="button" size="sm" variant="outline" className="min-h-11" onClick={() => downloadText(json, "env-cvd-starter-palette.json", "application/json;charset=utf-8")}>Download JSON</Button>
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {COLOR_VISION_STARTER_PALETTE.map((color) => (
          <div key={color.key} className="flex items-center gap-3 rounded-lg border border-border p-2">
            <span aria-hidden="true" className="size-10 shrink-0 rounded-md border border-black/15" style={{ backgroundColor: color.hex }} />
            <span className="min-w-0">
              <span className="block text-sm font-medium">{color.mark} {color.name}</span>
              <span className="block font-mono text-xs text-muted">{color.hex}</span>
              <span className="block text-xs text-muted">Cue: {color.cue}</span>
            </span>
          </div>
        ))}
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        {transformations.map((mode) => (
          <section key={mode.name} className="rounded-lg bg-surface-2 p-3" aria-label={mode.name + " palette preview"}>
            <h3 className="text-sm font-semibold">{mode.name}</h3>
            <ul className="mt-2 grid grid-cols-4 gap-2">
              {COLOR_VISION_STARTER_PALETTE.map((color) => (
                <li key={color.key} className="min-w-0">
                  <span aria-hidden="true" className="block h-7 rounded border border-black/15" style={{ backgroundColor: mode.transform(color.hex) }} />
                  <span className="mt-1 block truncate text-xs">{color.mark} {color.name}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <p className="text-xs leading-5 text-muted">These are approximate matrix previews, not clinical simulations or a universal guarantee that every pair will be distinguishable. Keep labels, markers, line styles or other non-color cues; check contrast separately and test with people who use the interface.</p>
    </section>
  );
}

function ColorVisionSafetyGuide() {
  return (
    <section className="rounded-xl border border-border p-4" aria-labelledby="color-safety-guidance">
      <h2 id="color-safety-guidance" className="text-base font-semibold">Make meaning clear without color alone</h2>
      <p className="mt-1 text-sm leading-6 text-muted">Pair status colors with visible text, icons, shapes or patterns. For charts, use direct labels or different line and marker styles; for form errors, add clear error text and field relationships. Recheck contrast for every foreground, background and state, and review the result in the color-vision previews.</p>
    </section>
  );
}

function FocusPlayground({ focusColor = "#005fcc", darkColor = "#ffd54f", ringWidth = 3, ringOffset = 3 }: { focusColor?: string; darkColor?: string; ringWidth?: number; ringOffset?: number }) {
  const [dark, setDark] = useState(false);
  const [forced, setForced] = useState(false);
  const background = forced ? "#000000" : dark ? "#111827" : undefined;
  const foreground = forced ? "#ffffff" : dark ? "#ffffff" : undefined;
  const activeRing = forced ? "Highlight" : dark ? darkColor : focusColor;
  const focusStyle = {
    "--preview-focus-color": activeRing,
    "--preview-focus-width": `${Math.min(8, Math.max(2, ringWidth))}px`,
    "--preview-focus-offset": `${Math.min(10, Math.max(1, ringOffset))}px`,
    background,
    color: foreground,
  } as CSSProperties;
  return (
    <section className="accessibility-focus-playground space-y-3 rounded-xl border border-border p-4" aria-labelledby="focus-playground-heading" style={focusStyle}>
      <div>
        <h2 id="focus-playground-heading" className="text-base font-semibold">Keyboard focus playground</h2>
        <p className="text-sm text-muted">Use Tab and Shift+Tab. Focus rings appear on keyboard focus only. Toggle dark / forced-colors to stress-test the ring.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="min-h-11" aria-pressed={dark} onClick={() => { setDark((v) => !v); setForced(false); }}>
          Preview {dark ? "light" : "dark"} surface
        </Button>
        <Button type="button" variant="outline" className="h-auto min-h-11 max-w-full whitespace-normal py-2 text-left sm:h-11 sm:whitespace-nowrap" aria-pressed={forced} onClick={() => { setForced((v) => !v); setDark(false); }}>
          Toggle forced-colors approximation
        </Button>
      </div>
      <style>{`
        .accessibility-focus-playground .focus-demo:focus-visible {
          outline: var(--preview-focus-width, 3px) solid var(--preview-focus-color, #005fcc);
          outline-offset: var(--preview-focus-offset, 3px);
        }
        .accessibility-focus-playground .focus-demo:focus:not(:focus-visible) { outline: none; }
      `}</style>
      <div className="flex flex-wrap items-center gap-3 rounded-lg p-4" style={{ background: forced ? "#000000" : dark ? "#111827" : "#f8fafc", color: forced || dark ? "#ffffff" : "#111827" }}>
        <button type="button" className="focus-demo inline-flex min-h-11 items-center rounded-lg bg-accent px-4 font-medium text-white">Sample button</button>
        <a className="focus-demo min-h-11 inline-flex items-center underline" href="#focus-playground-heading">Sample link</a>
        <label className="flex min-h-11 min-w-0 max-w-full flex-1 flex-wrap items-center gap-2">
          Email
          <input className="focus-demo min-h-11 min-w-0 w-full flex-1 rounded border bg-white px-3 text-black placeholder:text-gray-500" type="email" placeholder="name@example.com" />
        </label>
      </div>
      <p className="text-xs text-muted">
        Ring: {Math.min(8, Math.max(2, ringWidth))}px · offset {Math.min(10, Math.max(1, ringOffset))}px · color {activeRing}.
        Forced-colors is a visual mock — verify with real OS/browser settings before shipping.
      </p>
    </section>
  );
}


function AccessibilityTreePreview({ html }: { html: string }) {
  const [nodes, setNodes] = useState<Array<{ tag: string; role: string; name: string; state: string }>>([]);
  useEffect(() => {
    if (!html.trim()) { setNodes([]); return; }
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const controls = [...parsed.querySelectorAll("button,a[href],input,select,textarea,[role],[tabindex]")].slice(0, 40);
    setNodes(controls.map((node) => {
      const tag = node.tagName.toLowerCase(); const type = node.getAttribute("type")?.toLowerCase();
      const role = node.getAttribute("role") || (tag === "a" ? "link" : tag === "button" || ["button", "submit", "reset"].includes(type ?? "") ? "button" : tag === "input" && type === "checkbox" ? "checkbox" : tag === "input" && type === "radio" ? "radio" : tag === "select" ? "combobox" : ["input", "textarea"].includes(tag) ? "textbox" : tag);
      const ids = (node.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter(Boolean);
      const referenced = ids.map((id) => parsed.getElementById(id)?.textContent?.trim()).filter(Boolean).join(" ");
      const name = node.getAttribute("aria-label") || referenced || node.textContent?.trim() || node.getAttribute("alt") || node.getAttribute("title") || node.getAttribute("placeholder") || "Unnamed control";
      const state = ["aria-expanded", "aria-selected", "aria-checked", "aria-pressed", "aria-invalid", "disabled"].filter((key) => node.hasAttribute(key)).map((key) => `${key.replace("aria-", "")}: ${node.getAttribute(key) ?? "true"}`).join(" · ") || "no explicit state";
      return { tag, role, name: name.slice(0, 120), state };
    }));
  }, [html]);
  return <section className="space-y-3 rounded-xl border border-border p-4" aria-labelledby="aria-tree-heading"><div><h2 id="aria-tree-heading" className="text-base font-semibold">Approximate accessibility tree</h2><p className="text-sm text-muted">DOM-based preview of likely controls, names, and authored states—not the browser's computed tree or a replacement for assistive-technology testing.</p></div>{nodes.length ? <ul className="space-y-2">{nodes.map((node, index) => <li key={`${node.tag}-${index}`} className="rounded-lg bg-surface-2 p-3"><div className="flex flex-wrap gap-2"><code className="text-xs">{node.role}</code><span className="text-sm font-medium">{node.name}</span></div><p className="mt-1 text-xs text-muted">&lt;{node.tag}&gt; · {node.state}</p></li>)}</ul> : <p className="text-sm text-muted">Paste HTML with a button, link, form field, or explicit role to inspect a sample tree.</p>}</section>;
}

function ReadabilityComparison({ original, comparison, onComparisonChange }: { original: string; comparison: string; onComparisonChange: (value: string) => void }) {
  const left = calculateReadabilityMetrics(original);
  const right = calculateReadabilityMetrics(comparison);
  const rows = [
    ["Flesch Reading Ease", (value: NonNullable<typeof left>) => value.ease.toFixed(1)],
    ["Flesch-Kincaid grade", (value: NonNullable<typeof left>) => value.grade.toFixed(1)],
    ["Approx. Gunning Fog", (value: NonNullable<typeof left>) => value.gunningFog.toFixed(1)],
    ["Estimated 3+ syllable words", (value: NonNullable<typeof left>) => String(value.complexWords)],
  ] as const;
  return (
    <section className="space-y-3 rounded-xl border border-border p-4" aria-labelledby="readability-compare-heading">
      <div>
        <h2 id="readability-compare-heading" className="text-base font-semibold">Compare two readability drafts</h2>
        <p className="mt-1 text-sm text-muted">Paste an alternative English draft to compare the same heuristic estimates side by side. Lower grade and Fog estimates do not guarantee clearer meaning.</p>
      </div>
      <label className="block space-y-1.5">
        <Label htmlFor="readability-comparison-text">Alternative draft</Label>
        <Textarea id="readability-comparison-text" className="min-h-28 text-base" value={comparison} onChange={(event) => onComparisonChange(event.target.value)} placeholder="Paste a revised version to compare…" />
      </label>
      {left && right ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg bg-surface-2 p-3">
            <h3 className="font-semibold">Original draft</h3>
            {rows.map(([label, format]) => <p key={label} className="mt-2 flex justify-between gap-3 text-sm"><span>{label}</span><strong className="tabular-nums">{format(left)}</strong></p>)}
          </div>
          <div className="rounded-lg bg-surface-2 p-3">
            <h3 className="font-semibold">Alternative draft</h3>
            {rows.map(([label, format]) => <p key={label} className="mt-2 flex justify-between gap-3 text-sm"><span>{label}</span><strong className="tabular-nums">{format(right)}</strong></p>)}
          </div>
        </div>
      ) : <p className="text-sm text-muted">Enter English text in both fields to compare the available estimates.</p>}
      <p className="text-xs leading-5 text-muted">English-language formulas are directional editing signals, not a comprehension test or WCAG conformance verdict.</p>
    </section>
  );
}

function AccessibleFormPlayground() {
  const [email, setEmail] = useState(""); const [submitted, setSubmitted] = useState(false);
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()); const showError = submitted && !valid;
  return <form className="space-y-3 rounded-xl border border-border p-4" onSubmit={(event) => { event.preventDefault(); setSubmitted(true); }} aria-labelledby="form-playground-title" noValidate><h2 id="form-playground-title" className="text-base font-semibold">Accessible form walkthrough</h2><p className="text-sm text-muted">Try an empty or malformed email, then correct it. The error is associated with the field.</p><label htmlFor="form-playground-email" className="block text-sm font-medium">Email address</label><input id="form-playground-email" name="email" autoComplete="email" inputMode="email" className="min-h-11 w-full rounded-md border border-border bg-surface px-3" value={email} onChange={(event) => setEmail(event.target.value)} aria-invalid={showError} aria-describedby={showError ? "form-playground-error" : "form-playground-hint"} /><p id={showError ? "form-playground-error" : "form-playground-hint"} className={`text-sm ${showError ? "text-danger" : "text-muted"}`} role={showError ? "alert" : undefined}>{showError ? "Enter an email address in the format name@example.com." : "We will use this address to send your receipt."}</p><button type="submit" className="min-h-11 rounded-md bg-accent px-4 font-medium text-white">Continue</button>{submitted && valid ? <p role="status" className="text-sm font-medium">Email looks valid. This local demo did not send anything.</p> : null}</form>;
}

export function AccessibilityEngine({ toolId, initialMode, initialOp }: { toolId: string; initialMode?: string; initialOp?: string }) {
  const parsed = parseToolId(toolId);
  const kind = accessibilityKindFromToolId(toolId) as Kind;
  const studio = accessibilityStudioForKind(kind);
  const supportedActions = accessibilityModesForKind(kind);
  const requestedAction = supportedActions.includes(initialMode as Action)
    ? initialMode as Action
    : supportedActions.includes(parsed.action as Action) ? parsed.action : "checker";
  const colorModes: Record<Action, ColorStudioMode> = {
    checker: "check", generator: "export", helper: "fix", preview: "preview", simulator: "vision",
  };
  const colorMode = ["check", "fix", "preview", "vision", "export"].includes(initialMode ?? "")
    ? initialMode as ColorStudioMode
    : colorModes[requestedAction];
  if (studio?.id === "contrast-checker") {
    return <AccessibleColorChecker key={toolId + "-" + colorMode} initialMode={colorMode} />;
  }
  return <AccessibilityStudioForm key={toolId + "-" + requestedAction + "-" + (initialOp ?? "")} toolId={toolId} kind={kind} initialAction={requestedAction} initialOp={initialOp} studioName={studio?.name ?? `${titleCase(kind)} Studio`} />;
}

function AccessibilityStudioForm({ toolId, kind, initialAction, initialOp, studioName }: { toolId: string; kind: Kind; initialAction: Action; initialOp?: string; studioName: string }) {
  const telemetry = useToolExecutionTelemetry();
  const [action, setAction] = useState<Action>(initialAction);
  const [textOperation, setTextOperation] = useState<"plain-language" | "font-size" | "line-height">(
    initialOp === "font-size" || initialOp === "line-height" ? initialOp : "plain-language",
  );
  const [fg, setFg] = useState("#000000"); const [bg, setBg] = useState("#ffffff");
  const [text, setText] = useState(""); const [size, setSize] = useState("16px"); const [rootFontSize, setRootFontSize] = useState("16px"); const [lineHeight, setLineHeight] = useState("1.5");
  const [html, setHtml] = useState(""); const [role, setRole] = useState("button");
  const [focusWidth, setFocusWidth] = useState("3"); const [focusOffset, setFocusOffset] = useState("3");
  const [previewSize, setPreviewSize] = useState(18); const [previewLeading, setPreviewLeading] = useState(1.5);
  const [previewNarrowViewport, setPreviewNarrowViewport] = useState(false);
  const [comparisonText, setComparisonText] = useState("");
  const [applySpacingOverrides, setApplySpacingOverrides] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [axeReport, setAxeReport] = useState(""); const [axeRunning, setAxeRunning] = useState(false);
  const output = useMemo(() => buildOutput(kind, action, { fg, bg, text, size, lineHeight, html, role, focusWidth, focusOffset, applySpacingOverrides, operation: textOperation, rootFontSize }), [action, applySpacingOverrides, bg, fg, focusOffset, focusWidth, html, kind, lineHeight, role, rootFontSize, size, text, textOperation]);
  const sampleHtml = kind === "alt-text" ? '<img src="logo.svg" alt="">\n<img src="event.jpg">' : kind === "aria" ? '<button aria-label="" aria-expanded="false">Open</button>' : kind === "focus-state" ? "button:focus { outline: none; }" : kind === "keyboard-navigation" ? '<div tabindex="4" onclick="openMenu()">Menu</div>' : kind === "form" ? '<form><input type="email"><button>Submit</button></form>' : kind === "motion" ? "button { animation: pulse 1s infinite; }" : "";
  const needsHtml = ["alt-text", "aria", "form", "keyboard-navigation", "focus-state", "motion"].includes(kind) && action !== "generator" && !(kind === "alt-text" && action === "helper");
  const structuredAudit = useMemo(() => action === "checker" && ["alt-text", "aria", "form", "keyboard-navigation", "focus-state", "motion"].includes(kind) && html.trim()
    ? auditAccessibilityMarkup(`${kind}-checker`, html)
    : null, [action, html, kind]);
  const actionModes: Array<{ id: Action; label: string }> = [
    { id: "checker", label: "Check" }, { id: "generator", label: "Generate" }, { id: "helper", label: "Coach / fix" },
    { id: "preview", label: "Preview" }, { id: "simulator", label: "Test" },
  ].filter((mode) => mode.id === "checker" || accessibilityModesForKind(kind).includes(mode.id));
  const runAxe = async () => {
    setAxeRunning(true);
    try {
      const report = await scanMarkupWithAxe(html);
      setAxeReport(report);
      telemetry?.finish("success");
    } catch {
      setAxeReport("");
      telemetry?.finish("failure", "ACCESSIBILITY_SCAN_FAILED");
    } finally {
      setAxeRunning(false);
    }
  };
  const reset = () => {
    setFg("#000000");
    setBg("#ffffff");
    setText(""); setComparisonText("");
    setSize("16px"); setRootFontSize("16px");
    setLineHeight("1.5");
    setHtml("");
    setRole("button");
    setFocusWidth("3"); setFocusOffset("3"); setPreviewSize(18); setPreviewLeading(1.5); setPreviewNarrowViewport(false); setApplySpacingOverrides(false); setReducedMotion(false); setTextOperation("plain-language");
    setAxeReport("");
  };
  return <div className="accessibility-studio space-y-5">
    <header><p className="text-xs font-semibold uppercase tracking-wide text-accent">Accessibility Studio</p><h2 className="mt-1 text-xl font-semibold">{studioName}</h2><p className="mt-1 text-sm text-muted">Choose a workflow below. This Studio processes the supplied snippet, text, or settings in your browser; its local reports are guidance, not certification. This describes the Studio inputs, not account or platform-wide data handling.</p></header>
    <StudioModeTabs modes={actionModes} value={action} onChange={setAction} label={`${studioName} workflow`} />
    <div className="grid gap-4 sm:grid-cols-2">
      {kind === "focus-state" && action === "generator" && <>
        <ColorInput label="Focus ring color" value={fg} onChange={setFg} parsed={parseCssColor(fg)} />
        <ColorInput label="Dark-mode ring color" value={bg} onChange={setBg} parsed={parseCssColor(bg)} />
        <label className="flex flex-col gap-1.5"><Label>Ring width (px)</Label><Input type="number" min="2" max="8" value={focusWidth} onChange={(e) => setFocusWidth(e.target.value)} /></label>
        <label className="flex flex-col gap-1.5"><Label>Ring offset (px)</Label><Input type="number" min="1" max="10" value={focusOffset} onChange={(e) => setFocusOffset(e.target.value)} /></label>
      </>}
      {kind === "focus-state" && ["preview", "simulator"].includes(action) && <><ColorInput label="Light-surface focus ring" value={fg} onChange={setFg} parsed={parseCssColor(fg)} /><ColorInput label="Dark-surface focus ring" value={bg} onChange={setBg} parsed={parseCssColor(bg)} /></>}
      {kind === "text-readability" && <><label className="flex flex-col gap-1.5"><Label>Font size (CSS px / rem)</Label><Input value={size} onChange={(e) => setSize(e.target.value)} placeholder="16px or 1rem" /></label><label className="flex flex-col gap-1.5"><Label>Root font size (px) for rem conversion</Label><Input value={rootFontSize} onChange={(e) => setRootFontSize(e.target.value)} placeholder="16px" /></label><label className="flex flex-col gap-1.5"><Label>Line height</Label><Input value={lineHeight} onChange={(e) => setLineHeight(e.target.value)} placeholder="1.5" /></label></>}
      {(((kind === "text-readability" && (textOperation === "plain-language" || ["preview", "simulator"].includes(action))) || (kind === "alt-text" && action === "helper"))) && <label className="flex flex-col gap-1.5 sm:col-span-2"><Label>{kind === "alt-text" ? "Describe the image and its purpose" : "Text (English estimate or preview sample)"}</Label><Textarea className="min-h-32 text-base" value={text} onChange={(e) => setText(e.target.value)} placeholder={kind === "alt-text" ? "What is in the image? Why is it included here?" : "Paste English text to analyze or preview…"} /></label>}
      {kind === "text-readability" && <label className="flex flex-col gap-1.5 sm:col-span-2"><Label>Text Studio task</Label><select className="min-h-11 rounded-md border border-border bg-surface px-3 text-base" value={textOperation} onChange={(event) => setTextOperation(event.target.value as "plain-language" | "font-size" | "line-height")}><option value="plain-language">Readability scores and plain-language drafts</option><option value="font-size">Font size, type scale and text resize</option><option value="line-height">Line height and text spacing</option></select></label>}
      {kind === "aria" && action === "generator" && <label className="flex flex-col gap-1.5"><Label>Pattern to generate</Label><select className="min-h-11 rounded-md border border-border bg-surface px-3 text-base" value={role} onChange={(e) => setRole(e.target.value)}><option value="button">Button</option><option value="dialog">Dialog</option><option value="disclosure">Disclosure</option><option value="tablist">Tabs</option><option value="checkbox">Checkbox</option><option value="link">Link</option></select></label>}
      {needsHtml && <label className="flex flex-col gap-1.5 sm:col-span-2"><Label>{kind === "alt-text" && action === "simulator" ? "Paste multiple image tags (up to 50)" : "HTML / CSS to inspect"}</Label><Textarea className="min-h-40 font-mono text-sm" value={html} onChange={(e) => setHtml(e.target.value)} placeholder={kind === "alt-text" && action === "simulator" ? '<img src="banner.jpg">\n<img src="avatar.png" alt="Profile photo">' : "Paste the relevant HTML or CSS…"} /></label>}
      {needsHtml && sampleHtml ? <Button type="button" variant="outline" className="min-h-11 sm:col-span-2" onClick={() => setHtml(sampleHtml)}>Load example snippet</Button> : null}
    </div>
    <ResultPanel items={[{ label: "Studio mode", value: `${studioName} · ${action}${kind === "text-readability" ? " · " + textOperation : ""}` }, { label: "Processing", value: "Browser-side check", primary: true }]} />
    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap"><div className="flex flex-wrap gap-2"><CopyButton text={output} /><Button className="min-h-11" type="button" variant="outline" size="sm" onClick={() => downloadText(output, `env-${toolId}.txt`)}>Download</Button><Button className="min-h-11" type="button" variant="ghost" size="sm" onClick={reset}>Reset</Button></div></div>
    {structuredAudit ? <section className="space-y-2 rounded-xl border border-border p-3" aria-labelledby="structured-report-heading">
      <div><h2 id="structured-report-heading" className="text-sm font-semibold">Portable audit report</h2><p className="mt-1 text-xs text-muted">Export this local static-check report for developers and designers. Includes stable finding IDs, source-line evidence, related WCAG review areas, and limitations; axe-core results below are a separate scan.</p></div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" className="min-h-11" onClick={() => downloadText(formatAccessibilityAuditJson(structuredAudit), `env-${toolId}-report.json`, "application/json;charset=utf-8")}>Export JSON</Button>
        <Button type="button" variant="outline" size="sm" className="min-h-11" onClick={() => downloadText(formatAccessibilityAuditCsv(structuredAudit), `env-${toolId}-report.csv`, "text/csv;charset=utf-8")}>Export CSV</Button>
      </div>
    </section> : null}
    {kind === "text-readability" && action === "preview" && textOperation === "plain-language" ? <ReadabilityComparison original={text} comparison={comparisonText} onComparisonChange={setComparisonText} /> : null}
    {kind === "aria" && action === "preview" ? <AccessibilityTreePreview html={html} /> : null}
    {kind === "form" && action === "simulator" ? <AccessibleFormPlayground /> : null}
    {kind === "text-readability" && ["preview", "simulator"].includes(action) && <section className="space-y-3 rounded-xl border border-border p-4" aria-labelledby="readability-preview-heading">
      <h2 id="readability-preview-heading" className="text-base font-semibold">Text size, line height and spacing preview</h2>
      <div className="flex items-center justify-between"><Label htmlFor="accessibility-size-slider">Preview size</Label><output htmlFor="accessibility-size-slider">{previewSize}px</output></div>
      <input id="accessibility-size-slider" className="min-h-11 w-full accent-accent" type="range" min="12" max="48" step="1" value={previewSize} onChange={(e) => setPreviewSize(Number(e.target.value))} aria-label="Preview text size" />
      <div className="flex items-center justify-between"><Label htmlFor="accessibility-leading-slider">Line height</Label><output htmlFor="accessibility-leading-slider">{(applySpacingOverrides ? 1.5 : previewLeading).toFixed(2)}</output></div>
      <input id="accessibility-leading-slider" className="min-h-11 w-full accent-accent" type="range" min="1" max="2.5" step="0.05" value={previewLeading} onChange={(e) => setPreviewLeading(Number(e.target.value))} aria-label="Preview line height" disabled={applySpacingOverrides} />
      <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="size-5 accent-accent" checked={applySpacingOverrides} onChange={(e) => setApplySpacingOverrides(e.target.checked)} />Apply WCAG 2.2 SC 1.4.12 text-spacing values</label>
      {textOperation === "font-size" && <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="size-5 accent-accent" checked={previewNarrowViewport} onChange={(e) => setPreviewNarrowViewport(e.target.checked)} />Constrain sample to a 320 CSS-pixel viewport</label>}
      <p className="text-xs leading-5 text-muted">When enabled, the sample uses 1.5 line height, 2em paragraph spacing, 0.12em letter spacing and 0.16em word spacing. Inspect wrapping, overlap and clipping; this preview does not test your full page.</p>
      <div className="rounded-lg border border-border bg-surface-2 p-4" style={{ width: previewNarrowViewport ? "320px" : "100%", maxWidth: "100%", fontSize: previewSize + "px", lineHeight: applySpacingOverrides ? 1.5 : previewLeading, letterSpacing: applySpacingOverrides ? "0.12em" : undefined, wordSpacing: applySpacingOverrides ? "0.16em" : undefined }}>
        {(text.trim() ? text.trim().split(/\n{2,}/) : ["Accessible design gives people more than one way to understand and use content, across different screens and preferences.", "Clear instructions and useful feedback help people complete tasks and recover from errors."]).map((paragraph, index) => <p key={index} style={{ marginTop: index === 0 ? 0 : applySpacingOverrides ? "2em" : "1em" }}>{paragraph}</p>)}
      </div>
    </section>}
    {(["focus-state", "keyboard-navigation"].includes(kind) && ["preview", "simulator", "generator", "checker"].includes(action)) ? (
      <FocusPlayground
        focusColor={fg || "#005fcc"}
        darkColor={bg || "#ffd54f"}
        ringWidth={Number(focusWidth) || 3}
        ringOffset={Number(focusOffset) || 3}
      />
    ) : null}
    {kind === "motion" && ["preview", "simulator"].includes(action) ? <section className="space-y-3 rounded-xl border border-border p-4"><label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={reducedMotion} onChange={(e) => setReducedMotion(e.target.checked)} className="size-5 accent-accent" />Reduce non-essential motion</label><div className={`motion-preview-box rounded-lg bg-accent-soft p-5 text-center font-medium text-accent ${reducedMotion ? "motion-preview-reduced" : "motion-preview-active"}`}>Motion sample · {reducedMotion ? "reduced" : "full"}</div><p className="text-xs text-muted">This is a local demo only. Also test your operating system's reduced-motion preference.</p></section> : null}
    <pre aria-live="polite" aria-atomic="true" className="max-h-[34rem] overflow-auto whitespace-pre-wrap rounded-xl bg-ink p-4 font-mono text-sm leading-6 text-bg">{output}</pre>
    {needsHtml ? <section className="space-y-3 rounded-xl border border-border bg-surface-2 p-4" aria-labelledby="axe-scan-heading">
      <div><h2 id="axe-scan-heading" className="text-sm font-semibold">Automated browser rules (axe-core)</h2><p className="mt-1 text-xs text-muted">Runs locally against an isolated copy of this snippet. It does not send the markup to a server.</p></div>
      <Button type="button" variant="outline" size="sm" onClick={runAxe} disabled={axeRunning || !html.trim()}>{axeRunning ? "Scanning locally…" : "Run axe-core scan"}</Button>
      {axeReport ? <><div className="flex flex-wrap gap-2"><Button type="button" variant="outline" size="sm" className="min-h-11" onClick={() => downloadText(axeReport, `env-${toolId}-axe-core-report.txt`)}>Download axe-core report</Button></div><pre className="max-h-[34rem] overflow-auto whitespace-pre-wrap rounded-xl bg-ink p-4 font-mono text-xs leading-5 text-bg">{axeReport}</pre></> : null}
    </section> : null}
  </div>;
}
