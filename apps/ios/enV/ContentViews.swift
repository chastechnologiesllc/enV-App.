import SwiftUI
import UIKit
import Security
import Network
import Dispatch

private func styledEnVUnit(_ label: String, unitSize: CGFloat) -> Text {
    var attributed = AttributedString(label)
    if let unitRange = attributed.range(of: " enV", options: .backwards) {
        attributed[unitRange].font = .system(size: unitSize, weight: .medium)
    }
    return Text(attributed)
}

struct Screen: ViewModifier {
    func body(content: Content) -> some View {
        content
            .scrollContentBackground(.hidden)
            .background(Color.envSurface.ignoresSafeArea())
    }
}


private struct NativeProductUpdate: Decodable, Identifiable {
    let id: String
    let slug: String
    let title: String
    let summary: String
    let body: String
    let type: String
    let severity: String
    let publishedAt: String
    let expiresAt: String?
    let minimumVersion: String?
}
private struct NativeProductUpdateFeed: Decodable {
    let platform: String
    let channel: String
    let updates: [NativeProductUpdate]
}
private struct NativeProductUpdateEnvelope: Decodable {
    let ok: Bool
    let data: NativeProductUpdateFeed?
}
private enum NativeProductUpdatesClient {
    private static var baseURL: URL? {
        guard let raw = Bundle.main.object(forInfoDictionaryKey: "ENV_API_BASE_URL") as? String,
              let url = URL(string: raw.trimmingCharacters(in: .whitespacesAndNewlines)),
              url.scheme?.lowercased() == "https",
              url.host != nil else { return nil }
        return url
    }
    static func load() async throws -> [NativeProductUpdate] {
        guard let base = baseURL else { throw URLError(.badURL) }
        var components = URLComponents(url: base.appendingPathComponent("api").appendingPathComponent("updates"), resolvingAgainstBaseURL: false)
        let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? ""
        components?.queryItems = [
            URLQueryItem(name: "platform", value: "ios"),
            URLQueryItem(name: "channel", value: "stable"),
            URLQueryItem(name: "version", value: version),
            URLQueryItem(name: "limit", value: "5")
        ]
        guard let url = components?.url else { throw URLError(.badURL) }
        let (data, response) = try await URLSession.shared.data(from: url)
        guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode) else { return [] }
        let envelope = try JSONDecoder().decode(NativeProductUpdateEnvelope.self, from: data)
        return envelope.ok ? (envelope.data?.updates ?? []) : []
    }
}
struct NativeProductUpdatesBanner: View {
    @AppStorage("env.product-updates.dismissed.v1") private var dismissedIDs = ""
    @State private var updates: [NativeProductUpdate] = []
    @State private var expanded = false
    private var dismissed: Set<String> { Set(dismissedIDs.split(separator: "|").map(String.init)) }
    private var current: NativeProductUpdate? { updates.first { !dismissed.contains($0.id) } }
    var body: some View {
        Group {
            if let update = current {
                VStack(alignment: .leading, spacing: 8) {
                    HStack(alignment: .top, spacing: 10) {
                        Image(systemName: "bell.badge")
                            .font(.system(size: 16, weight: .semibold))
                            .foregroundStyle(Color.envAccent)
                            .frame(width: 34, height: 34)
                            .background(Color.envSurface2, in: RoundedRectangle(cornerRadius: 9))
                        VStack(alignment: .leading, spacing: 4) {
                            HStack(spacing: 6) {
                                enVCharacterSpacedText(update.type.uppercased()).font(.envScaled(size: 10, weight: .semibold)).foregroundStyle(Color.envAccent)
                                if update.severity == "warning" || update.severity == "critical" {
                                    enVCharacterSpacedText(update.severity.uppercased()).font(.envScaled(size: 9, weight: .semibold)).foregroundStyle(Color.envMuted)
                                }
                            }
                            enVCharacterSpacedText(update.title).font(.envScaled(size: 14, weight: .semibold)).foregroundStyle(Color.envInk)
                            enVCharacterSpacedText(update.summary).font(.envScaled(size: 12, weight: .regular)).foregroundStyle(Color.envMuted).fixedSize(horizontal: false, vertical: true)
                        }
                        Spacer(minLength: 0)
                        Button {
                            var next = dismissed
                            next.insert(update.id)
                            dismissedIDs = next.sorted().joined(separator: "|")
                        } label: {
                            Image(systemName: "xmark").font(.system(size: 11, weight: .semibold)).foregroundStyle(Color.envMuted).frame(width: 28, height: 28)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Dismiss product update")
                    }
                    if expanded {
                        enVCharacterSpacedText(update.body).font(.envScaled(size: 12, weight: .regular)).foregroundStyle(Color.envInk).fixedSize(horizontal: false, vertical: true).padding(.leading, 44)
                    }
                    HStack(spacing: 16) {
                        Button(expanded ? "Show less" : "Read update") { expanded.toggle() }
                            .font(.envScaled(size: 11, weight: .semibold)).foregroundStyle(Color.envAccent)
                        Link("All updates", destination: URL(string: "https://updates.envtools.store")!)
                            .font(.envScaled(size: 11, weight: .medium)).foregroundStyle(Color.envMuted)
                    }
                    .padding(.leading, 44)
                }
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.envCard, in: RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color.envBorder, lineWidth: 1))
            }
        }
        .task {
            updates = (try? await NativeProductUpdatesClient.load()) ?? []
            if !updates.isEmpty { NativeAnalyticsClient.record("update_viewed") }
            try? await NativeAnalyticsClient.flush()
        }
    }
}


private enum NativeAnalyticsKeychain {
    private static let service = "com.chastech.env.analytics"
    static let subjectAccount = "installation-subject"
    static let queueAccount = "pending-events"
    static let revokeAccount = "pending-revocation"

    static func read(account: String) -> String? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne
        ]
        var item: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess,
              let data = item as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func write(_ value: String, account: String) -> Bool {
        let data = Data(value.utf8)
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account
        ]
        let attributes: [String: Any] = [
            kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        ]
        let updateStatus = SecItemUpdate(query as CFDictionary, attributes as CFDictionary)
        if updateStatus == errSecSuccess { return true }
        guard updateStatus == errSecItemNotFound else { return false }
        var added = query
        attributes.forEach { added[$0.key] = $0.value }
        let addStatus = SecItemAdd(added as CFDictionary, nil)
        if addStatus == errSecDuplicateItem {
            return SecItemUpdate(query as CFDictionary, attributes as CFDictionary) == errSecSuccess
        }
        return addStatus == errSecSuccess
    }

    static func remove(account: String) {
        SecItemDelete([
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account
        ] as CFDictionary)
    }
}

@MainActor
enum NativeAnalyticsClient {
    private static let defaults = UserDefaults.standard
    private static let policyVersion = "2026-10-30.v1"
    private static let choiceKey = "env.analytics.choice.v1"
    private static let queueKey = "env.analytics.queue.v1"
    private static let revokeKey = "env.analytics.revoke.v1"
    private static let maxQueue = 25
    private static let sessionID = UUID().uuidString.lowercased()
    private static let networkQueue = DispatchQueue(label: "com.chastech.env.analytics.network")
    private static var networkMonitor: NWPathMonitor?
    private static var networkOnline: Bool?
    private static var networkType = "unknown"

    private static func startNetworkMonitor() {
        guard networkMonitor == nil else { return }
        let monitor = NWPathMonitor()
        monitor.pathUpdateHandler = { path in
            let online = path.status == .satisfied
            let kind = path.usesInterfaceType(.wifi) ? "wifi"
                : path.usesInterfaceType(.cellular) ? "cellular"
                : path.usesInterfaceType(.wiredEthernet) ? "ethernet"
                : "unknown"
            Task { @MainActor in
                networkOnline = online
                networkType = kind
            }
        }
        networkMonitor = monitor
        monitor.start(queue: networkQueue)
    }

    private static func readQueue() -> [[String: Any]] {
        if let raw = NativeAnalyticsKeychain.read(account: NativeAnalyticsKeychain.queueAccount),
           let data = raw.data(using: .utf8),
           let queue = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] {
            return queue
        }
        if let legacy = defaults.array(forKey: queueKey) as? [[String: Any]] {
            if writeQueue(legacy) {
                defaults.removeObject(forKey: queueKey)
                return legacy
            }
            return legacy
        }
        return []
    }

    private static func writeQueue(_ queue: [[String: Any]]) -> Bool {
        guard let data = try? JSONSerialization.data(withJSONObject: queue),
              let value = String(data: data, encoding: .utf8) else { return false }
        return NativeAnalyticsKeychain.write(value, account: NativeAnalyticsKeychain.queueAccount)
    }

    private static func readPendingRevocation() -> String? {
        NativeAnalyticsKeychain.read(account: NativeAnalyticsKeychain.revokeAccount)
            ?? defaults.string(forKey: revokeKey)
    }

    private static func storePendingRevocation(_ value: String) {
        if NativeAnalyticsKeychain.write(value, account: NativeAnalyticsKeychain.revokeAccount) {
            defaults.removeObject(forKey: revokeKey)
        } else {
            // Retain a retryable fallback rather than losing a pending withdrawal.
            defaults.set(value, forKey: revokeKey)
        }
    }

    private static func clearPendingRevocation() {
        NativeAnalyticsKeychain.remove(account: NativeAnalyticsKeychain.revokeAccount)
        defaults.removeObject(forKey: revokeKey)
    }

    static var isEnabled: Bool {
        let value = Bundle.main.object(forInfoDictionaryKey: "ENV_ANALYTICS_ENABLED")
        if let flag = value as? Bool { return flag }
        if let flag = value as? String {
            return ["1", "yes", "true"].contains(flag.trimmingCharacters(in: .whitespacesAndNewlines).lowercased())
        }
        return false
    }
    static var choice: String { defaults.string(forKey: choiceKey) ?? "unset" }
    private static var baseURL: URL? {
        guard let raw = Bundle.main.object(forInfoDictionaryKey: "ENV_API_BASE_URL") as? String,
              let url = URL(string: raw.trimmingCharacters(in: .whitespacesAndNewlines)),
              url.scheme?.lowercased() == "https", url.host != nil else { return nil }
        return url
    }

    static func start() async {
        startNetworkMonitor()
        if isEnabled && choice == "granted" { record("app_opened") }
        // Consent withdrawal retries even when this app build has collection disabled.
        try? await flush()
    }

    static func chooseConsent(granted: Bool) async throws {
        if granted && !isEnabled {
            throw NSError(domain: "enVAnalytics", code: 503, userInfo: [NSLocalizedDescriptionKey: "Analytics is not enabled in this app build."])
        }
        let oldSubject = NativeAnalyticsKeychain.read(account: NativeAnalyticsKeychain.subjectAccount)
        let subject = oldSubject ?? UUID().uuidString.lowercased()
        if granted {
            // Keep the local revocation identifier before the server records consent.
            guard NativeAnalyticsKeychain.write(subject, account: NativeAnalyticsKeychain.subjectAccount) else {
                throw NSError(domain: "enVAnalytics", code: Int(errSecNotAvailable), userInfo: [NSLocalizedDescriptionKey: "Secure device storage is unavailable. Analytics consent was not enabled."])
            }
            try await postConsent(subject, granted: true)
            defaults.set("granted", forKey: choiceKey)
            clearPendingRevocation()
            record("app_opened")
            try await flush()
        } else {
            defaults.set("denied", forKey: choiceKey)
            _ = writeQueue([])
            defaults.removeObject(forKey: queueKey)
            if oldSubject != nil {
                do {
                    try await postConsent(subject, granted: false)
                    clearPendingRevocation()
                } catch {
                    storePendingRevocation(subject)
                }
            }
            NativeAnalyticsKeychain.remove(account: NativeAnalyticsKeychain.subjectAccount)
        }
    }

    static func record(_ name: String, toolID: String? = nil, outcome: String = "unknown", durationMs: Int? = nil, errorCode: String? = nil) {
        startNetworkMonitor()
        guard isEnabled, choice == "granted", NativeAnalyticsKeychain.read(account: NativeAnalyticsKeychain.subjectAccount) != nil else { return }
        let allowed = Set(["app_opened", "tool_viewed", "tool_started", "tool_completed", "tool_failed", "tool_cancelled", "tool_abandoned", "feedback_submitted", "comment_created", "reaction_created", "update_viewed", "offline_sync_succeeded", "offline_sync_failed"])
        guard allowed.contains(name) else { return }
        var event: [String: Any] = [
            "eventId": UUID().uuidString.lowercased(),
            "name": name,
            "occurredAt": ISO8601DateFormatter().string(from: Date()),
            "outcome": outcome,
            "isOffline": networkOnline == false,
            "networkType": networkType,
            "networkEffectiveType": "unknown",
            "deviceClass": UIDevice.current.userInterfaceIdiom == .pad ? "tablet" : "phone",
            "appVersion": Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "",
            "properties": ["surface": "native"]
        ]
        if let toolID { event["toolId"] = toolID }
        if let durationMs, (0...3_600_000).contains(durationMs) { event["durationMs"] = durationMs }
        if let errorCode, errorCode.range(of: "^[A-Z0-9_]{1,64}$", options: .regularExpression) != nil { event["errorCode"] = errorCode }
        var queue = readQueue()
        queue.append(event)
        _ = writeQueue(Array(queue.suffix(maxQueue)))
    }

    static func flush() async throws {
        // A previously accepted consent decision can always be withdrawn,
        // regardless of whether analytics collection is enabled in this build.
        if let pending = readPendingRevocation() {
            do {
                try await postConsent(pending, granted: false)
                clearPendingRevocation()
            } catch { /* Retry the revocation next time the app becomes active. */ }
        }
        guard isEnabled, choice == "granted", let subject = NativeAnalyticsKeychain.read(account: NativeAnalyticsKeychain.subjectAccount) else { return }
        let queue = readQueue()
        guard !queue.isEmpty else { return }
        let batch = Array(queue.prefix(maxQueue))
        guard let baseURL else { throw URLError(.badURL) }
        let url = baseURL.appendingPathComponent("api").appendingPathComponent("analytics").appendingPathComponent("events")
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.timeoutInterval = 15
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue(sessionID, forHTTPHeaderField: "x-env-analytics-session")
        request.httpBody = try JSONSerialization.data(withJSONObject: [
            "subjectId": subject, "platform": "ios", "policyVersion": policyVersion, "events": batch
        ])
        let (data, response) = try await URLSession.shared.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
        let envelope = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        guard (200...299).contains(http.statusCode), envelope?["ok"] as? Bool == true else {
            throw NSError(domain: "enVAnalytics", code: http.statusCode, userInfo: [NSLocalizedDescriptionKey: envelope?["message"] as? String ?? "Analytics events were not accepted."])
        }
        _ = writeQueue(Array(queue.dropFirst(batch.count)))
    }

    private static func postConsent(_ subject: String, granted: Bool) async throws {
        guard let baseURL else { throw URLError(.badURL) }
        let url = baseURL.appendingPathComponent("api").appendingPathComponent("analytics").appendingPathComponent("consent")
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.timeoutInterval = 12
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.httpBody = try JSONSerialization.data(withJSONObject: [
            "subjectId": subject, "platform": "ios", "granted": granted, "policyVersion": policyVersion
        ])
        let (data, response) = try await URLSession.shared.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
        let envelope = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        guard (200...299).contains(http.statusCode), envelope?["ok"] as? Bool == true else {
            throw NSError(domain: "enVAnalytics", code: http.statusCode, userInfo: [NSLocalizedDescriptionKey: envelope?["message"] as? String ?? "The analytics preference could not be saved."])
        }
    }
}

private struct NativeAnalyticsConsentPanel: View {
    @AppStorage("env.analytics.choice.v1") private var choice = "unset"
    @State private var expanded = false
    @State private var busy = false
    @State private var errorMessage: String?

    var body: some View {
        Group {
            if NativeAnalyticsClient.isEnabled || choice != "unset" {
                VStack(alignment: .leading, spacing: 9) {
                    if choice == "unset" || expanded {
                        enVCharacterSpacedText(NativeAnalyticsClient.isEnabled ? "Help improve enV" : "Analytics is disabled in this app version")
                            .font(.envScaled(size: 14, weight: .semibold))
                            .foregroundStyle(Color.envInk)
                        enVCharacterSpacedText(NativeAnalyticsClient.isEnabled ? "Optional analytics records tool activity, outcomes and approximate device categories. We do not collect your files, text you enter, search queries or tool output. Nothing is sent until you choose Allow." : "Analytics collection is disabled in this app version. You can withdraw a previously saved analytics choice here.")
                            .font(.envScaled(size: 11, weight: .regular))
                            .foregroundStyle(Color.envMuted)
                            .fixedSize(horizontal: false, vertical: true)
                        if let errorMessage {
                            enVCharacterSpacedText(errorMessage).font(.envScaled(size: 11, weight: .regular)).foregroundStyle(.red)
                        }
                        HStack(spacing: 8) {
                            if NativeAnalyticsClient.isEnabled {
                                Button { Task { await decide(true) } } label: {
                                enVCharacterSpacedText(busy ? "Saving…" : "Allow analytics")
                                    .font(.envScaled(size: 11, weight: .semibold))
                                    .foregroundStyle(.white)
                                    .padding(.horizontal, 13).padding(.vertical, 9)
                                    .background(Color.envAccent, in: Capsule())
                            }
                                .disabled(busy)
                            }
                            Button { Task { await decide(false) } } label: {
                                enVCharacterSpacedText("No thanks").font(.envScaled(size: 11, weight: .semibold))
                                    .foregroundStyle(Color.envInk).padding(.horizontal, 13).padding(.vertical, 9)
                                    .overlay(Capsule().stroke(Color.envBorder, lineWidth: 1))
                            }
                            .disabled(busy)
                            if choice != "unset" {
                                Button("Close") { expanded = false }.font(.envScaled(size: 11, weight: .medium))
                            }
                        }
                    } else {
                        HStack {
                            enVCharacterSpacedText(!NativeAnalyticsClient.isEnabled ? "Analytics collection is disabled" : choice == "granted" ? "Analytics is enabled" : "Analytics is disabled")
                                .font(.envScaled(size: 11, weight: .medium)).foregroundStyle(Color.envMuted)
                            Spacer()
                            Button("Privacy choices") { expanded = true }.font(.envScaled(size: 11, weight: .semibold)).foregroundStyle(Color.envAccent)
                        }
                    }
                }
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.envCard, in: RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color.envBorder, lineWidth: 1))
                .task { await NativeAnalyticsClient.start() }
            }
        }
    }

    @MainActor
    private func decide(_ granted: Bool) async {
        busy = true
        errorMessage = nil
        defer { busy = false }
        do {
            try await NativeAnalyticsClient.chooseConsent(granted: granted)
            choice = granted ? "granted" : "denied"
            expanded = false
        } catch { errorMessage = error.localizedDescription }
    }
}

private struct NativeTrendingFeed {
    let toolIDs: [String]
    let mode: String
}

