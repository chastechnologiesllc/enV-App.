// Unified Tool Knowledge Index v1 (requirements §2): one versioned record per stable tool ID.
//   npm run discovery:knowledge-index          write audit/discovery/tool-knowledge-index.json
//   npm run discovery:knowledge-index:check    fail if the committed file is stale
//
// Rules: catalogue-declared fields are kept separate from verified runtime capability fields. Nothing
// is inferred from names, categories, tags, IDs, engine labels or related-tool lists. Fields that
// need source review or test evidence are explicitly `null` with a NOT_INSPECTED marker, never
// replaced by promotional copy. A record does not claim the tool works.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getAllTools, getSearchableTools } from "../src/lib/registry.ts";
import { toolTaskGuidanceSource } from "../src/lib/tool-documentation.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const outPath = path.join(root, "audit/discovery/tool-knowledge-index.json");
const inventory = JSON.parse(fs.readFileSync(path.join(root, "audit/discovery/discovery-inventory.json"), "utf8"));
const byInv = new Map(inventory.records.map((r) => [r.id, {
  nativeExecution: r.nativeExecution ?? r.n ?? null,
  surfaces: {
    searchable: r.surfaces?.searchable ?? r.s?.q ?? false,
    categoryRoutes: r.surfaces?.categoryRoutes ?? r.s?.c ?? [],
    seoEligible: r.surfaces?.seoEligible ?? r.s?.e ?? false,
    seoPublicToolPage: r.surfaces?.seoPublicToolPage ?? r.s?.p ?? false,
    seoGuide: r.surfaces?.seoGuide ?? r.s?.g ?? false,
  },
  routes: { guideRoute: r.routes?.guideRoute ?? r.g ?? null },
  seoCanonicalId: r.seoCanonicalId ?? r.sc ?? null,
}]));

const NATIVE_LABEL = {
  "offline-native": "native-device",
  "backend-native": "native-with-enV-service",
  "web-only": "web-only-browser-handoff",
};
const NOT_INSPECTED = "NOT_INSPECTED";

export function buildKnowledgeIndex() {
  const tools = new Map(getAllTools().map((t) => [t.id, t]));
  for (const t of getSearchableTools()) if (!tools.has(t.id)) tools.set(t.id, t);
  const records = [...tools.values()].sort((a, b) => a.id.localeCompare(b.id)).map((tool) => {
    const inv = byInv.get(tool.id);
    const native = inv?.nativeExecution ?? null;
    return {
      id: tool.id,
      n: tool.name,
      l: tool.status,
      c: tool.category,
      e: [tool.engine?.type ?? null, tool.engine?.op ?? null],
      a: [
        tool.status === "planned" ? "planned-not-usable" : "web",
        native ? NATIVE_LABEL[native.android] ?? null : null,
        native ? NATIVE_LABEL[native.ios] ?? null : null,
      ],
      d: [
        !!inv?.surfaces.searchable,
        inv?.surfaces.categoryRoutes ?? [],
        !!inv?.surfaces.seoEligible,
        !!inv?.surfaces.seoPublicToolPage,
        inv?.routes?.guideRoute ?? null,
        inv?.seoCanonicalId ?? null,
      ],
      g: inv?.surfaces.seoGuide ? toolTaskGuidanceSource(tool) : null,
    };
  });
  return {
    schemaVersion: 2,
    kind: "tool-knowledge-index",
    sourceCommit: [process.env.GITHUB_SHA, process.env.GIT_COMMIT].find(Boolean) ?? null,
    inventorySha256: inventory.inventorySha256,
    recordCount: records.length,
    verifiedDefault: NOT_INSPECTED,
    verifiedFieldPolicy: "No implementation capability is asserted by this static index. A field is publishable only after exact-ID source review and execution evidence; NOT_INSPECTED is the default and is never filled from catalogue copy.",
    records,
  };
}

function serialize(index) {
  const { records, ...rest } = index;
  return JSON.stringify({ ...rest, records: "__R__" }, null, 1).replace('"__R__"', "[\n" + records.map((r) => " " + JSON.stringify(r)).join(",\n") + "\n ]") + "\n";
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let text = serialize(buildKnowledgeIndex());
  if (process.argv.includes("--check") && fs.existsSync(outPath)) {
    // Keep the recorded generation commit stable during read-only PR checks. The
    // GitHub Actions merge SHA changes with each branch update and is not index content.
    const generatedIndex = JSON.parse(text);
    const committedIndex = JSON.parse(fs.readFileSync(outPath, "utf8"));
    generatedIndex.sourceCommit = committedIndex.sourceCommit ?? null;
    text = serialize(generatedIndex);
  }
  if (process.argv.includes("--check")) {
    if (!fs.existsSync(outPath) || fs.readFileSync(outPath, "utf8") !== text) { console.error("STALE: audit/discovery/tool-knowledge-index.json. Run npm run discovery:knowledge-index."); process.exit(1); }
    console.log("Knowledge index OK.");
  } else {
    fs.writeFileSync(outPath, text);
    console.log(`Wrote tool-knowledge-index.json (${JSON.parse(text).recordCount} records, sha ${createHash("sha256").update(text).digest("hex").slice(0, 12)}).`);
  }
}
