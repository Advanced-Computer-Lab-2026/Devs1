# Current button and navigation inventory

Static source inventory, not an end-to-end routing test. Route expressions in shared handlers may belong to a different conditional branch; callback-only controls require their parent context. The tables below retain source expressions to make that distinction explicit. Includes rendered button declarations, navigation links and form-submit controls. Conditional controls depend on role, status and data. Dynamic labels and URLs are shown as source expressions. Repeated rows use the same control for each record. A callback without a route here may update local state, open a dialog, download data, or delegate to its parent; it is not evidence of a page redirect. No live transactions were performed.

## components/DatePicker.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| `Open ${label} calendar` | No route declared here | () => { setMonth(parseDate(value)); window.requestAnimationFrame(() => popupRef.current?.querySelector(`[data-date="${value \|\| today}"]`)?.focus()); } | 38 |
| Previous month | No route declared here | () => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1, 12)) | 53 |
| Next month | No route declared here | () => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1, 12)) | 55 |
| date.toLocaleDateString("en-GB", { dateStyle: "full" }) | No route declared here | () => pick(key) | 63 |
| Clear | No route declared here | () => pick("") | 76 |
| Today | No route declared here | () => pick(today) | 77 |

## components/DirectoryPagination.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| First page | No route declared here | () => pageTo(1) | 14 |
| Previous | No route declared here | () => pageTo(page - 1) | 15 |
| Next | No route declared here | () => pageTo(page + 1) | 19 |

## components/EditableTimeInput.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| `Increase ${label}` | No route declared here | () => step(1) | 40 |
| `Decrease ${label}` | No route declared here | () => step(-1) | 73 |
| `${label}: ${period}, switch to ${period === "AM" ? "PM" : "AM"}` | No route declared here | () => update(hour, minutes, period === "AM" ? "PM" : "AM") | 90 |

## components/HistoryBackLink.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| {children} | to | — | 4 |

## components/PageNavigationBar.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| <span aria-hidden="true">←</span> Back | /home | — | 8 |
| Home | /home | — | 11 |

## components/TableSearch.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| open ? `Close ${label.toLowerCase()}` : label | No route declared here | () => { setOpen(!open); if (!open) window.requestAnimationFrame(() => root.current?.querySelector("input")?.focus()); } | 26 |

## pages/AcademicHistoryPage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| isStudent ? (downloading ? "Preparing PDF" : "Download as PDF") : undefined | No route declared here | handleDownload | 130 |
| Summary | No route declared here | () => setSummaryOpen((open) => !open) | 404 |

## pages/AcademicTermForm.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| mode === "edit" ? "Close edit term" : "Close term creation form" | No route declared here | onCancel | 18 |
| Cancel | No route declared here | onCancel | 66 |
| {submitting ? "Saving..." : mode === "edit" ? "Save Updates" : "Create Academic Term"} | No route declared here | Submit: onSubmit | 67 |

## pages/AcademicTermsPage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Understood | No route declared here | onClose | 118 |
| Cancel | No route declared here | onCancel | 152 |
| {busy ? "Deleting..." : "Delete"} | No route declared here | onConfirm | 153 |
| Add Term | No route declared here | openCreateForm | 416 |
| `Edit ${termName}` | No route declared here | () => startEdit(term) | 487 |
| `Delete ${termName}` | No route declared here | () => setDeleteConfirmation({ termId: term._id, termName }) | 493 |

## pages/AdminHomePage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| <span> <Icon name={action.icon} /> </span> <div> <strong>{action.label}</strong> <small>{action.desc}</small> </div> <Icon name="chevron" /> | action.to | — | 128 |
| Home | /home | — | 226 |
| {navigationLabel} | to | — | 235 |
| Schedule History | /admin/schedule-history | — | 240 |

## pages/AdminPageShell.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| <span aria-hidden="true">←</span> Back | backTo | — | 18 |
| <BrandMark /> <span>University Schedule<br /><strong>Management System</strong></span> | /home | — | 21 |
| <span aria-hidden="true">←</span> Back | backTo | — | 40 |
| <BrandMark /> <span>University Schedule<br /><strong>Management System</strong></span> | /home | — | 43 |

## pages/AdvisingAcademicPlansPage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| <span aria-hidden="true">←</span> Home | /home | — | 23 |
| Refresh both | No route declared here | () => setRefreshVersion((value) => value + 1) | 26 |

## pages/AdvisingDirectoryLayout.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| <span aria-hidden="true">←</span> {backLabel} | backTo | — | 29 |
| Open filters | No route declared here | () => toggleFilters(true) | 45 |
| Reset filters | No route declared here | onResetFilters | 64 |
| Close filters | No route declared here | () => toggleFilters(false) | 70 |

## pages/AdvisingScheduleProcessingPanel.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Retry | No route declared here | refreshValidation | 183 |
| Cancel | No route declared here | () => setConfirming(null) | 245 |
| {saving ? "Saving..." : "Confirm student review"} | No route declared here | () => run("ready") | 246 |
| Refresh validation | No route declared here | refreshValidation | 253 |
| Mark Ready for Student Review | No route declared here | () => setConfirming("ready") | 254 |
| Cancel | No route declared here | () => setConfirming(null) | 279 |
| {saving ? "Processing..." : "Confirm processing"} | No route declared here | () => run("process") | 280 |
| Process schedule | No route declared here | () => setConfirming("process") | 287 |
| Cancel | No route declared here | () => setConfirming(null) | 310 |
| {saving ? "Reopening..." : "Confirm reopening"} | No route declared here | () => run("reopen") | 311 |
| Reopen schedule | No route declared here | Submit: (event) => { event.preventDefault(); if (trimmedReason && !reasonTooLong) setConfirming("reopen"); } | 318 |

