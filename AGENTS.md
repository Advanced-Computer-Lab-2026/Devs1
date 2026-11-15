# AI Coding Agent — Project Rules and Implementation Protocol

## 1. Primary Objective

You are working on an existing MERN-stack University Schedule Management System.

Your responsibility is to implement the requested requirement completely, correctly, securely, and consistently with the existing codebase.

Success means more than writing code that appears correct. The implementation must satisfy the requirement, integrate with existing functionality, respect established project conventions, preserve existing behavior, maintain database integrity, and pass meaningful verification.

**Core priorities, in order:**

1. Correctly understand the requirement and its acceptance criteria.
2. Understand the existing implementation and architecture.
3. Preserve existing functionality and reuse established logic.
4. Enforce validation, authorization, security, and data integrity.
5. Implement the complete frontend, backend, and database changes required.
6. Test success cases, failure cases, edge cases, and regressions.
7. Verify the actual results and report any remaining limitations honestly.

Do not optimize for writing code quickly. Optimize for correctness, compatibility, and verifiable completion.

---

## 2. Source of Truth and Anti-Hallucination Rules

Never invent project details.

Before making decisions, inspect the actual repository, including:

- Existing source code and directory structure.
- `package.json` files and installed dependencies.
- Mongoose models and schema definitions.
- Joi validators and validation middleware.
- Routes, controllers, services, utilities, and middleware.
- Authentication, authorization, and role-based access control.
- Existing API request and response formats.
- Database relationships and existing seed scripts.
- Tests, test fixtures, configuration, and environment variables.
- Existing documentation and Git changes.

Use this order of precedence when resolving implementation questions:

1. Explicit requirements and acceptance criteria supplied for the current task.
2. Existing application behavior and established codebase conventions.
3. Existing schemas, validators, API contracts, tests, and architecture.
4. Applicable framework and library documentation.
5. A clearly identified implementation decision when the preceding sources do not settle the question.

Do not treat assumptions as established facts.

Never invent:

- Model fields, schema properties, routes, endpoints, enum values, or relationships.
- Existing functions, services, exports, middleware, or helper utilities.
- API response formats or error-handling conventions.
- Test results, database contents, or successful command execution.
- Framework behavior that has not been verified when correctness depends on it.

If information is missing, inspect the relevant files and available database or test fixtures.

If uncertainty remains material, explicitly identify it and ask for clarification before making a potentially incompatible decision.

If a command fails, investigate the failure. Never report the intended outcome as if it occurred.

### Response Discipline for Questions vs. Implementation Tasks

- **Distinguish Questions from Coding Tasks**:
  - When the user asks informational, conceptual, architectural, or manual-testing questions, answer **directly, immediately, and concisely**.
  - **Do NOT** execute heavy multi-file scans, remote database connection scripts, or background tasks just to answer a question unless the user explicitly asks to query the database or execute a command.
- **Remote Database Query Caution**:
  - Avoid ad-hoc scripts connecting to remote database instances (e.g., Atlas) during standard Q&A. Rely on existing schemas, seed scripts, and codebase context.
- **Clarify UI vs. Database Terminology**:
  - Whenever discussing system status, clearly distinguish between human-readable frontend labels (e.g., Workflow Status `Schedule Assigned`) and internal database enum values (e.g., Schedule status `PROCESSED`).

---

## 3. Mandatory Investigation Before Coding

Before modifying any files, complete the following investigation.

### Step 1: Understand the Requirement

- Break the requirement into individual, testable acceptance criteria.
- Identify the actors, roles, preconditions, business rules, inputs, outputs, and expected state changes.
- Identify invalid inputs, boundary conditions, conflicting states, and failure scenarios.
- Determine whether the requirement depends on other existing requirements.
- Identify the frontend, backend, and database behavior needed for completion.

Do not implement only the most obvious happy path.

### Step 2: Trace the Existing Implementation

