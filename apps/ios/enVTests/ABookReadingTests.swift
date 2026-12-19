import XCTest
@testable import enV

final class ABookReadingTests: XCTestCase {
    func testPreferencesAreClampedAndUnknownValuesFallBack() {
        let parsed = ABookReadingPrefs.fromJSON("{\"theme\":\"neon\",\"font\":\"mono\",\"size\":400,\"lineHeight\":-3,\"margin\":\"huge\"}")
        XCTAssertEqual(parsed.theme, .paper)
        XCTAssertEqual(parsed.font, .mono)
        XCTAssertEqual(parsed.size, 30)
        XCTAssertEqual(parsed.lineHeight, 1.3, accuracy: 0.0001)
        XCTAssertEqual(parsed.margin, .normal)
        XCTAssertEqual(ABookReadingPrefs.fromJSON(nil), ABookReadingPrefs())
        XCTAssertEqual(ABookReadingPrefs.fromJSON("{not json"), ABookReadingPrefs())
    }

    func testPreferencesRoundTripThroughJSON() {
        let prefs = ABookReadingPrefs(theme: .sepia, font: .easy, size: 20, lineHeight: 1.85, margin: .wide)
        XCTAssertEqual(ABookReadingPrefs.fromJSON(prefs.jsonString()), prefs)
    }

    func testRememberedPDFPagesAreBoundedAndValidated() {
        var json: String? = nil
        XCTAssertEqual(ABookReadingPageMemory.recall(json: json, key: "a"), 1)
        json = ABookReadingPageMemory.remember(json: json, key: "a", page: 7)
        XCTAssertEqual(ABookReadingPageMemory.recall(json: json, key: "a"), 7)
        XCTAssertEqual(ABookReadingPageMemory.remember(json: json, key: "a", page: 0), json)
        for index in 0..<260 { json = ABookReadingPageMemory.remember(json: json, key: "pdf-" + String(index), page: index + 1) }
        XCTAssertEqual(ABookReadingPageMemory.recall(json: json, key: "pdf-259"), 260)
        XCTAssertEqual(ABookReadingPageMemory.recall(json: json, key: "pdf-0"), 1)
        let data = (json ?? "[]").data(using: .utf8) ?? Data()
        let array = (try? JSONSerialization.jsonObject(with: data)) as? [Any]
        XCTAssertLessThanOrEqual(array?.count ?? 0, 200)
        XCTAssertEqual(ABookReadingLogic.clampPage(99, pageCount: 10), 10)
        XCTAssertEqual(ABookReadingLogic.clampPage(-4, pageCount: 10), 1)
        XCTAssertEqual(ABookReadingLogic.clampPage(3, pageCount: 0), 1)
    }

    func testHighlightTogglingWrapsUnwrapsAndIgnoresEmptySelections() {
        let body = "Read this carefully today."
        let wrapped = ABookReadingLogic.toggleHighlight(body: body, location: 5, length: 15)
        XCTAssertEqual(wrapped.body, "Read ==this carefully== today.")
        XCTAssertTrue(wrapped.changed)
        XCTAssertEqual(ABookReadingLogic.toggleHighlight(body: wrapped.body, location: 7, length: 14).body, body)
        XCTAssertEqual(ABookReadingLogic.toggleHighlight(body: wrapped.body, location: 5, length: 19).body, body)
        XCTAssertFalse(ABookReadingLogic.toggleHighlight(body: body, location: 4, length: 0).changed)
        XCTAssertFalse(ABookReadingLogic.toggleHighlight(body: body, location: 4, length: 1).changed)
        XCTAssertEqual(ABookReadingLogic.toggleHighlight(body: "a == b", location: 0, length: 6).body, "==a  b==")
    }

    func testMultiLineHighlightsAreWrappedPerLine() {
        XCTAssertEqual(ABookReadingLogic.toggleHighlight(body: "one\n\ntwo", location: 0, length: 8).body, "==one==\n\n==two==")
    }

    func testQuotesCarryASourceAndPageAndAppendCleanly() {
        let quote = ABookReadingLogic.quoteMarkdown("First line\nwraps here.\n\nSecond paragraph.", name: "My *Book*.pdf", page: 12)
        XCTAssertEqual(quote, "> First line wraps here.\n>\n> Second paragraph.\n>\n> — *My Book.pdf, p. 12*")
        XCTAssertEqual(ABookReadingLogic.quoteMarkdown("   ", name: nil, page: 1), "")
        XCTAssertEqual(ABookReadingLogic.appendQuote("Notes", "> q"), "Notes\n\n> q\n")
        XCTAssertEqual(ABookReadingLogic.appendQuote("", "> q"), "> q\n")
        XCTAssertEqual(ABookReadingLogic.appendQuote("keep", ""), "keep")
    }