## pages/AdvisingStudentDetailPage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| studentNavExpanded ? "Collapse navigation" : "Expand navigation" | No route declared here | () => setStudentNavExpanded((expanded) => !expanded) | 310 |
| Home | /home | — | 318 |
| Student details and schedule | `/advising/students/${studentId}` | — | 321 |
| Other student information | `/advising/students/${studentId}/other-details` | — | 324 |
| Academic history | `/advising/students/${studentId}/academic-history` | — | 327 |
| Extra-hours history | `/advising/students/${studentId}/extra-hours-requests/history` | — | 330 |
| Graduation plan | `/advising/students/${studentId}/graduation-plan` | — | 336 |
| Schedule | `/advising/students/${studentId}/schedule` | — | 340 |
| `Request removal of ${course.code}` | No route declared here | () => { setRemovalFeedback({ text: "", type: "" }); setRemovalCourseId(course.courseId); } | 556 |

## pages/AdvisingStudentHomePage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| <NavigationIcon path={icon} /> <span>{label}</span> <NavigationIcon path={forwardArrow} className="student-home-action-arrow" /> | path | — | 50 |
| Home | /home | — | 123 |
| {linkLabel} | path | — | 132 |
| Full schedule <span aria-hidden="true">→</span> | /my/schedule | — | 139 |

## pages/AdvisingStudentsPage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Clear filters | No route declared here | clearFilters | 211 |
| {student.fullName} | detailsLink | — | 252 |
| Open details | detailsLink | — | 303 |
| Academic history | `/advising/students/${student.studentId}/academic-history` | — | 306 |
| Schedule | `/advising/students/${student.studentId}/schedule` | — | 314 |
| Summary | No route declared here | () => setSummaryOpen((open) => !open) | 333 |

## pages/AdvisingSummary.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Retry advising summary | No route declared here | () => setRetry((value) => value + 1) | 83 |

## pages/AdvisorGraduationPlansPage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| `${student.draft ? "Edit" : "Create"} draft for ${student.studentName}` | `/advising/students/${encodeURIComponent(student.studentId)}/graduation-plan` | — | 66 |
| `Delete draft for ${student.studentName}` | No route declared here | () => onDelete({ ...student.draft, studentName: student.studentName }) | 74 |
| `View submitted plan for ${plan.studentName}` | `/advising/graduation-plans/${encodeURIComponent(plan.id)}` | — | 104 |
| <span aria-hidden="true">←</span> Home | /home | — | 172 |

## pages/AdvisorHomePage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| {label} | to | — | 107 |
| My notifications | /notifications | — | 132 |
| <ProfileLabel /> <Arrow /> | /my/profile | — | 133 |
| <LogoutLabel loading={loggingOut} /> | navigate("/login", { replace: true }) | handleLogout | 133 |

## pages/AppPageShell.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| <span aria-hidden="true">←</span> Back | backTo \|\| "/home" | — | 18 |
| <BrandMark /> <span>University Schedule<br /><strong>Management System</strong></span> | /home | — | 22 |

## pages/BachelorCataloguePage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Bachelor offerings | /admin/bachelor-offerings | — | 170 |
| New project | No route declared here | () => openForm(null) | 178 |
| {project.title} | No route declared here | () => setProjectDetails(project) | 211 |
| Edit | No route declared here | () => openForm(project) | 223 |
| `Delete ${project.code}` | No route declared here | () => setPendingDelete(project) | 224 |
| Close | No route declared here | closeProjectDialog | 256 |
| {saving ? "Saving..." : editingId ? "Save changes" : "Create project"} | No route declared here | Submit: handleSubmit | 325 |

## pages/BachelorMajors.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| {label} | No route declared here | () => setSelectedMajors((current) => current.includes(value) ? current.filter((item) => item !== value) : [...current, value]) | 19 |

## pages/BachelorOfferingChoices.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| `Remove ${offering.code} from draft` | No route declared here | () => run(offering.offeringId, () => removeAdvisingBachelorOffering(studentId, academicTermId, draft.version), "Unable to remove the bachelor project from the draft schedule.", "Bachelor offering removed") | 69 |
| `Add ${offering.code} to draft` | No route declared here | () => run(offering.offeringId, () => addAdvisingBachelorOffering(studentId, academicTermId, offering.offeringId, draft.version), "Unable to add the bachelor project to the draft schedule.", "Bachelor offering added") | 77 |

## pages/BachelorOfferingsPage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Bachelor Projects | /admin/bachelor-projects | — | 237 |
| New offering | No route declared here | openCreate | 245 |
| {offering.project?.title \|\| "Bachelor offering"} | No route declared here | () => setOfferingDetails(offering) | 283 |
| Edit meetings | No route declared here | () => openEdit(offering) | 298 |
| {busyId === offering.id ? (offering.publicationStatus === "PUBLISHED" ? "Unpublishing..." : "Publishing...") : offering.publicationStatus === "PUBLISHED" ? "Unpublish" : "Publish"} | No route declared here | () => runAction(offering, () => setBachelorOfferingPublication(offering.id, offering.publicationStatus === "PUBLISHED" ? "DRAFT" : "PUBLISHED"), "Unable to change publication.") | 300 |
| `Delete offering ${offering.project?.code ?? ""}` | No route declared here | () => setPendingDelete(offering) | 307 |
| Close | No route declared here | closeDialog | 349 |
| {saving ? "Saving..." : form.id ? "Save meetings" : "Create offering"} | No route declared here | Submit: handleSubmit | 453 |

