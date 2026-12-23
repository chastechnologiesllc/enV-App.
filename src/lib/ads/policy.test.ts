import assert from "node:assert/strict";
import test from "node:test";
import { hasApprovedToolAccessPrice, isAdsterraQualifiedTool, isHybridAccessToolId, isPaidHybridAccessToolId } from "./policy.ts";
import { DEVELOPER_STUDIOS } from "../developer-studios-catalog.ts";
const selected = { toolIds: "average-speed-calculator,json-formatter,average-speed-calculator" };
function tool(overrides: Record<string, unknown> = {}) {
  return {
    id: "average-speed-calculator", name: "Average Speed Calculator", category: "calculators",
    status: "active", clientSide: true, requiresBackend: false, requiresAuth: false,
    engine: { type: "calculator", id: "average-speed-calculator" }, ...overrides,
  } as Parameters<typeof isAdsterraQualifiedTool>[0];
}
test("Adsterra qualification includes ordinary active tools across eligible categories", () => {
  for (const category of ["calculators", "communication", "business", "files", "creator"]) {
    assert.equal(isAdsterraQualifiedTool(tool({ category })), true, category);
  }
});
test("Download Time Calculator is in the public Adsterra-eligible calculator cohort", () => {
  const downloadTimeTool = tool({
    id: "download-time-calculator",
    name: "Download Time Calculator",
    description: "Estimate download time from file size and speed.",
    category: "calculators",
    engine: { type: "calculator", id: "download-time-calculator" },
  });
  assert.equal(isAdsterraQualifiedTool(downloadTimeTool), true);
});

test("Adsterra excludes only Studio, Labs, AI and high-end tool identities", () => {
  for (const category of ["ai", "lab", "labs", "studio", "studios", "laboratory", "laboratories"]) {
    assert.equal(isAdsterraQualifiedTool(tool({ category })), false, category);
  }
  assert.equal(isAdsterraQualifiedTool(tool({ id: "the-world-lab", name: "World Lab", category: "interactive" })), false);
  assert.equal(isAdsterraQualifiedTool(tool({ id: "ux-ui-studio", name: "UI/UX Studio", category: "developer" })), false);
  assert.equal(isAdsterraQualifiedTool(tool({ id: "music-data-sandbox", name: "Music Data Sandbox", category: "audio" })), false);
  assert.equal(isAdsterraQualifiedTool(tool({ name: "High End Video Renderer" })), false);
  assert.equal(isAdsterraQualifiedTool(tool({ description: "AI-powered image generation." })), false);
  assert.equal(isAdsterraQualifiedTool(tool({ status: "planned" })), false);
});

test("non-excluded ordinary and sensitive categories are not silently removed from Adsterra eligibility", () => {
  for (const category of ["health", "finance", "earnings", "fitness", "personal", "developer", "accessibility", "files", "audio", "video"]) {
    assert.equal(isAdsterraQualifiedTool(tool({ category })), true, category);
  }
  assert.equal(isAdsterraQualifiedTool(tool({ id: "finance-apr-calculator", category: "finance" })), true);
  assert.equal(isAdsterraQualifiedTool(tool({ disclaimer: "finance" })), true);
});
test("ordinary ad-eligible tools do not need an approved token price to enter the Adsterra cohort", () => {
  const unpricedTool = tool({ id: "json-formatter", name: "JSON Formatter", engine: { type: "codec", id: "json-formatter" } });
  assert.equal(isAdsterraQualifiedTool(unpricedTool), true);
  assert.equal(isPaidHybridAccessToolId("json-formatter", selected, unpricedTool), false);
});

