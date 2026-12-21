package com.chastech.env

import android.app.ActivityManager
import android.content.Context
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import android.os.StatFs
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.ensureActive
import kotlin.coroutines.coroutineContext
import org.json.JSONArray
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.security.MessageDigest
import kotlin.math.floor
import kotlin.math.min

internal data class NativeWhisperSegment(val text: String, val start: Double, val end: Double)

internal object NativeWhisperModel {
    private const val MODEL_BYTES = 59_707_625L
    private const val SHA256 = "422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898"
    private const val MODEL_URL = "https://huggingface.co/ggerganov/whisper.cpp/resolve/c521a4b02f422512d734391fdf08bb08c0862f68/ggml-base-q5_1.bin"
    private const val FILE_NAME = "ggml-base-q5_1.bin"

    fun installedFile(context: Context): File = File(File(context.noBackupFilesDir, "models/whisper"), FILE_NAME)

    suspend fun isInstalled(context: Context): Boolean = withContext(Dispatchers.IO) {
        val file = installedFile(context)
        val valid = file.isFile && file.length() == MODEL_BYTES && sha256(file) == SHA256
        if (valid) File(file.parentFile, "ggml-tiny-q5_1.bin").delete()
        valid
    }

    suspend fun install(context: Context, progress: (Int) -> Unit) = withContext(Dispatchers.IO) {
        val modelDir = installedFile(context).parentFile ?: error("Local model directory unavailable.")
        if (!modelDir.exists() && !modelDir.mkdirs()) error("Unable to create local model storage.")
        val destination = installedFile(context)
        if (destination.isFile && destination.length() == MODEL_BYTES && sha256(destination) == SHA256) {
            File(modelDir, "ggml-tiny-q5_1.bin").delete()
            progress(100); return@withContext
        }
        val requiredBytes = MODEL_BYTES + 16L * 1024L * 1024L
        var available = StatFs(context.noBackupFilesDir.absolutePath).availableBytes
        if (available < requiredBytes) {
            // Reclaim the older Tiny cache only when it prevents installing Base.
            File(modelDir, "ggml-tiny-q5_1.bin").delete()
            available = StatFs(context.noBackupFilesDir.absolutePath).availableBytes
        }
        require(available >= requiredBytes) {
            "Not enough free storage. Free about 75 MB and try installing again."
        }
        val partial = File(modelDir, "$FILE_NAME.part")
        var lastReportedProgress = -1
        partial.delete()
        val connection = (URL(MODEL_URL).openConnection() as HttpURLConnection).apply {
            connectTimeout = 20_000
            readTimeout = 60_000
            instanceFollowRedirects = true
            setRequestProperty("User-Agent", "enV-Android-Local-Whisper")
        }
        try {
            connection.connect()
            require(connection.responseCode in 200..299) { "Could not install dependencies. Check your connection and try again." }
            val declared = connection.contentLengthLong
            require(declared <= 0 || declared == MODEL_BYTES) { "The model host returned an unexpected file size." }
            val digest = MessageDigest.getInstance("SHA-256")
            connection.inputStream.use { input ->
                partial.outputStream().buffered(64 * 1024).use { output ->
                    val buffer = ByteArray(64 * 1024)
                    var received = 0L
                    try {
                        while (true) {
                            coroutineContext.ensureActive()
                            val count = input.read(buffer)
                            if (count < 0) break
                            received += count
                            require(received <= MODEL_BYTES) { "The downloaded model exceeded its expected size." }
                            digest.update(buffer, 0, count)
                            output.write(buffer, 0, count)
                            val percent = min(99, (received * 100 / MODEL_BYTES).toInt())
                            if (percent != lastReportedProgress) { lastReportedProgress = percent; progress(percent) }
                        }
                    } finally {
                        buffer.fill(0)
                    }
                    require(received == MODEL_BYTES) { "Could not install dependencies. Check your connection and try again." }
                }
            }
            val checksum = digest.digest().joinToString("") { "%02x".format(it) }
            require(checksum == SHA256) { "The downloaded dependencies could not be verified." }
            val destination = installedFile(context)
            if (destination.exists()) destination.delete()
            check(partial.renameTo(destination)) { "Verified model could not be moved into local storage." }
            File(modelDir, "ggml-tiny-q5_1.bin").delete()
            progress(100)
        } catch (error: Throwable) {
            partial.delete()
            throw error
        } finally {
            connection.disconnect()
        }
    }