## pages/BachelorProjectPanel.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| {saving ? "Saving..." : selected.takenThisTerm ? "Remove bachelor project" : "Unplan bachelor project"} | No route declared here | handleRemove | 107 |
| {saving ? "Saving..." : chosenOption?.takenThisTerm ? "Add bachelor project to this term" : `Plan bachelor project for ${seasonLabel(chosenSeason \|\| "SPRING")}`} | No route declared here | handleAdd | 154 |

## pages/CalendarConnectionPanel.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| {["open", "authorize"].includes(busy) ? ( <span className="loading-indicator" role="status">{busy === "open" ? "Opening…" : "Connecting…"}</span> ) : <><GoogleLogo />{status.status === "CONNECTED" ? "Open Google Calendar" : status.status === "DISCONNECTED" ? "Connect Google Calendar" : "Reconnect Google Calendar"}</>} | Connect/reconnect: Google authorization in new tab; connected: Google Calendar in new tab | () => run(status.status === "CONNECTED" ? "open" : "authorize") | 100 |
| {busy === "sync" ? <span className="loading-indicator" role="status">Synchronizing…</span> : "Synchronize processed schedule"} | Stays on schedule page | () => run("sync") | 105 |
| {busy === "disconnect" ? <span className="loading-indicator" role="status">Disconnecting…</span> : "Disconnect Google Calendar"} | Stays on schedule page | () => run("disconnect") | 106 |
| Refresh calendar connection | No route declared here | () => { setLoadingStatus(true); setReload((value) => value + 1); } | 111 |

## pages/ConfirmDialog.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Cancel | No route declared here | onCancel | 39 |
| {busy ? "Deleting..." : confirmLabel} | No route declared here | onConfirm | 42 |

## pages/CoordinatorExtraHoursRequestDetails.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Close | No route declared here | onClose | 49 |

## pages/CoordinatorExtraHoursRequestsPage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Clear filters | No route declared here | () => setFilters(initialFilters) | 197 |
| `View request details for ${request.student?.fullName \|\| "student unavailable"}, ${request.student?.studentId \|\| "ID unavailable"}, ${request.academicTerm ? `${request.academicTerm.season} ${request.academicTerm.academicYear}` : "term unavailable"}` | No route declared here | () => setDetailsRequest(request) | 251 |
| `Review request for ${request.student?.fullName \|\| "student unavailable"}` | No route declared here | () => openDecisionDialog(request) | 256 |
| Close | No route declared here | closeDecisionDialog | 287 |
| {savingDecision && pendingDecision === "REJECTED" ? "Rejecting request..." : "Reject request"} | No route declared here | () => saveDecision("REJECTED") | 310 |
| {savingDecision && pendingDecision === "APPROVED" ? "Approving request..." : "Approve request"} | No route declared here | () => saveDecision("APPROVED") | 318 |

## pages/CoordinatorGraduationPlanDetail.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| {exitExamSaving && pendingExitExamDecision === "REJECTED" ? "Rejecting exit exam..." : "Reject exit exam"} | No route declared here | () => submitExitExamDecision("REJECTED") | 123 |
| {exitExamSaving && pendingExitExamDecision === "APPROVED" ? "Accepting exit exam..." : "Accept exit exam"} | No route declared here | () => submitExitExamDecision("APPROVED") | 124 |
| <span aria-hidden="true">←</span> All plans | listLocation | — | 141 |
| {saving ? "Submitting…" : submitLabel} | navigate(listLocation, { replace: true }) | submitReview | 166 |

## pages/CoordinatorGraduationPlansPage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Reset filters | No route declared here | () => setSearchParams({}, { replace: true }) | 75 |
| Close filters | No route declared here | () => toggleFilters(false) | 78 |
| Clear filters | No route declared here | () => setSearchParams({}, { replace: true }) | 94 |
| <span aria-hidden="true">←</span> Home | /home | — | 102 |
| Open filters | No route declared here | () => toggleFilters(true) | 108 |
| `View plan for ${plan.studentName}` | { pathname: encodeURIComponent(plan.id), search } | — | 140 |

## pages/CoordinatorHomePage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Home | /home | — | 133 |
| label | to | — | 135 |
| My Notifications | /notifications | — | 159 |
| <ProfileLabel /> | /my/profile | — | 163 |
| <LogoutLabel loading={loggingOut} /> | navigate("/login", { replace: true }) | handleLogout | 164 |
| <span className="coordinator-link-icon"><Icon path={icon} /></span> <span className="coordinator-link-copy"> <strong id={`${to}-label`}>{label}</strong> <span className="coordinator-link-action" id={`${to}-action`}>{action} <Icon path={arrow} size={16} /></span> </span> | to | — | 176 |

## pages/CoordinatorMandatoryRemovalRequestsPage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Reset filters | No route declared here | () => setFilters(initialFilters) | 90 |
| Close filters | No route declared here | () => toggleFilters(false) | 93 |
| Clear filters | No route declared here | () => setFilters(initialFilters) | 125 |
| <span aria-hidden="true">←</span> Home | /home | — | 133 |
| Open filters | No route declared here | () => toggleFilters(true) | 149 |
| {request.student.fullName} | `/advising/students/${encodeURIComponent(request.student.studentId)}` | — | 190 |
| `View details of the ${request.course?.code \|\| "course"} removal request for ${request.student?.studentId \|\| "this student"}` | No route declared here | () => setSelectedId(request.id) | 228 |

