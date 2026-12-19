import XCTest
@testable import enV

final class CatalogCoreTests: XCTestCase {
    func testMusicDownloaderIsAvailableInTheNativeCatalogExtension() {
        let extended = catalog.includingMusicDownloader()
        XCTAssertEqual(extended.tools.filter { $0.id == "music-downloader" }.count, 1)
        XCTAssertEqual(extended.counts.total, catalog.counts.total + 1)
        XCTAssertEqual(extended.counts.active, catalog.counts.active + 1)
        let tool = extended.tools.first { $0.id == "music-downloader" }
        XCTAssertEqual(tool?.category, "audio")
        XCTAssertEqual(tool?.engine.id, "music-downloader")
        XCTAssertEqual(tool?.engine.type, "audio")
        XCTAssertEqual(extended.webSearch("Audiomack").first?.id, "music-downloader")
        XCTAssertEqual(extended.webSearch("Boomplay").first?.id, "music-downloader")
        XCTAssertEqual(extended.webSearch("YouTube Music").first?.id, "music-downloader")
    }


    func testRetiredDesignBuildSolveForToolsAreExcludedFromNativeAndRelatedDiscovery() {
        let retiredID = "math-exp-sum-business-design-build-delivery-effort-a"
        let retainedID = "math-exp-ratio-ratio-gradient-a"
        func calculator(_ id: String, _ name: String) -> Tool {
            Tool(id: id, name: name, slug: id, description: "", category: "calculators", subcategory: nil,
                 keywords: [], tags: [], icon: "Calculator", popularity: 10, featured: false,
                 clientSide: true, requiresBackend: false, requiresAuth: false, status: "active",
                 disclaimer: nil, related: [], engine: ToolEngine(type: "calculator", id: id, op: nil))
        }
        let retired = calculator(retiredID, "Design / Build — Solve for a")
        let retained = calculator(retainedID, "Gradient: Change Y / Change X — Solve for a")
        let source = Catalog(schemaVersion: 1, catalogVersion: "test",
                             counts: CatalogCounts(total: 2, active: 2, planned: 0, categories: 1),
                             categories: [], tools: [retired, retained], relatedReferenceTools: [retired])

        let native = source.nativeFacing()
        XCTAssertEqual(native.tools.map(\.id), [retainedID])
        XCTAssertFalse((native.relatedReferenceTools ?? []).contains { $0.id == retiredID })
    }

    private let catalog = Catalog(schemaVersion: 1, catalogVersion: "test", counts: CatalogCounts(total: 3, active: 2, planned: 1, categories: 1), categories: [ToolCategory(id: "text", name: "Text", description: "Text tools", blurb: "Text", icon: "Type")], tools: [
        Tool(id: "word-count", name: "Word Count", slug: "word-count", description: "Count words and characters", category: "text", subcategory: nil, keywords: ["count", "words"], tags: ["writing"], icon: "Type", popularity: 70, featured: true, clientSide: true, requiresBackend: false, requiresAuth: false, status: "active", disclaimer: nil, related: [], engine: ToolEngine(type: "text", id: "word-count", op: nil)),
        Tool(id: "case-converter", name: "Case Converter", slug: "case-converter", description: "Convert text case", category: "text", subcategory: nil, keywords: ["uppercase"], tags: ["text"], icon: "Type", popularity: 90, featured: false, clientSide: true, requiresBackend: false, requiresAuth: false, status: "active", disclaimer: nil, related: [], engine: ToolEngine(type: "text", id: "case-converter", op: nil)),
        Tool(id: "future-tool", name: "Future Tool", slug: "future-tool", description: "Planned tool", category: "text", subcategory: nil, keywords: ["future"], tags: [], icon: "Wand2", popularity: 100, featured: false, clientSide: false, requiresBackend: true, requiresAuth: false, status: "planned", disclaimer: nil, related: [], engine: ToolEngine(type: "custom", id: "future-tool", op: nil))
    ], relatedReferenceTools: nil)

    override func setUp() {
        super.setUp()
        UserDefaults.standard.removeObject(forKey: "env.favoriteToolIDs")
    }

    override func tearDown() {
        UserDefaults.standard.removeObject(forKey: "env.favoriteToolIDs")
        super.tearDown()
    }

