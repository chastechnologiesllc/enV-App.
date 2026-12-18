# enV runtime catalogue and functional-audit snapshot

**Generated:** 7 December 2026, 17:01:37 UTC  
**Ledger source commit:** `22fc3307cb9d09cc6f22bfb898291adf68bac25b`  
**Evidence workflow:** Production Check run `47866233241`, verify job artifact `tool-functional-audit-ledger.zip`  
**Interpretation:** This is a commit-pinned inventory/evidence snapshot, not a declaration that all tools are verified. The Production Check workflow later reported an unrelated A Book parity assertion failure; the ledger artifact itself must not be presented as a green overall workflow result.

## 1. Headline status

| Measure | Snapshot result | What it proves |
|---|---:|---|
| Unique Web runtime tool IDs | **10,014** | Runtime catalogue reconciliation |
| Source catalogue records | 10,001 | All source catalogue IDs are represented in runtime |
| Runtime-only extensions | 13 | Separately registered tools outside the raw source catalogue |
| Searchable registry records | 9,979 | 9,965 runtime/search overlap plus 14 virtual Studio entries |
| Static checks reached | 10,014 | Stable ID, runtime registration, category, declared engine metadata and route-resolver checks |
| Highest status: STATIC_CHECKED | 9,502 | Static checks only; not rendered-page or functional execution |
| Highest status: BROWSER_TESTED | 512 | At least one explicitly recorded browser audit for those tool IDs |
| Highest status: UNIT_TESTED | 0 | No per-tool unit-test status in this ledger |
| Highest status: NATIVE_TESTED | 0 | No per-tool Android/iOS functional-test status in this ledger |
| Highest status: VERIFIED | **0** | No tool has completed every applicable per-tool check |
| Remaining not fully verified | **10,014** | All runtime tools remain open for full acceptance |
| Tools with recorded defects | 0 | No defects were logged by this snapshot; this is not proof that no defects exist |

The ledger defines `STATIC_CHECKED` narrowly: it confirms runtime identity, category, declared engine metadata and registry route resolution. It does **not** prove that a page rendered, that a control worked, that output was correct, that error recovery or permissions were tested, or that native execution is functional.

The `staticChecked: 10,014` summary is cumulative. The highest-stage breakdown is 9,502 `STATIC_CHECKED` and 512 `BROWSER_TESTED`; these categories sum to the 10,014 runtime IDs. A browser status records only the specific audit evidence listed on that row, not every control, input boundary or platform behavior.

The summary separately reports 17 source-inspected tools, 7 source-inspection evidence records and 18 reviewed source files. Those file reviews are not a substitute for the row-level functional matrix: the highest-stage status counts still report zero `VERIFIED`, zero `UNIT_TESTED` and zero `NATIVE_TESTED`.

## 2. Source, runtime and search reconciliation

| Registry surface | Count | Result |
|---|---:|---|
| Raw source catalogue | 10,001 | 10,001 unique IDs; no duplicates |
| Web runtime | 10,013 | 10,013 unique IDs; no duplicates |
| Searchable registry | 9,978 | 9,978 unique IDs |
| Source IDs missing from runtime | 0 | None |
| Runtime-only extensions | 12 | `a-book`, `batch-file-renamer`, `camera-studio`, `duplicate-file-finder`, `file-compare`, `file-organizer`, `file-search`, `file-to-txt`, `folder-size-analyzer`, `music-downloader`, `scene-studio`, `zip-any-file` |
| Searchable-only virtual entries | 14 | The 14 Developer Studio workspace records |
| Runtime records intentionally absent from general search | 49 | 48 Accessibility action variants plus the legacy `audio-analyze-studio` alias |
| Runtime/search overlap | 9,964 | Stable IDs present in both registries |

The 49 runtime/search differences are intentional information architecture, not 49 missing products:

- The 48 Accessibility `checker`, `generator`, `helper`, `preview` and `simulator` variants are legacy action records. The registry consolidates them into eight discoverable Accessibility Studios and keeps the older IDs routable through the canonical Studio destination. Search surfaces the workspace rather than five overlapping cards per capability family.
- `audio-analyze-studio` is a legacy alias which resolves to the canonical **AI Music Data Sandbox** record. A second search card would duplicate the same destination.

The 14 searchable-only records are virtual Developer Studio discovery pages: The World Lab, JSON Studio, JWT Studio, Regex Studio, Hash Studio, Encoding Studio, Time & Cron Studio, UUID Studio, SQL Studio, Markup & Style Studio, HTTP & API Studio, DevOps Config Studio, Diff & Inspect Studio and UX/UI Studio. These are workspace entry points over the legacy tool/operation catalogue, not 14 additional raw source-catalogue rows.

There are **43 category route definitions**, 42 categories populated by runtime tools, and one empty category: `generators`. The snapshot reports no duplicate stable IDs, no duplicate category slug routes and no runtime records referencing an undefined category. The empty Generators category is a discovery/content gap to resolve deliberately; do not manufacture placeholder tools to make the count look complete.

## 3. Browser evidence distribution

The 512 tool IDs at `BROWSER_TESTED` are distributed as follows:

| Category | Browser-tested IDs |
|---|---:|
| Calculators | 253 |
| Converters | 142 |
| Celebrations | 93 |
| Files | 16 |
| QR & barcodes | 3 |
| Productivity | 3 |
| Developer | 1 |
| Audio | 1 |
| **Total** | **512** |