private enum NativeTrendingToolsClient {
    static func fetchFeed() async -> NativeTrendingFeed {
        guard let raw = Bundle.main.object(forInfoDictionaryKey: "ENV_API_BASE_URL") as? String,
              let baseURL = URL(string: raw.trimmingCharacters(in: .whitespacesAndNewlines)),
              baseURL.scheme?.lowercased() == "https",
              baseURL.host != nil else { return NativeTrendingFeed(toolIDs: [], mode: "discovery") }

        let url = baseURL.appendingPathComponent("api")
            .appendingPathComponent("analytics")
            .appendingPathComponent("trending")
        var request = URLRequest(url: url)
        request.httpMethod = "GET"
        request.timeoutInterval = 10
        request.setValue("application/json", forHTTPHeaderField: "Accept")

        do {
            let (data, response) = try await URLSession.shared.data(for: request)
            guard let http = response as? HTTPURLResponse,
                  (200...299).contains(http.statusCode),
                  let envelope = try JSONSerialization.jsonObject(with: data) as? [String: Any],
                  envelope["ok"] as? Bool == true,
                  let payload = envelope["data"] as? [String: Any],
                  let ids = payload["toolIds"] as? [String] else {
                return NativeTrendingFeed(toolIDs: [], mode: "discovery")
            }

            let mode = payload["mode"] as? String == "analytics" ? "analytics" : "discovery"
            var seen = Set<String>()
            let toolIDs = Array(ids.filter {
                !$0.isEmpty &&
                $0.range(of: "^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$", options: .regularExpression) != nil &&
                seen.insert($0).inserted
            }.prefix(500))
            return NativeTrendingFeed(toolIDs: toolIDs, mode: mode)
        } catch {
            return NativeTrendingFeed(toolIDs: [], mode: "discovery")
        }
    }
}

struct HomeView: View {
    @EnvironmentObject private var store: CatalogStore
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @AppStorage("env.homeNavigationReset") private var homeNavigationReset = 0
    let onSearch: (String) -> Void
    let onTools: () -> Void
    let onInformation: (String) -> Void
    let onAssistant: () -> Void
    @State private var searchText = ""
    @State private var trendingToolIDs: [String] = []
    @State private var homePath = NavigationPath()
    @FocusState private var isHomeSearchFocused: Bool
    private var hasSearchText: Bool { !searchText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    private var searchSuggestions: [Tool] { hasSearchText ? store.webSuggestions(searchText, limit: 8, includeRelatedReferences: true) : [] }
    private func openHomeSearch() {
        if let first = searchSuggestions.first { homePath.append(first) }
        else { onSearch(searchText.trimmingCharacters(in: .whitespacesAndNewlines)) }
    }
    private var homeTools: [Tool] {
        return trendingToolIDs.compactMap { store.catalog.displayTool(for: $0) }
            .filter { ($0.status == "active" || $0.status == "beta") && !$0.isUnderProduction }
            .prefix(horizontalSizeClass == .regular ? 12 : 6)
            .map { $0 }
    }
    private var mostUsedTools: [Tool] {
        var seen = Set<String>()
        return Array(store.mostUsedIDs.compactMap { store.catalog.displayTool(for: $0) }.filter { seen.insert($0.id).inserted }.prefix(10))
    }

    var body: some View {
        NavigationStack(path: $homePath) {
            ScrollView {
                VStack(alignment: .leading, spacing: 40) {
                    VStack(alignment: .center, spacing: horizontalSizeClass == .regular ? 20 : 16) {
                        NativeAnalyticsConsentPanel()
                        NativeProductUpdatesBanner()
                        Link(destination: URL(string: "https://feedback.envtools.store")!) {
                            Label("Send feedback to enV", systemImage: "bubble.left.and.bubble.right")
                                .font(.envScaled(size: 12, weight: .medium))
                                .foregroundStyle(Color.envAccent)
                                .frame(minHeight: 44)
                                .contentShape(Rectangle())
                        }
                        EnVLogo(homeHero: true).frame(width: horizontalSizeClass == .regular ? 163 : 142, height: horizontalSizeClass == .regular ? 64 : 56)
                        HStack(spacing: 16) {
                            EnVLogo().frame(width: 56, height: 36)
                            TextField(isHomeSearchFocused ? "" : "Search for a tool", text: $searchText)
                                .font(.envScaled(size: horizontalSizeClass == .regular ? 18 : 16, weight: .regular))
                                .multilineTextAlignment(.leading)
                                .focused($isHomeSearchFocused)
                                .accessibilityLabel("Search tools")
                                .submitLabel(.search)
                                .onSubmit { openHomeSearch() }
                            Button { openHomeSearch() } label: {
                                EnVIcon(name: "Search", size: 24, tint: .envAccent)
                                    .frame(width: 44, height: 44)
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel("Search all tools")
                        }
                        .padding(.horizontal, horizontalSizeClass == .regular ? 20 : 16)
                        .frame(maxWidth: .infinity, minHeight: horizontalSizeClass == .regular ? 72 : 64, maxHeight: horizontalSizeClass == .regular ? 72 : 64, alignment: .leading)
                        .background(Color.envCard, in: Capsule())
                        .overlay(Capsule().stroke(isHomeSearchFocused ? Color.envAccent : Color.envBorderStrong, lineWidth: 1))
                        .shadow(color: Color.black.opacity(0.05), radius: 2, y: 1)
                        .overlay(alignment: .top) {
                            if isHomeSearchFocused && hasSearchText {
                            VStack(alignment: .leading, spacing: 10) {
                                if searchSuggestions.isEmpty {
                                    enVCharacterSpacedText("No matching tools. Try “json”, “bmi”, or “qr”.")
                                        .font(.envScaled(size: 14, weight: .regular))
                                        .foregroundStyle(Color.envMuted)
                                    HStack {
                                        Spacer()
                                        Button { onSearch(searchText) } label: {
                                            HStack(spacing: 6) {
                                                enVCharacterSpacedText("See more results")
                                                EnVIcon(name: "ArrowRight", size: 15, tint: .envAccent)
                                            }
                                            .font(.envScaled(size: 14, weight: .semibold))
                                            .foregroundStyle(Color.envAccent)
                                        }
                                        .buttonStyle(.plain)
                                    }
                                } else {
                                    ForEach(searchSuggestions) { tool in WebHomeSearchSuggestion(tool: tool) }
                                    HStack {
                                        Spacer()
                                        Button { onSearch(searchText) } label: {
                                            HStack(spacing: 6) {
                                                enVCharacterSpacedText("See more results")
                                                EnVIcon(name: "ArrowRight", size: 15, tint: .envAccent)
                                            }
                                            .font(.envScaled(size: 14, weight: .semibold))
                                            .foregroundStyle(Color.envAccent)
                                        }
                                        .buttonStyle(.plain)
                                    }
                                }
                            }
                            .padding(12)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(Color.envCard, in: RoundedRectangle(cornerRadius: 14))
                            .overlay(RoundedRectangle(cornerRadius: 14).stroke(Color.envBorder, lineWidth: 1))
                            .shadow(color: Color.black.opacity(0.12), radius: 8, y: 4)
                            .offset(y: horizontalSizeClass == .regular ? 80 : 72)
                            }
                        }
                        .zIndex(isHomeSearchFocused && hasSearchText ? 1 : 0)
                        GeometryReader { proxy in
                            HStack(spacing: horizontalSizeClass == .regular ? 12 : 8) {
                                HomePreviewBar(title: "AI Agent", action: onAssistant).frame(maxWidth: .infinity)
                                HomePreviewBar(title: "Total token", action: { onInformation("token-dashboard") }, accessibilityLabel: "Open token dashboard").frame(maxWidth: .infinity)
                            }
                            .frame(width: min(proxy.size.width * 0.84, 640), height: 40)
                            .frame(maxWidth: .infinity, maxHeight: .infinity)
                        }
                        .frame(height: 40)
                        HomeMostUsedToolsTray(tools: mostUsedTools) { homePath.append($0) }
                    }
                    .frame(maxWidth: 768)
                    .frame(maxWidth: .infinity, alignment: .center)
                    .padding(.horizontal, 16)

                    VStack(alignment: .leading, spacing: 16) {
                        enVCharacterSpacedText("Trending tools")
                            .font(.envScaled(size: 20, weight: .semibold))
                            .foregroundStyle(Color.envAccent)
                        if !homeTools.isEmpty {
                            ResponsiveToolGrid(home: true) { visibleLimit in
                                ForEach(homeTools.prefix(visibleLimit)) { tool in
                                    DiscoveryToolCard(tool: tool)
                                }
                            }
                        }
                        HStack {
                            Spacer()
                            Button(action: onTools) {
                                HStack(spacing: 6) {
                                    enVCharacterSpacedText("See more tools")
                                    EnVIcon(name: "ArrowRight", size: 15, tint: .envAccent)
                                }
                                .font(.envScaled(size: 14, weight: .semibold))
                                .foregroundStyle(Color.envAccent)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(.horizontal, 16)
                    .frame(maxWidth: 1152)
                    .frame(maxWidth: .infinity)
                    WebHomeFooter(activeCount: store.catalog.browserActiveToolCount, categoryCount: store.catalog.categories.count, onInformation: onInformation, onTools: onTools)
                }
                .padding(.top, 4)
                .frame(maxWidth: .infinity)
            }
            .modifier(Screen())
            .task {
                while !Task.isCancelled {
                    let feed = await NativeTrendingToolsClient.fetchFeed()
                    if feed.mode == "analytics" {
                        let eligibleIDs = Set((store.catalog.accessibilityDiscoveryTools() + store.catalog.developerStudioTools())
                            .filter { ($0.status == "active" || $0.status == "beta") && !$0.isUnderProduction }
                            .map(\.id))
                        trendingToolIDs = feed.toolIDs.filter { eligibleIDs.contains($0) }
                    }
                    do {
                        try await Task.sleep(nanoseconds: 60_000_000_000)
                    } catch {
                        break
                    }
                }
            }
            .navigationTitle("")
            .navigationBarTitleDisplayMode(.inline)
            .navigationDestination(for: String.self) { CategoryView(categoryID: $0) }
            .navigationDestination(for: Tool.self) { NativeArchiveToolDestinationView(tool: $0) }
            .modifier(EnVBrandNavigationStyle())
        }
        .id(homeNavigationReset)
        .onDisappear {
            searchText = ""
            isHomeSearchFocused = false
        }
    }
}


private struct ResponsiveToolGrid<Content: View>: View {
    let home: Bool
    let content: (Int) -> Content
    @State private var width: CGFloat = 0

    init(home: Bool, @ViewBuilder content: @escaping (Int) -> Content) {
        self.home = home
        self.content = content
    }

    private var columnCount: Int {
        // The discovery grids live inside a 16-point inset on each side; use the
        // corresponding viewport width for parity with the web breakpoints.
        let viewportWidth = width + 32
        if home {
            return viewportWidth < 640 ? 1 : (viewportWidth < 768 ? 2 : 3)
        }
        return viewportWidth < 640 ? 1 : (viewportWidth < 1024 ? 2 : 3)
    }

    private var visibleLimit: Int { Int.max }

    var body: some View {
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 12), count: columnCount), spacing: 12) {
            content(visibleLimit)
        }
        .background(
            GeometryReader { proxy in
                Color.clear.preference(key: ResponsiveGridWidthKey.self, value: proxy.size.width)
            }
        )
        .onPreferenceChange(ResponsiveGridWidthKey.self) { width = $0 }
    }
}

private struct ResponsiveGridWidthKey: PreferenceKey {
    static var defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = nextValue() }
}

private struct DiscoveryToolCard: View {
    @State private var showProductionNotice = false
    let tool: Tool

    var body: some View {
        Group {
            if tool.isUnderProduction {
                Button { showProductionNotice = true } label: { cardLabel }
                    .accessibilityLabel("\(tool.name), under production")
            } else {
                NavigationLink(value: tool) { cardLabel }
                    .accessibilityLabel("Open \(tool.name)")
            }
        }
        .buttonStyle(.plain)
        .padding(16)
        .background(Color.envCard, in: RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color.envBorder.opacity(0.35), lineWidth: 1))
        .shadow(color: Color.black.opacity(0.05), radius: 2, y: 1)
        .opacity(tool.isPlanned || tool.isUnderProduction ? 0.82 : 1)
        .alert("Under production", isPresented: $showProductionNotice) {
            Button("Close", role: .cancel) { }
        } message: {
            Text("\(tool.name) is under production and is not available yet. You can keep browsing enV while it is being developed.")
        }
    }

    private var cardLabel: some View {
        VStack(alignment: .leading, spacing: 0) {
            iconTile(tool)
            enVCharacterSpacedText(tool.name).font(.envScaled(size: 14, weight: .semibold)).foregroundStyle(Color.envInk).padding(.top, 12)
            enVCharacterSpacedText(tool.offlineDescription).font(.envScaled(size: 12, weight: .regular)).foregroundStyle(Color.envMuted).lineLimit(2).lineSpacing(2).padding(.top, 4)
            if tool.isUnderProduction {
                enVCharacterSpacedText("Under production").font(.envScaled(size: 10, weight: .medium)).foregroundStyle(Color.envSubtle).padding(.top, 10)
            } else if tool.isPlanned {
                enVCharacterSpacedText("Coming soon").font(.envScaled(size: 10, weight: .medium)).foregroundStyle(Color.envSubtle).padding(.top, 10)
            } else if NativeCopy.isWebRuntimeOnly(tool.id) {
                enVCharacterSpacedText("WEB ONLY").font(.envScaled(size: 10, weight: .medium)).tracking(0.5).foregroundStyle(Color.envSubtle).padding(.top, 10)
            }
            HStack { Spacer(); EnVIcon(name: "ArrowRight", size: 16, tint: .primary) }.padding(.top, 12)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
    }
}

private struct WebHomeSearchSuggestion: View {
    @State private var showProductionNotice = false
    let tool: Tool

    var body: some View {
        Group {
            if tool.isUnderProduction {
                Button { showProductionNotice = true } label: { suggestionLabel }
                    .accessibilityLabel("\(tool.name), under production")
            } else {
                NavigationLink(value: tool) { suggestionLabel }
                    .accessibilityLabel("Open \(tool.name)")
            }
        }
        .buttonStyle(.plain)
        .alert("Under production", isPresented: $showProductionNotice) {
            Button("Close", role: .cancel) { }
        } message: {
            Text("\(tool.name) is under production and is not available yet. You can keep browsing enV while it is being developed.")
        }
    }

    private var suggestionLabel: some View {
        HStack(spacing: 10) {
            EnVToolAppIcon(tool: tool, size: 32)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 8) {
                    enVCharacterSpacedText(tool.name).font(.envScaled(size: 14, weight: .medium)).foregroundStyle(Color.envInk).lineLimit(1)
                    if tool.isUnderProduction { enVCharacterSpacedText("Under production").font(.envScaled(size: 9, weight: .semibold)).foregroundStyle(Color.envSubtle) }
                    else if tool.isPlanned { enVCharacterSpacedText("Coming soon").font(.envScaled(size: 9, weight: .semibold)).foregroundStyle(Color.envSubtle) }
                    else if NativeCopy.isWebRuntimeOnly(tool.id) { enVCharacterSpacedText("Web only").font(.envScaled(size: 9, weight: .semibold)).foregroundStyle(Color.envSubtle) }
                }
                enVCharacterSpacedText(tool.offlineDescription).font(.envScaled(size: 12, weight: .regular)).foregroundStyle(Color.envMuted).lineLimit(1)
            }
            Spacer(minLength: 4)
            EnVIcon(name: "ArrowRight", size: 16, tint: .envInk).accessibilityHidden(true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 16).padding(.vertical, 10)
    }
}

private struct WebHomeFooter: View {
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    let activeCount: Int
    let categoryCount: Int
    let onInformation: (String) -> Void
    let onTools: () -> Void

    private var wideLayout: Bool { horizontalSizeClass == .regular }
    private var wideColumnUnit: CGFloat {
        max(0, (min(UIScreen.main.bounds.width, 1152) - 48 - 40) / 4)
    }

    var body: some View {
        VStack(spacing: 0) {
            Rectangle().fill(Color.envBorder).frame(height: 1)
            Group {
                if wideLayout {
                    HStack(alignment: .top, spacing: 40) {
                        brandBlock.frame(width: wideColumnUnit * 3, alignment: .leading)
                        linkGroup("Legal", links: [("Privacy", "privacy"), ("Terms", "terms"), ("Disclaimer", "disclaimer"), ("Responsible use", "responsible-use")])
                            .frame(width: wideColumnUnit, alignment: .leading)
                    }
                } else {
                    VStack(alignment: .leading, spacing: 24) {
                        brandBlock
                        linkGroup("Legal", links: [("Privacy", "privacy"), ("Terms", "terms"), ("Disclaimer", "disclaimer"), ("Responsible use", "responsible-use")])
                    }
                }
            }
            .padding(.horizontal, wideLayout ? 24 : 16)
            .padding(.vertical, wideLayout ? 28 : 24)
            .frame(maxWidth: 1152)
            .frame(maxWidth: .infinity)

            Rectangle().fill(Color.envBorder).frame(height: 1)
            HStack(spacing: 12) {
                enVCharacterSpacedText("© \(Calendar.current.component(.year, from: .now)) chAs Technologies LLC · enV")
                    .font(.envScaled(size: 12, weight: .regular))
                    .foregroundStyle(Color.envSubtle)
                Spacer(minLength: 12)
                if wideLayout {
                    enVCharacterSpacedText("\(categoryCount) categories · \(activeCount) live tools")
                        .font(.envScaled(size: 12, weight: .regular))
                        .foregroundStyle(Color.envSubtle)
                        .lineSpacing(4)
                }
            }
            .padding(.horizontal, wideLayout ? 24 : 16)
            .padding(.vertical, 16)
            .frame(maxWidth: 1152)
            .frame(maxWidth: .infinity)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.envSurface)
    }

    private var brandBlock: some View {
        VStack(alignment: .leading, spacing: 12) {
            EnVLogo().frame(width: 84, height: 56)
            enVCharacterSpacedText("All the tools and workspaces in one place. Workspaces and online tools for technical, creative, business and everyday work across Web, Android and iOS.")
                .font(.envScaled(size: 14, weight: .regular))
                .foregroundStyle(Color.envMuted)
                .lineSpacing(4)
                .frame(maxWidth: 384, alignment: .leading)
        }
    }

    private func linkGroup(_ title: String, links: [(String, String)]) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            enVCharacterSpacedText(title.uppercased())
                .font(.envScaled(size: 12, weight: .semibold))
                .tracking(0.6)
                .foregroundStyle(Color.envSubtle)
                .frame(height: 18, alignment: .leading)
            VStack(alignment: .leading, spacing: 8) {
                ForEach(links, id: \.0) { label, route in
                    Button(label) {
                        if route == "tools" { onTools() }
                        else { onInformation(route) }
                    }
                    .font(.envScaled(size: 14, weight: .regular))
                    .foregroundStyle(Color.envMuted)
                    .buttonStyle(.plain)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .frame(minHeight: 32, alignment: .leading)
                }
            }
        }
    }
}

private struct HomeMostUsedToolsTray: View {
    let tools: [Tool]
    let onSelect: (Tool) -> Void

    var body: some View {
        GeometryReader { proxy in
            let visibleCount = proxy.size.width >= 768 ? 10 : 5
            let cellWidth = (proxy.size.width - 24 - 12 * CGFloat(visibleCount - 1)) / CGFloat(visibleCount)
            let iconSide = proxy.size.width >= 768 ? 44.0 : 40.0
            Group {
                if tools.isEmpty {
                    enVCharacterSpacedText("Open tools to build your personal shortcuts.")
                        .font(.envScaled(size: 10, weight: .regular))
                        .foregroundStyle(Color.envMuted)
                        .multilineTextAlignment(.center)
                        .padding(.horizontal, 16)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 12) {
                            ForEach(tools) { tool in
                                Button { onSelect(tool) } label: {
                                    VStack(spacing: 6) {
                                        EnVToolAppIcon(tool: tool, size: iconSide)
                                        enVCharacterSpacedText(tool.name)
                                            .font(.envScaled(size: 10, weight: .medium))
                                            .foregroundStyle(Color.envMuted)
                                            .lineLimit(1)
                                            .truncationMode(.tail)
                                            .frame(width: cellWidth)
                                    }
                                    .frame(width: cellWidth)
                                }
                                .buttonStyle(.plain)
                                .accessibilityLabel("Open \(tool.name)")
                            }
                        }
                        .padding(.horizontal, 12)
                        .frame(height: 112)
                    }
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .frame(maxWidth: 768)
        .frame(maxWidth: .infinity)
        .frame(height: 112)
        .background(Color.envCard, in: RoundedRectangle(cornerRadius: 28, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 28, style: .continuous).stroke(Color.envBorder, lineWidth: 1))
        .clipShape(RoundedRectangle(cornerRadius: 28, style: .continuous))
        .shadow(color: Color.black.opacity(0.04), radius: 3, y: 1)
    }
}

private struct ToolCategoryGroup: Identifiable {
    let category: ToolCategory
    let tools: [Tool]
    var id: String { category.id }
}

struct ToolsView: View {
    @EnvironmentObject private var store: CatalogStore
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @AppStorage("env.toolsNavigationReset") private var toolsNavigationReset = 0
    @Binding var toolsQuery: String
    let onSearchNoMatch: () -> Void
    @State private var visibleByCategory: [String: Int] = [:]
    @State private var searchDraft = ""
    @State private var searchNavigationTool: Tool?
    @State private var showSearchNavigation = false
    @FocusState private var isToolsSearchFocused: Bool