    func testNativeCatalogActivatesQRAndEcommerceAndNamesTheReader() {
        let tools = [
            Tool(id: "qr-payload-inspector", name: "QR Payload Inspector", slug: "qr-payload-inspector", description: "Inspect a QR payload", category: "qr", subcategory: nil, keywords: ["payload"], tags: [], icon: "QrCode", popularity: 10, featured: false, clientSide: true, requiresBackend: false, requiresAuth: false, status: "active", disclaimer: nil, related: [], engine: ToolEngine(type: "qr", id: "inspect", op: nil)),
            Tool(id: "product-generator", name: "Product Generator", slug: "product-generator", description: "Create product records", category: "ecommerce", subcategory: nil, keywords: [], tags: [], icon: "ShoppingCart", popularity: 10, featured: false, clientSide: true, requiresBackend: false, requiresAuth: false, status: "planned", disclaimer: nil, related: [], engine: ToolEngine(type: "custom", id: "product-generator", op: nil)),
            Tool(id: "future-tool", name: "Future Tool", slug: "future-tool", description: "Still planned", category: "marketing", subcategory: nil, keywords: [], tags: [], icon: "Megaphone", popularity: 1, featured: false, clientSide: false, requiresBackend: true, requiresAuth: false, status: "planned", disclaimer: nil, related: [], engine: ToolEngine(type: "custom", id: "future-tool", op: nil))
        ]
        let native = Catalog(schemaVersion: 1, catalogVersion: "test", counts: CatalogCounts(total: 3, active: 1, planned: 2, categories: 3), categories: [], tools: tools, relatedReferenceTools: nil).nativeFacing()
        XCTAssertEqual(native.tools.first { $0.id == "qr-payload-inspector" }?.name, "QR & Barcode Reader")
        XCTAssertEqual(native.tools.first { $0.id == "qr-payload-inspector" }?.status, "active")
        XCTAssertEqual(native.tools.first { $0.id == "product-generator" }?.status, "active")
        XCTAssertEqual(native.tools.first { $0.id == "future-tool" }?.status, "planned")
        XCTAssertEqual(native.counts.active, 2)
        XCTAssertEqual(native.counts.planned, 1)
    }

    func testNativeSearchMatchesTheCommittedWebGoldenQueries() throws {
        let repositoryRoot = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
        let sharedCatalogURL = repositoryRoot.appendingPathComponent("apps/shared/catalog.json")
        let goldenURL = repositoryRoot.appendingPathComponent("audit/discovery/search-eval/native-golden.v1.json")
        let sharedData = try Data(contentsOf: sharedCatalogURL)
        var nativeCatalog = try JSONDecoder().decode(Catalog.self, from: sharedData).nativeFacing()
        nativeCatalog = nativeCatalog.includingMusicDownloader()
            .includingSongMetadataAnalyzer()
            .includingABook()
            .includingZipArchive()
            .includingFileWorkspaceTools()
            .includingCameraStudio()
            .includingDateTimeExtensions()

        let fixtureData = try Data(contentsOf: goldenURL)
        let fixture = try XCTUnwrap(JSONSerialization.jsonObject(with: fixtureData) as? [String: Any])
        let expectedPoolSize = try XCTUnwrap(fixture["poolSize"] as? Int)
        let actualPoolSize = nativeCatalog.webSearch("", limit: Int.max, includeRelatedReferences: true).count
        XCTAssertEqual(actualPoolSize, expectedPoolSize - 1, "iOS excludes the Web-only Scene Studio reference from native search results.");

        let cases = try XCTUnwrap(fixture["cases"] as? [[String: Any]])
        for testCase in cases {
            let query = try XCTUnwrap(testCase["query"] as? String)
            let expected = try XCTUnwrap(testCase["top10"] as? [String])
                .filter { !webOnlyNativeSearchReferenceIDs.contains($0) }
            let actual = nativeCatalog.webSearch(query, limit: 10, includeRelatedReferences: true).map(\.id)
            XCTAssertEqual(Array(actual.prefix(expected.count)), expected, "Native/Web search mismatch for query: '\(query)'")
            XCTAssertFalse(actual.contains(where: { webOnlyNativeSearchReferenceIDs.contains($0) }), "Native search must not return Web-only tools for query: '\(query)'")
        }
    }

    func testSearchIncludesDescriptionKeywordsAndTags() {
        let store = CatalogStore(catalog: catalog)
        XCTAssertEqual(store.tools(matching: "characters").first?.id, "word-count")
        XCTAssertEqual(store.tools(matching: "uppercase").first?.id, "case-converter")
        XCTAssertEqual(store.tools(matching: "writing").first?.id, "word-count")
        XCTAssertEqual(store.tools(matching: "case-converter").first?.id, "case-converter")
    }

    func testWebSearchUsesExactAndSynonymRankedMatches() {
        XCTAssertEqual(catalog.webSearch("case-converter").first?.id, "case-converter")
        XCTAssertEqual(catalog.webSearch("words").first?.id, "word-count")
        XCTAssertEqual(catalog.webSearch("").map(\.id), ["case-converter", "word-count", "future-tool"])
    }

