package com.chastech.env

import com.chastech.env.ui.CharacterSpacedText as Text

import android.content.Intent
import android.net.Uri
import java.net.URL
import java.util.Locale
import org.json.JSONObject
import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.ClickableText
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Card
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import kotlinx.coroutines.launch
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import com.chastech.env.billing.OfflineWalletJournal
import com.chastech.env.billing.OfflineWalletNativeApi
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import com.chastech.env.ui.ChasTechnologiesLogo
import com.chastech.env.ui.EnVIcon


@Composable
private fun NativeFeedbackRequestPage(isBugReport: Boolean) {
    val context = LocalContext.current
    var message by remember { mutableStateOf("") }
    var replyEmail by remember { mutableStateOf("") }
    val topic = if (isBugReport) "Report a bug" else "Tool suggestion"
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Text(
            if (isBugReport) "Tell us what went wrong" else "Tell us what tool enV should add",
            style = MaterialTheme.typography.titleMedium,
        )
        Text(
            if (isBugReport) "Include the tool or page, what you expected, and what happened instead."
            else "Describe the tool or task, the key features it should have, and why it would be useful.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        OutlinedTextField(
            value = replyEmail,
            onValueChange = { replyEmail = it },
            modifier = Modifier.fillMaxWidth(),
            singleLine = true,
            label = { Text("Email for a reply (optional)") },
        )
        OutlinedTextField(
            value = message,
            onValueChange = { if (it.length <= 3000) message = it },
            modifier = Modifier.fillMaxWidth(),
            minLines = 6,
            maxLines = 10,
            label = { Text(if (isBugReport) "Bug details" else "Suggested tool and use case") },
            placeholder = { Text(if (isBugReport) "Steps to reproduce and expected vs actual result…" else "Tool idea, features, and use case…") },
            supportingText = { Text(message.length.toString() + "/3000 characters") },
        )
        Text(
            "Your email app opens with a draft. Nothing is sent until you review and send it. Do not include passwords, verification codes, payment secrets, or confidential files.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Button(
            onClick = {
                val body = listOf(
                    "Topic: " + topic,
                    "Reply email: " + replyEmail.trim().ifBlank { "(not provided)" },
                    "",
                    if (isBugReport) "Bug report:" else "Suggested tool and use case:",
                    message.trim(),
                    "",
                    "Please review before sending. Do not include passwords or confidential information.",
                ).joinToString(System.lineSeparator())
                val uri = Uri.parse(
                    "mailto:envtoolkit@gmail.com?subject=" + Uri.encode("[enV] " + topic) +
                        "&body=" + Uri.encode(body),
                )
                try {
                    context.startActivity(Intent(Intent.ACTION_SENDTO, uri))
                } catch (_: Exception) {
                    Toast.makeText(context, "No email app is available on this device.", Toast.LENGTH_LONG).show()
                }
            },
            enabled = message.trim().length >= 10,
            modifier = Modifier.fillMaxWidth(),
        ) { Text("Prepare email") }
    }
}

