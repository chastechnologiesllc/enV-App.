import AVFoundation
import CryptoKit
import SwiftUI
import UniformTypeIdentifiers
import whisper

private enum NativeWhisperBaseModel {
    static let url = URL(string: "https://huggingface.co/ggerganov/whisper.cpp/resolve/c521a4b02f422512d734391fdf08bb08c0862f68/ggml-base-q5_1.bin")!
    static let expectedBytes: Int64 = 59_707_625
    static let sha256 = "422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898"
    static let fileName = "ggml-base-q5_1.bin"

    static func fileURL() throws -> URL {
        let root = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        let directory = root.appendingPathComponent("enV/Whisper", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        var mutable = directory
        try mutable.setResourceValues(values)
        return directory.appendingPathComponent(fileName)
    }

    static func isInstalled() -> Bool {
        guard let file = try? fileURL(),
              let attributes = try? FileManager.default.attributesOfItem(atPath: file.path),
              (attributes[.size] as? NSNumber)?.int64Value == expectedBytes,
              (try? checksum(file)) == sha256 else { return false }
        // Only remove the old Tiny cache after the restored Base file is verified.
        let previousTiny = file.deletingLastPathComponent().appendingPathComponent("ggml-tiny-q5_1.bin")
        try? FileManager.default.removeItem(at: previousTiny)
        return true
    }

    static func install(progress: @escaping @Sendable (Double) -> Void) async throws {
        let destination = try fileURL()
        if isInstalled() { progress(1); return }
        let requiredBytes = expectedBytes + 16 * 1024 * 1024
        var volume = try destination.deletingLastPathComponent().resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey])
        if let free = volume.volumeAvailableCapacityForImportantUsage, free < requiredBytes {
            // Reclaim the older Tiny cache only when it prevents installing Base.
            let previousTiny = destination.deletingLastPathComponent().appendingPathComponent("ggml-tiny-q5_1.bin")
            try? FileManager.default.removeItem(at: previousTiny)
            volume = try destination.deletingLastPathComponent().resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey])
        }
        if let free = volume.volumeAvailableCapacityForImportantUsage, free < requiredBytes {
            throw NativeWhisperError.message("Not enough free storage. Free about 75 MB and try again.")
        }

        let (temporary, response) = try await URLSession.shared.download(from: url)
        defer { try? FileManager.default.removeItem(at: temporary) }
        guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode) else {
            throw NativeWhisperError.message("The Whisper model download failed.")
        }
        let size = (try FileManager.default.attributesOfItem(atPath: temporary.path)[.size] as? NSNumber)?.int64Value ?? -1
        guard size == expectedBytes else {
            try? FileManager.default.removeItem(at: temporary)
            throw NativeWhisperError.message("The downloaded model has an unexpected size and was rejected.")
        }
        guard try checksum(temporary) == sha256 else {
            try? FileManager.default.removeItem(at: temporary)
            throw NativeWhisperError.message("The Whisper model failed its SHA-256 integrity check.")
        }

        let partial = destination.appendingPathExtension("part")
        try? FileManager.default.removeItem(at: partial)
        defer { try? FileManager.default.removeItem(at: partial) }
        try FileManager.default.moveItem(at: temporary, to: partial)
        try? FileManager.default.removeItem(at: destination)
        try FileManager.default.moveItem(at: partial, to: destination)
        let previousTiny = destination.deletingLastPathComponent().appendingPathComponent("ggml-tiny-q5_1.bin")
        try? FileManager.default.removeItem(at: previousTiny)
        progress(1)
    }

    private static func checksum(_ url: URL) throws -> String {
        let handle = try FileHandle(forReadingFrom: url)
        defer { try? handle.close() }
        var hasher = SHA256()
        while true {
            let part = try handle.read(upToCount: 64 * 1024) ?? Data()
            if part.isEmpty { break }
            hasher.update(data: part)
        }
        return hasher.finalize().map { String(format: "%02x", $0) }.joined()
    }
}

private enum NativeWhisperError: LocalizedError {
    case message(String)
    var errorDescription: String? {
        switch self { case .message(let value): return value }
    }
}

private struct NativeWhisperSegment {
    let text: String
    let start: Double
    let end: Double
}

