import { CATEGORIES } from "@/data/categories";
import { BUSINESS_STUDIO_ENTRY_ANCHORS } from "@/lib/business-studios-catalog";

import { calculators } from "@/lib/engines/formulas";
import { BAD_VALUE, computeExample } from "@/lib/calc/audit-support.mjs";
import type { CategoryId, ToolMeta } from "@/types/tool";

export type ToolDocumentationSection = {
  id: string;
  heading: string;
  paragraphs: string[];
  bullets?: string[];
  steps?: string[];
};

type CategoryAdvice = {
  prepare: string;
  verify: string;
  responsibleUse?: string;
};

const CATEGORY_ADVICE: Partial<Record<CategoryId, CategoryAdvice>> = {
  calculators: {
    prepare: "Read the unit labels and definitions for every field before entering values. Calculators can use different conventions for percentages, rates, time periods, dimensions, and rounding, even when their names sound similar.",
    verify: "Check that the result uses the expected unit and that the input values reflect the question you are solving. Recheck critical calculations independently before using them in a financial, engineering, academic, or operational decision.",
  },
  converters: {
    prepare: "Identify the source value and source unit first, then select the requested target unit or conversion mode from the controls provided. Do not assume two similarly named units are interchangeable.",
    verify: "Check the target unit, sign, precision, and rounding. For conversions affected by context, such as temperature scales, data encodings, or date representations, verify the interpretation as well as the displayed number.",
  },
  developer: {
    prepare: "Prepare a representative input and identify the format expected by the tool. Keep a copy of the original before formatting, encoding, decoding, comparing, or transforming production data.",
    verify: "Validate the output with the system that will consume it. A syntactically valid result does not automatically prove that a configuration is secure, compatible, or correct for every downstream use.",
    responsibleUse: "Never paste production credentials, private keys, session cookies, or confidential payloads into a tool unless its processing path and your organization's policy explicitly permit it.",
  },
  text: {
    prepare: "Use the exact text you want to process and check whether line breaks, spaces, punctuation, case, or Unicode characters are significant to your task.",
    verify: "Compare the output with the original around whitespace, line order, punctuation, special characters, and any sections that must stay unchanged.",
  },
  image: {
    prepare: "Choose the intended source image and review the controls available for dimensions, quality, format, transparency, and metadata. Keep the original file until you have checked the processed copy.",
    verify: "Preview the output at its intended display size. Check dimensions, image quality, transparency, color appearance, and metadata behavior where those details matter.",
  },
  pdf: {
    prepare: "Select the source document and review any page, ordering, rotation, or output-format controls shown by the tool. Keep an unchanged copy of source documents that must be preserved.",
    verify: "Open the resulting file and inspect page order, page count, orientation, legibility, links, and any content that is important to retain. A successful download alone does not confirm that every page is correct.",
  },
  audio: {
    prepare: "Review the source file or audio input requested by the tool, then check the available controls for format, channels, sample rate, duration, or processing options. Use only settings that the interface actually exposes.",
    verify: "Play or inspect the resulting audio from beginning to end where practical. Check duration, intelligibility, clipping, channel balance, timing, and the output format before publishing or sharing it.",
  },
  video: {
    prepare: "Check the source video or URL type requested by the tool and review all available output and processing options. For remote media, confirm that you have the right to access and process the content and follow the applicable platform terms.",
    verify: "Review the complete output where practical, including playback, duration, audio synchronization, resolution, orientation, and the selected format. Do not assume a job completed correctly just because a file was produced.",
    responsibleUse: "Only process or redistribute media when you have the necessary rights and authorization. Availability can depend on configured services and platform restrictions.",
  },
  qr: {
    prepare: "Confirm the exact text, URL, contact details, or other payload you intend to encode. Review the error-correction, styling, or export controls only when they are provided by the tool.",
    verify: "Scan the generated code using a real device before printing or publishing it. Check the decoded destination and test the final size, contrast, quiet zone, and printed surface where applicable.",
    responsibleUse: "A QR code can make its encoded data easy to share. Do not encode passwords, private credentials, or personal information in a code that may become public.",
  },
  security: {
    prepare: "Use a test value or sample that is appropriate for the operation, and read whether the tool generates, inspects, transforms, or removes data. A security utility's scope is limited to the check or transformation it actually performs.",
    verify: "Review the result and any warnings. A single successful check is not a full security audit, and generated passwords, hashes, or metadata changes should be verified against the requirements of the system where they will be used.",
    responsibleUse: "Use security tools for systems and data you own or are authorized to assess. Do not treat a tool result as a guarantee that a system is secure.",
  },
  business: {
    prepare: "Enter business details carefully and confirm names, dates, quantities, currency, taxes, and other fields that appear in the form. Use the values required for the actual transaction or document.",
    verify: "Check all totals, identifiers, dates, currency units, and generated document content before issuing or relying on it. Estimates and templates are not a substitute for professional review where one is required.",
  },
  creators: {
    prepare: "Identify the source assumptions behind each estimate or creative output. When a result depends on audience size, platform rules, rates, dimensions, or other variable inputs, use current values and record your assumptions.",
    verify: "Treat forecasts and earnings figures as estimates unless the tool explicitly reports measured source data. Compare creative output with the current requirements of the platform where you plan to use it.",
    responsibleUse: "Platform rules, monetization eligibility, and actual results can change. Verify material claims against the relevant platform or rights holder before acting on them.",
  },
  fitness: {
    prepare: "Use accurate measurements and the units requested by the form. Read the tool's stated assumptions and provide context only when the interface explicitly asks for it.",
    verify: "Interpret calculated values as estimates, not a diagnosis or an individualized treatment plan. Measurement methods, age, health context, and other factors can affect what a result means.",
    responsibleUse: "Health and fitness estimates are informational only and do not replace advice from a qualified healthcare professional.",
  },
  mockups: {
    prepare: "Choose the mockup or fictional scenario you intend to demonstrate and use only the editable fields available in the interface.",
    verify: "Inspect names, timestamps, layouts, visible messages, and exported files so the output accurately reflects the intended demonstration.",
    responsibleUse: "Keep mockups clearly identified as demo, sample, or fictional content. Do not present simulated communications, transactions, identities, or interfaces as genuine evidence.",
  },
  testdata: {
    prepare: "Select the data shape and output format required by your test. Confirm which fields are generated and whether the output is intentionally fictional.",
    verify: "Check schema, field types, escaping, row counts, and edge cases before using the output in a test pipeline.",
    responsibleUse: "Use generated test data in test or sandbox environments. Do not mistake fictional records for verified people, addresses, accounts, or events.",
  },
  seo: {
    prepare: "Prepare the page URL, title, description, structured data, or other source values requested by the specific tool. Confirm whether you are inspecting a draft, a supplied input, or a live webpage.",
    verify: "Compare generated markup or previews with the source page and test the deployed result using the relevant search engine or validation tool. A preview cannot guarantee indexing, ranking, rich-result eligibility, or traffic.",
  },
  travel: {
    prepare: "Enter the trip dates, locations, distances, currency, or other values requested by the specific tool. Distinguish user-supplied assumptions from live transport, booking, map, or weather information.",
    verify: "Check the result against current official schedules, local conditions, prices, and travel requirements before booking or departing. Planning estimates can become outdated.",
  },
  food: {
    prepare: "Confirm the original quantity, serving count, measurement system, and ingredient unit before scaling or converting a recipe.",
    verify: "Check ingredient units and practical rounding after scaling. A mathematical conversion does not automatically account for cooking technique, equipment, ingredient substitutions, or food-safety requirements.",
  },
  accessibility: {
    prepare: "Identify the exact page, component, snippet, or user scenario the tool asks you to inspect. Review the stated scope and any limitations before interpreting a result.",
    verify: "Use flagged items as actionable checks, not as proof of full accessibility or inaccessibility. Confirm issues with keyboard navigation, assistive technology, manual review, and relevant standards when appropriate.",
  },
  social: {
    prepare: "Confirm the target platform and intended placement before selecting dimensions, text, or other options. Different placements within the same platform may use different requirements.",
    verify: "Preview the final content in the intended placement and verify current platform limits, cropping, text length, and publishing rules before posting.",
  },
  marketing: {
    prepare: "Define the audience, channel, product facts, offer terms, and required tone before preparing a marketing asset or plan.",
    verify: "Confirm factual claims, dates, prices, eligibility, links, and disclosures. Suggested copy should be reviewed for brand fit, accessibility, and compliance before publication.",
  },
  ecommerce: {
    prepare: "Use the product, pricing, inventory, shipping, or catalogue values requested by the tool and identify whether values are estimates or live source data.",
    verify: "Recheck currency, quantities, margins, tax treatment, shipping assumptions, and product identifiers against the source system before committing a business decision.",
  },
  events: {
    prepare: "Confirm the event date, time zone, venue or meeting link, schedule, and any RSVP or participation details requested by the tool.",
    verify: "Check date and time displays, time-zone conversions, links, attendee instructions, and event details before sharing invitations or publishing the result.",
  },
  datetime: {
    prepare: "Read the requested date format, time zone, locale, and unit before entering values. Distinguish calendar dates from timestamps and elapsed durations.",
    verify: "Check the selected time zone, daylight-saving assumptions where relevant, and whether the result describes a local time, UTC time, or elapsed interval.",
  },
  design: {
    prepare: "Decide which visual property you need to create, measure, or adjust, then check the available controls and value formats. Color values, dimensions, spacing, and CSS units can look similar while representing different things.",
    verify: "Review the rendered result at the intended size and in the context where it will be used. Test responsive layouts, contrast, browser support, and any generated CSS rather than relying only on a text value or preview.",
  },
  files: {
    prepare: "Identify the source file or data format and the exact target format required by the receiving application. Keep a copy of the original before conversion or restructuring.",
    verify: "Inspect the entire output, including encoding, delimiter or schema, missing values, line endings, and special characters. Successful conversion does not guarantee that another application will interpret the file identically.",
  },
  random: {
    prepare: "Clarify the set of possible choices and the purpose of the random result. Use the options supplied by the tool and understand whether the output is intended for entertainment, decision support, or a technical identifier.",
    verify: "Confirm that the output is within the requested choices and that any reroll, seed, weighting, or repeat behavior shown by the interface is understood. Do not use a casual randomizer for security-sensitive or regulated decisions unless its documentation explicitly supports that use.",
  },
  network: {
    prepare: "Confirm the host, address, URL, or network value the tool asks you to inspect. Determine whether the result should describe a local configuration, a publicly observable service, or a calculation from values you supply.",
    verify: "Network conditions, DNS records, geolocation estimates, and service responses can change by time and vantage point. Treat the result as a point-in-time observation and confirm critical findings from an authoritative system.",
  },
  ai: {
    prepare: "Define the task, intended audience, source facts, and constraints before providing a prompt or source text. Supply only the context needed for the result and avoid confidential data unless the page's processing notice authorizes its use.",
    verify: "Review generated content for accuracy, completeness, tone, unintended assumptions, and unsupported claims. Generated text is a draft to evaluate, not evidence that its facts or recommendations have been verified.",
    responsibleUse: "Disclose and review AI-generated material where appropriate. Do not rely on generated output alone for high-impact medical, legal, financial, safety, or eligibility decisions.",
  },
  education: {
    prepare: "Check the grading scale, credit weighting, term structure, and units expected by the form. Academic conventions differ between institutions, courses, and countries, so use the scale that applies to your programme.",
    verify: "Compare the result against the official course or institution rules before submitting it or making an academic decision. An estimate cannot replace an official transcript, grade policy, or decision by the institution.",
  },
  productivity: {
    prepare: "Define the task, duration, deadline, or planning interval you want to manage. Check whether the tool measures elapsed time, counts down to a target, or simply generates a plan or schedule.",
    verify: "Confirm the start time, pause/resume behavior, selected time zone, and any boundary conditions that matter to the task. Treat generated schedules as planning aids and adjust them to real constraints.",
  },
  generators: {
    prepare: "Decide what kind of output you need and gather the required inputs before generating it. Check whether the result is illustrative, fictional, random, or intended to be used as a real identifier or production asset.",
    verify: "Review the complete output for formatting, completeness, uniqueness where required, and compatibility with the system that will receive it. A generated value is not automatically registered, reserved, valid in a third-party system, or factually true.",
  },
  screenshots: {
    prepare: "Choose the source screenshot and the device frame, layout, or presentation style offered by the tool. Use assets you are authorized to share and preserve an unedited copy of the source.",
    verify: "Check cropping, scaling, safe areas, interface text, and device proportions. A presentation mockup is not a captured test of every device, operating system version, or production UI state.",
  },
  interactive: {
    prepare: "Decide what the participant should see and do, and prepare the content, options, and sequence required by the experience. Keep the flow understandable without relying on hidden assumptions.",
    verify: "Run through the full experience as a participant, including keyboard or touch interaction, empty states, incorrect answers, and the end state. Do not claim that a form collects or stores responses unless the implementation explicitly provides that capability.",
  },
  celebrations: {
    prepare: "Confirm the recipient, occasion, names, spelling, date, and tone before generating a greeting or celebration asset. Use only personal details that you have permission to include.",
    verify: "Preview the finished message or page on the device where it will be shared. Check names, dates, links, and visual wrapping so the result remains respectful and readable.",
  },
  relationships: {
    prepare: "Consider the participants, context, and tone that fit the activity or message. Choose language that is respectful and suitable for the people involved.",
    verify: "Read the output as the recipient would see it. Edit any assumptions or wording that may be intrusive, misleading, or inappropriate for the relationship and context.",
    responsibleUse: "Use playful prompts and relationship activities by mutual choice. Do not use generated content to pressure, impersonate, harass, or expose another person.",
  },
  gaming: {
    prepare: "Check the game, ruleset, scoring convention, player count, or bracket format that the tool expects. Similar games and competitions can use different rules.",
    verify: "Review player or team names, seed order, scoring, tie-breaks, and bracket progression against the competition's actual rules before publishing the result.",
  },
  photography: {
    prepare: "Identify the camera, lens, sensor, print size, output dimensions, or exposure value relevant to your task. Units and crop factors must match the equipment and final use.",
    verify: "Check the result against the target camera or print workflow. Calculated dimensions and exposure estimates depend on their assumptions and cannot fully account for lighting, lens behavior, sensor performance, or output conditions.",
  },
  career: {
    prepare: "Prepare accurate role history, dates, skills, qualifications, and the target role or opportunity. Treat personal career facts as source material, not information to invent for a stronger-sounding result.",
    verify: "Check every claim, date, contact detail, qualification, and example before sharing it with an employer or institution. Tailor wording to the actual role and keep all representations truthful.",
  },
  webdesign: {
    prepare: "Identify the target page, viewport, component, and implementation constraints. Check whether the tool produces a visual preview, CSS, markup, or a checklist before deciding how to use its output.",
    verify: "Test the result in the real project at mobile and desktop widths, and review accessibility, browser support, loading behavior, and interactions. A generated snippet should be reviewed before deployment.",
  },
  streaming: {
    prepare: "Confirm the destination platform, stream resolution, frame rate, audio setup, and available upload bandwidth where those values are requested. Platform presets and network conditions may differ.",
    verify: "Test the configuration against the current platform requirements and your actual upload conditions. Treat bitrate and performance estimates as planning guidance until a live test confirms stability.",
  },
  communication: {
    prepare: "Identify the recipient, purpose, channel, and tone before drafting a message, meeting note, or communication asset. Include only the factual context needed for the recipient to understand it.",
    verify: "Check recipient names, dates, time zones, attachments, links, and requested actions before sending. Generated wording should be reviewed for accuracy and tone.",
  },
  personal: {
    prepare: "Decide the personal task or decision the tool should support and enter only the information it requests. Keep assumptions and personal preferences separate from objectively measured values.",
    verify: "Check the result against the circumstances in which you will use it. A planning or decision aid can organize options, but it cannot account for context that the interface does not collect.",
  },
};


export type ToolTaskGuidanceSource =
  | "studio-specific"
  | "operation-specific"
  | "engine-specific"
  | "category-guidance"
  | "catalogue-fallback";

type ToolSpecificGuidance = {
  overview: string;
  example: string;
  validation: string;
  steps?: string[];
  source?: ToolTaskGuidanceSource;
};