## pages/CoordinatorStudentsPage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| {membershipLoading && pendingMembershipAction === "lookup" ? <LoadingIndicator>Looking up advisor...</LoadingIndicator> : "Look up"} | No route declared here | Submit: previewAdvisor | 447 |
| {membershipLoading && pendingMembershipAction === "add" ? "Adding advisor..." : "Add advisor"} | No route declared here | () => changeAdvisor("add") | 457 |
| {membershipLoading && pendingMembershipAction === "remove" ? "Removing advisor..." : "Remove advisor"} | No route declared here | () => changeAdvisor("remove") | 460 |
| Close | No route declared here | closeStudentModal | 492 |
| Manage advising draft | `/advising/students/${selected.studentId}` | — | 498 |
| {assignmentLoading ? "Saving..." : selected.advisor ? "Reassign advisor" : "Assign advisor"} | No route declared here | Submit: saveAdvisorAssignment | 547 |
| {templateAssigning ? "Assigning..." : selected.schedule?.templateId ? "Reassign schedule group" : "Assign schedule group"} | No route declared here | Submit: assignSelectedTemplate | 585 |
| {accountLoading ? "Updating account..." : selected.accountStatus === "ACTIVE" ? "Deactivate account" : "Activate account"} | No route declared here | changeAccountStatus | 646 |
| View schedule → | isAdministrator ? `/admin/students/${selected.studentId}/schedule` : `/coordinator/students/${selected.studentId}/schedule` | — | 664 |
| `View details for ${student.fullName}` | No route declared here | () => selectStudent(student.studentId) | 749 |
| `View schedule for ${student.fullName}` | isAdministrator ? `/admin/students/${student.studentId}/schedule` : `/coordinator/students/${student.studentId}/schedule` | — | 760 |
| `View schedule for ${student.fullName}` | No route declared here | — | 773 |

## pages/CourseCataloguePage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Understood | No route declared here | onClose | 120 |
| Cancel | No route declared here | onCancel | 164 |
| {busy ? "Deleting..." : confirmLabel} | No route declared here | onConfirm | 167 |
| Close | No route declared here | onClose | 393 |
| <span>{form.prerequisites.length ? `${form.prerequisites.length} selected` : "Choose prerequisites"}</span> | No route declared here | — | 633 |
| <span className="prereq-check">{isSelected ? "✓" : "+"}</span> <strong>{c.code}</strong> — {c.name} {c.recommendedSemester && ( <span className="meta-tag sem-tag prereq-sem-tag"> Sem {c.recommendedSemester} </span> )} | No route declared here | () => handlePrereqToggle(c._id) | 656 |
| ✕ | No route declared here | () => handlePrereqToggle(pId) | 687 |
| Cancel | No route declared here | onClose | 704 |
| {submitting ? "Saving Course..." : isEditing ? "Update Course" : "Add to Catalogue"} | No route declared here | Submit: (event) => { event.preventDefault(); if (submitting) return; const invalid = [...event.currentTarget.querySelectorAll("input:invalid, select:invalid")]; event.currentTarget.querySelectorAll("input[required][type='text']").forEach((field) => { if (!field.value.trim() && !invalid.includes(field)) invalid.push(field); }); if (!form.majors.length) invalid.push(event.currentTarget.querySelector(".course-majors-group")); if (!form.offeringSeasons.length) invalid.push(event.currentTarget.querySelector(".course-seasons-group")); if (!form.recommendedSemester) invalid.push(event.currentTarget.querySelector("#recommendedSemester")); if (invalid.length) { setShowRequiredErrors(true); (invalid[0].matches("input, select") ? invalid[0] : invalid[0].querySelector("input"))?.focus(); if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) { [...new Set(invalid)].forEach((field) => { field.getAnimations().forEach((animation) => animation.cancel()); field.animate([0, -5, 5, -4, 4, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 360, easing: "ease-in-out" }); }); } return; } onSubmit(event); } | 707 |
| {t === "ALL" ? "All Courses" : t === "HUMA" ? "Humanities" : t.charAt(0) + t.slice(1).toLowerCase() + "s"} | No route declared here | () => setTypeFilter(t) | 1049 |
| Import CSV | No route declared here | () => setImportModalOpen(true) | 1100 |
| Add New Course | No route declared here | openAddModal | 1108 |
| Edit Details | No route declared here | () => openEditModal(course) | 1161 |
| `Delete ${course.code}` | No route declared here | () => setDeleteConfirmation({ courseId: course._id, courseCode: course.code }) | 1162 |

## pages/CourseImportModal.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| {copying ? "Copying..." : "Copy a sample header row"} | No route declared here | async () => { setCopying(true); try { await navigator.clipboard.writeText(SAMPLE_CSV); setFailure("Sample CSV copied to the clipboard."); } catch { setFailure("Unable to copy the sample CSV. Please try again."); } finally { setCopying(false); } } | 186 |
| Close | No route declared here | handleClose | 208 |
| {busy ? (outcome?.dryRun ? "Importing..." : "Validating...") : outcome?.dryRun === false ? "Imported" : "Import now"} | No route declared here | handleConfirm | 211 |

## pages/CourseOfferingDetailPage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Edit offering <span aria-hidden="true">→</span> | `/admin/course-offerings/${offering.id}/edit` | — | 145 |
| Delete offering | No route declared here | () => setConfirmingDelete(true) | 151 |

## pages/CourseOfferingFormPage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Close | No route declared here | onCancel | 1141 |
| Add tutorial for {groupLabel(lecture)} | No route declared here | () => handleAddSlot("TUTORIAL", lecture) | 1282 |
| Add lab slot | No route declared here | () => handleAddSlot("LAB") | 1294 |
| Remove slot | No route declared here | () => removeGroupSlot(index) | 1579 |
| {saving ? "Saving..." : isEdit ? "Save course offering" : "Create course offering"} <span aria-hidden="true">→</span> | navigate("/admin/course-offerings", { replace: true, state: { academicTerm: response.data.offering.academicTerm, }, }) | Submit: handleSubmit | 1603 |
| Add instructor | No route declared here | onAdd | 1626 |
| Remove | No route declared here | () => onRemove(index) | 1662 |
| Add group | No route declared here | onAdd | 1681 |
| Remove | No route declared here | () => onRemove(index) | 1717 |