    func testNativeAutocompleteUsesNameAndKeywordPrefixesWithoutSearchingDescriptions() {
        let store = CatalogStore(catalog: catalog)
        store.prepareSearchIndex()

        XCTAssertEqual(store.webSuggestions("case conv", limit: 8, includeRelatedReferences: true).first?.id, "case-converter")
        XCTAssertEqual(store.webSuggestions("uppercase", limit: 8, includeRelatedReferences: true).first?.id, "case-converter")
        XCTAssertTrue(store.webSuggestions("private phrase", limit: 8, includeRelatedReferences: true).isEmpty)
        XCTAssertEqual(store.webSearch("case-converter", limit: Int.max, includeRelatedReferences: true).first?.id, "case-converter")
    }

    func testAccessibilityDiscoveryUsesEightStudiosAndPreservesLegacyIDs() {
        let ids = ["contrast-checker", "alt-text-checker", "focus-state-checker", "text-readability-checker", "aria-checker", "motion-checker", "keyboard-navigation-checker", "form-checker"]
        let sources = ids.map { id in
            Tool(id: id, name: id, slug: id, description: "", category: "accessibility", subcategory: nil, keywords: [], tags: [], icon: "Accessibility", popularity: 10, featured: false, clientSide: true, requiresBackend: false, requiresAuth: false, status: "active", disclaimer: nil, related: [], engine: ToolEngine(type: "custom", id: id, op: nil))
        }
        let sut = Catalog(schemaVersion: 1, catalogVersion: "test", counts: catalog.counts, categories: catalog.categories, tools: sources, relatedReferenceTools: nil)
        let studios = sut.webSearch("", includeRelatedReferences: true).filter { $0.category == "accessibility" }
        XCTAssertEqual(studios.count, 8)
        XCTAssertEqual(Set(studios.map(\.id)).count, 8)
        XCTAssertEqual(sut.webSearch("focus ring", includeRelatedReferences: true).first?.id, "focus-state-checker")
        XCTAssertEqual(sut.accessibilityStudio(for: "focus-state-generator")?.id, "focus-state-checker")
        XCTAssertEqual(sut.relatedTools(for: studios.first(where: { $0.id == "aria-checker" })!, limit: 20).filter { $0.category == "accessibility" }.count, 7)
    }

    func testDeveloperCategoryProjectsFourteenNativeStudiosAndPreservesLegacyTools() {
        let sourceIDs = Array(Set(nativeDeveloperStudioSpecs.map(\.sourceID))).sorted()
        let sources = sourceIDs.map { id in
            Tool(id: id, name: id, slug: id, description: "source", category: "developer", subcategory: nil, keywords: [], tags: [], icon: "Code", popularity: 10, featured: false, clientSide: true, requiresBackend: false, requiresAuth: false, status: "active", disclaimer: nil, related: [], engine: ToolEngine(type: "developer", id: id, op: id))
        }
        let sut = Catalog(schemaVersion: 1, catalogVersion: "test", counts: catalog.counts, categories: catalog.categories, tools: sources, relatedReferenceTools: nil)
        let studios = sut.developerStudioTools()
        XCTAssertEqual(studios.count, 14)
        XCTAssertEqual(Set(studios.map(\.id)).count, 14)
        XCTAssertTrue(nativeDeveloperStudioSpecs.contains(where: { $0.id == "the-world-lab" }))
        XCTAssertTrue(studios.allSatisfy { $0.engine.type == "developer" })
        XCTAssertEqual(studios.first(where: { $0.id == "devops-studio" })?.engine.op, "developer-gitignore-generator")
        XCTAssertEqual(sut.webSearch("", includeRelatedReferences: true).filter { $0.tags.contains("developer-studio") }.count, 14)
        XCTAssertEqual(sut.tools.first(where: { $0.id == "json-formatter" })?.id, "json-formatter")
        XCTAssertTrue(nativeDeveloperStudioSpecs.first(where: { $0.id == "json-studio" })?.modes.contains(where: { $0.key == "schema" }) == true)
        XCTAssertTrue(nativeDeveloperStudioSpecs.first(where: { $0.id == "markup-studio" })?.modes.contains(where: { $0.key == "samples" }) == true)
        XCTAssertEqual(sut.developerModeForLegacySlug("json-diff"), "diff")
        XCTAssertEqual(sut.developerModeForLegacySlug("file-hash-calculator"), "file")
        XCTAssertEqual(sut.developerModeForLegacySlug("developer-dockerfile-helper"), "dockerfile")
        XCTAssertTrue(nativeDeveloperStudioSpecs.first(where: { $0.id == "ux-ui-studio" })?.modes.contains(where: { $0.key == "icons" }) == true)
        XCTAssertTrue(nativeDeveloperStudioSpecs.first(where: { $0.id == "ux-ui-studio" })?.modes.contains(where: { $0.key == "presets" }) == true)
        let legacyHash = Tool(id: "sha256-hash", name: "SHA-256", slug: "sha256-hash", description: "", category: "developer", subcategory: nil, keywords: [], tags: [], icon: "Code", popularity: 1, featured: false, clientSide: true, requiresBackend: false, requiresAuth: false, status: "active", disclaimer: nil, related: [], engine: ToolEngine(type: "codec", id: "sha256-hash", op: nil))
        let legacySample = Tool(id: "lorem-ipsum-generator", name: "Lorem Ipsum", slug: "lorem-ipsum-generator", description: "", category: "developer", subcategory: nil, keywords: [], tags: [], icon: "Code", popularity: 1, featured: false, clientSide: true, requiresBackend: false, requiresAuth: false, status: "active", disclaimer: nil, related: [], engine: ToolEngine(type: "generator", id: "lorem-ipsum-generator", op: nil))
        XCTAssertEqual(sut.developerStudio(forLegacyTool: legacyHash)?.id, "hash-studio")
        XCTAssertEqual(sut.developerStudio(forLegacyTool: legacySample)?.id, "markup-studio")
        XCTAssertNil(sut.developerStudio(forLegacyTool: studios[0]))
    }