@Composable
private fun NativeTokenGuideSection(heading: String, paragraphs: List<String>) {
    Column(Modifier.fillMaxWidth().padding(top = 2.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(heading, style = MaterialTheme.typography.titleSmall)
        paragraphs.forEach { paragraph ->
            Text(
                paragraph,
                style = MaterialTheme.typography.bodySmall.copy(fontSize = 14.sp, lineHeight = 20.sp),
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

@Composable
private fun NativeTokenGuide(catalog: com.chastech.env.data.Catalog) {
    val allTools = remember(catalog) {
        (catalog.tools + catalog.relatedReferenceTools).distinctBy { it.id }.sortedBy { it.name.lowercase(Locale.ROOT) }
    }
    val categories = remember(allTools) { listOf("all") + allTools.map { it.category }.distinct().sorted() }
    var query by remember { mutableStateOf("") }
    var category by remember { mutableStateOf("all") }
    var visibleCount by remember { mutableStateOf(36) }
    var selectedToolId by remember { mutableStateOf<String?>(null) }
    var profile by remember { mutableStateOf<JSONObject?>(null) }
    var profileError by remember { mutableStateOf<String?>(null) }
    var loadingProfile by remember { mutableStateOf(false) }
    val matches = remember(allTools, query, category) {
        val q = query.trim().lowercase(Locale.ROOT)
        allTools.filter { tool ->
            (category == "all" || tool.category == category) &&
            (q.isBlank() || (listOf(tool.name, tool.id, tool.description, tool.category, tool.subcategory.orEmpty()) + tool.keywords + tool.tags).any { it.lowercase(Locale.ROOT).contains(q) })
        }
    }
    LaunchedEffect(query, category) { visibleCount = 36 }
    LaunchedEffect(selectedToolId) {
        profile = null
        profileError = null
        val toolId = selectedToolId ?: return@LaunchedEffect
        loadingProfile = true
        try {
            val body = withContext(Dispatchers.IO) {
                val connection = URL("https://envtools.store/api/billing/tool?toolId=${Uri.encode(toolId)}").openConnection().apply {
                    connectTimeout = 6000
                    readTimeout = 6000
                }
                connection.getInputStream().bufferedReader().use { it.readText() }
            }
            val response = JSONObject(body)
            profile = if (response.optBoolean("ok")) response.optJSONObject("data") else null
            if (profile == null) profileError = "A current profile is not available for this tool."
        } catch (_: Exception) {
            profileError = "The estimate profile could not be loaded. Check the connection and try again."
        } finally {
            loadingProfile = false
        }
    }
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Text("Estimated tokens across enV tools", style = MaterialTheme.typography.titleMedium)
        Text("This is the documentary reference for token estimates throughout the catalogue. Search for a tool to review its classification, stated unit, available rate hypothesis, and measurement limits.", style = MaterialTheme.typography.bodySmall.copy(fontSize = 14.sp, lineHeight = 20.sp), color = MaterialTheme.colorScheme.onSurfaceVariant)
        Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant), border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)) {
            Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Reference conversion: 100 tokens ≈ $1.00 USD", style = MaterialTheme.typography.titleSmall)
                Text("Internal accounting uses 1,000 milli-token subunits per token. Divide a profile's provisional subunits per unit by 1,000 to express tokens per stated unit.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text("Profiles generated from catalogue metadata are provisional classifications, not necessarily measured costs or user-specific quotes. If no numeric rate is available, the guide must not present that unknown amount as zero cost.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        NativeTokenGuideSection("How to read each profile", listOf(
            "Unit label identifies what a rate would apply to; never compare a number without its unit. Pricing method indicates a provisional per-unit hypothesis or that measured provider cost is required.",
            "Execution model describes the catalogue classification as local/tool-dependent or cloud/remote. Measurement dimensions describe the current factors that should be recorded. Pricing version and classification explanation provide context about the profile.",
            "Premium and optional AI-assistance flags are catalogue metadata. They do not authorize a hidden charge; billable work needs a disclosed price and a verified charging flow.",
        ))
        NativeTokenGuideSection("Factors that may affect usage", listOf(
            "Local utilities differ from batch work, long media tasks, hosted document processing, and AI-assisted workflows in the resources they consume.",
            "Relevant factors can include input size, page or item count, duration, resolution, output size, model input/output volume, retries, and provider charges. Which factors apply depends on the actual tool and must be measured rather than assumed.",
            "Use the token button on the home page to review account usage recorded by tool. This guide explains estimate profiles; it is not a substitute for recorded account activity.",
        ))
        OutlinedTextField(value = query, onValueChange = { query = it }, modifier = Modifier.fillMaxWidth(), label = { Text("Search the tool catalogue") }, placeholder = { Text("Name, category, keyword, or purpose") }, singleLine = true)
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            categories.forEach { item ->
                val label = if (item == "all") "All categories" else item.replace('-', ' ').replaceFirstChar { it.uppercase() }
                if (category == item) Button(onClick = { category = item }) { Text(label) }
                else OutlinedButton(onClick = { category = item }) { Text(label) }
            }
        }
        Text("${matches.size} matching tools · ${allTools.size} catalogue entries", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        if (matches.isEmpty()) Text("No tools matched. Try a shorter search or select all categories.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        matches.take(visibleCount).forEach { tool ->
            val selected = selectedToolId == tool.id
            Card(
                modifier = Modifier.fillMaxWidth().clickable { selectedToolId = if (selected) null else tool.id },
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
            ) {
                Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(tool.category.replace('-', ' ').replaceFirstChar { it.uppercase() }, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(tool.name, style = MaterialTheme.typography.titleSmall)
                    Text(tool.description, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 3, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                    Text(if (selected) "Hide estimate profile" else "View token estimate profile", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
                    if (selected) {
                        when {
                            loadingProfile -> Text("Loading estimate classification…", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            profileError != null -> Text(profileError.orEmpty(), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
                            profile != null -> {
                                val details = profile!!
                                val unit = details.optString("unitLabel", "operation")
                                val subunits = details.optDouble("provisionalSubunitsPerUnit", Double.NaN)
                                Text("Pricing status: ${details.optString("priceStatus", "provisional")}", style = MaterialTheme.typography.labelMedium)
                                if (!details.isNull("provisionalSubunitsPerUnit") && subunits.isFinite()) {
                                    Text("Provisional rate: ${"%.3f".format(Locale.US, subunits / 1000.0)} tokens per $unit", style = MaterialTheme.typography.titleSmall)
                                } else Text("Numeric estimate: not available until the applicable cost can be measured", style = MaterialTheme.typography.titleSmall)
                                Text("Pricing method: ${details.optString("pricingMode", "not specified").replace('-', ' ')}", style = MaterialTheme.typography.bodySmall)
                                Text("Execution model: ${details.optString("executionMode", "tool-dependent").replace('-', ' ')}", style = MaterialTheme.typography.bodySmall)
                                Text("Measurement dimensions: ${details.optJSONArray("meteringDimensions")?.let { array -> (0 until array.length()).joinToString(", ") { array.optString(it) } } ?: unit}", style = MaterialTheme.typography.bodySmall)
                                Text("Pricing version: ${details.optString("pricingVersion", "not specified")}", style = MaterialTheme.typography.bodySmall)
                                Text(details.optString("classificationReason", "Generated from catalogue metadata; actual costs have not necessarily been measured."), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                if (details.optBoolean("premiumRequired")) Text("Catalogued premium flag: enabled", style = MaterialTheme.typography.labelSmall)
                                val aiProfile = details.optString("optionalAiAssistProfile", "")
                                if (aiProfile.isNotBlank() && aiProfile != "null") Text("Optional AI-assistance profile: $aiProfile. This is separate from the underlying operation.", style = MaterialTheme.typography.bodySmall)
                                Text("This is a provisional reference profile, not a guaranteed charge or a record of tokens used.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                }
            }
        }
        if (visibleCount < matches.size) TextButton(onClick = { visibleCount = (visibleCount + 36).coerceAtMost(matches.size) }, modifier = Modifier.fillMaxWidth()) { Text("Show more tools (${matches.size - visibleCount} remaining)") }
    }
}

@Composable
fun NativeInformationScreen(pageId: String, catalog: com.chastech.env.data.Catalog, onBack: () -> Unit, onOpenWallet: () -> Unit, onOpenHistory: () -> Unit) {
    val context = LocalContext.current
    val title = when (pageId) {
        "about" -> "About enV"
        "help" -> "Help center"
        "token-guide" -> "Token guide"
        "token-dashboard" -> "Token dashboard"
        "wallet" -> "Wallet"
        "pricing" -> "Pricing"
        "contact" -> "Contact"
        "report-bugs" -> "Report bugs"
        "suggest-tool" -> "Suggest a tool"
        "account" -> "Account"
        "history" -> "History"
        "privacy" -> "Privacy"
        "terms" -> "Terms of Use"
        "disclaimer" -> "Disclaimer"
        "responsible-use" -> "Responsible Use"
        else -> "About enV"
    }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 40.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Column(Modifier.fillMaxWidth().widthIn(max = 768.dp).align(Alignment.CenterHorizontally), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (pageId == "wallet") {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    IconButton(onClick = onBack, modifier = Modifier.semantics { contentDescription = "Back" }) {
                        EnVIcon("ArrowLeft", tint = MaterialTheme.colorScheme.onSurface)
                    }
                    Text("Wallet", modifier = Modifier.weight(1f), style = MaterialTheme.typography.headlineMedium.copy(fontSize = 28.sp), fontWeight = FontWeight.Normal)
                    IconButton(onClick = { Toast.makeText(context, "You're all caught up.", Toast.LENGTH_SHORT).show() }, modifier = Modifier.semantics { contentDescription = "Notifications" }) {
                        EnVIcon("Bell", Modifier.size(22.dp), tint = MaterialTheme.colorScheme.onSurface)
                    }
                    IconButton(onClick = { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://envtools.store/account"))) }, modifier = Modifier.semantics { contentDescription = "Profile and account" }) {
                        androidx.compose.foundation.layout.Box(
                            Modifier.size(34.dp).background(MaterialTheme.colorScheme.surfaceVariant, CircleShape).border(BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant), CircleShape),
                            contentAlignment = Alignment.Center,
                        ) {
                            EnVIcon("UserRound", Modifier.size(20.dp), tint = MaterialTheme.colorScheme.onSurface)
                        }
                    }
                }
            } else {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    IconButton(onClick = onBack, modifier = Modifier.semantics { contentDescription = "Back" }) {
                        EnVIcon("ArrowLeft", tint = MaterialTheme.colorScheme.onSurface)
                    }
                    Text(title, style = MaterialTheme.typography.headlineMedium.copy(fontSize = 30.sp), fontWeight = FontWeight.Normal)
                }
            }

            when (pageId) {
                "about" -> AboutInformation()
                "help" -> InformationSection("enV Help Center", listOf("Browse the tool catalog or use Search tools to find an action by name or task.", "Open a tool to see its required inputs, permissions, and available outputs. Some tools work entirely on-device; AI and hosted processors require a configured connection.", "For account, access, or product questions, use Contact from More options."))
                "token-guide" -> NativeTokenGuide(catalog)
                "token-dashboard" -> NativeTokenDashboard(onOpenWallet)
                "pricing" -> PricingInformation(onOpenWallet)
                "contact" -> ContactInformation()
                "report-bugs" -> NativeFeedbackRequestPage(isBugReport = true)
                "suggest-tool" -> NativeFeedbackRequestPage(isBugReport = false)
                "account" -> Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    InformationSection("Welcome back to enV", listOf("Sign in or create an account from the enV sign-in page."))
                    Button(onClick = { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://envtools.store/account"))) }, modifier = Modifier.fillMaxWidth()) { Text("Continue to sign in") }
                }
                "wallet" -> NativeWalletDashboard(onOpenHistory)
                "history" -> NativeWalletHistory()
                "privacy" -> Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    PrivacyInformation()
                    NativeAdsPrivacyDisclosure()
                    NativeAdsPrivacyOptionsButton()
                }
                "terms" -> TermsInformation()
                "disclaimer" -> DisclaimerInformation()
                "responsible-use" -> ResponsibleUseInformation()
                else -> AboutInformation()
            }
            Spacer(Modifier.height(8.dp))
        }
    }
}

@Composable
private fun NativeTokenDashboard(onOpenWallet: () -> Unit) {
    val context = LocalContext.current
    var dashboard by remember { mutableStateOf<OfflineWalletNativeApi.WalletDashboard?>(null) }
    var loading by remember { mutableStateOf(true) }
    var refresh by remember { mutableStateOf(0) }

    LaunchedEffect(refresh) {
        loading = true
        try {
            dashboard = OfflineWalletNativeApi.fetchWalletDashboard(context)
        } catch (_: Exception) {
            dashboard = null
        } finally {
            loading = false
        }
    }

    val usage = dashboard?.tokenUsage
    val moneyLabel: (Double) -> String = { amount -> "Est. value $" + (amount * 0.01).formatWalletTokens() }
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(
                "Welcome to your token dashboard",
                modifier = Modifier.weight(1f),
                style = MaterialTheme.typography.headlineSmall,
                color = MaterialTheme.colorScheme.onSurface,
            )
            TextButton(onClick = onOpenWallet) {
                EnVIcon("Wallet", Modifier.size(16.dp), tint = MaterialTheme.colorScheme.primary)
                Spacer(Modifier.size(4.dp))
                Text("Open wallet")
            }
        }
        Text(
            "Review your available enV tokens, recent usage, and the exact tool and time recorded for each event.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )

        if (loading) {
            Text("Loading token usage…", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }

        Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(20.dp),
                colors = CardDefaults.cardColors(containerColor = Color.Transparent),
                border = BorderStroke(1.dp, Color(0xFF16B58A).copy(alpha = 0.55f)),
            ) {
                Column(
                    Modifier.fillMaxWidth().background(
                        Brush.linearGradient(listOf(Color(0xFF063E37), Color(0xFF06304A), Color(0xFF0B1E36))),
                        RoundedCornerShape(20.dp),
                    ).padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                            Text("Total token", style = MaterialTheme.typography.titleSmall, color = Color.White.copy(alpha = 0.82f))
                            androidx.compose.material3.Text(
                                walletTokenUnitDisplay((dashboard?.availableTokens ?: 0.0).formatWalletTokens() + " enV"),
                                style = MaterialTheme.typography.headlineMedium,
                                color = Color.White,
                            )
                            Text("enV estimated reference value ≈ $0.010", style = MaterialTheme.typography.bodySmall, color = Color.White.copy(alpha = 0.78f))
                        }
                        EnVIcon("Coins", Modifier.size(34.dp), tint = Color(0xFF52FFD0))
                    }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Column(Modifier.weight(1f)) {
                            Text("Reserved", style = MaterialTheme.typography.labelSmall, color = Color.White.copy(alpha = 0.72f))
                            androidx.compose.material3.Text(walletTokenUnitDisplay((dashboard?.reservedTokens ?: 0.0).formatWalletTokens() + " enV"), style = MaterialTheme.typography.titleSmall, color = Color.White)
                        }
                        Column(Modifier.weight(1f)) {
                            Text("Total used ever", style = MaterialTheme.typography.labelSmall, color = Color.White.copy(alpha = 0.72f))
                            androidx.compose.material3.Text(walletTokenUnitDisplay((dashboard?.lifetimeConsumedTokens ?: 0.0).formatWalletTokens() + " enV"), style = MaterialTheme.typography.titleSmall, color = Color.White)
                        }
                    }
                }
            }

            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                NativeWalletMetric("Today's token spent", usage?.todaySpentTokens?.formatWalletTokens()?.plus(" enV") ?: "0.000 enV", "Since local midnight", Modifier.weight(1f), "Clock3")
                NativeWalletMetric("Last week token spent", usage?.last7DaysSpentTokens?.formatWalletTokens()?.plus(" enV") ?: "0.000 enV", "Rolling 7 days", Modifier.weight(1f), "CalendarDays")
                NativeWalletMetric("Last month token spent", usage?.last30DaysSpentTokens?.formatWalletTokens()?.plus(" enV") ?: "0.000 enV", "Rolling 30 days", Modifier.weight(1f), "ChartNoAxesCombined")
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                NativeWalletMetric("Total deposited", (dashboard?.lifetimePurchasedTokens ?: 0.0).formatWalletTokens() + " enV", moneyLabel(dashboard?.lifetimePurchasedTokens ?: 0.0), Modifier.weight(1f), "ReceiptText")
                NativeWalletMetric("Token deductions", usage?.charges?.size?.toString() ?: "0", "Confirmed spending records", Modifier.weight(1f), "ArrowUpRight")
            }

            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(18.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
            ) {
                Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Daily token usage", style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.onSurface)
                    Text("Confirmed enV deductions · last 7 local days", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    val daily = usage?.weeklyUsage.orEmpty()
                    val displayDaily = if (daily.isEmpty()) {
                        (0..6).map { offset ->
                            val date = java.util.Calendar.getInstance().apply {
                                add(java.util.Calendar.DAY_OF_YEAR, offset - 6)
                            }.time
                            java.text.SimpleDateFormat("MM-dd", java.util.Locale.getDefault()).format(date) to 0.0
                        }
                    } else {
                        daily.map { it.day.takeLast(5) to it.tokensSpent }
                    }
                    val maxSpent = displayDaily.maxOfOrNull { it.second }?.coerceAtLeast(0.001) ?: 0.001
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(5.dp), verticalAlignment = Alignment.Bottom) {
                        displayDaily.forEach { (dayLabel, tokensSpent) ->
                            Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text(tokensSpent.formatWalletTokens(), style = MaterialTheme.typography.labelSmall, fontSize = 8.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
                                Box(
                                    Modifier.fillMaxWidth().height(64.dp).background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(7.dp)),
                                    contentAlignment = Alignment.BottomCenter,
                                ) {
                                    Box(
                                        Modifier.fillMaxWidth(0.65f).height(if (tokensSpent > 0) (tokensSpent / maxSpent * 58).coerceAtLeast(5.0).dp else 2.dp)
                                            .background(MaterialTheme.colorScheme.primary, RoundedCornerShape(5.dp)),
                                    )
                                }
                                Text(dayLabel, style = MaterialTheme.typography.labelSmall, fontSize = 8.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                }
            }

            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(18.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
            ) {
                Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Confirmed token deductions", style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.onSurface)
                    Text("Tool name, amount spent and recorded date/time", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    val charges = usage?.charges.orEmpty()
                    if (charges.isEmpty()) {
                        Text("No confirmed token deductions recorded yet.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    } else charges.forEachIndexed { index, row ->
                        if (index > 0) androidx.compose.material3.HorizontalDivider()
                        Column(Modifier.fillMaxWidth().padding(vertical = 5.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                            Text(row.toolName.ifBlank { row.toolId }, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurface)
                            androidx.compose.material3.Text(walletTokenUnitDisplay(row.tokensSpent.formatWalletTokens() + " enV spent"), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary)
                            Text(row.createdAt, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            if (row.description.isNotBlank()) Text(row.description, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            if (row.billingKey.isNotBlank()) Text("Meter: " + row.billingKey, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }

            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(18.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
            ) {
                Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Recorded tool activity", style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.onSurface)
                    Text("Metering details are separate from confirmed deductions.", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    val events = usage?.activity.orEmpty()
                    if (events.isEmpty()) {
                        Text("No tool activity records yet.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    } else events.forEachIndexed { index, row ->
                        if (index > 0) androidx.compose.material3.HorizontalDivider()
                        Column(Modifier.fillMaxWidth().padding(vertical = 5.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                            Text(row.toolId.replace(Regex("[._-]+"), " "), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurface)
                            Text("Recorded status: " + row.status.replace('_', ' '), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            androidx.compose.material3.Text(walletTokenUnitDisplay(row.billedTokens.formatWalletTokens() + " enV charged in metering record"), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            Text(row.createdAt, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            val metricText = row.metrics.entries.take(4).joinToString(" · ") { (key, value) -> "$key: ${value.formatWalletTokens()}" }
                            if (metricText.isNotBlank()) Text(metricText, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }

            TextButton(onClick = { refresh += 1 }) { Text("Refresh token usage") }
            Text(
                "Spending totals include confirmed wallet settlements only. Metering events are shown separately and may record zero billed tokens.",
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
    }
}

@Composable
private fun NativeWalletDashboard(onOpenHistory: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var paired by remember { mutableStateOf(OfflineWalletNativeApi.isPaired(context)) }
    var dashboard by remember { mutableStateOf<OfflineWalletNativeApi.WalletDashboard?>(null) }
    var code by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var refresh by remember { mutableStateOf(0) }
    var message by remember { mutableStateOf("") }
    var errorState by remember { mutableStateOf(false) }
    var showPairing by remember { mutableStateOf(false) }
    var showBalance by remember { mutableStateOf(true) }
    var showVideoDetails by remember { mutableStateOf(false) }

    fun shareLink(link: String, chooserTitle: String) {
        val send = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_TEXT, link)
        }
        context.startActivity(Intent.createChooser(send, chooserTitle))
    }

    fun copyLink(link: String) {
        val clipboard = context.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager
        clipboard.setPrimaryClip(android.content.ClipData.newPlainText("enV wallet link", link))
        Toast.makeText(context, "Link copied", Toast.LENGTH_SHORT).show()
    }

    LaunchedEffect(refresh, paired) {
        if (!paired) { dashboard = null; return@LaunchedEffect }
        loading = true
        try {
            dashboard = OfflineWalletNativeApi.fetchWalletDashboard(context)
            message = ""
            errorState = false
        } catch (error: Exception) {
            dashboard = null
            message = error.message ?: "The shared wallet could not be loaded."
            errorState = true
        } finally { loading = false }
    }

    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("Manage your balance, tokens, rewards and more.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        NativeWalletHero(
            availableTokens = dashboard?.availableTokens,
            subtitle = "enV tokens · available to use",
            showBalance = showBalance,
            onToggleVisibility = { showBalance = !showBalance },
            onAddFunds = { Toast.makeText(context, "In-app token purchases are not available in this release. No payment was taken.", Toast.LENGTH_LONG).show() },
        )

        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            NativeWalletMetric("Total deposited", dashboard?.lifetimePurchasedTokens?.formatWalletTokens()?.plus(" enV") ?: "0.000 enV", dashboard?.lifetimePurchasedTokens?.formatWalletReferenceValue() ?: "Est. value $0.000", Modifier.weight(1f), "ReceiptText")
            NativeWalletMetric("Total remaining", dashboard?.availableTokens?.formatWalletTokens()?.plus(" enV") ?: "0.000 enV", dashboard?.availableTokens?.formatWalletReferenceValue() ?: "Est. value $0.000", Modifier.weight(1f), "Wallet")
            NativeWalletMetric("Total used", dashboard?.lifetimeConsumedTokens?.formatWalletTokens()?.plus(" enV") ?: "0.000 enV", dashboard?.lifetimeConsumedTokens?.formatWalletReferenceValue() ?: "Est. value $0.000", Modifier.weight(1f), "ChartNoAxesCombined")
        }

        val videoLink = dashboard?.let { "https://envtools.store/signup?ref=${it.referralCode}&source=video&sig=${it.videoSignature}" }
        Card(
            modifier = Modifier.fillMaxWidth().background(Brush.linearGradient(listOf(Color(0xFF063E37), Color(0xFF06304A), Color(0xFF0B1E36))), RoundedCornerShape(15.dp)),
            shape = RoundedCornerShape(17.dp),
            colors = CardDefaults.cardColors(containerColor = Color.Transparent),
            border = BorderStroke(1.dp, Color(0xFF16B58A).copy(alpha = 0.55f)),
        ) {
            Column(Modifier.fillMaxWidth().padding(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                    Box(Modifier.size(29.dp).background(Color.White.copy(alpha = 0.12f), RoundedCornerShape(9.dp)), contentAlignment = Alignment.Center) {
                        EnVIcon("Video", Modifier.size(15.dp), tint = Color.White)
                    }
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text("Tag enV on your videos", style = MaterialTheme.typography.titleSmall, color = Color.White)
                        Text("Earn tokens based on conversion.", style = MaterialTheme.typography.bodySmall, color = Color.White.copy(alpha = 0.78f))
                    }
                    NativeWalletSparkline(Modifier.size(width = 46.dp, height = 23.dp), Color(0xFF52FFD0))
                }
                Row(Modifier.fillMaxWidth().background(Color.Black.copy(alpha = 0.14f), RoundedCornerShape(10.dp)).padding(horizontal = 6.dp, vertical = 0.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                    EnVIcon("Link2", Modifier.size(15.dp), tint = Color.White.copy(alpha = 0.9f))
                    Text(videoLink ?: "Your signed tag link", modifier = Modifier.weight(1f), style = MaterialTheme.typography.bodySmall, color = Color.White.copy(alpha = 0.86f), maxLines = 1)
                    IconButton(onClick = { videoLink?.let(::copyLink) }, enabled = videoLink != null, modifier = Modifier.size(28.dp).semantics { contentDescription = "Copy video tag link" }) {
                        EnVIcon("Copy", Modifier.size(16.dp), tint = Color.White)
                    }
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedButton(onClick = { videoLink?.let(::copyLink) }, enabled = videoLink != null, modifier = Modifier.weight(1f), colors = androidx.compose.material3.ButtonDefaults.outlinedButtonColors(contentColor = Color.White), border = BorderStroke(1.dp, Color.White.copy(alpha = 0.35f))) {
                        EnVIcon("Link2", Modifier.size(15.dp), tint = Color.White)
                        Spacer(Modifier.size(4.dp))
                        Text("Copy link", maxLines = 1)
                    }
                    Button(onClick = { videoLink?.let { shareLink(it, "Share video link") } }, enabled = videoLink != null, modifier = Modifier.weight(1f), colors = androidx.compose.material3.ButtonDefaults.buttonColors(containerColor = Color(0xFF3DF1C2), contentColor = Color(0xFF052A2A))) {
                        EnVIcon("Share2", Modifier.size(15.dp), tint = Color(0xFF052A2A))
                        Spacer(Modifier.size(4.dp))
                        Text("Share link", maxLines = 1)
                    }
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("${dashboard?.videoConversions ?: 0} verified conversions", style = MaterialTheme.typography.labelSmall, color = Color.White.copy(alpha = 0.75f), modifier = Modifier.weight(1f))
                    TextButton(onClick = { showVideoDetails = !showVideoDetails }, colors = androidx.compose.material3.ButtonDefaults.textButtonColors(contentColor = Color.White), contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 5.dp, vertical = 1.dp)) { Text(if (showVideoDetails) "Hide details" else "View details", style = MaterialTheme.typography.labelSmall) }
                }
                if (showVideoDetails) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        NativeWalletMetric("Video sign-ups", dashboard?.videoSignups?.toString() ?: "0", "Tracked", Modifier.weight(1f), "Video")
                        NativeWalletMetric("Conversions", dashboard?.videoConversions?.toString() ?: "0", "Verified", Modifier.weight(1f), "ChartNoAxesCombined")
                    }
                }
            }
        }

        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            NativeWalletMetric("Bonuses", dashboard?.bonusTokens?.formatWalletTokens()?.plus(" enV") ?: "0.000 enV", dashboard?.bonusTokens?.formatWalletReferenceValue() ?: "Est. value $0.000", Modifier.weight(1f), "PartyPopper")
            NativeWalletMetric("Referral tokens", dashboard?.referralTokens?.formatWalletTokens()?.plus(" enV") ?: "0.000 enV", dashboard?.referralTokens?.formatWalletReferenceValue() ?: "Est. value $0.000", Modifier.weight(1f), "Users")
            NativeWalletMetric("Affiliate program", dashboard?.affiliateTokens?.formatWalletTokens()?.plus(" enV") ?: "0.000 enV", dashboard?.affiliateTokens?.formatWalletReferenceValue() ?: "Est. value $0.000", Modifier.weight(1f), "Link2")
        }

        val referralLink = dashboard?.let { "https://envtools.store/signup?ref=${it.referralCode}" }
        Card(
            modifier = Modifier.fillMaxWidth().background(Brush.linearGradient(listOf(Color(0xFF171854), Color(0xFF24206B), Color(0xFF48206C))), RoundedCornerShape(15.dp)),
            shape = RoundedCornerShape(17.dp),
            colors = CardDefaults.cardColors(containerColor = Color.Transparent),
            border = BorderStroke(1.dp, Color(0xFF8B5CF6).copy(alpha = 0.45f)),
        ) {
            Column(Modifier.fillMaxWidth().padding(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                    Box(Modifier.size(29.dp).background(Color.White.copy(alpha = 0.12f), RoundedCornerShape(9.dp)), contentAlignment = Alignment.Center) {
                        EnVIcon("Users", Modifier.size(15.dp), tint = Color.White)
                    }
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text("Refer a friend", style = MaterialTheme.typography.titleSmall, color = Color.White)
                        Text("Share your referral link and you both get rewarded with enV tokens!", style = MaterialTheme.typography.bodySmall, color = Color.White.copy(alpha = 0.80f))
                    }
                    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        EnVIcon("PartyPopper", Modifier.size(19.dp), tint = Color.White)
                        Text("Both get rewarded!", style = MaterialTheme.typography.labelSmall, color = Color.White.copy(alpha = 0.78f))
                    }
                }
                Row(Modifier.fillMaxWidth().background(Color.Black.copy(alpha = 0.14f), RoundedCornerShape(10.dp)).padding(horizontal = 6.dp, vertical = 0.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                    EnVIcon("Link2", Modifier.size(15.dp), tint = Color.White.copy(alpha = 0.9f))
                    Text(referralLink ?: "Your referral link", modifier = Modifier.weight(1f), style = MaterialTheme.typography.bodySmall, color = Color.White.copy(alpha = 0.86f), maxLines = 1)
                    IconButton(onClick = { referralLink?.let(::copyLink) }, enabled = referralLink != null, modifier = Modifier.size(28.dp).semantics { contentDescription = "Copy referral link" }) {
                        EnVIcon("Copy", Modifier.size(16.dp), tint = Color.White)
                    }
                }
                Button(onClick = { referralLink?.let { shareLink(it, "Share referral link") } }, enabled = referralLink != null, modifier = Modifier.fillMaxWidth(), colors = androidx.compose.material3.ButtonDefaults.buttonColors(containerColor = Color(0xFF3DF1C2), contentColor = Color(0xFF052A2A)), contentPadding = androidx.compose.foundation.layout.PaddingValues(vertical = 5.dp)) {
                    EnVIcon("Share2", Modifier.size(15.dp), tint = Color(0xFF052A2A))
                    Spacer(Modifier.size(5.dp))
                    Text("Share now", style = MaterialTheme.typography.labelLarge)
                }
            }
        }

        Card(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(20.dp),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        ) {
            Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Recent transactions", style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.onSurface)
                    Spacer(Modifier.weight(1f))
                    TextButton(onClick = { refresh += 1 }) { Text("Refresh") }
                }
                val rows = dashboard?.activity.orEmpty().take(5)
                if (rows.isEmpty()) {
                    Text("No transactions yet. Your deposits, usage and rewards will appear here.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                } else {
                    rows.forEachIndexed { index, row ->
                        Row(Modifier.fillMaxWidth().padding(vertical = 5.dp), verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            Box(Modifier.size(30.dp).background(MaterialTheme.colorScheme.surfaceVariant, CircleShape), contentAlignment = Alignment.Center) {
                                EnVIcon(walletActivityGlyph(row.type, row.deltaAvailableSubunits, row.consumedSubunits), Modifier.size(16.dp), tint = MaterialTheme.colorScheme.onSurface)
                            }
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(row.description.ifBlank { walletActivityLabel(row.type, row.consumedSubunits) }, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurface)
                                Text(walletActivityLabel(row.type, row.consumedSubunits), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                Text(row.createdAt, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                }
                TextButton(onClick = onOpenHistory, modifier = Modifier.fillMaxWidth()) { Text("View full transaction history") }
            }
        }

        TextButton(onClick = {
            if (dashboard != null) {
                paired = false
                code = ""
                dashboard = null
                message = ""
            } else {
                showPairing = !showPairing
            }
        }, modifier = Modifier.fillMaxWidth()) {
            Text(if (dashboard != null) "Disconnect this device" else if (showPairing) "Hide account connection" else "Connect account")
        }
        if (showPairing && dashboard == null) {
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(18.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
            ) {
                Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(9.dp)) {
                    Text("Link your enV account", style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onSurface)
                    OutlinedButton(onClick = {
                        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://envtools.store/pair-native?platform=android")))
                    }, modifier = Modifier.fillMaxWidth()) { Text("Create pairing code") }
                    OutlinedTextField(value = code, onValueChange = { code = it.trim().take(80) }, modifier = Modifier.fillMaxWidth(), label = { Text("One-time pairing code") }, singleLine = true, enabled = !busy)
                    Button(onClick = {
                        scope.launch {
                            busy = true
                            try {
                                val result = OfflineWalletNativeApi.pair(context, code)
                                if (!result.ok) throw IllegalStateException(result.message)
                                code = ""
                                paired = true
                                showPairing = false
                                refresh += 1
                                message = "This device is connected."
                                errorState = false
                            } catch (_: Exception) {
                                message = "The device could not be connected. Check the pairing code and try again."
                                errorState = true
                            } finally { busy = false }
                        }
                    }, enabled = !busy && code.isNotBlank(), modifier = Modifier.fillMaxWidth()) {
                        Text(if (busy) "Connecting…" else "Connect device")
                    }
                }
            }
        }
        if (loading) Text("Loading wallet…", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        if (message.isNotBlank() && (showPairing || dashboard != null)) Text(message, style = MaterialTheme.typography.bodyMedium, color = if (errorState) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun NativeWalletHero(
    availableTokens: Double?,
    subtitle: String,
    showBalance: Boolean,
    onToggleVisibility: () -> Unit,
    onAddFunds: () -> Unit,
) {
    val shape = RoundedCornerShape(22.dp)
    Box(
        Modifier.fillMaxWidth()
            .background(Brush.linearGradient(listOf(Color(0xFF1747AF), Color(0xFF07384D), Color(0xFF00A77D))), shape)
            .border(BorderStroke(1.dp, Color(0xFF3DEBC2).copy(alpha = 0.35f)), shape)
            .padding(20.dp),
    ) {
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Box(Modifier.size(54.dp).background(Color.White.copy(alpha = 0.12f), CircleShape), contentAlignment = Alignment.Center) {
                    EnVIcon("Wallet", Modifier.size(30.dp), tint = Color.White)
                }
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text("Total balance", style = MaterialTheme.typography.titleSmall, color = Color(0xFFE3FFF6))
                        IconButton(onClick = onToggleVisibility, modifier = Modifier.size(28.dp).semantics { contentDescription = if (showBalance) "Hide balance" else "Show balance" }) {
                            Text(if (showBalance) "◉" else "⊘", color = Color.White, style = MaterialTheme.typography.labelMedium)
                        }
                    }
                    Text(
                        if (!showBalance) "••••••" else availableTokens?.formatWalletCurrency() ?: "$0.000",
                        style = MaterialTheme.typography.headlineLarge,
                        fontWeight = FontWeight.Normal,
                        color = Color.White,
                        maxLines = 1,
                    )
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text("🪙", style = MaterialTheme.typography.bodySmall, color = Color(0xFFBFFFE9))
                        androidx.compose.material3.Text(
                            walletTokenUnitDisplay(if (!showBalance) "•••• enV" else "≈ " + (availableTokens?.formatWalletTokens() ?: "0.000") + " enV"),
                            style = MaterialTheme.typography.bodySmall,
                            color = Color(0xFFBFFFE9),
                            maxLines = 1,
                        )
                    }
                    Text("Estimated token value " + (availableTokens?.let { (it * 0.01).formatWalletTokens() } ?: "0.000"), style = MaterialTheme.typography.labelSmall, color = Color.White.copy(alpha = 0.72f))
                }
            }
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.End) {
                NativeWalletSparkline(Modifier.size(width = 92.dp, height = 48.dp), Color(0xFF52FFD0))
                Button(onClick = onAddFunds, contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 12.dp, vertical = 9.dp)) {
                    Text("Add funds", style = MaterialTheme.typography.labelMedium, maxLines = 1)
                }
            }
        }
    }
}
@Composable
private fun NativeWalletSparkline(modifier: Modifier = Modifier, tint: Color) {
    Canvas(modifier.padding(end = 2.dp, top = 2.dp)) {
        val tipX = size.width * 0.95f
        val tipY = size.height * 0.06f
        val path = Path().apply {
            moveTo(size.width * 0.02f, size.height * 0.87f)
            cubicTo(size.width * 0.14f, size.height * 0.78f, size.width * 0.17f, size.height * 0.52f, size.width * 0.28f, size.height * 0.63f)
            cubicTo(size.width * 0.38f, size.height * 0.79f, size.width * 0.44f, size.height * 0.40f, size.width * 0.55f, size.height * 0.46f)
            cubicTo(size.width * 0.68f, size.height * 0.58f, size.width * 0.72f, size.height * 0.18f, size.width * 0.82f, size.height * 0.25f)
            lineTo(tipX, tipY)
            moveTo(tipX - size.width * 0.16f, tipY - size.height * 0.18f)
            lineTo(tipX, tipY)
            lineTo(tipX - size.width * 0.16f, tipY + size.height * 0.18f)
        }
        drawPath(path, tint, style = Stroke(width = 2.2.dp.toPx(), cap = StrokeCap.Round, join = androidx.compose.ui.graphics.StrokeJoin.Round))
    }
}

@Composable
private fun NativeWalletMetric(
    title: String,
    value: String,
    subtitle: String,
    modifier: Modifier = Modifier,
    iconName: String = "Wallet",
) {
    Card(
        modifier = modifier.defaultMinSize(minHeight = 54.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        shape = RoundedCornerShape(12.dp),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 5.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Box(
                Modifier.size(20.dp).background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(7.dp)),
                contentAlignment = Alignment.Center,
            ) {
                EnVIcon(iconName, Modifier.size(14.dp), tint = MaterialTheme.colorScheme.onSurface)
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                Text(title, style = MaterialTheme.typography.labelSmall, fontSize = 9.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2)
                androidx.compose.material3.Text(walletTokenUnitDisplay(value), style = MaterialTheme.typography.labelMedium, fontSize = 10.sp, fontWeight = FontWeight.Normal, color = MaterialTheme.colorScheme.onSurface, maxLines = 1, softWrap = false)
                Text(subtitle, style = MaterialTheme.typography.labelSmall, fontSize = 8.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, softWrap = false)
            }
        }
    }
}

@Composable
private fun NativeWalletHistory() {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var items by remember { mutableStateOf<List<OfflineWalletNativeApi.ActivityItem>>(emptyList()) }
    var nextCursor by remember { mutableStateOf<String?>(null) }
    var hasMore by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    val paired = OfflineWalletNativeApi.isPaired(context)

    fun loadPage(cursor: String?, replace: Boolean) {
        if (loading) return
        scope.launch {
            loading = true
            error = ""
            try {
                val page = OfflineWalletNativeApi.fetchWalletHistoryPage(context, cursor, 50)
                items = if (replace) page.items else (items + page.items).distinctBy { it.id }
                nextCursor = page.nextCursor
                hasMore = page.hasMore
            } catch (failure: Exception) {
                error = failure.message ?: "Transaction history could not be loaded."
            } finally {
                loading = false
            }
        }
    }

    LaunchedEffect(paired) {
        if (paired) loadPage(null, true)
    }

    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text("Payments, wallet credits, rewards, reservations and token usage recorded for your account.",
            style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        if (!paired) {
            Card(Modifier.fillMaxWidth(), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Connect your enV wallet", style = MaterialTheme.typography.titleMedium)
                    Text("Sign in to your enV web Wallet and pair this device to load private transaction history.",
                        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Button(onClick = {
                        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://envtools.store/wallet")))
                    }, modifier = Modifier.fillMaxWidth()) { Text("Open enV Wallet") }
                }
            }
        } else {
            if (error.isNotBlank()) {
                Text(error, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
                TextButton(onClick = { loadPage(null, true) }, enabled = !loading) { Text("Try again") }
            }
            if (loading && items.isEmpty()) {
                Text("Loading transactions…", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            } else if (items.isEmpty() && error.isBlank()) {
                Text("No wallet transactions have been recorded for this account yet.",
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            items.forEachIndexed { index, row ->
                Card(Modifier.fillMaxWidth(), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)) {
                    Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Box(Modifier.size(32.dp).background(MaterialTheme.colorScheme.surfaceVariant, CircleShape), contentAlignment = Alignment.Center) {
                                EnVIcon(walletActivityGlyph(row.type, row.deltaAvailableSubunits, row.consumedSubunits),
                                    Modifier.size(16.dp), tint = MaterialTheme.colorScheme.onSurface)
                            }
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                val heading = if (row.type == "purchase attempt") {
                                    "Payment " + row.status.replace('_', ' ')
                                } else walletActivityLabel(row.type, row.consumedSubunits)
                                Text(heading.replaceFirstChar { it.uppercase() }, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurface)
                                Text(row.description, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            if (row.paymentAmountMinor != null && !row.currency.isNullOrBlank()) {
                                val currency = runCatching { java.util.Currency.getInstance(row.currency) }.getOrNull()
                                if (currency != null) {
                                    val digits = currency.defaultFractionDigits.coerceAtLeast(0)
                                    val value = row.paymentAmountMinor.toDouble() / Math.pow(10.0, digits.toDouble())
                                    Text(java.text.NumberFormat.getCurrencyInstance().apply { this.currency = currency }.format(value),
                                        style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurface)
                                }
                            }
                        }
                        Text(row.createdAt, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        if (row.provider != null) Text(row.provider, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        if (row.type == "purchase attempt") Text("Status: " + row.status.replace('_', ' '),
                            style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
            if (hasMore) {
                Button(onClick = { nextCursor?.let { loadPage(it, false) } }, enabled = !loading && nextCursor != null,
                    modifier = Modifier.fillMaxWidth()) {
                    Text(if (loading) "Loading transactions…" else "Load older transactions")
                }
            }
            if (!loading && items.isNotEmpty()) {
                TextButton(onClick = { loadPage(null, true) }, modifier = Modifier.fillMaxWidth()) { Text("Refresh history") }
            }
        }
    }
}

private fun walletTokenUnitDisplay(label: String) = buildAnnotatedString {
    val unitIndex = label.lastIndexOf(" enV")
    if (unitIndex < 0) {
        append(label)
    } else {
        append(label.substring(0, unitIndex))
        withStyle(SpanStyle(fontSize = 0.62.em)) { append(" enV") }
        val trailingText = label.substring(unitIndex + 4).trim()
        if (trailingText.isNotEmpty()) {
            append(" ")
            append(trailingText)
        }
    }
}

private fun Double.formatWalletTokens(): String =
    java.text.NumberFormat.getNumberInstance().apply {
        minimumFractionDigits = 3
        maximumFractionDigits = 3
    }.format(this)

private fun Double.formatWalletCurrency(): String =
    "$" + java.text.NumberFormat.getNumberInstance().apply {
        minimumFractionDigits = 3
        maximumFractionDigits = 3
    }.format(this * 0.01)

private fun Double.formatWalletReferenceValue(): String = "Estimated token value " + (this * 0.01).formatWalletTokens()

private fun walletActivityLabel(type: String, consumedSubunits: Double): String {
    val normalized = type.lowercase()
    return when {
        normalized.contains("referral") -> "Referral reward"
        normalized.contains("affiliate") || normalized.contains("video") -> "Affiliate reward"
        normalized.contains("bonus") || normalized.contains("reward") || normalized.contains("grant") -> "Bonus reward"
        normalized == "reservation" -> "Tokens reserved"
        normalized == "release" -> "Reservation released"
        consumedSubunits > 0 || normalized.contains("consum") -> "Tool usage"
        listOf("purchase", "deposit", "top_up", "funding").any { normalized.contains(it) } -> "Wallet funded"
        normalized.contains("refund") -> "Refund"
        else -> type.replace("_", " ").replaceFirstChar { it.uppercase() }
    }
}

private fun walletActivityGlyph(type: String, deltaAvailableSubunits: Double, consumedSubunits: Double): String {
    val normalized = type.lowercase()
    return when {
        normalized.contains("referral") || normalized.contains("affiliate") || normalized.contains("bonus") || normalized.contains("reward") || normalized.contains("grant") -> "PartyPopper"
        normalized == "reservation" -> "Wallet"
        normalized == "release" || normalized.contains("refund") -> "Wallet"
        listOf("purchase", "deposit", "top_up", "funding").any { normalized.contains(it) } -> "ReceiptText"
        consumedSubunits > 0 || normalized.contains("consum") -> "ChartNoAxesCombined"
        deltaAvailableSubunits >= 0 -> "ReceiptText"
        else -> "ChartNoAxesCombined"
    }
}

@Composable
private fun OfflineWalletPairingPanel() {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val journal = remember { OfflineWalletJournal(context) }
    var code by remember { mutableStateOf("") }
    var enabled by remember { mutableStateOf(false) }
    var availabilityCode by remember { mutableStateOf("") }
    var showFinalizeConfirmation by remember { mutableStateOf(false) }
    var availabilityMessage by remember { mutableStateOf("Checking offline-wallet availability…") }
    var paired by remember { mutableStateOf(OfflineWalletNativeApi.isPaired(context)) }
    var busy by remember { mutableStateOf(false) }
    var feedback by remember { mutableStateOf("") }
    var activeAllowanceId by remember { mutableStateOf(runCatching { journal.activeAllowanceId() }.getOrNull()) }

    LaunchedEffect(Unit) {
        val state = OfflineWalletNativeApi.checkAvailability()
        enabled = state.ok
        availabilityCode = state.code.orEmpty()
        availabilityMessage = state.message
        paired = OfflineWalletNativeApi.isPaired(context)
        activeAllowanceId = runCatching { journal.activeAllowanceId() }.getOrNull()
    }

    Card(Modifier.fillMaxWidth(), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("Offline token wallet", style = MaterialTheme.typography.titleMedium)
            Text(availabilityMessage, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (!enabled) {
                Text("An offline allowance is unavailable right now. Local tools can still be used where supported without an allowance.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            } else {
                Text(if (paired) "This device has a secure paired session." else "To connect: open enV web → Wallet → Offline token allowance → Generate one-time code.", style = MaterialTheme.typography.bodySmall)
                OutlinedTextField(value = code, onValueChange = { code = it.trim().take(80) }, enabled = !busy && !paired,
                    label = { Text("One-time pairing code") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Button(onClick = { scope.launch {
                    busy = true; feedback = ""
                    try { val result = OfflineWalletNativeApi.pair(context, code); paired = true; code = ""; feedback = result.message }
                    catch (failure: Throwable) { feedback = failure.message ?: "Pairing could not be completed." }
                    finally { busy = false }
                } }, enabled = enabled && !busy && !paired && code.isNotBlank(), modifier = Modifier.fillMaxWidth()) {
                    Text(if (busy) "Connecting…" else "Pair this Android device")
                }
                if (paired) {
                    Text("Paired. The native signing key stays in Android Keystore. Losing the app's data can make unsynchronized usage unrecoverable.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Button(onClick = { scope.launch {
                        busy = true; feedback = ""
                        try { val result = OfflineWalletNativeApi.reserveAllowance(context, journal); activeAllowanceId = journal.activeAllowanceId(); feedback = result.message }
                        catch (failure: Throwable) { feedback = failure.message ?: "The allowance was not reserved." }
                        finally { busy = false }
                    } }, enabled = !busy && activeAllowanceId == null, modifier = Modifier.fillMaxWidth()) { Text(if (busy) "Reserving…" else "Reserve 5 tokens for this device") }
                    activeAllowanceId?.let { allowanceId ->
                        Text("An offline allowance is active on this device.", style = MaterialTheme.typography.bodySmall)
                        Button(onClick = { scope.launch {
                            busy = true; feedback = ""
                            try { val result = OfflineWalletNativeApi.synchronize(context, journal, allowanceId); feedback = result.message; activeAllowanceId = journal.activeAllowanceId() }
                            catch (failure: Throwable) { feedback = failure.message ?: "Synchronization failed; local records were preserved." }
                            finally { busy = false }
                        } }, enabled = !busy && journal.pendingTransactionCount(allowanceId) > 0, modifier = Modifier.fillMaxWidth()) { Text(if (busy) "Synchronizing…" else "Synchronize pending calculator records") }
                        if (availabilityCode == "LOCAL_TEST_ONLY") {
                            OutlinedButton(onClick = { showFinalizeConfirmation = true }, enabled = !busy, modifier = Modifier.fillMaxWidth()) { Text("Close allowance") }
                        }
                    }
                }
            }
            if (showFinalizeConfirmation) {
                AlertDialog(onDismissRequest = { showFinalizeConfirmation = false },
                    title = { Text("Close allowance?") },
                    text = { Text("This closes the active allowance, sends a final checkpoint, and settles the recorded usage according to the wallet ledger.") },
                    confirmButton = { TextButton(onClick = {
                        showFinalizeConfirmation = false
                        val allowanceId = activeAllowanceId ?: return@TextButton
                        scope.launch {
                            busy = true; feedback = ""
                            try { val result = OfflineWalletNativeApi.synchronize(context, journal, allowanceId, finalize = true); feedback = result.message; activeAllowanceId = journal.activeAllowanceId() }
                            catch (failure: Throwable) { feedback = failure.message ?: "Finalization failed; reserved funds remain protected." }
                            finally { busy = false }
                        }
                    }) { Text("Finalize test allowance") } },
                    dismissButton = { TextButton(onClick = { showFinalizeConfirmation = false }) { Text("Cancel") } })
            }
            if (feedback.isNotBlank()) Text(feedback, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun AboutInformation() {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(24.dp)) {
        Surface(
            modifier = Modifier.widthIn(max = 520.dp).fillMaxWidth().align(Alignment.CenterHorizontally),
            color = Color.White,
            shape = RoundedCornerShape(16.dp),
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        ) {
            ChasTechnologiesLogo(Modifier.fillMaxWidth().aspectRatio(3.2f))
        }
        InformationSection("All the tools and workspaces in one place.", listOf(
            "enV is a marketplace of workspaces and online tools for any kind of work — technical, creative, business, everyday, and more. From development and design to audio, video, files, and data, it brings thousands of focused tools together in one simple, searchable place—available on web, Android, and iOS—with many tools processing your work directly on your device.",
            "The Web, Android and iOS products expose the capabilities supported on each platform. The native apps run their implemented native workflows; Web-only tools open as separate pages in the system browser. Each tool explains its purpose and, where relevant, whether it needs a network connection, an enV service or an external provider.",
        ), titleSize = 20.sp)
        CompanyContactCard()
        SocialLinksSection("enV")
        SocialLinksSection("chAs Technologies LLC")
    }
}

@Composable
private fun CompanyContactCard() {
    val context = LocalContext.current
    Card(modifier = Modifier.fillMaxWidth(), colors = CardDefaults.cardColors(containerColor = informationSurface2()), shape = RoundedCornerShape(12.dp), border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)) {
        Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("Company", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Normal, color = MaterialTheme.colorScheme.onSurface)
            Text("chAs Technologies LLC", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            EmailAction("envtoolkit@gmail.com", context, "Product inquiries:")
            EmailAction("chastechnologiesllc@gmail.com", context, "Company inquiries:")
        }
    }
}

@Composable
private fun ContactInformation() {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        InformationSection("Contact the right team", listOf("Contact enV product support for help using enV's workspaces and online tools, bug reports, accessibility feedback, or suggestions. For business proposals, partnerships, and company matters, contact chAs Technologies LLC."))
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            if (maxWidth >= 640.dp) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                    ContactCard("enV product support", "For help using the toolkit, product feedback, accessibility concerns, bug reports, or ideas for improving enV.", showProductSupport = true, modifier = Modifier.weight(1f))
                    ContactCard("chAs Technologies LLC", "For business proposals, partnerships, media inquiries, and other company-related correspondence.", showCompanyAddress = true, modifier = Modifier.weight(1f))
                }
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    ContactCard("enV product support", "Questions, feedback, accessibility concerns, or help using the toolkit.", showProductSupport = true)
                    ContactCard("Company inquiries", "Business, partnership, and company-related correspondence for chAs Technologies LLC.", showCompanyAddress = true)
                }
            }
        }
        SocialLinksSection("enV")
        SocialLinksSection("chAs Technologies LLC")
        Text("Please do not include passwords, payment-card details, or other highly sensitive information in ordinary email.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

private data class NativeSocialProfile(
    val platform: String,
    val url: String?,
    val iconRes: Int,
)

@Composable
private fun SocialLinksSection(brand: String) {
    val context = LocalContext.current
    val isEnv = brand == "enV"
    val owner = if (isEnv) "enV" else "chAs Technologies LLC"
    val description = if (isEnv) {
        "Follow the enV channels for product updates, new tools, tips, and announcements."
    } else {
        "Connect with the team behind enV for company updates, partnerships, and news."
    }
    val profiles = if (isEnv) listOf(
        NativeSocialProfile("X", "https://x.com/envtoolz", R.drawable.social_x),
        NativeSocialProfile("Instagram", "https://www.instagram.com/envtools.store?dlrf=MWRreno0dTM1d3BhNw==", R.drawable.social_instagram),
        NativeSocialProfile("TikTok", "https://www.tiktok.com/@envtools.store?_r=1&_t=ZS-9Ai1xRqMZjp", R.drawable.social_tiktok),
        NativeSocialProfile("YouTube", "https://www.youtube.com/@envtoolz", R.drawable.social_youtube),
        NativeSocialProfile("Facebook", null, R.drawable.social_facebook),
    ) else listOf(
        NativeSocialProfile("Facebook", "https://www.facebook.com/share/1GfoVk8MZK/", R.drawable.social_facebook),
        NativeSocialProfile("TikTok", "https://www.tiktok.com/@chastechnologiesllc", R.drawable.social_tiktok),
        NativeSocialProfile("X", "https://x.com/chAstechllc", R.drawable.social_x),
        NativeSocialProfile("WhatsApp", "https://whatsapp.com/channel/0029Vb8F1WH0QeacnxL5sN2L", R.drawable.social_whatsapp),
        NativeSocialProfile("Instagram", "https://www.instagram.com/chastechnologiesllc?rpxt=MTJ0a2lwM2oyNzRobw==", R.drawable.social_instagram),
        NativeSocialProfile("LinkedIn", "https://www.linkedin.com/in/chas-technologies-llc?utm_source=share_via&utm_content=profile&utm_medium=member_android", R.drawable.social_linkedin),
        NativeSocialProfile("Snapchat", "https://www.snapchat.com/add/chastechllc?share_id=4ULXY20944Q&locale=en-US", R.drawable.social_snapchat),
        NativeSocialProfile("YouTube", "https://www.youtube.com/@chAsTechnologiesLLC", R.drawable.social_youtube),
    )
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(
            if (isEnv) "Follow enV" else "Follow chAs Technologies LLC",
            style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.Normal,
            color = MaterialTheme.colorScheme.onSurface,
        )
        Text(description, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(0.dp),
        ) {
            profiles.forEach { profile ->
                androidx.compose.foundation.layout.Box(
                    modifier = Modifier
                        .weight(1f)
                        .height(40.dp)
                        .clickable(enabled = profile.url != null) {
                            profile.url?.let { url ->
                                runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
                            }
                        }
                        .semantics {
                            contentDescription = if (profile.url != null) {
                                "Follow $owner on ${profile.platform}"
                            } else {
                                "The Facebook profile for $owner has not been linked yet"
                            }
                        },
                    contentAlignment = Alignment.Center,
                ) {
                    androidx.compose.foundation.Image(
                        painter = androidx.compose.ui.res.painterResource(profile.iconRes),
                        contentDescription = null,
                        modifier = Modifier.size(20.dp),
                        colorFilter = androidx.compose.ui.graphics.ColorFilter.tint(MaterialTheme.colorScheme.onSurface),
                    )
                }
            }
        }
    }
}

@Composable
private fun ContactCard(title: String, description: String, showProductSupport: Boolean = false, showCompanyAddress: Boolean = false, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    Card(
        modifier = modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(containerColor = informationSurface2()),
        shape = RoundedCornerShape(12.dp),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
    ) {
        Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Normal, color = MaterialTheme.colorScheme.onSurface)
            Text(description, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (showProductSupport) EmailAction("envtoolkit@gmail.com", context)
            if (showCompanyAddress) EmailAction("chastechnologiesllc@gmail.com", context)
        }
    }
}

@Composable
private fun EmailAction(address: String, context: android.content.Context, label: String? = null) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        if (label != null) Text(label, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        TextButton(onClick = {
            val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:$address"))
            if (intent.resolveActivity(context.packageManager) != null) context.startActivity(intent)
            else Toast.makeText(context, "No email app is available. Copy this address: $address", Toast.LENGTH_LONG).show()
        }) { Text(address, textDecoration = TextDecoration.Underline) }
    }
}

@Composable
private fun PricingInformation(onOpenWallet: () -> Unit) {
    val surface2 = informationSurface2()
    val context = LocalContext.current
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Card(
            colors = CardDefaults.cardColors(containerColor = surface2),
            shape = RoundedCornerShape(16.dp),
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        ) {
            Column(Modifier.fillMaxWidth().padding(18.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    EnVIcon("ShieldCheck", tint = MaterialTheme.colorScheme.primary)
                    Text("No advertising", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Normal)
                }
                Text("enV uses token accounting to explain usage across local tools, cloud processing, media, and AI workflows. Metered work should show its applicable rate, usage estimate, and limits before you start.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        Card(
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
            shape = RoundedCornerShape(16.dp),
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        ) {
            Column(Modifier.fillMaxWidth().padding(18.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Token conversion reference", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Normal)
                Text("100 tokens ≈ $1.00 USD", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Normal, color = MaterialTheme.colorScheme.onSurface)
                Text("Wallet accounting uses integer milli-tokens, allowing fractional-token amounts without floating-point rounding errors.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text("Any payment must show the applicable currency, total, terms, and provider details before confirmation.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text("Prices are listed in USD for reference. Before any purchase, the final currency and total will be shown.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        InformationSection("How usage is measured", listOf(
            "Local utilities: operation-specific rules for calculations, text tools, and conversions.",
            "Cloud and media tools: usage factors include file size, pages, duration, resolution, processing resources, and provider cost.",
            "AI Agent workflows: budgets account for model usage, underlying tool calls, and bounded retries.",
            "Premium capabilities: access rules are explained before selection, and metered work is reflected in usage records.",
        ))
        InformationSection("Offline usage and recovery", listOf(
            "Offline allowances require a supported device session. Local tools can continue to work where they support on-device processing.",
            "Eligible operations should be recorded locally and reconciled with the shared wallet after reconnecting.",
            "Keep unsynchronized records until the server confirms receipt. If local records are lost, report them through the wallet recovery flow instead of assuming the allowance was unused.",
        ))
        InformationSection("One wallet, clear records", listOf(
            "The wallet organizes balances, reservations, and activity into an auditable ledger across supported enV experiences.",
            "Token expiry, refunds, and purchase terms should be stated clearly before a purchase and applied consistently with local law and platform rules.",
            "Supported payment methods, currencies, taxes, and minimum top-ups should be displayed before payment confirmation.",
        ))
        Card(
            colors = CardDefaults.cardColors(containerColor = surface2),
            shape = RoundedCornerShape(12.dp),
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        ) {
            Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("Before a metered operation", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Normal)
                Text("Review the applicable rate, usage estimate, maximum budget, and provider details before starting metered work. Usage may vary with input size, duration, output, retries, and provider fees.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        Button(onClick = onOpenWallet, modifier = Modifier.fillMaxWidth()) { Text("Open Wallet") }
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text("Questions about enV pricing can be sent to", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            EmailAction("envtoolkit@gmail.com", LocalContext.current)
        }
    }
}

@Composable
private fun PrivacyInformation() {
    InformationSection("", listOf("chAs Technologies LLC, a company registered in Delaware, USA, develops and operates enV. This notice describes the information handled by the enV Web, Android, and iOS experiences and how feature-specific processing works."))
    InformationSection("Age requirement", listOf("enV is for people aged 13 or older and is not intended for children under 13. If you are under the age of majority where you live, any parent or guardian permission required by your local law still applies. Contact us if you believe a child under 13 has provided personal information through enV."))
    InformationSection("A local-first toolkit—with some connected features", listOf(
        "Many tools run directly on your device. When a tool needs a server, an AI model, or a media processor, information needed for that operation is sent to the enV service or the processor configured for that feature. Tool screens should be treated as the guide to whether a task is local or connected.",
        "Do not submit passwords, payment-card details, confidential business material, or sensitive personal information to a connected tool unless you have reviewed the relevant provider and are comfortable with its handling.",
    ))
    InformationSection("Information stored on your device", listOf(
        "Depending on the platform and features you use, enV stores preferences such as theme, saved tools, recently opened tools, and per-tool usage counts for personal shortcuts on your device. The Web version uses browser storage for these preferences. The Web Contact Exchange tool also stores the contact-card fields and selected sharing fields you enter in that browser. This information remains until you clear the relevant browser or app data.",
        "Native Contact Exchange does not upload a profile to an enV account. When you deliberately activate Exchange, the fields shown in that feature are sent to nearby participating devices. Saving a received contact to your address book requires your separate action and the platform’s Contacts permission.",
    ))
    InformationSection("Connected tools and service providers", bullets = listOf(
        "Documents and media: some tools upload the files you select to an enV processing endpoint or to a media processor configured for the deployment. The document endpoint uses a temporary working directory and removes it after the request finishes. Other processor or infrastructure retention depends on that service’s configuration and policies.",
        "AI features: when enabled, the task input needed to produce a response is sent through the enV server to the AI provider configured for that deployment. The code supports Groq, OpenRouter, and Google Gemini; the provider used can vary by task and server configuration. AI results may be cached briefly when caching is enabled. Provider handling and retention are governed in part by the provider’s terms and privacy practices.",
        "Sign-in: an account is not required for ordinary toolkit use. If sign-in is enabled for a deployment and you choose to use it, the identity provider and configured database process account and session information such as your email and profile details. Authentication uses session cookies.",
        "Operational infrastructure: hosting, network, and service providers may process connection and diagnostic data needed to deliver, secure, and troubleshoot the service.",
    ), afterBullets = listOf("Provider availability, settings, and retention can change by deployment. enV does not promise that an external provider will retain or delete submitted content on a particular schedule. Review the provider information shown for the feature before sending information you consider sensitive."))
    InformationSection("Cookies, sessions, and account requests", listOf(
        "Browser-local preferences use local storage. If an optional sign-in or AI feature is used, the service may set essential session cookies—for example, to maintain sign-in or apply abuse-prevention limits. These are not the same as a marketing-cookie profile.",
        "If you have used a sign-in-enabled deployment and want to ask about, correct, or delete account information, email envtoolkit@gmail.com. Information stored only on your device can generally be removed by clearing that browser’s site data or the app’s local data.",
    ))
    InformationSection("Payments and tokens", listOf("Token accounting uses a ledger for balances, reservations, and recorded usage. Before a payment is confirmed, checkout should present the price, provider, applicable taxes, refund terms, and purchase verification details. enV does not collect payment-card details directly through the toolkit."))
    InformationSection("Changes and contact", listOf(
        "We may revise this notice when product features, providers, or data practices change. The published version should be checked before using connected features.",
        "For privacy questions or requests, contact envtoolkit@gmail.com. Company correspondence may also be sent to chastechnologiesllc@gmail.com.",
    ))
}

@Composable
private fun TermsInformation() {
    InformationSection("", listOf("These Terms apply when you use enV on the Web, Android, or iOS. enV is developed and operated by chAs Technologies LLC. By using the service, you agree to use it lawfully and in accordance with these Terms and the Responsible Use policy."))
    InformationSection("Eligibility", listOf("You must be at least 13 years old to use enV. If you are under the age of majority where you live, use enV only with any parent or guardian permission required by local law and follow any applicable local restrictions."))
    InformationSection("Governing Law and Venue", listOf("These Terms are governed by the laws of the State of Delaware, United States, without regard to conflict-of-law principles. Subject to non-waivable consumer rights and mandatory laws that apply where you live, disputes arising from or relating to these Terms will be brought in the state or federal courts located in Delaware, and the parties consent to those courts’ jurisdiction and venue. Nothing in this section limits a right or remedy that cannot lawfully be waived."))
    InformationSection("Using enV", listOf(
        "enV is a cross-platform tools ecosystem spanning professional workspaces, software development and design, business and commerce, creative and media production, productivity and communication, documents and data workflows, and focused everyday tools. The native apps run their supported native workflows; Web-only tools open separately in the system browser. You are responsible for the information you submit, the permissions you grant, and how you use any output. Do not use enV in a way that violates law, another person’s rights, or a third-party service’s terms.",
        "Some features work on your device; others may require a network connection or send the information needed for the task to enV’s configured service providers. Availability and capabilities may differ by platform and deployment.",
    ))
    InformationSection("Accounts and contact exchange", listOf("An account is not required for ordinary toolkit use. Where sign-in is enabled, you are responsible for protecting access to your account and for activity under it. Contact Exchange is optional: when you activate it, selected contact fields are shared with nearby participants. You are responsible for choosing what to share and for having permission to share it."))
    InformationSection("Your content and tool results", listOf(
        "You must have the necessary rights and permissions for any text, files, images, contact details, or other material you submit. Outputs may be incomplete, inaccurate, unsuitable for your purpose, or similar to outputs received by other users. Review and independently verify results before using, publishing, or acting on them.",
        "Do not rely on enV as a substitute for qualified legal, medical, financial, tax, safety, or other professional advice. See the Disclaimer for more detail.",
    ))
    InformationSection("Availability and changes", listOf("We may update, suspend, or discontinue a tool or feature to maintain, improve, or protect enV. We do not guarantee that the service will be uninterrupted, error-free, compatible with every device, or available in every location. Third-party features are also subject to the availability and terms of their providers."))
    InformationSection("Tokens and pricing", listOf("The Pricing page explains the reference conversion and factors that may affect token usage. Any purchase offer must show the actual price, currency, taxes, payment method, refund terms, and expiry rules before confirmation."))
    InformationSection("Disclaimer and limits", listOf("To the extent permitted by applicable law, enV is provided “as is” and “as available,” without warranties that cannot be disclaimed under that law. To the extent permitted by applicable law, chAs Technologies LLC is not responsible for indirect or consequential losses arising from use of the service. Nothing in these Terms excludes a right or liability that cannot lawfully be excluded."))
    InformationSection("Questions", listOf("For questions about these Terms, contact envtoolkit@gmail.com or chastechnologiesllc@gmail.com."))
}

@Composable
private fun DisclaimerInformation() {
    InformationSection("", listOf("enV is a general-purpose toolkit developed by chAs Technologies LLC. It is provided for convenience and informational use; it is not a substitute for professional judgment or advice."))
    InformationSection("Verify every result", listOf("Calculations, conversions, generated text, extracted data, and other results can be incomplete, inaccurate, outdated, or affected by the information you provide. Check inputs, assumptions, units, and outputs against reliable sources before relying on them or sharing them with others."))
    InformationSection("Not professional advice", listOf("enV does not provide legal, medical, mental-health, financial, investment, tax, accounting, engineering, or safety-critical advice. Do not use a tool result as the sole basis for a decision that could affect someone’s health, rights, finances, safety, or legal obligations. Consult a qualified professional when appropriate."))
    InformationSection("AI and third-party services", listOf("AI-generated content may be wrong, biased, incomplete, or unsuitable. It may not be unique and may require human review. Connected features may depend on third-party providers, whose outputs, availability, and policies are outside enV’s control. Review the Privacy and Terms pages before sending sensitive information to a connected feature."))
    InformationSection("No guarantee", listOf("enV and its results are provided without a guarantee of fitness for a particular purpose or error-free operation, except for rights that cannot be limited under applicable law. You are responsible for deciding whether a tool and its result are appropriate for your situation."))
}

@Composable
private fun ResponsibleUseInformation() {
    InformationSection("", listOf(
        "Use enV lawfully, respectfully, and with appropriate human judgment. These rules apply to every platform and to content created, transformed, analyzed, or shared through the service.",
        "enV is for people aged 13 or older. If you are under the age of majority where you live, follow any local parent or guardian permission requirements that apply to you.",
    ))
    InformationSection("Do not use enV to", bullets = listOf(
        "break the law, facilitate fraud, or infringe another person’s copyright, privacy, or other rights;",
        "harass, threaten, exploit, impersonate, deceive, or target people without their consent;",
        "create or distribute malware, credentials-stealing material, spam, or instructions intended to cause harm;",
        "share someone else’s contact details or personal information without a lawful basis and appropriate permission;",
        "bypass security, access systems or data without authorization, or disrupt enV or third-party services; or",
        "treat a generated or calculated result as verified professional advice or as the sole basis for a high-stakes decision.",
    ))
    InformationSection("Your responsibilities", listOf(
        "Only submit material you are allowed to use. Review connected-tool notices before sending text or files to a server or AI provider. In Contact Exchange, activate sharing only when you intend to exchange information and enable only fields you are comfortable sending to nearby participants.",
        "Keep a human in control: review outputs, verify important facts, and use qualified professionals for legal, medical, financial, tax, and safety-critical matters.",
    ))
    InformationSection("Reporting a concern", listOf("If you believe enV is being used unlawfully or encounter a safety or privacy issue, contact envtoolkit@gmail.com. Company-related correspondence may be sent to chastechnologiesllc@gmail.com."))
}

@Composable
private fun InformationCardSection(title: String, paragraphs: List<String>) {
    Card(modifier = Modifier.fillMaxWidth(), colors = CardDefaults.cardColors(containerColor = Color.Transparent), shape = RoundedCornerShape(12.dp), border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)) {
        Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Normal, color = MaterialTheme.colorScheme.onSurface)
            paragraphs.forEachIndexed { index, paragraph ->
                val labelEnd = paragraph.indexOf(':')
                if (index < 2 && labelEnd > 0) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
                        Text(paragraph.substring(0, labelEnd + 1), style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Normal, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text(paragraph.substring(labelEnd + 1), modifier = Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                } else {
                    Text(paragraph, style = if (index == 2) MaterialTheme.typography.bodySmall else MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
}

@Composable
private fun InformationSection(title: String, paragraphs: List<String> = emptyList(), bullets: List<String> = emptyList(), afterBullets: List<String> = emptyList(), titleSize: TextUnit = 18.sp) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (title.isNotBlank()) Text(title, style = MaterialTheme.typography.titleMedium, fontSize = titleSize, fontWeight = FontWeight.Normal, color = MaterialTheme.colorScheme.onSurface)
        paragraphs.forEach { InformationParagraph(it) }
        bullets.forEach { item ->
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Top) {
                Surface(Modifier.padding(top = 9.dp).size(5.dp), color = MaterialTheme.colorScheme.onSurfaceVariant, shape = CircleShape) {}
                val labelEnd = item.indexOf(':')
                if (labelEnd > 0) {
                    Text(item.substring(0, labelEnd + 1), style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Normal, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(item.substring(labelEnd + 1), modifier = Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                } else {
                    Text(item, modifier = Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
        afterBullets.forEach { InformationParagraph(it) }
    }
}

@Composable
private fun InformationParagraph(text: String) {
    val context = LocalContext.current
    val emails = Regex("[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}")
    val color = MaterialTheme.colorScheme.primary
    val annotated = buildAnnotatedString {
        var cursor = 0
        for (match in emails.findAll(text)) {
            append(text.substring(cursor, match.range.first))
            pushStringAnnotation(tag = "mailto", annotation = match.value)
            withStyle(SpanStyle(color = color, textDecoration = TextDecoration.Underline)) { append(match.value) }
            pop()
            cursor = match.range.last + 1
        }
        append(text.substring(cursor))
    }
    ClickableText(
        text = annotated,
        style = MaterialTheme.typography.bodyLarge.copy(color = MaterialTheme.colorScheme.onSurfaceVariant, letterSpacing = 0.02.em),
        onClick = { offset ->
            annotated.getStringAnnotations("mailto", offset, offset).firstOrNull()?.let { annotation ->
                val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:${annotation.item}"))
                if (intent.resolveActivity(context.packageManager) != null) context.startActivity(intent)
                else Toast.makeText(context, "No email app is available. Copy this address: ${annotation.item}", Toast.LENGTH_LONG).show()
            }
        },
    )
}

@Composable
private fun informationSurface2(): Color {
    return if (MaterialTheme.colorScheme.background.luminance() > 0.5f) Color(0xFFEFECE6) else Color(0xFF1E2327)
}