## pages/CourseOfferingListPage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Reset filters | No route declared here | () => { setMessage(""); setSelectedTermLabel(""); if (Object.values(filters).some((value) => value !== "" && value !== false)) setLoading(true); setFilters(EMPTY_FILTERS); } | 303 |
| Duplicate offerings | No route declared here | () => setShowDuplicateModal(true) | 319 |
| New offering | /admin/course-offerings/new | — | 324 |
| Retry | No route declared here | () => { setMessage(""); setLoading(true); setReload((value) => value + 1); } | 367 |
| {offering.courseDetails?.code \|\| "Course"} | `/admin/course-offerings/${offering.id}` | — | 413 |
| `Edit ${offering.courseDetails?.code \|\| "offering"}` | `/admin/course-offerings/${offering.id}/edit` | — | 442 |
| `Delete ${offering.courseDetails?.code \|\| "offering"}` | No route declared here | () => setPendingDelete({ id: offering.id, label: offering.courseDetails?.code \|\| "this offering" }) | 448 |

## pages/DashboardMenu.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| {optionLabel} | No route declared here | (event) => { const dropdown = event.currentTarget.closest("details"); dropdown.open = false; dropdown.querySelector("summary").focus(); onSelect(key); } | 31 |

## pages/DashboardNotifications.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| <ProfileLabel /> | /my/profile | — | 47 |
| <LogoutLabel loading={loggingOut} /> | No route declared here | onLogout | 48 |
| <span>All notifications</span> <span aria-hidden="true">→</span> | /notifications | — | 73 |

## pages/DuplicateOfferingsModal.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| View Target Term Offerings | No route declared here | handleFinish | 192 |
| Cancel | No route declared here | onClose | 279 |
| {busy ? "Duplicating Offerings..." : "Duplicate to Target Term"} | No route declared here | Submit: handleSubmit | 287 |

## pages/EligibleAdvisingCourses.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Retry available slots | No route declared here | onRetry | 89 |
| `Remove assigned ${component.label.toLowerCase()} group ${assignment[component.field]} from ${course.code}` | No route declared here | () => onRemove?.(course, component.type) | 155 |
| Close course groups | No route declared here | dismiss | 230 |
| {saving ? "Updating schedule..." : "Done"} | No route declared here | onDone | 240 |
| `${slotsOpen ? "Close" : "Choose"} course groups for ${course.name}` | No route declared here | () => toggleCourseSlots(course) | 571 |
| `Add ${course.name} to draft` | No route declared here | () => handleAddCourse(course, { mandatory: isMandatory }) | 581 |
| `${slotsOpen ? "Close" : "Change"} timetable groups for ${course.name}` | No route declared here | () => toggleCourseSlots(course) | 606 |
| `Remove ${course.name} from draft` | No route declared here | () => handleRemoveCourse(course) | 613 |
| {creatingDraft ? "Creating draft..." : "Create draft schedule"} | No route declared here | onCreateDraft | 803 |
| Open schedule | `/advising/students/${encodeURIComponent(studentId)}/schedule` | — | 808 |
| Retry timetable | No route declared here | () => setScheduleRetry((retry) => retry + 1) | 820 |
| Retry academic terms | No route declared here | () => setTermsRetry((retry) => retry + 1) | 883 |
| Retry eligible courses | No route declared here | retryEligibleCourses | 891 |
| {requestingExtraHours ? "Submitting request..." : "Submit extra-hours request"} | No route declared here | handleRequestExtraHours | 1216 |

## pages/EligibleSwapGroupsPage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| label | No route declared here | onClick | 40 |
| <span aria-hidden="true">←</span> My schedule | /my/schedule | — | 236 |
| View swap requests | /schedule/swap-requests | — | 265 |
| View or withdraw it | /schedule/swap-requests | — | 291 |
| {submitting ? "Submitting..." : "Submit swap request"} | No route declared here | submitRequest | 310 |

## pages/ExtraHoursPaymentWindow.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Close | No route declared here | onClose | 56 |
| <WalletIcon /> <span><strong>{busy ? "Paying..." : "Wallet"}</strong><small>Pay from your wallet balance</small></span> | No route declared here | onPayWithWallet | 85 |
| <CardIcon /> <span><strong>Stripe test checkout</strong><small>Enter test card details on Stripe. No real payment is processed.</small></span> | No route declared here | onPayWithCard | 89 |
| Close | No route declared here | onCloseInsufficientBalance | 104 |

## pages/ExtraHoursReceiptPage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| {downloading ? "Preparing PDF..." : "Download PDF"} | No route declared here | download | 84 |
| Print deferred-payment confirmation | No route declared here | () => window.print() | 87 |
| Try again | No route declared here | () => { setLoading(true); setAttempt((current) => current + 1); } | 98 |
| Payment history | /my/payment-history | — | 139 |
| Extra-hours request history | /my/extra-hours-requests/history | — | 140 |

## pages/ExtraHoursRequestDetails.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| {request.receiptType === "PAYMENT_RECEIPT" ? "View payment receipt" : "View deferred-payment confirmation"} | `/my/extra-hours-requests/${encodeURIComponent(request.requestId)}/receipt` | — | 68 |
| {withdrawingId === request.requestId ? "Withdrawing..." : "Withdraw request"} | No route declared here | () => onWithdraw(request) | 73 |