    func testABookRuntimeExtensionIsUniqueAndSearchable() {
        let base = Catalog(
            schemaVersion: 1,
            catalogVersion: "test",
            counts: CatalogCounts(total: 0, active: 0, planned: 0, categories: 1),
            categories: [],
            tools: [],
            relatedReferenceTools: nil
        )
        let catalog = base.includingABook()
        XCTAssertEqual(catalog.tools.filter { $0.id == "a-book" }.count, 1)
        XCTAssertEqual(catalog.counts.total, 1)
        XCTAssertEqual(catalog.counts.active, 1)
        XCTAssertEqual(catalog.tools.first?.category, "productivity")
        XCTAssertEqual(catalog.tools.first?.engine.id, "a-book")
        XCTAssertEqual(catalog.tools.first?.related, ["pdf-merger", "pdf-splitter", "pdf-text-extractor"])
        XCTAssertEqual(catalog.includingABook().tools.filter { $0.id == "a-book" }.count, 1)
        XCTAssertEqual(catalog.webSearch("A book").first?.id, "a-book")
    }

    func testZipArchiveRuntimeExtensionUsesOnlyResolvableRelatedTools() {
        let base = Catalog(
            schemaVersion: 1,
            catalogVersion: "test",
            counts: CatalogCounts(total: 0, active: 0, planned: 0, categories: 1),
            categories: [],
            tools: [],
            relatedReferenceTools: nil
        )
        let catalog = base.includingZipArchive()
        let zip = try! XCTUnwrap(catalog.tools.first { $0.id == "zip-any-file" })
        XCTAssertEqual(zip.related, ["file-to-txt", "file-organizer", "file-compare"])
        XCTAssertTrue(zip.related.allSatisfy { id in catalog.displayTool(for: id) != nil })
        XCTAssertEqual(catalog.includingZipArchive().tools.filter { $0.id == "zip-any-file" }.count, 1)
    }

    func testCameraStudioRuntimeExtensionIsUniqueAndSearchable() {
        let base = Catalog(
            schemaVersion: 1,
            catalogVersion: "test",
            counts: CatalogCounts(total: 0, active: 0, planned: 0, categories: 1),
            categories: [],
            tools: [],
            relatedReferenceTools: nil
        )
        let catalog = base.includingCameraStudio()
        XCTAssertEqual(catalog.tools.filter { $0.id == "camera-studio" }.count, 1)
        XCTAssertEqual(catalog.counts.total, 1)
        XCTAssertEqual(catalog.counts.active, 1)
        XCTAssertEqual(catalog.tools.first?.category, "photography")
        XCTAssertEqual(catalog.tools.first?.engine.type, "custom")
        XCTAssertEqual(catalog.includingCameraStudio().tools.filter { $0.id == "camera-studio" }.count, 1)
        XCTAssertEqual(catalog.webSearch("camera studio").first?.id, "camera-studio")
    }

