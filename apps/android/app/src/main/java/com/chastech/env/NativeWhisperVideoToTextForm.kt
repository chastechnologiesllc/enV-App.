package com.chastech.env

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
fun NativeWhisperVideoToTextForm() {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val telemetry = LocalNativeToolExecutionTelemetry.current
    var selectedVideo by remember { mutableStateOf<Uri?>(null) }
    var selectedName by remember { mutableStateOf("") }
    var installed by remember { mutableStateOf(false) }
    var showInstall by remember { mutableStateOf(false) }
    var installing by remember { mutableStateOf(false) }
    var installProgress by remember { mutableFloatStateOf(0f) }
    var transcribing by remember { mutableStateOf(false) }
    var progress by remember { mutableFloatStateOf(0f) }
    var language by remember { mutableStateOf("auto") }
    var translate by remember { mutableStateOf(false) }
    var output by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }

    val videoPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            runCatching {
                context.contentResolver.takePersistableUriPermission(uri, android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            selectedVideo = uri
            selectedName = uri.lastPathSegment?.substringAfterLast('/')?.substringAfterLast(':') ?: "Selected video"
            output = ""
            error = ""
        }
    }
    val transcriptSaver = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("text/plain")) { uri ->
        if (uri != null && output.isNotBlank()) {
            scope.launch {
                runCatching {
                    withContext(Dispatchers.IO) {
                        context.contentResolver.openOutputStream(uri)?.bufferedWriter(Charsets.UTF_8)?.use { it.write(output) }
                            ?: throw IllegalStateException("Could not open the selected destination.")
                    }
                }.onFailure { error = it.message ?: "Transcript export failed." }
            }
        }
    }

    LaunchedEffect(Unit) {
        installed = runCatching { NativeWhisperModel.isInstalled(context) }.getOrDefault(false)
        showInstall = !installed
    }

    fun installModel() {
        if (installing) return
        installing = true
        error = ""
        installProgress = 0f
        scope.launch {
            runCatching {
                NativeWhisperModel.install(context) { percent -> scope.launch { installProgress = percent / 100f } }
            }.onSuccess {
                installed = true
                showInstall = false
            }.onFailure {
                error = it.message ?: "Whisper could not be installed on this device."
            }
            installing = false
        }
    }

    fun transcribeVideo() {
        val uri = selectedVideo ?: return
        if (!installed) { showInstall = true; return }
        transcribing = true
        progress = 0f
        error = ""
        output = ""
        telemetry?.start()
        scope.launch {
            runCatching {
                NativeWhisperVideoEngine.transcribe(context, uri, language.trim().ifBlank { "auto" }, translate) { fraction ->
                    scope.launch { progress = fraction.coerceIn(0f, 1f) }
                }
            }.onSuccess {
                output = it
                progress = 1f
                telemetry?.finish(true)
            }.onFailure {
                error = it.message ?: "Local transcription failed."
                telemetry?.finish(false)
            }
            transcribing = false
        }
    }

    if (showInstall) {
        AlertDialog(
            onDismissRequest = { if (!installing) showInstall = false },
            title = { Text("Prepare offline transcription") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Install Whisper Tiny multilingual once. Its model downloads directly from the publisher, is verified and stored in private app storage. The native whisper.cpp runtime is included with the signed app. Your videos are never uploaded.")
                    Text("Whisper Tiny Q5_1 · 31 MiB model", style = MaterialTheme.typography.labelLarge)
                    Text("Native whisper.cpp runtime · included with the app", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    if (installing) {
                        LinearProgressIndicator(progress = { installProgress }, modifier = Modifier.fillMaxWidth())
                        Text("${(installProgress * 100).toInt()}%", style = MaterialTheme.typography.labelSmall)
                    }
                }
            },
            confirmButton = {
                Button(onClick = ::installModel, enabled = !installing) { Text(if (installing) "Installing…" else "Install on this device") }
            },
            dismissButton = {
                TextButton(onClick = { showInstall = false }, enabled = !installing) { Text("Not now") }
            },
        )
    }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth()) {
        Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)) {
            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Local transcription", style = MaterialTheme.typography.titleMedium)
                Text("Select a video. Audio extraction and Whisper inference run entirely on this device.", style = MaterialTheme.typography.bodySmall)
                OutlinedButton(onClick = { videoPicker.launch(arrayOf("video/*")) }, enabled = !transcribing, modifier = Modifier.fillMaxWidth()) {
                    Text(if (selectedVideo == null) "Choose video" else "Choose another video")
                }
                if (selectedVideo != null) Text(selectedName, style = MaterialTheme.typography.bodySmall)
            }
        }
        OutlinedTextField(
            value = language,
            onValueChange = { language = it },
            label = { Text("Spoken language") },
            supportingText = { Text("Use auto for automatic language detection, or enter a language code such as en, fr or yo.") },
            enabled = !transcribing,
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            androidx.compose.material3.Checkbox(checked = translate, onCheckedChange = { translate = it }, enabled = !transcribing)
            Text("Translate to English", modifier = Modifier.padding(top = 12.dp))
        }
        if (transcribing) {
            LinearProgressIndicator(progress = { progress }, modifier = Modifier.fillMaxWidth())
            Text("Transcribing locally · ${(progress * 100).toInt()}%", style = MaterialTheme.typography.labelSmall)
        }
        if (error.isNotBlank()) Text(error, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onClick = ::transcribeVideo, enabled = selectedVideo != null && installed && !transcribing) { Text(if (transcribing) "Transcribing…" else "Transcribe video") }
            OutlinedButton(onClick = { transcriptSaver.launch("transcript.txt") }, enabled = output.isNotBlank() && !transcribing) { Text("Save TXT") }
        }
        Text("Only the first-time model installation uses the network. Transcription is processed offline; video and audio are not sent to enV.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        if (output.isNotBlank()) {
            Card {
                Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Transcript", style = MaterialTheme.typography.titleSmall)
                    Text(output, style = MaterialTheme.typography.bodySmall)
                }
            }
        }
        if (!installed) {
            TextButton(onClick = { showInstall = true }) { Text("Install offline model") }
        }
    }
}
