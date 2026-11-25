# UI/UX Design and Implementation Guidelines

> **For Codex and other coding agents:** Apply this document whenever designing, implementing, reviewing, or modifying a user interface in this repository.
>
> **Source:** GUC CSEN603 — Software Engineering, Lecture 4: Usability and UI/UX I (31 slides), and Lecture 5: Usability and UI/UX II (54 slides), including the supplementary self-study slides.

## 0. Agent instructions and scope

The numbered sections below translate the lectures into actionable requirements. Examples are illustrative, not additional product features. The web implementation details, agent workflow, and final checklist are operational interpretations of the lecture principles, rather than verbatim slide text.

- Read this entire file before making UI/UX changes. Follow the repository's `AGENTS.md`, functional requirements, and existing technical constraints as well.
- Apply these rules to all affected pages, layouts, navigation, components, forms, dialogs, dashboards, tables, messages, and interaction states.
- Understand the actual user's goals, roles, tasks, permissions, and context before designing. Do not design for the developer's convenience alone.
- Preserve functional requirements, business logic, authorization, validation, data integrity, and existing working functionality. Do not introduce new features, roles, APIs, or dependencies unless needed and authorized by the task. If a usability improvement requires an out-of-scope change, report it instead of simulating functionality.
- Reuse the project's existing design system, components, and conventions where they satisfy these guidelines. Fix inconsistencies in the affected scope rather than introducing a second competing design system.
- Prioritize usability over visual decoration. A visually attractive interface that is difficult to use is not a successful design.
- Treat applicable rules as acceptance criteria. For contextual recommendations, choose the option that serves the user and explain material trade-offs. Do not mark an inapplicable rule as failed or claim a check was performed when it was not.

## 1. Core objectives: usability and user experience

*Lecture 4, slides 5–11; Lecture 5, slides 14–15, 24.*

- **UI (User Interface):** the input/output medium through which the user interacts with the system.
- **Usability:** how effectively and efficiently users can use the system's functionality.
- **UX (User Experience):** user satisfaction, enjoyment, and the value received from the interaction.

Design for all five usability goals:

| Goal | Required design outcome |
| --- | --- |
| Learnability | New users can discover how to accomplish tasks without continual instructions. |
| Memorability | Returning or infrequent users can resume tasks without relearning the interface. |
| Efficiency | Experienced users can complete tasks rapidly with minimal unnecessary interaction. |
| Errors | Prevent avoidable errors and make remaining errors easy to understand and recover from. |
| Satisfaction | Users find the experience useful, clear, and pleasant rather than frustrating. |

Account for different levels of experience:

- **Novice:** use familiar vocabulary, recognizable controls, simple navigation, and informative feedback.
- **Knowledgeable intermittent:** retain visible cues and consistent locations and terminology; do not require users to remember precise procedures.
- **Frequent/expert:** minimize repeated steps and support efficient shortcuts and customization where appropriate.
- Adapt interaction to the physical and social environment, device constraints, and actual user needs. If multiple user groups use the same application, balance their needs rather than optimizing for only one group.

### Mandel's three golden rules

1. Place the user in control.
2. Reduce the user's memory load.
3. Make the interface consistent.

Every interface change must support these rules.

## 2. Nielsen's 10 usability heuristics

*Lecture 5, slide 9 (illustrated heuristic list).* Use these as the overarching review framework. Detailed requirements appear in the following sections.

| ID | Heuristic | Application |
| --- | --- | --- |
| H1 | Visibility of system status | Communicate location, current state, progress, and action results. |
| H2 | Match between system and the real world | Use familiar domain language, real-world metaphors, and natural mappings. |
| H3 | User control and freedom | Support cancellation, undo, and control over user-entered data where permitted. |
| H4 | Consistency and standards | Keep appearance, naming, placement, and behavior predictable. Follow platform conventions. |
| H5 | Error prevention | Prevent avoidable invalid or destructive actions before they occur. |
| H6 | Recognition rather than recall | Make choices, controls, and contextual information visible. |
| H7 | Flexibility and efficiency of use | Provide efficient paths and shortcuts without sacrificing novice usability. |
| H8 | Aesthetic and minimalist design | Keep content relevant, organized, clear, and free of unnecessary clutter. |
| H9 | Help users recognize, diagnose, and recover from errors | Give precise, understandable, actionable error messages and recovery paths. |
| H10 | Help and documentation | Provide discoverable, task-specific help when users need it. |

