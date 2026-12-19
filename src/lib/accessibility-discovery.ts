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
  title: "Accessibility Tools: 8 WCAG 2.2 Studios | enV",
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
      answer: "Color Contrast Studio presents WCAG contrast results alongside APCA, offers color adjustments and previews, and exports CSS or Tailwind tokens. APCA is an additional perceptual measure; it is not a WCAG 2.2 success criterion and should not replace the WCAG contrast requirements.",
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
    seoTitle: "Color Contrast Studio: WCAG 2.2 + APCA | enV",
    seoDescription: "Compare WCAG 2.2 contrast with APCA, test UI color pairs and simulate color-vision differences; export reusable CSS and Tailwind color tokens.",
    answer: "Color Contrast Studio compares WCAG 2.2 contrast results with APCA, suggests one-click color adjustments, previews pairs across multiple interface surfaces, and exports CSS or Tailwind tokens. Use WCAG results when checking WCAG requirements; APCA is an additional perceptual signal, not a WCAG success criterion. Re-test actual text, icons, states, and backgrounds in their rendered context.",
    capabilities: [
      "Compare WCAG 2.2 contrast and APCA results side by side; keep the two measurement systems distinct.",
      "Adjust color pairs, preview multiple interface surfaces, and simulate common color-vision differences.",
      "Export CSS custom properties and Tailwind color tokens for review in a real design system.",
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
    ],
  },
  "alt-text-checker": {
    seoTitle: "Alt Text Studio: Alt Attribute Checker | enV",
    seoDescription: "Audit image alt attributes, draft purpose-led descriptions, preview screen-reader announcements, and triage image lists with JSON or CSV reports.",
    answer: "Alt Text Studio audits image alt attributes, groups issues by severity, helps draft purpose-led descriptions, previews screen-reader-style announcements, and supports bulk triage with JSON or CSV export. It can flag missing or suspicious alternatives, but it cannot decide an image's purpose without surrounding content; a person must decide whether each image is informative, functional, decorative, or complex.",
    capabilities: [
      "Review missing, empty, or potentially unhelpful alternative-text attributes and group findings by severity.",
      "Use writing-coach drafts and announcement-style previews to review how a description may be conveyed.",
      "Triage multiple image references and export JSON or CSV findings for follow-up.",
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
    seoTitle: "Focus State Studio: :focus-visible CSS | enV",
    seoDescription: "Generate :focus-visible CSS and test keyboard focus against dark and forced-colors previews, with guidance for WCAG 2.2 focus requirements.",
    answer: "Focus State Studio generates :focus-visible CSS and lets you test keyboard focus states in a live playground, including dark and forced-colors previews. Check that every interactive element has a visible indicator and that overlays or sticky regions do not hide it. Generated CSS is a starting point: measure contrast, area, and visibility in the complete interface.",
    capabilities: [
      "Generate modern :focus-visible styles and copy CSS for keyboard focus indicators.",
      "Exercise focus states in a live keyboard playground and inspect light and dark surfaces.",
      "Preview forced-colors behavior and review focus visibility and obstruction risks.",
    ],
    criteria: [
      { id: "2.4.7", name: "Focus Visible", level: "AA" },
      { id: "2.4.11", name: "Focus Not Obscured (Minimum)", level: "AA" },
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
    seoDescription: "Check readability estimates, simplify wording, and review text size, line height, spacing, and zoom-related readability risks in one Studio.",
    answer: "Text & Readability Studio reports multiple readability estimates, drafts simpler wording, and checks type scale, line height, text spacing, and zoom-related risks. The scores are heuristics rather than a grade of whether people understand the content. Review technical accuracy and test with the intended audience; also verify that user-applied text-spacing overrides do not hide or clip content.",
    capabilities: [
      "Compare multiple readability estimates and use plain-language drafts as editing suggestions.",
      "Review font size, line height, spacing, and zoom-related presentation risks.",
      "Preview text at different sizes and line heights while preserving the meaning of the original copy.",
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
    seoTitle: "ARIA Studio: Name, Role & State Checker | enV",
    seoDescription: "Inspect accessible names and states, review common ARIA patterns, approximate the accessibility tree, and export source evidence for review.",
    answer: "ARIA Studio inspects accessible names and states, provides common dialog, tab, and disclosure pattern examples, approximates an accessibility tree, and exports source evidence. Prefer native HTML controls where they already provide the required semantics. The Studio's tree is an approximation for review, not a replacement for inspecting the browser's actual accessibility tree and assistive-technology behavior.",
    capabilities: [
      "Inspect names, roles, states, and selected ARIA relationships in supplied markup.",
      "Review practical dialog, tabs, disclosure, and other common pattern snippets.",
      "Use the local accessibility-tree approximation and export evidence for further testing.",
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
    seoTitle: "Motion & Reduced Motion Studio | enV",
    seoDescription: "Review motion CSS, prefers-reduced-motion alternatives, interaction animations, and flash risks with local examples and portable findings.",
    answer: "Motion & Reduced Motion Studio reviews motion CSS and reduced-motion alternatives, including prefers-reduced-motion handling, interaction-triggered animation, and potential flashing risks. Use the findings to identify non-essential movement that may need a pause or reduction. A snippet review cannot assess every moving element or the effect of a complete page, so test the finished experience and user preference settings.",
    capabilities: [
      "Review CSS animation and transition patterns for reduced-motion alternatives.",
      "Inspect interaction-triggered animation and potential flashing or rapid-contrast risks.",
      "Preview reduced-motion behavior and export stable findings for a development review.",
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
    seoTitle: "Keyboard Navigation Studio: Keyboard Checker | enV",
    seoDescription: "Review keyboard-operability risks, practise focus order, identify possible keyboard traps, and export copyable evidence for follow-up testing.",
    answer: "Keyboard Navigation Studio surfaces likely keyboard-operability issues in supplied markup, provides focus-order practice and trap checks, and preserves source evidence in JSON or CSV exports. Its checks cannot observe every focus transition in a live application. Test the entire workflow with a keyboard alone, including menus, dialogs, dynamic updates, Escape, Enter, Space, and return focus.",
    capabilities: [
      "Review likely keyboard-operation risks and common custom-control interaction patterns.",
      "Practise logical focus order and check for possible keyboard traps in supplied examples.",
      "Export findings with source evidence to support manual keyboard testing and remediation.",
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
      "Review visible labels, programmatic label relationships, and field-specific error descriptions.",
      "Practise validation flows using aria-invalid and aria-describedby where appropriate.",
      "Export findings in JSON or CSV to support form remediation and retesting.",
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
