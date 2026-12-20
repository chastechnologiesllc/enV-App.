package com.chastech.env.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AiMicroToolCopyTest {
    private fun tool(id: String, description: String, keywords: List<String> = emptyList()) = ToolRecord(
        id = id,
        name = id.replace('-', ' '),
        slug = id,
        description = description,
        category = "ai",
        keywords = keywords,
        tags = keywords,
        icon = "Sparkles",
        popularity = 50,
        featured = false,
        clientSide = true,
        requiresBackend = false,
        requiresAuth = false,
        status = "active",
        related = emptyList(),
        engine = EngineInfo(type = "ai", id = id),
    )

    @Test
    fun coversAllTwentyEightToolsWithoutProcessingOrAccessPromises() {
        assertEquals(28, AiMicroToolCopy.toolIds.size)
        AiMicroToolCopy.toolIds.forEach { id ->
            val description = AiMicroToolCopy.descriptionFor(id)
            assertNotNull("Missing reviewed native description for $id", description)
            val lower = description!!.lowercase()
            assertFalse("$id claims offline processing", lower.contains("offline"))
            assertFalse("$id claims local-only processing", lower.contains("local"))
            assertFalse("$id claims free access", lower.contains("free"))
            assertFalse("$id claims an API is not used", lower.contains("no api") || lower.contains("without an api"))
        }
    }

    @Test
    fun nativeSearchIgnoresOutdatedLocalAndOfflineCatalogueWording() {
        val tools = listOf(
            tool("rewrite-helper", "Rewrite supplied text into a chosen tone using local templates.", listOf("rewrite", "tone")),
            tool("shorten-helper", "Create a concise version of supplied text without an AI API.", listOf("shorten", "concise")),
            tool("youtube-title-helper", "Title options from a topic. Local templates, optional AI.", listOf("youtube", "title")),
        )
        val index = NativeCatalogSearchIndex(tools)
        val outdated = index.search("local templates offline without an API", 10).map { it.id }
        assertFalse(outdated.contains("rewrite-helper"))
        assertFalse(outdated.contains("shorten-helper"))
        assertFalse(outdated.contains("youtube-title-helper"))

        val taskMatch = index.search("rewrite supplied text tone", 10).map { it.id }
        assertTrue(taskMatch.contains("rewrite-helper"))
    }
}