## 3. Learnability, memorability, and recognition

*Lecture 4, slides 12–18.*

- Prefer recognition over recall: expose available choices using labels, menus, buttons, examples, and other visual cues rather than requiring users to memorize commands or values.
- Keep necessary instructions visible at the point of action. Do not dismiss instructions in a dialog and then expect the user to remember them to complete the task.
- Speak the user's language. Use common words rather than developer jargon. Use domain-specific terminology when it is familiar to the intended users.
- Use explicit text for verbal communication and recognizable affordances for nonverbal communication. Controls should communicate how they can be used without requiring experimentation.
- Use natural mapping: arrange controls to correspond to their purpose, the objects they affect, and real-world relationships where applicable.
- Keep relevant system elements and actions visible. If supporting drag and drop, use a visible cue; do not assume the interaction will be discovered automatically.
- Use familiar real-world metaphors where meaningful (e.g., a trash icon for deletion). Do not use an unfamiliar icon without explanatory text when its purpose is unclear.
- Offer concise, contextual help for unfamiliar or complex tasks; avoid making extensive documentation a prerequisite for normal operation.

## 4. Consistency and the principle of least surprise

*Lecture 4, slides 11, 13–14; Lecture 5, slides 15, 25, 27, 39.*

- Similar things must look and behave similarly; different things must be distinguishable.
- Maintain **internal consistency** across the application: consistent controls, labels, terminology, navigation, interaction procedures, visual styling, and placement.
- Maintain **external consistency** with familiar interfaces and applicable platform standards.
- Maintain **metaphorical consistency** with relevant real-world concepts.
- Use the same word for the same operation throughout the application. Do not rename a control purely for variety.
- Keep frequently used controls in stable locations to avoid slips caused by changed habitual behavior.
- Use established UI patterns. Do not invent unusual controls for familiar tasks (e.g., a slider for entering a phone number).
- Reuse consistent component styles for buttons, links, inputs, selects, dialogs, alerts, tables, tabs, and navigation, including their interaction states.

## 5. Visibility: actions, state, and feedback

*Lecture 4, slides 17–25; Lecture 5, slides 7, 25, 27.*

### 5.1 Visible actions

- Make important actions easy to discover. Highlight the main call to action (CTA) so the user's attention is directed to the most important task.
- Give links and navigation options good **information scent**: their labels or previews should indicate the destination and what the user will find there.
- Use perceivable affordances such as button styling, link styling, dropdown arrows, and suitable hover or cursor cues. Do not rely exclusively on hover, especially on touch devices.
- Interactive elements must look interactive. Read-only content must not appear editable. A disabled action must be distinguishable from an enabled action.
- Prefer explicit action labels (e.g., `Save changes`, `View schedule`) over vague labels when the intended action would otherwise be unclear.

### 5.2 Visible state

- Show the current relevant configuration of the interface and backend; do not require the user to guess whether an action happened.
- Answer: Where am I? Where can I go? What is currently selected? What can I do next?
- Show current pages, selected tabs, active filters, selections, steps, and statuses as appropriate. Use highlighted tabs, pagination, breadcrumbs, selection highlights, or handles where applicable.
- Consider the user's spotlight of attention: place important feedback near the action or information the user is already looking at.
- Balance visibility with simplicity. Keep task-critical state visible; expose secondary information when requested instead of displaying every internal detail.

### 5.3 Visible feedback and responsiveness

