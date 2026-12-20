export type AccessibilityFaq = { question: string; answer: string };
export type AccessibilityCriterion = { id: string; name: string; level: "A" | "AA" | "AAA" };
export type AccessibilityStudioDiscoveryCopy = {
  seoTitle: string;
  seoDescription: string;
  answer: string;
  capabilities: string[];
  criteria: AccessibilityCriterion[];
  faqs: AccessibilityFaq[];
};

export const ACCESSIBILITY_HUB_CONTENT = {
  title: "Accessibility Tools: 8 Local WCAG 2.2 Studios | enV",
  description: "Explore eight browser-based Studios for WCAG 2.2 contrast, alt text, focus, readability, ARIA, motion, keyboard access, and accessible forms.",
  intro: "enV groups web-accessibility work into eight focused Studios: color contrast, alternative text, focus states, text readability, ARIA semantics, reduced motion, keyboard navigation, and form accessibility. Each Studio brings together related checks and practical workflow tools, with CSS or Tailwind exports and JSON or CSV reports where those outputs are supported. Results help surface issues in submitted snippets and settings, but they are not a conformance certificate; complete-page review, keyboard testing, assistive-technology checks, and feedback from people with disabilities remain important.",
  faqs: [
    {
      question: "Are automated accessibility checkers enough to confirm WCAG 2.2 conformance?",
      answer: "No. Automated checks can identify some detectable issues in the supplied content, but they cannot judge every contextual requirement or user experience. Review the complete page, operate it with a keyboard, test it with assistive technology, and involve people with disabilities before making a conformance claim.",
    },
    {
      question: "Do enV Accessibility Studios upload my HTML, CSS, or text?",
      answer: "The eight registered Accessibility Studios describe local or on-device processing for their checks. This describes how the submitted material is processed by the Studio; it is not a blanket statement about account access, analytics, or every part of the enV platform. Follow your organisation's data-handling rules when choosing what to test.",
    },
    {
      question: "Which Studio checks WCAG 2.2 contrast alongside APCA?",
      answer: "Color Contrast Studio presents WCAG contrast results alongside APCA, offers color adjustments, color-vision previews and a labelled CVD starter palette, and exports CSS or Tailwind tokens. APCA is supplementary perceptual guidance, not a WCAG 2.2 success criterion.",
    },
    {
      question: "Which Accessibility Studios support report or code exports?",
      answer: "Color Contrast Studio supports CSS and Tailwind token exports. Alt Text, ARIA, Motion & Reduced Motion, Keyboard Navigation, and Form Accessibility Studios expose JSON or CSV report workflows where applicable. Focus State Studio provides generated focus CSS. Check the selected Studio for its available output controls.",
    },
  ] satisfies AccessibilityFaq[],
};

export const ACCESSIBILITY_HUB_CLUSTERS = [
  {
    title: "Visual contrast and focus",
    description: "Check text and interface contrast, then review visible focus indicators across different surfaces.",
    studioIds: ["contrast-checker", "focus-state-checker"],
  },
  {
    title: "Images and readable content",
    description: "Review alternative text, screen-reader announcements, plain-language drafts, and text presentation.",
    studioIds: ["alt-text-checker", "text-readability-checker"],
  },
  {
    title: "Keyboard operation and motion",
    description: "Practise keyboard movement, inspect focus order, and review reduced-motion alternatives.",
    studioIds: ["keyboard-navigation-checker", "motion-checker"],
  },
  {
    title: "ARIA semantics and forms",
    description: "Inspect accessible names and states, and review form labels, errors, and validation relationships.",
    studioIds: ["aria-checker", "form-checker"],
  },
] as const;