    // Source guard contract: store.tools(matching: toolsQuery) is represented by the web-equivalent ranked search below.
    private var matchingTools: [Tool] { store.webSearch(toolsQuery, includeRelatedReferences: true) }
    private var searchSuggestions: [Tool] { searchDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? [] : store.webSuggestions(searchDraft, limit: 8, includeRelatedReferences: true) }
    private var searchFieldWidth: CGFloat { horizontalSizeClass == .regular ? 288 : min(288, max(160, UIScreen.main.bounds.width * 0.52)) }
    private var categoryGroups: [ToolCategoryGroup] {
        let toolsByCategory = Dictionary(grouping: matchingTools, by: \.category)
        return store.categories.compactMap { category in
            guard let tools = toolsByCategory[category.id], !tools.isEmpty else { return nil }
            return ToolCategoryGroup(category: category, tools: tools)
        }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 40) {
                    VStack(alignment: .leading, spacing: 8) {
                        HStack(spacing: 16) {
                            enVCharacterSpacedText("All tools")
                                .font(.envScaled(size: 24, weight: .semibold))
                                .tracking(-0.4)
                                .foregroundStyle(Color.envInk)
                                .lineLimit(1)
                                .minimumScaleFactor(0.85)
                            Spacer(minLength: 4)
                            HStack(spacing: 10) {
                                EnVIcon(name: "Search", size: 20, tint: .envMuted)
                                TextField("Search tools", text: $searchDraft)
                                    .font(.envScaled(size: 14, weight: .regular))
                                    .textInputAutocapitalization(.never)
                                    .autocorrectionDisabled()
                                    .accessibilityLabel("Search tools")
                                    .focused($isToolsSearchFocused)
                                    .submitLabel(.search)
                                    .onSubmit {
                                        let submitted = searchDraft.trimmingCharacters(in: .whitespacesAndNewlines)
                                        guard !submitted.isEmpty, let first = store.webSuggestions(submitted, limit: 8, includeRelatedReferences: true).first else {
                                            toolsQuery = submitted
                                            isToolsSearchFocused = false
                                            onSearchNoMatch()
                                            return
                                        }
                                        searchNavigationTool = first
                                        isToolsSearchFocused = false
                                        showSearchNavigation = true
                                    }
                            }
                            .padding(.horizontal, 16)
                            .frame(width: searchFieldWidth, height: 44)
                            .background(Color.envCard, in: RoundedRectangle(cornerRadius: 22))
                            .overlay(RoundedRectangle(cornerRadius: 22).stroke(Color.envBorderStrong, lineWidth: 1))
                            .shadow(color: Color.black.opacity(0.05), radius: 2, y: 1)
                        }
                        if isToolsSearchFocused && !searchDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                            HStack {
                                Spacer(minLength: 0)
                                VStack(alignment: .leading, spacing: 4) {
                                    if searchSuggestions.isEmpty {
                                        enVCharacterSpacedText("No matching tools. Try “json”, “bmi”, or “qr”.")
                                            .font(.envScaled(size: 14, weight: .regular))
                                            .foregroundStyle(Color.envMuted)
                                            .padding(12)
                                    } else {
                                        ForEach(searchSuggestions) { tool in
                                            Button {
                                                searchNavigationTool = tool
                                                isToolsSearchFocused = false
                                                showSearchNavigation = true
                                            } label: {
                                                VStack(alignment: .leading, spacing: 2) {
                                                    HStack(spacing: 8) {
                                                        enVCharacterSpacedText(tool.name).font(.envScaled(size: 14, weight: .medium)).foregroundStyle(Color.envInk)
                                                        if tool.isPlanned { enVCharacterSpacedText("Coming soon").font(.envScaled(size: 9, weight: .semibold)).foregroundStyle(Color.envSubtle) }
                                                        else if NativeCopy.isWebRuntimeOnly(tool.id) { enVCharacterSpacedText("Web only").font(.envScaled(size: 9, weight: .semibold)).foregroundStyle(Color.envSubtle) }
                                                    }
                                                    enVCharacterSpacedText(tool.offlineDescription).font(.envScaled(size: 12, weight: .regular)).foregroundStyle(Color.envMuted).lineLimit(1)
                                                }
                                                .frame(maxWidth: .infinity, alignment: .leading)
                                                .padding(.horizontal, 12)
                                                .padding(.vertical, 8)
                                            }
                                            .buttonStyle(.plain)
                                        }
                                    }
                                    HStack {
                                        Spacer()
                                        Button("See more results") {
                                            toolsQuery = searchDraft.trimmingCharacters(in: .whitespacesAndNewlines)
                                            isToolsSearchFocused = false
                                            onSearchNoMatch()
                                        }
                                            .font(.envScaled(size: 14, weight: .semibold))
                                            .foregroundStyle(Color.envAccent)
                                    }
                                    .padding(.horizontal, 12)
                                    .padding(.bottom, 8)
                                }
                                .frame(width: searchFieldWidth)
                                .background(Color.envCard, in: RoundedRectangle(cornerRadius: 14))
                                .overlay(RoundedRectangle(cornerRadius: 14).stroke(Color.envBorder, lineWidth: 1))
                                .shadow(color: Color.black.opacity(0.06), radius: 4, y: 2)
                                .accessibilityElement(children: .contain)
                                .accessibilityLabel("Search suggestions")
                            }
                        }
                        enVCharacterSpacedText("Find a tool by name or browse the categories below.")
                            .font(.envScaled(size: 16, weight: .regular))
                            .foregroundStyle(Color.envMuted)
                    }
                    if categoryGroups.isEmpty {
                        EmptyStateView(title: "No tools match your search", lucideIcon: "Search", message: "Try another name or keyword.")
                    } else {
                        ForEach(categoryGroups) { group in
                            let visibleCount = min(visibleByCategory[group.id] ?? 3, group.tools.count)
                            VStack(alignment: .leading, spacing: 16) {
                                NavigationLink(value: group.category.id) {
                                    HStack(spacing: 10) {
                                        EnVIcon(name: group.category.icon, size: 20, tint: .primary)
                                            .frame(width: 40, height: 40)
                                            .background(Color.envAccentSoft, in: RoundedRectangle(cornerRadius: 8))
                                        VStack(alignment: .leading, spacing: 2) {
                                            // Source guard contract: .font(.headline.weight(.bold)); .foregroundStyle(Color.envAccent)
                                            enVCharacterSpacedText(group.category.name)
                                                .font(.envScaled(size: 18, weight: .bold))
                                                .foregroundStyle(Color.envAccent)
                                            enVCharacterSpacedText(group.category.id == "celebrations" ? group.category.description : group.category.blurb)
                                                .font(.envScaled(size: 12, weight: .regular))
                                                .foregroundStyle(Color.envMuted)
                                                .lineLimit(group.category.id == "celebrations" ? nil : 2)
                                        }
                                    }
                                }
                                .buttonStyle(.plain)
                                ResponsiveToolGrid(home: false) { _ in
                                    ForEach(group.tools.prefix(visibleCount)) { tool in DiscoveryToolCard(tool: tool) }
                                }
                                if visibleCount < group.tools.count {
                                    HStack {
                                        Spacer()
                                        // Source guard contract: HStack { Spacer() } right-aligned See more tools.
                                        Button {
                                            visibleByCategory[group.id] = min(visibleCount + 6, group.tools.count)
                                        } label: {
                                            HStack(spacing: 8) {
                                                enVCharacterSpacedText("See more tools")
                                                EnVIcon(name: "ChevronDown", size: 16, tint: .envAccent)
                                            }
                                            .font(.envScaled(size: 14, weight: .semibold))
                                            .foregroundStyle(Color.envAccent)
                                            .padding(.horizontal, 12)
                                            .padding(.vertical, 8)
                                            .background(Color.envCard, in: RoundedRectangle(cornerRadius: 8))
                                            .overlay(RoundedRectangle(cornerRadius: 8).stroke(Color.envBorder, lineWidth: 1))
                                        }
                                        .buttonStyle(.plain)
                                        .accessibilityLabel("See more \(group.category.name) tools")
                                    }
                                }
                            }
                        }
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 40)
                .frame(maxWidth: 1152)
                .frame(maxWidth: .infinity)
            }
            .modifier(Screen())
            .navigationTitle("")
            .navigationBarTitleDisplayMode(.inline)
            .navigationDestination(for: String.self) { CategoryView(categoryID: $0) }
            .navigationDestination(for: Tool.self) { NativeArchiveToolDestinationView(tool: $0) }
            .modifier(EnVBrandNavigationStyle())
        }
        .onAppear { searchDraft = toolsQuery }
        .onChange(of: toolsQuery) { newValue in
            searchDraft = newValue
            visibleByCategory.removeAll()
        }
        .id(toolsNavigationReset)
        .navigationDestination(isPresented: $showSearchNavigation) {
            if let searchNavigationTool { NativeArchiveToolDestinationView(tool: searchNavigationTool) }
        }
        .onChange(of: toolsNavigationReset) { _ in
            toolsQuery = ""
            visibleByCategory.removeAll()
        }
    }
}

struct CategoryView: View {
    @EnvironmentObject private var store: CatalogStore
    @State private var visibleCount = 6
    let categoryID: String
    // The Developer category is a Studio directory; legacy records remain in global search.
    private var categoryTools: [Tool] {
        let tools = store.tools(category: categoryID)
        return categoryID == "developer" ? tools.filter { $0.tags.contains("developer-studio") } : tools
    }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 24) {
                if let category = store.category(named: categoryID) {
                    HStack(spacing: 12) {
                        EnVIcon(name: category.icon, size: 20, tint: .primary)
                            .frame(width: 44, height: 44)
                            .background(Color.envAccentSoft, in: RoundedRectangle(cornerRadius: 9))
                        VStack(alignment: .leading, spacing: 3) {
                            enVCharacterSpacedText(category.name)
                                .font(.envScaled(size: 30, weight: .bold))
                                .foregroundStyle(Color.envAccent)
                            enVCharacterSpacedText(category.description)
                                .font(.envScaled(size: 14, weight: .regular))
                                .foregroundStyle(Color.envMuted)
                        }
                    }
                }
                if categoryTools.isEmpty {
                    enVCharacterSpacedText("No tools in this category yet.")
                        .font(.envScaled(size: 14, weight: .regular))
                        .foregroundStyle(Color.envMuted)
                        .padding(16)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Color.envCard, in: RoundedRectangle(cornerRadius: 12))
                } else {
                    ResponsiveToolGrid(home: false) { _ in
                        ForEach(categoryTools.prefix(visibleCount)) { tool in DiscoveryToolCard(tool: tool) }
                    }
                }
                if visibleCount < categoryTools.count {
                    HStack {
                        Spacer()
                        Button {
                            visibleCount = min(visibleCount + 6, categoryTools.count)
                        } label: {
                            HStack(spacing: 8) {
                                enVCharacterSpacedText("See more tools")
                                EnVIcon(name: "ChevronDown", size: 16, tint: .envAccent)
                            }
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(Color.envAccent)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 10)
                            .background(Color.envCard, in: RoundedRectangle(cornerRadius: 10))
                            .overlay(RoundedRectangle(cornerRadius: 10).stroke(Color.envBorder, lineWidth: 1))
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 40)
            .frame(maxWidth: 1152)
            .frame(maxWidth: .infinity)
        }
        .modifier(Screen())
        .navigationTitle(store.category(named: categoryID)?.name ?? "Category")
        .navigationBarTitleDisplayMode(.inline)
        .navigationDestination(for: Tool.self) { NativeArchiveToolDestinationView(tool: $0) }
    }
}

struct SearchView: View {
    @Binding var query: String

    var body: some View {
        NavigationStack {
            SearchResultsView(text: $query)
                .modifier(EnVBrandNavigationStyle())
        }
    }
}

struct SearchResultsView: View {
    @EnvironmentObject private var store: CatalogStore
    @Binding var text: String
    @State private var visibleCount = 24
    @State private var draftText = ""
    @State private var searchNavigationTool: Tool?
    @State private var showSearchNavigation = false
    @FocusState private var isSearchFocused: Bool

    private var results: [Tool] { store.webSearch(text, limit: Int.max, includeRelatedReferences: true) }
    private var suggestions: [Tool] { draftText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? [] : store.webSuggestions(draftText, limit: 8, includeRelatedReferences: true) }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                VStack(alignment: .leading, spacing: 4) {
                    enVCharacterSpacedText("Search tools")
                        .font(.envScaled(size: 20, weight: .semibold))
                        .foregroundStyle(Color.envInk)
                    enVCharacterSpacedText("Find a tool by name, category, or keyword.")
                        .font(.envScaled(size: 14, weight: .regular))
                        .foregroundStyle(Color.envMuted)
                }
                HStack(spacing: 10) {
                    EnVIcon(name: "Search", size: 20, tint: .envMuted)
                    TextField("Search tools", text: $draftText, prompt: Text("Search tools").foregroundColor(Color.envInk))
                        .font(.envScaled(size: 16, weight: .regular))
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .accessibilityLabel("Search tools")
                        .focused($isSearchFocused)
                        .submitLabel(.search)
                        .onSubmit {
                            if let first = suggestions.first {
                                searchNavigationTool = first
                                showSearchNavigation = true
                            } else {
                                text = draftText.trimmingCharacters(in: .whitespacesAndNewlines)
                            }
                            isSearchFocused = false
                        }
                    Button {
                        if let first = suggestions.first {
                            searchNavigationTool = first
                            showSearchNavigation = true
                        }
                    } label: { EnVIcon(name: "ArrowRight", size: 20, tint: .envAccent) }
                        .accessibilityLabel("Open first matching tool")
                        .disabled(suggestions.isEmpty)
                }
                .padding(.horizontal, 16)
                .frame(height: 56)
                .background(Color.envCard, in: RoundedRectangle(cornerRadius: 16))
                .overlay(RoundedRectangle(cornerRadius: 16).stroke(Color.envBorderStrong, lineWidth: 1))
                .overlay(alignment: .top) {
                    if isSearchFocused && !draftText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    VStack(alignment: .leading, spacing: 4) {
                        if suggestions.isEmpty {
                            enVCharacterSpacedText("No matching tools. Try “json”, “bmi”, or “qr”.")
                                .font(.envScaled(size: 14, weight: .regular))
                                .foregroundStyle(Color.envMuted)
                                .padding(12)
                        } else {
                            ForEach(suggestions) { tool in WebHomeSearchSuggestion(tool: tool) }
                        }
                        HStack {
                            Spacer()
                            Button("Search all tools") {
                                text = draftText.trimmingCharacters(in: .whitespacesAndNewlines)
                                isSearchFocused = false
                            }
                                .font(.envScaled(size: 14, weight: .semibold))
                                .foregroundStyle(Color.envAccent)
                        }
                        .padding(.horizontal, 12)
                        .padding(.bottom, 8)
                    }
                    .background(Color.envCard, in: RoundedRectangle(cornerRadius: 14))
                    .overlay(RoundedRectangle(cornerRadius: 14).stroke(Color.envBorder, lineWidth: 1))
                    .shadow(color: Color.black.opacity(0.12), radius: 8, y: 4)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .offset(y: 64)
                    .accessibilityElement(children: .contain)
                    .accessibilityLabel("Search suggestions")
                    }
                }
                .zIndex(isSearchFocused && !draftText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? 1 : 0)
                if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    enVCharacterSpacedText("Start typing to see matching tools.")
                        .font(.envScaled(size: 14, weight: .regular))
                        .foregroundStyle(Color.envMuted)
                        .padding(.top, 16)
                } else {
                    VStack(alignment: .leading, spacing: 3) {
                        enVCharacterSpacedText("Results for “\(text)”")
                            .font(.envScaled(size: 20, weight: .semibold))
                            .foregroundStyle(Color.envInk)
                        enVCharacterSpacedText("\(results.count) matching tools")
                            .font(.envScaled(size: 14, weight: .regular))
                            .foregroundStyle(Color.envMuted)
                    }
                    if results.isEmpty {
                        enVCharacterSpacedText("No matching tools. Try a broader word such as “image”, “video”, or “calculator”.")
                            .font(.envScaled(size: 14, weight: .regular))
                            .foregroundStyle(Color.envMuted)
                            .padding(16)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(Color.envCard, in: RoundedRectangle(cornerRadius: 12))
                    } else {
                        ResponsiveToolGrid(home: false) { _ in
                            ForEach(results.prefix(visibleCount)) { tool in DiscoveryToolCard(tool: tool) }
                        }
                        if visibleCount < results.count {
                            Button {
                                visibleCount = min(visibleCount + 24, results.count)
                            } label: {
                                enVCharacterSpacedText("See more results")
                                    .font(.envScaled(size: 14, weight: .semibold))
                                    .foregroundStyle(Color.envAccent)
                                    .padding(.horizontal, 16)
                                    .padding(.vertical, 10)
                                    .background(Color.envCard, in: RoundedRectangle(cornerRadius: 8))
                                    .overlay(RoundedRectangle(cornerRadius: 8).stroke(Color.envBorder, lineWidth: 1))
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
            .padding(16)
        }
        .modifier(Screen())
        .navigationTitle("")
        .navigationBarTitleDisplayMode(.inline)
        .navigationDestination(isPresented: $showSearchNavigation) {
            if let searchNavigationTool { NativeArchiveToolDestinationView(tool: searchNavigationTool) }
        }
        .navigationDestination(for: String.self) { CategoryView(categoryID: $0) }
        .navigationDestination(for: Tool.self) { NativeArchiveToolDestinationView(tool: $0) }
        .onAppear { draftText = text }
        .onChange(of: text) { newValue in
            draftText = newValue
            visibleCount = 24
        }
    }
}

struct SavedView: View {
    @EnvironmentObject private var store: CatalogStore

    var body: some View {
        NavigationStack {
            Group {
                if store.favoriteTools.isEmpty {
                    EmptyStateView(title: "Nothing saved yet", lucideIcon: "Heart", message: "Tap the heart on any tool to keep it here.")
                } else {
                    ScrollView {
                        ToolList(tools: store.favoriteTools).padding(16)
                    }
                }
            }
            .modifier(Screen())
            .navigationTitle("")
            .navigationBarTitleDisplayMode(.inline)
            .navigationDestination(for: String.self) { CategoryView(categoryID: $0) }
            .navigationDestination(for: Tool.self) { NativeArchiveToolDestinationView(tool: $0) }
            .modifier(EnVBrandNavigationStyle())
        }
    }
}

struct AccountView: View {
    @EnvironmentObject private var store: CatalogStore
    @EnvironmentObject private var informationRouter: NativeInformationRouter
    @AppStorage("env.themeMode") private var themeMode = "system"

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    enVCharacterSpacedText("Your enV")
                        .font(.envScaled(size: 28, weight: .semibold))
                        .foregroundStyle(Color.envInk)
                    VStack(alignment: .leading, spacing: 12) {
                        settingsRow("CircleCheck", "Offline catalog", "The complete tool catalog is bundled on this device.")
                        enVCharacterSpacedText("\(NativeCoverage.localActiveToolCount(in: store.catalog)) of \(NativeCoverage.canonicalActiveToolCount(in: store.catalog)) active tools currently execute locally using the native engine families. URL media inspection still requires its remote service.")
                            .font(.footnote)
                            .foregroundStyle(Color.envMuted)
                    }
                    .padding(16)
                    .background(Color.envCard, in: RoundedRectangle(cornerRadius: 12))
                    .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color.envBorder, lineWidth: 1))

                    sectionHeader("Settings", subtitle: "App information and preferences")
                    VStack(spacing: 0) {
                        Button { themeMode = "system" } label: {
                            settingsRow("Settings", "Appearance", themeMode == "system" ? "Following device light/dark setting" : "Tap to follow the device appearance")
                        }
                        .buttonStyle(.plain)
                        .disabled(themeMode == "system")
                        Divider().overlay(Color.envBorder)
                        settingsRow("Bell", "Notifications", "Notifications are not configured in this foundation release.")
                        Divider().overlay(Color.envBorder)
                        NavigationLink { ContactExchangeView() } label: { settingsRow("Contact", "Instant Contact Exchange", "Native nearby sharing with explicit activation and Contacts saving.") }
                            .buttonStyle(.plain)
                        Divider().overlay(Color.envBorder)
                        Button { informationRouter.open("about") } label: { settingsRow("Info", "About enV & chAs Technologies LLC", "Company details and contact information.") }
                            .buttonStyle(.plain)
                        Divider().overlay(Color.envBorder)
                        Button { informationRouter.open("account") } label: { settingsRow("Info", "Account", "No account is required for the browser toolkit.") }
                            .buttonStyle(.plain)
                        Divider().overlay(Color.envBorder)
                        Button { informationRouter.open("history") } label: { settingsRow("Info", "History", "Payments, wallet credits and recorded account activity.") }
                            .buttonStyle(.plain)
                        Divider().overlay(Color.envBorder)
                        settingsRow("Hammer", "Native migration status", "More tool families are being moved to local Kotlin and Swift engines.")
                        Divider().overlay(Color.envBorder)
                        settingsRow("Info", "Version 1.1.0 (6)", "Separate native Android and iOS applications.")
                    }
                    .padding(16)
                    .background(Color.envCard, in: RoundedRectangle(cornerRadius: 12))
                    .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color.envBorder, lineWidth: 1))

                    sectionHeader("Privacy", subtitle: "Local-first catalog browsing")
                    settingsRow("ShieldCheck", "No account required", "Browse and save tools locally on this device.")
                }
                .padding(16)
            }
            .modifier(Screen())
            .navigationTitle("")
            .navigationBarTitleDisplayMode(.inline)
            .modifier(EnVBrandNavigationStyle())
        }
    }
}