    func testRelatedToolsExcludePlannedAndFillFromCategoryAlphabetically() {
        let current = Tool(id: "current", name: "Current", slug: "current", description: "", category: "text", subcategory: nil, keywords: [], tags: [], icon: "Type", popularity: 0, featured: false, clientSide: true, requiresBackend: false, requiresAuth: false, status: "active", disclaimer: nil, related: ["word-count", "future-tool"], engine: ToolEngine(type: "text", id: "current", op: nil))
        let testCatalog = Catalog(schemaVersion: 1, catalogVersion: "test", counts: catalog.counts, categories: catalog.categories, tools: catalog.tools + [current], relatedReferenceTools: nil)

        XCTAssertEqual(testCatalog.relatedTools(for: current).map(\.id), ["word-count", "case-converter"])
    }


    func testRelatedToolsResolveOrdinaryAndWebOnlyCatalogDestinations() {
        func makeTool(_ id: String, _ category: String, related: [String] = []) -> Tool {
            Tool(
                id: id, name: id, slug: id, description: "", category: category,
                subcategory: nil, keywords: [], tags: [], icon: "Network", popularity: 10,
                featured: false, clientSide: true, requiresBackend: false, requiresAuth: false,
                status: "active", disclaimer: nil, related: related,
                engine: ToolEngine(type: "custom", id: id, op: nil)
            )
        }
        let current = makeTool("current", "network", related: ["connection-info", "word-count"])
        let connectionInfo = makeTool("connection-info", "network")
        let wordCount = makeTool("word-count", "network")
        let source = Catalog(
            schemaVersion: 1, catalogVersion: "test",
            counts: CatalogCounts(total: 3, active: 3, planned: 0, categories: 1),
            categories: [],
            tools: [current, connectionInfo, wordCount],
            relatedReferenceTools: nil
        )
        let native = source.nativeFacing()
        let nativeCurrent = try! XCTUnwrap(native.tools.first { $0.id == "current" })

        XCTAssertFalse(native.tools.contains { $0.id == "connection-info" })
        XCTAssertTrue((native.relatedReferenceTools ?? []).contains { $0.id == "connection-info" })
        XCTAssertEqual(
            native.relatedTools(for: nativeCurrent, limit: 2).map(\.id),
            ["connection-info", "word-count"]
        )
    }

    func testRelatedToolsRemoveSelfAndDuplicatesAndCanonicalizeAccessibilityAliases() {
        let source = Tool(
            id: "contrast-checker", name: "Contrast Checker", slug: "contrast-checker",
            description: "", category: "accessibility", subcategory: nil, keywords: [], tags: [],
            icon: "Accessibility", popularity: 0, featured: false, clientSide: true,
            requiresBackend: false, requiresAuth: false, status: "active", disclaimer: nil,
            related: [], engine: ToolEngine(type: "custom", id: "contrast-checker", op: nil)
        )
        let current = Tool(
            id: "current", name: "Current", slug: "current", description: "", category: "text",
            subcategory: nil, keywords: [], tags: [], icon: "Type", popularity: 0, featured: false,
            clientSide: true, requiresBackend: false, requiresAuth: false, status: "active",
            disclaimer: nil,
            related: ["current", "word-count", "word-count", "contrast-checker", "case-converter", "future-tool"],
            engine: ToolEngine(type: "text", id: "current", op: nil)
        )
        let testCatalog = Catalog(
            schemaVersion: 1, catalogVersion: "test", counts: catalog.counts,
            categories: catalog.categories, tools: catalog.tools + [source, current],
            relatedReferenceTools: nil
        )

        XCTAssertEqual(
            testCatalog.relatedTools(for: current, limit: 10).map(\.id),
            ["word-count", "contrast-checker", "case-converter"]
        )
        XCTAssertEqual(testCatalog.relatedTools(for: current, limit: 0), [])
        XCTAssertEqual(testCatalog.relatedTools(for: current, limit: -1), [])
    }

