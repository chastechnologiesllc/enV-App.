import type { AccessibilityFaq } from "@/lib/accessibility-discovery";

export type AccessibilityStudioExample = {
  title: string;
  input: string;
  expectedOutput: string;
  note: string;
};

export type AccessibilityStudioGuide = {
  intro: string;
  howTo: string[];
  useCases: string[];
  examples: AccessibilityStudioExample[];
  limitations: string;
  privacy: string;
  faqs: AccessibilityFaq[];
};

/**
 * Editorial guidance for the eight canonical Accessibility Studios.
 * Examples and instructions are checked against accessibility-engine.tsx;
 * do not describe these snippets as full-page audits or conformance tests.
 */
export const ACCESSIBILITY_STUDIO_GUIDES: Record<string, AccessibilityStudioGuide> = {
  "contrast-checker": {
    intro: "Use Color Contrast Studio when a design-system token, component state, or foreground/background pair needs a measurable contrast review. Enter the rendered colors and underlying canvas, select the relevant WCAG target, and compare the WCAG ratio with the separate APCA-W3 perceptual score. The live preview helps inspect example buttons, links, cards, and fields before you recheck the actual product.",
    howTo: [
      "Enter foreground, background, and canvas colors. The color inputs accept HEX, RGB/RGBA, and HSL/HSLA values; the canvas helps account for alpha transparency.",
      "Choose the target that matches the content being reviewed, such as normal text, large text, or qualifying non-text UI elements. Read the criterion beside each result rather than treating every threshold as interchangeable.",
      "Review the WCAG 2.2 ratio and pass/fail result first. APCA-W3 appears as a separate perceptual score and must not be treated as a WCAG pass/fail result.",
      "When a pair fails, inspect the suggested foreground or background lightness/opacity corrections. Apply a suggestion to update the preview, then verify the chosen colors in the real component and its other states.",
      "Open Preview for sample surfaces. In Test, compare protanopia, deuteranopia, tritanopia, and achromatopsia approximations, then review the labelled starter palette and its marker cues. Open Generate to export CSS custom properties, Tailwind tokens, or JSON tokens.",
    ],
    useCases: [
      "Design-system maintainers can review text and surface tokens before adding them to a shared palette, while keeping WCAG thresholds distinct from supplementary APCA guidance.",
      "Frontend developers can test semi-transparent foregrounds and overlays by supplying the canvas color, then apply a suggested correction and recheck the component in its rendered context.",
      "Product designers can compare button, link, card, and input examples across light and dark surfaces before documenting a color decision for implementation.",
      "Content and QA teams can inspect charts, badges, and status colors in color-vision simulations, then add labels, icons, or patterns so meaning is never conveyed by color alone.",
    ],
    examples: [
      {
        title: "Normal-text contrast",
        input: "Foreground #767676 · Background #FFFFFF · Canvas #FFFFFF · Target: WCAG 2.2 AA normal text",
        expectedOutput: "Approximately 4.54:1; this is above the 4.5:1 threshold for normal text under SC 1.4.3.",
        note: "A passing pair does not establish that every text size, state, image, gradient, or component on the page passes.",
      },
      {
        title: "A failing pair",
        input: "Foreground #94A3B8 · Background #FFFFFF · Target: WCAG 2.2 AA normal text",
        expectedOutput: "The normal-text target fails; the Studio can show suggested same-parameter corrections to review and apply.",
        note: "Recheck the adjusted token at every real size, state, and background before shipping it.",
      },
    ],
    limitations: "A color-pair calculation evaluates supplied colors and a selected target; it cannot inspect a complete page or every exception and use of color. Color-vision previews are mathematical approximations, not clinical simulations. The labelled starter palette is a candidate, not a guarantee that every combination is distinguishable in every context. APCA-W3 is supplementary, not a WCAG 2.2 success criterion. Verify images, gradients, component states, icons and real user journeys manually.",
    privacy: "Color values are processed in the browser by this Studio; no file upload is needed for the color-pair workflow. The CSS, Tailwind, and JSON token output is generated from the values you enter. This describes the Studio calculation and is not a platform-wide statement about accounts, analytics, billing, or other enV services.",
    faqs: [
      {
        question: "What WCAG contrast ratio should normal text meet?",
        answer: "WCAG 2.2 SC 1.4.3 generally requires 4.5:1 for normal text and 3:1 for large-scale text, subject to the criterion's exceptions. Use the target selector and confirm the text actually qualifies as large-scale.",
      },
      {
        question: "How does alpha transparency affect a contrast result?",
        answer: "The Studio accepts alpha-bearing color syntax and composites the foreground and background against the supplied canvas before evaluating the rendered pair. Enter the real underlying canvas color; an unknown or different canvas can change the result.",
      },
      {
        question: "Can this Studio check text over a photograph or gradient?",
        answer: "Not by inspecting the image or gradient itself. It calculates supplied foreground, background, and canvas colors. You must inspect the final rendered region, account for every underlying surface, and test representative points and states in the actual design.",
      },
      {
        question: "When should I review SC 1.4.3 versus SC 1.4.11?",
        answer: "SC 1.4.3 applies to qualifying text and images of text. SC 1.4.11 applies to qualifying visual information needed to identify user-interface components and graphical objects. The context determines which criterion applies.",
      },
      {
        question: "Does this check cover the use of color requirement?",
        answer: "No. A contrast ratio evaluates the luminance difference between supplied colors; it cannot determine whether color is the only visual means used to convey information. Review SC 1.4.1 separately by checking labels, icons, patterns, and other cues in the actual interface.",
      },
    ],
  },
  "focus-state-checker": {
    intro: "Focus State Studio helps developers replace missing or unclear keyboard focus indicators with a configurable CSS starting point. Set ring colors for light and dark surfaces, adjust ring width and offset, and use the playground with Tab and Shift+Tab. The forced-colors control is a visual approximation, so final checks still need the actual operating-system and browser settings.",
    howTo: [
      "Choose Generate to create :focus-visible CSS, or Check to paste the relevant HTML/CSS snippet for a static review.",
      "For CSS generation, select a focus-ring color and dark-mode ring color, then set the ring width and offset within the available ranges.",
      "Copy or download the generated CSS output. Review the included fallback and forced-colors rules before adapting the snippet to your own component and design tokens.",
      "Open Preview or Test and use Tab and Shift+Tab to move through the sample button, link, and email field. Toggle the dark surface and forced-colors approximation to compare visibility.",
      "Apply the styles in the real interface and inspect clipping, overlapping sticky content, adjacent-color contrast, target size, and the complete keyboard journey. The playground is not a live audit of your production layout.",
    ],
    useCases: [
      "Frontend developers can replace outline:none patterns with a visible :focus-visible treatment and a fallback that does not remove the keyboard indicator.",
      "Design-system teams can specify ring colors, widths, and offsets as tokens and compare them against both light and dark component surfaces.",
      "Accessibility QA testers can use the playground to practise focus movement, then test dialogs, menus, sticky headers, and overflow containers in the actual product.",
      "Teams preparing WCAG 2.2 reviews can use the related criteria as a checklist for visibility, obstruction, and appearance, while recording manual evidence from the complete interface. Record the tested component, theme, browser, and any obstruction so a developer can reproduce the issue.",
    ],
    examples: [
      {
        title: "Replace a removed outline",
        input: "button:focus { outline: none; }",
        expectedOutput: "Generate a :focus-visible rule with a visible outline, configurable width and offset, plus dark-surface and forced-colors starting styles.",
        note: "The sample demonstrates CSS generation; you still need to confirm the ring is not clipped or obscured in the real layout.",
      },
      {
        title: "Check focus in a live sample",
        input: "Ring width: 3px · Ring offset: 3px · Use Tab and Shift+Tab",
        expectedOutput: "The sample button, link, and email field display a keyboard-only focus ring in the playground.",
        note: "The forced-colors switch is an approximation, not a substitute for testing with real Windows High Contrast / forced-colors settings.",
      },
    ],
    limitations: "A generated outline does not prove WCAG 2.2 conformance. The playground cannot know whether a production sticky header, footer, modal, or overflow container hides a focused control. It does not combine every browser, operating-system, assistive-technology, and user setting. Measure the indicator's area and contrast where applicable, verify that the focused component is not obscured, and test every interactive state in the complete interface.",
    privacy: "The focus playground and CSS generation run in the browser using the values entered on the page. If you choose Check, the supplied snippet is reviewed locally by the Studio's client-side checks. Copy and download actions produce output in your browser; this is not a statement about account or analytics data elsewhere on enV.",
    faqs: [
      {
        question: "What is the difference between :focus and :focus-visible?",
        answer: ":focus matches an element whenever it has focus. :focus-visible follows browser heuristics for when a visible focus indicator should be shown, commonly during keyboard navigation. Test the real interaction rather than assuming the selector alone guarantees visibility.",
      },
      {
        question: "Why is outline:none a keyboard accessibility risk?",
        answer: "Removing the browser's default outline without providing a clear replacement can leave keyboard users unable to see which control is active. Keep a visible indicator for keyboard focus and check it against the actual surfaces around the control.",
      },
      {
        question: "Does the playground verify focus is not obscured by my sticky header?",
        answer: "No. The playground only shows its own sample controls. It cannot inspect sticky headers, footers, dialogs, or clipped content in your product. Tab through the complete rendered page and verify the focused component remains visible.",
      },
      {
        question: "What does WCAG 2.2 Focus Appearance require?",
        answer: "SC 2.4.13 sets requirements for the area and contrast change of a visible focus indicator, subject to its exceptions. The Studio can generate and preview a ring, but it does not calculate the full criterion for every production component.",
      },
      {
        question: "Should a focus indicator remain visible after a mouse click?",
        answer: "The expected appearance depends on the interaction and browser focus heuristics. The key requirement is that keyboard users can identify the focused component. Test keyboard and pointer interactions separately and avoid hiding the only visible indicator when focus is moved by a keyboard.",
      },
    ],
  },
  "motion-checker": {
    intro: "Motion & Reduced Motion Studio helps reviewers inspect supplied CSS or markup for movement-related patterns and practise a reduced-motion alternative. Use the Check workflow to review a snippet and its local audit output, then open Preview or Test to compare a sample motion treatment with the reduce-motion control. External video, canvas, and runtime animation still need separate manual review.",
    howTo: [
      "Choose Check and paste the CSS or relevant HTML that contains the animation or transition you want to review. Load the sample snippet to see the expected input format.",
      "Read the findings as leads for inspection, not as a complete inventory of every animation on a site. Keep the selector and source evidence with your follow-up notes.",
      "Choose Coach / fix to see implementation guidance about respecting prefers-reduced-motion, reducing non-essential movement, and retaining essential feedback.",
      "Open Preview or Test and use the Reduce non-essential motion checkbox to compare the local motion sample. Also enable the reduced-motion preference in your own operating system or browser.",
      "Use the JSON or CSV export available for a completed static check to share findings with developers, then test the finished experience with real content and user preferences.",
    ],
    useCases: [
      "Frontend developers can review CSS animation and transition snippets before adding them to an interface, especially when movement is decorative rather than essential.",
      "Motion designers can compare an animated sample with a reduced-motion alternative and preserve clear feedback when movement is removed.",
      "Accessibility QA teams can document likely motion risks in source snippets and keep JSON or CSV evidence with a remediation ticket.",
      "Product teams can review onboarding, notifications, menus, and interaction feedback to decide which movement can be reduced without hiding information or function. Keep a record of the user preference and the motion state reviewed so fixes can be retested consistently.",
    ],
    examples: [
      {
        title: "Review an animated control",
        input: "button { animation: pulse 1s infinite; }",
        expectedOutput: "A snippet review and guidance to consider a reduced-motion alternative for non-essential movement.",
        note: "The sample does not prove that every animation in scripts, video, canvas, or embedded content has been found.",
      },
      {
        title: "Practise the reduced-motion state",
        input: "Preview or Test · Reduce non-essential motion: enabled",
        expectedOutput: "The local sample switches to its reduced motion presentation while retaining its text label.",
        note: "Verify the actual prefers-reduced-motion media query and the finished interface in the operating-system setting.",
      },
    ],
    limitations: "Static snippet analysis cannot observe every keyframe, animation created by JavaScript, video, canvas, embedded media, or movement triggered only by a runtime interaction. The local sample is not frame-accurate testing and cannot decide whether motion is essential in your product context. Review flashing separately, test the real reduced-motion preference, and confirm that removing movement does not remove information or feedback.",
    privacy: "The supplied markup and CSS are processed locally in the browser for the Studio's snippet workflows. Reports are created from the local findings and can be downloaded as JSON or CSV after a checker run. This statement applies to the Studio input workflow, not all platform services or account-related processing.",
    faqs: [
      {
        question: "Does prefers-reduced-motion automatically remove site animations?",
        answer: "No. The operating-system or browser preference does not rewrite a site's CSS. Authors need to provide an appropriate alternative, commonly with the prefers-reduced-motion media feature, and verify that essential information and feedback remain available.",
      },
      {
        question: "Can a CSS snippet check detect motion in video or canvas?",
        answer: "No. A static snippet review cannot inspect every frame of external video or canvas animation, or every animation created dynamically by JavaScript. Test those experiences separately, including flashing risks and the real reduced-motion preference.",
      },
      {
        question: "When does moving content need a pause, stop, or hide control?",
        answer: "SC 2.2.2 addresses certain automatically started moving, blinking, scrolling, or auto-updating information when its duration and presentation meet the criterion's conditions. Review the criterion and its exceptions against the actual content.",
      },
      {
        question: "Can the Studio prove that an interface has no harmful flashing?",
        answer: "No. A static snippet check is not a complete frame-by-frame review of every rendered element, video, canvas, or dynamically generated effect. Review the real content and test the relevant flashing criteria separately.",
      },
      {
        question: "Is prefers-reduced-motion the same as a pause control?",
        answer: "No. A reduced-motion preference lets the page adapt movement to a user's system setting. A pause, stop, or hide mechanism addresses specific automatically moving or updating content covered by SC 2.2.2. Review both the trigger and duration of the actual content.",
      },
    ],
  },
  "alt-text-checker": {
    intro: "Alt Text Studio helps content editors and accessibility reviewers inspect image alternative-text markup, draft purpose-led wording, preview illustrative announcements, and triage multiple image tags. The tool can identify missing or suspicious attributes, but the correct alternative depends on why the image appears in its surrounding content. A person must decide whether the image is informative, functional, decorative, or complex.",
    howTo: [
      "Choose Check and paste the relevant HTML containing img elements. The static checker reviews the markup you supply and can provide a local audit report.",
      "Read missing, empty, or potentially unhelpful alt findings in context. An empty alt attribute can be correct for a decorative image, so do not fill every blank automatically.",
      "Choose Coach / fix to describe the image and its purpose in the surrounding page. Review the short, medium, and detailed drafts and select wording that preserves the image's essential meaning.",
      "Choose Preview to inspect announcement-style text from image tags, or Test to paste a batch of image tags (up to 50) for bulk triage.",
      "When a checker run produces structured findings, export JSON or CSV for review. Confirm each description against the actual image and surrounding content before publishing.",
    ],
    useCases: [
      "Content editors can audit an article's image markup before publishing and separate missing alternatives from intentionally decorative images.",
      "UX writers can draft concise descriptions that explain an image's purpose rather than repeating a filename or listing unnecessary visual detail.",
      "Accessibility specialists can review image lists in batches, use severity cues to prioritize fixes, and export findings for a remediation queue.",
      "Developers can compare how empty, missing, and populated alt attributes are represented in the Studio's announcement-style preview before testing with actual screen readers. Keep editorial decisions with the image context so the same asset is not given misleading wording when reused.",
    ],
    examples: [
      {
        title: "Missing alternative text",
        input: '<img src="event.jpg">',
        expectedOutput: `The bulk triage workflow identifies the missing alt attribute and recommends adding a contextual alternative or using alt="" when the image is decorative.`,
        note: "The checker cannot infer the image's purpose from the filename or tag alone.",
      },
      {
        title: "Decorative image",
        input: '<img src="divider.svg" alt="">',
        expectedOutput: "The preview describes this as a decorative image that is not announced.",
        note: "Use an empty alternative only when the image adds no information or function in that context.",
      },
    ],
    limitations: "The checker examines supplied markup; it does not inspect image pixels or understand an image's purpose from surrounding site content. Announcement-style previews are illustrative and may differ from NVDA, JAWS, VoiceOver, browser combinations, and user settings. Automated suggestions cannot decide whether an image is decorative or write a contextually correct alternative without human review. Test the complete page with real assistive technology.",
    privacy: "The image-tag checks, writing-coach drafts, and announcement-style preview run in the browser on the markup and text you enter. The bulk workflow processes pasted tags locally and its structured reports can be downloaded by you. This does not describe unrelated account, analytics, or platform services.",
    faqs: [
      {
        question: "Should every image have descriptive alt text?",
        answer: "No. Informative images need an equivalent text alternative, functional images need wording for their action or destination, and purely decorative images may use an empty alt attribute. The surrounding content determines which treatment is appropriate.",
      },
      {
        question: "Can an alt-text checker decide whether an image is decorative?",
        answer: "No. A checker can inspect attributes and flag patterns, but it cannot determine an image's purpose from markup alone. Review nearby text, the image's role, and whether the information or function is already available elsewhere.",
      },
      {
        question: "Should I use the image filename as its alternative text?",
        answer: "Usually not. A filename rarely explains the image's purpose to someone who cannot see it. Write concise wording that conveys the information or function the image adds in that page context, and avoid repeating nearby text.",
      },
      {
        question: "Does the announcement preview match NVDA, JAWS, or VoiceOver?",
        answer: "No. The preview illustrates how supplied image tags may be represented. Actual output depends on the browser, screen reader, settings, and surrounding page. Test the complete page with the assistive technologies used by your audience.",
      },
      {
        question: "What should alternative text say for a functional image?",
        answer: "Describe the action or destination rather than listing visual details. For example, the alternative for a linked logo may name the organisation and destination. Review the surrounding link text so the alternative does not repeat information already announced.",
      },
    ],
  },
  "text-readability-checker": {
    intro: "Text & Readability Studio combines English-language readability estimates with a local plain-language drafting helper, px/rem conversion and text-presentation previews. Paste copy to review Flesch Reading Ease, an approximate Flesch-Kincaid grade and a heuristic Gunning Fog estimate, then compare two drafts side by side. Preview text size, a 320 CSS-pixel sample viewport and WCAG text-spacing values. Scores are editing signals, not measures of comprehension or conformance.",
    howTo: [
      "Paste English text into the field. The Studio reports word, sentence and syllable counts, Flesch Reading Ease, an approximate Flesch-Kincaid grade and a Gunning Fog estimate based on an estimated count of words with three or more syllables.",
      "Choose Generate, then select a plain-language draft, fluid font-size scale CSS, or line-height scale CSS. Review phrase substitutions for meaning, tone, accuracy and specialist terminology; generated CSS is a starting point, not a conformance verdict.",
      "Choose Check, enter a CSS font size in px or rem, set the root font size in px, and inspect px/rem equivalents. Enter a unitless or px line-height value to review its ratio; these inputs are not WCAG pass/fail thresholds.",
      "Choose Preview to compare two draft scores. Preview or Test adjusts sample size and line height; constrain the font-size sample to 320 CSS pixels and enable the SC 1.4.12 values: 1.5 line height, 2em paragraph spacing, 0.12em letter spacing and 0.16em word spacing.",
      "Use the preview to spot wrapping, overlap and clipping in the sample. Test 200% text resize and 400% viewport zoom/reflow in the real page, then ask intended readers to review important content.",
    ],
    useCases: [
      "UX writers can identify long sentences and wordy phrases in interface copy, then edit the draft while preserving necessary product or legal meaning.",
      "Content designers can compare readability estimates across versions of an English-language help article without treating a numeric score as a quality grade.",
      "Frontend developers can inspect CSS font-size and line-height values and use the preview to spot obvious clipping or spacing problems before testing a full page.",
      "Public-sector and education teams can combine plain-language review with feedback from intended readers, especially where content must remain accurate and understandable to a broad audience. Retain the edited version and reader feedback together so readability estimates do not become the only approval signal.",
    ],
    examples: [
      {
        title: "Plain-language phrase draft",
        input: "At this point in time, we are able to commence the review.",
        expectedOutput: "Now, we can start the review.",
        note: "This is a rule-based draft from a small substitution list; check tone, nuance, and technical meaning yourself.",
      },
      {
        title: "Text presentation",
        input: "Font size: 1rem · Root font size: 16px · Line height: 1.5",
        expectedOutput: "The checker reports 16px and 1rem equivalents with a 16px root size, then shows the line-height ratio. Preview can compare drafts and apply the specified text-spacing values.",
        note: "A particular font size or line-height is not, by itself, a WCAG pass/fail result.",
      },
    ],
    limitations: "The readability formulas are English-language estimates based on sentence length, syllables and an estimated count of complex words; Gunning Fog uses a simple three-syllable heuristic and may misclassify names or specialist terms. Scores and side-by-side comparisons do not measure comprehension, accuracy, tone or translation quality. The phrase helper can alter nuance. The px/rem and 320px previews are samples, not tests of a complete page at zoom or user overrides.",
    privacy: "Text and CSS values entered for the Studio's readability and presentation workflows are processed in the browser. The drafting helper applies its local phrase substitutions to the text you provide. Do not interpret this workflow-specific statement as a claim about account, analytics, or every service offered by enV.",
    faqs: [
      {
        question: "Does a high Flesch Reading Ease score mean everyone will understand the text?",
        answer: "No. Readability formulas estimate aspects such as sentence length and syllable patterns. They do not measure subject knowledge, context, tone, accuracy, translation quality, or the experience of every reader. Ask intended readers to review important content.",
      },
      {
        question: "Does WCAG require one fixed font size or line height?",
        answer: "No. WCAG includes requirements for text resizing and for applying text-spacing overrides without losing content or functionality, but it does not prescribe one universal font size or line-height value for every page.",
      },
      {
        question: "Can I use these readability scores for languages other than English?",
        answer: "No. The current estimate uses English word and syllable patterns. Do not apply its scores to other languages or treat the result as a validated measurement for multilingual content.",
      },
      {
        question: "Does the plain-language helper rewrite a whole document?",
        answer: "No. It applies a limited set of phrase substitutions to the text you enter. Review every suggested change for meaning, tone, accuracy, and specialist terminology, then test the revised content with intended readers.",
      },
      {
        question: "Can a readability formula determine whether copy is accessible?",
        answer: "No. A formula can highlight sentence and word patterns, but accessibility also depends on structure, meaning, language, context, and reader needs. Combine estimates with clear headings, descriptive links, understandable instructions, and feedback from intended readers.",
      },
      {
        question: "How does the approximate Gunning Fog estimate work?",
        answer: "It uses average sentence length and an estimated count of words with three or more syllables. This Studio uses a simple syllable heuristic rather than a full linguistic dictionary, so treat the index as a directional editing signal and review technical terms and names yourself.",
      },
    ],
  },
  "aria-checker": {
    intro: "ARIA Studio helps developers inspect supplied markup for accessible names, roles, states, and relationships, then review common pattern snippets. Its tree view is a DOM-based approximation of likely controls and authored states. Use native HTML when it already supplies the right semantics, and treat custom ARIA patterns as code that still needs keyboard behavior and assistive-technology testing.",
    howTo: [
      "Choose Check and paste the HTML snippet containing the controls or ARIA attributes you want to inspect. Load the example snippet to start with a button that has an empty accessible name.",
      "Review the local findings and source evidence, then use the separate axe-core action for an additional automated rule scan of the supplied snippet.",
      "Choose Generate and select a button, dialog, disclosure, tabs, checkbox, or link pattern to produce a starter markup example.",
      "Choose Preview to inspect the Studio's approximate tree of controls, likely names, roles, and authored states. It is not the browser's computed accessibility tree.",
      "Test the actual component with a keyboard and screen reader, implement required interaction behavior, and export the available JSON or CSV static audit report from Check mode.",
    ],
    useCases: [
      "Frontend developers can find empty accessible-name attributes and review relationships such as aria-labelledby, aria-expanded, and controls references in supplied markup.",
      "Design-system engineers can use the generated button, dialog, disclosure, tab, checkbox, and link snippets as starting points for native semantic components.",
      "Accessibility QA reviewers can compare static findings with the browser's actual accessibility tree and test the control's name, role, state, and dynamic updates.",
      "Teams maintaining complex widgets can use the source evidence and exported reports to document what was inspected and what still needs manual interaction testing. Record expected interaction behavior alongside the markup so a reviewer can check both semantics and operation.",
    ],
    examples: [
      {
        title: "Prefer a native button",
        input: '<div role="button" onclick="save()">Save</div>',
        expectedOutput: `The ARIA Studio generator provides a native <button type="button">Save changes</button> starting pattern.`,
        note: "The native element supplies semantics, but your implementation must still connect the intended action and test it.",
      },
      {
        title: "Approximate tree preview",
        input: '<button aria-label="" aria-expanded="false">Open</button>',
        expectedOutput: "The preview lists likely role, name, and authored state for supported controls in the pasted DOM.",
        note: "The preview cannot reproduce the browser-computed tree or every accessible-name calculation.",
      },
    ],
    limitations: "The preview parses a supplied DOM string and approximates roles, names, and selected authored states; it is not the browser's computed accessibility tree. Static markup checks cannot verify all dynamic state changes, focus management, keyboard interaction, or screen-reader announcements. ARIA does not add missing keyboard behavior by itself. Prefer native elements, then test the rendered widget in target browsers and assistive technologies.",
    privacy: "The supplied markup is parsed in the browser for the local tree preview and snippet checks. The axe-core action scans an isolated local copy and the audit report is downloaded from the browser. This workflow statement does not make claims about account information, analytics, or unrelated platform services.",
    faqs: [
      {
        question: "Can ARIA fix inaccessible HTML by itself?",
        answer: "No. ARIA can expose roles, names, states, and relationships, but it does not supply native keyboard behavior and incorrect ARIA can make controls less usable. Start with semantic HTML and add ARIA only where the native element does not express the required meaning or state.",
      },
      {
        question: "Is the Studio's accessibility tree the same as the browser's tree?",
        answer: "No. It is a DOM-based approximation of likely controls, names, roles, and selected authored states. Verify the browser's computed accessibility tree and test the rendered component with the assistive technologies your users rely on.",
      },
      {
        question: "Should I add role=button to a native button element?",
        answer: "Usually not. A native button already exposes button semantics and keyboard behavior. Prefer native HTML rather than adding redundant ARIA, and use ARIA only when it supplies a needed name, state, or relationship that the native element does not express.",
      },
      {
        question: "Does the generated tabs example implement the complete tab interaction?",
        answer: "No. It is a markup starting point. A complete tabs widget also needs the correct focus and arrow-key behavior, selected-state updates, panel relationships, and appropriate interaction semantics. Implement and test those behaviors in the rendered component.",
      },
      {
        question: "Why should native HTML be preferred over custom ARIA roles?",
        answer: "Native elements already provide tested semantics, keyboard behavior, and browser integration. A custom role mainly exposes meaning; it does not automatically implement interaction. Prefer native controls unless a real requirement cannot be expressed with an appropriate HTML element.",
      },
    ],
  },
  "keyboard-navigation-checker": {
    intro: "Keyboard Navigation Studio gives developers a focused way to inspect keyboard-related markup patterns and practise a manual review sequence. Use the checker on the relevant HTML, compare the sample controls in the focus playground, and follow the keyboard walkthrough for activation and dismissal keys. The Studio does not operate every dynamic state of your full application.",
    howTo: [
      "Choose Check and paste the HTML for the controls or interaction you want to inspect. Load the example snippet to begin with a custom clickable element and a positive tabindex value.",
      "Read the findings as possible issues in the supplied snippet. Export the JSON or CSV report when the checker produces a structured audit.",
      "Choose Coach / fix to review guidance about native controls, natural document order, visible focus, and avoiding positive tabindex values or keyboard traps.",
      "Open Preview or Test and use the focus playground and walkthrough prompts. Practise Tab and Shift+Tab, then consider Enter, Space, Escape, and arrow keys where the control pattern requires them.",
      "Repeat the test across the whole live workflow, including menus, dialogs, dynamic updates, error states, and focus return. Confirm that keyboard users can complete the same essential tasks as pointer users.",
    ],
    useCases: [
      "Frontend developers can review custom controls before release and look for patterns that may make keyboard access or predictable focus order harder.",
      "QA testers can use the walkthrough as a repeatable manual script for menus, dialogs, tabs, forms, and other interactive flows.",
      "Accessibility specialists can pair JSON or CSV source evidence with observations from real keyboard testing to make a focused remediation ticket.",
      "Design-system teams can compare custom widgets against native controls and define consistent focus, activation, dismissal, and return-focus behavior. Capture the point where focus enters and leaves each component so regressions are easy to reproduce for all users and target browsers.",
    ],
    examples: [
      {
        title: "Custom clickable element",
        input: '<div tabindex="4" onclick="openMenu()">Menu</div>',
        expectedOutput: "The supplied snippet is reviewed for keyboard-operability risks; the Coach / fix workflow recommends native controls, natural order, and avoiding positive tabindex.",
        note: "The checker cannot execute the click handler or prove that a real menu opens, closes, and restores focus correctly.",
      },
      {
        title: "Manual keyboard sequence",
        input: "Tab → Shift+Tab → Enter / Space → Escape where applicable",
        expectedOutput: "A repeatable review sequence for focus visibility, logical order, activation, dismissal, and focus return.",
        note: "The sequence must be adapted to the widget pattern and verified in the live application.",
      },
    ],
    limitations: "Static markup checks cannot operate your full application, observe every runtime focus transition, or prove that a custom widget responds correctly to keys. The walkthrough is guidance rather than an automated keyboard driver. Test the complete journey with a keyboard alone and verify focus order, visible focus, activation, dismissal, dynamic content, and return focus in real browser states. Include nested widgets and dynamic content.",
    privacy: "The HTML snippet and source findings are processed locally in the browser for this Studio's static checks. JSON and CSV report downloads are created client-side after a checker run. This describes the supplied-markup workflow only and should not be read as a wider promise about accounts, analytics, or all enV services.",
    faqs: [
      {
        question: "Can a markup checker prove a whole site works with a keyboard?",
        answer: "No. It can flag patterns and help you practise expected focus behavior, but it cannot operate every dynamic state of a live application. Tab through the complete workflow and test activation, dismissal, and focus return.",
      },
      {
        question: "What should I test besides the Tab key?",
        answer: "Test the keys expected by each control pattern, which may include Enter, Space, Escape, and arrow keys. Confirm that focus stays visible, moves in a meaningful order, and is never trapped.",
      },
      {
        question: "Should I use positive tabindex values to set the focus order?",
        answer: "Generally no. Positive tabindex values can create a sequence that differs from the natural document order and is difficult to maintain. Prefer semantic controls in a logical DOM order, using tabindex 0 or -1 only for appropriate cases.",
      },
      {
        question: "Do all keyboard controls use Enter and Space in the same way?",
        answer: "No. Expected keys depend on the control pattern. Native buttons, links, checkboxes, tabs, and menus have different behaviors. Use platform conventions and test the actual widget instead of applying one key sequence to every control.",
      },
      {
        question: "What is a keyboard trap?",
        answer: "A keyboard trap occurs when a user who navigates by keyboard can move focus into a component but cannot move focus away using the expected keyboard method. Test dialogs and embedded widgets carefully, including their close actions and focus return behavior.",
      },
    ],
  },
  "form-checker": {
    intro: "Form Accessibility Studio helps developers inspect labels and error relationships, then practise a simple validation journey in a local example form. Review supplied HTML for likely structure problems, use the checker report to guide remediation, and try an empty or malformed email in the simulator. The sample does not submit data to a service or replace testing with assistive technology.",
    howTo: [
      "Choose Check and paste the form HTML you want to inspect. Look for visible labels, programmatic label relationships, instructions, and field-specific error descriptions.",
      "Review the local findings and use the axe-core scan for an additional automated rules check of the supplied snippet.",
      "Choose Generate to view an accessible form checklist covering visible labels, useful error text, keyboard access, grouping, and not relying on color alone.",
      "Choose Test to use the local form walkthrough. Submit the email field empty or with a malformed value, then correct it and submit again to see the associated error and success status.",
      "Export JSON or CSV findings from a completed static checker run. In your real form, test invalid and valid paths, focus movement, error persistence, correction guidance, and status announcements.",
    ],
    useCases: [
      "Frontend developers can inspect form markup before release and check whether controls have clear labels and helpful error relationships.",
      "QA testers can practise failed and successful submissions and document whether errors are discoverable, associated with the right field, and announced.",
      "Product designers and content designers can review instruction wording and correction guidance so users know what is expected and how to recover.",
      "Accessibility specialists can export source evidence and combine it with real browser and screen-reader checks for complex forms and multi-step journeys. Include the expected recovery path and confirmation state in the acceptance criteria for every submission state in the real form.",
    ],
    examples: [
      {
        title: "Form snippet review",
        input: '<form><input type="email"><button>Submit</button></form>',
        expectedOutput: "The supplied markup is checked for likely form-label and relationship issues; use the findings to add a visible, programmatic label.",
        note: "The snippet does not provide the full context, validation requirements, or messages of a production form.",
      },
      {
        title: "Validation walkthrough",
        input: "Email address: empty or malformed → Continue → correct the value → Continue",
        expectedOutput: "The local demo associates an error message with the field through aria-describedby, sets aria-invalid, and announces an alert or status.",
        note: "The sample is a local interaction only; it does not send an email or submit data to a backend.",
      },
    ],
    limitations: "A passing snippet does not show that production errors are clear, timely, persistent, or understandable, nor that focus moves to the right place after a failed submission. The local example covers one email field and a simple validation pattern; it does not model every form, server response, or multi-step workflow. Test real forms with a keyboard and assistive technology. Test server-side errors as well.",
    privacy: "The supplied form markup is checked in the browser, and the simulator's sample email validation is local-only. The playground explicitly does not send the entered email or submit it to a backend. This statement covers the Studio workflow and not account or analytics handling elsewhere on enV.",
    faqs: [
      {
        question: "Can aria-describedby replace a visible form label?",
        answer: "No. aria-describedby associates additional descriptive text, such as instructions or an error message. It does not remove the need for a clear visible label and accessible name for the form control.",
      },
      {
        question: "Does the form walkthrough send the entered email anywhere?",
        answer: "No. The walkthrough is a local demonstration of a simple email validation state. Its success message explicitly says the sample did not send anything; it is not connected to an email service or backend submission.",
      },
      {
        question: "Should an error be communicated with color alone?",
        answer: "No. Provide text that identifies the error and explains how to correct it where possible. Color can reinforce the message, but it should not be the only way a user can distinguish an invalid field or required action.",
      },
      {
        question: "Should focus always move to the first invalid field after submission?",
        answer: "Not in every design. Choose a predictable error strategy for the form, make the errors discoverable and associated with their fields, and ensure focus and announcements support recovery without surprising users.",
      },
      {
        question: "How should a form identify and explain an input error?",
        answer: "Identify the field with a clear text message, associate the message with the relevant control, and explain how to correct the problem where possible. Also make the error discoverable after submission and test focus and announcements in the complete form.",
      },
    ],
  },
};

export function accessibilityStudioGuideForId(id: string): AccessibilityStudioGuide | undefined {
  return ACCESSIBILITY_STUDIO_GUIDES[id];
}