private final class NativeWhisperContext {
    private var context: OpaquePointer?

    init(model: URL) throws {
        var params = whisper_context_default_params()
        params.use_gpu = false
        context = model.path.withCString { whisper_init_from_file_with_params($0, params) }
        guard context != nil else { throw NativeWhisperError.message("Whisper could not load its local model.") }
    }

    deinit { release() }

    func transcribe(_ samples: [Float], language: String, translate: Bool) throws -> [NativeWhisperSegment] {
        guard let context, !samples.isEmpty, samples.count <= 10 * 16_000 else {
            throw NativeWhisperError.message("Whisper audio segment is invalid or exceeds the 10-second memory limit.")
        }
        var params = whisper_full_default_params(WHISPER_SAMPLING_GREEDY)
        params.print_realtime = false
        params.print_progress = false
        params.print_timestamps = false
        params.print_special = false
        params.translate = translate
        params.n_threads = 1
        params.no_context = true
        params.single_segment = false
        params.no_timestamps = false
        params.suppress_blank = true

        let result: Int32 = samples.withUnsafeBufferPointer { buffer in
            guard let baseAddress = buffer.baseAddress else { return -1 }
            if language == "auto" {
                params.language = nil
                return whisper_full(context, params, baseAddress, Int32(samples.count))
            }
            return language.withCString { code in
                params.language = code
                return whisper_full(context, params, baseAddress, Int32(samples.count))
            }
        }
        guard result == 0 else { throw NativeWhisperError.message("Whisper could not transcribe this audio segment.") }

        let count = Int(whisper_full_n_segments(context))
        return (0..<count).compactMap { index in
            guard let pointer = whisper_full_get_segment_text(context, Int32(index)) else { return nil }
            return NativeWhisperSegment(
                text: String(cString: pointer).trimmingCharacters(in: .whitespacesAndNewlines),
                start: Double(whisper_full_get_segment_t0(context, Int32(index))) / 100,
                end: Double(whisper_full_get_segment_t1(context, Int32(index))) / 100
            )
        }
    }

    func release() {
        if let context {
            whisper_free(context)
            self.context = nil
        }
    }
}

