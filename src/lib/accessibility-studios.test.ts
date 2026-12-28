import test from "node:test";
import assert from "node:assert/strict";
import { getAllTools, getRelatedTools, getSearchableTools, getToolById, getToolByPath, getToolsByCategory } from "./registry.ts";
import { searchTools } from "./search.ts";
import { accessibilityKindFromToolId, accessibilityModeFromToolId, accessibilityModesForKind, accessibilityOperationFromToolId, accessibilityRedirectModeFromToolId, accessibilityStudioForKind } from "./accessibility-studios.ts";
import { accessibilityPeerStudioIds } from "./accessibility-discovery.ts";

test("accessibility discovery presents eight distinct Studios rather than action templates", () => {
  const tools = getToolsByCategory("accessibility");
  assert.equal(tools.length, 8);
  assert.equal(new Set(tools.map((tool) => tool.id)).size, 8);
  assert.ok(tools.every((tool) => tool.tags.includes("studio")));
  assert.ok(tools.every((tool) => /local|on-device|browser|device/i.test(tool.description)), "Every Studio should state its verified local/on-device processing context.");
  assert.ok(!getSearchableTools().some((tool) => tool.category === "accessibility" && tool.id.endsWith("-generator")));
});

test("canonical Studio paths and all historical action paths remain resolvable", () => {
  assert.equal(getToolByPath("accessibility", "color-contrast-studio")?.id, "contrast-checker");
  assert.equal(getToolByPath("accessibility", "aria-studio")?.id, "aria-checker");
  assert.ok(getToolByPath("accessibility", "focus-state-generator"));
  assert.ok(getToolByPath("accessibility", "line-height-helper"));
});

test("all 56 accessibility IDs and legacy paths resolve to their Studio without losing an action mode", () => {
  const historical = getAllTools().filter((tool) => tool.category === "accessibility");
  // 55 original action records plus contrast-checker, whose single canonical destination is the Accessibility Studio.
  assert.equal(historical.length, 56);
  const canonicalIds = new Set(getToolsByCategory("accessibility").map((tool) => tool.id));
  assert.equal(canonicalIds.size, 8);
  assert.equal(historical.filter((tool) => !canonicalIds.has(tool.id)).length, 48);
  const validModes = new Set(["checker", "generator", "helper", "preview", "simulator"]);
  for (const legacy of historical) {
    const studio = accessibilityStudioForKind(accessibilityKindFromToolId(legacy.id));
    assert.ok(studio, `No Studio mapping for ${legacy.id}`);
    assert.equal(getToolById(legacy.id)?.id, studio.id, `Wrong ID mapping for ${legacy.id}`);
    assert.equal(getToolByPath("accessibility", legacy.slug)?.id, legacy.id, `Legacy URL no longer resolves for ${legacy.slug}`);
    const expectedMode = legacy.id.match(/-(checker|generator|helper|preview|simulator)$/)?.[1] ?? "checker";
    assert.equal(accessibilityModeFromToolId(legacy.id), expectedMode, `Wrong action mode for ${legacy.id}`);
    assert.ok(validModes.has(accessibilityModeFromToolId(legacy.id)), `No internal mode for ${legacy.id}`);
  }
});

test("legacy Text Studio generator aliases preserve their specific generator operation", () => {
  assert.equal(accessibilityOperationFromToolId("text-readability-generator"), "plain-language");
  assert.equal(accessibilityOperationFromToolId("font-size-generator"), "font-size");
  assert.equal(accessibilityOperationFromToolId("line-height-generator"), "line-height");
  assert.equal(accessibilityOperationFromToolId("font-size-checker"), undefined);
  assert.equal(accessibilityOperationFromToolId("line-height-preview"), undefined);
});

test("the four absent action slots remain absent from their canonical Studio controls", () => {
  assert.deepEqual(accessibilityModesForKind("alt-text"), ["checker", "helper", "preview", "simulator"]);
  assert.deepEqual(accessibilityModesForKind("form"), ["checker", "helper", "simulator"]);
  assert.equal(accessibilityModesForKind("text-readability").length, 5);
  assert.equal(accessibilityModesForKind("aria").length, 5);
  assert.equal(accessibilityModesForKind("motion").length, 5);
  assert.equal(accessibilityModesForKind("keyboard-navigation").length, 5);
  assert.equal(accessibilityModesForKind("focus-state").length, 5);
});

test("Color Blindness aliases open the matching modes inside Color Contrast Studio", () => {
  assert.equal(accessibilityRedirectModeFromToolId("color-blindness-checker"), "vision");
  assert.equal(accessibilityRedirectModeFromToolId("color-blindness-generator"), "export");
  assert.equal(accessibilityRedirectModeFromToolId("color-blindness-helper"), "fix");
  assert.equal(accessibilityRedirectModeFromToolId("color-blindness-preview"), "vision");
  assert.deepEqual(accessibilityModesForKind("color-blindness"), ["checker", "generator", "helper", "preview"]);
  assert.equal(getAllTools().some((tool) => tool.id === "color-blindness-simulator"), false);
});

test("every legacy text-size and line-height action retains its task type after canonical routing", () => {
  for (const mode of ["checker", "generator", "helper", "preview", "simulator"]) {
    assert.equal(accessibilityOperationFromToolId("font-size-" + mode), "font-size");
    assert.equal(accessibilityOperationFromToolId("line-height-" + mode), "line-height");
    assert.equal(accessibilityOperationFromToolId("text-readability-" + mode), "plain-language");
  }
});

test("task-language search finds the relevant Studio and related links stay in the same family", () => {
  const corpus = getSearchableTools();
  assert.equal(searchTools(corpus, "focus ring", 8)[0]?.id, "focus-state-checker");
  assert.equal(searchTools(corpus, "screen reader image description", 8)[0]?.id, "alt-text-checker");
  const studio = getToolsByCategory("accessibility").find((tool) => tool.id === "aria-checker")!;
  const peers = getToolsByCategory("accessibility").filter((tool) => tool.id !== studio.id).map((tool) => tool.id);
  assert.deepEqual(getRelatedTools(studio, 20).map((tool) => tool.id), peers);
  assert.equal(getRelatedTools(studio, 20).length, peers.length);
  assert.ok(getRelatedTools(studio, 20).every((tool) => tool.id !== studio.id && tool.category === "accessibility"));
  for (const item of getToolsByCategory("accessibility")) {
    assert.deepEqual(item.related, accessibilityPeerStudioIds(item.id));
    const itemPeers = getToolsByCategory("accessibility").filter((tool) => tool.id !== item.id).map((tool) => tool.id);
    assert.deepEqual(getRelatedTools(item, 20).map((tool) => tool.id), itemPeers);
  }
  assert.ok(getAllTools().some((tool) => tool.id === "focus-state-generator"));
});