const CATEGORY_TASK_GUIDANCE: Partial<Record<CategoryId, ToolSpecificGuidance>> = {
  calculators: {
    overview: "A calculator is most useful when its named calculation matches the decision or check you need to make. Identify the quantity being solved for, the meaning of each input, and the units before interpreting a number.",
    example: "Use a small set of values whose relationship you can verify independently. Change one value at a time to see whether the result moves in the expected direction.",
    validation: "Check domain limits, zero values, units, signs, rounding and any formula note. Estimates should not be treated as official quotes or measurements unless the tool explicitly uses an authoritative source.",
  },
  converters: {
    overview: "A converter is appropriate when the same value needs to be represented in another unit or format. Choose the conversion system and the listed source and destination choices that match the task.",
    example: "Convert a familiar reference value and, where possible, reverse the conversion to check the result. Keep the unit or target format attached to the copied value.",
    validation: "Check whether the conversion is exact, rounded, context-dependent or limited to a listed set of choices. Do not treat a conversion as validation of the source data.",
  },
  developer: {
    overview: "Developer utilities help inspect, validate, format, encode, compare, or generate technical values. Their output should be tested in the programming language, protocol, schema, or runtime where it will be used.",
    example: "Start with a small input containing both a common case and an edge case, inspect the output, and test it in the downstream environment before applying the operation to production data.",
    validation: "Check syntax separately from semantics, compatibility and security. Keep credentials, private keys, authentication cookies and sensitive production payloads out of samples.",
  },
  text: {
    overview: "Text tools support a defined transformation or analysis of written content. Use them when the requested operation—such as counting, cleaning, reordering, comparing, or changing text—matches the job to be done.",
    example: "Run a short sample containing punctuation, line breaks, repeated spaces, and non-ASCII characters where relevant. Compare the output with the original to understand exactly what changed.",
    validation: "Confirm how the operation treats whitespace, line endings, case, punctuation, Unicode, and empty input. Preserve an original copy if the transformation is destructive.",
  },
  image: {
    overview: "Image utilities help prepare or inspect an image for a specified visual or technical requirement. The appropriate settings depend on the output dimensions, format, transparency, quality, and intended display use.",
    example: "Use a copy of a representative image and review the result at its intended size. Compare important details with the original before replacing the source asset.",
    validation: "Check dimensions, cropping, image quality, transparency and metadata where relevant. Keep the original until the exported file has been verified.",
  },
  design: {
    overview: "Design tools help create or check a particular visual value, style, or design artifact. Choose the output for the real component or page where it will be used rather than judging a value in isolation.",
    example: "Apply the result to a representative component and inspect it on mobile and desktop widths. Review legibility, spacing, contrast, and the behavior of interactive states.",
    validation: "A generated colour, CSS rule, or visual preview is not a complete design review. Confirm browser support, accessibility, responsiveness, and the constraints of the existing product.",
  },
  pdf: {
    overview: "PDF and document tools help process pages or convert document content through the workflow exposed by the page. Use them when the source format, target result, and page-level operation match the task.",
    example: "Use a duplicate document with a few representative pages. Process it once, open the output independently, and inspect both the first and last pages as well as any pages with important tables or images.",
    validation: "Verify page count and order, rotation, text legibility, links, embedded images, and output integrity. A successful download alone does not prove that all pages survived correctly.",
  },
  files: {
    overview: "File tools help inspect file information or transform structured data between supported representations. Choose the target format based on the application or system that will read the output.",
    example: "Use a small sample with multiple rows or fields and include values that exercise quoting, empty cells, nested structures, or special characters as relevant to the format.",
    validation: "Check encoding, separators, schema, null handling, quoting, line endings and nested data. Conversion may not preserve every feature when the target format has different capabilities.",
  },
  security: {
    overview: "Security tools help with the specific generation, inspection, or transformation named by the tool. Use them as a focused utility within a broader security process, not as proof that an account, file, or system is completely secure.",
    example: "Try a test value or non-production sample first. Confirm the output against the exact requirement of the system where it will be used.",
    validation: "Protect secrets and verify the operation's scope. A strength indicator, hash, or metadata result answers only the question the tool actually tests.",
  },
  fitness: {
    overview: "Fitness and health calculators provide estimates from the measurements and assumptions requested by the tool. Check the input units and context before comparing a result with reference guidance.",
    example: "Use accurately measured values and test that a small input change produces a plausible result. Record the units alongside the output.",
    validation: "Treat results as informational estimates, not a diagnosis or an individual treatment plan. Consult a qualified professional when using the result for a health decision.",
  },
  datetime: {
    overview: "Date and time utilities calculate, compare, or format time-related values. The distinction between an instant, a local clock time, a calendar date, a time zone, and an elapsed duration is important to the result.",
    example: "Use a known date, time, or timestamp and check the result against an independent reference. Where time zones are involved, test a date near a daylight-saving transition if it is relevant to the location.",
    validation: "Verify units, time-zone assumptions, locale and daylight-saving behavior. Seconds and milliseconds are not interchangeable, and the same instant can display as different local clock times.",
  },
  creators: {
    overview: "Creator tools help prepare content or calculate estimates related to publishing, audience, media, or monetization. Identify which inputs are measured facts and which are assumptions before using an estimate.",
    example: "Run a sample with explicit, realistic assumptions, then change one assumption to understand how much it affects the result. Keep a note of the values used if you need to explain the estimate later.",
    validation: "Creator platforms, eligibility rules, rates, and audience outcomes change. Verify important claims against the current platform information and do not treat projected earnings as guaranteed revenue.",
  },
  business: {
    overview: "Business utilities help create or evaluate operational records, document drafts, pricing inputs, and other business information. Use verified business details and review generated material before issuing it externally.",
    example: "Begin with a draft containing a small number of line items or fields. Check the arithmetic, dates and wording before replacing sample values with final transaction data.",
    validation: "Verify names, identifiers, currency, quantities, taxes, totals, dates, and transaction terms. A generated document does not itself prove payment, legal compliance, or entry into an external accounting system.",
  },
  random: {
    overview: "Random and decision tools help select from a defined set of choices or create a playful result. Define the available choices first and make sure the tool's randomness is appropriate for the purpose.",
    example: "Use a small choice set whose result you can check, then confirm that the selected item belongs to the allowed options and that excluded choices are not included.",
    validation: "Do not use casual randomizers for security tokens, regulated selection, or other fairness-sensitive tasks unless the implementation explicitly guarantees the required properties.",
  },
  seo: {
    overview: "SEO tools help prepare, inspect, or preview search-related page information. Their output supports implementation and testing; it cannot guarantee crawling, indexing, eligibility for enhanced results, or ranking.",
    example: "Prepare accurate page facts and check generated markup or metadata against the live page after deployment. Test the deployed URL with current validation tools where available.",
    validation: "Check canonical URLs, metadata escaping, robots directives, schema fields, and consistency with visible content. Search engines make their own crawling and display decisions.",
  },
  qr: {
    overview: "QR and barcode tools encode a value into a code that a compatible scanner can read. The encoded payload, code format and export settings must suit the destination system and the physical or digital context.",
    example: "Generate a code using a non-sensitive sample and scan the exported file with the device or scanner that will be used in practice.",
    validation: "Confirm the decoded payload exactly, then check contrast, quiet space, print size and scanner compatibility. Do not publish a code containing private information unintentionally.",
  },
  network: {
    overview: "Network utilities inspect or calculate a network-related value. Results may depend on the data supplied, the network from which a request runs, and whether a remote service is reachable.",
    example: "Test a known host, address, or sample configuration and compare the result with an authoritative source or the relevant local network configuration.",
    validation: "Treat remote results as observations from a particular time and vantage point. They may not reflect every network, region, resolver, or access policy.",
  },
  ai: {
    overview: "AI-assisted tools generate or transform content from prompts and source information. Define the task, audience, tone and constraints clearly so the result can be evaluated against a concrete purpose.",
    example: "Run a focused prompt with a small amount of non-sensitive context. Review the result, identify missing or unsupported claims, and refine the request only through controls that the page actually provides.",
    validation: "Verify factual claims, names, figures, dates, and links before publication. Generated material is not independently verified evidence and should not be the sole basis of a high-impact decision.",
  },
  education: {
    overview: "Education tools help calculate, organise or prepare academic information. Make sure the grading scale, credit weighting, programme rules and other conventions match the institution or course involved.",
    example: "Use a small example based on an official grading scale, and compare the result with the institution's stated method before applying it to a full term or programme.",
    validation: "Institutional rules vary. Treat estimates as planning aids and use official course or transcript records for formal academic decisions.",
  },
  productivity: {
    overview: "Productivity tools help manage a task, interval, deadline or plan. Confirm whether the tool counts down, tracks elapsed time, or prepares a schedule before interpreting its controls.",
    example: "Run a short test interval and check start, pause, resume, reset and completion behavior where those actions are provided.",
    validation: "Check time zones, deadlines, notification permissions and persistence behavior. A timer or plan should not be assumed to continue running after a browser or app is closed unless that behavior is documented.",
  },
  generators: {
    overview: "Generators create a value, template, or content artifact from the inputs and options they expose. Define the intended output before generating it and verify its fit for the system or audience that will receive it.",
    example: "Create a sample output, inspect its structure and formatting, then test it in the target environment before creating multiple or production-ready values.",
    validation: "Generated data can be fictional, unregistered, duplicated, or incompatible with a third-party system. Confirm uniqueness, format, eligibility and accuracy whenever these properties matter.",
  },
  testdata: {
    overview: "Test-data tools prepare example records or payloads for development and quality checks. Use them to exercise schemas and edge cases in test environments rather than to represent verified real-world records.",
    example: "Generate a small fixture with both normal and boundary values, then validate its field types and schema using the same checks as the application under test.",
    validation: "Keep generated records clearly separated from production records. Do not assume fictional identities, addresses, emails, or payment values belong to real people or work in live services.",
  },
  social: {
    overview: "Social-media tools help prepare copy or assets for a target platform and placement. Start with the exact destination format because profile images, posts, stories, thumbnails and banners can have different requirements.",
    example: "Preview the content at the intended aspect ratio and check any text-length or dimension constraints using current platform requirements before publishing.",
    validation: "Check cropping, accessibility, link destinations, platform rules and factual claims. Requirements may change, so do not rely on an old preset alone.",
  },
  video: {
    overview: "Video tools process or prepare video using the source types and outputs supported by the current workflow. File compatibility, codec support and connected-service availability can affect the result.",
    example: "Test with a short, non-sensitive file, process it once, then play the full output and check image, audio, duration, rotation and synchronization where relevant.",
    validation: "Confirm that the output file is complete and suitable for the destination platform. Only process or redistribute media that you are authorized to use.",
  },
  audio: {
    overview: "Audio tools process, convert, or analyse sound according to the operation exposed by the page. The source codec, channels, sample rate and duration may affect processing compatibility and quality.",
    example: "Use a short representative audio file and listen to the exported result on a compatible player. Check the beginning, end, and a section with the most important content.",
    validation: "Check clipping, silence, channel balance, sample rate, duration and the actual file format when these properties matter. Do not infer quality from a successful export alone.",
  },
  mockups: {
    overview: "Mockup tools create illustrative representations of interfaces or communication. Use them for design, storytelling, and prototyping while keeping the fictional or demonstrative nature clear to viewers.",
    example: "Enter clearly fictional sample content, inspect the rendered layout and verify that names, messages, status indicators and exported files match the intended demonstration.",
    validation: "Do not present simulated messages, identities, transactions or interfaces as genuine evidence or as records from a real service.",
  },
  screenshots: {
    overview: "Screenshot and device-presentation tools arrange visual assets in a chosen frame or presentation. They support presentation and prototyping, but a frame does not prove that the application was tested on that hardware.",
    example: "Use a copy of the screenshot, choose the intended presentation size, and inspect cropping, scale, orientation and text readability before exporting.",
    validation: "Check device proportions, margins, visible interface content and export dimensions. Keep the original screenshot for comparison.",
  },
  interactive: {
    overview: "Interactive-experience tools help assemble a guided sequence, quiz, reveal or other participant-facing interaction. Define the desired participant journey and verify each state rather than reviewing only the initial screen.",
    example: "Run the experience from start to finish using touch and keyboard where supported. Test incorrect answers, empty inputs, back navigation, and the completion state when applicable.",
    validation: "Do not claim live response collection, accounts, persistence, or tracking unless the current implementation explicitly supports those capabilities.",
  },
  celebrations: {
    overview: "Celebration tools prepare a greeting or occasion-specific digital asset. Accurate names, dates and the relationship to the recipient matter as much as the visual result.",
    example: "Create a draft with the recipient's name and occasion, then preview it on a phone-sized screen and check spelling, link behavior and text wrapping.",
    validation: "Proofread the final message and share only the personal information appropriate for the intended audience.",
  },
  relationships: {
    overview: "Relationship and social activities offer prompts, messages or playful experiences that should fit the people and context involved. Select wording and activities that participants can use comfortably and voluntarily.",
    example: "Review a generated prompt as the intended recipient would see it. Edit wording that assumes facts you do not know or that may be intrusive for the relationship.",
    validation: "Use content respectfully and by mutual choice. Do not use a generated message to pressure, impersonate, harass or expose another person.",
  },
  events: {
    overview: "Event tools help prepare schedules, invitations, countdowns, or related planning materials. Ensure that the date, time zone, location and participant instructions are consistent across the final output.",
    example: "Create a test event with a known local date and time, inspect how it is displayed, and check the final invitation or schedule before sharing it with participants.",
    validation: "Confirm time-zone conversions, venue or meeting links, RSVP wording and the latest event details. A generated invitation does not by itself collect responses unless that functionality is explicitly provided.",
  },
  gaming: {
    overview: "Gaming utilities support the specific rules, values, brackets or playful workflows named by the tool. Check the game or competition's actual scoring rules before using the output in a match or event.",
    example: "Use a small test with known participants or scores and check all totals, rankings, ties and progression against the selected ruleset.",
    validation: "Verify player names, seeds, scoring conventions, tie-breaks and bracket progression before publishing results.",
  },
  photography: {
    overview: "Photography utilities help calculate or prepare a technical value for a camera, image, exposure, or print task. Accurate equipment details and consistent measurement units are essential to the result.",
    example: "Use a known sensor size, image dimension or print requirement and compare the output with the equipment specifications or an independent reference.",
    validation: "Distinguish a mathematical estimate from real-world optical, lighting, sensor and print behavior. Check the target device or print workflow before relying on the result.",
  },
  travel: {
    overview: "Travel utilities organise or estimate a trip-related value. Separate the information you supply from live schedules, current prices, local conditions, and official entry requirements.",
    example: "Use confirmed trip dates and locations to calculate a plan, then check all date, distance and budget assumptions against current official sources before committing.",
    validation: "Schedules, prices, weather, transit conditions and entry rules change. Confirm current information with the relevant official service before booking or travelling.",
  },
  food: {
    overview: "Food and cooking utilities help scale a recipe or convert measurements for preparation. Ingredient mass, volume and density are not always interchangeable, so use the measurement type expected by the tool.",
    example: "Scale a recipe with a known serving count and compare the ingredient quantities, units and practical rounding with the original before cooking.",
    validation: "Review ingredient substitutions, rounding and food-safety requirements separately. Mathematical scaling does not guarantee identical cooking time or culinary results.",
  },
  career: {
    overview: "Career tools help organise job-related information or prepare application materials. Accurate experience, qualifications and outcomes are more important than wording that merely sounds impressive.",
    example: "Use a draft for one target role, compare the output with the job requirements, then verify each skill, date, contact detail and achievement before submitting it.",
    validation: "Never invent qualifications, job history, references or performance claims. Review the final material for accuracy, relevance and the receiving organisation's requirements.",
  },
  ecommerce: {
    overview: "E-commerce utilities support product, stock, pricing, fulfilment or store operations. Make clear whether the inputs are estimates, manually entered values, or authoritative data from a live commerce system.",
    example: "Use a sample product with known quantity and price, then check the displayed totals, margin or fulfilment assumptions against a separate calculation.",
    validation: "Verify currency, tax treatment, shipping costs, inventory counts, identifiers and current store rules. Do not assume the tool updates a live catalogue unless the page explicitly says it does.",
  },
  accessibility: {
    overview: "Accessibility tools help inspect or improve a specific interface, document or interaction. A result applies to the component, source or scenario the tool actually checks.",
    example: "Test a concrete page or representative component, reproduce the flagged issue, and confirm the experience with keyboard interaction and assistive technology where relevant.",
    validation: "No single automated checker proves full accessibility. Review semantics, focus order, contrast, keyboard access, labels and real user flows alongside the tool's output.",
  },
  webdesign: {
    overview: "Web-design tools help create or validate web styling, layouts and interface details. The generated output must be tested in the browser, viewport and codebase where it will be used.",
    example: "Use a small representative component and review the output at narrow and wide viewport sizes before copying it into the live project.",
    validation: "Review responsive behavior, browser support, semantics, keyboard interaction, contrast and reduced-motion preferences where applicable. Generated code should be tested before deployment.",
  },
  marketing: {
    overview: "Marketing tools help plan or draft a message, campaign asset, or offer. Ground the work in verified product facts, a defined audience and the channel where it will appear.",
    example: "Prepare a draft for one specific audience and channel, then verify all claims, pricing, dates, links and offer terms before publishing it.",
    validation: "Check brand fit, accessibility, disclosures and current platform or advertising requirements. Do not publish unsupported performance or product claims.",
  },
  streaming: {
    overview: "Streaming utilities help plan or calculate settings for live video or audio delivery. The relevant platform, resolution, frame rate, audio setup and available upload capacity determine whether the result is suitable.",
    example: "Use the target platform's current recommended settings as a reference, compare the suggested configuration, and run a private test stream before a public event.",
    validation: "Bitrate and stability depend on the real network, encoder, hardware and platform. Recheck current service requirements and test under the intended streaming conditions.",
  },
  communication: {
    overview: "Communication tools help draft or organise messages, invitations, meeting details and related content. Identify the recipient, purpose, channel and desired action before using the output.",
    example: "Review a draft as the recipient would read it and confirm names, dates, time zones, attachments, URLs, and any action requested.",
    validation: "Generated wording should be proofread for factual accuracy, privacy and tone before being sent. Confirm delivery or response through the actual communication service.",
  },
  personal: {
    overview: "Personal utilities help with a defined everyday task or planning decision. Their output is most useful when the assumptions and personal inputs reflect the circumstances in which the result will be used.",
    example: "Run a sample using the values you know, inspect which assumptions the tool makes, and adjust only those options the current page provides.",
    validation: "Check important outputs against real constraints and context that the tool may not capture. A planning aid does not substitute for professional guidance where that is needed.",
  },
};