private enum NativeWhisperVideoEngine {
    static func transcribe(
        video: URL,
        language: String,
        translate: Bool,
        progress: @escaping @Sendable (Double) -> Void
    ) async throws -> String {
        guard ProcessInfo.processInfo.physicalMemory >= 1_000_000_000 else {
            throw NativeWhisperError.message("This device has too little available memory for offline transcription.")
        }
        let model = try NativeWhisperBaseModel.fileURL()
        guard NativeWhisperBaseModel.isInstalled() else {
            throw NativeWhisperError.message("Install the offline speech model on this device before transcribing.")
        }
        let asset = AVURLAsset(url: video)
        let tracks = try await asset.loadTracks(withMediaType: .audio)
        guard let track = tracks.first else {
            throw NativeWhisperError.message("The selected video does not contain an audio track.")
        }
        let duration = (try await asset.load(.duration)).seconds
        let reader = try AVAssetReader(asset: asset)
        let output = AVAssetReaderTrackOutput(
            track: track,
            outputSettings: [
                AVFormatIDKey: kAudioFormatLinearPCM,
                AVSampleRateKey: 16_000,
                AVNumberOfChannelsKey: 1,
                AVLinearPCMBitDepthKey: 32,
                AVLinearPCMIsFloatKey: true,
                AVLinearPCMIsNonInterleaved: false
            ]
        )
        output.alwaysCopiesSampleData = false
        guard reader.canAdd(output) else { throw NativeWhisperError.message("This video's audio format cannot be decoded on this device.") }
        reader.add(output)
        guard reader.startReading() else {
            throw NativeWhisperError.message(reader.error?.localizedDescription ?? "The video audio decoder could not start.")
        }
        defer { if reader.status == .reading { reader.cancelReading() } }

        let whisper = try NativeWhisperContext(model: model)
        defer { whisper.release() }
        var chunk = [Float]()
        chunk.reserveCapacity(10 * 16_000)
        var lines = [String]()
        var samplesProcessed: Int64 = 0
        let capacity = 10 * 16_000

        func consume(_ samples: inout [Float]) throws {
            guard !samples.isEmpty else { return }
            let offset = Double(samplesProcessed) / 16_000
            defer {
                samples.withUnsafeMutableBufferPointer { buffer in
                    buffer.initialize(repeating: 0)
                }
                samples.removeAll(keepingCapacity: true)
            }
            let result = try whisper.transcribe(samples, language: language, translate: translate)
            for segment in result where !segment.text.isEmpty {
                lines.append("[\(stamp(offset + segment.start)) --> \(stamp(offset + segment.end))] \(segment.text)")
            }
            samplesProcessed += Int64(samples.count)
        }

        while reader.status == .reading, let sampleBuffer = output.copyNextSampleBuffer() {
            try autoreleasepool {
                guard let block = CMSampleBufferGetDataBuffer(sampleBuffer) else { return }
                let length = CMBlockBufferGetDataLength(block)
                guard length > 0, length % MemoryLayout<Float>.size == 0 else { return }
                var bytes = Data(count: length)
                let status = bytes.withUnsafeMutableBytes { raw in
                    CMBlockBufferCopyDataBytes(block, atOffset: 0, dataLength: length, destination: raw.baseAddress!)
                }
                guard status == kCMBlockBufferNoErr else { throw NativeWhisperError.message("The local audio decoder returned an invalid buffer.") }
                var values = bytes.withUnsafeBytes { raw -> [Float] in
                    let pointer = raw.bindMemory(to: Float.self)
                    return Array(pointer)
                }
                defer {
                    values.withUnsafeMutableBufferPointer { buffer in buffer.initialize(repeating: 0) }
                    bytes.resetBytes(in: 0..<bytes.count)
                }
                for value in values {
                    chunk.append(value)
                    if chunk.count == capacity {
                        try consume(&chunk)
                    }
                }
            }
            if duration.isFinite, duration > 0 {
                let timestamp = CMSampleBufferGetPresentationTimeStamp(sampleBuffer).seconds
                progress(min(0.99, max(0, timestamp / duration)))
            }
        }
        if reader.status == .failed {
            throw NativeWhisperError.message(reader.error?.localizedDescription ?? "The video's audio could not be decoded.")
        }
        try consume(&chunk)
        progress(1)
        guard !lines.isEmpty else { throw NativeWhisperError.message("No speech segments were returned. The video may not contain speech.") }
        return lines.joined(separator: "\n")
    }

    private static func stamp(_ value: Double) -> String {
        let millis = max(0, Int((value * 1000).rounded()))
        return String(format: "%02d:%02d:%02d,%03d", millis / 3_600_000, millis / 60_000 % 60, millis / 1000 % 60, millis % 1000)
    }
}

private struct NativeWhisperTranscriptDocument: FileDocument {
    static var readableContentTypes: [UTType] { [.plainText] }
    var text: String
    init(text: String) { self.text = text }
    init(configuration: ReadConfiguration) throws {
        text = String(decoding: configuration.file.regularFileContents ?? Data(), as: UTF8.self)
    }
    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        return FileWrapper(regularFileWithContents: Data(text.utf8))
    }
}