## pages/ExtraHoursRequestDirectory.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Close details | No route declared here | onClose | 56 |
| Payment history | /my/payment-history | — | 99 |
| Retry | No route declared here | () => { setLoading(true); setReload((value) => value + 1); } | 102 |
| {request.receiptType === "PAYMENT_RECEIPT" ? "Payment receipt" : "Confirmation"} | `/my/extra-hours-requests/${encodeURIComponent(request.requestId)}/receipt` | — | 128 |

## pages/ExtraHoursRequestHistory.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Try again | No route declared here | () => { setLoading(true); setAttempt((current) => current + 1); } | 95 |

## pages/ExtraHoursSettlementChoicePage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| {pendingGateway ? "Continue Stripe test payment" : "Retry Stripe test payment"} | navigate(`/my/extra-hours-payment/${encodeURIComponent(request.requestId)}`) | () => openCardCheckout(request) | 175 |
| {saving ? "Saving choice..." : choice.label} | No route declared here | () => handleChoose(request, choice.value) | 187 |
| {confirmingDeferredRequestId === request.requestId ? "Adding to installment..." : `Confirm EGP ${Number(request.totalCost).toLocaleString("en-US")} on next installment`} | No route declared here | () => handleConfirmDeferredCharge(request) | 202 |

## pages/ExtraHoursStripeCheckoutPage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| {submitting ? "Opening Stripe…" : "Try Stripe checkout again"} | No route declared here | startCheckout | 165 |
| View request history | /my/extra-hours-requests/history | — | 183 |
| {submitting ? "Checking…" : "Check payment status"} | No route declared here | () => checkStatus(sessionId) | 184 |
| {submitting ? "Opening Stripe…" : "Retry Stripe test payment"} | No route declared here | startCheckout | 186 |

## pages/FinancialRecordsPage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Try again | No route declared here | retry | 85 |
| exporting ? "Exporting..." : "Export CSV" | No route declared here | exportFilteredRecords | 166 |
| `View financial record for ${record.student?.fullName \|\| record.student?.studentId \|\| "student"}` | `/financial-records/${record.id}${suffix}` | — | 188 |
| <span aria-hidden="true">←</span> Back to results | `/financial-records${suffix}` | — | 302 |
| Close | No route declared here | () => setAdjustmentOpen(false) | 311 |
| {saving ? "Processing..." : record.availableActions.includes("REFUND") ? "Refund to wallet" : "Cancel deferred charge"} | No route declared here | Submit: handleAdjustment | 329 |
| <span aria-hidden="true">←</span> Back to results | `/financial-records${suffix}` | — | 337 |
| {record.reversedFrom.id} | `/financial-records/${record.reversedFrom.id}${suffix}` | — | 350 |
| {label(entry.recordType)} · {money(entry.amount)} · {label(entry.status)} | `/financial-records/${entry.id}${suffix}` | — | 357 |
| {record.availableActions.includes("REFUND") ? "Refund paid charge" : "Cancel unpaid deferred charge"} | No route declared here | () => { setFeedback(null); setShowReasonError(false); setAdjustmentOpen(true); } | 365 |

## pages/GraduationPlanBuilderPage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| <span aria-hidden="true">←</span> Graduation plans | /advising/graduation-plans | — | 181 |
| saveDraftLabel | No route declared here | () => handleSave("DRAFT") | 183 |
| Clear plan | No route declared here | () => setConfirmClear(true) | 258 |
| {pendingAction === "SUBMIT" ? "Submitting…" : "Submit plan"} | No route declared here | () => handleSave("SUBMIT") | 259 |
| Undo | No route declared here | () => setExitExamCourse("") | 272 |
| Use approved exit exam <span aria-hidden="true">→</span> | No route declared here | () => exitExamDialog.current.showModal() | 300 |
| Cancel | No route declared here | () => exitExamDialog.current.close() | 321 |
| Use approved exam | No route declared here | useApprovedExam | 322 |

## pages/GraduationPlanLayout.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Previous courses | No route declared here | () => scroll(-1) | 83 |
| Next courses | No route declared here | () => scroll(1) | 92 |
| `Remove ${course.code} from plan` | No route declared here | onRemove | 143 |

## pages/MandatoryCourseRemovalDecision.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| {busy ? "Saving decision..." : "Save decision"} | No route declared here | Submit: handleSubmit | 35 |

## pages/MandatoryCourseRemovalRequestForm.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| {busy ? "Sending request..." : "Send request"} | No route declared here | Submit: handleSubmit | 57 |
| Cancel | No route declared here | onCancel | 60 |

## pages/MandatoryRemovalRequestDetails.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Close | No route declared here | () => { if (!savingRef.current) onClose(); } | 78 |
| {request.student.fullName} | `/advising/students/${encodeURIComponent(request.student.studentId)}` | — | 105 |

## pages/MySlotChangeRequestsPage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| {withdrawingId === request.id ? "Withdrawing..." : "Withdraw request"} | No route declared here | () => handleWithdraw(request.id) | 223 |
| Request a slot change from my schedule | /my/schedule | — | 251 |

## pages/NormalBachelorProjectPanel.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| {saving ? "Assigning..." : "Assign bachelor project"} | No route declared here | Submit: (event) => { event.preventDefault(); void change(false); } | 104 |
| {saving ? "Removing..." : "Remove bachelor project"} | No route declared here | () => void change(true) | 111 |

## pages/NotificationsPage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Clear filters | No route declared here | clearFilters | 359 |
| Mark all notifications as read | No route declared here | handleMarkAllAsRead | 372 |
| Try again | No route declared here | () => { setLoading(true); setLoadFailed(false); setMessage(""); setRetryCount((count) => count + 1); } | 411 |
| Clear filters | No route declared here | clearFilters | 448 |
| {action.label} <span aria-hidden="true">→</span> | action.to | — | 487 |
| {markingId === notification._id ? "Marking…" : "Mark as read"} | No route declared here | () => handleMarkAsRead(notification._id) | 492 |