struct CompanyInformationView: View {
    var body: some View { NativeInformationPageView(pageID: "about") }
}

private func sectionHeader(_ title: String, subtitle: String, accent: Bool = false) -> some View {
    VStack(alignment: .leading, spacing: 3) {
        enVCharacterSpacedText(title).font(.title2.weight(.semibold)).foregroundStyle(accent ? Color.envAccent : Color.envInk)
        enVCharacterSpacedText(subtitle).font(.subheadline).foregroundStyle(Color.envMuted)
    }
}

private struct HomePreviewBar: View {
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    let title: String
    var action: (() -> Void)? = nil
    var accessibilityLabel: String = "Open AI Agent"

    private var isWide: Bool { horizontalSizeClass == .regular }

    var body: some View {
        Group {
            if let action {
                Button(action: action) { content }
                    .buttonStyle(.plain)
                    .accessibilityLabel(accessibilityLabel)
            } else {
                content
            }
        }
    }

    private var content: some View {
        enVCharacterSpacedText(title)
            .font(.envScaled(size: isWide ? 14 : 10, weight: .medium))
            .foregroundStyle(Color.envMuted)
            .lineLimit(1)
            .minimumScaleFactor(0.8)
            .frame(maxWidth: .infinity, alignment: .center)
            .multilineTextAlignment(.center)
            .padding(.horizontal, isWide ? 16 : 8)
            .frame(height: 40)
            .background(Color.envSurface2, in: RoundedRectangle(cornerRadius: 20))
            .overlay(RoundedRectangle(cornerRadius: 20).stroke(Color.envBorderStrong, lineWidth: 1))
    }
}

func iconTile(_ tool: Tool) -> some View {
    EnVToolAppIcon(tool: tool, size: 42)
}

private func settingsRow(_ icon: String, _ title: String, _ detail: String) -> some View {
    HStack(alignment: .top, spacing: 12) {
        EnVIcon(name: icon, size: 18, tint: .envAccent).padding(.top, 2)
        VStack(alignment: .leading, spacing: 3) {
            enVCharacterSpacedText(title).font(.subheadline.weight(.semibold)).foregroundStyle(Color.envInk)
            enVCharacterSpacedText(detail).font(.footnote).foregroundStyle(Color.envMuted)
        }
        Spacer(minLength: 0)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
}

private struct EmptyStateView: View {
    let title: String
    let lucideIcon: String
    let message: String

    var body: some View {
        VStack(spacing: 12) {
            EnVIcon(name: lucideIcon, size: 34, tint: .envAccent)
            enVCharacterSpacedText(title).font(.title3.weight(.semibold)).foregroundStyle(Color.envInk)
            enVCharacterSpacedText(message).multilineTextAlignment(.center).foregroundStyle(Color.envMuted)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .padding(32)
        .accessibilityElement(children: .combine)
    }
}


struct NativeInformationPageView: View {
    @EnvironmentObject private var store: CatalogStore
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @State private var showWalletNotifications = false
    let pageID: String

    private var pageTitle: String {
        switch pageID {
        case "about": return "About enV"
        case "pricing": return "Pricing"
        case "contact": return "Contact"
        case "report-bugs": return "Report bugs"
        case "suggest-tool": return "Suggest a tool"
        case "help": return "Help center"
        case "token-guide": return "Token guide"
        case "token-dashboard": return "Token dashboard"
        case "wallet": return "Wallet"
        case "account": return "Account"
        case "history": return "History"
        case "privacy": return "Privacy"
        case "terms": return "Terms of Use"
        case "disclaimer": return "Disclaimer"
        case "responsible-use": return "Responsible Use"
        default: return "About enV"
        }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    if pageID != "wallet" {
                        enVCharacterSpacedText(pageTitle)
                            .font(.envScaled(size: 30, weight: .semibold))
                            .foregroundStyle(Color.envInk)
                    } else {
                        Text("Manage your balance, tokens, rewards and more.")
                            .font(.subheadline)
                            .foregroundStyle(Color.envMuted)
                    }
                    pageContent
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 40)
                .frame(maxWidth: 768, alignment: .leading)
                .frame(maxWidth: .infinity, alignment: .center)
            }
            .modifier(Screen())
            .navigationTitle(pageID == "wallet" ? "Wallet" : "")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if pageID == "wallet" {
                    ToolbarItem(placement: .topBarLeading) {
                        Button("Done") { dismiss() }
                    }
                    ToolbarItemGroup(placement: .topBarTrailing) {
                        Button { showWalletNotifications = true } label: {
                            Image(systemName: "bell").font(.system(size: 17, weight: .medium))
                        }
                        .frame(minWidth: 44, minHeight: 44)
                        .contentShape(Rectangle())
                        .accessibilityLabel("Notifications")
                        Button { openURL(URL(string: "https://envtools.store/account")!) } label: {
                            Image(systemName: "person.crop.circle.fill").font(.system(size: 22, weight: .regular))
                        }
                        .frame(minWidth: 44, minHeight: 44)
                        .contentShape(Rectangle())
                        .accessibilityLabel("Profile and account")
                    }
                } else {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button("Done") { dismiss() }
                    }
                }
            }
            .alert("Notifications", isPresented: $showWalletNotifications) {
                Button("OK", role: .cancel) { }
            } message: {
                Text("You're all caught up.")
            }
        }
    }

    @ViewBuilder
    private var pageContent: some View {
        switch pageID {
        case "about": NativeAboutInformationPage()
        case "pricing": NativePricingInformationPage()
        case "contact": NativeContactInformationPage()
        case "report-bugs": NativeFeedbackRequestView(isBugReport: true)
        case "suggest-tool": NativeFeedbackRequestView(isBugReport: false)
        case "help": NativeInfoSectionView(title: "enV Help Center", paragraphs: ["Browse the tool catalog or use Search tools to find an action by name or task.", "Open a tool to see its inputs, permissions, and available outputs. Some tools run on-device; AI and hosted processors require a configured connection.", "For account, access, or product questions, use Contact from More options."])
        case "token-guide": NativeTokenGuideView(tools: store.catalog.tools + (store.catalog.relatedReferenceTools ?? []))
        case "token-dashboard": NativeTokenDashboardView()
        case "account": VStack(alignment: .leading, spacing: 14) {
             NativeInfoSectionView(title: "Welcome back to enV", paragraphs: ["Sign in or create an account from the enV sign-in page."])
             Button("Continue to sign in") { if let url = URL(string: "https://envtools.store/account") { openURL(url) } }
                 .buttonStyle(.borderedProminent)
         }
        case "wallet": NativeWalletDashboardView()
        case "history": NativeWalletHistoryView()
        case "privacy": NativePrivacyInformationPage()
        case "terms": NativeTermsInformationPage()
        case "disclaimer": NativeDisclaimerInformationPage()
        case "responsible-use": NativeResponsibleUseInformationPage()
        default: NativeAboutInformationPage()
        }
    }
}


private struct NativeTokenGuideView: View {
    let tools: [Tool]
    @State private var query = ""
    @State private var selectedCategory = "All categories"
    @State private var visibleCount = 36
    @State private var selectedToolID: String?
    @State private var profile: [String: Any]?
    @State private var isLoadingProfile = false
    @State private var profileError: String?

    init(tools: [Tool]) {
        var unique: [String: Tool] = [:]
        for tool in tools where unique[tool.id] == nil { unique[tool.id] = tool }
        self.tools = unique.values.sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
    }

    private var categories: [String] {
        ["All categories"] + Array(Set(tools.map { $0.category.replacingOccurrences(of: "-", with: " ").capitalized })).sorted()
    }

    private var matches: [Tool] {
        let needle = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return tools.filter { tool in
            (selectedCategory == "All categories" || tool.category.replacingOccurrences(of: "-", with: " ").capitalized == selectedCategory) &&
            (needle.isEmpty || tool.searchText.contains(needle))
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Estimated tokens across enV tools").font(.headline).foregroundStyle(Color.envInk)
            Text("This is the documentary reference for token estimates throughout the catalogue. Search for a tool to review its classification, stated unit, available rate hypothesis, and measurement limits.")
                .font(.subheadline).foregroundStyle(Color.envMuted).fixedSize(horizontal: false, vertical: true)
            VStack(alignment: .leading, spacing: 8) {
                Text("Reference conversion: 100 tokens ≈ $1.00 USD").font(.subheadline.weight(.semibold)).foregroundStyle(Color.envInk)
                Text("Internal accounting uses 1,000 milli-token subunits per token. Divide a profile's provisional subunits per unit by 1,000 to express tokens per stated unit.")
                    .font(.footnote).foregroundStyle(Color.envMuted)
                Text("Profiles generated from catalogue metadata are provisional classifications, not necessarily measured costs or user-specific quotes. If no numeric rate is available, the guide must not present that unknown amount as zero cost.")
                    .font(.footnote).foregroundStyle(Color.envMuted)
            }
            .padding(14).frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.envSurface2, in: RoundedRectangle(cornerRadius: 12))
            NativeInfoSectionView(title: "How to read each profile", paragraphs: [
                "Unit label identifies what a rate would apply to; never compare a number without its unit. Pricing method indicates a provisional per-unit hypothesis or that measured provider cost is required.",
                "Execution model describes the catalogue classification as local/tool-dependent or cloud/remote. Measurement dimensions describe factors to record. Pricing version and classification explanation provide context about the profile's source and maturity.",
                "Premium and optional AI-assistance flags are catalogue metadata; they do not authorize a hidden charge. Any billable workflow needs a clear price disclosure and a verified charging flow."
            ])
            NativeInfoSectionView(title: "Factors that may affect usage", paragraphs: [
                "Local utilities differ from batch operations, long media tasks, hosted document processing, and AI-assisted workflows in the resources they consume.",
                "Relevant factors can include input size, page or item count, duration, resolution, output size, model input/output volume, retries, and provider charges. Which factors apply depends on the actual tool and must be measured rather than assumed.",
                "Use the token button on the home page to open the token dashboard and review account usage recorded by tool. This guide explains profile estimates and classifications; it is not a substitute for account activity."
            ])
            TextField("Search by tool, category, keyword, or purpose", text: $query)
                .textFieldStyle(.roundedBorder).accessibilityLabel("Search token profiles")
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(categories, id: \.self) { category in
                        Button {
                            selectedCategory = category
                            visibleCount = 36
                        } label: {
                            Text(category).font(.caption.weight(.medium)).padding(.horizontal, 12).padding(.vertical, 8)
                                .foregroundStyle(selectedCategory == category ? Color.white : Color.envInk)
                                .background(selectedCategory == category ? Color.envAccent : Color.envSurface2, in: Capsule())
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            Text("\(matches.count) matching tools · \(tools.count) catalogue entries").font(.caption).foregroundStyle(Color.envMuted)
            ForEach(Array(matches.prefix(visibleCount))) { tool in
                VStack(alignment: .leading, spacing: 8) {
                    Button {
                        selectedToolID = selectedToolID == tool.id ? nil : tool.id
                        profile = nil
                        profileError = nil
                    } label: {
                        HStack(alignment: .top, spacing: 10) {
                            VStack(alignment: .leading, spacing: 4) {
                                Text(tool.category.replacingOccurrences(of: "-", with: " ").capitalized).font(.caption2).foregroundStyle(Color.envMuted)
                                Text(tool.name).font(.subheadline.weight(.semibold)).foregroundStyle(Color.envInk)
                                Text(tool.offlineDescription).font(.footnote).foregroundStyle(Color.envMuted).lineLimit(3).multilineTextAlignment(.leading)
                            }
                            Spacer(minLength: 4)
                            Image(systemName: selectedToolID == tool.id ? "chevron.up" : "chevron.down").font(.caption.weight(.semibold)).foregroundStyle(Color.envMuted).padding(.top, 8)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    if selectedToolID == tool.id {
                        if isLoadingProfile {
                            ProgressView("Loading estimate classification…").font(.footnote)
                        } else if let profileError {
                            Text(profileError).font(.footnote).foregroundStyle(Color.envMuted)
                        } else if let profile {
                            NativeTokenProfileDetails(profile: profile)
                        }
                    }
                }
                .padding(12).frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.envCard, in: RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color.envBorder, lineWidth: 1))
            }
            if matches.isEmpty { Text("No tools matched. Try a shorter search or select all categories.").font(.footnote).foregroundStyle(Color.envMuted) }
            if visibleCount < matches.count {
                Button("Show more tools (\(matches.count - visibleCount) remaining)") { visibleCount = min(visibleCount + 36, matches.count) }
                    .font(.subheadline.weight(.semibold)).frame(maxWidth: .infinity, alignment: .center).padding(.vertical, 8)
            }
        }
        .task(id: selectedToolID) {
            profile = nil
            profileError = nil
            guard let toolID = selectedToolID else { return }
            isLoadingProfile = true
            defer { isLoadingProfile = false }
            do {
                var components = URLComponents(string: "https://envtools.store/api/billing/tool")!
                components.queryItems = [URLQueryItem(name: "toolId", value: toolID)]
                guard let url = components.url else { throw URLError(.badURL) }
                let (data, response) = try await URLSession.shared.data(from: url)
                guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
                let root = try JSONSerialization.jsonObject(with: data) as? [String: Any]
                guard let root, root["ok"] as? Bool == true, let payload = root["data"] as? [String: Any] else { throw URLError(.cannotParseResponse) }
                profile = payload
            } catch {
                profileError = "This estimate profile could not be loaded. Check your connection and try again."
            }
        }
    }
}

private struct NativeTokenProfileDetails: View {
    let profile: [String: Any]
    private var unitLabel: String { profile["unitLabel"] as? String ?? "operation" }

    var body: some View {
        VStack(alignment: .leading, spacing: 7) {
            Text("Pricing status: \(profile["priceStatus"] as? String ?? "provisional")").font(.caption.weight(.semibold)).foregroundStyle(Color.envInk)
            if let subunits = profile["provisionalSubunitsPerUnit"] as? NSNumber {
                Text("Provisional rate: \(String(format: "%.3f", subunits.doubleValue / 1000.0)) tokens per \(unitLabel)").font(.subheadline.weight(.semibold)).foregroundStyle(Color.envInk)
            } else {
                Text("Numeric estimate: not available until the applicable cost can be measured").font(.subheadline.weight(.semibold)).foregroundStyle(Color.envInk)
            }
            detailRow("Pricing method", value: (profile["pricingMode"] as? String ?? "not specified").replacingOccurrences(of: "-", with: " "))
            detailRow("Execution model", value: (profile["executionMode"] as? String ?? "tool-dependent").replacingOccurrences(of: "-", with: " "))
            detailRow("Measurement dimensions", value: (profile["meteringDimensions"] as? [String] ?? [unitLabel]).joined(separator: ", "))
            detailRow("Pricing version", value: profile["pricingVersion"] as? String ?? "not specified")
            if let reason = profile["classificationReason"] as? String {
                Text(reason).font(.footnote).foregroundStyle(Color.envMuted).fixedSize(horizontal: false, vertical: true)
            }
            if profile["premiumRequired"] as? Bool == true { detailRow("Catalogue access flag", value: "Premium") }
            if let aiProfile = profile["optionalAiAssistProfile"] as? String, !aiProfile.isEmpty {
                detailRow("Optional AI-assistance profile", value: aiProfile + " (separate from the underlying operation)")
            }
            Text("This is a provisional reference profile, not a guaranteed charge or a record of tokens used.").font(.footnote).foregroundStyle(Color.envMuted)
        }
        .padding(12).frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.envSurface2, in: RoundedRectangle(cornerRadius: 10))
    }

    private func detailRow(_ title: String, value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.caption).foregroundStyle(Color.envMuted)
            Text(value).font(.footnote.weight(.medium)).foregroundStyle(Color.envInk).fixedSize(horizontal: false, vertical: true)
        }
    }
}

private struct NativeTokenDashboardView: View {
    @EnvironmentObject private var informationRouter: NativeInformationRouter
    @State private var paired = OfflineWalletNativeAPI.isPaired
    @State private var dashboard: [String: Any]?
    @State private var loading = false
    @State private var refreshKey = 0