    func testAnnotationsAreExtractedAndExportedAsMarkdown() {
        let body = [
            "Intro with ==a key idea== and ==second one==.",
            "",
            ABookReadingLogic.quoteMarkdown("Quoted passage.", name: "Paper.pdf", page: 3),
            "",
            "```",
            "==not a highlight inside code==",
            "```",
            "a = b == c == d"
        ].joined(separator: "\n")
        let found = ABookReadingLogic.extractAnnotations(body)
        XCTAssertEqual(found.highlights, ["a key idea", "second one"])
        XCTAssertEqual(found.quotes, [ABookQuote(text: "Quoted passage.", attribution: "Paper.pdf, p. 3")])
        XCTAssertEqual(ABookReadingLogic.countAnnotations(body), 3)
        let markdown = ABookReadingLogic.buildAnnotationsMarkdown(title: "Reading log", notebook: "Study", body: body)
        XCTAssertTrue(markdown.hasPrefix("# Annotations — Reading log\n\nNotebook: Study\n\n## Highlights\n\n- a key idea\n- second one\n"))
        XCTAssertTrue(markdown.contains("> Quoted passage.\n>\n> — *Paper.pdf, p. 3*"))
        let empty = ABookReadingLogic.buildAnnotationsMarkdown(title: "", notebook: "", body: "plain")
        XCTAssertTrue(empty.contains("_No highlights yet._") && empty.contains("_No quotes yet._"))
    }

    func testMarkdownParsingBuildsBlocksAndKeepsUnsafeLinksAsText() {
        let blocks = ABookReadingLogic.parseBlocks("# Title\nSome **bold**, *italic*, ==marked== and `code`.\n\n- [x] done\n- [ ] todo\n\n1. first\n2. second\n\n> quoted\n\n---\n<script>alert(1)</script>")
        XCTAssertEqual(blocks.count, 7)
        if case .list(let ordered, let items) = blocks[2] {
            XCTAssertFalse(ordered)
            XCTAssertEqual(items.map { $0.checked }, [true, false])
        } else { XCTFail("expected a task list") }
        if case .list(let ordered, _) = blocks[3] { XCTAssertTrue(ordered) } else { XCTFail("expected an ordered list") }
        if case .quote = blocks[4] {} else { XCTFail("expected a quote") }
        XCTAssertEqual(blocks[5], .rule)
        XCTAssertEqual(blocks[6], .paragraph([.plain("<script>alert(1)</script>")]))

        let links = ABookReadingLogic.parseInline("[ok](https://example.com) [bad](javascript:alert(1)) [mail](mailto:a@b.co)")
        var hrefs: [String] = []
        for node in links { if case .link(let href, _) = node { hrefs.append(href) } }
        XCTAssertEqual(hrefs, ["https://example.com", "mailto:a@b.co"])
        XCTAssertEqual(ABookReadingLogic.parseInline("snake_case_name stays"), [.plain("snake_case_name stays")])
        XCTAssertEqual(ABookReadingLogic.blocksToPlainText(ABookReadingLogic.parseBlocks("# Hi\n\nA ==b== **c**")), "Hi\n\nA b c")
    }

    func testMarkdownParsingStaysBoundedOnHostileInput() {
        let started = Date()
        _ = ABookReadingLogic.parseBlocks(String(repeating: "*", count: 50_000))
        _ = ABookReadingLogic.parseBlocks("[a](" + String(repeating: "(", count: 100) + String(repeating: "x", count: 10))
        _ = ABookReadingLogic.parseBlocks(String(repeating: ">", count: 500) + " deep")
        XCTAssertLessThan(Date().timeIntervalSince(started), 10)
    }

    func testSpeechTextIsSplitIntoSentenceSizedChunks() {
        XCTAssertEqual(ABookReadingLogic.splitForSpeech("One. Two! Three?"), ["One.", "Two!", "Three?"])
        XCTAssertEqual(ABookReadingLogic.splitForSpeech("   "), [])
        let long = String(repeating: "word ", count: 120)
        let chunks = ABookReadingLogic.splitForSpeech(long, maxLength: 80)
        XCTAssertGreaterThan(chunks.count, 1)
        XCTAssertTrue(chunks.allSatisfy { $0.count <= 80 })
        XCTAssertEqual(chunks.joined(separator: " "), long.trimmingCharacters(in: .whitespaces))
    }
}