## pages/PaymentHistoryPage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Summary | No route declared here | () => setSummaryOpen((open) => !open) | 76 |
| My wallet | /my/wallet | — | 111 |
| Request history | /my/extra-hours-requests/history | — | 112 |
| {label} {history ? ` (${history[key].length})` : ""} | No route declared here | () => setActiveTab(key) | 126 |
| Try again | No route declared here | () => { setMessage(""); setLoading(true); setAttempt((current) => current + 1); } | 136 |

## pages/PendingWorkDashboardPage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| {student.fullName} | studentLink(student) | — | 26 |
| Summary <SummaryArrow /> | No route declared here | () => setOpen((expanded) => !expanded) | 101 |
| Summary <SummaryArrow /> | No route declared here | () => setSummaryOpen((open) => !open) | 211 |
| Refresh | No route declared here | () => setReload((value) => value + 1) | 249 |
| Retry | No route declared here | () => setReload((value) => value + 1) | 263 |

## pages/ProfilePage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Close profile | navigate(-1); navigate("/home", { replace: true }) | close | 112 |

## pages/ScheduleActivityHistoryPage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Clear filters | No route declared here | handleResetAllFilters | 160 |
| exportLabel | No route declared here | handleExportCsv | 174 |
| Retry history | No route declared here | () => setReload((value) => value + 1) | 185 |

## pages/ScheduleHistoryFilters.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Close filters | No route declared here | () => { panel.current.open = false; panel.current.querySelector("summary").focus(); } | 34 |
| Apply filters | No route declared here | Submit: (event) => { event.preventDefault(); if (draft.occurredFrom && draft.occurredTo && draft.occurredTo < draft.occurredFrom) { setError("The end date must be on or after the start date."); return; } setError(""); onApply(Object.fromEntries(Object.entries({ ...draft, search: draft.search.trim() }).filter(([, value]) => value !== ""))); } | 45 |
| Clear filters | No route declared here | () => { setDraft(emptyFilters); setError(""); onApply({}); } | 46 |

## pages/SchedulePage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| <span aria-hidden="true">←</span> {backLabel} | backTo | — | 52 |
| Clear selected course | No route declared here | onClearDetails | 70 |
| New swap request | /schedule/swap-groups | — | 403 |
| New swap request | No route declared here | — | 405 |
| View swap requests | /schedule/swap-requests | — | 407 |
| Continue editing draft | `/advising/students/${encodeURIComponent(studentId)}` | — | 428 |
| Print | No route declared here | () => window.print() | 437 |
| {downloading ? "Preparing PDF..." : "Download PDF"} <span aria-hidden="true">↓</span> | No route declared here | handleDownload | 440 |

## pages/SchedulingPreferencesPage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| <span aria-hidden="true">←</span> {backLabel} | backTo | — | 427 |
| Summary | No route declared here | () => setSummaryOpen((open) => !open) | 430 |
| saving ? "Saving preferences" : "Save preferences" | No route declared here | — | 442 |
| Advisory policy and guarantee rules | No route declared here | () => policyDialog.current?.showModal() | 448 |
| + Add preference | No route declared here | handleAddPreference | 535 |
| `Move preference ${index + 1} up` | No route declared here | () => handleMovePriority(index, "up") | 590 |
| `Move preference ${index + 1} down` | No route declared here | () => handleMovePriority(index, "down") | 600 |
| `Remove preference ${index + 1}` | No route declared here | () => handleRemovePreference(index) | 610 |
| Close advisory policy | No route declared here | () => policyDialog.current.close() | 663 |

## pages/SlotChangeDecisionForm.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Retry | No route declared here | () => setAttempt((value) => value + 1) | 87 |
| {busy ? "Saving decision..." : decision === "APPROVED" ? (chosen ? `Approve · move to group ${chosen.groupNumber}` : "Choose a replacement group") : decision === "REJECTED" ? "Reject request" : "Choose a decision"} | No route declared here | Submit: handleSubmit | 129 |

## pages/SlotChangeRequestDetails.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Close request details | No route declared here | close | 92 |
| Compare alternatives | No route declared here | () => setShowComparison(true) | 190 |

## pages/SlotChangeRequestForm.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| My slot-change requests | /my/slot-change-requests | — | 138 |
| your requests | /my/slot-change-requests | — | 186 |
| {submitting ? "Submitting request..." : "Submit request"} | No route declared here | Submit: handleSubmit | 208 |

## pages/SlotChangeRequestsPage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| <span aria-hidden="true">←</span> Home | /home | — | 150 |
| Open filters | No route declared here | () => toggleFilters(true) | 162 |
| Reset all filters | No route declared here | handleResetAllFilters | 198 |
| `Compare alternatives for ${request.student.studentId} ${request.course.code} ${request.componentType}` | No route declared here | () => setComparisonId(request.id) | 237 |
| `Open details for ${request.student.studentId} ${request.course.code} ${request.componentType} request` | No route declared here | () => openDetails(request.id) | 245 |
| Reset filters | No route declared here | () => handleResetAllFilters() | 263 |
| Close filters | No route declared here | () => toggleFilters(false) | 266 |
| {status \|\| "All statuses"} | No route declared here | () => updateParam("status", status) | 276 |
| Clear all filters | No route declared here | handleResetAllFilters | 301 |

## pages/SlotComparison.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Close comparison | No route declared here | dismiss | 76 |
| Retry comparison | No route declared here | () => { setError(""); setResult(null); setAttempt((value) => value + 1); } | 83 |