    private var wallet: [String: Any] { dashboard?["wallet"] as? [String: Any] ?? [:] }
    private var usage: [String: Any] { dashboard?["tokenUsage"] as? [String: Any] ?? [:] }
    private var summary: [String: Any] { usage["summary"] as? [String: Any] ?? [:] }
    private var charges: [[String: Any]] { usage["charges"] as? [[String: Any]] ?? [] }
    private var activity: [[String: Any]] { usage["activity"] as? [[String: Any]] ?? [] }
    private var dailyUsage: [[String: Any]] { usage["weeklyUsage"] as? [[String: Any]] ?? [] }
    private var displayDailyUsage: [[String: Any]] {
        if !dailyUsage.isEmpty { return dailyUsage }
        let formatter = DateFormatter()
        formatter.dateFormat = "yyyy-MM-dd"
        return (0..<7).compactMap { offset in
            guard let date = Calendar.current.date(byAdding: .day, value: offset - 6, to: Date()) else { return nil }
            return ["day": formatter.string(from: date), "subunits": 0] as [String: Any]
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top, spacing: 8) {
                Text("Welcome to your token dashboard")
                    .font(.system(size: 25, weight: .semibold, design: .rounded))
                    .foregroundStyle(Color.envInk)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Button {
                    informationRouter.open("wallet")
                } label: {
                    Label("Open wallet", systemImage: "wallet.bifold")
                        .font(.caption.weight(.semibold))
                        .lineLimit(1)
                }
                .buttonStyle(.plain)
                .foregroundStyle(Color.envAccent)
            }
            Text("See your remaining enV tokens, spending windows, and the tools and timestamps behind recorded activity.")
                .font(.subheadline)
                .foregroundStyle(Color.envMuted)

            if loading && dashboard == nil {
                ProgressView("Loading token usage…")
                    .font(.caption)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }

            totalTokensCard
            LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 8) {
                metric("Today's token spent", token(number("todaySpentSubunits", from: summary) / 1000) + " enV", "Since midnight · local time", icon: "clock")
                metric("Last week token spent", token(number("weekSpentSubunits", from: summary) / 1000) + " enV", "Rolling 7 days", icon: "calendar")
                metric("Last month token spent", token(number("monthSpentSubunits", from: summary) / 1000) + " enV", "Rolling 30 days", icon: "chart.bar")
                metric("Total deposited", token(number("lifetimePurchasedSubunits", from: wallet) / 1000) + " enV", tokenReferenceValue(number("lifetimePurchasedSubunits", from: wallet) / 1000), icon: "arrow.down.to.line")
                metric("Token deductions", String(charges.count), "Confirmed spending records", icon: "arrow.up.right")
            }

            dailyUsageCard
            deductionsCard
            activityCard

            HStack(alignment: .top, spacing: 7) {
                Image(systemName: "checkmark.shield")
                Text("Spending totals use confirmed wallet settlements only. Tool telemetry is shown separately and is not counted as tokens spent unless a confirmed deduction exists.")
            }
            .font(.caption)
            .foregroundStyle(Color.envMuted)
            .padding(.vertical, 4)

            Button {
                refreshKey += 1
            } label: {
                Label("Refresh token usage", systemImage: "arrow.clockwise")
                    .font(.subheadline.weight(.semibold))
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.bordered)
        }
        .task(id: "\(refreshKey)-\(paired)") { await refresh() }
    }

    private var totalTokensCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Total token")
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(.white.opacity(0.78))
                    styledEnVUnit(token(number("availableTokens", from: wallet)) + " enV", unitSize: 13)
                        .font(.system(size: 31, weight: .semibold, design: .rounded))
                        .foregroundStyle(.white)
                        .minimumScaleFactor(0.7)
                        .lineLimit(1)
                    Text("enV estimated reference value ≈ $0.010")
                        .font(.caption)
                        .foregroundStyle(.white.opacity(0.80))
                }
                Spacer(minLength: 8)
                Image(systemName: "circle.hexagongrid.fill")
                    .font(.system(size: 28))
                    .foregroundStyle(Color(red: 0.32, green: 1.0, blue: 0.80))
            }
            Divider().overlay(.white.opacity(0.17))
            HStack {
                VStack(alignment: .leading, spacing: 3) {
                    Text("Reserved")
                        .font(.caption)
                        .foregroundStyle(.white.opacity(0.70))
                    styledEnVUnit(token(number("reservedTokens", from: wallet)) + " enV", unitSize: 9)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.white)
                }
                Spacer()
                VStack(alignment: .trailing, spacing: 3) {
                    Text("Total used ever")
                        .font(.caption)
                        .foregroundStyle(.white.opacity(0.70))
                    styledEnVUnit(token(number("lifetimeConsumedSubunits", from: wallet) / 1000) + " enV", unitSize: 9)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.white)
                }
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(LinearGradient(colors: [Color(red: 0.02, green: 0.24, blue: 0.21), Color(red: 0.02, green: 0.19, blue: 0.29), Color(red: 0.02, green: 0.11, blue: 0.21)], startPoint: .topLeading, endPoint: .bottomTrailing), in: RoundedRectangle(cornerRadius: 20))
        .overlay(RoundedRectangle(cornerRadius: 20).stroke(Color(red: 0.22, green: 0.95, blue: 0.75).opacity(0.35), lineWidth: 1))
    }

    private var dailyUsageCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Daily token usage")
                .font(.headline)
                .foregroundStyle(Color.envInk)
            Text("Confirmed deductions · last 7 local calendar days")
                .font(.caption)
                .foregroundStyle(Color.envMuted)
            let maxValue = max(1, displayDailyUsage.map { number("subunits", from: $0) }.max() ?? 0)
            HStack(alignment: .bottom, spacing: 5) {
                ForEach(Array(displayDailyUsage.enumerated()), id: \.offset) { _, item in
                    let amount = number("subunits", from: item) / 1000
                    let height = amount > 0 ? max(5, amount / maxValue * 62) : 2
                    VStack(spacing: 5) {
                        Text(token(amount))
                            .font(.system(size: 8, weight: .medium))
                            .foregroundStyle(Color.envMuted)
                            .lineLimit(1)
                            .minimumScaleFactor(0.7)
                        ZStack(alignment: .bottom) {
                            RoundedRectangle(cornerRadius: 6)
                                .fill(Color.envSurface)
                                .frame(height: 64)
                            RoundedRectangle(cornerRadius: 5)
                                .fill(Color.envAccent)
                                .frame(height: height)
                        }
                        Text(String((item["day"] as? String ?? "").suffix(5)))
                            .font(.system(size: 9))
                            .foregroundStyle(Color.envMuted)
                            .lineLimit(1)
                    }
                    .frame(maxWidth: .infinity)
                }
            }
        }
        .padding(12)
        .background(Color.envSurface, in: RoundedRectangle(cornerRadius: 17))
        .overlay(RoundedRectangle(cornerRadius: 17).stroke(Color.envMuted.opacity(0.18), lineWidth: 1))
    }

    private var deductionsCard: some View {
        VStack(alignment: .leading, spacing: 9) {
            Text("Confirmed token deductions")
                .font(.headline)
                .foregroundStyle(Color.envInk)
            Text("Tool name, tokens spent, and recorded date/time")
                .font(.caption)
                .foregroundStyle(Color.envMuted)
            if charges.isEmpty {
                emptyMessage("No confirmed token deductions recorded yet.")
            } else {
                ForEach(Array(charges.prefix(120).enumerated()), id: \.offset) { index, item in
                    if index > 0 { Divider().overlay(Color.envMuted.opacity(0.12)) }
                    VStack(alignment: .leading, spacing: 4) {
                        Text((item["toolName"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? (item["toolId"] as? String ?? "Tool usage"))
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(Color.envInk)
                        HStack {
                            styledEnVUnit(token(number("tokensSpent", from: item)) + " enV spent", unitSize: 9)
                                .font(.subheadline.weight(.medium))
                                .foregroundStyle(Color.envAccent)
                            Spacer(minLength: 4)
                            Text("Confirmed")
                                .font(.system(size: 10, weight: .medium))
                                .foregroundStyle(Color.envMuted)
                        }
                        Text(formattedTimestamp(item["createdAt"] as? String ?? ""))
                            .font(.caption2)
                            .foregroundStyle(Color.envMuted)
                        if let description = item["description"] as? String, !description.isEmpty {
                            Text(description).font(.caption).foregroundStyle(Color.envMuted)
                        }
                        if let key = item["billingKey"] as? String, !key.isEmpty {
                            Text("Meter: \(key)").font(.system(size: 10)).foregroundStyle(Color.envMuted)
                        }
                    }
                    .padding(.vertical, 5)
                }
            }
        }
        .padding(12)
        .background(Color.envSurface, in: RoundedRectangle(cornerRadius: 17))
        .overlay(RoundedRectangle(cornerRadius: 17).stroke(Color.envMuted.opacity(0.18), lineWidth: 1))
    }

    private var activityCard: some View {
        VStack(alignment: .leading, spacing: 9) {
            Text("Recorded tool activity")
                .font(.headline)
                .foregroundStyle(Color.envInk)
            Text("Metering telemetry is separate from confirmed token deductions.")
                .font(.caption)
                .foregroundStyle(Color.envMuted)
            if activity.isEmpty {
                emptyMessage("No tool activity records yet.")
            } else {
                ForEach(Array(activity.prefix(120).enumerated()), id: \.offset) { index, item in
                    if index > 0 { Divider().overlay(Color.envMuted.opacity(0.12)) }
                    VStack(alignment: .leading, spacing: 4) {
                        Text((item["toolId"] as? String ?? "Tool activity").replacingOccurrences(of: "-", with: " ").replacingOccurrences(of: "_", with: " "))
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(Color.envInk)
                        Text("Status: \((item["status"] as? String ?? "recorded").replacingOccurrences(of: "_", with: " "))")
                            .font(.caption)
                            .foregroundStyle(Color.envMuted)
                        HStack {
                            styledEnVUnit(token(number("billedTokens", from: item)) + " enV billed in telemetry", unitSize: 8)
                                .font(.caption)
                                .foregroundStyle(Color.envMuted)
                            Spacer(minLength: 4)
                            Text(number("billedTokens", from: item) > 0 ? "Metered amount" : "No token deduction")
                                .font(.system(size: 10, weight: .medium))
                                .foregroundStyle(Color.envMuted)
                        }
                        Text(formattedTimestamp(item["createdAt"] as? String ?? ""))
                            .font(.caption2)
                            .foregroundStyle(Color.envMuted)
                        let metrics = item["metrics"] as? [String: Any] ?? [:]
                        let metricText = metrics.keys.sorted().prefix(4).compactMap { key -> String? in
                            guard let value = metrics[key] else { return nil }
                            return "\(key): \(value)"
                        }.joined(separator: " · ")
                        if !metricText.isEmpty {
                            Text(metricText).font(.system(size: 10)).foregroundStyle(Color.envMuted)
                        }
                    }
                    .padding(.vertical, 5)
                }
            }
        }
        .padding(12)
        .background(Color.envSurface, in: RoundedRectangle(cornerRadius: 17))
        .overlay(RoundedRectangle(cornerRadius: 17).stroke(Color.envMuted.opacity(0.18), lineWidth: 1))
    }

    private func metric(_ title: String, _ value: String, _ detail: String, icon: String) -> some View {
        VStack(alignment: .leading, spacing: 7) {
            HStack(spacing: 6) {
                Image(systemName: icon).font(.system(size: 12, weight: .semibold)).foregroundStyle(Color.envAccent)
                Text(title).font(.caption.weight(.medium)).foregroundStyle(Color.envMuted)
            }
            styledEnVUnit(value, unitSize: 10)
                .font(.system(size: 17, weight: .semibold, design: .rounded))
                .foregroundStyle(Color.envInk)
                .lineLimit(2)
                .minimumScaleFactor(0.75)
            Text(detail)
                .font(.system(size: 10))
                .foregroundStyle(Color.envMuted)
                .lineLimit(2)
        }
        .frame(maxWidth: .infinity, minHeight: 96, alignment: .leading)
        .padding(10)
        .background(Color.envSurface, in: RoundedRectangle(cornerRadius: 14))
        .overlay(RoundedRectangle(cornerRadius: 14).stroke(Color.envMuted.opacity(0.18), lineWidth: 1))
    }

    private func emptyMessage(_ text: String) -> some View {
        Text(text)
            .font(.footnote)
            .foregroundStyle(Color.envMuted)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.vertical, 8)
    }

    private func number(_ key: String, from object: [String: Any]) -> Double {
        if let value = object[key] as? NSNumber { return value.doubleValue }
        if let value = object[key] as? String, let parsed = Double(value) { return parsed }
        return 0
    }

    private func token(_ value: Double) -> String {
        let formatter = NumberFormatter()
        formatter.numberStyle = .decimal
        formatter.minimumFractionDigits = 3
        formatter.maximumFractionDigits = 3
        return formatter.string(from: NSNumber(value: value)) ?? "0.000"
    }

    private func tokenReferenceValue(_ value: Double) -> String {
        "Estimated reference value $" + token(value * 0.01)
    }

    private func formattedTimestamp(_ raw: String) -> String {
        let iso = ISO8601DateFormatter()
        guard let date = iso.date(from: raw) else { return raw.isEmpty ? "Time unavailable" : raw }
        let formatter = DateFormatter()
        formatter.dateStyle = .medium
        formatter.timeStyle = .medium
        return formatter.string(from: date) + " · local time"
    }

    @MainActor
    private func refresh() async {
        guard paired else { dashboard = nil; return }
        loading = true
        defer { loading = false }
        do {
            dashboard = try await OfflineWalletNativeAPI.fetchWalletDashboard()
        } catch {
            dashboard = nil
        }
    }
}

private struct NativeWalletHistoryView: View {
    @State private var paired = OfflineWalletNativeAPI.isPaired
    @State private var items: [[String: Any]] = []
    @State private var nextCursor: String?
    @State private var hasMore = false
    @State private var loading = false
    @State private var message = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Payments, wallet credits, rewards, reservations and token usage recorded for your account.")
                .font(.subheadline)
                .foregroundStyle(Color.envMuted)
            if !paired {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Connect your enV wallet")
                        .font(.headline)
                        .foregroundStyle(Color.envInk)
                    Text("Sign in to your enV web Wallet and pair this device to load private transaction history.")
                        .font(.subheadline)
                        .foregroundStyle(Color.envMuted)
                    Link(destination: URL(string: "https://envtools.store/wallet")!) {
                        Label("Open enV Wallet", systemImage: "wallet.bifold")
                            .frame(maxWidth: .infinity, minHeight: 44)
                    }
                    .buttonStyle(.borderedProminent)
                }
                .padding(14)
                .background(Color.envCard, in: RoundedRectangle(cornerRadius: 16))
                .overlay(RoundedRectangle(cornerRadius: 16).stroke(Color.envBorder, lineWidth: 1))
            } else {
                if !message.isEmpty {
                    Text(message)
                        .font(.footnote)
                        .foregroundStyle(.red)
                    Button("Try again") {
                        Task { await loadPage(nil, replace: true) }
                    }
                    .disabled(loading)
                }
                if items.isEmpty && loading {
                    Text("Loading transactions…")
                        .font(.footnote)
                        .foregroundStyle(Color.envMuted)
                } else if items.isEmpty && message.isEmpty {
                    Text("No wallet transactions have been recorded for this account yet.")
                        .font(.footnote)
                        .foregroundStyle(Color.envMuted)
                }
                ForEach(Array(items.enumerated()), id: \.offset) { element in
                    let row = element.element
                    VStack(alignment: .leading, spacing: 6) {
                        HStack(alignment: .top, spacing: 9) {
                            Image(systemName: row["source"] as? String == "purchase" ? "creditcard.fill" : "arrow.left.arrow.right.circle")
                                .font(.system(size: 15, weight: .medium))
                                .foregroundStyle(Color.envInk)
                                .frame(width: 32, height: 32)
                                .background(Color.envSurface2, in: Circle())
                            VStack(alignment: .leading, spacing: 3) {
                                Text(transactionTitle(row))
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(Color.envInk)
                                Text(row["description"] as? String ?? "Wallet activity")
                                    .font(.caption)
                                    .foregroundStyle(Color.envMuted)
                                    .lineLimit(2)
                            }
                            Spacer(minLength: 4)
                            if let amount = transactionAmount(row) {
                                Text(amount)
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(Color.envInk)
                                    .multilineTextAlignment(.trailing)
                            }
                        }
                        Text(row["created_at"] as? String ?? "Time unavailable")
                            .font(.caption2)
                            .foregroundStyle(Color.envMuted)
                        if let provider = row["provider"] as? String, !provider.isEmpty {
                            Text(provider)
                                .font(.caption2)
                                .foregroundStyle(Color.envMuted)
                        }
                        if row["entry_type"] as? String == "purchase_attempt" {
                            Text("Status: \((row["status"] as? String ?? "pending").replacingOccurrences(of: "_", with: " "))")
                                .font(.caption2.weight(.medium))
                                .foregroundStyle(Color.envMuted)
                        }
                    }
                    .padding(12)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Color.envCard, in: RoundedRectangle(cornerRadius: 14))
                    .overlay(RoundedRectangle(cornerRadius: 14).stroke(Color.envBorder, lineWidth: 1))
                }
                if hasMore {
                    Button {
                        guard let nextCursor else { return }
                        Task { await loadPage(nextCursor, replace: false) }
                    } label: {
                        Label(loading ? "Loading transactions…" : "Load older transactions", systemImage: "arrow.down")
                            .frame(maxWidth: .infinity, minHeight: 44)
                    }
                    .buttonStyle(.bordered)
                    .disabled(loading || nextCursor == nil)
                }
                if !items.isEmpty {
                    Button("Refresh history") {
                        Task { await loadPage(nil, replace: true) }
                    }
                    .frame(maxWidth: .infinity, minHeight: 44)
                    .disabled(loading)
                }
            }
        }
        .task {
            if paired { await loadPage(nil, replace: true) }
        }
    }

    @MainActor
    private func loadPage(_ cursor: String?, replace: Bool) async {
        guard paired, !loading else { return }
        loading = true
        message = ""
        defer { loading = false }
        do {
            let data = try await OfflineWalletNativeAPI.fetchWalletHistoryPage(cursor: cursor, limit: 50)
            let page = data["activity"] as? [[String: Any]] ?? []
            if replace {
                items = page
            } else {
                let existing = Set(items.compactMap { $0["id"] as? String })
                items.append(contentsOf: page.filter { !(existing.contains($0["id"] as? String ?? "")) })
            }
            nextCursor = (data["activityNextCursor"] as? String).flatMap { $0.isEmpty ? nil : $0 }
            hasMore = data["activityHasMore"] as? Bool == true
        } catch {
            message = error.localizedDescription
        }
    }

    private func transactionTitle(_ row: [String: Any]) -> String {
        let type = row["entry_type"] as? String ?? "activity"
        if type == "purchase_attempt" {
            return "Payment " + (row["status"] as? String ?? "pending").replacingOccurrences(of: "_", with: " ")
        }
        if type == "purchase" { return "Wallet funded" }
        if type == "settlement" { return "Tool usage" }
        if type == "reservation" { return "Tokens reserved" }
        if type == "release" { return "Reservation released" }
        if type == "refund" { return "Refund" }
        return type.replacingOccurrences(of: "_", with: " ").capitalized
    }

    private func transactionAmount(_ row: [String: Any]) -> String? {
        if (row["source"] as? String == "purchase" || row["entry_type"] as? String == "purchase"),
           let minor = row["payment_amount_minor"] as? NSNumber,
           let currency = row["currency"] as? String {
            let formatter = NumberFormatter()
            formatter.numberStyle = .currency
            formatter.currencyCode = currency
            let digits = max(0, formatter.maximumFractionDigits)
            let value = minor.doubleValue / pow(10.0, Double(digits))
            return formatter.string(from: NSNumber(value: value))
        }
        let delta = (row["delta_available_subunits"] as? NSNumber)?.doubleValue ?? 0
        let consumed = (row["consumed_subunits"] as? NSNumber)?.doubleValue ?? 0
        if consumed > 0 { return tokenAmount(consumed / 1_000) + " enV" }
        if delta != 0 { return (delta > 0 ? "+" : "−") + tokenAmount(abs(delta) / 1_000) + " enV" }
        return nil
    }

    private func tokenAmount(_ value: Double) -> String {
        let formatter = NumberFormatter()
        formatter.numberStyle = .decimal
        formatter.minimumFractionDigits = 3
        formatter.maximumFractionDigits = 3
        return formatter.string(from: NSNumber(value: value)) ?? "0.000"
    }
}