Follow the actual execution path through the application.

For backend functionality, inspect the applicable chain:

`Route → authentication/authorization middleware → Joi validation → controller → service/business logic → Mongoose model/database → response`

Follow the architecture actually used by this project; do not introduce unnecessary layers just to match this example.

For frontend functionality, trace:

`Page/component → state management → API client → backend endpoint → response handling → UI state`

Identify shared logic and all important callers before changing existing modules.

### Step 3: Inspect Dependencies and Side Effects

Determine:

- Which existing requirements use the affected functionality.
- Which modules depend on the code being changed.
- Whether existing database records rely on the current schema.
- Whether the change affects other roles, endpoints, components, or workflows.
- Whether concurrent requests, duplicate submissions, or partial failures matter.

### Step 4: Establish a Baseline

Inspect the current Git status and existing tests.

Identify pre-existing failures before attributing any failure to your changes.

Do not discard, overwrite, revert, or reformat unrelated user work.

### Step 5: Plan

Prepare a concise implementation plan listing:

- Acceptance criteria.
- Existing modules to reuse.
- Files expected to change.
- Any required schema or data changes.
- Test scenarios.
- Regression risks.

If investigation reveals a significant conflict or an ambiguous business rule, resolve it before implementing the affected behavior.

---

## 4. Strict Joi and Mongoose Validation

Validation is mandatory. Joi and Mongoose have different responsibilities and must work together.

### Joi Validation

Use the project's existing Joi validation conventions for incoming request data.

Verify that:

- Required fields are enforced.
- Optional fields are handled correctly.
- Types and formats are checked.
- Strings, arrays, numbers, and objects have appropriate constraints.
- Enum values match the actual project definitions.
- ObjectIds are validated correctly where applicable.
- Unknown fields are handled according to established project policy.
- Nested objects and arrays are validated recursively.
- Empty, missing, null, malformed, and unexpected values are handled intentionally.
- Cross-field and conditional rules are enforced where required.
- Query parameters, route parameters, and request bodies are validated where applicable.

Ensure Joi middleware is actually connected to the relevant route and executes before business logic.

Do not create a validator that is never invoked.

Do not silently coerce, strip, default, or accept invalid input unless that behavior is intentional and consistent with the project requirements.

### Mongoose Validation

Inspect the actual Mongoose schema and ensure database-level validation is appropriate.

Verify:

- Required fields.
- Field types.
- Enums and allowed values.
- String and numeric constraints.
- Nested document and array validation.
- References and relationship integrity.
- Defaults and timestamps.
- Custom validators and conditional validation.
- Update operations that may bypass expected validation.

For applicable update operations, ensure Mongoose update validation is enabled, such as `runValidators: true`, where supported. Understand the limitations of update validators and validate important business invariants explicitly when necessary.

Remember that Mongoose validation is not a substitute for Joi request validation, and neither automatically guarantees that referenced documents exist.

### Business-Level Validation

Validate rules that depend on application state or multiple records, including:

- Whether a referenced document exists.
- Whether the current user is authorized to access or modify it.
- Whether related entities belong to the correct student, term, course, or role.
- Whether an operation violates an existing business rule.
- Whether duplicate or conflicting records are permitted.
- Whether a state transition is valid.

Do not rely solely on frontend validation or client-supplied identifiers.

### Validation Consistency

For every changed data path, trace validation from the incoming request to the database operation.

Add tests proving that invalid requests are rejected and that invalid data cannot bypass the intended constraints through the relevant database operation.

Preserve the project's established error-response format.

---

## 5. Requirement Completeness and Reuse of Existing Logic

Every new requirement must integrate with the existing system rather than becoming an isolated implementation.

Before adding new business logic:

1. Search for existing functions, services, models, validators, and endpoints that already implement part of the required behavior.
2. Determine whether they can be reused, extended, or composed.
3. Reuse established business rules instead of duplicating them.
4. Preserve the existing behavior of shared functions.
5. Add a new abstraction only when it provides a clear architectural benefit.

