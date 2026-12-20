package com.chastech.env

import com.chastech.env.data.EngineInfo
import com.chastech.env.data.ToolRecord
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class NativeAiToolDescriptionTest {
    @Test
    fun aiMicroToolCardsDoNotReceiveTheGenericOfflinePrefix() {
        val tool = ToolRecord(
            id = "rewrite-helper",
            name = "Rewrite Helper",
            slug = "rewrite-helper",
            description = "Rewrite supplied text into a chosen tone using local templates.",
            category = "ai",
            keywords = listOf("rewrite", "tone"),
            tags = listOf("rewrite", "tone"),
            icon = "Sparkles",
            popularity = 80,
            featured = false,
            clientSide = true,
            requiresBackend = false,
            requiresAuth = false,
            status = "active",
            related = emptyList(),
            engine = EngineInfo(type = "ai", id = "rewrite"),
        )
        assertEquals("Prepare a tone-labelled review draft from supplied text.", tool.offlineDescription())
        assertFalse(tool.offlineDescription().startsWith("Works offline", ignoreCase = true))
    }
}