struct NativeWhisperVideoToTextView: View {
    @State private var showInstall = false
    @State private var installing = false
    @State private var installProgress = 0.0
    @State private var installed = false
    @State private var showImporter = false
    @State private var videoURL: URL?
    @State private var hasSecurityScope = false
    @State private var language = "auto"
    @State private var translate = false
    @State private var transcribing = false
    @State private var progress = 0.0
    @State private var transcript = ""
    @State private var error = ""
    @State private var showExporter = false

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 6) {
                Text("Local transcription").font(.headline)
                Text("Video audio is decoded and transcribed on this device. Your media is never uploaded.")
                    .font(.subheadline).foregroundStyle(Color.envMuted)
                Button(videoURL == nil ? "Choose video" : "Choose another video") { showImporter = true }
                    .buttonStyle(.bordered)
                    .disabled(transcribing)
                if let videoURL {
                    Text(videoURL.lastPathComponent).font(.caption).foregroundStyle(Color.envMuted).lineLimit(2)
                }
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.envCard, in: RoundedRectangle(cornerRadius: 12))

            TextField("Spoken language (auto, en, fr, yo…)", text: $language)
                .textFieldStyle(.roundedBorder)
                .disabled(transcribing)
            Toggle("Translate to English", isOn: $translate).disabled(transcribing)

            if installing {
                ProgressView(value: installProgress)
                Text("Installing Whisper Base on this device… \\(Int(installProgress * 100))%").font(.caption).foregroundStyle(Color.envMuted)
            } else if !installed {
                Button("Install offline model") { showInstall = true }.buttonStyle(.bordered)
            }
            if transcribing {
                ProgressView(value: progress)
                Text("Transcribing locally · \(Int(progress * 100))%").font(.caption).foregroundStyle(Color.envMuted)
            }
            if !error.isEmpty {
                Text(error).font(.footnote).foregroundStyle(.red)
            }
            HStack(spacing: 10) {
                Button(transcribing ? "Transcribing…" : "Transcribe video") { runTranscription() }
                    .buttonStyle(.borderedProminent)
                    .disabled(videoURL == nil || !installed || transcribing)
                Button("Save TXT") { showExporter = true }
                    .buttonStyle(.bordered)
                    .disabled(transcript.isEmpty || transcribing)
            }
            Text("The Whisper model is installed once and cached in this app's private storage. After setup, transcription works offline.")
                .font(.caption).foregroundStyle(Color.envMuted)
            if !transcript.isEmpty {
                ScrollView {
                    Text(transcript).font(.system(.body, design: .monospaced)).textSelection(.enabled)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .frame(maxHeight: 320)
                .padding(12)
                .background(Color.envCard, in: RoundedRectangle(cornerRadius: 12))
            }
        }
        .task {
            let ready = await Task.detached(priority: .utility) { NativeWhisperBaseModel.isInstalled() }.value
            installed = ready
            showInstall = !ready
        }
        .onDisappear {
            if hasSecurityScope, let videoURL {
                videoURL.stopAccessingSecurityScopedResource()
                hasSecurityScope = false
            }
        }
        .fileImporter(isPresented: $showImporter, allowedContentTypes: [.movie, .mpeg4Movie, .quickTimeMovie], allowsMultipleSelection: false) { result in
            switch result {
            case .success(let urls):
                guard let url = urls.first else { return }
                if hasSecurityScope, let previous = videoURL { previous.stopAccessingSecurityScopedResource() }
                let access = url.startAccessingSecurityScopedResource()
                videoURL = url
                hasSecurityScope = access
                transcript = ""
                error = ""
            case .failure(let failure):
                error = failure.localizedDescription
            }
        }
        .alert("Prepare offline transcription", isPresented: $showInstall) {
            Button("Not now", role: .cancel) { }
            Button(installing ? "Installing…" : "Install on this device") { installModel() }.disabled(installing)
        } message: {
            Text("Install Whisper Base multilingual (57 MiB) once. The model downloads directly from its publisher, is checksum-verified, and stays in private device storage. No video or audio is uploaded.")
        }
        .fileExporter(
            isPresented: $showExporter,
            document: NativeWhisperTranscriptDocument(text: transcript),
            contentType: .plainText,
            defaultFilename: "transcript.txt"
        ) { result in
            if case .failure(let failure) = result { error = failure.localizedDescription }
        }
    }

    private func installModel() {
        guard !installing else { return }
        installing = true
        Task {
            do {
                try await NativeWhisperBaseModel.install { value in
                    Task { @MainActor in installProgress = value }
                }
                await MainActor.run { installed = true; showInstall = false; installing = false }
            } catch {
                await MainActor.run { self.error = error.localizedDescription; installing = false }
            }
        }
    }

    private func runTranscription() {
        guard let videoURL else { return }
        transcribing = true
        transcript = ""
        error = ""
        let selectedLanguage = language.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "auto" : language.trimmingCharacters(in: .whitespacesAndNewlines)
        let shouldTranslate = translate
        Task {
            do {
                let text = try await Task.detached(priority: .userInitiated) {
                    try await NativeWhisperVideoEngine.transcribe(video: videoURL, language: selectedLanguage, translate: shouldTranslate) { value in
                        Task { @MainActor in progress = value }
                    }
                }.value
                await MainActor.run { transcript = text; progress = 1; transcribing = false }
            } catch {
                await MainActor.run { self.error = error.localizedDescription; transcribing = false }
            }
        }
    }
}