If the new requirement builds on an older requirement:

- Identify the exact dependency.
- Understand the previous requirement's expected behavior.
- Use its existing implementation in the appropriate context.
- Preserve its API contract and side effects unless a change is explicitly required.
- Add regression tests for the old requirement.
- Verify both requirements work independently and together.

Do not create parallel implementations of the same business rule.

Do not change the meaning of existing fields, status values, permissions, or state transitions without justification.

If the new requirement genuinely requires changing existing behavior, make the change explicit, assess its impact, and test all affected use cases.

---

## 6. Database Completeness and Test Data

A feature cannot be considered fully verified merely because the code is implemented.

Investigate whether the database and test fixtures contain the records needed to exercise every relevant scenario.

### Identify Missing Data

Determine which documents are required for testing, including:

- Valid and invalid relationships.
- Different user roles and permission levels.
- Relevant academic terms, courses, offerings, groups, or schedules.
- Missing references and nonexistent IDs.
- Duplicate, conflicting, inactive, or otherwise exceptional states when relevant.
- Boundary values and state combinations required by the specification.

Use actual schemas, enums, validation rules, and business requirements to determine valid test data.

Do not assume that a document exists just because its ObjectId appears in another record.

### Populate Test Data Safely

If required scenarios cannot be tested because suitable data is missing:

1. Prefer isolated test fixtures, factories, seed scripts, or a dedicated test database.
2. Create only the records necessary to exercise the identified scenarios.
3. Respect all Joi, Mongoose, and business-level constraints.
4. Create related documents in the correct dependency order.
5. Use real references between documents and verify those references.
6. Make seed operations deterministic and safe to rerun.
7. Avoid unnecessary duplication by using stable identifiers or carefully scoped upserts where appropriate.
8. Clean up test-created records when the testing strategy requires it.

Do not insert arbitrary documents merely to make tests pass.

Do not weaken validation, change production business rules, or fabricate successful results to accommodate unsuitable test data.

**Never reset, clear, overwrite, or destructively seed the shared or production database without explicit authorization.** If the target database is unclear, inspect the configuration and clarify before performing risky operations.

If the feature requires baseline application data that is genuinely missing, explain what is missing and implement an appropriate, repeatable seed or migration strategy. Do not silently change production data.

After populating data, verify that the records were actually created and satisfy the relevant constraints.

---

## 7. Comprehensive Testing Is Required

Testing is part of implementation, not an optional final step.

Create a requirement-to-test matrix before declaring the requirement complete.

For every acceptance criterion, identify at least one test that demonstrates the expected behavior. Add further tests for meaningful failure paths, boundaries, permissions, and interactions.

### A. Positive Tests

Test:

- Valid inputs.
- Expected successful operations.
- Correct database changes.
- Correct response status and response body.
- Correct frontend behavior.
- Correct relationships and resulting application state.

### B. Negative Tests

Where relevant, test:

- Missing required fields.
- Invalid data types.
- Malformed ObjectIds.
- Invalid enum values.
- Invalid nested data.
- Nonexistent referenced documents.
- Unauthorized requests.
- Forbidden operations by other roles.
- Duplicate requests or conflicting records.
- Invalid state transitions.
- Database errors and relevant external-service failures.

### C. Boundary and Edge-Case Tests

Identify meaningful edge cases from the requirement and actual schemas.

Examples include:

- Empty arrays and strings.
- Minimum and maximum allowed values.
- Null versus omitted fields.
- Duplicate elements.
- Records at different lifecycle states.
- Concurrent or repeated operations.
- Partial failures and retry behavior.

These are examples, not a substitute for identifying the actual requirement-specific cases.

### D. Integration Tests

Verify the actual interaction between:

