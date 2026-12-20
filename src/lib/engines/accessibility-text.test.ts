import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateReadabilityMetrics, convertCssFontSize } from "./accessibility-text.ts";

test("empty or non-English-only input has no English readability estimate", () => {
  assert.equal(calculateReadabilityMetrics("   "), null);
  assert.equal(calculateReadabilityMetrics("你好世界"), null);
});

test("readability metrics report Flesch, Flesch-Kincaid and the approximate Gunning Fog estimate", () => {
  const result = calculateReadabilityMetrics("The cat sat on the mat.");
  assert.ok(result);
  assert.equal(result.words, 6);
  assert.equal(result.sentences, 1);
  assert.equal(result.syllables, 6);
  assert.equal(result.complexWords, 0);
  assert.equal(result.gunningFog, 2.4);
  assert.ok(Number.isFinite(result.ease));
  assert.ok(Number.isFinite(result.grade));
});

test("Gunning Fog estimate increases when the sample contains more estimated complex words", () => {
  const simple = calculateReadabilityMetrics("The cat sat on the mat.");
  const complex = calculateReadabilityMetrics(
    "Organizational accessibility considerations require comprehensive documentation."
  );
  assert.ok(simple && complex);
  assert.ok(complex.complexWords > simple.complexWords);
  assert.ok(complex.gunningFog > simple.gunningFog);
});

test("sentence counting and estimates remain finite for multi-sentence text", () => {
  const result = calculateReadabilityMetrics(
    "Clear labels help people use forms. Useful error messages explain how to recover."
  );
  assert.ok(result);
  assert.equal(result.sentences, 2);
  assert.ok(result.words > 10);
  assert.ok(Number.isFinite(result.gunningFog));
});

test("px/rem conversion uses the supplied root font size", async () => {
  assert.deepEqual(convertCssFontSize("1rem", 16), { pixels: 16, rem: 1 });
  assert.deepEqual(convertCssFontSize("1.25rem", 16), { pixels: 20, rem: 1.25 });
  assert.deepEqual(convertCssFontSize("16px", 20), { pixels: 16, rem: 0.8 });
  assert.deepEqual(convertCssFontSize("20px", 20), { pixels: 20, rem: 1 });
});

test("px/rem conversion rejects invalid lengths and invalid root sizes", async () => {
  assert.equal(convertCssFontSize("14vw", 16), null);
  assert.equal(convertCssFontSize("1rem", 0), null);
  assert.equal(convertCssFontSize("1rem", Number.NaN), null);
  assert.equal(convertCssFontSize("-1rem", 16), null);
  assert.equal(convertCssFontSize("", 16), null);
});