export const ACCESSIBILITY_STUDIO_CONTENT: Record<string, AccessibilityStudioDiscoveryCopy> = {
  "contrast-checker": {
    seoTitle: "Color Contrast Studio: WCAG 2.2 + APCA Checker | enV",
    seoDescription: "Check WCAG 2.2 contrast with APCA, preview color-vision variants, generate a labelled palette, and export CSS or Tailwind tokens.",
    answer: "Color Contrast Studio compares WCAG 2.2 contrast results with APCA, suggests color corrections, previews color-vision differences, generates a labelled starter palette with CSS/JSON exports, and previews common interface surfaces. APCA is supplementary, not a WCAG success criterion; labels and patterns must still carry meaning.",
    capabilities: [
      "Enter foreground, background, and canvas colors in HEX, RGB/RGBA, or HSL/HSLA formats; the canvas setting lets the checker composite alpha transparency before comparing the displayed pair.",
      "Compare the rendered pair against selected WCAG 2.2 text or non-text targets, and keep the additional APCA-W3 perceptual score separate from formal WCAG pass/fail.",
      "Apply suggested foreground or background adjustments, then review the updated pair across sample buttons, links, cards, and fields in the local multi-surface preview.",
      "Preview protanopia, deuteranopia, tritanopia, and achromatopsia approximations; generate and export a labelled CVD-aware starter palette with a different marker cue for each category.",
      "Export CSS custom properties, Tailwind tokens, or JSON token data generated from the values you entered for further review in the actual design system.",
    ],
    criteria: [
      { id: "1.4.3", name: "Contrast (Minimum)", level: "AA" },
      { id: "1.4.11", name: "Non-text Contrast", level: "AA" },
    ],
    faqs: [
      {
        question: "Does APCA replace WCAG contrast ratios?",
        answer: "No. APCA is shown as an additional perceptual measure. WCAG 2.2 conformance checks still need to use the applicable WCAG success criteria, including 1.4.3 Contrast (Minimum) and 1.4.11 Non-text Contrast.",
      },
      {
        question: "Does a passing color pair prove that the whole interface is accessible?",
        answer: "No. Recheck real text sizes, icons, component boundaries, states, images, gradients, and every background where the colors appear. Contrast is one part of an accessibility review, not a complete conformance test.",
      },
      {
        question: "Does the color-vision starter palette guarantee that every category is distinguishable?",
        answer: "No. It is a labelled starting point with approximate transformation previews. Add direct labels, patterns or marker shapes, check contrast in context, and test the actual chart or component with people who use it.",
      },
    ],
  },
  "alt-text-checker": {
    seoTitle: "Alt Text Studio: Alt Attribute Checker & Coach | enV",
    seoDescription: "Audit image alt attributes, draft purpose-led descriptions, preview screen-reader announcements, and triage image lists with JSON or CSV reports.",
    answer: "Alt Text Studio audits image alt attributes, groups issues by severity, helps draft purpose-led descriptions, previews screen-reader-style announcements, and supports bulk triage with JSON or CSV export. It can flag missing or suspicious alternatives, but it cannot decide an image's purpose without surrounding content; a person must decide whether each image is informative, functional, decorative, or complex.",
    capabilities: [
      "Review supplied HTML image tags for missing, empty, or potentially unhelpful alt attributes, and inspect local findings with source context and severity grouping.",
      "Use the writing coach to draft short, medium, and detailed alternatives based on the image's stated purpose, then choose wording that matches the actual image.",
      "Preview announcement-style text for pasted image tags and compare how empty, missing, or populated alternatives are represented in the illustrative screen-reader view.",
      "Paste up to fifty image tags into the bulk triage workflow to review repeated markup patterns without pretending to inspect image pixels or context.",
      "Export available JSON or CSV findings after a check, then verify every description with the real image, adjacent copy, and intended interaction.",
    ],
    criteria: [{ id: "1.1.1", name: "Non-text Content", level: "A" }],
    faqs: [
      {
        question: "Should every image have descriptive alt text?",
        answer: "No. The correct alternative depends on the image's purpose in context. Informative images need an equivalent text alternative; functional images need text that describes the action or destination; decorative images that add no information may use an empty alt attribute.",
      },
      {
        question: "Can an automated checker decide whether an image is decorative?",
        answer: "No. A checker can flag attributes and help draft wording, but deciding whether an image is decorative or informative requires understanding the surrounding content and the image's purpose.",
      },
    ],
  },
  "focus-state-checker": {
    seoTitle: "Focus State Studio: :focus-visible CSS Generator | enV",
    seoDescription: "Generate :focus-visible CSS and test keyboard focus against dark and forced-colors previews, with guidance for WCAG 2.2 focus requirements.",
    answer: "Focus State Studio generates :focus-visible CSS and lets you test keyboard focus states in a live playground, including dark surfaces and a forced-colors approximation. Check that every interactive element has a visible indicator and that overlays or sticky regions do not hide it. Generated CSS is a starting point: measure contrast, area, and visibility in the complete interface.",
    capabilities: [
      "Generate CSS focus indicators using configurable light/dark ring colors, widths, and offsets, with focus-visible behavior and fallback styles for keyboard navigation.",
      "Use the in-page playground to move between a sample button, link, and email field with Tab and Shift+Tab, checking that focus remains visually clear.",
      "Compare ring visibility against light and dark surfaces, and switch on a forced-colors approximation to inspect a separate visual treatment for high-contrast contexts.",
      "Paste relevant markup or CSS into the static checker to review likely focus-related patterns and generate local JSON or CSV evidence where supported.",
      "Copy or download generated styles and verify clipping, overlapping sticky content, real operating-system forced-colors behavior, and keyboard journeys in your own interface.",
    ],
    criteria: [
      { id: "2.4.7", name: "Focus Visible", level: "AA" },
      { id: "2.4.11", name: "Focus Not Obscured (Minimum)", level: "AA" },
      { id: "2.4.12", name: "Focus Not Obscured (Enhanced)", level: "AAA" },
      { id: "2.4.13", name: "Focus Appearance", level: "AAA" },
    ],
    faqs: [
      {
        question: "What is the difference between :focus and :focus-visible?",
        answer: ":focus matches an element whenever it has focus. :focus-visible uses browser heuristics to identify situations where a visible focus indicator is particularly needed, commonly during keyboard navigation. Test actual keyboard behavior rather than assuming either selector alone guarantees a visible indicator.",
      },
      {
        question: "Does generated focus CSS prove WCAG 2.2 conformance?",
        answer: "No. Test the indicator's visibility, contrast, size, clipping, and obstruction against the applicable criteria in the rendered interface, including sticky headers, dialogs, and high-contrast or forced-colors settings.",
      },
    ],
  },
  "text-readability-checker": {
    seoTitle: "Text & Readability Studio: Readability Checker | enV",
    seoDescription: "Compare readability scores, draft plainer copy, convert px/rem text sizing, and preview spacing and zoom-related risks in one Studio.",
    answer: "Text & Readability Studio reports English-language Flesch Reading Ease, Flesch-Kincaid and approximate Gunning Fog estimates, compares two drafts, converts px and rem sizes, and generates fluid type and line-height CSS. It also previews WCAG text-spacing values. Scores are editing heuristics, not measures of comprehension; verify the real layout and ask intended readers to review clarity.",
    capabilities: [
      "Calculate English-language Flesch Reading Ease, approximate Flesch-Kincaid grade and heuristic Gunning Fog estimates alongside word, sentence, syllable and estimated complex-word counts. Generate a plain-language draft, fluid font-size scale CSS, or line-height scale CSS.",
      "Use the local plain-language helper to suggest selected phrase substitutions, then inspect each edit for meaning, accuracy, tone, and specialist terminology.",
      "Convert px and rem font sizes using an editable root size, inspect unitless or px line-height ratios, and preview text at 320 CSS pixels with WCAG 2.2 SC 1.4.12 spacing values.",
      "Compare two English drafts side by side using the same Flesch and Gunning Fog estimates; treat score changes as editing signals, not proof of clearer meaning, comprehension or conformance.",
      "Review the content with intended readers and test the rendered page at resize and zoom levels, including user-applied text-spacing overrides.",
    ],
    criteria: [
      { id: "1.4.4", name: "Resize Text", level: "AA" },
      { id: "1.4.12", name: "Text Spacing", level: "AA" },
      { id: "3.1.5", name: "Reading Level", level: "AAA" },
    ],
    faqs: [
      {
        question: "Does a high readability score mean everyone will understand the text?",
        answer: "No. Readability formulas are estimates based on features such as sentence length and word complexity. They do not measure subject knowledge, context, translation quality, or the experience of every reader. Ask intended readers to review important content.",
      },
      {
        question: "Does WCAG require every page to use a particular font size or line height?",
        answer: "WCAG includes requirements about text resizing and the ability to apply text-spacing overrides without losing content or functionality. It does not impose one universal font size or line-height value for every page.",
      },
    ],
  },
  "aria-checker": {
    seoTitle: "ARIA Studio: Accessible Name and Role Checker | enV",
    seoDescription: "Inspect accessible names and states, review common ARIA patterns, approximate the accessibility tree, and export source evidence for review.",
    answer: "ARIA Studio inspects accessible names and states, provides common dialog, tab, and disclosure pattern examples, approximates an accessibility tree, and exports source evidence. Prefer native HTML controls where they already provide the required semantics. The Studio's tree is an approximation for review, not a replacement for inspecting the browser's actual accessibility tree and assistive-technology behavior.",
    capabilities: [
      "Inspect supplied HTML for accessible names, roles, states, and selected ARIA relationships, and review source findings from the static markup audit.",
      "Run the separate axe-core scan locally against an isolated copy of the snippet, then compare its rule findings with the Studio's own static checks.",
      "Generate starter markup examples for common button, dialog, disclosure, tabs, checkbox, and link patterns without assuming the snippets implement full widget behavior.",
      "Preview a DOM-based approximation of likely controls, names, roles, and authored states to help spot questions for browser accessibility-tree inspection.",
      "Export available JSON or CSV reports, then verify keyboard handling, dynamic state changes, computed names, and assistive-technology announcements in the real component.",
    ],
    criteria: [
      { id: "1.3.1", name: "Info and Relationships", level: "A" },
      { id: "4.1.2", name: "Name, Role, Value", level: "A" },
      { id: "4.1.3", name: "Status Messages", level: "AA" },
    ],
    faqs: [
      {
        question: "Can ARIA fix inaccessible HTML by itself?",
        answer: "No. ARIA can expose roles, names, states, and relationships, but incorrect or excessive ARIA can create new problems. Start with native semantic HTML and add ARIA only when the native element does not express the required interaction or state.",
      },
      {
        question: "Is the Studio's accessibility tree the same as the browser's tree?",
        answer: "No. It is an approximation to help inspect supplied markup. Verify the rendered browser accessibility tree and test the control with the assistive technologies and browsers your users rely on.",
      },
    ],
  },
  "motion-checker": {
    seoTitle: "Motion & Reduced Motion Studio: CSS Motion Checker | enV",
    seoDescription: "Review motion CSS, prefers-reduced-motion alternatives, interaction animations, and flash risks with local examples and portable findings.",
    answer: "Motion & Reduced Motion Studio reviews motion CSS and reduced-motion alternatives, including prefers-reduced-motion handling, interaction-triggered animation, and potential flashing risks. Use the findings to identify non-essential movement that may need a pause or reduction. A snippet review cannot assess every moving element or the effect of a complete page, so test the finished experience and user preference settings.",
    capabilities: [
      "Paste relevant HTML or CSS to identify likely motion-related patterns in the supplied snippet, including transitions, animations, and review areas linked to WCAG criteria.",
      "Use the Coach/fix workflow to review non-essential movement and consider a prefers-reduced-motion alternative without removing information or essential interaction feedback.",
      "Try the local motion sample with Reduce non-essential motion enabled or disabled to compare how a reduced-motion presentation changes the example.",
      "Run the separate axe-core scan and export static JSON or CSV findings where available; treat each report as evidence from the submitted snippet only.",
      "Recheck dynamically created animation, video, canvas, flashing effects, and the full user journey in the final browser and operating-system settings.",
    ],
    criteria: [
      { id: "2.2.2", name: "Pause, Stop, Hide", level: "A" },
      { id: "2.3.1", name: "Three Flashes or Below Threshold", level: "A" },
      { id: "2.3.3", name: "Animation from Interactions", level: "AAA" },
    ],
    faqs: [
      {
        question: "Does prefers-reduced-motion automatically remove every animation?",
        answer: "No. The operating-system or browser preference does not rewrite a site's CSS automatically. Authors need to provide a responsive alternative, commonly through the prefers-reduced-motion media feature, and verify that essential information and feedback remain available.",
      },
      {
        question: "Does every animation fall under the same WCAG requirement?",
        answer: "No. Different criteria address different cases, such as moving content that needs a pause mechanism, flashing content, and non-essential interaction-triggered animation. Determine which criterion applies to the actual behavior and context.",
      },
    ],
  },
  "keyboard-navigation-checker": {
    seoTitle: "Keyboard Navigation Studio: Keyboard Access Checker | enV",
    seoDescription: "Review keyboard-operability risks, practise focus order, identify possible keyboard traps, and export copyable evidence for follow-up testing.",
    answer: "Keyboard Navigation Studio surfaces likely keyboard-operability issues in supplied markup, provides focus-order practice and trap checks, and preserves source evidence in JSON or CSV exports. Its checks cannot observe every focus transition in a live application. Test the entire workflow with a keyboard alone, including menus, dialogs, dynamic updates, Escape, Enter, Space, and return focus.",
    capabilities: [
      "Review supplied markup for possible keyboard-operation and focus-order issues, including patterns such as custom clickable elements and positive tabindex values.",
      "Use the Coach/fix guidance to compare custom controls with native HTML and identify interaction behaviors that require manual implementation.",
      "Exercise the sample focus playground and follow the keyboard walkthrough to practise Tab, Shift+Tab, Enter, Space, Escape, and pattern-specific arrow-key behavior.",
      "Export the available JSON or CSV static audit report to preserve source evidence and link findings to follow-up testing tasks.",
      "Test actual menus, dialogs, tabs, dynamic updates, traps, and focus return in the complete application with a keyboard alone.",
      "Include Escape and focus-return checks for dialogs and menu patterns, while documenting the live interaction that a static snippet cannot execute.",
    ],
    criteria: [
      { id: "2.1.1", name: "Keyboard", level: "A" },
      { id: "2.1.2", name: "No Keyboard Trap", level: "A" },
      { id: "2.4.3", name: "Focus Order", level: "A" },
    ],
    faqs: [
      {
        question: "Can a markup checker prove that a whole site works with a keyboard?",
        answer: "No. It can flag patterns and help you practise expected focus order, but it cannot operate every dynamic state of your live application. Tab through the complete workflow and test the expected activation, dismissal, and focus-return behavior.",
      },
      {
        question: "What should I test besides the Tab key?",
        answer: "Test the keys expected by each control pattern, which may include Enter, Space, Escape, arrow keys, and browser navigation keys. Confirm that focus remains visible, moves in a meaningful order, and is never trapped.",
      },
    ],
  },
  "form-checker": {
    seoTitle: "Form Accessibility Studio: Accessible Form Checker | enV",
    seoDescription: "Review form labels and error descriptions, test aria-invalid and aria-describedby relationships, and practise accessible validation flows.",
    answer: "Form Accessibility Studio reviews control labels and error descriptions, demonstrates accessible validation, and checks relationships such as aria-invalid and aria-describedby. A passing snippet does not establish that error messages are clear, timely, persistent, or understandable to users. Test invalid and valid submission paths with a keyboard and assistive technology, including focus movement and status announcements.",
    capabilities: [
      "Inspect supplied form markup for visible labels, programmatic name relationships, instructions, and field-specific error descriptions that support identification and correction.",
      "Use the checklist generator to review labels, instructions, grouping, keyboard access, error handling, and the need to communicate more than color.",
      "Try the local email form with an empty or malformed value, then correct it to see a simple invalid and success state.",
      "Run the separate axe-core scan locally and export available JSON or CSV findings from a completed static check for remediation tracking.",
      "Use the results to guide tests of real server-side errors, multi-step forms, focus movement, and assistive-technology status announcements.",
    ],
    criteria: [
      { id: "1.3.1", name: "Info and Relationships", level: "A" },
      { id: "3.3.1", name: "Error Identification", level: "A" },
      { id: "3.3.2", name: "Labels or Instructions", level: "A" },
      { id: "3.3.3", name: "Error Suggestion", level: "AA" },
      { id: "4.1.3", name: "Status Messages", level: "AA" },
    ],
    faqs: [
      {
        question: "Can aria-describedby replace a visible form label?",
        answer: "No. aria-describedby can associate additional descriptive text, such as instructions or an error message. It does not remove the need for a clear label or accessible name for the form control.",
      },
      {
        question: "What should I test in an accessible form?",
        answer: "Check visible and programmatic labels, required-field instructions, error identification, correction guidance, focus after an invalid submission, and announcements of dynamic status messages. Test both successful and unsuccessful paths with a keyboard and assistive technology.",
      },
    ],
  },
};

export const ACCESSIBILITY_STUDIO_PEERS: Record<string, string[]> = {
  "contrast-checker": ["text-readability-checker", "focus-state-checker", "alt-text-checker"],
  "alt-text-checker": ["aria-checker", "text-readability-checker", "contrast-checker"],
  "focus-state-checker": ["keyboard-navigation-checker", "contrast-checker", "aria-checker"],
  "text-readability-checker": ["contrast-checker", "alt-text-checker", "form-checker"],
  "aria-checker": ["keyboard-navigation-checker", "form-checker", "alt-text-checker"],
  "motion-checker": ["focus-state-checker", "contrast-checker", "keyboard-navigation-checker"],
  "keyboard-navigation-checker": ["focus-state-checker", "aria-checker", "form-checker"],
  "form-checker": ["aria-checker", "keyboard-navigation-checker", "focus-state-checker"],
};

export function accessibilityStudioDiscoveryForId(id: string): AccessibilityStudioDiscoveryCopy | undefined {
  return ACCESSIBILITY_STUDIO_CONTENT[id];
}

export function accessibilityPeerStudioIds(id: string): string[] {
  return [...(ACCESSIBILITY_STUDIO_PEERS[id] ?? [])];
}
