import "./adminFilters.css";
import TableSearch from "../components/TableSearch";
import { SkeletonLine } from "../components/ContentSkeleton";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
import { getAcademicTerms, getActiveAcademicTerm } from "../api/academicTermApi";
import { listCourseOfferings } from "../api/courseOfferingApi";
import {
  createStandardSchedule,
  getStandardSchedule,
  updateStandardSchedule,
} from "../api/standardScheduleApi";
import { MAJORS, statusLabel } from "./courseOfferingConstants";
import {
  buildTemplatePayload,
  componentRequired,
  findTemplateClashes,
  getOfferingCourse,
  getOfferingId,
  groupNumberFrom,
  isOfferingEligible,
  mapTemplateEntries,
  templateGroupOptions,
  validateTemplateForm,
} from "./standardScheduleTemplateFormLogic";
import "./advisorGraduationPlans.css";
import "./coordinatorGraduationPlans.css";
import "./advisorAdvisingStudents.css";
import "./coordinator.css";
import "./standardScheduleForm.css";

const initialForm = {
  name: "",
  academicTerm: "",
  major: "CS",
  semester: 1,
  groupNumber: 1,
  publicationStatus: "PUBLISHED",
};

const errorText = (error, fallback) => {
  const response = error.response?.data;
  const details = Array.isArray(response?.errors)
    ? response.errors
        .map(({ field, message }) => [field, message].filter(Boolean).join(": "))
        .filter(Boolean)
    : [];
  if (details.length) {
    return (response.message && response.message !== "Invalid request."
      ? response.message + " "
      : "Validation failed: ") + details.join("; ");
  }
  return getApiErrorMessage(error, fallback);
};

const termName = (term) => `${term.academicYear} ${statusLabel(term.season)}`;
const scopeKey = (form) =>
  [form.academicTerm, form.major, form.semester, form.groupNumber].join("|");