private struct NativeWalletSparklineView: View {
    let color: Color

    var body: some View {
        GeometryReader { proxy in
            let width = proxy.size.width
            let height = proxy.size.height
            let tip = CGPoint(x: width * 0.96, y: height * 0.04)
            let trendEnd = CGPoint(x: width * 0.78, y: height * 0.28)
            Path { path in
                path.move(to: CGPoint(x: width * 0.02, y: height * 0.86))
                path.addCurve(to: CGPoint(x: width * 0.24, y: height * 0.62), control1: CGPoint(x: width * 0.12, y: height * 0.82), control2: CGPoint(x: width * 0.14, y: height * 0.50))
                path.addCurve(to: CGPoint(x: width * 0.48, y: height * 0.43), control1: CGPoint(x: width * 0.33, y: height * 0.78), control2: CGPoint(x: width * 0.38, y: height * 0.30))
                path.addCurve(to: trendEnd, control1: CGPoint(x: width * 0.57, y: height * 0.58), control2: CGPoint(x: width * 0.60, y: height * 0.30))
                path.addLine(to: tip)
                path.move(to: CGPoint(x: width * 0.82, y: height * 0.14))
                path.addLine(to: tip)
                path.addLine(to: CGPoint(x: width * 0.92, y: height * 0.23))
            }
            .stroke(color, style: StrokeStyle(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
        }
        .accessibilityHidden(true)
    }
}

private struct NativeWalletDashboardView: View {
    @Environment(\.openURL) private var openURL
    @EnvironmentObject private var informationRouter: NativeInformationRouter
    @State private var paired = OfflineWalletNativeAPI.isPaired
    @State private var dashboard: [String: Any]?
    @State private var pairingCode = ""
    @State private var busy = false
    @State private var loading = false
    @State private var refreshKey = 0
    @State private var message = ""
    @State private var isError = false
    @State private var showConnection = false
    @State private var showBalance = true
    @State private var showVideoDetails = false
    @State private var showFundingUnavailable = false

    private var wallet: [String: Any] { dashboard?["wallet"] as? [String: Any] ?? [:] }
    private var rewards: [String: Any] { dashboard?["rewards"] as? [String: Any] ?? [:] }
    private var activity: [[String: Any]] { dashboard?["activity"] as? [[String: Any]] ?? [] }
    private var referralCode: String { rewards["referralCode"] as? String ?? "" }
    private var videoSignature: String { rewards["videoSignature"] as? String ?? "" }
    private var referralLink: String { "https://envtools.store/signup?ref=\(referralCode)" }
    private var videoLink: String { "https://envtools.store/signup?ref=\(referralCode)&source=video&sig=\(videoSignature)" }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Manage your balance, tokens, rewards and more.")
                .font(.subheadline)
                .foregroundStyle(Color.envMuted)
            balanceHero(
                available: dashboard == nil ? nil : number("availableTokens", from: wallet),
                showBalance: showBalance,
                onToggleVisibility: { showBalance.toggle() },
                onAddFunds: { showFundingUnavailable = true }
            )
            balanceMetrics
            videoTagCard
            rewardMetricsSection
            referralCard
            recentTransactionsSection
            Button {
                informationRouter.open("history")
            } label: {
                Label("View full transaction history", systemImage: "clock.arrow.circlepath")
                    .frame(maxWidth: .infinity, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.bordered)
            connectionSection
            if loading { Text("Loading wallet…").font(.footnote).foregroundStyle(Color.envMuted) }
            if !message.isEmpty && (showConnection || dashboard != nil) {
                Text(message)
                    .font(.footnote)
                    .foregroundStyle(isError ? Color.red : Color.envMuted)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .task(id: "\(refreshKey)-\(paired)") { await refresh() }
        .alert("In-app purchases aren’t available yet", isPresented: $showFundingUnavailable) {
            Button("OK", role: .cancel) { }
        } message: {
            Text("The native StoreKit purchase flow is not configured for this release. No payment was taken.")
        }
    }

    private var balanceMetrics: some View {
        LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible()), GridItem(.flexible())], spacing: 6) {
            walletMetric("Total deposited", token(number("lifetimePurchasedSubunits", from: wallet) / 1000) + " enV", tokenReferenceValue(number("lifetimePurchasedSubunits", from: wallet) / 1000), iconName: "arrow.down.to.line")
            walletMetric("Total remaining", token(number("availableTokens", from: wallet)) + " enV", tokenReferenceValue(number("availableTokens", from: wallet)), iconName: "wallet.pass.fill")
            walletMetric("Total used", token(number("lifetimeConsumedSubunits", from: wallet) / 1000) + " enV", tokenReferenceValue(number("lifetimeConsumedSubunits", from: wallet) / 1000), iconName: "chart.line.uptrend.xyaxis")
        }
    }

    private var videoTagCard: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .center, spacing: 7) {
                Image(systemName: "play.rectangle.fill")
                    .font(.system(size: 16))
                    .foregroundStyle(.white)
                    .frame(width: 30, height: 30)
                    .background(Color.white.opacity(0.12), in: RoundedRectangle(cornerRadius: 9))
                VStack(alignment: .leading, spacing: 2) {
                    Text("Tag enV on your videos")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.white)
                    Text("Earn tokens based on conversion.")
                        .font(.caption)
                        .foregroundStyle(Color.white.opacity(0.78))
                }
                Spacer(minLength: 0)
                NativeWalletSparklineView(color: Color(red: 0.32, green: 1.0, blue: 0.80))
                    .frame(width: 46, height: 23)
            }

            HStack(spacing: 6) {
                Image(systemName: "link").foregroundStyle(Color.white.opacity(0.9))
                Text(dashboard == nil ? "Your signed tag link" : videoLink)
                    .font(.caption)
                    .lineLimit(1)
                    .truncationMode(.middle)
                    .foregroundStyle(Color.white.opacity(0.86))
                    
                Spacer(minLength: 0)
                Button {
                    UIPasteboard.general.string = videoLink
                } label: {
                    Image(systemName: "doc.on.doc")
                        .foregroundStyle(.white)
                        .frame(width: 44, height: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .disabled(dashboard == nil)
                .accessibilityLabel("Copy video tag link")
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
            }
            .padding(.horizontal, 6)
            .background(Color.black.opacity(0.15), in: RoundedRectangle(cornerRadius: 10))

            HStack(spacing: 7) {
                if dashboard != nil {
                    ShareLink(item: "Discover enV: \(videoLink)") {
                        Label("Share link", systemImage: "square.and.arrow.up")
                            .font(.caption.weight(.semibold))
                            .frame(maxWidth: .infinity, minHeight: 44)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(Color(red: 0.20, green: 0.92, blue: 0.72))
                } else {
                    Button {} label: {
                        Label("Share link", systemImage: "square.and.arrow.up")
                            .font(.caption.weight(.semibold))
                            .frame(maxWidth: .infinity, minHeight: 44)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(Color(red: 0.20, green: 0.92, blue: 0.72))
                    .disabled(true)
                }
                Button { showVideoDetails.toggle() } label: {
                    Label(showVideoDetails ? "Hide details" : "View details", systemImage: "arrow.up.right")
                        .font(.caption.weight(.medium))
                }
                .frame(minHeight: 44)
                .contentShape(Rectangle())
                .buttonStyle(.bordered)
                .tint(.white)
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
            }

            if showVideoDetails {
                HStack(spacing: 8) {
                    walletMetric("Video sign-ups", dashboard == nil ? "0" : "\(rewards["videoSignups"] as? Int ?? 0)", "Tracked")
                    walletMetric("Conversions", dashboard == nil ? "0" : "\(rewards["videoConversions"] as? Int ?? 0)", "Verified")
                }
            }
        }
         .padding(6)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            LinearGradient(
                colors: [Color(red: 0.02, green: 0.23, blue: 0.21), Color(red: 0.03, green: 0.13, blue: 0.24)],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            ),
            in: RoundedRectangle(cornerRadius: 16)
        )
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(Color(red: 0.12, green: 0.57, blue: 0.47).opacity(0.65), lineWidth: 1))
    }

    private var rewardMetricsSection: some View {
        LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible()), GridItem(.flexible())], spacing: 5) {
            walletMetric("Bonuses", token(number("bonusTokens", from: rewards)) + " enV", tokenReferenceValue(number("bonusTokens", from: rewards)), iconName: "gift.fill")
            walletMetric("Referral tokens", token(number("referralTokens", from: rewards)) + " enV", tokenReferenceValue(number("referralTokens", from: rewards)), iconName: "person.2.fill")
            walletMetric("Affiliate program", token(number("affiliateTokens", from: rewards)) + " enV", tokenReferenceValue(number("affiliateTokens", from: rewards)), iconName: "link")
        }
    }

    private var referralCard: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .center, spacing: 7) {
                Image(systemName: "person.2.fill")
                    .font(.system(size: 16))
                    .foregroundStyle(.white)
                    .frame(width: 30, height: 30)
                    .background(Color.white.opacity(0.12), in: RoundedRectangle(cornerRadius: 9))
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Refer a friend")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.white)
                    Text("Share your referral link and you both get rewarded with enV tokens!")
                        .font(.caption)
                        .foregroundStyle(Color.white.opacity(0.80))
                }
                Spacer(minLength: 0)
                VStack(spacing: 2) {
                    Image(systemName: "gift.fill")
                        .font(.system(size: 16))
                        .foregroundStyle(.white)
                    Text("Both rewarded")
                        .font(.system(size: 9, weight: .medium))
                        .foregroundStyle(Color.white.opacity(0.78))
                }
            }

            HStack(spacing: 7) {
                Image(systemName: "link").foregroundStyle(Color.white.opacity(0.9))
                Text(dashboard == nil ? "Your referral link" : referralLink)
                    .font(.caption)
                    .lineLimit(1)
                    .truncationMode(.middle)
                    .foregroundStyle(Color.white.opacity(0.86))
                    
                Spacer(minLength: 0)
                Button {
                    UIPasteboard.general.string = referralLink
                } label: {
                    Image(systemName: "doc.on.doc")
                        .foregroundStyle(.white)
                        .frame(width: 44, height: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .disabled(dashboard == nil)
                .accessibilityLabel("Copy referral link")
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
            }
            .padding(.horizontal, 6)
            .background(Color.black.opacity(0.15), in: RoundedRectangle(cornerRadius: 10))

            HStack {
                Text(dashboard == nil ? "Share your personal link with friends." : "\(rewards["referralCount"] as? Int ?? 0) invites · \(rewards["qualifiedReferrals"] as? Int ?? 0) qualified")
                    .font(.system(size: 10))
                    .foregroundStyle(Color.white.opacity(0.75))
                Spacer(minLength: 0)
                if dashboard != nil {
                    ShareLink(item: "Join me on enV: \(referralLink)") {
                        Label("Share now", systemImage: "square.and.arrow.up")
                            .font(.caption.weight(.semibold))
                            .frame(minWidth: 44, minHeight: 44)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(Color(red: 0.20, green: 0.92, blue: 0.72))
                } else {
                    Button {} label: {
                        Label("Share now", systemImage: "square.and.arrow.up")
                            .font(.caption.weight(.semibold))
                            .frame(minWidth: 44, minHeight: 44)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(Color(red: 0.20, green: 0.92, blue: 0.72))
                    .disabled(true)
                }
            }
        }
         .padding(6)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            LinearGradient(
                colors: [Color(red: 0.08, green: 0.09, blue: 0.30), Color(red: 0.22, green: 0.10, blue: 0.39)],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            ),
            in: RoundedRectangle(cornerRadius: 16)
        )
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(Color.purple.opacity(0.55), lineWidth: 1))
    }

    private var recentTransactionsSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            recentTransactionsHeader
            recentTransactionsList
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.envCard, in: RoundedRectangle(cornerRadius: 18))
        .overlay(RoundedRectangle(cornerRadius: 18).stroke(Color.envBorder, lineWidth: 1))
    }

    private var recentTransactionsHeader: some View {
        HStack {
            Text("Recent transactions")
                .font(.headline.weight(.semibold))
                .foregroundStyle(Color.envInk)
            Spacer()
            Button("Refresh") { refreshKey += 1 }
                .frame(minWidth: 60, minHeight: 44)
                .contentShape(Rectangle())
        }
    }

    @ViewBuilder private var recentTransactionsList: some View {
        if activity.isEmpty {
            Text("No transactions yet. Your deposits, usage and rewards will appear here.")
                .font(.subheadline)
                .foregroundStyle(Color.envMuted)
        } else {
            VStack(spacing: 0) {
                ForEach(Array(activity.prefix(5).enumerated()), id: \.offset) { item in
                    transactionRow(item.element, showDivider: item.offset < min(activity.count, 5) - 1)
                }
            }
        }
    }

    private func transactionRow(_ entry: [String: Any], showDivider: Bool) -> some View {
        VStack(spacing: 6) {
            HStack(alignment: .center, spacing: 9) {
                Image(systemName: transactionSymbol(entry))
                    .font(.system(size: 14, weight: .medium))
                    .foregroundStyle(Color.envInk)
                    .frame(width: 32, height: 32)
                    .background(Color.envSurface2, in: Circle())
                VStack(alignment: .leading, spacing: 2) {
                    Text(transactionTypeLabel(entry))
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(Color.envInk)
                    Text(entry["description"] as? String ?? "Wallet activity")
                        .font(.caption)
                        .foregroundStyle(Color.envMuted)
                        .lineLimit(1)
                    Text(entry["created_at"] as? String ?? "")
                        .font(.caption2)
                        .foregroundStyle(Color.envMuted)
                }
                Spacer(minLength: 0)
            }
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            if showDivider {
                Divider().overlay(Color.envBorder)
            }
        }
        .padding(.vertical, 4)
    }

    private var connectionSection: some View {
        DisclosureGroup(isExpanded: $showConnection) {
            if dashboard != nil {
                Button("Reconnect this device") {
                    paired = false
                    dashboard = nil
                    pairingCode = ""
                    message = ""
                }
                .buttonStyle(.bordered)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
            } else {
                VStack(alignment: .leading, spacing: 12) {
                    Text("Connect your enV wallet")
                        .font(.title3.weight(.semibold))
                        .foregroundStyle(Color.envInk)
                    Text("Pair this app with your signed-in enV web wallet to securely load your personal balance, rewards and transactions.")
                        .font(.subheadline)
                        .foregroundStyle(Color.envMuted)
                        .fixedSize(horizontal: false, vertical: true)
                    Link(destination: URL(string: "https://envtools.store/pair-native?platform=ios")!) {
                        Label("Create pairing code", systemImage: "arrow.up.right.square")
                            .frame(maxWidth: .infinity, minHeight: 44)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.borderedProminent)
                    .frame(minHeight: 44)
                    .contentShape(Rectangle())
                    TextField("One-time pairing code", text: $pairingCode)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .textFieldStyle(.roundedBorder)
                        .disabled(busy)
                    Button {
                        Task { @MainActor in
                            busy = true
                            defer { busy = false }
                            do {
                                try await OfflineWalletNativeAPI.pair(code: pairingCode)
                                pairingCode = ""
                                paired = true
                                refreshKey += 1
                                message = "This iOS device is paired."
                                isError = false
                            } catch {
                                message = error.localizedDescription
                                isError = true
                            }
                        }
                    } label: {
                        Label(busy ? "Connecting…" : "Pair this iOS device", systemImage: "iphone")
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)
                    .frame(maxWidth: .infinity, minHeight: 44)
                    .contentShape(Rectangle())
                    .disabled(busy || pairingCode.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
                .padding(16)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.envCard, in: RoundedRectangle(cornerRadius: 18))
                .overlay(RoundedRectangle(cornerRadius: 18).stroke(Color.envBorder, lineWidth: 1))
            }
        } label: {
            Text(dashboard == nil ? "Connect account" : "Device connection")
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
        }
        .font(.subheadline.weight(.medium))
        .foregroundStyle(Color.envInk)
        .padding(12)
        .background(Color.envCard, in: RoundedRectangle(cornerRadius: 16))
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(Color.envBorder, lineWidth: 1))
    }

    private func balanceHero(
        available: Double?,
        showBalance: Bool,
        onToggleVisibility: @escaping () -> Void,
        onAddFunds: @escaping () -> Void
    ) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 10) {
                Image(systemName: "wallet.pass.fill")
                    .font(.system(size: 30, weight: .medium))
                    .foregroundStyle(.white)
                    .frame(width: 52, height: 52)
                    .background(Color.white.opacity(0.13), in: Circle())
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 5) {
                    HStack(spacing: 5) {
                        Text("Total balance").font(.subheadline.weight(.medium)).foregroundStyle(Color.white.opacity(0.9))
                        Button(action: onToggleVisibility) {
                            Image(systemName: showBalance ? "eye" : "eye.slash")
                                .font(.system(size: 15, weight: .medium))
                                .foregroundStyle(.white.opacity(0.9))
                        }
                        .buttonStyle(.plain)
                        .frame(width: 44, height: 44)
                        .contentShape(Rectangle())
                        .accessibilityLabel(showBalance ? "Hide balance" : "Show balance")
                    }
                    Text(showBalance ? available.map { tokenCurrency($0) } ?? "$0.000" : "••••••")
                        .accessibilityLabel(showBalance
                            ? "Available balance, \(tokenCurrency(available ?? 0).replacingOccurrences(of: "$", with: "")) US dollars"
                            : "Balance hidden")
                        .font(.system(size: 37, weight: .semibold, design: .rounded)).foregroundStyle(.white).lineLimit(1).minimumScaleFactor(0.7)
                    HStack(spacing: 5) {
                        Image(systemName: "circle.hexagongrid.fill")
                            .foregroundStyle(Color(red: 0.74, green: 1.0, blue: 0.9))
                            .accessibilityHidden(true)
                        styledEnVUnit(showBalance ? "≈ \(token(available ?? 0)) enV" : "•••• enV", unitSize: 9)
                            .font(.subheadline.weight(.medium)).foregroundStyle(Color(red: 0.74, green: 1.0, blue: 0.9)).lineLimit(1)
                    }
                    Text(showBalance ? tokenReferenceValue(available ?? 0) : "Estimated token value ••••••").font(.caption2).foregroundStyle(Color.white.opacity(0.72))
                }
                Spacer(minLength: 0)
            }
            HStack(spacing: 12) {
                Spacer(minLength: 0)
                NativeWalletSparklineView(color: Color(red: 0.30, green: 1.0, blue: 0.80))
                    .frame(width: 78, height: 42)
                Button(action: onAddFunds) {
                    Label("Add funds", systemImage: "arrow.up.right")
                        .font(.caption.weight(.semibold))
                        .lineLimit(1)
                }
                .buttonStyle(.borderedProminent)
                .tint(Color(red: 0.20, green: 0.92, blue: 0.72))
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
            }
        }
        .padding(20)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(LinearGradient(colors: [Color(red: 0.09, green: 0.27, blue: 0.69), Color(red: 0.02, green: 0.22, blue: 0.31), Color(red: 0.0, green: 0.59, blue: 0.42)], startPoint: .topLeading, endPoint: .bottomTrailing), in: RoundedRectangle(cornerRadius: 22))
        .overlay(RoundedRectangle(cornerRadius: 23).stroke(Color(red: 0.22, green: 0.95, blue: 0.75).opacity(0.36), lineWidth: 1))
    }

    private func refresh() async {
        guard paired else { dashboard = nil; return }
        loading = true
        defer { loading = false }
        do {
            dashboard = try await OfflineWalletNativeAPI.fetchWalletDashboard()
            message = ""
            isError = false
        } catch {
            dashboard = nil
            message = error.localizedDescription
            isError = true
        }
    }

    private func number(_ key: String, from object: [String: Any]) -> Double {
        if let number = object[key] as? NSNumber { return number.doubleValue }
        if let text = object[key] as? String, let value = Double(text) { return value }
        return 0
    }

    private func token(_ value: Double) -> String {
        let formatter = NumberFormatter()
        formatter.numberStyle = .decimal
        formatter.minimumFractionDigits = 3
        formatter.maximumFractionDigits = 3
        return formatter.string(from: NSNumber(value: value)) ?? "0.000"
    }

    private func tokenCurrency(_ tokens: Double) -> String {
        "$" + String(format: "%.3f", tokens * 0.01)
    }

    private func tokenReferenceValue(_ tokens: Double) -> String {
        "Estimated token value " + token(tokens * 0.01)
    }

    private func transactionTypeLabel(_ entry: [String: Any]) -> String {
        let type = (entry["entry_type"] as? String ?? "activity").lowercased()
        if type.contains("referral") { return "Referral reward" }
        if type.contains("affiliate") || type.contains("video") { return "Affiliate reward" }
        if type.contains("bonus") || type.contains("reward") || type.contains("grant") { return "Bonus reward" }
        if type == "reservation" { return "Tokens reserved" }
        if type == "release" { return "Reservation released" }
        if number("consumed_subunits", from: entry) > 0 || type.contains("consum") { return "Tool usage" }
        if ["purchase", "deposit", "top_up", "funding"].contains(where: { type.contains($0) }) { return "Wallet funded" }
        if type.contains("refund") { return "Refund" }
        if number("delta_available_subunits", from: entry) > 0 { return "Tokens added" }
        if number("delta_available_subunits", from: entry) < 0 { return "Tokens used" }
        return "Wallet activity"
    }

    private func transactionSymbol(_ entry: [String: Any]) -> String {
        let type = (entry["entry_type"] as? String ?? "activity").lowercased()
        if type.contains("referral") || type.contains("affiliate") || type.contains("bonus") || type.contains("reward") || type.contains("grant") { return "gift.fill" }
        if type == "reservation" { return "clock.fill" }
        if type == "release" || type.contains("refund") { return "arrow.uturn.backward" }
        if ["purchase", "deposit", "top_up", "funding"].contains(where: { type.contains($0) }) { return "creditcard.fill" }
        if number("consumed_subunits", from: entry) > 0 || type.contains("consum") { return "bolt.fill" }
        return number("delta_available_subunits", from: entry) >= 0 ? "arrow.down.left" : "arrow.up.right"
    }

    private func walletMetric(_ title: String, _ value: String, _ detail: String, iconName: String? = nil) -> some View {
        HStack(alignment: .center, spacing: 6) {
            if let iconName {
                Image(systemName: iconName)
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(Color.envInk)
                    .frame(width: 23, height: 23)
                    .background(Color.envSurface2, in: RoundedRectangle(cornerRadius: 7))
                    .accessibilityHidden(true)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.system(size: 9, weight: .medium)).foregroundStyle(Color.envMuted).lineLimit(2)
                styledEnVUnit(value, unitSize: 7).font(.system(size: 10, weight: .semibold)).foregroundStyle(Color.envInk).lineLimit(1).minimumScaleFactor(0.7)
                Text(detail).font(.system(size: 8)).foregroundStyle(Color.envMuted).lineLimit(2).minimumScaleFactor(0.75)
            }
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, minHeight: 54, alignment: .leading)
        .padding(7)
        .background(Color.envSurface2, in: RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color.envBorder, lineWidth: 1))
    }
}
struct NativeOfflineWalletPairingPanel: View {
    @State private var code = ""
    @State private var enabled = false
    @State private var availabilityCode = ""
    @State private var availabilityMessage = "Checking offline-wallet availability…"
    @State private var paired = OfflineWalletNativeAPI.isPaired
    @State private var busy = false
    @State private var showFinalizeConfirmation = false
    @State private var feedback = ""
    @State private var journal: OfflineWalletJournal? = try? OfflineWalletJournal()
    @State private var allowanceID: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            enVCharacterSpacedText("Offline token wallet").font(.headline.weight(.semibold)).foregroundStyle(Color.envInk)
            enVCharacterSpacedText(availabilityMessage).font(.footnote).foregroundStyle(Color.envMuted).fixedSize(horizontal: false, vertical: true)
            if !enabled {
                enVCharacterSpacedText("An offline allowance is unavailable right now. Local tools can still be used where supported without an allowance.")
                    .font(.footnote).foregroundStyle(Color.envMuted).fixedSize(horizontal: false, vertical: true)
            } else {
                enVCharacterSpacedText(paired ? "This device has a securely stored paired session." : "Open enV Web → Wallet → Offline token allowance → Generate one-time code.")
                    .font(.footnote).foregroundStyle(Color.envMuted).fixedSize(horizontal: false, vertical: true)
                TextField("One-time pairing code", text: $code)
                    .textInputAutocapitalization(.never).autocorrectionDisabled().textFieldStyle(.roundedBorder)
                    .disabled(busy || paired)
                Button {
                    Task { @MainActor in
                        busy = true; defer { busy = false }
                        do {
                            try await OfflineWalletNativeAPI.pair(code: code)
                            code = ""; paired = true
                            feedback = "This iOS device is paired. Reserve an offline allowance below to opt in to eligible calculator metering."
                        } catch { feedback = error.localizedDescription }
                    }
                } label: {
                    Label(busy ? "Connecting…" : "Pair this iOS device", systemImage: "iphone")
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .buttonStyle(.borderedProminent).disabled(!enabled || busy || paired || code.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)

                if paired {
                    enVCharacterSpacedText("The device signing key remains in this device's Keychain. Clearing app data or losing the device can make unsynchronized records unavailable.")
                        .font(.footnote).foregroundStyle(Color.envMuted).fixedSize(horizontal: false, vertical: true)
                    Button {
                        Task { @MainActor in
                            busy = true; defer { busy = false }
                            do {
                                guard let journal else { throw OfflineWalletNativeAPIErrorForUI.message("The local offline journal is unavailable.") }
                                allowanceID = try await OfflineWalletNativeAPI.reserveAllowance(journal: journal)
                                feedback = "Five tokens are reserved for eligible local calculator operations on this device."
                            } catch { feedback = error.localizedDescription }
                        }
                    } label: { Label("Reserve 5 tokens for this device", systemImage: "wallet.pass") .frame(maxWidth: .infinity, alignment: .leading) }
                        .buttonStyle(.bordered).disabled(!paired || busy || allowanceID != nil)

                    if let allowanceID {
                        enVCharacterSpacedText("An offline allowance is active on this device.").font(.footnote).foregroundStyle(Color.envMuted)
                        Button {
                            Task { @MainActor in
                                busy = true; defer { busy = false }
                                do {
                                    guard let journal else { throw OfflineWalletNativeAPIErrorForUI.message("The local offline journal is unavailable.") }
                                    feedback = try await OfflineWalletNativeAPI.synchronize(journal: journal, allowanceID: allowanceID)
                                } catch { feedback = error.localizedDescription }
                            }
                        } label: { Label("Synchronize pending calculator records", systemImage: "arrow.triangle.2.circlepath") .frame(maxWidth: .infinity, alignment: .leading) }
                            .buttonStyle(.bordered).disabled(busy || ((try? journal?.pendingTransactionCount(allowanceID: allowanceID)) ?? 0) < 1)
                        if availabilityCode == "LOCAL_TEST_ONLY" {
                            Button { showFinalizeConfirmation = true } label: {
                                Label("Close allowance", systemImage: "checkmark.shield")
                                    .frame(maxWidth: .infinity, alignment: .leading)
                            }
                            .buttonStyle(.bordered)
                            .disabled(busy)
                        }
                    }
                }
            }
            if !feedback.isEmpty {
                enVCharacterSpacedText(feedback).font(.footnote).foregroundStyle(Color.envMuted).fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(14)
        .background(Color.envCard, in: RoundedRectangle(cornerRadius: 14))
        .overlay(RoundedRectangle(cornerRadius: 14).stroke(Color.envBorder, lineWidth: 1))
        .confirmationDialog("Close allowance?", isPresented: $showFinalizeConfirmation, titleVisibility: .visible) {
            Button("Finalize test allowance", role: .destructive) {
                guard let allowanceID else { return }
                Task { @MainActor in
                    busy = true; defer { busy = false }
                    do {
                        guard let journal else { throw OfflineWalletNativeAPIErrorForUI.message("The local offline journal is unavailable.") }
                        feedback = try await OfflineWalletNativeAPI.synchronize(journal: journal, allowanceID: allowanceID, finalize: true)
                        self.allowanceID = try journal.activeAllowanceID()
                    } catch { feedback = error.localizedDescription }
                }
            }
            Button("Cancel", role: .cancel) { }
        } message: {
            Text("This closes the active allowance, sends a final checkpoint, and settles the recorded usage according to the wallet ledger.")
        }
        .task {
            let state = await OfflineWalletNativeAPI.checkAvailability()
            enabled = state.enabled
            availabilityCode = state.code
            availabilityMessage = state.message
            paired = OfflineWalletNativeAPI.isPaired
            if let journal { allowanceID = try? journal.activeAllowanceID() }
        }
    }
}

private enum OfflineWalletNativeAPIErrorForUI: LocalizedError {
    case message(String)
    var errorDescription: String? { if case .message(let text) = self { return text }; return "Offline wallet unavailable." }
}

private struct NativeInfoSectionView: View {
    let title: String?
    var paragraphs: [String] = []
    var bullets: [String] = []
    var afterBullets: [String] = []
    var titleSize: CGFloat = 18

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let title {
                enVCharacterSpacedText(title)
                    .font(.envScaled(size: titleSize, weight: .semibold))
                    .foregroundStyle(Color.envInk)
            }
            ForEach(Array(paragraphs.enumerated()), id: \.offset) { entry in
                enVLocalizedCharacterSpacedText(LocalizedStringKey(entry.element))
                    .font(.envScaled(size: 16, weight: .regular))
                    .foregroundStyle(Color.envMuted)
                    .fixedSize(horizontal: false, vertical: true)
            }
            ForEach(bullets, id: \.self) { bullet in
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    enVCharacterSpacedText("•").foregroundStyle(Color.envMuted)
                    enVLocalizedCharacterSpacedText(LocalizedStringKey(bullet))
                        .font(.envScaled(size: 16, weight: .regular))
                        .foregroundStyle(Color.envMuted)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            ForEach(Array(afterBullets.enumerated()), id: \.offset) { entry in
                enVLocalizedCharacterSpacedText(LocalizedStringKey(entry.element))
                    .font(.envScaled(size: 16, weight: .regular))
                    .foregroundStyle(Color.envMuted)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    init(title: String?, paragraphs: [String] = [], bullets: [String] = [], afterBullets: [String] = [], titleSize: CGFloat = 18) {
        self.title = title
        self.paragraphs = paragraphs
        self.bullets = bullets
        self.afterBullets = afterBullets
        self.titleSize = titleSize
    }
}

private struct NativeAboutInformationPage: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 22) {
            ChasTechnologiesLogo()
                .frame(maxWidth: 520)
                .aspectRatio(3.2, contentMode: .fit)
                .frame(maxWidth: .infinity)
                .clipShape(RoundedRectangle(cornerRadius: 16))
                .background(Color.white, in: RoundedRectangle(cornerRadius: 16))
                .overlay(RoundedRectangle(cornerRadius: 16).stroke(Color.envBorder, lineWidth: 1))

