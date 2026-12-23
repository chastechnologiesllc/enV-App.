package com.chastech.env.data

/**
 * Reviewed Android-facing descriptions for the AI micro-tool catalogue.
 * These describe the task each tool helps with without promising processing location,
 * availability, or whether a provider API is used.
 */
internal object AiMicroToolCopy {
    private val descriptions = linkedMapOf(
        "ad-copy-generator" to "Draft ad copy from a product, audience, and campaign brief.",
        "ai-meeting-agenda-generator" to "Organize a meeting topic into a clear agenda with discussion points.",
        "alt-text-generator" to "Draft concise alternative text for an image using the context you provide.",
        "bio-generator" to "Create a short professional bio from the background and tone you provide.",
        "blog-outline-generator" to "Turn a blog topic into a structured outline with sections and key points.",
        "call-to-action-generator" to "Write call-to-action options for a goal, audience, and tone.",
        "caption-generator" to "Draft social captions from a topic, audience, and preferred style.",
        "content-brief-generator" to "Build a content brief with an audience, goals, key points, and format.",
        "email-generator" to "Draft an email from your purpose, recipient, and preferred tone.",
        "expand-helper" to "Develop supplied text into a fuller version while keeping its main idea.",
        "faq-generator" to "Create frequently asked questions and draft answers from a topic or source text.",
        "feature-benefit-generator" to "Turn product features into clear customer-facing benefits.",
        "idea-generator" to "Generate ideas from a topic, audience, or creative brief.",
        "meeting-action-items" to "Extract proposed action items and owners from meeting notes you provide.",
        "meta-description-generator" to "Draft search-result meta descriptions for a page or topic.",
        "product-description-generator" to "Write a product description from its features, audience, and tone.",
        "product-title-generator" to "Suggest product titles from a product summary and target audience.",
        "prompt-generator" to "Create a structured prompt from the task and details you provide.",
        "prompt-improver" to "Refine a supplied prompt for clarity, context, and useful instructions.",
        "pros-cons-generator" to "Organize supplied options into a balanced list of pros and cons.",
        "resume-bullet-generator" to "Turn a work accomplishment into a concise résumé bullet.",
        "rewrite-helper" to "Rewrite supplied text in a selected tone while retaining its intended meaning.",
        "shorten-helper" to "Condense supplied text while preserving its main points.",
        "social-hook-generator" to "Draft opening hooks for social content from a topic and audience.",
        "tiktok-caption-helper" to "Create TikTok caption options from a video topic and preferred style.",
        "title-generator" to "Suggest titles for content from a topic, audience, and tone.",
        "youtube-description-helper" to "Draft a YouTube description from a video topic and key details.",
        "youtube-title-helper" to "Suggest YouTube titles from a video topic and audience."
    )

    val toolIds: List<String> = descriptions.keys.toList()

    fun descriptionFor(toolId: String): String? = descriptions[toolId]
}