function TemplateStateWorkspace({ title, children }) {
  return (
    <main className="catalogue-filter-workspace advisor-plans-workspace coordinator-graduation-plans-page coordinator-plan-list-page advisor-directory-page template-workspace">
      <div className="advisor-plans-board">
        <div className="coordinator-plan-list-layout">
          <section className="advisor-plan-block coordinator-plans-card" aria-labelledby="template-editor-heading">
            <header className="advisor-plan-block-heading">
              <div className="advisor-plans-home-slot">
                <div className="advisor-plans-home-cutout">
                  <Link className="page-back-button" to="/coordinator/standard-schedules">
                    <span aria-hidden="true">←</span>Templates
                  </Link>
                </div>
              </div>
              <div className="coordinator-directory-title-row">
                <h1 id="template-editor-heading" className="template-page-title">{title}</h1>
              </div>
            </header>
            <div className="advisor-plan-block-body coordinator-plan-list template-main-body">
              {children}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}

export default function StandardScheduleFormPage() {
  const { templateId } = useParams();
  const isEditing = Boolean(templateId);
  const navigate = useNavigate();

  const confirmationDialog = useRef(null);
  const filterToggleRef = useRef(null);
  const filterCloseRef = useRef(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [originalCohort, setOriginalCohort] = useState(null);
  const [courseSearch, setCourseSearch] = useState("");
  const [selectionFilter, setSelectionFilter] = useState("ALL");
  const [componentFilter, setComponentFilter] = useState("ALL");
  const [pageError, setPageError] = useState("");
  const [pageAttempt, setPageAttempt] = useState(0);
  const [offeringAttempt, setOfferingAttempt] = useState(0);
  const [terms, setTerms] = useState([]);
  const [form, setForm] = useState(initialForm);
  const [selectedCourses, setSelectedCourses] = useState([]);
  const [assignedStudentsCount, setAssignedStudentsCount] = useState(0);
  const [availableOfferings, setAvailableOfferings] = useState([]);
  const [offeringsScopeKey, setOfferingsScopeKey] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingOfferings, setLoadingOfferings] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [offeringError, setOfferingError] = useState("");

  const toggleFilters = (open) => {
    setFiltersOpen(open);
    window.requestAnimationFrame(() => (open ? filterCloseRef : filterToggleRef).current?.focus());
  };

  useEffect(() => {
    let cancelled = false;
    const loadPage = async () => {
      setLoading(true);
      setPageError("");
      setFeedback(null);
      try {
        const termsResponse = await getAcademicTerms();
        const termList = termsResponse.data.terms || [];
        if (cancelled) return;
        setTerms(termList);

        if (isEditing) {
          const templateResponse = await getStandardSchedule(templateId);
          if (cancelled) return;
          const template = templateResponse.data.template;
          const storedGroup = groupNumberFrom(template.groupNumber ?? template.studyGroup);
          setForm({
            name: template.name || "",
            academicTerm: template.academicTerm?._id || template.academicTerm || "",
            major: template.major || "CS",
            semester: Number(template.semester) || 1,
            groupNumber: storedGroup || 1,
            publicationStatus: template.publicationStatus || "DRAFT",
          });
          setOriginalCohort({ major: template.major, semester: Number(template.semester) });
          setAssignedStudentsCount(templateResponse.data.assignedStudentsCount || 0);
          setSelectedCourses(mapTemplateEntries(template.courses || []));
        } else {
          let activeTermId = "";
          try {
            const activeResponse = await getActiveAcademicTerm();
            activeTermId = activeResponse.data.term?._id || "";
          } catch {
            activeTermId = "";
          }
          if (!activeTermId) {
            activeTermId = termList.find((term) => term.status === "ACTIVE")?._id || termList[0]?._id || "";
          }
          if (!cancelled) setForm((current) => ({ ...current, academicTerm: activeTermId }));
        }
      } catch (error) {
        if (!cancelled) {
          setPageError(errorText(error, "Failed to load template data."));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadPage();
    return () => {
      cancelled = true;
    };
  }, [isEditing, templateId, pageAttempt]);

  const currentScopeKey = scopeKey(form);
  const termId = form.academicTerm;
  const selectedMajor = form.major;
  const selectedSemester = form.semester;
  const selectedStudyGroup = form.groupNumber;

  useEffect(() => {
    let cancelled = false;
    if (!termId || !selectedMajor || !selectedSemester || !groupNumberFrom(selectedStudyGroup)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setAvailableOfferings([]);
      setLoadingOfferings(false);
      setOfferingsScopeKey("");
      setOfferingError("");
      return () => {
        cancelled = true;
      };
    }

    const loadOfferings = async () => {
      setLoadingOfferings(true);
      setOfferingError("");
      try {
        const response = await listCourseOfferings({
          academicTerm: termId,
          major: selectedMajor,
          semester: Number(selectedSemester),
          schedulableOnly: true,
        });
        if (cancelled) return;
        const offerings = (response.data.offerings || []).filter(
          (offering) => offering.isSchedulable !== false && isOfferingEligible(offering, {
            major: selectedMajor,
            semester: selectedSemester,
            groupNumber: selectedStudyGroup,
          })
        );
        setAvailableOfferings(offerings);
        setOfferingsScopeKey(currentScopeKey);
      } catch (error) {
        if (!cancelled) {
          setAvailableOfferings([]);
          setOfferingsScopeKey(currentScopeKey);
          setOfferingError(errorText(error, "Unable to load eligible course offerings."));
        }
      } finally {
        if (!cancelled) setLoadingOfferings(false);
      }
    };

    void loadOfferings();
    return () => {
      cancelled = true;
    };
  }, [currentScopeKey, selectedMajor, selectedSemester, selectedStudyGroup, termId, offeringAttempt]);

  const offeringsReady = offeringsScopeKey === currentScopeKey;
  const visibleOfferings = useMemo(
    () => offeringsReady ? availableOfferings : [],
    [availableOfferings, offeringsReady]
  );
  const resolvedSelectedCourses = useMemo(
    () => selectedCourses.map((entry) => {
      const currentOffering = visibleOfferings.find(
        (offering) => String(getOfferingId(offering)) === entry.courseOfferingId
      );
      if (!currentOffering) return entry;
      const course = getOfferingCourse(currentOffering);
      return {
        ...entry,
        offering: currentOffering,
        courseCode: course.code || entry.courseCode,
        courseName: course.name || entry.courseName,
        creditHours: Number(course.creditHours ?? entry.creditHours ?? 0),
      };
    }),
    [selectedCourses, visibleOfferings]
  );
  const totalCreditHours = useMemo(
    () => resolvedSelectedCourses.reduce((sum, entry) => sum + (Number(entry.creditHours) || 0), 0),
    [resolvedSelectedCourses]
  );
  const clashes = useMemo(
    () => findTemplateClashes(resolvedSelectedCourses, form.major),
    [resolvedSelectedCourses, form.major]
  );
  const formError = useMemo(
    () => validateTemplateForm(form, resolvedSelectedCourses),
    [form, resolvedSelectedCourses]
  );

  const changeField = (event) => {
    const { name, value } = event.target;
    const nextValue = name === "semester" || name === "groupNumber" ? Number(value) : value;
    setForm((current) => ({ ...current, [name]: nextValue }));
    setFeedback(null);

    if (name === "groupNumber") {
      setSelectedCourses((current) => current.map((entry) => {
        const needsLecture = componentRequired(entry.offering, "LECTURE");
        return {
          ...entry,
          lectureGroupNumber: needsLecture ? nextValue : "",
          tutorialGroupNumber: "",
          labGroupNumber: "",
        };
      }));
    }
  };

  const toggleOffering = (offering) => {
    const id = String(getOfferingId(offering));
    const selected = selectedCourses.find((entry) => entry.courseOfferingId === id);
    if (selected) {
      setSelectedCourses((current) => current.filter((entry) => entry.courseOfferingId !== id));
      return;
    }

    const course = getOfferingCourse(offering);
    const hasLecture = componentRequired(offering, "LECTURE");
    const lectureGroupNumber = hasLecture ? groupNumberFrom(form.groupNumber) : "";
    const firstTutorial = templateGroupOptions(offering, "TUTORIAL", form.major, form.groupNumber, { lectureGroupNumber })[0];
    const tutorialGroupNumber = firstTutorial?.groupNumber || "";
    const firstLab = templateGroupOptions(offering, "LAB", form.major, form.groupNumber, { lectureGroupNumber, tutorialGroupNumber })[0];

    setSelectedCourses((current) => [
      ...current,
      {
        courseOfferingId: id,
        offering,
        courseCode: course.code || "",
        courseName: course.name || "",
        creditHours: Number(course.creditHours || 0),
        lectureGroupNumber,
        tutorialGroupNumber,
        labGroupNumber: firstLab?.groupNumber || "",
      },
    ]);
    setFeedback(null);
  };

  const updateSelectedGroup = (offeringId, field, value) => {
    const normalizedValue = value === "" ? "" : Number(value);
    setSelectedCourses((current) => current.map((entry) => {
      if (entry.courseOfferingId !== offeringId) return entry;
      return {
        ...entry,
        [field]: normalizedValue,
        ...(field === "tutorialGroupNumber" ? { labGroupNumber: "" } : {}),
      };
    }));
    setFeedback(null);
  };

  const submit = async (event, confirmed = false) => {
    event?.preventDefault();
    if (submitting) return;
    if (offeringError || loadingOfferings || !offeringsReady) {
      setFeedback({ type: "error", text: offeringError || "Wait for the eligible course offerings to finish loading, then save again." });
      return;
    }
    if (formError) {
      setFeedback({ type: "error", text: formError });
      return;
    }
    if (clashes.length) {
      setFeedback({ type: "error", text: "Cannot save because the selected groups overlap: " + clashes[0] });
      return;
    }

    if (isEditing && assignedStudentsCount > 0 && !confirmed) {
      confirmationDialog.current.showModal();
      return;
    }
    confirmationDialog.current?.close();
    setSubmitting(true);
    setFeedback(null);
    try {
      const payload = buildTemplatePayload(form, resolvedSelectedCourses);
      if (isEditing) {
        await updateStandardSchedule(templateId, { ...payload, confirmAssignedSchedules: confirmed });
      } else {
        await createStandardSchedule(payload);
      }
      operationToast.success({
        key: isEditing ? `template-save:${templateId}` : "template-create",
        title: isEditing ? "Schedule template updated" : "Schedule template created",
        description: isEditing ? "The template changes were saved." : `${form.major} Semester ${form.semester} Group ${form.groupNumber} is ready to review.`,
      });
      navigate("/coordinator/standard-schedules");
    } catch (error) {
      if (error.response?.data?.assignedStudentsCount !== undefined) {
        setAssignedStudentsCount(error.response.data.assignedStudentsCount);
      }
      const message = errorText(error, "Unable to save standard schedule template.");
      setFeedback({ type: "error", text: message });
      operationToast.error({
        key: isEditing ? `template-save:${templateId}` : "template-create",
        title: isEditing ? "Unable to update schedule template" : "Unable to create schedule template",
        description: message,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const title = isEditing ? "Edit schedule template" : "Create schedule template";
  const search = courseSearch.trim().toLowerCase();
  const hasActiveCourseFilters = Boolean(search || selectionFilter !== "ALL" || componentFilter !== "ALL");
  const clearCourseFilters = () => {
    setCourseSearch("");
    setSelectionFilter("ALL");
    setComponentFilter("ALL");
  };
  const searchedOfferings = visibleOfferings.filter((offering) => {
    const id = String(getOfferingId(offering));
    const course = getOfferingCourse(offering);
    const isSelected = selectedCourses.some((entry) => entry.courseOfferingId === id);
    if (search && !`${course.code || ""} ${course.name || ""}`.toLowerCase().includes(search)) {
      return false;
    }
    if (selectionFilter === "SELECTED" && !isSelected) return false;
    if (selectionFilter === "UNSELECTED" && isSelected) return false;
    if (componentFilter === "TUTORIAL" && !componentRequired(offering, "TUTORIAL")) return false;
    if (componentFilter === "LAB" && !componentRequired(offering, "LAB")) return false;
    if (componentFilter === "LECTURE_ONLY" && (componentRequired(offering, "TUTORIAL") || componentRequired(offering, "LAB"))) {
      return false;
    }
    return true;
  });

  const scopeComplete = Boolean(termId && selectedMajor && selectedSemester && groupNumberFrom(selectedStudyGroup));
  const termInvalid = !termId;
  const studyGroupInvalid = !groupNumberFrom(selectedStudyGroup);
  const offeringsPending = scopeComplete && (loadingOfferings || !offeringsReady);
  const saveIssue = offeringError ? "Course offerings could not be loaded. Retry before saving."
    : offeringsPending ? "Checking eligible course offerings…"
    : formError || (clashes.length ? "Resolve the timetable clashes before saving." : "");
  const studentWord = assignedStudentsCount === 1 ? "student" : "students";
  const courseWord = resolvedSelectedCourses.length === 1 ? "course" : "courses";
  const creditWord = totalCreditHours === 1 ? "credit hour" : "credit hours";

  if (pageError) {
    return (
      <TemplateStateWorkspace title={title}>
        <div className="template-notice is-error" role="alert">
            <p>{pageError}</p>
            <button type="button" className="template-button action-text-button" onClick={() => setPageAttempt((value) => value + 1)}>Retry loading template</button>
        </div>
      </TemplateStateWorkspace>
    );
  }

  return (
    <main className="catalogue-filter-workspace advisor-plans-workspace coordinator-graduation-plans-page coordinator-plan-list-page advisor-directory-page template-workspace">
      <div className="advisor-plans-board">
        <dialog ref={confirmationDialog} className="template-update-dialog template-confirmation" aria-labelledby="template-update-title" aria-describedby="template-update-description"
          onKeyDown={(event) => {
            if (event.key !== "Tab") return;
            const buttons = [...event.currentTarget.querySelectorAll("button:not(:disabled)")];
            const target = event.shiftKey ? buttons.at(-1) : buttons[0];
            if (document.activeElement === (event.shiftKey ? buttons[0] : buttons.at(-1))) {
              event.preventDefault(); target?.focus();
            }
          }}>
          <h2 id="template-update-title">Update assigned schedules?</h2>
          <p id="template-update-description">
            This will update schedules for {assignedStudentsCount} assigned {studentWord}.
            {originalCohort && (originalCohort.major !== form.major || originalCohort.semester !== Number(form.semester))
              ? " Some students may remain assigned to a template whose new major or semester does not match their own."
              : " Their academic major and semester will remain unchanged."}
          </p>
          <div className="template-update-actions">
            <button type="button" className="template-button" autoFocus onClick={() => confirmationDialog.current.close()}>Cancel</button>
            <button type="button" className="template-button is-primary action-text-button" disabled={submitting} onClick={() => submit(null, true)}>{submitting ? "Updating schedules..." : "Update schedules"}</button>
          </div>
        </dialog>

        <form className="template-editor" onSubmit={submit} aria-busy={loading || submitting}>
          {loading && <span className="skeleton-status" role="status">Loading template configuration…</span>}
          <div className={`coordinator-plan-list-layout${filtersOpen ? " is-filters-open" : ""}`}>
            <section className="advisor-plan-block coordinator-plans-card" aria-labelledby="template-editor-heading">
              <header className="advisor-plan-block-heading">
                <div className="advisor-plans-home-slot">
                  <div className="advisor-plans-home-cutout">
                    <Link className="page-back-button" to="/coordinator/standard-schedules">
                      <span aria-hidden="true">←</span>Templates
                    </Link>
                  </div>
                </div>
                <div className="coordinator-directory-title-row">
                  <h1 id="template-editor-heading" className="template-page-title">{title}</h1>
                  <span className="coordinator-directory-student-count">
                    {loading ? <SkeletonLine width="110px" /> : <>{resolvedSelectedCourses.length} {courseWord} · {totalCreditHours} hrs</>}
                  </span>
                </div>
                {!filtersOpen && (
                  <div className="advisor-plans-home-slot coordinator-filter-slot">
                    <div className="advisor-plans-home-cutout coordinator-filter-cutout">
                      <button
                        ref={filterToggleRef}
                        className="page-back-button coordinator-filter-toggle"
                        type="button"
                        aria-label="Open filters"
                        title="Open filters"
                        aria-controls="template-editor-filters"
                        aria-expanded={filtersOpen}
                        onClick={() => toggleFilters(true)}
                      >
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
                          <path d="M4 5h16l-6 7v6l-4 2v-8L4 5Z" />
                        </svg>
                      </button>
                    </div>
                  </div>
                )}
              </header>

              <div className="advisor-plan-block-body coordinator-plan-list template-main-body">
                {feedback ? <div className={`template-notice ${feedback.type === "error" ? "is-error" : ""}`} role="alert">{feedback.text}</div> : null}
                {isEditing && assignedStudentsCount > 0 ? (
                  <div className="template-notice template-assignment-notice">
                    <strong>{assignedStudentsCount} {studentWord} assigned</strong>
                    <span>Saving updates their schedules. Their academic major and semester stay unchanged.</span>
                  </div>
                ) : null}

                <fieldset className={`template-fields${loading ? " is-loading" : ""}`} disabled={loading || submitting}>
                  <legend className="template-sr-only">Schedule template configuration</legend>

                  <section className="template-section" aria-labelledby="template-details-heading">
                    <div className="template-section-heading">
                      <h2 id="template-details-heading">Template details</h2>
                    </div>
                    <div className="template-details-grid">
                      <label className="template-field template-title-field">
                        Template title
                        <input type="text" name="name" maxLength="120" value={form.name} onChange={changeField} placeholder="e.g. Winter · CS semester 5 · Group 1" />
                      </label>
                      <label className="template-field">
                        <span>Academic term <span className="required-marker" aria-hidden="true">*</span></span>
                        <select name="academicTerm" value={form.academicTerm} onChange={changeField} required disabled={assignedStudentsCount > 0} aria-invalid={termInvalid || undefined} aria-describedby={assignedStudentsCount > 0 ? "template-locked-hint" : undefined}>
                          <option value="">Select a term</option>
                          {terms.map((term) => <option key={term._id} value={term._id}>{termName(term)}{term.status === "ACTIVE" ? " (Active)" : ""}</option>)}
                        </select>
                      </label>
                      <label className="template-field">
                        <span>Publication status <span className="required-marker" aria-hidden="true">*</span></span>
                        <select name="publicationStatus" value={form.publicationStatus} onChange={changeField} required disabled={assignedStudentsCount > 0} aria-describedby={assignedStudentsCount > 0 ? "template-locked-hint" : undefined}>
                          <option value="DRAFT">Draft</option>
                          <option value="PUBLISHED">Published</option>
                        </select>
                      </label>
                      <label className="template-field">
                        <span>Major <span className="required-marker" aria-hidden="true">*</span></span>
                        <select name="major" value={form.major} onChange={changeField} required>
                          {MAJORS.map((major) => <option key={major} value={major}>{major}</option>)}
                        </select>
                      </label>
                      <label className="template-field">
                        <span>Semester <span className="required-marker" aria-hidden="true">*</span></span>
                        <select name="semester" value={form.semester} onChange={changeField} required>
                          {Array.from({ length: 10 }, (_, index) => index + 1).map((semester) => <option key={semester} value={semester}>Semester {semester}</option>)}
                        </select>
                      </label>
                      <label className="template-field">
                        <span>Study group <span className="required-marker" aria-hidden="true">*</span></span>
                        <input type="number" name="groupNumber" min="1" max="999" value={form.groupNumber} onChange={changeField} required aria-invalid={studyGroupInvalid || undefined} aria-describedby="template-group-hint" />
                      </label>
                    </div>
                    <div className="template-details-hints">
                      <p id="template-group-hint">Lecture groups follow the study group number.</p>
                      {assignedStudentsCount > 0 ? <p id="template-locked-hint">Academic term and publication status are locked while students are assigned.</p> : null}
                    </div>
                  </section>

                  <div className="template-course-layout">
                    <section className="template-section" aria-labelledby="template-selected-heading">
                      <div className="template-section-heading"><h2 id="template-selected-heading">Selected courses <span className="template-count">{resolvedSelectedCourses.length}</span></h2><span>{totalCreditHours} {creditWord}</span></div>
                      <p className="template-section-description">Review the groups for each course. All required components must be assigned.</p>
                      {clashes.length > 0 ? <div className="template-notice is-error" role="alert"><strong>Timetable clash</strong><ul>{clashes.map((clash) => <li key={clash}>{clash}</li>)}</ul></div> : null}
                      {!loading && resolvedSelectedCourses.length === 0 ? <div className="template-empty"><strong>No courses selected</strong><p>Add courses from the available offerings to build this schedule.</p></div> : null}
                      <div className="template-course-list">
                        {loading && isEditing && [0, 1].map(index => <article key={index} className="template-course" aria-hidden="true">
                          <SkeletonLine width="105px" /><SkeletonLine width="68%" className="skeleton-caption-line" />
                        </article>)}
                        {resolvedSelectedCourses.map((entry) => {
                          const offering = visibleOfferings.find((item) => String(getOfferingId(item)) === entry.courseOfferingId) || entry.offering;
                          const course = getOfferingCourse(offering);
                          const courseCode = entry.courseCode || course.code || "Course offering";
                          const lectureRequired = componentRequired(offering, "LECTURE");
                          const tutorialRequired = componentRequired(offering, "TUTORIAL");
                          const labRequired = componentRequired(offering, "LAB");
                          const tutorialOptions = templateGroupOptions(offering, "TUTORIAL", form.major, form.groupNumber, entry);
                          const labOptions = templateGroupOptions(offering, "LAB", form.major, form.groupNumber, entry);
                          const selectedTutorial = groupNumberFrom(entry.tutorialGroupNumber);
                          const selectedLab = groupNumberFrom(entry.labGroupNumber);
                          const tutorialInvalid = tutorialRequired && (!selectedTutorial || !tutorialOptions.some((option) => option.groupNumber === selectedTutorial));
                          const labInvalid = labRequired && (!selectedLab || !labOptions.some((option) => option.groupNumber === selectedLab));
                          const issue = !offering ? "This offering is no longer available. Remove it and select a published offering."
                            : !scopeComplete ? "Complete the template details above to verify course eligibility."
                            : !isOfferingEligible(offering, form) ? `Not eligible for ${form.major}, semester ${form.semester}, study group ${form.groupNumber}. Remove this course and choose an eligible offering, or restore the previous template details.`
                            : validateTemplateForm(form, [entry]);
                          const issueId = `template-course-issue-${entry.courseOfferingId}`;
                          return (
                            <article key={entry.courseOfferingId} className={`template-course${issue ? " needs-review" : ""}`} aria-label={courseCode} aria-describedby={issue ? issueId : undefined}>
                              <div className="template-course-heading">
                                <div><strong>{courseCode}</strong><h3>{course.name || entry.courseName}</h3><span>{entry.creditHours} {entry.creditHours === 1 ? "credit hour" : "credit hours"}</span></div>
                                <button type="button" className="template-button is-remove action-text-button" aria-label={`Remove ${courseCode}`} onClick={() => setSelectedCourses((current) => current.filter((item) => item.courseOfferingId !== entry.courseOfferingId))}>Remove</button>
                              </div>
                              {issue ? <p id={issueId} className="template-course-issue"><strong>Needs attention.</strong> {issue}</p> : null}
                              {offering ? (
                                <div className="template-component-grid">
                                  {lectureRequired ? <div className="template-field"><span>Lecture group</span><div className="template-readonly">Group {form.groupNumber || "—"}<small>Follows study group</small></div></div> : null}
                                  {tutorialRequired ? (
                                    <label className="template-field">
                                      <span>Tutorial group <span className="required-marker" aria-hidden="true">*</span></span>
                                      <select aria-label={`${courseCode} tutorial group`} aria-invalid={tutorialInvalid || undefined} value={entry.tutorialGroupNumber} onChange={(event) => updateSelectedGroup(entry.courseOfferingId, "tutorialGroupNumber", event.target.value)}>
                                        <option value="">Select tutorial</option>{tutorialOptions.map((option) => <option key={option.groupNumber} value={option.groupNumber}>Group {option.groupNumber} · {option.label}</option>)}
                                      </select>
                                    </label>
                                  ) : null}
                                  {labRequired ? (
                                    <label className="template-field">
                                      <span>Lab group <span className="required-marker" aria-hidden="true">*</span></span>
                                      <select aria-label={`${courseCode} lab group`} aria-invalid={labInvalid || undefined} value={entry.labGroupNumber} onChange={(event) => updateSelectedGroup(entry.courseOfferingId, "labGroupNumber", event.target.value)} disabled={tutorialRequired && !entry.tutorialGroupNumber}>
                                        <option value="">Select lab</option>{labOptions.map((option) => <option key={option.groupNumber} value={option.groupNumber}>Group {option.groupNumber} · {option.label}</option>)}
                                      </select><small>{tutorialRequired ? "Matches the tutorial group." : "Matches the study group."}</small>
                                    </label>
                                  ) : null}
                                </div>
                              ) : null}
                            </article>
                          );
                        })}
                      </div>
                    </section>

                    <section className="template-section template-available" aria-labelledby="template-available-heading" aria-busy={offeringsPending}>
                      <div className="template-section-heading">
                        <div className="table-search-heading"><h2 id="template-available-heading">Available courses</h2><TableSearch label="Search available courses"><input type="search" value={courseSearch} onChange={(event) => setCourseSearch(event.target.value)} placeholder="Course code or name" /></TableSearch></div>
                        <span className="template-count">
                          {hasActiveCourseFilters ? `${searchedOfferings.length} / ${visibleOfferings.length}` : visibleOfferings.length}
                        </span>
                      </div>
                      <p className="template-section-description">
                        {scopeComplete
                          ? `Published offerings for ${form.major} · Semester ${form.semester} · Group ${form.groupNumber}`
                          : "Complete the template details above to load eligible offerings."}
                      </p>
                      {offeringsPending ? <span className="skeleton-status" role="status">Loading eligible offerings…</span> : null}
                      {offeringError ? <div className="template-notice is-error" role="alert"><p>{offeringError}</p><button type="button" className="template-button action-text-button" onClick={() => setOfferingAttempt((value) => value + 1)}>Retry offerings</button></div> : null}
                      {!loading && !scopeComplete ? <p className="template-empty">Choose a term, major, semester and valid study group to see available courses.</p> : null}
                      {!offeringsPending && scopeComplete && !offeringError && visibleOfferings.length === 0 ? <div className="template-empty"><strong>No eligible offerings</strong><p>No published courses match these template details. Check the cohort or choose another study group.</p></div> : null}
                      {!offeringsPending && visibleOfferings.length > 0 && searchedOfferings.length === 0 ? (
                        <div className="template-empty">
                          <p>{search ? `No courses match “${courseSearch}”.` : "No courses match the active filters."}</p>
                          <button type="button" className="template-button action-text-button" onClick={clearCourseFilters}>Clear filters</button>
                        </div>
                      ) : null}
                      <div className="template-offering-list">
                        {(loading || offeringsPending) && searchedOfferings.length === 0 && [0, 1, 2].map(index => <div key={index} className="template-offering" aria-hidden="true">
                          <div><SkeletonLine width="105px" /><SkeletonLine width="160px" className="skeleton-caption-line" /></div>
                          <SkeletonLine width="70px" />
                        </div>)}
                        {searchedOfferings.map((offering) => {
                          const id = String(getOfferingId(offering));
                          const course = getOfferingCourse(offering);
                          const selected = selectedCourses.some((entry) => entry.courseOfferingId === id);
                          const lectureOptions = templateGroupOptions(offering, "LECTURE", form.major, form.groupNumber);
                          const lectureMissing = componentRequired(offering, "LECTURE") && !lectureOptions.some((option) => option.groupNumber === groupNumberFrom(form.groupNumber));
                          return (
                            <div key={id} className={`template-offering${selected ? " is-selected" : ""}`}>
                              <div>
                                <strong>{course.code || "Unknown course"}</strong>
                                <p>{course.name}</p>
                                <small>{course.creditHours || 0} {(course.creditHours || 0) === 1 ? "credit hour" : "credit hours"}{selected ? " · Added to schedule" : ""}</small>
                                {lectureMissing ? <small>No lecture group matches study group {form.groupNumber}.</small> : null}
                              </div>
                              <button type="button" className="template-button action-text-button" aria-label={`${selected ? "Remove" : "Add"} ${course.code || "course"} ${selected ? "from" : "to"} schedule`} aria-pressed={selected} disabled={!selected && lectureMissing} onClick={() => toggleOffering(offering)}>{selected ? "Remove" : "Add"}</button>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  </div>
                </fieldset>
              </div>

              <footer className="template-save-bar">
                <div id="template-save-status" className={(saveIssue && !offeringsPending) || feedback?.type === "error" ? "is-blocked" : undefined} aria-live="polite">
                  <strong>{loading ? <SkeletonLine width="125px" /> : <>{resolvedSelectedCourses.length} {courseWord} · {totalCreditHours} {creditWord}</>}</strong>
                  <p>{loading ? <SkeletonLine width="180px" /> : saveIssue || (feedback?.type === "error" ? feedback.text : "Ready to save this template.")}</p>
                </div>
                <div className="template-save-actions">
                  <button type="button" className="template-button" disabled={submitting} onClick={() => navigate("/coordinator/standard-schedules")}>Cancel</button>
                  <button type="submit" className="template-button is-primary action-text-button" aria-describedby="template-save-status" disabled={loading || submitting || loadingOfferings || !offeringsReady || Boolean(saveIssue)}>{submitting ? "Saving template…" : isEditing ? "Save changes" : "Create standard template"}</button>
                </div>
              </footer>
            </section>

            <aside id="template-editor-filters" className="advisor-plan-block coordinator-filters-card" aria-labelledby="template-editor-filter-heading" hidden={!filtersOpen}>
              <header className="advisor-plan-block-heading coordinator-filters-heading">
                <h2 id="template-editor-filter-heading">Filters</h2><button type="button" className="admin-filter-reset" aria-label="Reset filters" title="Reset filters" onClick={() => clearCourseFilters()}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 10a9 9 0 1 1 2 8M3 4v6h6" /></svg>
    </button>
                <button ref={filterCloseRef} className="coordinator-filter-close" type="button" aria-label="Close filters" title="Close filters" onClick={() => toggleFilters(false)}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                    <path d="m6 6 12 12M18 6 6 18" />
                  </svg>
                </button>
              </header>
              <div className="advisor-plan-block-body coordinator-graduation-filters">

                <label>
                  Selection status
                  <select value={selectionFilter} onChange={(event) => setSelectionFilter(event.target.value)}>
                    <option value="ALL">All courses</option>
                    <option value="UNSELECTED">Not added yet</option>
                    <option value="SELECTED">Added to schedule</option>
                  </select>
                </label>
                <label>
                  Course components
                  <select value={componentFilter} onChange={(event) => setComponentFilter(event.target.value)}>
                    <option value="ALL">All components</option>
                    <option value="TUTORIAL">Has tutorial</option>
                    <option value="LAB">Has lab</option>
                    <option value="LECTURE_ONLY">Lecture only</option>
                  </select>
                </label>
                {hasActiveCourseFilters ? (
                  <div className="coordinator-filter-actions">
                    <button className="action-text-button" type="button" onClick={clearCourseFilters}>Clear filters</button>
                  </div>
                ) : null}
              </div>
            </aside>
          </div>
        </form>
      </div>
    </main>
  );
}