## pages/StandardScheduleFormPage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| <span aria-hidden="true">←</span> Templates | /coordinator/standard-schedules | — | 71 |
| Retry loading template | No route declared here | () => setPageAttempt((value) => value + 1) | 427 |
| Cancel | No route declared here | () => confirmationDialog.current.close() | 454 |
| {submitting ? "Updating schedules..." : "Update schedules"} | navigate("/coordinator/standard-schedules") | () => submit(null, true) | 455 |
| <span aria-hidden="true">←</span> Templates | /coordinator/standard-schedules | — | 465 |
| Open filters | No route declared here | () => toggleFilters(true) | 479 |
| `Remove ${courseCode}` | No route declared here | () => setSelectedCourses((current) => current.filter((item) => item.courseOfferingId !== entry.courseOfferingId)) | 585 |
| Retry offerings | No route declared here | () => setOfferingAttempt((value) => value + 1) | 628 |
| Clear filters | No route declared here | clearCourseFilters | 634 |
| `${selected ? "Remove" : "Add"} ${course.code \|\| "course"} ${selected ? "from" : "to"} schedule` | No route declared here | () => toggleOffering(offering) | 652 |
| Cancel | navigate("/coordinator/standard-schedules") | () => navigate("/coordinator/standard-schedules") | 668 |
| {submitting ? "Saving template…" : isEditing ? "Save changes" : "Create standard template"} | navigate("/coordinator/standard-schedules") | Submit: submit | 669 |
| Reset filters | No route declared here | () => clearCourseFilters() | 676 |
| Close filters | No route declared here | () => toggleFilters(false) | 679 |
| Clear filters | No route declared here | clearCourseFilters | 706 |

## pages/StandardScheduleListPage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Create Template | /coordinator/standard-schedules/new | — | 192 |
| Create your first template | /coordinator/standard-schedules/new | — | 207 |
| Edit / View | `/coordinator/standard-schedules/${tmpl._id}/edit` | — | 285 |
| `Delete standard schedule template for ${tmpl.major} Semester ${tmpl.semester} Group ${tmpl.groupNumber \|\| tmpl.studyGroup}` | No route declared here | () => handleDelete(tmpl) | 291 |

## pages/StandardStudentHomePage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| View schedule <span aria-hidden="true">→</span> | /my/schedule | — | 97 |
| <ProfileLabel /> | /my/profile | — | 109 |
| <LogoutLabel loading={loggingOut} /> | No route declared here | onLogout | 110 |
| <span>All notifications</span> <span aria-hidden="true">→</span> | /notifications | — | 135 |

## pages/StudentExitExamRequestsPanel.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Try again | No route declared here | refresh | 77 |

## pages/StudentGraduationPlansPanel.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Try again | No route declared here | refresh | 82 |

## pages/StudentScheduleHistory.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Retry schedule history | No route declared here | () => setRetry((value) => value + 1) | 35 |

## pages/SubmittedGraduationPlanDetails.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Close | No route declared here | onClose | 31 |

## pages/SwapCourseDetails.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| {statusLabel(type)} | No route declared here | () => setActiveType(type) | 16 |

## pages/SwapDialog.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Close modal | No route declared here | closeDialog \|\| onClose | 19 |

## pages/SwapGroupPicker.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| label | No route declared here | () => { setActiveIndex(selectedIndex); setOpen(!open); } | 62 |

## pages/SwapPageLayout.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| <span aria-hidden="true">←</span> My schedule | /my/schedule | — | 18 |

## pages/SwapRequestDetails.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Details | No route declared here | () => setView("details") | 31 |
| Schedule | No route declared here | () => setView("schedule") | 32 |
| {pendingRequestId === request.requestId ? "Completing..." : `Swap into ${requestFrom(request)}`} | No route declared here | () => onComplete(request.requestId) | 65 |
| {pendingRequestId === request.requestId ? "Withdrawing..." : "Withdraw request"} | No route declared here | () => onWithdraw(request.requestId) | 68 |

## pages/SwapRequestsPage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| <span aria-hidden="true">←</span> My schedule | /my/schedule | — | 120 |
| New swap request | /schedule/swap-groups | — | 121 |
| Try again | No route declared here | () => { setLoading(true); setMessage(""); setAttempt((current) => current + 1); } | 124 |
| <span aria-hidden="true">←</span> My schedule | /my/schedule | — | 128 |
| New swap request | /schedule/swap-groups | — | 132 |

## pages/WalletPage.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| Summary | No route declared here | () => setSummaryOpen((open) => !open) | 100 |
| View payment history | /my/payment-history | — | 119 |

## pages/auth/AuthPages.jsx

| Button / control | Route expressions in handler (may be conditional) | Handler / local action | Line |
|---|---|---|---|
| label | No route declared here | () => setVisible((value) => !value) | 28 |
| ← Back | backTo | — | 102 |
| {loading ? "Logging in..." : "Log in"} <span aria-hidden="true">→</span> | navigate("/home", { replace: true }) | Submit: handleSubmit | 168 |
| Forgot password? | /forgot-password | — | 171 |
| {loading ? "Sending OTP..." : "Send OTP"} <span aria-hidden="true">→</span> | navigate("/reset-password", { state: { email } }) | Submit: handleSubmit | 201 |
| Return to login <span aria-hidden="true">→</span> | navigate("/login", { replace: true, state: { message: "Password reset successful. You can now log in." } }) | () => navigate("/login", { replace: true, state: { message: "Password reset successful. You can now log in." } }) | 239 |
| {loading ? "Resetting password..." : "Reset password"} <span aria-hidden="true">→</span> | No route declared here | Submit: handleSubmit | 253 |

