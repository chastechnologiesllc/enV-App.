package com.chastech.env.data

/**
 * Reviewed native-facing descriptions for AI micro-tools.
 * These describe the drafting task without claiming local/offline processing or access terms.
 */
internal object AiMicroToolCopy {
    private val descriptions = linkedMapOf(
        "ad-copy-generator" to "Create concise ad variations for a product, audience, and campaign goal.",
        "ai-meeting-agenda-generator" to "Turn a meeting goal and topics into a focused agenda.",
        "alt-text-generator" to "Draft concise image descriptions from details you provide.",
        "bio-generator" to "Shape a role, background, and selected details into a short profile bio.",
        "blog-outline-generator" to "Organize a topic and target audience into a structured article outline.",
        "call-to-action-generator" to "Draft action-oriented CTA options for a product, page, or post.",
        "caption-generator" to "Prepare social caption options around a topic, audience, and key details.",
        "content-brief-generator" to "Turn a topic, audience, and objective into a reusable content brief.",
        "email-generator" to "Create a concise email draft from a purpose and key points.",
        "expand-helper" to "Develop short notes into a more complete, organized draft.",
        "faq-generator" to "Turn a topic and supplied points into clear FAQ questions and answers.",
        "feature-benefit-generator" to "Reframe product features as customer-focused benefits.",
        "idea-generator" to "Explore structured ideas from a topic, audience, or creative goal.",
        "meeting-action-items" to "Turn rough meeting notes into an organized action list.",
        "meta-description-generator" to "Draft a concise search description from a page summary.",
        "product-description-generator" to "Create product copy from a name, features, and audience details.",
        "product-title-generator" to "Generate title variations from a product name and its key benefit.",
        "prompt-generator" to "Translate a task and context into a structured model prompt.",
        "prompt-improver" to "Revise a prompt to make its task and constraints clearer.",
        "pros-cons-generator" to "Lay out balanced considerations for a decision or choice.",
        "resume-bullet-generator" to "Turn a responsibility and result into an achievement-focused résumé bullet.",
        "rewrite-helper" to "Prepare a tone-labelled review draft from supplied text.",
        "shorten-helper" to "Condense supplied text while retaining its key points.",
        "social-hook-generator" to "Draft opening lines that introduce a social post's main idea.",
        "tiktok-caption-helper" to "Create short caption options for a TikTok topic and audience.",
        "title-generator" to "Create headline options around a topic and intended audience.",
        "youtube-description-helper" to "Draft a video-description outline from a topic and key points.",
        "youtube-title-helper" to "Draft reviewable title options for a video topic.",
    )

    val toolIds: Set<String>
        get() = descriptions.keys

    fun descriptionFor(id: String): String? = descriptions[id]
}
