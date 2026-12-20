export type AccessibilityReadabilityMetrics = {
  words: number;
  sentences: number;
  syllables: number;
  complexWords: number;
  ease: number;
  grade: number;
  gunningFog: number;
};

function estimateSyllables(word: string): number {
  const normalized = word.toLowerCase().replace(/[^a-z]/g, "");
  if (!normalized) return 0;
  if (normalized.length <= 3) return 1;
  const groups = normalized
    .replace(/(?:[^aeiouy]+$)/, "")
    .replace(/^y/, "")
    .match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups?.length ?? 1);
}

/**
 * English-only readability estimates. Gunning Fog complex-word counts use a
 * simple 3+-syllable heuristic; they are not a linguistic dictionary lookup.
 */
export function calculateReadabilityMetrics(text: string): AccessibilityReadabilityMetrics | null {
  const clean = text.trim();
  const words = clean.match(/[A-Za-z]+(?:['-][A-Za-z]+)*/g) ?? [];
  if (words.length === 0) return null;

  const sentences = Math.max(1, clean.split(/[.!?]+/).filter(Boolean).length);
  const syllableCount = words.reduce((sum, word) => sum + estimateSyllables(word), 0);
  const complexWords = words.reduce((sum, word) => sum + (estimateSyllables(word) >= 3 ? 1 : 0), 0);
  const wordsPerSentence = words.length / sentences;
  const syllablesPerWord = syllableCount / words.length;
  const complexWordRatio = complexWords / words.length;
  const gunningFog = 0.4 * (wordsPerSentence + 100 * complexWordRatio);

  return {
    words: words.length,
    sentences,
    syllables: syllableCount,
    complexWords,
    ease: 206.835 - 1.015 * wordsPerSentence - 84.6 * syllablesPerWord,
    grade: 0.39 * wordsPerSentence + 11.8 * syllablesPerWord - 15.59,
    gunningFog: Math.round(gunningFog * 10) / 10,
  };
}

export type CssFontSizeConversion = { pixels: number; rem: number };

/** Convert a px or rem font-size value using the supplied CSS root font size. */
export function convertCssFontSize(value: string, rootFontSizePx = 16): CssFontSizeConversion | null {
  if (!Number.isFinite(rootFontSizePx) || rootFontSizePx <= 0) return null;
  const normalized = value.trim();
  const match = normalized.match(/^([+]?(?:\d+\.?\d*|\.\d+))(px|rem)?$/i);
  if (!match) return null;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const pixels = match[2]?.toLowerCase() === "rem" ? amount * rootFontSizePx : amount;
  return { pixels, rem: pixels / rootFontSizePx };
}