- Give immediate perceptible feedback when the user interacts, even if the underlying operation is not complete (pressed state, pending state, loading message, etc.).
- Show meaningful results of successful or failed actions without requiring the user to manually discover the outcome.
- Initial data loads must show skeletons matching the content's actual layout together with the shared spinning circle and a descriptive loading message. Keep navigation, dialog shells and actions real. Use `ContentSkeleton` or native `SkeletonRows` alongside `LoadingIndicator`; decorative placeholders are hidden from assistive technology and the loading message uses `role="status"`. Keep existing data visible during refreshes with a circle and specific message. Retain inline spinners for actions and dependent controls. Stop all loading feedback on success or failure, distinguish errors and empty results from loading, and respect reduced-motion preferences.
- Use proportionate feedback such as loading indicators, skeleton loaders, progress bars, percentages, step indicators, notifications, and inline messages. Only show actual progress percentages when progress can be measured; do not fake completion.
- Feedback must be relevant and must not require unnecessary dismissals or extra actions. Audio or haptic feedback can supplement low-level interaction where supported.
- Do not expose sensitive system information merely to give more detailed feedback (e.g., authentication errors).

Response-time guidance from the lecture:

| Elapsed time | Expected UX |
| --- | --- |
| Under 0.1 s | Perceived as instantaneous (human perceptual cycle approximately 100 ms). |
| 0.1–1 s | Delay becomes noticeable; keep the interaction responsive. |
| 1–5 s | Display a busy/loading indicator. |
| Longer or substantial operations | Use meaningful progress feedback and cancellation where feasible. |

**Source ambiguity:** Lecture 4 slides 24–25 print `1–5` again for the progress-bar/cancellation guidance. The final row above is a practical interpretation for longer operations, supported by slide 28; it is not a corrected numerical threshold claimed to be in the lecture.

## 6. User control and freedom

*Lecture 5, slides 6, 8–9, 25.*

- Provide flexible interaction methods (keyboard, mouse, touch where relevant).
- Allow users to interrupt or cancel ongoing interactions where the operation permits it; provide Undo or reversible alternatives when feasible.
- Provide a clear Cancel or safe exit for dialogs and multi-step actions that can be abandoned. Do not trap users in a modal or workflow. Pure informational dialogs may only need a Close action.
- Allow users to override automatic options and reasonable defaults when the system permits it.
- Where appropriate, allow customization, streamlined interaction as skill levels advance, and a `Never ask again` option for nonessential repeated prompts. Do not suppress necessary safety or authorization checks.
- Give users control over data they entered (create, read, update, delete) within the application's functional requirements and permissions. Consider references and mutability when data can be edited or deleted.
- Do not arbitrarily restrict legitimate input. Validation must reflect actual requirements, not unsupported assumptions about names, capitalization, length, or format.
- Prefer recovery and reversibility over repeated warnings and confirmations. Confirmation is appropriate for consequential actions that cannot reasonably be undone.

## 7. Error prevention, tolerance, and recovery

*Lecture 5, slides 2–6, 8–9, 15, 25.*

Design for both **slips/lapses** (wrong execution, memory failure, often among experienced users) and **mistakes** (incorrect understanding, often among novice users).

- Reduce confusion from actions with similar names or appearances, repetitive habitual sequences, and unexpected changes to established layouts.
- Separate dangerous commands (delete, remove, destructive reset) from frequently used routine actions. Make the affected object and consequences clear.
- Prefer broad, shallow menus to unnecessarily deep nested menus when this makes choices easier to find.
- Use suitable input controls, sensible defaults, clear constraints, and informative validation to prevent errors. Allow legitimate edge cases.
- Prefer recovery, undo, or reversible actions to unnecessary confirmations. Use confirmation selectively when a significant action is irreversible; consider the cost to efficiency.
- Keep the application tolerant of invalid inputs, failed operations, and ordinary user mistakes. Do not crash or silently lose input.

### Error message requirements

The best error is the one the user never encounters. When an error cannot be prevented:

1. Be precise: identify the affected field, operation, or object.
2. Restate the relevant input where safe (never echo passwords, tokens, or other sensitive information).
3. Speak the user's language; never expose stack traces, database errors, or developer-only exception names.
4. Explain the reason when known and suggest a concrete recovery step.
5. Place form errors beside the relevant input and preserve other valid entries where possible. For a page-level error, show a meaningful recovery action.

| Avoid | Prefer |
| --- | --- |
| `Invalid input` | `Enter a valid email address, such as name@example.com.` |
| `Error 500` or a stack trace | `We could not load the schedule. Try again.` |
| `Cannot delete` | `This item is in use and cannot be deleted. Remove its active references first.` (only if this is the actual reason and recovery path). |

## 8. Efficiency and input design

*Lecture 4, slides 26–28; Lecture 5, slides 7, 14, 24–25, 27.*

- Remove unnecessary steps, clicks, dialogs, repeated data entry, and forced navigation. Ask: Is this step necessary?
- Prioritize frequently used tasks; make commonly used controls large enough to operate comfortably and place related controls close together.
- Group related questions and inputs into one coherent interaction rather than many separate dialogs. If the task is complex, use a wizard with logical steps when that is more appropriate.
- Support efficient selection for lists when required, including multiple selection and select/deselect all where appropriate.
- Choose memorable keyboard shortcuts associated with their commands, avoiding conflicts with standard shortcuts.
- Use sensible defaults: the most likely option initially, and previous/recent values when appropriate and safe. Keep user control over these defaults.
- Anticipate likely next actions and provide them at the appropriate place in the workflow; do not perform consequential actions without user intent.
- Choose suitable and ergonomic input widgets for the type of data (text input, select, checkbox, radio button, date picker, etc.). Provide immediate feedback during interaction.
- Use sorting, filtering, search, and pagination as appropriate to expected data size and requirements. Make active filters visible and easy to change or clear.
- For applicable products, consider guest checkout, trial access, or linked accounts to reduce friction. Do not add them if they conflict with authentication or functional requirements.
- Remember the Power Law of Practice (Lecture 4 slide 26): repeated tasks become faster with experience. Keep repeated task sequences predictable and enable more efficient paths for skilled users.

### Backend and network responsiveness

- Perform large or slow data transfers asynchronously so the interface remains responsive. Use the project's appropriate nonblocking mechanisms; do not block the main UI thread.
- Provide loading/progress feedback during slow operations and cancellation where technically feasible.
- Handle network failures and variable response times without freezing or misleading the user. Offer retry where appropriate and avoid accidental duplicate submissions.
- Consider backend performance, algorithms, data structures, databases, network delays, and query optimization. Use efficient SQL queries if the system uses SQL, or the relevant database's query mechanisms. Do not redesign the backend without authorization.

## 9. Accessibility and inclusive interaction

*Lecture 5, slides 7, 26, 28, 32–38 (supplementary slides).* Design for people with visual, hearing, motor, situational, and language-related barriers. Support screen readers, directional controllers, and keyboard interaction where relevant.

### 9.1 Navigation, focus, and semantic order

- Ensure the HTML/reading order follows the meaningful top-down task flow; screen readers follow document structure rather than visual position alone.
- Use semantic headings, navigation, forms, native interactive elements, and appropriate labels. Keep keyboard focus order logical and focus indication visible.
- Make important actions easy to reach (e.g., top or bottom of an appropriate layout or via shortcuts). Give frequently used tasks priority in navigation and focus order without stealing focus unexpectedly.
- Keep related elements together, simplify hierarchy, and minimize navigation steps. Important information must be discernible at a glance.
- Ensure dialogs and controls can be operated without a mouse. Provide alternatives to gestures, hover-only controls, or drag-only interactions where necessary.
- Provide meaningful visual feedback and suitable audio/touch feedback where supported. Do not make an essential message available only through sound or color.

### 9.2 Color and contrast

