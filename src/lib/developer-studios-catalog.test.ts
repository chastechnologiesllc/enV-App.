import test from "node:test";
import assert from "node:assert/strict";
import { tools } from "@/data/catalog";
import { getSearchableTools, getToolByPath, getToolsByCategory } from "@/lib/registry";
import {
  DEVELOPER_STUDIOS,
  developerActionForLegacySlug,
  developerModeForLegacySlug,
  developerStudioForLegacySlug,
  makeDeveloperStudioTools,
} from "@/lib/developer-studios-catalog";

const legacyDeveloperTools = tools.filter((tool) => tool.category === "developer");

test("Developer Studio workspace catalog exposes all fourteen unique, routable Studios", () => {
  assert.equal(DEVELOPER_STUDIOS.length, 14);
  assert.equal(new Set(DEVELOPER_STUDIOS.map((studio) => studio.id)).size, 14);
  assert.equal(new Set(DEVELOPER_STUDIOS.map((studio) => studio.slug)).size, 14);
  const virtualTools = makeDeveloperStudioTools(tools);
  assert.equal(virtualTools.length, 14);
  for (const studio of DEVELOPER_STUDIOS) {
    assert.ok(studio.name.trim(), `${studio.slug} has a name`);
    assert.ok(studio.description.trim(), `${studio.slug} has a job statement`);
    assert.ok(studio.modes.length > 0, `${studio.slug} has at least one mode`);
    assert.equal(new Set(studio.modes.map((mode) => mode.key)).size, studio.modes.length, `${studio.slug} mode keys are unique`);
    assert.ok(studio.modes.every((mode) => mode.key && mode.label && mode.op), `${studio.slug} modes have key, label, and engine`);
    assert.ok(getToolByPath("developer", studio.slug), `${studio.slug} resolves from its public URL`);
    assert.equal(studio.sourceId && tools.some((tool) => tool.id === studio.sourceId), true, `${studio.slug} source tool exists`);
  }
});

test("Every original Developer URL remains live and maps to a valid Studio mode", () => {
  assert.equal(legacyDeveloperTools.length, 475, "catalog breadth remains intact");
  const studioSlugs = new Set(DEVELOPER_STUDIOS.map((studio) => studio.slug));
  assert.equal(legacyDeveloperTools.some((tool) => studioSlugs.has(tool.slug)), false, "virtual Studio slugs do not shadow original slugs");
  const catalogBySlug = new Map(legacyDeveloperTools.map((tool) => [tool.slug, tool]));
  for (const tool of legacyDeveloperTools) {
    assert.equal(getToolByPath("developer", tool.slug)?.id, tool.id, `${tool.slug} retains its original route target`);
    const studio = developerStudioForLegacySlug(tool.slug);
    assert.ok(DEVELOPER_STUDIOS.some((candidate) => candidate.id === studio.id), `${tool.slug} has a Studio`);
    const modeKey = developerModeForLegacySlug(studio, tool.slug);
    assert.ok(studio.modes.some((mode) => mode.key === modeKey), `${tool.slug} maps to valid mode ${modeKey}`);
    assert.ok(catalogBySlug.has(tool.slug));
    if (studio.id === "encoding-studio" && /decoder$/.test(tool.slug)) {
      assert.equal(developerActionForLegacySlug(studio, tool.slug), "decode", `${tool.slug} opens Decode by default`);
    }
  }
});