    func testToolEnginePreservesUnknownConfigurationValues() throws {
        let data = Data(#"{"type":"calculator","formula":"body-mass-index","precision":2,"options":["metric"]}"#.utf8)
        let engine = try JSONDecoder().decode(ToolEngine.self, from: data)
        XCTAssertEqual(engine.type, "calculator")
        XCTAssertEqual(engine.configuration["formula"], .string("body-mass-index"))
        XCTAssertEqual(engine.configuration["precision"], .number(2))
        XCTAssertEqual(engine.configuration["options"], .array([.string("metric")]))
    }

    func testNativeDisclaimerTextMatchesCanonicalWebCopy() {
        let tool = Tool(id: "health", name: "Health", slug: "health", description: "", category: "fitness", subcategory: nil, keywords: [], tags: [], icon: "Heart", popularity: 0, featured: false, clientSide: true, requiresBackend: false, requiresAuth: false, status: "active", disclaimer: "health", related: [], engine: ToolEngine(type: "calculator", id: "health", op: nil))
        XCTAssertEqual(tool.nativeDisclaimerText, "Estimates only — not medical advice.")
    }

    func testCategoryFilterAndPopularityOrdering() {
        let store = CatalogStore(catalog: catalog)
        XCTAssertEqual(store.tools(category: "text").map(\.id), ["case-converter", "word-count", "future-tool"])
        XCTAssertTrue(store.tools(category: "missing").isEmpty)
    }

    func testFavoritesTogglePersistsInStore() {
        let store = CatalogStore(catalog: catalog)
        let tool = catalog.tools[0]
        store.toggleFavorite(tool)
        XCTAssertTrue(store.isFavorite(tool))
        XCTAssertTrue(CatalogStore(catalog: catalog).isFavorite(tool))
        store.toggleFavorite(tool)
        XCTAssertFalse(store.isFavorite(tool))
    }

    func testNativeCopyRewritesWebsiteLanguageAndDropsWebRuntimeTools() throws {
        XCTAssertEqual(NativeCopy.text("Encode text to Base64 locally in your browser."), "Encode text to Base64 locally on this device.")
        XCTAssertEqual(NativeCopy.text("Requires a headless browser on a server."), "Requires a headless browser on a server.")
        XCTAssertEqual(NativeCopy.text("Place a screenshot inside a Chrome Browser frame. Processed locally."), "Place a screenshot inside a Chrome Browser frame. Processed locally.")
        XCTAssertEqual(NativeCopy.text("Parse a user-agent string into browser, OS, and device hints."), "Parse a user-agent string into browser, OS, and device hints.")
        let json = Data("""
        {"schemaVersion":1,"catalogVersion":"test","counts":{"total":2,"active":2,"planned":0,"categories":1},"categories":[{"id":"network","name":"Network","description":"All in the browser","blurb":"in-browser checks","icon":"Globe"}],"tools":[{"id":"json-formatter","name":"JSON Formatter","slug":"json-formatter","description":"Pretty-print JSON entirely in your browser.","category":"network","keywords":[],"tags":[],"icon":"Code2","popularity":1,"featured":false,"clientSide":true,"requiresBackend":false,"requiresAuth":false,"status":"active","related":[],"engine":{"type":"developer","id":"json-formatter"}},{"id":"connection-info","name":"Browser Connection Info","slug":"connection-info","description":"Show browser-exposed online status.","category":"network","keywords":["browser"],"tags":[],"icon":"Globe","popularity":1,"featured":false,"clientSide":true,"requiresBackend":false,"requiresAuth":false,"status":"active","related":[],"engine":{"type":"network","id":"connection-info"}}]}
        """.utf8)
        let catalog = try JSONDecoder().decode(Catalog.self, from: json).nativeFacing()
        XCTAssertEqual(catalog.tools.map(\.id), ["json-formatter"])
        XCTAssertEqual(catalog.tools.first?.description, "Pretty-print JSON entirely on this device.")
        XCTAssertEqual(catalog.categories.first?.description, "All on this device")
        XCTAssertEqual(catalog.categories.first?.blurb, "on-device checks")
        XCTAssertTrue(NativeCopy.isWebRuntimeOnly("webcodecs-audio-checker"))
    }

    func testABookPDFPageSelectionPreservesOrderAndRejectsDuplicates() throws {
        XCTAssertEqual(try parseABookPageSelection("3,1-2", pageCount: 4), [3, 1, 2])
        XCTAssertThrowsError(try parseABookPageSelection("1-3,3", pageCount: 4))
        XCTAssertThrowsError(try parseABookPageSelection("1-5", pageCount: 4))
        XCTAssertThrowsError(try parseABookPageSelection("", pageCount: 4))
    }

    func testABookPDFSplitGroupsPreservePartOrderAndRejectCrossPartDuplicates() throws {
        XCTAssertEqual(try parseABookPageGroups("3,1;4-5", pageCount: 5), [[3, 1], [4, 5]])
        XCTAssertThrowsError(try parseABookPageGroups("1-3;3-4", pageCount: 5))
        XCTAssertThrowsError(try parseABookPageGroups("1-3", pageCount: 5))
        XCTAssertThrowsError(try parseABookPageGroups("1-6;7-8", pageCount: 5))
    }


    func testCommunicationCalendarExportUsesValidatedLocalTimeAndRFC5545Escaping() throws {
        let ics = try NativeCommunicationEngine.calendarICS("meeting-builder", values: [
            "subject": "Roadmap, review; draft",
            "date": "2026-11-05T10:00",
            "timezone": "Africa/Lagos",
            "duration": "45",
            "place": "Room A",
            "details": "First line\nSecond line"
        ])
        XCTAssertTrue(ics.contains("VERSION:2.0"))
        XCTAssertTrue(ics.contains("SUMMARY:Roadmap\\, review\\; draft"))
        XCTAssertTrue(ics.contains("DESCRIPTION:First line\\nSecond line"))
        XCTAssertTrue(ics.contains("DTSTART:20261105T090000Z"))
        XCTAssertTrue(ics.contains("DTEND:20261105T094500Z"))
        XCTAssertTrue(ics.contains("BEGIN:VALARM"))
        for line in ics.components(separatedBy: "\r\n").filter({ !$0.isEmpty }) {
            XCTAssertLessThanOrEqual(line.lengthOfBytes(using: .utf8), 75)
        }
    }

    func testCommunicationCalendarRejectsDaylightSavingGapsAndRepeatedTimes() {
        XCTAssertThrowsError(try NativeCommunicationEngine.calendarICS("meeting-builder", values: [
            "date": "2026-03-08T02:30", "timezone": "America/New_York", "duration": "30"
        ]))
        XCTAssertThrowsError(try NativeCommunicationEngine.calendarICS("meeting-builder", values: [
            "date": "2026-11-01T01:30", "timezone": "America/New_York", "duration": "30"
        ]))
    }

    func testCommunicationInvitationRequiresRsvpBeforeEvent() {
        XCTAssertThrowsError(try NativeCommunicationEngine.calendarICS("invitation-builder", values: [
            "date": "2026-11-05T10:00", "rsvpBy": "2026-11-05T10:00", "timezone": "Africa/Lagos"
        ]))
    }

    func testCommunicationGsm7AlternativePreservesOriginalAndNormalizesSmartPunctuation() {
        let original = "“Price”—it’s ready… now"
        let safe = NativeCommunicationEngine.gsm7Alternative(original)
        XCTAssertEqual(safe, "\"Price\"-it's ready... now")
        XCTAssertEqual(NativeCommunicationEngine.smsMetrics(safe).encoding, "GSM-7")
        XCTAssertNotEqual(original, safe)
    }

    func testCommunicationEmailChecksDuplicateRecipientsAcrossToCcAndBcc() {
        let values = [
            "email": "alex@example.com",
            "subject": "Update",
            "details": "The plan is ready.",
            "cc": "team@example.com; Alex@example.com",
            "bcc": "hidden@example.com"
        ]
        let output = NativeCommunicationEngine.generate("email-builder", values: values)
        let checks = NativeCommunicationEngine.checks("email-builder", values: values, output: output).joined(separator: " ")
        XCTAssertTrue(checks.contains("more than once across To, Cc and Bcc"))
    }

    func testCommunicationEmailHeadersCannotInjectAdditionalHeaders() {
        let values = [
            "email": "alex@example.com",
            "subject": "Update\r\nBcc: victim@example.com",
            "details": "The plan is ready."
        ]
        let output = NativeCommunicationEngine.generate("email-builder", values: values)
        XCTAssertFalse(output.contains("\r\nBcc: victim@example.com"))
        let checks = NativeCommunicationEngine.checks("email-builder", values: values, output: output).joined(separator: " ")
        XCTAssertTrue(checks.contains("control characters"))
    }


    func testCommunicationCalendarUIDIsStableAndPortableAcrossPlatforms() throws {
        let ics = try NativeCommunicationEngine.calendarICS("meeting-builder", values: [
            "subject": "Roadmap, review; draft",
            "date": "2026-11-05T10:00",
            "timezone": "Africa/Lagos",
            "duration": "45"
        ])
        XCTAssertTrue(ics.contains("UID:8734b83babcc1f0d@envtools.store"))
    }


    func testRelatedToolsPreferTaskMatchesAcrossNameKeywordsAndSubcategory() {
        func tool(_ id: String, _ name: String, _ category: String, _ subcategory: String, _ keywords: [String], _ tags: [String]) -> Tool {
            Tool(
                id: id, name: name, slug: id, description: name, category: category, subcategory: subcategory,
                keywords: keywords, tags: tags, icon: "Folder", popularity: 10, featured: false,
                clientSide: true, requiresBackend: false, requiresAuth: false, status: "active",
                disclaimer: nil, related: [], engine: ToolEngine(type: "custom", id: id, op: nil)
            )
        }
        let source = tool("file-search", "File Search", "files", "File workspace",
                          ["search files", "find folders", "documents"], ["search", "files", "local"])
        let compare = tool("file-compare", "File & Folder Compare", "files", "File workspace",
                           ["compare files", "folders", "documents"], ["files", "folders", "compare"])
        let organize = tool("file-organizer", "File Organizer", "files", "File workspace",
                            ["organize files", "folders", "documents"], ["files", "folders", "organize"])
        let unrelated = tool("text-counter", "Text Counter", "text", "Text analysis",
                             ["documents"], ["text"])
        let sut = Catalog(
            schemaVersion: 1,
            catalogVersion: "related-semantic-test",
            counts: CatalogCounts(total: 4, active: 4, planned: 0, categories: 2),
            categories: [],
            tools: [source, compare, organize, unrelated],
            relatedReferenceTools: nil
        )

        let recommendations = sut.relatedTools(for: source, limit: 2).map(\.id)
        XCTAssertEqual(Set(recommendations), Set(["file-compare", "file-organizer"]))
    }


    func testNativeOnlinePriceApprovalIsIndependentFromOfflineAllowanceCohort() {
        let reviewedOnlinePrices: Set<String> = ["premium-video-renderer", "ai-studio"]
        XCTAssertTrue(NativeAdsPolicy.hasApprovedTokenPrice("premium-video-renderer", approvedToolIDs: reviewedOnlinePrices))
        XCTAssertTrue(NativeAdsPolicy.hasApprovedTokenPrice("ai-studio", approvedToolIDs: reviewedOnlinePrices))
        XCTAssertFalse(NativeAdsPolicy.hasApprovedTokenPrice("premium-video-renderer", approvedToolIDs: []))
        XCTAssertFalse(NativeAdsPolicy.hasApprovedTokenPrice("../wallet", approvedToolIDs: reviewedOnlinePrices))
    }

    func testNativeAdEligibilityExcludesStudioLabSandboxAndPremiumFrontierTools() {
        func adTool(
            id: String = "video-settings",
            name: String = "Video Settings",
            description: String = "Configure local playback settings.",
            category: String = "video",
            tags: [String] = [],
            keywords: [String] = [],
            status: String = "active"
        ) -> Tool {
            Tool(
                id: id, name: name, slug: id, description: description, category: category,
                subcategory: nil, keywords: keywords, tags: tags, icon: "Video",
                popularity: 0, featured: false, clientSide: true, requiresBackend: false,
                requiresAuth: false, status: status, disclaimer: nil, related: [],
                engine: ToolEngine(type: "video", id: id, op: nil)
            )
        }

        XCTAssertTrue(NativeAdsPolicy.requiresMonetizedAccess(adTool()))
        XCTAssertFalse(NativeAdsPolicy.requiresMonetizedAccess(adTool(status: "planned")))
        XCTAssertTrue(NativeAdsPolicy.isAdEligibleTool(adTool()))
        for category in ["health", "finance", "earnings", "fitness", "personal", "developer", "accessibility", "files", "audio", "video"] {
            XCTAssertTrue(NativeAdsPolicy.isAdEligibleTool(adTool(category: category)), "Unexpected ad exclusion for \(category)")
        }
        XCTAssertFalse(NativeAdsPolicy.isAdEligibleTool(adTool(category: "studio")))
        XCTAssertFalse(NativeAdsPolicy.isAdEligibleTool(adTool(category: "labs")))
        XCTAssertFalse(NativeAdsPolicy.isAdEligibleTool(adTool(id: "the-world-lab", name: "World Lab", category: "interactive")))
        XCTAssertFalse(NativeAdsPolicy.isAdEligibleTool(adTool(id: "ux-ui-studio", name: "UI/UX Studio", category: "developer")))
        XCTAssertFalse(NativeAdsPolicy.isAdEligibleTool(adTool(id: "ai-image-generator", name: "AI Image Generator", category: "image")))
        XCTAssertFalse(NativeAdsPolicy.isAdEligibleTool(adTool(description: "A sandbox for local experiments.")))
        XCTAssertFalse(NativeAdsPolicy.isAdEligibleTool(adTool(description: "A high-end video renderer.")))
        XCTAssertFalse(NativeAdsPolicy.isAdEligibleTool(adTool(description: "Premium video processing.")))
        XCTAssertFalse(NativeAdsPolicy.isAdEligibleTool(adTool(tags: ["frontier"])))
        XCTAssertFalse(NativeAdsPolicy.isAdEligibleTool(adTool(keywords: ["frontier model"])))
    }

}