- Provide sufficient contrast between foreground and background for both text and meaningful icons; the lecture gives contrast ratios of 3:1 or 4.5:1.
- Practical web design target: use at least 4.5:1 for ordinary text and at least 3:1 for large text and meaningful non-text controls/icons. These category-specific targets operationalize the slide's ratios; the slide itself does not specify the categories.
- Combine color with meaningful text, icons, or other cues for error, success, selection, and status. Do not rely on red/green distinctions alone.
- Use colored text sparingly for emphasis, large headlines, or short snippets. Avoid colored long body copy. Check foreground/background combinations against the palette.
- Ensure text and important controls have sufficient size and visibility for the device and audience.

### 9.3 Accessibility text and alternative text

- Give meaningful, descriptive visible labels and accessible names to UI elements and links, including icon-only controls.
- Provide concise alternative text for informative images that communicates their relevant meaning. Include useful keywords naturally rather than listing keywords alone.
- Avoid repeating the adjacent caption or description in alternative text. Decorative images should not create redundant screen-reader announcements.
- Aim for concise alt text, around 125 characters when sufficient, reflecting the lecture's guidance. Do not treat 125 characters as a universal screen-reader cutoff; longer descriptions may be necessary for complex content.
- Use action verbs that describe what a control does rather than its visual appearance or a specific input method (e.g., `Add to wish list` rather than `Tap the heart`).
- If a control represents a property or toggle, expose its current state (checked/unchecked, on/off) rather than only naming its icon. For an action, describe the action itself.

## 10. Aesthetic and minimalist visual design

*Lecture 5, slides 25, 27, 39–49 (including illustrated composition comparisons).* Visual design should support understanding and task completion, not distract from them.

### 10.1 Typography and color palette

- Use legible, readable, and appropriate typography, including suitable web fonts when relevant. Keep headings, labels, body text, and secondary text visually distinguishable through hierarchy.
- Establish a coherent, limited color palette and use it consistently. Choose colors appropriate to the application and reserve emphasis for important content and actions.
- Maintain consistent spacing, sizes, alignment, and component styling. Use sufficient whitespace to separate unrelated groups and improve readability.
- Order content by importance. Present the proper amount of information and avoid clutter, indistinct elements, random placements, and confusing patterns.

### 10.2 Perception and grouping

Use the lecture's perception principles deliberately:

| Principle | Practical application |
| --- | --- |
| Proximity | Place related controls or information close together; separate unrelated groups. |
| Similarity | Give elements with the same function similar visual properties. |
| Matching patterns | Reuse recognizable visual and interaction patterns. |
| Closure | Make related items perceptible as a coherent whole through logical boundaries/grouping. |
| Unity | Make elements feel like parts of one coherent interface. |
| Continuity | Guide the eye through a logical flow using alignment and ordering. |

### 10.3 Visually pleasing composition

| Principle | Design rule |
| --- | --- |
| Balance | Distribute visual weight so the layout feels stable rather than lopsided. |
| Symmetry | Use visual symmetry when it supports structure and clarity; do not force it where hierarchy requires asymmetry. |
| Regularity | Use repeated alignment, consistent spacing, and predictable sizes. Avoid arbitrary placement. |
| Predictability | Put familiar interface elements in expected positions and use consistent layout patterns. |
| Sequentiality | Arrange elements in a logical reading or task order rather than randomly. |
| Economy | Limit unnecessary variations, decorative complexity, and competing styles. |
| Unity | Avoid fragmented layouts; make the screen read as a coherent whole. |
| Proportion | Use visually appropriate relationships between widths, heights, and elements. The lecture illustrates 1:1, 1:1.414, 1:1.618, 1:1.732, and 1:2 as pleasing proportions, not required ratios. |
| Simplicity | Prefer clear, understandable structures to unnecessarily complex arrangements. |
| Groupings | Organize related elements into meaningful groups with spacing, headings, or boundaries. |

## 11. Navigation, responsive design, and reusable patterns

*Lecture 4, slides 13–14, 20–21; Lecture 5, slides 3, 7, 10, 25–27, 32.*