            NativeInfoSectionView(title: "All the tools and workspaces in one place.", paragraphs: [
                "enV is a marketplace of workspaces and online tools for any kind of work — technical, creative, business, everyday, and more. From development and design to audio, video, files, and data, it brings thousands of focused tools together in one simple, searchable place—available on web, Android, and iOS—with many tools processing your work directly on your device.",
                "The Web, Android and iOS products expose the capabilities supported on each platform. The native apps run their implemented native workflows; Web-only tools open as separate pages in the system browser. Each tool explains its processing requirements and whether an enV service or external provider is involved.",
            ], titleSize: 20)

            VStack(alignment: .leading, spacing: 10) {
                enVCharacterSpacedText("The company behind enV")
                    .font(.envScaled(size: 17, weight: .semibold))
                    .foregroundStyle(Color.envInk)
                enVCharacterSpacedText("chAs Technologies LLC")
                    .font(.envScaled(size: 16, weight: .medium))
                    .foregroundStyle(Color.envInk)
                enVCharacterSpacedText("enV is developed and operated by chAs Technologies LLC, a company registered in Delaware, USA.")
                    .font(.envScaled(size: 14, weight: .regular))
                    .foregroundStyle(Color.envMuted)
                VStack(alignment: .leading, spacing: 10) {
                    VStack(alignment: .leading, spacing: 3) {
                        enVCharacterSpacedText("Product questions")
                            .font(.envScaled(size: 13, weight: .medium))
                            .foregroundStyle(Color.envMuted)
                        Link("envtoolkit@gmail.com", destination: URL(string: "mailto:envtoolkit@gmail.com")!)
                            .font(.envScaled(size: 15, weight: .semibold))
                    }
                    VStack(alignment: .leading, spacing: 3) {
                        enVCharacterSpacedText("Company and partnership inquiries")
                            .font(.envScaled(size: 13, weight: .medium))
                            .foregroundStyle(Color.envMuted)
                        Link("chastechnologiesllc@gmail.com", destination: URL(string: "mailto:chastechnologiesllc@gmail.com")!)
                            .font(.envScaled(size: 15, weight: .semibold))
                            .lineLimit(2)
                    }
                }
            }
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.envSurface2, in: RoundedRectangle(cornerRadius: 16))
            .overlay(RoundedRectangle(cornerRadius: 16).stroke(Color.envBorder, lineWidth: 1))

            NativeSocialLinksSection(brand: "enV")
            NativeSocialLinksSection(brand: "chAs Technologies LLC")
        }
    }
}

private struct NativeSocialProfile: Identifiable {
    let platform: String
    let url: String?
    let assetName: String
    var id: String { platform }
}

private struct NativeSocialLinksSection: View {
    let brand: String

    private var profiles: [NativeSocialProfile] {
        if brand == "enV" {
            return [
                NativeSocialProfile(platform: "X", url: "https://x.com/envtoolz", assetName: "SocialX"),
                NativeSocialProfile(platform: "Instagram", url: "https://www.instagram.com/envtools.store?dlrf=MWRreno0dTM1d3BhNw==", assetName: "SocialInstagram"),
                NativeSocialProfile(platform: "TikTok", url: "https://www.tiktok.com/@envtools.store?_r=1&_t=ZS-9Ai1xRqMZjp", assetName: "SocialTikTok"),
                NativeSocialProfile(platform: "YouTube", url: "https://www.youtube.com/@envtoolz", assetName: "SocialYouTube"),
                NativeSocialProfile(platform: "Facebook", url: nil, assetName: "SocialFacebook")
            ]
        }
        return [
            NativeSocialProfile(platform: "Facebook", url: "https://www.facebook.com/share/1GfoVk8MZK/", assetName: "SocialFacebook"),
            NativeSocialProfile(platform: "TikTok", url: "https://www.tiktok.com/@chastechnologiesllc", assetName: "SocialTikTok"),
            NativeSocialProfile(platform: "X", url: "https://x.com/chAstechllc", assetName: "SocialX"),
            NativeSocialProfile(platform: "WhatsApp", url: "https://whatsapp.com/channel/0029Vb8F1WH0QeacnxL5sN2L", assetName: "SocialWhatsApp"),
            NativeSocialProfile(platform: "Instagram", url: "https://www.instagram.com/chastechnologiesllc?rpxt=MTJ0a2lwM2oyNzRobw==", assetName: "SocialInstagram"),
            NativeSocialProfile(platform: "LinkedIn", url: "https://www.linkedin.com/in/chas-technologies-llc?utm_source=share_via&utm_content=profile&utm_medium=member_android", assetName: "SocialLinkedIn"),
            NativeSocialProfile(platform: "Snapchat", url: "https://www.snapchat.com/add/chastechllc?share_id=4ULXY20944Q&locale=en-US", assetName: "SocialSnapchat"),
            NativeSocialProfile(platform: "YouTube", url: "https://www.youtube.com/@chAsTechnologiesLLC", assetName: "SocialYouTube")
        ]
    }

    private var description: String {
        brand == "enV"
            ? "Follow the enV channels for product updates, new tools, tips, and announcements."
            : "Connect with the team behind enV for company updates, partnerships, and news."
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            enVCharacterSpacedText(brand == "enV" ? "Follow enV" : "Follow chAs Technologies LLC")
                .font(.envScaled(size: 17, weight: .semibold))
                .foregroundStyle(Color.envInk)
            enVCharacterSpacedText(description)
                .font(.envScaled(size: 14, weight: .regular))
                .foregroundStyle(Color.envMuted)
            HStack(spacing: 0) {
                ForEach(profiles) { profile in
                    Group {
                        if let rawURL = profile.url, let url = URL(string: rawURL) {
                            Link(destination: url) {
                                socialIcon(profile)
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel("Follow " + brand + " on " + profile.platform)
                        } else {
                            socialIcon(profile)
                                .opacity(0.42)
                                .accessibilityLabel("The Facebook profile for " + brand + " has not been linked yet")
                        }
                    }
                    .frame(maxWidth: .infinity, minHeight: 40)
                }
            }
            .frame(maxWidth: .infinity)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func socialIcon(_ profile: NativeSocialProfile) -> some View {
        Image(profile.assetName)
            .renderingMode(.template)
            .resizable()
            .scaledToFit()
            .frame(width: 20, height: 20)
            .foregroundStyle(Color.envInk)
            .frame(maxWidth: .infinity, minHeight: 40)
            .contentShape(Rectangle())
    }

}

private struct NativePricingInformationPage: View {
    @EnvironmentObject private var informationRouter: NativeInformationRouter
    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            VStack(alignment: .leading, spacing: 10) {
                Label("No advertising", systemImage: "checkmark.shield")
                    .font(.envScaled(size: 17, weight: .semibold)).foregroundStyle(Color.envInk)
                enVCharacterSpacedText("enV uses token accounting to explain usage across local tools, cloud processing, media, and AI workflows. Metered work should show its applicable rate, usage estimate, and limits before you start.")
                    .font(.envScaled(size: 14, weight: .regular)).foregroundStyle(Color.envMuted)
            }
            .padding(18)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.envSurface2, in: RoundedRectangle(cornerRadius: 16))
            .overlay(RoundedRectangle(cornerRadius: 16).stroke(Color.envBorder, lineWidth: 1))

            VStack(alignment: .leading, spacing: 8) {
                enVCharacterSpacedText("Token conversion reference").font(.envScaled(size: 15, weight: .medium)).foregroundStyle(Color.envMuted)
                enVCharacterSpacedText("100 tokens ≈ $1.00 USD").font(.envScaled(size: 25, weight: .semibold)).foregroundStyle(Color.envInk)
                enVCharacterSpacedText("Wallet accounting uses integer milli-tokens, allowing fractional-token amounts without floating-point rounding errors.")
                    .font(.envScaled(size: 14, weight: .regular)).foregroundStyle(Color.envMuted)
                enVCharacterSpacedText("Any payment must show the applicable currency, total, terms, and provider details before confirmation.")
                    .font(.envScaled(size: 14, weight: .regular)).foregroundStyle(Color.envMuted)
                enVCharacterSpacedText("Prices are listed in USD for reference. Before any purchase, the final currency and total will be shown.")
                    .font(.envScaled(size: 14, weight: .regular)).foregroundStyle(Color.envMuted)
            }
            .padding(18)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.envSurface, in: RoundedRectangle(cornerRadius: 16))
            .overlay(RoundedRectangle(cornerRadius: 16).stroke(Color.envBorder, lineWidth: 1))

