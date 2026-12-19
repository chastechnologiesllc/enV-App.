import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ACCESSIBILITY_HUB_CLUSTERS,
  ACCESSIBILITY_HUB_CONTENT,
  ACCESSIBILITY_STUDIO_CONTENT,
  ACCESSIBILITY_STUDIO_PEERS,
  accessibilityPeerStudioIds,
} from "./accessibility-discovery.ts";

const expectedStudioIds = [
  "contrast-checker",
  "alt-text-checker",
  "focus-state-checker",
  "text-readability-checker",
  "aria-checker",
  "motion-checker",
  "keyboard-navigation-checker",
  "form-checker",
];

test("Accessibility discovery content covers the eight canonical Studios exactly once", () => {
  assert.deepEqual(Object.keys(ACCESSIBILITY_STUDIO_CONTENT).sort(), [...expectedStudioIds].sort());
  const clusterIds = ACCESSIBILITY_HUB_CLUSTERS.flatMap((cluster) => [...cluster.studioIds]);
  assert.equal(clusterIds.length, 8);
  assert.deepEqual([...clusterIds].sort(), [...expectedStudioIds].sort());
  assert.equal(new Set(clusterIds).size, 8);
  assert.equal(ACCESSIBILITY_HUB_CLUSTERS.length, 4);
});

test("each canonical Studio has distinct, concise search metadata and a self-contained answer", () => {
  const titles = new Set<string>();
  for (const [id, copy] of Object.entries(ACCESSIBILITY_STUDIO_CONTENT)) {
    assert.ok(copy.seoTitle.length > 20 && copy.seoTitle.length <= 65, id + " title should fit a useful search snippet");
    assert.ok(!titles.has(copy.seoTitle), id + " must not share a canonical page title");
    titles.add(copy.seoTitle);
    assert.ok(copy.seoDescription.length <= 160, id + " meta description should be bounded");
    const words = copy.answer.trim().split(/\s+/).length;
    assert.ok(words >= 35 && words <= 75, id + " direct answer should remain concise and independently useful");
    assert.ok(copy.capabilities.length >= 3);
    assert.ok(copy.criteria.length > 0);
    assert.ok(copy.faqs.length >= 2);
  }
});

test("Accessibility FAQs and criteria carry explicit limitations rather than conformance claims", () => {
  assert.equal(ACCESSIBILITY_HUB_CONTENT.faqs.length, 4);
  assert.match(ACCESSIBILITY_HUB_CONTENT.faqs[0].answer, /No\./);
  assert.match(ACCESSIBILITY_STUDIO_CONTENT["contrast-checker"].answer, /not a WCAG success criterion/i);
  assert.match(ACCESSIBILITY_STUDIO_CONTENT["aria-checker"].answer, /approximation/i);
  assert.match(ACCESSIBILITY_STUDIO_CONTENT["text-readability-checker"].answer, /heuristics/i);
  assert.ok(Object.values(ACCESSIBILITY_STUDIO_CONTENT).every((copy) =>
    copy.faqs.every((faq) => faq.question.trim() && faq.answer.trim())
  ));
});

test("each Studio links to at most three relevant peer Studios", () => {
  const validIds = new Set(expectedStudioIds);
  for (const id of expectedStudioIds) {
    const peers = accessibilityPeerStudioIds(id);
    assert.ok(peers.length >= 2 && peers.length <= 3, id + " should have two or three contextual peers");
    assert.equal(new Set(peers).size, peers.length, id + " peer links should not repeat");
    assert.ok(!peers.includes(id), id + " must not link to itself");
    assert.ok(peers.every((peer) => validIds.has(peer)), id + " peer targets must be canonical Studios");
  }
  assert.equal(Object.keys(ACCESSIBILITY_STUDIO_PEERS).length, 8);
});