- Keep navigation consistent and shallow where practical; ensure users know their current location and available destinations.
- Use design patterns appropriate to the interaction: **structural** (wizard), **navigation** (breadcrumbs), and **widgets** (dropdown lists). Do not use every pattern on every screen.
- Follow applicable platform conventions. The lectures reference UI Patterns, Material Design, and Apple Human Interface Guidelines as examples, not compulsory libraries or visual themes.
- Design for the actual device capabilities and limitations, including display size, input method, performance, and intermittent connectivity.
- For web applications, adapt layouts to relevant viewport sizes. Preserve reading order, discoverability of key actions, and comfortable controls when layouts change. Do not depend on hover for essential actions.
- Maintain useful system state, show actual activity rather than an apparently frozen interface, and order content by importance.

## 12. User-driven design and usability engineering process

*Lecture 4, slide 7; Lecture 5, slides 11–24, 50–53.*

Use an iterative **Design → Implement → Evaluate** cycle. Do not wait until acceptance testing to discover UX problems.

### 12.1 Design and task analysis

- Identify user groups, goals, important tasks, context, expected data volume, and which usability goals matter most.
- Base content and navigation on what users need to accomplish, not just what the system owner wants to display.
- Identify interface objects, actions, screen layouts, task paths, and potential errors before implementation.
- For new or substantially redesigned workflows, generate multiple inexpensive alternatives where useful. Involve users early with sketches or low-fidelity prototypes before committing to costly implementation.

### 12.2 Prototypes, wireframes, and journeys

- Sketch/wireframe early for ideation and validation; inexpensive drafts encourage feedback and are easier to change.
- Use wireflows to show screen transitions caused by user actions. Use click-through, scripted, animated, fully programmed, or physical/paper-in-device prototypes as appropriate.
- Progress from low-fidelity mockups (including scenarios or Wizard of Oz) to higher-fidelity interactive designs (e.g., HTML/CSS) and refined implementation after feedback.
- Choose prototype fidelity based on the stage of design and the question being evaluated: **breadth** (number of features), **depth** (degree of functionality), **look** (appearance/graphics), and **feel** (input method).

| Prototype | When to use |
| --- | --- |
| Horizontal | Broad coverage with shallow functionality; useful for initial overview, but not realistic end-to-end evaluation. |
| Vertical | Narrow feature coverage in depth; useful for realistic evaluation of an isolated workflow. |
| T prototype | Broad shallow coverage plus a few deeply implemented flows; useful for balanced evaluation. |
| Local | Narrow and shallow coverage of a specific interaction detail (e.g., icon, message, control behavior). |

For complex journeys, use the three zones shown in Lecture 5 slides 19–20:

1. **Actor, scenario, expectations:** identify persona, user story, and goals.
2. **Experience:** map phases, actions, thoughts/mindsets, and emotions.
3. **Opportunities:** identify potential improvements, ownership, and metrics.

### 12.3 Evaluation and iteration

- **Expert evaluation:** use the heuristics and task walkthroughs.
- **Predictive evaluation:** evaluate against an engineering model when applicable.
- **Empirical evaluation:** observe actual users completing representative tasks; obtain qualitative feedback.
- Track success rate, number of errors, task completion time, and subjective satisfaction (e.g., rating scales). Establish usability goals appropriate to the project rather than inventing numerical thresholds.
- Compare alternatives, track progress across retesting, and use findings for go/no-go decisions where appropriate. Do not knowingly release poor designs and rely on future versions to fix them.
- Automated checks and agent walkthroughs support evaluation but cannot substitute for observing real users. Never claim empirical validation without actual user testing.

## 13. Practical web implementation and acceptance checks for Codex

This section is an implementation checklist derived from the lecture rules above; the exact component/state conventions are practical adaptations, not additional literal lecture requirements.

### Before modifying code

- Read the repository instructions, relevant requirements, existing design system, routes, and components.
- Identify the target user role(s), the task, the primary action, the existing state transitions, and failure/recovery paths.
- For large changes, outline the layout and task flow or prepare a wireframe when useful. For small changes, keep planning proportionate.
- Check which heuristics and design principles are affected and whether any change conflicts with existing functionality or permissions.