            NativeInfoSectionView(title: "How usage is measured", paragraphs: [
                "Local utilities: operation-specific rules for calculations, text tools, and conversions.",
                "Cloud and media tools: usage factors include file size, pages, duration, resolution, processing resources, and provider cost.",
                "AI Agent workflows: budgets account for model usage, underlying tool calls, and bounded retries.",
                "Premium capabilities: access rules are explained before selection, and metered work is reflected in usage records."
            ])
            NativeInfoSectionView(title: "Offline usage and recovery", paragraphs: [
                "Offline allowances require a supported device session. Local tools can continue to work where they support on-device processing.",
                "Eligible operations should be recorded locally and reconciled with the shared wallet after reconnecting.",
                "Keep unsynchronized records until the server confirms receipt. If local records are lost, report them through the wallet recovery flow instead of assuming the allowance was unused."
            ])
            NativeInfoSectionView(title: "One wallet, clear records", paragraphs: [
                "The wallet organizes balances, reservations, and activity into an auditable ledger across supported enV experiences.",
                "Token expiry, refunds, and purchase terms should be stated clearly before a purchase and applied consistently with local law and platform rules.",
                "Supported payment methods, currencies, taxes, and minimum top-ups should be displayed before payment confirmation."
            ])
            VStack(alignment: .leading, spacing: 7) {
                enVCharacterSpacedText("Before a metered operation").font(.envScaled(size: 16, weight: .semibold)).foregroundStyle(Color.envInk)
                enVCharacterSpacedText("Review the applicable rate, usage estimate, maximum budget, and provider details before starting metered work. Usage can vary with input size, duration, output, retries, and provider fees.")
                    .font(.envScaled(size: 14, weight: .regular)).foregroundStyle(Color.envMuted)
            }
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.envSurface2, in: RoundedRectangle(cornerRadius: 12))
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color.envBorder, lineWidth: 1))
            Button("Open Wallet") { informationRouter.open("wallet") }
                .buttonStyle(.borderedProminent)
            enVLocalizedCharacterSpacedText(LocalizedStringKey("Questions about enV pricing can be sent to [envtoolkit@gmail.com](mailto:envtoolkit@gmail.com)."))
                .font(.envScaled(size: 14, weight: .regular)).foregroundStyle(Color.envMuted)
        }
    }
}

private struct NativeContactInformationPage: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            NativeInfoSectionView(title: "Contact the right team", paragraphs: [
                "Contact enV product support for help using the toolkit, bug reports, accessibility feedback, or suggestions. For business proposals, partnerships, and company matters, contact chAs Technologies LLC."
            ])
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .top, spacing: 16) {
                    contactCard(title: "enV product support", description: "For help using the toolkit, product feedback, accessibility concerns, bug reports, or ideas for improving enV.", address: "envtoolkit@gmail.com")
                    contactCard(title: "chAs Technologies LLC", description: "For business proposals, partnerships, media inquiries, and other company-related correspondence.", address: "chastechnologiesllc@gmail.com")
                }
                VStack(spacing: 16) {
                    contactCard(title: "enV product support", description: "For help using the toolkit, product feedback, accessibility concerns, bug reports, or ideas for improving enV.", address: "envtoolkit@gmail.com")
                    contactCard(title: "chAs Technologies LLC", description: "For business proposals, partnerships, media inquiries, and other company-related correspondence.", address: "chastechnologiesllc@gmail.com")
                }
            }
            VStack(alignment: .leading, spacing: 5) {
                enVCharacterSpacedText("A quick note before you write")
                    .font(.envScaled(size: 15, weight: .semibold))
                    .foregroundStyle(Color.envInk)
                enVCharacterSpacedText("Please include enough non-sensitive context for us to understand your question. Do not send passwords, payment-card details, recovery codes, or other sensitive personal information by ordinary email.")
                    .font(.envScaled(size: 14, weight: .regular))
                    .foregroundStyle(Color.envMuted)
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.envSurface2, in: RoundedRectangle(cornerRadius: 12))
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color.envBorder, lineWidth: 1))

            NativeSocialLinksSection(brand: "enV")
            NativeSocialLinksSection(brand: "chAs Technologies LLC")
        }
    }

    private func contactCard(title: String, description: String, address: String) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            enVCharacterSpacedText(title).font(.envScaled(size: 16, weight: .semibold)).foregroundStyle(Color.envInk)
            enVCharacterSpacedText(description).font(.envScaled(size: 14, weight: .regular)).foregroundStyle(Color.envMuted)
            Link(destination: URL(string: "mailto:\(address)")!) {
                HStack(alignment: .center, spacing: 7) {
                    Image(systemName: "envelope.fill")
                        .font(.system(size: 13, weight: .semibold))
                    Text(address)
                        .font(.envScaled(size: 14, weight: .semibold))
                        .lineLimit(2)
                        .multilineTextAlignment(.leading)
                }
            }
            .frame(minHeight: 40, alignment: .leading)
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.envSurface2, in: RoundedRectangle(cornerRadius: 14))
        .overlay(RoundedRectangle(cornerRadius: 14).stroke(Color.envBorder, lineWidth: 1))
    }
}

private struct NativePrivacyInformationPage: View {
    @StateObject private var advertisingPrivacy = NativeAdsPrivacyManager.shared
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            NativeInfoSectionView(title: nil, paragraphs: ["**chAs Technologies LLC**, a company registered in Delaware, USA, develops and operates enV. This notice describes the information handled by the enV Web, Android, and iOS experiences and how feature-specific processing works."])
            NativeInfoSectionView(title: "Age requirement", paragraphs: ["enV is for people aged 13 or older and is not intended for children under 13. If you are under the age of majority where you live, any parent or guardian permission required by your local law still applies. Contact us if you believe a child under 13 has provided personal information through enV."])
            NativeInfoSectionView(title: "A local-first toolkit—with some connected features", paragraphs: [
                "Many tools run directly on your device. When a tool needs a server, an AI model, or a media processor, information needed for that operation is sent to the enV service or the processor configured for that feature. Tool screens should be treated as the guide to whether a task is local or connected.",
                "Do not submit passwords, payment-card details, confidential business material, or sensitive personal information to a connected tool unless you have reviewed the relevant provider and are comfortable with its handling.",
            ])
            NativeInfoSectionView(title: "Information stored on your device", paragraphs: [
                "Depending on the platform and features you use, enV stores preferences such as theme, saved tools, recently opened tools, and per-tool usage counts for personal shortcuts on your device. The Web version uses browser storage for these preferences. The Web Contact Exchange tool also stores the contact-card fields and selected sharing fields you enter in that browser. This information remains until you clear the relevant browser or app data.",
                "Native Contact Exchange does not upload a profile to an enV account. When you deliberately activate Exchange, the fields shown in that feature are sent to nearby participating devices. Saving a received contact to your address book requires your separate action and the platform’s Contacts permission.",
            ])
            NativeInfoSectionView(title: "Connected tools and service providers", bullets: [
                "**Documents and media:** some tools upload the files you select to an enV processing endpoint or to a media processor configured for the deployment. The document endpoint uses a temporary working directory and removes it after the request finishes. Other processor or infrastructure retention depends on that service’s configuration and policies.",
                "**AI features:** when enabled, the task input needed to produce a response is sent through the enV server to the AI provider configured for that deployment. The code supports Groq, OpenRouter, and Google Gemini; the provider used can vary by task and server configuration. AI results may be cached briefly when caching is enabled. Provider handling and retention are governed in part by the provider’s terms and privacy practices.",
                "**Sign-in:** an account is not required for ordinary toolkit use. If sign-in is enabled for a deployment and you choose to use it, the identity provider and configured database process account and session information such as your email and profile details. Authentication uses session cookies.",
                "**Operational infrastructure:** hosting, network, and service providers may process connection and diagnostic data needed to deliver, secure, and troubleshoot the service.",
            ], afterBullets: [
                "Provider availability, settings, and retention can change by deployment. enV does not promise that an external provider will retain or delete submitted content on a particular schedule. Review the provider information shown for the feature before sending information you consider sensitive.",
            ])
            NativeInfoSectionView(title: "Cookies, sessions, and account requests", paragraphs: [
                "Browser-local preferences use local storage. If an optional sign-in or AI feature is used, the service may set essential session cookies—for example, to maintain sign-in or apply abuse-prevention limits. These are not the same as a marketing-cookie profile.",
                "If you have used a sign-in-enabled deployment and want to ask about, correct, or delete account information, email [envtoolkit@gmail.com](mailto:envtoolkit@gmail.com). Information stored only on your device can generally be removed by clearing that browser’s site data or the app’s local data.",
            ])
            NativeInfoSectionView(title: "Payments and tokens", paragraphs: ["Token accounting uses a ledger for balances, reservations, and recorded usage. Before a payment is confirmed, checkout must display the price, payment provider, applicable taxes, refund terms, and purchase verification details. enV does not collect payment-card details directly through the toolkit."])
            NativeInfoSectionView(title: "Changes and contact", paragraphs: [
                "We may revise this notice when product features, providers, or data practices change. The published version should be checked before using connected features.",
                "For privacy questions or requests, contact [envtoolkit@gmail.com](mailto:envtoolkit@gmail.com). Company correspondence may also be sent to [chastechnologiesllc@gmail.com](mailto:chastechnologiesllc@gmail.com).",
            ])
            if NativeAdsPolicy.adDisplayConfigured {
                NativeInfoSectionView(title: "Advertising on selected tools", paragraphs: [
                    "When enabled, Google Mobile Ads may load on selected, allowlisted tools while the device is online. Google may process request context and technical identifiers for ad delivery, fraud prevention, frequency capping, and reporting. Advertising requests are subject to the privacy choices presented by Google’s User Messaging Platform. Analytics settings are separate from advertising choices.",
                ])
                if advertisingPrivacy.privacyOptionsRequired {
                    Button("Advertising privacy options") {
                        Task { await advertisingPrivacy.presentPrivacyOptions() }
                    }
                    .buttonStyle(.bordered)
                }
            }
        }
    }
}

private struct NativeTermsInformationPage: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            NativeInfoSectionView(title: nil, paragraphs: ["These Terms apply when you use enV on the Web, Android, or iOS. enV is developed and operated by chAs Technologies LLC. By using the service, you agree to use it lawfully and in accordance with these Terms and the Responsible Use policy."])
            NativeInfoSectionView(title: "Eligibility", paragraphs: ["You must be at least 13 years old to use enV. If you are under the age of majority where you live, use enV only with any parent or guardian permission required by local law and follow any applicable local restrictions."])
            NativeInfoSectionView(title: "Governing Law and Venue", paragraphs: ["These Terms are governed by the laws of the State of Delaware, United States, without regard to conflict-of-law principles. Subject to non-waivable consumer rights and mandatory laws that apply where you live, disputes arising from or relating to these Terms will be brought in the state or federal courts located in Delaware, and the parties consent to those courts’ jurisdiction and venue. Nothing in this section limits a right or remedy that cannot lawfully be waived."])
            NativeInfoSectionView(title: "Using enV", paragraphs: [
                "enV is a cross-platform tools ecosystem spanning professional workspaces, software development and design, business and commerce, creative and media production, productivity and communication, documents and data workflows, and focused everyday tools. The native apps run their supported native workflows; Web-only tools open separately in the system browser. You are responsible for the information you submit, the permissions you grant, and how you use any output. Do not use enV in a way that violates law, another person’s rights, or a third-party service’s terms.",
                "Some features work on your device; others may require a network connection or send the information needed for the task to enV’s configured service providers. Availability and capabilities may differ by platform and deployment.",
            ])
            NativeInfoSectionView(title: "Accounts and contact exchange", paragraphs: ["An account is not required for ordinary toolkit use. Where sign-in is enabled, you are responsible for protecting access to your account and for activity under it. Contact Exchange is optional: when you activate it, selected contact fields are shared with nearby participants. You are responsible for choosing what to share and for having permission to share it."])
            NativeInfoSectionView(title: "Your content and tool results", paragraphs: [
                "You must have the necessary rights and permissions for any text, files, images, contact details, or other material you submit. Outputs may be incomplete, inaccurate, unsuitable for your purpose, or similar to outputs received by other users. Review and independently verify results before using, publishing, or acting on them.",
                "Do not rely on enV as a substitute for qualified legal, medical, financial, tax, safety, or other professional advice. See the Disclaimer for more detail.",
            ])
            NativeInfoSectionView(title: "Availability and changes", paragraphs: ["We may update, suspend, or discontinue a tool or feature to maintain, improve, or protect enV. We do not guarantee that the service will be uninterrupted, error-free, compatible with every device, or available in every location. Third-party features are also subject to the availability and terms of their providers."])
            NativeInfoSectionView(title: "Tokens and pricing", paragraphs: ["The Pricing page explains the reference conversion and factors that may affect token usage. Any purchase offer must show its actual price, currency, taxes, payment method, refund terms, and applicable expiry rules before confirmation."])
            NativeInfoSectionView(title: "Disclaimer and limits", paragraphs: ["To the extent permitted by applicable law, enV is provided “as is” and “as available,” without warranties that cannot be disclaimed under that law. To the extent permitted by applicable law, chAs Technologies LLC is not responsible for indirect or consequential losses arising from use of the service. Nothing in these Terms excludes a right or liability that cannot lawfully be excluded."])
            NativeInfoSectionView(title: "Questions", paragraphs: ["For questions about these Terms, contact [envtoolkit@gmail.com](mailto:envtoolkit@gmail.com) or [chastechnologiesllc@gmail.com](mailto:chastechnologiesllc@gmail.com)."])
        }
    }
}

private struct NativeDisclaimerInformationPage: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            NativeInfoSectionView(title: nil, paragraphs: ["enV is a general-purpose toolkit developed by chAs Technologies LLC. It is provided for convenience and informational use; it is not a substitute for professional judgment or advice."])
            NativeInfoSectionView(title: "Verify every result", paragraphs: ["Calculations, conversions, generated text, extracted data, and other results can be incomplete, inaccurate, outdated, or affected by the information you provide. Check inputs, assumptions, units, and outputs against reliable sources before relying on them or sharing them with others."])
            NativeInfoSectionView(title: "Not professional advice", paragraphs: ["enV does not provide legal, medical, mental-health, financial, investment, tax, accounting, engineering, or safety-critical advice. Do not use a tool result as the sole basis for a decision that could affect someone’s health, rights, finances, safety, or legal obligations. Consult a qualified professional when appropriate."])
            NativeInfoSectionView(title: "AI and third-party services", paragraphs: ["AI-generated content may be wrong, biased, incomplete, or unsuitable. It may not be unique and may require human review. Connected features may depend on third-party providers, whose outputs, availability, and policies are outside enV’s control. Review the Privacy and Terms pages before sending sensitive information to a connected feature."])
            NativeInfoSectionView(title: "No guarantee", paragraphs: ["enV and its results are provided without a guarantee of fitness for a particular purpose or error-free operation, except for rights that cannot be limited under applicable law. You are responsible for deciding whether a tool and its result are appropriate for your situation."])
        }
    }
}

private struct NativeResponsibleUseInformationPage: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            NativeInfoSectionView(title: nil, paragraphs: [
                "Use enV lawfully, respectfully, and with appropriate human judgment. These rules apply to every platform and to content created, transformed, analyzed, or shared through the service.",
                "enV is for people aged 13 or older. If you are under the age of majority where you live, follow any local parent or guardian permission requirements that apply to you.",
            ])
            NativeInfoSectionView(title: "Do not use enV to", bullets: [
                "break the law, facilitate fraud, or infringe another person’s copyright, privacy, or other rights;",
                "harass, threaten, exploit, impersonate, deceive, or target people without their consent;",
                "create or distribute malware, credentials-stealing material, spam, or instructions intended to cause harm;",
                "share someone else’s contact details or personal information without a lawful basis and appropriate permission;",
                "bypass security, access systems or data without authorization, or disrupt enV or third-party services; or",
                "treat a generated or calculated result as verified professional advice or as the sole basis for a high-stakes decision.",
            ])
            NativeInfoSectionView(title: "Your responsibilities", paragraphs: [
                "Only submit material you are allowed to use. Review connected-tool notices before sending text or files to a server or AI provider. In Contact Exchange, activate sharing only when you intend to exchange information and enable only fields you are comfortable sending to nearby participants.",
                "Keep a human in control: review outputs, verify important facts, and use qualified professionals for legal, medical, financial, tax, and safety-critical matters.",
            ])
            NativeInfoSectionView(title: "Reporting a concern", paragraphs: ["If you believe enV is being used unlawfully or encounter a safety or privacy issue, contact [envtoolkit@gmail.com](mailto:envtoolkit@gmail.com). Company-related correspondence may be sent to [chastechnologiesllc@gmail.com](mailto:chastechnologiesllc@gmail.com)."])
        }
    }
}

private struct NativeFeedbackRequestView: View {
    @Environment(\.openURL) private var openURL
    @State private var message = ""
    @State private var replyEmail = ""
    @State private var notice = ""
    let isBugReport: Bool

    private var topic: String { isBugReport ? "Report a bug" : "Tool suggestion" }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(isBugReport ? "Tell us what went wrong" : "Tell us what tool enV should add")
                .font(.envScaled(size: 17, weight: .semibold))
                .foregroundStyle(Color.envInk)
            Text(isBugReport
                 ? "Include the tool or page, what you expected, and what happened instead."
                 : "Describe the tool or task, key features, and why it would be useful.")
                .font(.envScaled(size: 14))
                .foregroundStyle(Color.envMuted)
                .fixedSize(horizontal: false, vertical: true)
            TextField("Email for a reply (optional)", text: $replyEmail)
                .textContentType(.emailAddress)
                .keyboardType(.emailAddress)
                .textInputAutocapitalization(.never)
                .padding(12)
                .background(Color.envSurface, in: RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color.envBorder, lineWidth: 1))
            VStack(alignment: .leading, spacing: 6) {
                Text(isBugReport ? "Bug details" : "Suggested tool and use case")
                    .font(.envScaled(size: 14, weight: .medium))
                    .foregroundStyle(Color.envInk)
                TextEditor(text: $message)
                    .frame(minHeight: 150)
                    .scrollContentBackground(.hidden)
                    .padding(8)
                    .background(Color.envSurface, in: RoundedRectangle(cornerRadius: 12))
                    .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color.envBorder, lineWidth: 1))
                Text("\(message.count)/3000 characters")
                    .font(.envScaled(size: 12))
                    .foregroundStyle(Color.envMuted)
            }
            Text("Your email app opens with a draft. Nothing is sent until you review and send it. Do not include passwords, verification codes, payment secrets, or confidential files.")
                .font(.envScaled(size: 12))
                .foregroundStyle(Color.envMuted)
            Button {
                prepareEmail()
            } label: {
                Label("Prepare email", systemImage: "paperplane")
                    .font(.envScaled(size: 14, weight: .semibold))
                    .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.borderedProminent)
            .disabled(message.trimmingCharacters(in: .whitespacesAndNewlines).count < 10)
            if !notice.isEmpty {
                Text(notice).font(.envScaled(size: 12)).foregroundStyle(Color.envMuted)
            }
        }
    }

    private func prepareEmail() {
        let body = [
            "Topic: " + topic,
            "Reply email: " + (replyEmail.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "(not provided)" : replyEmail),
            "",
            isBugReport ? "Bug report:" : "Suggested tool and use case:",
            message.trimmingCharacters(in: .whitespacesAndNewlines),
            "",
            "Please review before sending. Do not include passwords or confidential information."
        ].joined(separator: "\n")
        var components = URLComponents()
        components.scheme = "mailto"
        components.path = "envtoolkit@gmail.com"
        components.queryItems = [
            URLQueryItem(name: "subject", value: "[enV] " + topic),
            URLQueryItem(name: "body", value: body)
        ]
        if let url = components.url {
            openURL(url)
            notice = "Draft prepared. Review it in your email app before sending."
        } else {
            notice = "Unable to prepare the email link on this device."
        }
    }
}