/**
 * Return a readable guide summary even when a catalogue record contains only
 * keywords or a short fragment. Keep well-formed editorial descriptions intact.
 */
export function toolDocumentationSummary(tool: ToolMeta): string {
  const description = (tool.description ?? "").replace(/\s+/g, " ").trim();
  const words = description.split(/\s+/).filter(Boolean);
  const isCompleteSentence =
    words.length >= 8
    && description.length >= 55
    && /^[A-Z0-9"'“‘(]/.test(description)
    && /[.!?]["')\]]?$/.test(description);

  const name = tool.name.trim();
  const engine = tool.engine.type;

  if (engine === "calculator") {
    return `Use ${name} to calculate results from the values you enter. Confirm the field labels, units, and assumptions, then check the output before relying on it.`;
  }
  if (isCompleteSentence) return description;

  // Guide-specific overview text is rendered in the guide body. Keep the
  // search snippet independently worded so it is not repeated verbatim.

  if (engine === "converter" || engine === "file-converter") {
    return `Use ${name} to convert supported values or files. Confirm the source and target options, then verify the converted result before using it.`;
  }
  if (engine === "image" || tool.category === "photography") {
    return `Use ${name} to work with images using the options available on the page. Preview the result at its intended size and check image quality before saving it.`;
  }
  if (engine === "document" || engine === "document-backend" || engine === "pdf") {
    return `Use ${name} to work with supported document or PDF inputs. Check the content, page order, and output file before sharing or archiving it.`;
  }
  if (engine === "text" || engine === "codec" || engine === "developer") {
    return `Use ${name} to process text or structured data with the available options. Review the output for correctness, formatting, and information that must be preserved.`;
  }
  if (engine === "audio" || engine === "video") {
    return `Use ${name} to work with supported audio or video inputs. Confirm the selected source and output settings, then review the result before exporting it.`;
  }
  if (engine === "qr" || engine === "barcode") {
    return `Use ${name} to create or inspect a supported code. Verify the encoded value and test the result with a suitable reader before sharing it.`;
  }
  if (engine === "url-media" || engine === "url-media-info") {
    return `Use ${name} with a supported media URL. Confirm that you have permission to access the content and review the returned information or output before relying on it.`;
  }
  if (engine === "security") {
    return `Use ${name} for the specific security check shown in the tool. Test only systems or data you are authorized to assess, and treat the result as one input to your review.`;
  }
  if (engine === "ai") {
    return `Use ${name} to prepare or process content with the configured service. Supply a focused task and relevant constraints, then review the result for accuracy and suitability before using it.`;
  }

  return `Use ${name} with the inputs and options available on the page. Review the result against your requirements before copying, exporting, or sharing it.`;
}

function withCatalogueTask(tool: ToolMeta, guidance: ToolSpecificGuidance): ToolSpecificGuidance {
  const purpose = String(tool.description ?? "").replace(/\s+/g, " ").trim();
  const purposeIsInPageSummary = purpose && toolDocumentationSummary(tool) === purpose;
  const example = guidance.example.trim();
  return {
    ...guidance,
    overview: "This guide is specific to " + tool.name + "."
      + (purpose && !purposeIsInPageSummary ? " The catalogue describes its task as: " + purpose : "")
      + " " + guidance.overview,
    example: example
      ? "For " + tool.name + ", " + example.charAt(0).toLowerCase() + example.slice(1)
      : "Use a small, representative example for " + tool.name + " and check the result against an independent reference.",
    validation: guidance.validation,
    source: guidance.source ?? "catalogue-fallback",
  };
}

const REGISTERED_CALCULATOR_GUIDANCE = new Map<string, ToolSpecificGuidance | null>();

/**
 * Build calculator guidance only from the live calculation registry. The example
 * is retained only when the actual compute function accepts generated test inputs
 * and returns finite, displayable output; unsupported formulas fall back honestly.
 */
function registeredCalculatorGuidance(tool: ToolMeta): ToolSpecificGuidance | null {
  if (
    tool.engine.type !== "calculator"
    || (tool.status !== "active" && tool.status !== "beta")
    || tool.requiresBackend
  ) return null;
  const cacheKey = tool.id + "\u0000" + tool.engine.formula;
  if (REGISTERED_CALCULATOR_GUIDANCE.has(cacheKey)) {
    return REGISTERED_CALCULATOR_GUIDANCE.get(cacheKey) ?? null;
  }

  const definition = calculators[tool.engine.formula];
  if (!definition || !Array.isArray(definition.fields) || definition.fields.length === 0) {
    REGISTERED_CALCULATOR_GUIDANCE.set(cacheKey, null);
    return null;
  }

  const sample = computeExample(definition, tool.id);
  if (!("outputs" in sample) || !Array.isArray(sample.outputs) || sample.outputs.length === 0) {
    REGISTERED_CALCULATOR_GUIDANCE.set(cacheKey, null);
    return null;
  }

  const primary = sample.outputs.find((output) => output.primary) ?? sample.outputs[0];
  if (!primary || typeof primary.value !== "string" || BAD_VALUE.test(primary.value)) {
    REGISTERED_CALCULATOR_GUIDANCE.set(cacheKey, null);
    return null;
  }

  const inputExamples = definition.fields.flatMap((field) => {
    const rawValue = sample.inputs[field.name];
    if (rawValue === undefined || String(rawValue).trim() === "") return [];
    const selected = field.type === "select"
      ? field.options?.find((option) => option.value === rawValue)?.label ?? rawValue
      : rawValue;
    const suffix = field.suffix ? field.suffix : "";
    return [field.label + ": " + String(selected) + suffix];
  });
  if (inputExamples.length === 0) {
    REGISTERED_CALCULATOR_GUIDANCE.set(cacheKey, null);
    return null;
  }

  const fieldDescriptions = definition.fields.map((field) => {
    const details = [
      field.min !== undefined ? "minimum " + field.min : "",
      field.max !== undefined ? "maximum " + field.max : "",
      field.step !== undefined ? "step " + field.step : "",
      field.options?.length ? "choices " + field.options.map((option) => option.label).join(", ") : "",
      field.hint ? field.hint : "",
    ].filter(Boolean);
    return field.label + (details.length ? " (" + details.join("; ") + ")" : "");
  });
  const formulaText = String(definition.formula ?? "").replace(/\s+/g, " ").trim();
  const outputText = primary.label + ": " + primary.value + (primary.hint ? " (" + primary.hint + ")" : "");
  let explanation: string[] = [];
  if (definition.explain) {
    try {
      explanation = definition.explain(sample.inputs).filter((line) => typeof line === "string" && line.trim()).slice(0, 4);
    } catch {
      explanation = [];
    }
  }

  const guidance: ToolSpecificGuidance = {
    source: "operation-specific",
    overview: tool.name + " is connected to the registered calculator operation \"" + tool.engine.formula + "\". "
      + (formulaText
        ? "Its registered formula or calculation relationship is: " + formulaText + ". "
        : "Its calculation is defined by its registered input fields and compute function. ")
      + "The field names and available constraints below are read from that calculator definition, rather than inferred from the tool title.",
    example: "For a synthetic registry test, enter " + inputExamples.join("; ") + ". "
      + "The current calculation function returns " + outputText + ". "
      + "This example is generated to demonstrate the registered operation; replace it with your own correctly measured values when using the calculator.",
    validation: "The registered inputs are " + fieldDescriptions.join("; ") + ". "
      + (formulaText ? "Calculation note: " + formulaText + ". " : "")
      + (explanation.length ? "For the synthetic example, the calculation steps are: " + explanation.join("; ") + ". " : "")
      + "Respect the field labels, units, choices and stated limits. A successful synthetic example is a code-path check, not an independent review of the formula or a guarantee that the result is suitable for a real decision.",
  };
  REGISTERED_CALCULATOR_GUIDANCE.set(cacheKey, guidance);
  return guidance;
}

const STUDIO_TASK_GUIDANCE: Record<string, ToolSpecificGuidance> = {
  "the-world-lab": {
    source: "studio-specific",
    overview: "The World Lab is a dedicated workspace for exploring invented solids and running bounded scientific reference experiments. Start from an available reference model, then use only the parameters and controls exposed by the workspace to inspect how its assumptions affect the result.",
    example: "Select an available reference case, review its assumptions and units, and change one supported parameter at a time. Run the reference calculation, inspect its output and warnings, and compare a simple case with a known reference before exploring a more complex configuration.",
    validation: "This is a bounded reference-model workspace, not a full multiphysics simulator. Full multiphysics remains in development. A result describes only the selected model, equations, inputs and assumptions exposed by the current build; it is not a physical certification or a substitute for validated engineering software.",
    steps: [
      "Open The World Lab and read the selected reference case's description, assumptions and supported parameter ranges.",
      "Choose a reference model or material case from the options available in the workspace.",
      "Enter or adjust only the supported parameters, keeping units and boundary conditions consistent with the model notes.",
      "Run the bounded reference experiment and inspect its result, warnings and assumptions.",
      "Change one parameter at a time and compare a simple case against a trusted reference before interpreting a more complex result."
    ]
  },
  "json-studio": {
    source: "studio-specific",
    overview: "JSON Studio brings structured-data workflows into one workspace: format, minify, validate, compare two JSON inputs, query a JSON path, inspect a tree, infer a schema, convert JSON to CSV and format CSV. It is useful for preparing API payloads and data files before they reach a consuming application.",
    example: "Choose the mode that matches the task before entering data. Use Format or Minify for one JSON input, Validate for syntax, Diff for two versions, Path / Search to query a value, Tree / Inspect to explore structure, Schema to infer a starting schema, and Convert to CSV or CSV tools for tabular data. Keep the original unchanged.",
    validation: "A successful syntax check does not prove that data matches an external API contract. Duplicate object keys can be parser-dependent, and JavaScript number handling can lose precision for large integer values; supported JSON paths preserve large integer tokens, but downstream systems may parse them differently. Inferred schemas are drafts, and CSV conversion can be lossy for nested or heterogeneous data.",
    steps: [
      "Select Format, Minify, Validate, Diff, Path / Search, Tree / Inspect, Schema, Convert to CSV or CSV tools.",
      "Enter the input expected by that mode; provide a second JSON value or path expression only when requested.",
      "Run the operation and read parser errors or warnings before interpreting the output.",
      "For Diff, compare both versions; for Path / Search, inspect the match; for Tree / Inspect, expand the relevant branch; for Schema, review inferred field types.",
      "For conversion, check delimiters, headers, nested values and empty fields before passing the CSV to another system."
    ]
  },
  "jwt-studio": {
    source: "studio-specific",
    overview: "JWT Studio groups token decoding, expiry checks, registered-claim inspection and payload drafting. It helps developers inspect readable header and payload data and reason about claim values without sending the token to a remote decoder.",
    example: "Choose Decode to inspect a token's header and payload, Expiration to review time-related claims, Claims inspector to examine registered claims, or Payload builder to draft JSON. Use a non-sensitive test token whenever possible, and check timestamps, audience and issuer against the application that issued it.",
    validation: "Decoding is not signature verification. This workspace does not prove who issued a token, whether its signature is valid, whether it has been revoked, or whether a service will authorize it. Do not paste live bearer tokens or session credentials into a shared environment, and do not treat a drafted payload as a signed token.",
    steps: [
      "Choose Decode, Expiration, Claims inspector or Payload builder.",
      "For Decode or Expiration, enter a JWT in the format requested; for Payload builder, provide the supported claim fields.",
      "Inspect the decoded header and payload or the displayed registered-claim and expiry information.",
      "Check exp, iat, nbf, issuer and audience values against the policy of the system that will consume the token.",
      "Treat the result as inspection or drafting only; perform cryptographic verification in the trusted authentication system."
    ]
  },
  "regex-studio": {
    source: "studio-specific",
    overview: "Regex Studio is a regular-expression workspace with Test, Benchmark, Pipeline, Format and Flavor hints controls. It supports batch samples, numbered and named captures, replacement previews, layered substitutions and portability checks. The underlying expression engine differs between Web, Android and iOS, so syntax and timing behavior are not identical on every platform.",
    example: "Start in Test with a short sample and an expected match, then add a boundary case and a non-match. Use Benchmark for bounded sample strings, Pipeline for ordered replacement layers, Format to inspect a pattern, and Flavor hints to review portability. Compare results on the platform where the pattern will actually run.",
    validation: "Web uses JavaScript RegExp in a dedicated Worker that can be terminated at its deadline; Android uses java.util.regex and iOS uses Foundation NSRegularExpression (ICU). Native matching is synchronous and does not provide the same hard cancellation guarantee as the Web Worker, so bounded inputs and conservative risk checks matter. Flavor hints do not execute a pattern in every target engine; test the final expression in the real runtime before using it with large or untrusted input.",
    steps: [
      "Choose Test, Benchmark, Pipeline, Format or Flavor hints from the Regex Studio controls.",
      "Enter the pattern and only the sample text, batch JSON, replacement value or pipeline JSON requested by the selected mode.",
      "Set flags only when the controls support them, then run the operation and inspect matches, captures, substitutions or warnings.",
      "Use short, non-sensitive samples first; include a boundary case and a non-match in Test, and keep benchmark inputs bounded.",
      "Verify the expression in the target language/runtime because Web, Android and iOS use different regular-expression engines."
    ]
  },
  "hash-studio": {
    source: "studio-specific",
    overview: "Hash Studio combines multi-digest calculation, digest comparison and local-file hashing. Use it to create checksums or compare known digests; a hash is a one-way digest operation, not encryption.",
    example: "Choose Multi-hash to calculate supported digests for text, Compare to compare two digest strings, or File hash to read a local file and calculate its digest. Keep the source unchanged and copy the complete digest, including its algorithm label, when recording the result.",
    validation: "A matching digest is useful evidence of matching content for the chosen algorithm, but it does not establish the identity or trustworthiness of a publisher. MD5 and SHA-1 are legacy algorithms and should not be selected for new security-sensitive integrity designs. The Web file-hash path reads the file into memory and is limited to 256 MiB per file; it is not an unlimited streaming hash service.",
    steps: [
      "Select Multi-hash, Compare or File hash.",
      "Enter text or two digest values for text modes, or choose a local file for File hash.",
      "Choose only the algorithm options offered by the current interface and run the calculation.",
      "Copy the digest with its algorithm name, or inspect the comparison result and its normalization rules.",
      "For file hashing, respect the browser's 256 MiB per-file limit and compare the result with a separately trusted reference when integrity matters."
    ]
  },
  "encoding-studio": {
    source: "studio-specific",
    overview: "Encoding Studio collects UTF-8 Base64, URL component, HTML entity, hexadecimal, binary, ASCII, Unicode escape and Data URI operations in one workspace. Its encode/decode control changes direction where a paired decoder is available.",
    example: "Select the representation, choose Encode or Decode, enter a small text or byte-representation sample, and inspect the output. Reverse the operation where supported to check that the original value is recovered, distinguishing URL components from full URLs and text encodings from raw bytes.",
    validation: "Encoding changes representation; it does not encrypt, authenticate, compress or protect data. Some modes are UTF-8-oriented and may reject invalid byte sequences or characters outside their supported range. Review embedded Data URI content and size before using it in a page or document.",
    steps: [
      "Select Base64, URL, HTML entities, Hex, Binary, ASCII, Unicode or Data URI.",
      "Choose Encode or Decode where the selected format supports both directions.",
      "Enter the source text or encoded representation and run the operation.",
      "Check the output for character encoding, padding, escaping and whitespace behavior.",
      "Where a reverse operation is available, decode or re-encode a sample to confirm that the intended value is preserved."
    ]
  },
  "time-cron-studio": {
    source: "studio-specific",
    overview: "Time & Cron Studio groups Unix timestamp conversion, five-field cron explanation, upcoming run calculation and cron presets. It is a local planning and inspection workspace; it does not register, trigger or modify a job in an external scheduler.",
    example: "Use Timestamp to convert Unix seconds or milliseconds and select the intended time-zone interpretation. Use Cron explain to read a five-field schedule, Next runs to inspect upcoming fire times, or Presets to start from a common expression. Verify the result against the time zone and cron implementation used by the actual scheduler.",
    validation: "Seconds and milliseconds are different units, and local clock times can be affected by time-zone and daylight-saving rules. Cron day-of-month/day-of-week semantics and extensions vary between schedulers; enV's five-field interpretation is not proof that every scheduler accepts the same expression. Calculated fire times are previews only.",
    steps: [
      "Choose Timestamp, Cron explain, Next runs or Presets.",
      "For Timestamp, confirm whether the supplied value is seconds or milliseconds and select the intended time-zone display; for cron modes, enter or generate a five-field expression.",
      "Run the operation and inspect normalization, explanation and upcoming times.",
      "Check the same expression or timestamp with the scheduler or system that will consume it.",
      "Do not assume that a displayed next run creates a scheduled job or sends a notification."
    ]
  },
  "uuid-studio": {
    source: "studio-specific",
    overview: "UUID Studio provides batch UUID v4 generation and UUID validation/inspection. It is intended for identifiers in application records, test data and integrations, not for creating authentication credentials.",
    example: "Choose Generate batch to create several values or Validate to inspect an existing UUID. Copy a value only after checking its canonical representation, version and variant, and confirm the receiving database or API accepts that format.",
    validation: "Generated UUID v4 values are identifiers and do not reserve a record in an external system. A UUID is not a password, session token or proof of identity. Validation checks format and supported version/variant properties; it does not establish ownership or uniqueness in an external database.",
    steps: [
      "Choose Generate batch or Validate.",
      "For generation, request a batch using the controls shown; for validation, enter the UUID value to inspect.",
      "Generate or validate the value and review the canonical representation and version/variant details.",
      "Copy the selected identifier into the intended test or application workflow.",
      "Confirm uniqueness constraints and ownership in the receiving system; do not use a UUID as an authentication secret."
    ]
  },
  "sql-studio": {
    source: "studio-specific",
    overview: "SQL Studio combines SQL formatting, minification, basic parser feedback, query building and schema generation. The formatting control exposes SQL dialect selection so a query can be laid out for the database family it targets.",
    example: "Choose Format or Minify for a query, Parse feedback to review supported syntax feedback, Query builder to draft a statement from its fields, or Schema generator to prepare a schema example. Select the closest listed dialect before formatting, then review the result in the target database tooling.",
    validation: "SQL is never executed by this Studio. Formatting uses a bundled dialect grammar on Web, while native implementations use a dialect-aware lexer and are not full SQL grammar parsers. Parser feedback is not schema validation, query-safety analysis or a guarantee that a query will run; stored procedures, custom delimiters and dialect-specific constructs may need external review.",
    steps: [
      "Choose Format, Minify, Parse feedback, Query builder or Schema generator.",
      "For formatting, choose the dialect offered by the interface before entering SQL text; for builder modes, complete the fields requested.",
      "Run the local operation and inspect the formatted query, warnings or generated draft.",
      "Review quoted identifiers, strings, comments, nested expressions and dialect-specific syntax.",
      "Validate the output in the target database tools; enV does not connect to a database or execute SQL."
    ]
  },
  "markup-studio": {
    source: "studio-specific",
    overview: "Markup & Style Studio brings HTML, CSS, JavaScript, XML, YAML and Markdown formatting/preview tasks into one workspace, with a sample-content mode. It is intended for preparing and inspecting source text, not running arbitrary code.",
    example: "Select the language or content mode, paste a short representative sample and run the formatter or preview. Check indentation, line endings, comments, quoting and special characters, then test the output in the browser, parser or application that will consume it.",
    validation: "Formatting is not execution, complete standards validation, static security analysis or proof that a project builds. Some validation paths are intentionally structural or lightweight where a full parser is unavailable; verify the result with the actual language toolchain before deployment.",
    steps: [
      "Select HTML, CSS, JavaScript, XML, YAML, Markdown preview or Sample content.",
      "Paste the source text or enter the small options required by the selected mode.",
      "Run the format/preview operation and inspect errors or notices rather than assuming a successful render proves full validity.",
      "Compare the output with the original around comments, quoting, indentation and special characters.",
      "Run the result through the real parser, compiler or browser workflow before using it in production."
    ]
  },
  "http-api-studio": {
    source: "studio-specific",
    overview: "HTTP & API Studio groups HTTP status reference, header construction, query-string parsing, MIME/content-type lookup, CORS and CSP helpers, cookie parsing and User-Agent inspection. Most operations prepare or inspect local text and configuration references rather than contacting an API.",
    example: "Choose the helper, enter the status, header, query string, content type, policy, cookie or User-Agent value requested, and inspect the resulting explanation or draft. For CORS/CSP and header helpers, adapt the result to the routes, origins and security policy of the target service.",
    validation: "The request-text builder does not send an HTTP request. Generated CORS/CSP headers are examples that must be reviewed and integrated into server configuration; they are not active middleware. User-Agent and platform identification is heuristic, and parser output is limited to supplied text.",
    steps: [
      "Select Status codes, Headers, Query string, MIME types, CORS, CSP, Cookies or User-Agent.",
      "Enter the status, header text, URL/query, MIME value, policy options, cookie string or User-Agent string requested by the mode.",
      "Run the lookup/parser/helper and inspect the returned explanation or configuration draft.",
      "For CORS/CSP, review allowed origins, methods, headers, credentials and directives against the actual server policy.",
      "Test configuration in the target application; this workspace does not send API requests or install middleware."
    ]
  },
  "devops-studio": {
    source: "studio-specific",
    overview: "DevOps Config Studio is a multi-mode workspace for project configuration and delivery templates. Its modes cover .gitignore, Dockerfile, Compose, Nginx, EditorConfig, environment examples, OpenAPI, GraphQL, licence and README files, commit/branch/changelog helpers, semantic versioning, API/webhook fixtures and a Google signing-key helper.",
    example: "Choose the configuration artifact or helper needed for the project. Select the stack preset when the Dockerfile or .gitignore mode exposes one, provide the project details requested, and inspect every generated file or value before copying it into a repository. Keep secrets out of environment examples and signing workflows.",
    validation: "Generated files are starter templates, not verified production configuration. The Studio does not build, deploy, publish or secure a project simply by generating a file. Review dependency versions, ports, permissions, secrets, origins, licence terms and platform signing requirements against current official documentation and your own build pipeline.",
    steps: [
      "Choose the configuration or helper mode: .gitignore, Dockerfile, Compose, Nginx, EditorConfig, .env example, OpenAPI, GraphQL, License, README, Commit message, Branch name, Changelog, Semver, API/webhook fixtures or Google signing key.",
      "Select an available stack preset when the mode presents one, then enter the project values requested by its fields.",
      "Generate the draft and inspect comments, file names, versions, paths and security-sensitive values.",
      "Adapt the output to the real project, keeping secrets and private signing material out of sample text.",
      "Run the target project's own lint, build, test, signing or deployment checks; generation alone does not perform those operations."
    ]
  },
  "diff-inspect-studio": {
    source: "studio-specific",
    overview: "Diff & Inspect Studio combines text, JSON and YAML comparison with JSON structure inspection, Markdown preview, JSON testing and a bounded multi-step recipe pipeline. It is useful for reviewing changes or composing a reproducible sequence of supported local transformations.",
    example: "Select a diff mode and provide both versions, or choose Inspect, Preview or JSON tester for a single input. For Recipe pipeline, provide supported ordered transformation steps and review the output of each step before trusting the final result.",
    validation: "The recipe runner supports a bounded set of deterministic operations and a maximum of 16 steps; it is not arbitrary code execution. Array comparison is positional rather than move-aware, so an insertion can make later array items appear changed. Check the source versions and step previews before acting on a diff.",
    steps: [
      "Choose Text diff, JSON diff, YAML diff, Structure inspector, Preview, JSON tester or Recipe pipeline.",
      "For a diff, provide the two versions; for other modes, provide the source data and optional recipe specification requested.",
      "Run the selected operation and inspect the comparison, structure, preview, validation result or per-step recipe output.",
      "For Recipe pipeline, keep the workflow within the supported 16-step limit and inspect intermediate output before the final result.",
      "Treat array changes as positional and verify consequential differences against the original source files."
    ]
  },
  "ux-ui-studio": {
    source: "studio-specific",
    overview: "UX/UI Studio is a dedicated interface-design workspace for mobile apps and websites. Its controls include the main workspace, component library, icon library, design tokens and starter layouts, with handoff material intended for a builder or AI agent.",
    example: "Open the workspace and select a target layout or starter preset when provided. Build or adjust the interface using the available components, icons and design tokens, preview the result at the target device size, and export or copy the handoff material exposed by the current interface.",
    validation: "A design preview or handoff prompt is not a running application, production implementation or accessibility certification. Check responsive behavior, component states, keyboard/touch interaction, contrast, typography and spacing in the actual target environment. External icon search, when used, is a network lookup and should not be described as offline.",
    steps: [
      "Open the workspace and choose the relevant starter layout or begin with the available project canvas.",
      "Use Components, Icon library and Design tokens to assemble or refine the interface elements exposed by the editor.",
      "Preview the design at the intended mobile, tablet or desktop target and review spacing, type, colour and component states.",
      "Use the export or handoff controls available in the current release to prepare project notes, a design artefact or builder prompt.",
      "Validate the implemented interface separately with responsive, accessibility and interaction checks; a design preview is not a completed app."
    ]
  },
  "invoice-generator": {
    source: "studio-specific",
    overview: "Document Studio brings five business-document workflows into one workspace: invoices, receipts, quotations, estimates and purchase orders. Enter the business and recipient details, line items, quantities, unit prices, currency, tax and discount values, then review the calculated document before printing or creating a local PDF.",
    example: "Choose the document mode that matches the transaction. Add the business and customer/supplier details, assign the document number and date, enter each line item and its quantity and unit price, then inspect subtotal, discount, taxable amount, tax and total. Add a supported logo if needed and review the PDF or print preview before issuing the document.",
    validation: "Document totals are calculated from the values entered; this Studio does not confirm that a transaction occurred, collect payment, register the document in an accounting system or determine the correct tax treatment for a jurisdiction. Tax is a simple percentage applied to the discounted taxable amount. Verify legal names, dates, currency, invoice numbering, tax rules, payment terms and required disclosures before sending a document. The Web PDF is generated in the browser, while Android and iOS use native text-first PDF exporters; their layouts and export controls are not identical. None is a tax-compliance certification.",
    steps: [
      "Select Invoice, Receipt, Quotation, Estimate or Purchase order from the Document Studio modes.",
      "Enter the business, recipient or supplier names, document number, date and currency shown by the form.",
      "Add each item description, quantity and unit price; then set any applicable discount and tax percentage.",
      "Check the subtotal, discount, taxable amount, tax and final total against the real transaction and local requirements.",
      "Add an optional supported logo, then use the PDF download or print control and inspect every page before sending it."
    ]
  },
  "break-even-estimator": {
    source: "studio-specific",
    overview: "Finance Metrics Studio combines fifteen local planning calculations: break-even, cash flow, commission, customer acquisition cost, customer lifetime value, ROI, pricing, markup, recurring revenue, expenses, inventory, discount, margin, profit and salary conversion. Each mode exposes its own fields and formula so you can compare a scenario using your own assumptions.",
    example: "Choose a finance mode first, enter the amounts and units requested by that mode, then review its metrics and displayed formula. For break-even, provide fixed costs, selling price per unit, variable cost per unit and an optional target profit. For LTV/CAC, select the simple commerce or SaaS model and enter the period, margin, churn and contribution assumptions that match your business.",
    validation: "All results are local estimates based on user-entered values, not imported accounting or analytics data. The simple LTV model is revenue-based; the SaaS model assumes constant ARPU, margin and churn and excludes discounting and cohort effects. LTV:CAC bands are directional heuristics, not universal benchmarks. Salary conversion is gross pay before tax, recurring-revenue growth is a user-supplied rate rather than a forecast, and break-even is not possible when selling price does not exceed variable cost. Outputs are not accounting, tax, legal or investment advice.",
    steps: [
      "Select Break-even, Cash flow, Commission, CAC, LTV, ROI, Pricing, Markup, Recurring revenue, Expense, Inventory, Discount, Margin, Profit or Salary.",
      "Read the field labels and units for the selected mode; enter only values that match those definitions.",
      "For LTV, select Simple / commerce or SaaS / subscription and align all period assumptions before calculating.",
      "Review every result, note and formula; check zero denominators, negative values, capped percentages and warnings before interpreting the metrics.",
      "Print or download a results PDF when needed, then compare the estimates with verified business records before making a decision."
    ]
  },
  "business-name-generator": {
    source: "studio-specific",
    overview: "Naming Studio groups six local idea-generation modes: business names, company names, brand names, product names, slogans and SKU identifiers. The name modes use the supplied topic, style, maximum length and optional exclusion words to produce candidate ideas; slogans use a set of editable message frames, and SKUs are generated from a supplied prefix.",
    example: "Choose Business, Company, Brand, Product, Slogan or SKU. Enter a seed or topic, select the available naming style and maximum length, and add exclusion words when useful. Review the generated candidates, adjust the seed or filters, and use the paging control for another set. For slogans, enter the intended audience or context; for SKUs, use a short seed that makes sense in your own product catalogue.",
    validation: "Generated names and slogans are suggestions, not trademark, company-register, domain or social-handle availability checks. A generated SKU is a local sequence based on the seed and offset; it is not reserved or checked against an existing inventory system and can collide with identifiers elsewhere. Review pronunciation, meaning, cultural context, rights and availability through the relevant official services before adopting a name.",
    steps: [
      "Select Business, Company, Brand, Product, Slogan or SKU from Naming Studio.",
      "Enter a seed or topic; set the naming style, maximum name length and optional excluded words where those controls are shown.",
      "For Slogan, also provide the intended audience or context; for SKU, enter the prefix used for the generated sequence.",
      "Review the returned candidates and use the next-results control or adjust the seed and filters to explore another set.",
      "Check the shortlisted name, slogan or identifier against your own brand rules, trademark registers, domains and inventory before using it."
    ]
  },
  "meeting-agenda-generator": {
    source: "studio-specific",
    overview: "Ops Studio brings four administrative workflows together: meeting agendas, meeting minutes, email signatures and a clearly labelled payslip demo. Agenda and minutes modes collect meeting details, timed topics, notes, decisions and action owners; the signature mode prepares an HTML signature snippet; the payslip mode produces an illustrative calculation, not a payroll record.",
    example: "Choose Agenda, Minutes, Signature or Payslip demo. For an agenda, enter the meeting title, date/time, location, goal, attendees, preparation notes and topics with durations. For minutes, record discussion, decisions and owner/task/due-date action items. For a signature, provide contact details and supported links. Treat the payslip result as a demo and verify all statutory deductions independently.",
    validation: "Agenda topic durations must be valid positive values within the displayed 1–480 minute limit; the total shown is the sum of accepted rows. Minutes and action items are formatted from the text entered and are not stored in a meeting system. Email signature content is escaped before being placed in the HTML snippet, and only http/https website links are made clickable. The payslip is explicitly a demo and does not implement a jurisdiction's tax, pension, social-insurance or payroll rules.",
    steps: [
      "Select Agenda, Minutes, Signature or Payslip demo from Ops Studio.",
      "Enter the fields requested for the selected mode: meeting details and timed topics, discussion/decision/action notes, signature contact details, or sample pay values.",
      "For an agenda, use a positive duration from 1 to 480 minutes per topic and review the calculated total; for minutes, check each action item's owner, task and due date.",
      "Inspect the generated text or HTML output and correct names, dates, links and other details before copying or printing it.",
      "Use Payslip demo only as an illustrative example; verify local payroll, tax and statutory requirements with the appropriate payroll process."
    ]
  }
};

function toolSpecificGuidanceBase(tool: ToolMeta): ToolSpecificGuidance {
  const id = tool.id.toLowerCase();
  const name = tool.name.toLowerCase();
  const category = tool.category;
  const studioGuidance = STUDIO_TASK_GUIDANCE[id];
  if (studioGuidance) return studioGuidance;

  if (category === "celebrations" && id.endsWith("-page-generator")) {
    return {
      source: "operation-specific",
      overview: "This Celebration Page Generator creates a standalone HTML programme page for the selected occasion. It combines the title, honoree, host, message, optional event date and venue, details and a line-by-line schedule into a themed page with a responsive layout. It does not host the page or publish it to a public URL.",
      example: "Choose the occasion-specific Page Generator, enter the title and recipient, add the date, time zone and venue where relevant, then write the main message. Add one programme item per line when there is a schedule. Inspect the in-tool HTML preview on a narrow and wide screen, then download the HTML page or copy the text version.",
      validation: "The title is limited to 120 characters, honoree and host to 100 each, location to 180, and the main message and extra details to 3,000 each. The exported HTML escapes user-provided text. A downloaded HTML file is a local deliverable; hosting, a shareable public link, guest responses and calendar invitations are not provided by this generator.",
    };
  }
  if (category === "celebrations" && id.endsWith("-interactive-card")) {
    return {
      source: "operation-specific",
      overview: "This Interactive Celebration Card exports a themed greeting card with a front message and a second message panel that the recipient opens with an in-page button. It is a self-contained HTML card, not a hosted card or a messaging service.",
      example: "Enter the card title, the person being celebrated and your greeting, then write the text that should appear inside the card. Choose one of the available visual themes, use the preview to test the Open your card button, and download the HTML file before sharing it through a channel you control.",
      validation: "The reveal button only changes the hidden message panel in the exported page. The main message is limited to 3,000 characters. User text is HTML-escaped before it is inserted into the document. The export does not send a message, track whether it was opened, host the card online or collect a response.",
    };
  }
  if (category === "celebrations" && id.endsWith("-invitation-generator")) {
    return {
      source: "operation-specific",
      overview: "This Invitation Generator prepares a themed HTML invitation and a copyable text version. The invitation can include the event date and local time, venue, host, honoree, RSVP contact or link, reply deadline and dress code. It prepares the invitation only; it does not deliver invitations or manage guest responses.",
      example: "Enter the event details, select the correct IANA time zone for the date and time, then add either a usable RSVP contact or a complete HTTP/HTTPS RSVP link. Set a reply-by date and check the rendered invitation and destination link before downloading the HTML or copying its text.",
      validation: "The event date/time must be a real local time in the chosen IANA time zone; clock-change times that do not exist or occur twice are rejected. An RSVP link must use HTTP or HTTPS and cannot include embedded credentials. At least an RSVP link or contact method and a reply-by value are required for the invitation workflow. The tool does not send email/SMS, verify that a link is still live, track responses or maintain a guest list.",
    };
  }
  if (category === "celebrations" && id.endsWith("-countdown")) {
    return {
      source: "operation-specific",
      overview: "This Celebration Countdown calculates the time remaining until the event date and time using the selected time zone. The tool updates the days, hours, minutes and seconds while the countdown screen is open, and the exported HTML page contains its own local countdown script.",
      example: "Enter the occasion title, event date and local time, then confirm the IANA time-zone value. Compare the displayed countdown with a trusted clock in the same zone. Preview and download the HTML when you want a countdown page that can be opened separately.",
      validation: "A valid date, time and IANA time zone are required. Nonexistent or repeated local times around daylight-saving transitions are rejected instead of being guessed. The countdown reaches zero when the target instant passes; it does not send reminders, run in the background after the page is closed, create calendar events or notify guests.",
    };
  }
  if (category === "celebrations" && id.endsWith("-memory-page")) {
    return {
      source: "operation-specific",
      overview: "This Memory Page creates a themed, standalone HTML page for written memories and an optional photo gallery. It embeds supported photos into the exported document so they can appear without a separate remote image host.",
      example: "Write the title and memory note, select up to eight JPG, PNG, WebP or AVIF images, and inspect the gallery in the preview. Check the images and text before downloading the HTML page or copying the text-only version.",
      validation: "The photo picker accepts JPG, PNG, WebP and AVIF files, with a 2 MB per-image limit and an 8 MB total selection limit. The export includes at most eight safe image data URLs; SVG and other formats are not accepted. Keep a separate copy of the original photos because the HTML export is a new file, not a backup or photo-library upload.",
    };
  }
  if (category === "celebrations" && id.endsWith("-reveal-page")) {
    return {
      source: "operation-specific",
      overview: "This Reveal Page builds a themed HTML page where a visitor selects Reveal the message to display a hidden note. It is suitable for a planned announcement, personal message or occasion reveal; it does not deliver the reveal at a scheduled time or notify a recipient.",
      example: "Add a title and introductory message, write the exact content to keep hidden, and use the preview to press Reveal the message. Download the HTML page only after confirming that the hidden text and opening text are correct.",
      validation: "The revealed content is included in the exported HTML and becomes visible when the page button is activated; it is not encrypted or access-controlled. User-provided text is escaped before HTML generation. Do not put passwords, private credentials or information that must remain secret into a reveal page.",
    };
  }
  if (category === "celebrations" && id.endsWith("-quiz-generator")) {
    return {
      source: "operation-specific",
      overview: "This Celebration Quiz Generator creates a small multiple-choice quiz in a standalone HTML page. It uses the question and answer choices you supply, marks one exact choice as correct, and gives immediate Correct or Try again feedback when a visitor selects an answer.",
      example: "Enter a title and short introduction, write one question, then add between two and six choices with one choice per line. Enter the correct answer so it matches one of those choices, and test both a correct and incorrect selection in the preview before exporting the HTML.",
      validation: "The quiz requires a non-empty question, two to six non-empty choices and a correct answer that matches one choice (case-insensitive). The generated page grades only that single question locally; it does not store scores, identify participants, collect submissions, randomize questions or provide a multi-question quiz engine.",
    };
  }
  if (category === "celebrations" && id.endsWith("-surprise-page")) {
    return {
      source: "operation-specific",
      overview: "This Surprise Page creates a themed HTML page with an introductory message and a button that opens the surprise content. The exported page contains the surprise text and reveals it when the visitor activates the button; it is not a scheduled delivery or private messaging service.",
      example: "Enter the occasion title, a short introduction and the exact surprise message. Test Open your surprise in the preview, confirm that the correct text appears, and download the HTML page for sharing through a channel you choose.",
      validation: "A missing reveal message is reported as a quality check. The surprise text is present in the generated HTML even while its panel is hidden, so the file should not be treated as confidential or encrypted. Review the final exported page before sending it to the intended recipient.",
    };
  }
  if (category === "creators" && id.endsWith("-content-calendar")) {
    return {
      source: "operation-specific",
      overview: "This creator-platform calendar turns a campaign topic and goal into a dated publishing plan. It uses the start date, requested post count, selected weekdays and a comma-separated format mix to rotate platform-specific themes and calls to action. It is a planning output only; it does not connect to a social account, schedule posts with a provider or publish content.",
      example: "Enter the brand or creator name, campaign topic, goal and start date. Choose between one and thirty posts, list the weekdays you intend to publish, and enter the formats you want rotated through the plan. Review every generated date, theme, format and call to action before transferring the plan into the platform or scheduler you actually use.",
      validation: "Use a real calendar date and valid weekday names such as Mon, Wed and Fri. Invalid dates or day names are rejected; repeated weekdays are deduplicated. Format labels are planning inputs, not a live check of current platform capabilities. Confirm the selected time zone, platform limits and audience evidence separately; enV does not schedule or publish these posts.",
    };
  }
  if (category === "creators" && id.endsWith("-content-planner")) {
    return {
      source: "operation-specific",
      overview: "This creator-platform planner generates a set of content ideas from the brand, topic, target audience, goal, number of ideas and selected editorial pillar. It combines platform-oriented themes with a suggested format, opening angle and call to action; it does not create a dated posting calendar.",
      example: "Name the brand or creator, describe the topic and audience, choose the goal and editorial pillar, then request a manageable batch of ideas. Review the concept, proposed format, opening angle and call to action for each idea, and rewrite any suggestion that is not supported by your actual experience or evidence.",
      validation: "The planner generates ideas from supplied context and built-in editorial patterns. It does not read channel analytics, verify factual claims, check current platform policy, connect to an account, schedule posts or publish content. Confirm any statistics, product claims, rights and platform-specific limits before use.",
    };
  }
  if (category === "creators" && id.endsWith("-posting-time-helper")) {
    return {
      source: "operation-specific",
      overview: "This helper ranks posting windows from audience-activity scores that you enter from a platform's own analytics. It is intentionally evidence-led: without supplied activity data it explains how to collect comparable observations instead of inventing a universal best posting time.",
      example: "Choose the audience time-zone label and optimisation goal. From the platform's native analytics, enter one observation per line using the format Day HH:mm = score, such as Mon 18:00 = 42. Compare the highest-ranked windows with the same reporting period and test them using comparable posts.",
      validation: "The helper validates day names, clock times and duplicate day/time entries, then ranks up to the three highest scores you supplied. It does not fetch audience analytics, validate the time-zone label against a provider, predict engagement, schedule posts or guarantee results. Use a consistent activity measure and confirm daylight-saving/time-zone interpretation before applying a window.",
    };
  }
  if (id === "percentage-calculator") {
    return {
      source: "operation-specific",
      overview: "Use this calculator when you need to express one value as a percentage of another, or when you are comparing a value with a starting amount. Read the direction of each field carefully: a percentage of a number, the percentage represented by a part, and a percentage increase or decrease are related calculations but answer different questions.",
      example: "For a simple check, use a small part and a known whole, calculate the share independently, and compare it with the displayed percentage. For increase or decrease work, identify the starting value before comparing the change; do not substitute the ending value as the base unless that is what the question asks.",
      validation: "Check the denominator or starting amount and the meaning of each percentage field. A zero denominator cannot produce a meaningful share, and percentage change depends on the original value.",
    };
  }
  if (id === "percentage-change-calculator" || /percentage change/.test(name)) {
    return {
      source: "operation-specific",
      overview: "This guide is for comparing a starting value with a new value and expressing the difference relative to the starting value. The sign matters: a positive percentage indicates an increase under the usual new-minus-original convention, while a negative value indicates a decrease.",
      example: "Test with an easy pair whose relationship you already know, then reverse the two values. The direction should change when the original and new values are switched; this is a useful check that the correct base value was used.",
      validation: "Confirm which input is the original value and which is the new value. The percentage-change calculation is undefined when the original value is zero, and the sign should be interpreted alongside the direction of the change.",
    };
  }
  if (id === "json-formatter" || id === "json-validator" || id === "json-minifier" || /json (formatter|validator|minifier)/.test(name)) {
    return {
      source: "operation-specific",
      overview: "This workflow is for working with JSON as structured data. Formatting changes whitespace and indentation to make the structure easier to read; validation checks whether the input follows JSON syntax; minification removes unnecessary whitespace. These operations do not guarantee that the data matches an application's business schema.",
      example: 'Begin with a small JSON object such as {"name":"Ada","active":true}. Compare the formatted and compact representations, then deliberately remove a quote or comma to see how the validator reports malformed syntax. Use a harmless sample rather than a production payload containing secrets.',
      validation: "JSON has stricter syntax than JavaScript: property names and strings use double quotes, and comments and trailing commas are not valid standard JSON. After syntax validation, check required fields and value types separately against the receiving application's schema.",
    };
  }
  if (id === "word-counter" || /word counter/.test(name)) {
    return {
      source: "operation-specific",
      overview: "The Word Counter updates counts for words, characters, sentences, and paragraphs as text is entered. It is useful for checking writing length, content limits, and the overall size of a passage before submission or publication.",
      example: "Paste a short sample containing two sentences and a blank line, then add or remove a word and watch which totals change. This helps you understand how the current counter treats spaces and paragraph breaks before using it on a longer document.",
      validation: "Counting conventions can differ for hyphenated words, abbreviations, emojis, and languages that do not separate words with spaces. Use the destination platform's own count where a strict character or word limit determines acceptance.",
    };
  }
  if (id === "image-compressor" || /image compressor/.test(name)) {
    return {
      source: "operation-specific",
      overview: "Use this tool to reduce the file size of a compatible image while balancing the resulting visual quality. Compression is useful for web pages, uploads, sharing, and storage when the image must remain recognisable at its intended display size.",
      example: "Keep the original, then process a copy of a compatible JPEG, PNG, or WebP image using the controls displayed by the tool. Compare the original and compressed previews at the same zoom level and compare the resulting file sizes before deciding which version is suitable.",
      validation: "Smaller files can show visible artifacts, soften details, alter transparency behavior, or change metadata depending on the format and selected settings. Do not assume that every format supports the same quality controls or that a target size can always be reached without unacceptable loss.",
    };
  }
  if (id === "image-resizer" || /image resizer/.test(name)) {
    return {
      source: "operation-specific",
      overview: "This tool changes image dimensions for a target use such as a web asset, profile image, document, or print layout. The important choice is whether the image should fit within a bound, fill a frame, or be resized to exact dimensions.",
      example: "Use a copy of an image with a known width and height, request a smaller output, and check both dimensions after processing. If the interface offers fit or fill modes, compare whether the whole image remains visible or whether cropping is introduced.",
      validation: "Confirm output width, height, units, aspect ratio, and crop behavior. Upscaling cannot recover detail absent from the original, and physical print units depend on the intended resolution or DPI setting where one is provided.",
    };
  }
  if (id === "qr-generator" || /qr code generator/.test(name)) {
    return {
      source: "operation-specific",
      overview: "The QR Code Generator encodes text or a URL into a QR image that a compatible camera or scanner can read. It is suited to sharing a web destination or short piece of information without requiring people to type it manually.",
      example: "Generate a code from a non-sensitive URL, download the PNG, and scan that downloaded image with a phone camera. Confirm that the decoded destination exactly matches the intended address before placing the code on a poster, label, presentation, or website.",
      validation: "A QR image can be visually correct while encoding the wrong payload. Test the downloaded file—not only the preview—and check contrast, margin, print size, and scan reliability before wider distribution. Do not encode confidential secrets in a publicly visible code.",
    };
  }
  if (id === "password-generator" || /password generator/.test(name)) {
    return {
      source: "operation-specific",
      overview: "This tool generates a password using the length and character options exposed by its interface. The result should be unique to the account or service where it will be used, and the options should reflect the receiving service's password requirements.",
      example: "Choose a length and character set accepted by your target service, generate a candidate, and verify that it meets the service's documented rules. Store the accepted password in a trusted password manager rather than reusing it across accounts.",
      validation: "Check the requested length and included character types, and confirm that the generated value meets the destination's restrictions. Do not share generated passwords in screenshots, documents, support tickets, or chat messages.",
    };
  }
  if (id === "regex-tester" || /regex tester/.test(name)) {
    return {
      source: "operation-specific",
      overview: "The Regex Tester evaluates a JavaScript regular expression against sample text and lists matches. It is intended for experimentation and debugging before a pattern is used in search, validation, extraction, or replacement logic.",
      example: "Start with a short sample whose expected matches you can identify by inspection, then try a boundary case and a non-matching string. Add flags only when the field supports them and compare the actual match list with the expected result.",
      validation: "Regular-expression syntax differs across programming languages and engines. A pattern that works in JavaScript may behave differently in another environment; verify escaping, flags, Unicode handling, and performance before using it on large or untrusted input.",
    };
  }
  if (id === "uuid-generator" || /uuid generator/.test(name)) {
    return {
      source: "operation-specific",
      overview: "The UUID Generator creates version 4 UUID identifiers locally. UUIDs are useful as identifiers in test data, application records, and workflows that need a practically unique value, but generating one does not register it with another system.",
      example: "Generate a small number of values and check that each follows the UUID v4 structure and is distinct from the other values shown. Then confirm the database or API that will receive the identifier accepts that representation.",
      validation: "Do not confuse identifier uniqueness with authentication or secrecy. A UUID is not a substitute for a purpose-built credential, and the destination system may impose additional rules about storage, uniqueness, or ownership.",
    };
  }
  if (id === "unix-timestamp-converter" || /timestamp converter/.test(name) || /unix time/.test(name)) {
    return {
      source: "operation-specific",
      overview: "This converter helps translate between Unix timestamps and human-readable dates. The critical details are the timestamp unit, the time zone used for display, and whether the value represents seconds, milliseconds, or another format accepted by the interface.",
      example: "Use a known date and convert it to the available timestamp representation, then convert that result back. If the page exposes a time-zone selector, check the same instant in two time zones and distinguish a changed clock display from a changed instant.",
      validation: "A seconds-versus-milliseconds mistake can shift a timestamp by orders of magnitude. Confirm the source unit and time zone before using a converted time for logs, deadlines, scheduled jobs, or incident analysis.",
    };
  }
  if (id === "invoice-generator" || /invoice generator/.test(name)) {
    return {
      source: "operation-specific",
      overview: "This tool creates a printable invoice from the business details and line items provided in its form. It can help prepare a document for review or delivery, but the generated page should be checked against the real transaction and the requirements that apply to the business.",
      example: "Prepare a draft with fictional or non-sensitive sample details, add a small number of line items, and review the rendered totals and printable layout. When using real transaction data, replace the sample values carefully and verify the document before sending it.",
      validation: "Confirm legal business names, invoice identifiers, dates, quantities, currency, tax treatment, discounts, totals, payment terms, and contact information. Do not assume tax compliance, payment collection, or accounting-system registration unless the implementation explicitly provides it.",
    };
  }
  if (id === "bmi-calculator" || /bmi calculator/.test(name)) {
    return {
      source: "operation-specific",
      overview: "The BMI Calculator estimates body mass index from height and weight and may display adult reference categories. BMI is a screening measure based on a simple ratio; it does not directly measure body fat or diagnose an individual's health.",
      example: "Enter a height and weight measured in the units requested by the form, then check that the displayed value changes sensibly if one measurement is adjusted. Confirm the units before comparing the number with published reference ranges.",
      validation: "BMI uses weight divided by height squared when expressed in kilograms and metres. Adult category references are not interpreted the same way for children and adolescents, and the result should be discussed with a qualified clinician when making health decisions.",
    };
  }
  if (id === "video-to-mp4" || id === "video-to-mp3" || /video to (mp4|mp3)/.test(name)) {
    return {
      source: "operation-specific",
      overview: "This media conversion workflow uses a local video file as input and relies on the configured enV media processor when that service is available. The selected output determines whether the resulting file retains video or is converted to audio-only content.",
      example: "Start with a short, non-sensitive file in a format accepted by the active form. Run the conversion, then open the resulting file and verify its duration, playback, audio synchronization where applicable, and actual output extension before using it elsewhere.",
      validation: "The catalogue states that the enV FFmpeg media processor must be configured for this workflow. Support depends on the source codec, available service, file size, and output options; do not assume that every upload or codec is accepted.",
    };
  }
  if (id === "youtube-video-downloader" || /youtube video downloader/.test(name)) {
    return {
      source: "operation-specific",
      overview: "This tool describes a URL-based media workflow for YouTube when a compliant enV media-processing service is available. Availability depends on the configured service and source restrictions, not just on whether a URL opens in a browser.",
      example: "Use only a public URL for content you are authorized to access and process. Submit it through the active form, follow the service response, and verify any returned media before saving or using it.",
      validation: "The catalogue explicitly conditions this tool on a compliant media-processing service. It may not work when the source blocks access or service support is unavailable. Respect copyright, platform terms, and rights-holder permissions.",
    };
  }
  if (id === "invoice-generator" || /receipt generator|quotation generator/.test(name)) {
    return {
      source: "operation-specific",
      overview: "This business-document workflow creates a printable record or quote from the details entered in the form. Treat it as a draft until its figures and wording have been reviewed against the underlying sale or transaction.",
      example: "Use a small example with a clear quantity and unit price, then verify the displayed line amount and overall total before substituting verified business details.",
      validation: "Review identifiers, dates, currency, item descriptions, taxes, discounts, terms and totals. A generated document does not itself prove a payment occurred or a transaction was recorded in an accounting system.",
    };
  }
  if (/json to csv|csv to json|json to yaml|yaml to json|json to xml|xml to json/.test(name) || /json.*(csv|yaml|xml)|(csv|yaml|xml).*json/.test(id)) {
    return {
      source: "operation-specific",
      overview: "This tool converts structured data between the formats named in its title and description. The receiving format has its own rules for field names, values, arrays, nesting, quoting, and escaping, so conversion may require reviewing how the original structure is represented.",
      example: "Start with a small sample containing more than one record and at least one value that needs quoting, such as text with a comma. Convert the sample, then inspect the output and convert it back where the workflow supports a reverse operation.",
      validation: "Check nested structures, null or missing values, escaping, delimiter choices, and data types. Some target formats cannot represent every source structure identically, so use the output schema expected by the consuming system.",
    };
  }
  if (/contrast/.test(name) || /contrast/.test(id)) {
    return {
      source: "operation-specific",
      overview: "This tool supports evaluation of contrast or colour relationships for a specific design or accessibility task. The result should be interpreted against the actual foreground/background pair, display conditions, and criteria exposed by the interface.",
      example: "Test the intended text colour against the real background colour rather than against a different nearby shade. Compare the result with the criterion your product or project is required to meet and review large text and other element types separately if the interface distinguishes them.",
      validation: "A contrast result covers only the colour combination and measurement method tested. It does not by itself establish that an entire page meets accessibility requirements; review focus, semantics, labels, structure, and interactive states separately.",
    };
  }
  if (/meta tag|serp|sitemap|robots.txt|structured data|schema generator/.test(name) || /meta-tags|serp|sitemap|robots|schema/.test(id)) {
    return {
      source: "operation-specific",
      overview: "This SEO utility prepares or previews a specific search-related page element, such as metadata, crawl guidance, a sitemap, or structured data. Treat generated output as an implementation aid and confirm that it accurately describes the deployed page.",
      example: "Use a draft page title, canonical URL, and accurate page description, then inspect the generated result before placing it on the site. After deployment, validate the live URL using the relevant search engine's current inspection or testing tools.",
      validation: "Check canonical URLs, escaping, robots directives, schema types, required fields, and the relationship between markup and visible page content. Valid markup does not guarantee crawling, indexing, a rich result, or a particular search ranking.",
    };
  }

  if (id === "qr-payload-inspector" || /qr & barcode reader/.test(name)) {
    return {
      source: "operation-specific",
      overview: "The QR & Barcode Reader decodes QR codes and supported 1D/2D barcode formats from a live camera stream or an image you select. Decoding runs in the browser on this device; it does not submit the decoded value to a remote recognition service.",
      example: "Choose Start camera on a secure page, grant camera permission, and hold a complete code inside the preview. To scan a still image instead, upload an image with the full symbol visible, then inspect the decoded format and payload before opening a link or copying the result.",
      validation: "The image-upload path rejects non-image files and images larger than 15 MB. Camera access requires HTTPS or localhost and browser permission. A camera may not expose torch or zoom controls, and a blurred, cropped or low-contrast symbol may not decode. Check the actual URL, Wi-Fi, contact or other payload before acting on it.",
    };
  }
  if (id === "zip-any-file") {
    return {
      source: "operation-specific",
      overview: "Zip any file has two separate workflows: create a ZIP from selected files or folders, and extract a ZIP into a destination folder. It streams archive data when the browser exposes file-system save and directory pickers, and otherwise uses bounded browser-memory downloads.",
      example: "For compression, add the files or folder, choose a ZIP name and compression level, then create the archive and verify the downloaded or saved ZIP. For extraction, select the archive, choose a destination folder when the browser offers one, and check the resulting file paths and names.",
      validation: "The archive path validator rejects absolute paths, drive-prefixed paths, parent-directory traversal and unsafe names. Extraction is limited to 100,000 entries and 100 GB of declared expanded data, and blocks very high compression ratios for entries of at least 1 GB. Without direct file saving, browser buffering is limited to 256 MB; without a directory picker, browser extraction is limited to one file within that buffer. These are browser limits, not universal ZIP-format limits.",
    };
  }
  if (id === "file-to-txt") {
    return {
      source: "operation-specific",
      overview: "File to TXT Converter lets you enter plain text or extract readable text locally from supported text files, DOCX documents and selectable-text PDFs, then download a UTF-8 TXT file. The PDF extraction path does not perform OCR.",
      example: "Type or paste text into Enter plain text and choose Convert, or select a supported text, Markdown, CSV, TSV, JSON, XML, YAML, HTML, DOCX or PDF file. Review the extracted preview, then download the TXT file. Use a non-sensitive sample first when the source format is unfamiliar.",
      validation: "Selected files are limited to 200 MB and extracted TXT output to 32 MB. HTML extraction removes script, style, noscript and template elements before collecting visible body text. DOCX and PDF extraction run locally; PDFs must contain selectable text, so scanned pages are not OCRed. Invalid UTF-8, empty readable content, unsupported formats and size-limit violations return an error. The preview is limited to the first 4,000 characters; download the TXT file for the complete result.",
    };
  }
  if (id === "file-organizer") {
    return {
      source: "operation-specific",
      overview: "File Organizer classifies the selected file set into folders such as Images, Audio, Video, Documents, Archives, Code and Other, based on each filename extension. It creates an organized ZIP copy; it does not move, rename or delete the originals on the device.",
      example: "Select several files or a folder, review the selected paths and sizes, then choose Organize copies into ZIP. Open the downloaded archive to confirm the generated type folders and file names before using it as an organized copy.",
      validation: "Grouping is based on the extension list in the current engine, not file-content inspection. Files with unknown extensions go to Other. Unsafe filename characters are replaced, and duplicate output paths receive a numbered name. The originals remain unchanged; the result is an exported ZIP rather than a reorganization of the source folder.",
    };
  }
  if (id === "batch-file-renamer") {
    return {
      source: "operation-specific",
      overview: "Batch File Renamer previews a numbered name for each selected file using a prefix, suffix, literal find-and-replace text and a starting number. It exports the renamed copies in a ZIP instead of modifying the original files in place.",
      example: "Select a group of files, set a prefix or suffix, enter exact text to find and its replacement, then set the first sequence number. Review the before-and-after list, resolve any duplicate output names, and export the renamed ZIP.",
      validation: "The replacement is a literal string operation on the filename stem, not a regular expression. The current preview adds a three-digit sequence before each resulting name. The export is disabled when two planned output names collide. Invalid filename characters and trailing dots or spaces are sanitized, and the original selected files are not changed.",
    };
  }
  if (id === "duplicate-file-finder") {
    return {
      source: "operation-specific",
      overview: "Duplicate File Finder first groups selected files by byte size, then calculates SHA-256 digests for the same-size candidates. It reports a duplicate only when the content digests match; matching filenames alone are not considered proof.",
      example: "Select at least two files or a folder, run Find identical files, and inspect each reported group with its relative path, byte size and SHA-256 digest. Confirm that the files are safe to remove using your own backup and retention rules; the tool does not delete them.",
      validation: "Each candidate file must be no larger than 64 MB for browser SHA-256 verification. Files above that per-file limit cause verification to stop with an explicit error rather than being labelled duplicates. Different-size files are excluded before hashing, which is safe for byte-identical duplicates because identical files have the same size.",
    };
  }
  if (id === "folder-size-analyzer") {
    return {
      source: "operation-specific",
      overview: "Folder Size Analyzer reads a selected file set and reports its file count, combined byte size, extension/type breakdown and the ten largest files. It analyses only the folder or files you explicitly select; it is not a background scan of the entire device storage.",
      example: "Choose a folder when the browser supports a directory picker, or select a folder through the file input fallback. Run Analyze storage, compare the per-type totals, and use the largest-file list to identify which selected items account for the most space.",
      validation: "The report uses the browser-provided File objects and their sizes. It does not infer compressed disk usage, hidden files, system folders or data outside the selected set. The tool only reads the selected files and does not delete or move them.",
    };
  }
  if (id === "file-search") {
    return {
      source: "operation-specific",
      overview: "File Search looks for a case-insensitive phrase in selected filenames and in the contents of supported text-like files. Text hits include the relative file path and one-based line number so you can locate the matching line in the original file.",
      example: "Select files or a folder, enter a distinctive non-sensitive word or phrase, and run Search. Check whether each result is a filename match or a path-and-line match, then open the source file to review the full surrounding context.",
      validation: "Content search is limited to recognized text-like extensions or files whose MIME type starts with text/. Files over 8 MB are skipped for content scanning, although their filenames can still match. Each displayed matching line is trimmed to 240 characters; the report is a locator, not a full-text export.",
    };
  }
  if (id === "file-compare") {
    return {
      source: "operation-specific",
      overview: "File & Folder Compare compares two selected file sets by relative path. It reports paths present only on one side as added or removed, identifies different-size files as changed, and uses SHA-256 to distinguish same-size files with identical or different content.",
      example: "Choose the first folder and the second folder, check that their relative paths represent the two versions you intend to compare, then select Compare sets. Review the added, removed, changed, same and unverified rows before deciding which version should be retained.",
      validation: "Files with the same relative path but different sizes are classified as changed without hashing. Same-size files are compared by SHA-256 only up to 64 MB per file; larger same-size files are reported as unverified, not as identical. The comparison is read-only and does not synchronize or overwrite either folder.",
    };
  }
  if (id === "a-book") {
    return {
      source: "operation-specific",
      overview: "A book is a private on-device notes and document workspace. It stores notes, attachments and revision history in a browser IndexedDB database, with a separate local database name for the guest library and each signed-in profile. The tool also provides local PDF reading and page operations.",
      example: "Create a notebook note, add tags and attachments, then reopen the tool to confirm the local library persists. Use the archive export or import controls when you need to move a library deliberately, and test PDF extraction or page operations with a non-sensitive sample document first.",
      validation: "The local database requires IndexedDB support and available device storage. The source enforces limits on note text, local records and attachments, so an import can be rejected when it exceeds a quota. Clearing browser site data, using a different browser profile or changing devices can make the local library unavailable; the local database is not a cloud-sync guarantee.",
    };
  }
  if (id === "song-metadata-analyzer" || id === "audio-analyze-studio" || /ai music data sandbox/.test(name)) {
    return {
      source: "operation-specific",
      overview: "AI Music Data Sandbox is a local music-record workspace for organizing audio files with human-reviewed genre, language, mood, vocal, instrument, license and descriptive tags. Its audio-analysis step uses browser audio decoding and a worker to estimate tempo and key and report signal measurements; the inspected implementation does not call a hosted AI model for this analysis.",
      example: "Create a collection, import a ZIP containing supported audio records and any paired .lyrics.txt or .tags.json files, then review each track and its license status. Run analysis on a short, non-sensitive track, compare measured signal information with your own listening, and edit or confirm tags before exporting a master or training package.",
      validation: "The current sandbox limits an import batch to 50 songs, 600 ZIP entries, 80 MB per package and 160 MB expanded content; individual audio files are limited to 40 MB. Local audio analysis needs at least three seconds of readable audio, samples up to 45 seconds, and can reject a decode budget above 80 MB. Estimated tempo or key must not overwrite reviewed manual values, and an analysis marked unavailable is not evidence that a musical property is absent.",
    };
  }
  if (id === "scene-studio") {
    return {
      source: "operation-specific",
      overview: "Scene Studio is a local-first workspace for building structured 1D, 2D and 3D animated scenes. Its Director reads the requested spatial dimension separately from the requested art treatment: a user can ask for a 3D ink drawing, a 2D pencil animation or a 1D pencil graph without one choice silently overriding the other. 1D suppresses fills and keeps linework, 2D uses orthographic framing, and 3D keeps perspective and spatial depth. The Director also creates screen-space title and lower-third overlays for mixed scenes. Validate a scene, preview movement and camera work, add captions and supported audio, attach local files, save a reusable project bundle and export MP4 where the browser supports it. Its 1,319-model GLB catalogue is an internal engine resource, not an editor panel. People are not catalogue models: authored scenes use character-kit character layers and the Director uses character objects, which are the same kit person standing in the 3D world; the only 3D human is a model the user uploads. The built-in Director derives prompt vocabulary from catalogue model names and tags, assigns matching models to animals, plants, furniture, props and scenery, and lets Babylon try those GLBs before the procedural builders. Only assets referenced by the scene are fetched on demand. Physics is full-scene: once any 3D object is dynamic, every solid object, catalogue model (collider measured from its own GLB), character and placed scatter model collides with its natural material, and 2D character/animal/svg layers can fall, bounce and land on each other and the picture edges.",
      example: "Start with the built-in instruction prompt and ask an AI assistant for one JSON scene, or describe the scene to the built-in Director. Paste or generate the scene, validate it and use the plain-language fix hints. The AI instruction builder supplies matching catalogue IDs for an external assistant to place in scene JSON; the built-in Director now selects models across all matching catalogue categories. Add local image or audio files when the scene references them, build the preview, inspect frames, save the project bundle and export MP4. Play the exported file separately to verify duration, framing, captions and sound.",
      validation: "The shared scene format is version 1.1, schema revision 3, DRAFT and still awaits product approval. The internal catalogue contains 1,319 converted GLB models (nature/environment; the 6 human library models were removed in favour of the character kit, so saved scenes naming library/people_human_* fall back to the built-in character builder); model files are committed in the repository but fetched on first use from a version-pinned GitHub raw URL, not bundled in the web application. Downloads are checked for GLB 2.0 magic, version and declared length, then source bytes are retained in a 64 MiB / 8-entry LRU cache; this does not bound decoded Babylon mesh memory. A failed model download or import can show a stand-in and a note rather than fail the whole scene. The built-in Director is deterministic rules, not a trained model. MP4 export requires browser WebCodecs/H.264 support and sufficient GPU/memory; 3D rendering requires WebGL. Unit and encoder tests do not prove a real Babylon model import-to-MP4 render on every device, so inspect previews and exported files on target devices. Android Kotlin and iOS Swift provide reader/conformance layers, not complete native editing screens, 3D renderers or video export.",
    };
  }
  if (id === "camera-studio") {
    return {
      source: "operation-specific",
      overview: "Camera Studio is a browser capture workspace for taking photos and recording video from the device camera. Its controls include front/rear camera selection, supported capture quality and frame-rate settings, timer and grid options, and hardware-dependent torch, zoom and exposure controls; dual-camera mode is available only when the device exposes a usable second camera.",
      example: "Open the tool in a secure browser context, grant camera permission, choose the front or rear camera, and take a test photo before recording. Check the captured item in the in-tool gallery and save or recover the recording using the controls the current browser exposes.",
      validation: "Camera and microphone access require browser permission and a secure context such as HTTPS. Hardware controls are conditional on the camera capabilities reported by the device, and supported video MIME types vary by browser. If another app holds the camera, permissions are denied or the device cannot provide the requested settings, follow the displayed error instead of assuming a capture was saved.",
    };
  }
  const engine = tool.engine;
  const registeredCalculator = registeredCalculatorGuidance(tool);
  if (registeredCalculator) return registeredCalculator;

  if (engine.type === "calculator") {
    return {
      source: "engine-specific",
      overview: "Use the fields to model the calculation you need. Check input units, assumptions, zero values, and expected precision before relying on the result.",
      example: "Choose a small test case for which you can estimate or independently calculate the expected result. Run it once, compare the output with that reference, and only then use more complex values.",
      validation: "Check sign, units, decimal precision, zero values, and boundary cases. Use any formula or assumption note published with this tool, and do not infer precision or financial terms that the interface does not display.",
    };
  }
  if (engine.type === "converter") {
    return {
      source: "engine-specific",
      overview: "Use this converter when you need to move a value between supported units or formats. The choices shown on the page define the actual conversion pairs; do not assume an unlisted unit or format is supported.",
      example: "Convert a familiar value between two listed units and confirm that the displayed unit label accompanies the result. Repeat in the reverse direction when possible to check that the conversion is consistent.",
      validation: "Verify source and target unit selection, scale, sign, rounding, and precision. Keep the unit next to the number when copying the result because the number alone may be ambiguous.",
    };
  }
  if (engine.type === "image" || tool.category === "image" || tool.category === "photography") {
    return {
      source: "engine-specific",
      overview: "Choose image settings based on how the result will be displayed or printed. Compare a representative output against the original at the intended size.",
      example: "Use a duplicate of a small, representative image, process it with the available settings, then inspect the full-size output and compare its properties with the original.",
      validation: "Confirm dimensions, crop, format, transparency, colour appearance, and metadata behavior as relevant to the selected operation. Keep the original until the output has been inspected.",
    };
  }
  if (engine.type === "text" || engine.type === "codec" || engine.type === "developer") {
    return {
      source: "engine-specific",
      overview: "Start with a small, representative input, apply the operation provided by the tool, and validate the output in the format or system that will consume it.",
      example: "Create a small sample containing a normal value and a boundary case, then run the operation on both. This makes it easier to distinguish a genuine formatting or conversion issue from malformed source input.",
      validation: "Pay particular attention to quoting, escaping, whitespace, character encoding, line endings, case sensitivity, and special characters. Preserve the original input until the output has passed downstream validation.",
    };
  }
  if (engine.type === "file-converter" || engine.type === "document" || engine.type === "document-backend" || engine.type === "pdf" || engine.type === "audio" || engine.type === "video") {
    return {
      source: "engine-specific",
      overview: "Select the source type, target format, and processing options exposed by the page. Do not assume a format or control is supported unless it is listed.",
      example: "Use a duplicate of a small file that meets the form's listed requirements. Process it once with the intended settings, then open the result in a viewer or player that supports the target format.",
      validation: "Check file type and extension, output size, playback or document rendering, completeness, and any relevant page order, dimensions, channels, or timing. An output file being present does not prove that its contents are correct.",
    };
  }
  if (engine.type === "qr" || engine.type === "barcode") {
    return {
      source: "engine-specific",
      overview: "Enter the exact payload and code type required for your use case, then verify that the generated code decodes to the intended value.",
      example: "Generate a code from a non-sensitive sample value and test it with the actual phone camera, scanner, or application that will be used in practice.",
      validation: "Verify the decoded payload exactly. Check code format, print size, quiet space, contrast, and the limits of the intended scanner before distributing the code.",
    };
  }
  if (engine.type === "url-media" || engine.type === "url-media-info") {
    return {
      source: "engine-specific",
      overview: "Processing depends on source reachability, provider rules, and the availability of any configured service. Test a supported URL before using a more consequential input.",
      example: "Use a test URL for content you are authorized to inspect, submit it through the form, and confirm that the returned output corresponds to the requested source.",
      validation: "A valid-looking URL does not guarantee that remote processing is allowed or available. Review service errors and follow content rights and platform terms.",
    };
  }
  if (engine.type === "security") {
    return {
      source: "engine-specific",
      overview: "Treat the specific security check shown here as one part of a review, not as a guarantee that an entire system is secure.",
      example: "Use a test value or non-production sample first, then compare the result with the security requirement you intend to satisfy.",
      validation: "Do not infer comprehensive protection from one passing check. Avoid exposing live credentials or secrets, and verify suitability for the destination system.",
    };
  }
  if (engine.type === "ai") {
    return {
      source: "engine-specific",
      overview: "The quality of generated output depends on the context and constraints supplied and on the configured service. Treat the result as a draft that needs review.",
      example: "Try one focused prompt with a clear task, intended audience, and constraints. Review the result, identify missing or unsupported points, and refine the request only where the tool supports it.",
      validation: "Review every factual claim and instruction before reuse. Avoid including sensitive source material unless the tool's processing notice permits it, and do not treat generated content as independently verified.",
    };
  }
  const categoryGuidance = CATEGORY_TASK_GUIDANCE[tool.category];
  if (categoryGuidance) {
    return {
      source: "category-guidance",
      overview: categoryGuidance.overview,
      example: categoryGuidance.example,
      validation: categoryGuidance.validation,
    };
  }
  const purpose = String(tool.description ?? "").trim();
  return {
    source: "catalogue-fallback",
    overview: purpose || ("Use " + tool.name + " for the task described by its current page. Check the visible controls and notices to confirm the operation available in this release."),
    example: "Start with a small, non-sensitive example that represents the task you need to complete. Use values or a source item whose expected result you can check, then review the output before trying a larger or more important input.",
    validation: "Confirm that the selected operation matches your task. Check required fields, units or formats, warnings, output completeness, and whether the result is suitable for the system or person that will receive it. Do not assume an input type or option is supported unless the current interface lists it.",
  };
}

function toolSpecificGuidance(tool: ToolMeta): ToolSpecificGuidance {
  return withCatalogueTask(tool, toolSpecificGuidanceBase(tool));
}

/** Describe which authored guidance layer supplies a tool guide's task-specific content. */
export function toolTaskGuidanceSource(tool: ToolMeta): ToolTaskGuidanceSource {
  return toolSpecificGuidanceBase(tool).source ?? "catalogue-fallback";
}

function engineLabel(tool: ToolMeta): string {
  switch (tool.engine.type) {
    case "calculator": return "Calculator";
    case "converter": return "Unit or value converter";
    case "file-converter": return "File converter";
    case "mime": return "File-type utility";
    case "security": return "Security utility";
    case "creator": return "Creator utility";
    case "business": return "Business utility";
    case "audio": return "Audio utility";
    case "network": return "Network utility";
    case "text": return "Text utility";
    case "generator": return "Generator";
    case "codec": return "Encoder or decoder";
    case "color": return "Color utility";
    case "qr": return "QR code utility";
    case "barcode": return "Barcode utility";
    case "image": return "Image utility";
    case "cssgen": return "CSS generator";
    case "mockup": return "Mockup generator";
    case "post": return "Post mockup";
    case "device": return "Device mockup";
    case "datetime": return "Date and time utility";
    case "seo": return "SEO utility";
    case "document": return "Document utility";
    case "document-backend": return "Document processing utility";
    case "pdf": return "PDF utility";
    case "ai": return "AI-assisted utility";
    case "video": return "Video utility";
    case "url-media": return "URL media processing utility";
    case "url-media-info": return "URL media information utility";
    case "developer": return tool.tags.includes("developer-studio") ? "Developer Studio workspace" : "Developer utility";
    case "custom": return "Custom utility";
  }
}

function engineOverview(tool: ToolMeta): string {
  switch (tool.engine.type) {
    case "calculator":
      return "This tool performs a numerical calculation. Its intended calculation is defined by the tool description, the fields shown in the interface, and any calculation note included below. The form's units and labels determine how values must be interpreted.";
    case "converter":
      return "This tool converts values using the registered " + tool.engine.system + " conversion system. The available conversion modes and supported units are the ones exposed by the interface; the system name alone does not imply support for every possible unit.";
    case "file-converter":
      return "This tool belongs to enV's file-conversion workflow. The actual accepted source types, output choices, and conversion controls are determined by the active form and its configured processing path.";
    case "mime":
      return "This tool works with file-type or MIME-related information. Treat file extensions and declared content types as clues rather than proof of a file's safety or true contents.";
    case "security":
      return "This security-focused tool performs the inspection or transformation described in its interface. Its result applies to that operation and should not be interpreted as a complete security assessment.";
    case "creator":
      return "This creator-focused workflow supports the specific calculation, preparation, or generation described above. Where the result is an estimate, it depends on the values and assumptions supplied to the form.";
    case "business":
      return "This business workflow creates or evaluates the specific business information described above. Confirm the source values and review any generated document or estimate before using it outside the tool.";
    case "audio":
      return "This audio workflow processes or analyzes audio according to the controls offered by the tool. Source compatibility, available processing options, and whether a connected service is needed depend on this specific operation.";
    case "network":
      return "This network utility performs the network-related lookup or calculation described by the tool. Results can depend on the available information, network access, and the environment from which the request is made.";
    case "text":
      return "This tool transforms, inspects, or generates text according to the operation described above. The treatment of whitespace, line breaks, punctuation, casing, and special characters depends on the specific operation.";
    case "generator":
      return "This generator creates output from the information and options available in its form. Generated output should be reviewed before it is published, submitted, or used as authoritative data.";
    case "codec":
      return "This tool encodes, decodes, or transforms data using the operation described in its interface. Encoding changes representation; it does not by itself encrypt data or make sensitive content secure.";
    case "color":
      return "This tool works with color values or visual color settings. Interpret values using the selected color model and inspect the rendered result when appearance matters.";
    case "qr":
      return "This tool creates or handles QR-code content. The encoded payload and any visual or export settings must be checked before the code is shared or printed.";
    case "barcode":
      return "This tool creates or handles barcode content. Supported standards, payload constraints, and export formats are determined by the active form and must match the intended scanner or downstream system.";
    case "image":
      return "This tool processes or analyzes images according to its available controls. The resulting dimensions, quality, transparency, metadata, and format depend on the operation and settings selected.";
    case "cssgen":
      return "This tool generates CSS or related styling output from the options it exposes. Review the generated declarations and test them in the target layout and browser environment before shipping them.";
    case "mockup":
    case "post":
    case "device":
      return "This tool produces a visual or interface mockup for demonstration or prototyping. Review all displayed content and retain the fictional or demonstration context when sharing the result.";
    case "datetime":
      return "This tool calculates or formats dates, times, time zones, timestamps, or durations according to the fields and units shown.";
    case "seo":
      return "This tool prepares or inspects SEO-related values or previews. Its output can help with implementation and validation, but it cannot guarantee how a search engine will crawl, index, display, or rank a page.";
    case "document":
    case "document-backend":
      return "This document workflow creates, reads, converts, or modifies document content as described by the tool. Supported formats and processing requirements are defined by the form and any service notice shown before processing.";
    case "pdf":
      return "This tool works with PDF or document pages according to its controls. Check page order, page count, rotation, and legibility in the output instead of relying only on a success message.";
    case "ai":
      return "This AI-assisted utility follows the operation described by the tool. The exact behavior depends on the exposed inputs and, where applicable, the configured model or service; generated content must be reviewed.";
    case "video":
      return "This tool processes or analyzes video according to the operation described above. Source compatibility, output details, processing time, and connected-service requirements depend on the available workflow.";
    case "url-media":
      return "This workflow accepts a media URL from a supported source when the configured processing path permits it. A valid URL does not guarantee that the source is accessible, that processing is available, or that reuse is authorized.";
    case "url-media-info":
      return "This workflow retrieves or interprets information about a media URL when the configured service and source allow it. Returned information can be incomplete or unavailable when the source restricts access.";
    case "developer":
      return tool.tags.includes("developer-studio")
        ? "This is a multi-mode Developer Studio workspace. Choose one of the modes listed in the Studio controls; the selected mode delegates to its corresponding registered operation. Inputs, outputs and processing behavior can vary by mode, so review the active mode's controls and limitations."
        : "This developer utility inspects, validates, formats, compares, or transforms technical input according to the operation shown. Confirm that the result is compatible with the language, protocol, or system where it will be used.";
    case "custom":
      return "This tool uses a dedicated workflow. The actual controls and behavior shown by its page are the authoritative reference for the current implementation.";
  }
}

function inputAdvice(tool: ToolMeta): string {
  switch (tool.engine.type) {
    case "calculator":
      return "Enter only the values requested by the calculator and follow every displayed unit label. Check whether the form expects a percentage, decimal fraction, rate, duration, or dimension before interpreting the result.";
    case "converter":
      return "Provide a source value and select the source and target units or mode exposed by the tool. Use the displayed unit choices rather than typing an unlisted unit into a field that expects a value.";
    case "file-converter":
    case "document":
    case "document-backend":
    case "pdf":
    case "image":
    case "audio":
    case "video":
      return "Use a source file or input type explicitly accepted by the form. Review the listed file types and options before processing, and keep an untouched source copy if the original must be preserved.";
    case "text":
    case "codec":
    case "developer":
      return "Enter or paste the value in the format requested by the tool. For structured data, confirm the expected syntax and preserve a separate copy of any original input that you may need to restore.";
    case "qr":
    case "barcode":
      return "Enter the exact payload or identifier required by the tool. Check the selected code type and any constraints explained by the form before generating the image.";
    case "url-media":
    case "url-media-info":
      return "Use a URL from a supported source and check that it is complete and accessible. A URL that opens in a browser may still be restricted to automated or third-party processing.";
    case "ai":
      return "Provide the context and constraints requested by the form. Do not include private information unless the tool's processing disclosure and your data-handling policy permit it.";
    default:
      return "Use the labels, help text, placeholders, and validation messages in the tool itself to identify required values and optional settings. Do not assume a field, format, or option exists unless the interface provides it.";
  }
}

function usageSteps(tool: ToolMeta): string[] {
  switch (tool.engine.type) {
    case "calculator":
      return [
        "Open the tool and read the field labels, units, and any assumptions shown beside the calculation.",
        "Enter the requested values and select any calculation options that the form actually provides.",
        "Review the result and any intermediate figures. Correct the inputs if a unit, sign, decimal, or percentage convention was misunderstood.",
        "Copy or record the result only after confirming that it answers the intended question.",
      ];
    case "converter":
      return [
        "Open the converter and identify the source value and source unit.",
        "Select the target unit or conversion mode from the options displayed by the tool.",
        "Enter the value and inspect the converted result, paying attention to units and rounding.",
        "Test a known value or an independent reference when the conversion will be used in a consequential workflow.",
      ];
    case "file-converter":
    case "document":
    case "document-backend":
    case "pdf":
    case "image":
    case "audio":
    case "video":
      return [
        "Open the tool and read its supported input types and processing notice.",
        "Choose or provide the source item using the control offered by the page.",
        "Set only the available output or processing options required for your task, then start the operation.",
        "Wait for the tool to report completion or an actionable error, then inspect the output before saving or sharing it.",
        "Keep the original source until you have verified that the output is complete and usable.",
      ];
    case "text":
    case "codec":
    case "developer":
      return [
        "Open the tool and read the accepted input format or syntax.",
        "Paste or enter the value you want to process, then choose the available operation or settings.",
        "Run the operation and review the complete output, including errors, whitespace, special characters, and formatting.",
        "Validate the result in the downstream application or protocol that will consume it.",
      ];
    case "qr":
    case "barcode":
      return [
        "Open the generator and choose the payload or code type that matches your use case.",
        "Enter the exact value that should be encoded and configure only the options provided.",
        "Generate the code, then scan it with a real device or the intended scanner.",
        "Confirm that the decoded value is correct before you print, distribute, or embed the code.",
      ];
    case "url-media":
    case "url-media-info":
      return [
        "Open the tool and review the supported sources and service notice.",
        "Enter a complete URL from an allowed source and select any available action or output options.",
        "Start the request and follow the status or error message returned by the page.",
        "Check the resulting file or information and confirm your rights to use the source content.",
      ];
    case "ai":
      return [
        "Read the tool's purpose and any disclosure about connected AI services before entering content.",
        "Provide the requested prompt, source text, or constraints in the fields shown.",
        "Run the operation and review the generated result for factual accuracy, relevance, tone, and missing context.",
        "Edit or verify the result before using it in a public, professional, academic, or consequential setting.",
      ];
    default:
      return [
        "Open the tool and confirm that its displayed purpose matches the task you want to complete.",
        "Read the field labels, examples, and notices to identify the required information.",
        "Enter the inputs and choose among the options actually available in the interface.",
        "Run the tool, inspect the complete result, and correct any validation errors reported by the page.",
        "Copy, download, or reuse the result only through the controls provided and after checking it.",
      ];
  }
}

function outputAdvice(tool: ToolMeta): string {
  switch (tool.engine.type) {
    case "calculator":
      return "The result is the calculation exposed by this tool for the supplied inputs and settings. If the form displays rounded values, intermediate values, or a formula note, use those details to understand the output; do not infer greater precision than is shown.";
    case "converter":
      return "The output is a converted representation of the supplied value. Preserve the displayed target unit and any precision information when copying the result into another system.";
    case "image":
    case "pdf":
    case "file-converter":
    case "document":
    case "document-backend":
    case "audio":
    case "video":
      return "The result may be a processed file, preview, extracted information, or a status message, depending on the tool. Check the content and the file's actual properties before treating it as complete.";
    case "qr":
    case "barcode":
      return "The result is a visual code for the selected payload and format. The code must be readable by the intended scanner and must decode to the expected value.";
    case "codec":
    case "developer":
      return "The result is technical output in the representation produced by the selected operation. Syntax validity, application compatibility, and security properties are separate checks.";
    case "ai":
      return "The result is generated content, not verified evidence. Check names, numbers, claims, links, references, and any instructions that could have been misunderstood before reuse.";
    case "url-media":
    case "url-media-info":
      return "The output depends on whether the source and configured media service allow the requested operation. Verify that the returned content or metadata matches the intended URL and is complete.";
    default:
      return "The available result, preview, or download is defined by the selected tool and its current interface. Review the content, units, formatting, and relevant details before relying on it.";
  }
}

function processingAdvice(tool: ToolMeta): string {
  if (tool.clientSide && tool.requiresBackend) {
    return "The catalogue marks this tool as both client-side capable and backend-dependent. Its workflow may combine browser-side interaction or processing with a connected service. Read the tool's own notice for the exact data path of the operation you are about to run; do not assume every step stays on the device.";
  }
  if (tool.requiresBackend) {
    return "The catalogue marks this tool as requiring a backend. The backend-dependent part needs network access and a configured service to be available. Before submitting sensitive input, review the notice shown by the tool and the enV Privacy page for the applicable processing path.";
  }
  if (tool.clientSide) {
    return "The catalogue marks this tool as client-side. Its intended primary operation runs in the browser, but browser permissions, device resources, and supported APIs can affect what is possible. Follow any operation-specific notice in the interface; do not treat this general label as a substitute for the page's current disclosure.";
  }
  return "The catalogue does not classify this tool as strictly client-side or explicitly backend-required. Review the processing notice displayed by the active tool before providing private or confidential information. If the page reports that a connected service is unavailable, follow that message rather than assuming an offline fallback exists.";
}

function disclaimerAdvice(tool: ToolMeta): string[] {
  const notes: string[] = [];
  switch (tool.disclaimer) {
    case "health":
      notes.push("This tool provides informational estimates and is not a diagnosis or a substitute for advice from a qualified healthcare professional.");
      break;
    case "finance":
      notes.push("Financial outputs depend on supplied assumptions and are not a guarantee, personalized financial recommendation, or promise of future results.");
      break;
    case "earnings":
      notes.push("Earnings values are estimates, not guaranteed revenue. Actual outcomes depend on eligibility, audience, location, platform rules, rates, fees, and other factors that may change.");
      break;
    case "mockup":
      notes.push("Keep the output clearly labeled as a mockup or fictional demonstration. Do not use simulated content to impersonate a real person, service, transaction, or record.");
      break;
    case "estimate":
      notes.push("Treat the result as an estimate based on the supplied inputs and documented assumptions, not as a measured or guaranteed outcome.");
      break;
  }
  const categoryNote = CATEGORY_ADVICE[tool.category]?.responsibleUse;
  if (categoryNote && !notes.includes(categoryNote)) notes.push(categoryNote);
  if (tool.category === "security" && !notes.some((note) => note.includes("authorized"))) {
    notes.push("Use the tool only for data and systems you own or are authorized to assess.");
  }
  if (tool.category === "testdata" && !notes.some((note) => note.includes("fictional"))) {
    notes.push("Treat generated example data as fictional and keep it separate from real customer or production records.");
  }
  if (notes.length === 0) {
    notes.push("Use the result within the scope described by this tool. Confirm material facts and follow relevant platform, organizational, legal, and safety requirements before using the output in a consequential setting.");
  }
  return notes;
}

export function toolExecutionLabel(tool: ToolMeta): string {
  if (tool.clientSide && tool.requiresBackend) return "Browser + connected service";
  if (tool.requiresBackend) return "Connected service required";
  if (tool.clientSide) return "Browser-based";
  return "Execution details in tool";
}

export function toolStatusLabel(tool: ToolMeta): string {
  if (tool.status === "planned") return "Planned";
  if (tool.status === "beta") return "Beta";
  return "Active";
}

export function toolCategoryLabel(tool: ToolMeta): string {
  return CATEGORIES.find((category) => category.id === tool.category)?.name ?? tool.category;
}

export function toolDocumentationPath(tool: ToolMeta): string {
  return "/blog/tool-" + tool.id;
}

export function getToolDocumentation(tool: ToolMeta): ToolDocumentationSection[] {
  const category = CATEGORIES.find((item) => item.id === tool.category);
  const advice = CATEGORY_ADVICE[tool.category];
  const specific = toolSpecificGuidance(tool);
  const statusDescription = tool.status === "planned"
    ? "The catalogue currently marks this tool as planned. This guide documents the catalogued purpose and intended workflow, but it does not claim that the tool is already available or that its final controls and behavior have shipped."
    : tool.status === "beta"
      ? "The catalogue currently marks this tool as beta. Controls, availability, or behavior may change while the tool is being refined; review the current interface and check results carefully."
      : "The catalogue currently marks this tool as active. Its availability can still depend on deployment configuration, browser capabilities, account requirements, and any backend service described on this page.";
  const authDescription = tool.requiresAuth
    ? "The catalogue marks this tool as requiring an authenticated account. Sign in through enV's account flow before using account-gated functionality."
    : "The catalogue does not declare an account requirement for this tool. This does not remove requirements that may apply to separate account, wallet, or service features.";
  const inputLimit = tool.status === "planned"
    ? "Because this tool is planned, final input fields, validation rules, accepted formats, and hard limits must be confirmed against the shipped interface when it becomes available."
    : "The visible form is the authority for required fields, supported formats, selectable options, validation, and any size or length limits. A format or option not listed there should not be assumed to work.";
  const sections: ToolDocumentationSection[] = [
    {
      id: "purpose-and-scope",
      heading: "Purpose and scope",
      paragraphs: [
        "This section explains the tool's intended scope and execution context. Use the current tool page to confirm the exact inputs, options, limits, and service behavior.",
        (category?.description ? category.description + (category.blurb ? " " + category.blurb : "") : "This tool is part of enV's " + tool.category + " collection."),
        "This entry uses enV's " + engineLabel(tool).toLowerCase() + " workflow. " + engineOverview(tool),
      ],
    },
    {
      id: "when-to-use",
      heading: "When to use this tool",
      paragraphs: [
        specific.overview,
        specific.example,
      ],
    },
    {
      id: "before-you-begin",
      heading: "Before you begin",
      paragraphs: [
        inputAdvice(tool),
        advice?.prepare ?? "Decide what a correct result should look like before starting. Check the input requirements and any assumptions shown by the tool, and keep the original information where you may need to compare or restore it.",
      ],
    },
    {
      id: "how-to-use",
      heading: "How to use the tool",
      paragraphs: [
        tool.status === "planned"
          ? "The steps below describe how to approach this tool once its working interface is available. If the current page shows a planned or unavailable state, do not treat the catalog description as proof that the operation is live."
          : "Follow the steps in order and use the current interface as the source of truth for the controls and options available in this release.",
      ],
      steps: specific.steps ?? usageSteps(tool),
    },
    {
      id: "inputs-and-options",
      heading: "Inputs, options, and validation",
      paragraphs: [
        inputLimit,
        "Use the exact units, syntax, source type, and options requested by the form. Required fields should be completed before running the operation. If the page returns a validation message, correct the named field or format instead of trying unrelated inputs.",
        specific.validation,
      ],
    },
  ];

  if (tool.formulaNote) {
    sections.push({
      id: "calculation-notes",
      heading: "Calculation or operation notes",
      paragraphs: [
        tool.formulaNote,
        "Read this note together with the field labels and displayed units. If the form does not specify an assumption, unit, rounding rule, or supported case, do not invent one when interpreting the result.",
      ],
    });
  }

  sections.push(
    {
      id: "results-and-output",
      heading: "Results and output validation",
      paragraphs: [
        outputAdvice(tool),
        advice?.verify ?? "Inspect the result against the original task. Confirm important details, units, formatting, and content; use an independent reference or downstream validation when the result will be relied on by another person or system.",
      ],
    },
    {
      id: "processing-and-privacy",
      heading: "Processing, privacy, and connectivity",
      paragraphs: [
        processingAdvice(tool),
        "Processing labels describe catalog intent, not permission to ignore the current disclosure. Avoid submitting passwords, private keys, payment data, confidential business material, or personal information unless you have verified that the processing path is appropriate for that information.",
      ],
    },
    {
      id: "availability-and-account",
      heading: "Availability and account requirements",
      paragraphs: [
        "Tool status: " + toolStatusLabel(tool) + ". " + statusDescription,
        authDescription,
        tool.requiresBackend
          ? "Backend-dependent operations may fail when the service is not configured, unavailable, rate-limited, or unable to handle the submitted input. Follow the page's error message and retry only when it is safe to do so."
          : "The catalogue does not mark this tool as requiring a backend. Browser permissions, device memory, file access, or unsupported browser APIs can still affect the result.",
      ],
    },
    {
      id: "limitations-and-responsible-use",
      heading: "Limitations and responsible use",
      paragraphs: disclaimerAdvice(tool),
    },
    {
      id: "troubleshooting",
      heading: "Troubleshooting",
      paragraphs: [
        "Start with the specific error or status displayed by the page. If a problem persists, capture the tool name, the action you attempted, the platform and browser, the approximate time, and the non-sensitive error text so the issue can be reproduced without exposing private input.",
      ],
      bullets: [
        "Input rejected or result is empty: check required fields, source format, separators, units, and any listed constraints. Try a small, non-sensitive example to determine whether the issue is with the input.",
        "Processing does not start or stops: check the connection if the workflow requires a backend, review browser permissions, and retry with a smaller or known-good input when safe.",
        "Output looks different than expected: compare the original and result, review selected options, rounding, quality, page order, or encoding settings that apply to this operation.",
        "Download, copy, or preview fails: confirm the operation completed, allow the requested browser permission if appropriate, and check whether the browser or device blocks the selected output type.",
        "You still cannot proceed: use the enV Help Center or contact support. Share the tool name and non-sensitive diagnostic details, not passwords, private keys, or confidential source files.",
      ],
    },
  );

  return sections;
}