    private fun sha256(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().buffered(64 * 1024).use { input ->
            val buffer = ByteArray(64 * 1024)
            try {
                while (true) {
                    val count = input.read(buffer)
                    if (count < 0) break
                    digest.update(buffer, 0, count)
                }
            } finally {
                buffer.fill(0)
            }
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }
}

internal object NativeWhisperBindings {
    init { System.loadLibrary("env_whisper_jni") }
    external fun initialize(modelPath: String): Long
    external fun transcribe(context: Long, samples: FloatArray, language: String, translate: Boolean, threads: Int): String
    external fun release(context: Long)
}

internal object NativeWhisperVideoEngine {
    private const val TARGET_RATE = 16_000
    private const val CHUNK_SECONDS = 10
    private const val CHUNK_SAMPLES = TARGET_RATE * CHUNK_SECONDS

    suspend fun transcribe(
        context: Context,
        uri: Uri,
        language: String,
        translate: Boolean,
        onProgress: (Float) -> Unit,
    ): String = withContext(Dispatchers.IO) {
        val model = NativeWhisperModel.installedFile(context)
        require(model.isFile && model.length() == 59_707_625L) { "Install the offline speech model on this device first." }
        val memory = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val memoryInfo = ActivityManager.MemoryInfo()
        memory.getMemoryInfo(memoryInfo)
        require(
            memoryInfo.totalMem >= 768L * 1024L * 1024L &&
                memoryInfo.availMem >= 160L * 1024L * 1024L &&
                !memoryInfo.lowMemory
        ) {
            "Your phone is low on available memory. Close other apps and try again."
        }
        // Keep inference single-threaded on 1–2 GB phones to cap working memory.
        val inferenceThreads = if (
            memoryInfo.totalMem <= 2_147_483_648L ||
            memoryInfo.availMem < 512L * 1024L * 1024L
        ) 1 else min(2, Runtime.getRuntime().availableProcessors().coerceAtLeast(1))
        require(NativeWhisperModel.isInstalled(context)) { "The required files could not be verified. Install dependencies again." }
        val nativeContext = NativeWhisperBindings.initialize(model.absolutePath)
        check(nativeContext != 0L) { "Whisper could not load the local model." }
        val results = StringBuilder()
        try {
            decode(uri, context, onProgress) { samples, offset ->
                try {
                    val json = NativeWhisperBindings.transcribe(nativeContext, samples, language, translate, inferenceThreads)
                    val items = JSONArray(json)
                    for (index in 0 until items.length()) {
                        val item = items.getJSONObject(index)
                        val text = item.optString("text").trim()
                        if (text.isNotEmpty()) results.append("[${stamp(offset + item.optDouble("start"))} --> ${stamp(offset + item.optDouble("end"))}] ").append(text).append('\n')
                    }
                } finally { samples.fill(0f) }
            }
        } finally {
            NativeWhisperBindings.release(nativeContext)
        }
        require(results.isNotBlank()) { "No speech segments were returned. The video may not contain audio." }
        results.toString().trimEnd()
    }