### During implementation

- Reuse shared components, typography, palette, and layout rules. Keep screens visually and behaviorally consistent.
- Use real application data and existing handlers; do not create decorative controls that appear functional but do nothing. If a capability is unavailable, disclose the limitation or keep the control out of the interface as appropriate.
- For relevant data-driven pages, implement loading, populated, empty, error, and retry states. For forms, implement initial, validation, submitting, success, and failure states. For actions, implement enabled, disabled, pending, and completion states as applicable.
- Ensure loading and success messages reflect actual operation state. Avoid accidental repeated submissions; do not trap users during a recoverable failure.
- For tables and lists, ensure data, headings, controls, and filters are clear; support the required scale and workflows. Use row actions with clear labels and separate destructive actions from routine actions.
- For dialogs, provide a meaningful title, clear action labels, and an appropriate exit; support keyboard operation and focus behavior.
- Preserve input where possible after recoverable errors. Keep legitimate validation and permissions enforced on the appropriate side of the system.

### Final UI/UX checklist

Verify applicable items before considering the task complete. Record `Pass`, `Fail`, `Not applicable`, or `Not tested` rather than assuming compliance.

- [ ] Important user tasks and functional requirements are covered; no existing required behavior is broken.
- [ ] Novices can discover the task, returning users recognize the controls, and frequent users can work efficiently.
- [ ] Mandel's three rules and all applicable Nielsen heuristics are satisfied.
- [ ] The layout, naming, navigation, and interaction patterns are consistent with the rest of the application.
- [ ] The primary CTA is apparent, links communicate their destinations, and controls have clear affordances.
- [ ] Current location, selected items, active filters, and relevant system state are visible.
- [ ] Each meaningful interaction has timely feedback; slow requests show progress or loading and do not freeze the interface.
- [ ] Users can cancel, recover, undo, or override defaults where appropriate; destructive actions are differentiated and safe.
- [ ] Error messages are precise, readable, actionable, and do not expose technical or sensitive details.
- [ ] Forms accept legitimate input, use appropriate controls, and preserve entered data where possible after errors.
- [ ] Unnecessary steps are removed, frequent targets are easy to operate, and large data sets have appropriate navigation/search/filtering.
- [ ] Typography, spacing, alignment, grouping, composition, and palette form a coherent and readable design without clutter.
- [ ] Text and meaningful controls have adequate contrast; essential information does not rely only on color, audio, or hover.
- [ ] Keyboard navigation, visible focus, semantic/reading order, accessible labels, and meaningful alt text work where applicable.
- [ ] Relevant desktop and smaller viewport layouts remain usable and key actions remain accessible.
- [ ] Success, empty, loading, validation, error, and recovery states have been checked where applicable.
- [ ] Existing project build, lint, and relevant tests have been run when available; actual results are reported.
- [ ] Representative task walkthroughs cover both normal and failure paths. Actual user evaluation is reported only if conducted.

### Completion report

When handing off UI/UX work, briefly report:

- Changes implemented and the lecture principles addressed.
- Tests or walkthroughs actually executed and their results, including viewport and accessibility checks if performed.
- Any unresolved usability issues, trade-offs, unavailable backend functionality, untested items, and recommended user testing.

Do not claim completion based solely on visual appearance.

## Source references

- GUC CSEN603 – Software Engineering. Lecture 4: *Usability and UI/UX I*, 2026, slides 5–28.
- GUC CSEN603 – Software Engineering. Lecture 5: *Usability and UI/UX II*, 2026, slides 2–28 and supplementary slides 32–53.
- Both lectures acknowledge adaptation from MIT's User Interface Design and Implementation course.
- Design-pattern resources referenced by Lecture 5 slide 10 (optional reference material, not additional mandatory specifications): https://ui-patterns.com/ ; https://m3.material.io/ ; https://developer.apple.com/design/human-interface-guidelines