test("hybrid online/offline access uses only the explicitly selected tool-ID list", () => {
  assert.equal(isHybridAccessToolId("average-speed-calculator", selected, tool()), true);
  assert.equal(isHybridAccessToolId("json-formatter", selected, tool({ id: "json-formatter", engine: { type: "codec" } })), false);
  assert.equal(isHybridAccessToolId("average-speed-calculator", { toolIds: "" }, tool()), false);
  assert.equal(isHybridAccessToolId("average-speed-calculator", selected, tool({ requiresBackend: true })), false);
  assert.equal(isHybridAccessToolId("average-speed-calculator", selected, tool({ requiresAuth: true })), false);
  assert.equal(isHybridAccessToolId("average-speed-calculator", selected, tool({ category: "fitness" })), false);
  assert.equal(isHybridAccessToolId("finance-apr-calculator", { toolIds: "finance-apr-calculator" }, tool({ id: "finance-apr-calculator" })), false);
});
test("offline signed-allowance policy keeps its separate sensitive-topic restrictions", () => {
  for (const category of ["Health", "FINANCE", "Earnings", "FITNESS", "Personal"]) {
    const candidate = tool({ category });
    assert.equal(isAdsterraQualifiedTool(candidate), true, category);
    assert.equal(isHybridAccessToolId("average-speed-calculator", selected, candidate), false, category);
    assert.equal(isPaidHybridAccessToolId("average-speed-calculator", selected, candidate), false, category);
  }
  const sensitiveDisclaimer = tool({ disclaimer: "HEALTH" });
  assert.equal(isAdsterraQualifiedTool(sensitiveDisclaimer), true);
  assert.equal(isHybridAccessToolId("average-speed-calculator", selected, sensitiveDisclaimer), false);
  assert.equal(isPaidHybridAccessToolId("average-speed-calculator", selected, sensitiveDisclaimer), false);
});
test("all approved local tools have online token prices independently from offline eligibility", () => {
  assert.equal(hasApprovedToolAccessPrice("average-speed-calculator"), true);
  assert.equal(hasApprovedToolAccessPrice("json-formatter"), true);
  // video-merger carries an owner-set complexity-tier price (on-device media).
  assert.equal(hasApprovedToolAccessPrice("video-merger"), true);
  assert.equal(hasApprovedToolAccessPrice("math-exercise-annuity-future-value-FV"), true);
  assert.equal(hasApprovedToolAccessPrice("camera-studio"), true);
  assert.equal(hasApprovedToolAccessPrice("../wallet"), false);
});

test("all virtual Developer Studios are individually token-priced and excluded from Adsterra", () => {
  assert.equal(DEVELOPER_STUDIOS.length, 14);
  for (const studio of DEVELOPER_STUDIOS) {
    assert.equal(hasApprovedToolAccessPrice(studio.id), true, studio.id);
    assert.equal(isAdsterraQualifiedTool(tool({
      id: studio.id,
      name: studio.name,
      category: "developer",
      tags: ["developer-studio", studio.id],
      engine: { type: "developer", id: studio.id },
    })), false, studio.id);
  }
});

test("paid hybrid access remains restricted to the selected offline cohort", () => {
  assert.equal(isPaidHybridAccessToolId("json-formatter", selected, tool({ id: "json-formatter", engine: { type: "codec" } })), false);
  assert.equal(isPaidHybridAccessToolId("average-speed-calculator", { toolIds: "" }, tool()), false);
  assert.equal(isPaidHybridAccessToolId("average-speed-calculator", selected, tool({ requiresBackend: true })), false);
});

test("Adsterra excludes high-end, premium and frontier tools by their reviewed identity tags", () => {
  for (const tag of ["high-end", "premium", "frontier"]) {
    assert.equal(isAdsterraQualifiedTool(tool({ tags: [tag] })), false, tag);
  }
  assert.equal(isAdsterraQualifiedTool(tool({ name: "High End Video Renderer" })), false);
  assert.equal(isAdsterraQualifiedTool(tool({ keywords: ["frontier model"] })), false);
  assert.equal(isAdsterraQualifiedTool(tool({ description: "Premium video rendering and advanced output quality." })), false);
  assert.equal(isAdsterraQualifiedTool(tool({ description: "Uses a frontier AI model for generation." })), false);
  assert.equal(isAdsterraQualifiedTool(tool({ name: "AI Studio" })), false);
});