    private suspend fun decode(uri: Uri, context: Context, onProgress: (Float) -> Unit, consume: (FloatArray, Double) -> Unit) {
        val extractor = MediaExtractor()
        var decoder: MediaCodec? = null
        var activeChunk: FloatArray? = null
        try {
            extractor.setDataSource(context, uri, null)
            var track = -1
            var format: MediaFormat? = null
            for (index in 0 until extractor.trackCount) {
                val candidate = extractor.getTrackFormat(index)
                if (candidate.getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true) {
                    track = index; format = candidate; break
                }
            }
            require(track >= 0 && format != null) { "The selected video has no decodable audio track." }
            extractor.selectTrack(track)
            val mime = format!!.getString(MediaFormat.KEY_MIME)!!
            var sourceRate = format!!.getInteger(MediaFormat.KEY_SAMPLE_RATE)
            var channels = format!!.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
            val durationUs = if (format!!.containsKey(MediaFormat.KEY_DURATION)) format!!.getLong(MediaFormat.KEY_DURATION) else 0L
            decoder = MediaCodec.createDecoderByType(mime)
            decoder.configure(format, null, null, 0)
            decoder.start()

            val chunk = FloatArray(CHUNK_SAMPLES)
            activeChunk = chunk
            var chunkSize = 0
            var totalOutput = 0L
            var sourceFrames = 0L
            var nextOutputPosition = 0.0
            var previous: Float? = null
            var ratio = sourceRate.toDouble() / TARGET_RATE
            val info = MediaCodec.BufferInfo()
            var inputEnded = false
            var outputEnded = false
            var lastProgress = 0

            fun emit(sample: Float) {
                chunk[chunkSize++] = sample.coerceIn(-1f, 1f)
                totalOutput++
                if (chunkSize == CHUNK_SAMPLES) {
                    val block = chunk.copyOf(chunkSize)
                    consume(block, (totalOutput - chunkSize).toDouble() / TARGET_RATE)
                    chunkSize = 0
                    chunk.fill(0f)
                }
            }

            while (!outputEnded) {
                coroutineContext.ensureActive()
                if (!inputEnded) {
                    val inputIndex = decoder.dequeueInputBuffer(10_000)
                    if (inputIndex >= 0) {
                        val inputBuffer = decoder.getInputBuffer(inputIndex)!!
                        val size = extractor.readSampleData(inputBuffer, 0)
                        if (size < 0) {
                            decoder.queueInputBuffer(inputIndex, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                            inputEnded = true
                        } else {
                            decoder.queueInputBuffer(inputIndex, 0, size, extractor.sampleTime, 0)
                            extractor.advance()
                        }
                    }
                }

                val outputIndex = decoder.dequeueOutputBuffer(info, 10_000)
                when {
                    outputIndex == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
                        val decodedFormat = decoder.outputFormat
                        sourceRate = decodedFormat.getInteger(MediaFormat.KEY_SAMPLE_RATE)
                        channels = decodedFormat.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
                        ratio = sourceRate.toDouble() / TARGET_RATE
                    }
                    outputIndex >= 0 -> {
                        val buffer = decoder.getOutputBuffer(outputIndex)
                        if (buffer != null && info.size > 0) {
                            buffer.order(ByteOrder.nativeOrder())
                            buffer.position(info.offset); buffer.limit(info.offset + info.size)
                            val pcmEncoding = runCatching { decoder.outputFormat.getInteger(MediaFormat.KEY_PCM_ENCODING) }.getOrDefault(android.media.AudioFormat.ENCODING_PCM_16BIT)
                            val frameBytes = channels * if (pcmEncoding == android.media.AudioFormat.ENCODING_PCM_FLOAT) 4 else 2
                            val frames = info.size / frameBytes
                            for (frame in 0 until frames) {
                                if ((frame and 0x0fff) == 0) coroutineContext.ensureActive()
                                var mono = 0f
                                repeat(channels) {
                                    mono += if (pcmEncoding == android.media.AudioFormat.ENCODING_PCM_FLOAT) buffer.float
                                        else buffer.short.toFloat() / 32768f
                                }
                                val sample = mono / channels
                                val frameIndex = sourceFrames
                                val prev = previous
                                if (prev == null) {
                                    emit(sample)
                                    nextOutputPosition = ratio
                                } else {
                                    while (nextOutputPosition <= frameIndex.toDouble()) {
                                        val fraction = (nextOutputPosition - (frameIndex - 1)).toFloat().coerceIn(0f, 1f)
                                        emit(prev + (sample - prev) * fraction)
                                        nextOutputPosition += ratio
                                    }
                                }
                                previous = sample
                                sourceFrames++
                            }
                            if (durationUs > 0) {
                                val percent = ((info.presentationTimeUs * 100 / durationUs).toInt()).coerceIn(0, 99)
                                if (percent != lastProgress) { lastProgress = percent; onProgress(percent / 100f) }
                            }
                        }
                        val eos = info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0
                        decoder.releaseOutputBuffer(outputIndex, false)
                        if (eos) outputEnded = true
                    }
                }
            }
            if (chunkSize > 0) {
                val tail = chunk.copyOf(chunkSize)
                consume(tail, (totalOutput - chunkSize).toDouble() / TARGET_RATE)
            }
            chunk.fill(0f)
            onProgress(1f)
        } finally {
            activeChunk?.fill(0f)
            runCatching { decoder?.stop() }
            runCatching { decoder?.release() }
            extractor.release()
        }
    }

    private fun stamp(seconds: Double): String {
        val ms = (seconds.coerceAtLeast(0.0) * 1000).toLong()
        return "%02d:%02d:%02d,%03d".format(ms / 3_600_000, ms / 60_000 % 60, ms / 1000 % 60, ms % 1000)
    }
}