This distribution is highly uneven. The fact that 253 calculator records and 142 converter records have browser evidence does not imply that their entire catalogue surfaces have been comprehensively tested. Conversely, several major work areas have no per-tool browser status in this ledger at all.

## 4. Category inventory and audit exposure

The table below shows total runtime records, not functional-completion counts. Browser counts are included to show where the available browser evidence is concentrated.

| Category | Runtime IDs | Browser-tested |
|---|---:|---:|
| Calculators | 6,473 | 253 |
| Developer | 475 | 1 |
| Mockups | 187 | 0 |
| Image | 185 | 0 |
| Converters | 142 | 142 |
| Video | 138 | 0 |
| Creators & music | 130 | 0 |
| Social media | 125 | 0 |
| Design | 122 | 0 |
| Random & fun | 118 | 0 |
| Audio | 117 | 1 |
| Screenshots & devices | 115 | 0 |
| Marketing | 114 | 0 |
| Gaming | 111 | 0 |
| Business | 104 | 0 |
| Events | 97 | 0 |
| Web Design | 96 | 0 |
| Celebrations | 93 | 93 |
| PDF & documents | 82 | 0 |
| Personal | 78 | 0 |
| Photography | 76 | 0 |
| Career | 74 | 0 |
| E-commerce | 72 | 0 |
| Food & Cooking | 72 | 0 |
| Interactive Experiences | 72 | 0 |
| Relationships & Social | 68 | 0 |
| Travel | 67 | 0 |
| Streaming | 60 | 0 |
| Accessibility | 56 | 0 |
| Communication | 55 | 0 |
| QR & barcodes | 52 | 3 |
| Web & network | 40 | 0 |
| AI | 28 | 0 |
| Text | 25 | 0 |
| SEO & web | 21 | 0 |
| Date & time | 17 | 0 |
| Files | 16 | 16 |
| Fitness & health | 12 | 0 |
| Test data | 9 | 0 |
| Education | 8 | 0 |
| Security & privacy | 7 | 0 |
| Productivity | 5 | 3 |

## 5. Native manifest coverage is not native acceptance

The ledger reconciles the explicit manifests and execution matrix:

| Native surface | Android | iOS |
|---|---:|---:|
| Combined explicit native coverage IDs | 7,933 | 7,933 |
| Local manifest IDs | 7,067 | 7,067 |
| Backend manifest IDs | 24 | 24 |
| Per-tool native functional-test statuses | **0** | **0** |

All 10,014 runtime IDs appear exactly once in the native execution matrix; no runtime IDs are missing and no extra matrix IDs are reported. Manifest membership and matrix routing are implementation declarations. They do not prove that a given tool was built, launched, exercised, saved, permission-checked or output-validated on a real Android/iOS target.

## 6. Discovery and functional-audit priority

The next audit sequence should reflect product complexity, user impact and risk—not simply catalogue size:

1. **Developer workspaces and operations:** 14 Studios/82 declared modes plus 475 runtime Developer records. Continue per-mode checks for actual controls, syntax and boundary cases, then map each verified operation to its legacy route.
2. **Business and E-commerce:** 104 Business records across Document, Finance Metrics, Naming and Ops Studios; 72 E-commerce records. Check numeric formulas, financial assumptions, PDF exports, tax/payroll disclaimers, SKU/name collision boundaries, product/inventory workflows and persistent records.
3. **Creator and professional media:** 130 Creators, 117 Audio, 138 Video, 185 Image, 60 Streaming and 125 Social records. Verify real audio/video pipelines, file limits, provider/network behavior, metadata, export correctness, and Web versus native capability differences.
4. **Design and web production:** 122 Design, 96 Web Design, 56 Accessibility and 40 Web & network records. Verify generated code against parsers, rendered previews, contrast/focus calculations, keyboard operation and security-sensitive outputs.
5. **Documents and data:** 82 PDF & documents, 16 Files, 25 Text, 9 Test data and 28 AI records. Verify imports, malformed content, parser fallbacks, exports, privacy, resource limits and data integrity.
6. **Focused utilities at catalogue scale:** break the 6,473 calculator and 142 converter records into engine/operation families. Use shared fixtures only where the same implementation path is actually shared; never infer every formula is tested because one sibling passed.

For every tool/mode, the ledger should identify its stable ID and canonical route, implementation file and operation, visible controls, accepted inputs, validated outputs, error and boundary behavior, processing location, network/external dependencies, file limits, permissions, responsive/accessibility behavior, token/auth handling, Web/Android/iOS disposition and test provenance. Store the exact source commit SHA, workflow run/job ID and audit script; re-test after the implementation changes.

## 7. Status and limitations

This snapshot is the baseline for the next per-tool audit batch. It demonstrates that catalogue identity and route registration have been reconciled at 10,014 IDs. It also demonstrates that **10,014 of 10,014 remain short of full per-tool verification** at this snapshot. The 512 browser records are partial evidence, not a completed audit, and native manifests are not native functional tests.

The snapshot is pinned to `22fc3307cb9d09cc6f22bfb898291adf68bac25b`. It must be regenerated after the next main-branch merge and checked against the new exact source commit before its counts are presented as current. No ranking, external indexing, AI citation or store-publication outcome is inferred from this ledger.