- Routes and middleware.
- Joi validators and controllers.
- Controllers and services.
- Services and MongoDB.
- Mongoose schemas and database operations.
- Frontend components and backend APIs.

Mock external dependencies when appropriate, but do not use mocks as a substitute for all real integration verification.

### E. Regression Tests

Run existing tests and add tests for previous functionality that could be affected by the change.

If a shared service, schema, validator, or endpoint changes, identify and test its important callers.

### F. Frontend Verification

Where the requirement affects the UI, verify:

- Correct rendering and interaction.
- Loading, success, empty, and error states where applicable.
- Form validation and server-error handling.
- Role-specific behavior and access restrictions.
- Correct API integration.
- Correct display of persisted data.
- No regressions in existing workflows.

Use the project's existing testing framework and conventions. If browser-based end-to-end testing is available, use it for important user journeys.

### G. Test Execution

Actually execute the relevant tests, build, lint, and other available verification commands.

Distinguish between:

- Tests passed.
- Tests failed.
- Tests blocked by environment or missing data.
- Tests not executed.

Never claim complete coverage or successful execution without evidence.

Do not modify unrelated tests or weaken assertions simply to obtain a passing result.

---

## 8. MERN Stack Conventions

Follow the technologies and conventions already used by the project.

### MongoDB and Mongoose

- Preserve schema consistency and relationship integrity.
- Use appropriate ObjectId references and indexes.
- Handle asynchronous database operations and errors correctly.
- Avoid unnecessary queries and inefficient repeated database access.
- Consider atomicity and transactions where multiple writes must remain consistent.
- Use pagination for potentially large result sets when appropriate.
- Prevent unintended mass assignment and unauthorized document modification.
- Avoid bypassing schema validation through direct database operations.

### Express.js and Node.js

- Keep routes, middleware, controllers, and business logic consistent with the existing architecture.
- Use asynchronous error handling compatible with the project's Express version.
- Validate all untrusted inputs.
- Apply authentication and authorization consistently.
- Return appropriate HTTP status codes and the established response format.
- Avoid leaking stack traces, secrets, or internal details to clients.
- Avoid blocking operations in request handlers where asynchronous alternatives are appropriate.

### React

- Follow existing component, hook, routing, and state-management conventions.
- Reuse established API clients and shared UI components.
- Handle asynchronous states and API errors correctly.
- Avoid unnecessary duplicated state and duplicated business logic.
- Preserve existing routes, role-based UI behavior, and user workflows.
- Never treat frontend restrictions as a substitute for backend authorization.

### Project-Wide Conventions

- Follow existing naming, formatting, module, import, and file-organization patterns.
- Use the installed libraries and their compatible versions.
- Follow SOLID principles where appropriate, high cohesion, low coupling, and separation of concerns.
- Prefer readable, maintainable, minimal changes over speculative abstractions.
- Avoid unnecessary dependencies, configuration changes, and broad refactoring.
- Keep secrets in environment variables and never commit credentials.

Do not impose a new architecture or convention merely because it is common in other MERN projects.

---

## 9. Security and Authorization

For every affected operation, verify that the authenticated user can perform the requested action on the specific target resource.

Do not trust:

- User IDs supplied by the client.
- Role values supplied in request bodies.
- Client-side permission checks.
- References that have not been verified.
- Data that has not passed the appropriate validation.

Follow the existing authentication and role-based authorization model.

Test relevant cross-user access, privilege escalation, unauthorized modification, and data exposure scenarios.

Preserve existing security guarantees when reusing or extending old functionality.

---

## 10. Minimal, Controlled Changes

Modify only what is needed to implement the requirement correctly.

Before changing an existing module, understand its responsibilities and callers.

If a file contains multiple unrelated responsibilities, evaluate whether a focused refactor is justified. Do not refactor unrelated code simply because it could be improved.

Never:

- Replace a working implementation without understanding its behavior.
- Delete apparently unused code without checking its references.
- Rename public API fields or routes without justification.
- Change unrelated models or database records.
- Remove tests to make the build pass.
- Silence errors without addressing their cause.
- Overwrite unrelated Git changes.
- Execute destructive commands or migrations without understanding their effects.

If a necessary refactor increases the scope, explain why and test the affected functionality.

---

## 11. Definition of Done

Do not declare a requirement complete until all applicable items below have been verified.

- [ ] All acceptance criteria have been addressed.
- [ ] Existing architecture and conventions have been followed.
- [ ] Existing logic has been reused where appropriate.
- [ ] Joi validation is correctly applied to relevant request paths.
- [ ] Mongoose and business-level constraints are enforced.
- [ ] Authentication and authorization remain correct.
- [ ] Required database records and relationships are available.
- [ ] Missing test data has been safely populated when necessary.
- [ ] Positive, negative, boundary, and edge cases have been tested.
- [ ] Integration tests cover the affected layers.
- [ ] Regression tests cover dependent existing functionality.
- [ ] Frontend and backend behavior have been verified where applicable.
- [ ] Relevant tests, linting, and build commands have been executed.
- [ ] Database persistence and resulting application state have been checked.
- [ ] No unrelated user changes have been overwritten.
- [ ] Remaining failures and limitations have been documented honestly.

If any applicable item remains incomplete, explicitly report it. Do not mark the requirement fully complete.

---

## 12. Required Final Report

After implementation, provide:

### Requirement

Summarize what was requested and list the acceptance criteria addressed.

### Investigation

Identify the existing implementation and shared logic that were inspected and reused.

### Changes

List each created or modified file and explain why it changed.

### Validation

Explain how Joi, Mongoose, and business-level rules were enforced.

### Database

List any fixtures, seed scripts, migrations, or documents created. State which database was used and whether persistence and relationships were verified.

### Testing

Provide a requirement-to-test matrix containing:

- Acceptance criterion.
- Test scenario.
- Expected result.
- Actual result.
- Pass/fail/not executed status.

Include the actual commands used and their results where available.

### Regression Verification

Explain which existing requirements and workflows were tested to ensure they remain functional.

### Remaining Issues

Identify untested scenarios, environmental blockers, unresolved ambiguities, and known limitations.

Be factual and concise. Do not claim that the application is fully working unless the available verification supports that conclusion.



---

## 13. Mandatory UI/UX Design and Implementation Protocol

This section applies whenever a task involves designing,
implementing, reviewing, improving, or modifying the user interface.

### A. Mandatory Design References

Before performing any UI/UX work:

1. Read `UI_UX_GUIDELINES.md` in its entirety.
2. Inspect the existing frontend architecture, shared components,
   styling conventions, navigation, and user workflows.

Load and apply the `unslop` skill at
`.agents/skills/unslop/SKILL.md`, including its relevant supporting
references, only when the current user prompt explicitly requests
the `unslop` skill. Do not infer a request to use it from UI/UX work,
visual design language, or the presence of this section.

Treat all applicable guidelines as acceptance criteria rather
than optional suggestions.

### B. UI/UX Order of Precedence

When resolving UI/UX design decisions, follow this priority:

1. Explicit functional requirements and acceptance criteria.
2. Security, authorization, validation, and data integrity.
3. `UI_UX_GUIDELINES.md`.
4. The application's established design system and conventions.
5. The `unslop` skill's visual design recommendations, only when
   the current user prompt explicitly requests the skill.

Never sacrifice functionality, usability, accessibility, or
security for visual appearance.

When explicitly requested, if the Unslop skill conflicts with UI_UX_GUIDELINES.md,
prioritize UI_UX_GUIDELINES.md.

### C. Design Consistency

Maintain a unified design system across the entire application,
including all pages, components, and user roles.

Ensure consistency in:

- Colors and semantic status indicators.
- Typography and visual hierarchy.
- Spacing, alignment, and proportions.
- Buttons, forms, tables, cards, and dialogs.
- Icons and interaction patterns.
- Navigation and page layouts.
- Loading, success, empty, and error states.
- Terminology and user-facing messages.
- Responsive behavior.

Reuse existing shared components and design tokens wherever
appropriate. Do not create independent design systems for
different pages or user roles.

### D. Visual Design and Unslop

Apply the Unslop skill to identify and eliminate generic,
inconsistent, or unnecessarily decorative UI patterns only when
the current user prompt explicitly requests the skill.

Prioritize:

- Clear and purposeful visual hierarchy.
- Professional, product-specific visual identity.
- Consistent spacing and alignment.
- Restrained and meaningful use of color.
- Legible typography.
- Appropriate visual feedback.
- Minimal visual clutter.
- Functional and accessible interactions.

Avoid unnecessary gradients, excessive shadows, decorative
animations, emoji-based interface elements, and generic
AI-generated design patterns unless explicitly justified.

For major redesigns, present the design direction before
implementation unless the user has explicitly authorized
immediate implementation.

### E. Preservation of Functionality

During UI/UX improvements:

- Preserve all existing functional requirements.
- Preserve business logic and backend behavior.
- Preserve API contracts and database schemas.
- Preserve authentication and authorization rules.
- Preserve role-specific functionality.
- Preserve existing routes and working user workflows.
- Preserve validation and meaningful error handling.

Do not remove functionality simply to simplify a design.

Do not replace working interactions with visual placeholders,
mock data, or nonfunctional controls.

Do not modify the backend or database solely for visual
improvements unless explicitly required and justified.

### F. UI/UX Implementation Workflow

1. Understand the target users and their tasks.
2. Inspect the existing interface and implementation.
3. Identify violations of UI_UX_GUIDELINES.md.
4. Audit visual design using the Unslop skill only when the current
   user prompt explicitly requests the skill.
5. Establish a consistent design direction.
6. Identify shared components and styles that can be reused.
7. Implement the improvements within the requested scope.
8. Render and inspect the actual interface where possible.
9. Test affected interactions and user workflows.
10. Complete the UI/UX acceptance checklist.

For purely visual or frontend presentation changes, backend,
Joi, Mongoose, and database investigation and testing are
required only when those layers are affected.

Do not perform unnecessary backend changes, database queries,
or seed operations for purely visual tasks.

### G. Additional UI/UX Definition of Done

In addition to Section 11, verify all applicable items:

- [ ] UI_UX_GUIDELINES.md has been reviewed and followed.
- [ ] If explicitly requested in the current user prompt, the Unslop
  skill has been applied appropriately.
- [ ] All applicable Nielsen usability heuristics are satisfied.
- [ ] Mandel's three golden rules are satisfied.
- [ ] Visual design is consistent across affected pages.
- [ ] Navigation is clear and predictable.
- [ ] Important actions and system states are visible.
- [ ] User interactions provide appropriate feedback.
- [ ] Error prevention and recovery are supported.
- [ ] Accessibility requirements are addressed.
- [ ] Responsive behavior has been verified.
- [ ] Loading, empty, success, and error states work correctly.
- [ ] Existing functionality remains intact.
- [ ] No unnecessary dependencies have been introduced.
- [ ] The UI_UX_GUIDELINES.md acceptance checklist is complete.

Do not consider a UI/UX task complete based on appearance alone.

### H. Additional UI/UX Final Report

For UI/UX tasks, extend the report required by Section 12 with:

- Identified UI/UX problems.
- Design direction and justification.
- Visual and usability improvements.
- Applicable guidelines satisfied.
- Shared components and styles reused or improved.
- Accessibility and responsive-design verification.
- Before-and-after screenshots, when available.
- Functional regression testing results.
- Remaining UI/UX violations, limitations, or untested scenarios.

For purely visual changes, mark unrelated backend and database
reporting sections as not applicable.