test("High-value legacy routes resolve to semantically relevant Studio modes", () => {
  const resolve = (slug: string) => {
    const studio = developerStudioForLegacySlug(slug);
    return { studio: studio.slug, mode: developerModeForLegacySlug(studio, slug), action: developerActionForLegacySlug(studio, slug) };
  };
  assert.deepEqual(resolve("javascript-formatter"), { studio: "markup-studio", mode: "javascript", action: "encode" });
  assert.deepEqual(resolve("developer-dockerfile-helper"), { studio: "devops-studio", mode: "dockerfile", action: "encode" });
  assert.deepEqual(resolve("hash-compare"), { studio: "hash-studio", mode: "compare", action: "encode" });
  assert.deepEqual(resolve("file-hash-calculator"), { studio: "hash-studio", mode: "file", action: "encode" });
  assert.deepEqual(resolve("yaml-diff"), { studio: "diff-inspect-studio", mode: "yaml-diff", action: "encode" });
  assert.deepEqual(resolve("json-diff"), { studio: "json-studio", mode: "diff", action: "encode" });
  assert.deepEqual(resolve("html-decoder"), { studio: "encoding-studio", mode: "html", action: "decode" });
  assert.deepEqual(resolve("base64-decoder"), { studio: "encoding-studio", mode: "base64", action: "decode" });
  assert.deepEqual(resolve("developer-api-mock-response-generator"), { studio: "devops-studio", mode: "mock", action: "encode" });
  assert.deepEqual(resolve("csv-formatter"), { studio: "json-studio", mode: "csv", action: "encode" });
  assert.deepEqual(resolve("sha256-hash"), { studio: "hash-studio", mode: "hash", action: "encode" });
  assert.deepEqual(resolve("lorem-ipsum-generator"), { studio: "markup-studio", mode: "samples", action: "encode" });
  assert.equal(developerModeForLegacySlug(developerStudioForLegacySlug("developer-json-schema-generator"), "developer-json-schema-generator"), "schema");
  assert.deepEqual(resolve("developer-sql-query-builder"), { studio: "sql-studio", mode: "query", action: "encode" });
  assert.deepEqual(resolve("developer-sql-schema-generator"), { studio: "sql-studio", mode: "schema", action: "encode" });
});

test("Developer category lists fourteen Studios before all 475 individual legacy utilities", () => {
  const categoryTools = getToolsByCategory("developer");
  const studioTools = categoryTools.filter((tool) => tool.tags.includes("developer-studio"));
  const legacyTools = categoryTools.filter((tool) => !tool.tags.includes("developer-studio"));

  assert.equal(categoryTools.length, 489, "the category includes fourteen Studio cards and 475 legacy utility cards");
  assert.deepEqual(categoryTools.slice(0, 14).map((tool) => tool.id), DEVELOPER_STUDIOS.map((studio) => studio.id));
  assert.equal(studioTools.length, 14);
  assert.equal(legacyTools.length, 475);
  assert.equal(new Set(legacyTools.map((tool) => tool.id)).size, 475);
  assert.ok(legacyTools.every((tool) => tool.category === "developer"));

  const searchIndex = getSearchableTools().filter((tool) => tool.category === "developer");
  assert.equal(searchIndex.filter((tool) => tool.tags.includes("developer-studio")).length, 14);
  assert.equal(searchIndex.filter((tool) => !tool.tags.includes("developer-studio")).length, 475);
  assert.deepEqual(new Set(legacyTools.map((tool) => tool.id)), new Set(searchIndex.filter((tool) => !tool.tags.includes("developer-studio")).map((tool) => tool.id)));
  assert.ok(searchIndex.some((tool) => tool.slug === "json-diff"));
  assert.ok(getToolByPath("developer", "json-diff"));
});

test("UX/UI Studio exposes dedicated editor modes and keeps its original developer route", () => {
  const studio = DEVELOPER_STUDIOS.find((candidate) => candidate.id === "ux-ui-studio");
  assert.ok(studio);
  assert.equal(studio?.slug, "ux-ui-studio");
  assert.ok(["workspace", "components", "icons", "tokens", "presets"].every((key) => studio?.modes.some((mode) => mode.key === key)));
  assert.equal(getToolByPath("developer", "ux-ui-studio")?.id, "ux-ui-studio");
  assert.ok(getSearchableTools().some((tool) => tool.id === "ux-ui-studio"));
  assert.ok(getToolByPath("developer", "the-world-lab"), "World Lab remains discoverable");
  assert.equal(getToolByPath("developer", "artboard-studio"), undefined, "Artboard Studio is replaced by World Lab");
  assert.ok(getToolByPath("developer", "ux-ui-studio"), "UX/UI remains independently available");
});
