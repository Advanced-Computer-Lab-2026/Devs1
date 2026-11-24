import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
import { getAcademicTerms, getActiveAcademicTerm } from "../api/academicTermApi";
import { listCourseOfferings } from "../api/courseOfferingApi";
import {
  createStandardSchedule,
  getStandardSchedule,
  updateStandardSchedule,
} from "../api/standardScheduleApi";
import AppPageShell from "./AppPageShell";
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
import "./coordinator.css";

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

export default function StandardScheduleFormPage() {
  const { templateId } = useParams();
  const isEditing = Boolean(templateId);
  const navigate = useNavigate();

  const confirmationDialog = useRef(null);
  const [originalCohort, setOriginalCohort] = useState(null);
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

  useEffect(() => {
    let cancelled = false;
    const loadPage = async () => {
      setLoading(true);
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
          setFeedback({ type: "error", text: errorText(error, "Failed to load template data.") });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadPage();
    return () => {
      cancelled = true;
    };
  }, [isEditing, templateId]);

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
  }, [currentScopeKey, selectedMajor, selectedSemester, selectedStudyGroup, termId]);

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
    if (loadingOfferings || !offeringsReady) {
      setFeedback({ type: "error", text: "Wait for the eligible course offerings to finish loading, then save again." });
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
        title: isEditing ? "Schedule template updated" : "Schedule template created",
        description: isEditing ? "The template changes were saved." : `${form.major} Semester ${form.semester} Group ${form.groupNumber} is ready to review.`,
      });
      navigate("/coordinator/standard-schedules");
    } catch (error) {
      if (error.response?.data?.assignedStudentsCount !== undefined) {
        setAssignedStudentsCount(error.response.data.assignedStudentsCount);
      }
      setFeedback({ type: "error", text: errorText(error, "Unable to save standard schedule template.") });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <AppPageShell
        eyebrow="COORDINATOR"
        title={isEditing ? "Edit schedule template" : "Create schedule template"}
        backTo="/coordinator/standard-schedules"
        backLabel="Templates"
      >
        <div className="admin-panel"><p className="admin-hint loading-indicator">Loading template configuration…</p></div>
      </AppPageShell>
    );
  }

  return (
    <AppPageShell
      eyebrow="COORDINATOR · SCHEDULE TEMPLATES"
      title={isEditing ? "Edit standard schedule template" : "Create standard schedule template"}
      description="Build the normal student schedule for one academic term, major, semester, and study group."
      backTo="/coordinator/standard-schedules"
      backLabel="Templates"
      wide
    >
      {feedback ? <div className={`feedback feedback-${feedback.type}`} role="alert" style={{ marginBottom: 18 }}>{feedback.text}</div> : null}

      {isEditing && assignedStudentsCount > 0 ? (
        <div className="admin-panel" style={{ marginBottom: 18, borderLeft: "4px solid #ffc107" }}>
          <strong>Assigned to {assignedStudentsCount} student(s).</strong>
          <p className="admin-hint" style={{ marginBottom: 0 }}>
            Changes will update the assigned student schedules. Their academic major and semester will remain unchanged. The academic term and publication status cannot change while students are assigned.
          </p>
        </div>
      ) : null}

      <dialog ref={confirmationDialog} className="template-update-dialog" aria-labelledby="template-update-title" aria-describedby="template-update-description"
        onKeyDown={(event) => {
          if (event.key !== "Tab") return;
          const buttons = [...event.currentTarget.querySelectorAll("button:not(:disabled)")];
          const target = event.shiftKey ? buttons.at(-1) : buttons[0];
          if (document.activeElement === (event.shiftKey ? buttons[0] : buttons.at(-1))) {
            event.preventDefault();
            target?.focus();
          }
        }}>
        <h2 id="template-update-title">Update assigned schedules?</h2>
        <p id="template-update-description">
          This will update schedules for {assignedStudentsCount} assigned students.
          {originalCohort && (originalCohort.major !== form.major || originalCohort.semester !== Number(form.semester))
            ? " Some students may remain assigned to a template whose new major or semester does not match their own."
            : " Their academic major and semester will remain unchanged."}
        </p>
        <div className="template-update-actions">
          <button type="button" className="secondary-button" autoFocus onClick={() => confirmationDialog.current.close()}>Cancel</button>
          <button type="button" className="primary-button" disabled={submitting} onClick={() => submit(null, true)}>Update schedules</button>
        </div>
      </dialog>
      <form className="standard-schedule-form" onSubmit={submit}>
        <section className="admin-panel" style={{ marginBottom: 20 }}>
          <h2 style={{ fontSize: "1.1rem", margin: "0 0 16px" }}>Template scope</h2>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 16 }}>
            <label className="admin-field" style={{ display: "grid", gap: 6 }}>Academic term *
              <select name="academicTerm" value={form.academicTerm} onChange={changeField} required disabled={assignedStudentsCount > 0}>
                <option value="">Select a term</option>
                {terms.map((term) => <option key={term._id} value={term._id}>{termName(term)}{term.status === "ACTIVE" ? " (Active)" : ""}</option>)}
              </select>
            </label>
            <label className="admin-field" style={{ display: "grid", gap: 6 }}>Major *
              <select name="major" value={form.major} onChange={changeField} required>
                {MAJORS.map((major) => <option key={major} value={major}>{major}</option>)}
              </select>
            </label>
            <label className="admin-field" style={{ display: "grid", gap: 6 }}>Semester *
              <select name="semester" value={form.semester} onChange={changeField} required>
                {Array.from({ length: 10 }, (_, index) => index + 1).map((semester) => <option key={semester} value={semester}>Semester {semester}</option>)}
              </select>
            </label>
            <label className="admin-field" style={{ display: "grid", gap: 6 }}>Study group *
              <input type="number" name="groupNumber" min="1" max="999" value={form.groupNumber} onChange={changeField} required />
              <span className="admin-hint">Lecture group numbers are fixed to this study group.</span>
            </label>
            <label className="admin-field" style={{ display: "grid", gap: 6 }}>Publication status *
              <select name="publicationStatus" value={form.publicationStatus} onChange={changeField} required disabled={assignedStudentsCount > 0}>
                <option value="DRAFT">Draft</option>
                <option value="PUBLISHED">Published</option>
              </select>
            </label>
            <label className="admin-field" style={{ display: "grid", gap: 6 }}>Template title (optional)
              <input type="text" name="name" maxLength="120" value={form.name} onChange={changeField} placeholder="e.g. Fall 2026 CS Group 1" />
            </label>
          </div>
        </section>

        <section className="admin-panel" style={{ marginBottom: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <div>
              <h2 style={{ fontSize: "1.1rem", margin: 0 }}>Selected course offerings</h2>
              <p className="admin-hint" style={{ margin: "4px 0 0" }}>
                {resolvedSelectedCourses.length} selected · {totalCreditHours} credit hours. Each course is identified by its course offering ID.
              </p>
            </div>
          </div>
          {clashes.length > 0 ? (
            <div className="feedback feedback-error" role="alert" style={{ marginTop: 14 }}>
              <strong>Timetable clash</strong>
              <ul>{clashes.map((clash) => <li key={clash}>{clash}</li>)}</ul>
            </div>
          ) : null}

          {resolvedSelectedCourses.length === 0 ? <p className="admin-hint">No course offerings selected yet.</p> : null}
          <div style={{ display: "grid", gap: 14, marginTop: 14 }}>
            {resolvedSelectedCourses.map((entry) => {
              const offering = visibleOfferings.find((item) => String(getOfferingId(item)) === entry.courseOfferingId) || entry.offering;
              const course = getOfferingCourse(offering);
              const courseName = entry.courseCode || course.code || "Course offering";
              const lectureRequired = componentRequired(offering, "LECTURE");
              const tutorialRequired = componentRequired(offering, "TUTORIAL");
              const labRequired = componentRequired(offering, "LAB");
              const tutorialOptions = templateGroupOptions(offering, "TUTORIAL", form.major, form.groupNumber, entry);
              const labOptions = templateGroupOptions(offering, "LAB", form.major, form.groupNumber, entry);
              const missingOffering = !offering;

              return (
                <article key={entry.courseOfferingId} className="admin-panel" style={{ padding: 16 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                    <div>
                      <strong>{courseName}</strong>{course.name ? " · " + course.name : ""}
                      <div className="admin-hint">Course offering ID: {entry.courseOfferingId} · {entry.creditHours} credit hours</div>
                    </div>
                    <button type="button" className="secondary-button" onClick={() => setSelectedCourses((current) => current.filter((item) => item.courseOfferingId !== entry.courseOfferingId))}>Remove</button>
                  </div>
                  {missingOffering ? <p className="feedback feedback-error" role="alert">This offering is no longer available. Remove it and select a currently published offering.</p> : null}
                  {!missingOffering ? (
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14, marginTop: 14 }}>
                      {lectureRequired ? (
                        <div className="admin-field">
                          Lecture group *
                          <div style={{ padding: "9px 12px", border: "1px solid var(--ui-line)", borderRadius: 6, background: "var(--ui-bg)" }}>Group {form.groupNumber} (locked to study group)</div>
                        </div>
                      ) : null}
                      {tutorialRequired ? (
                        <label className="admin-field" style={{ display: "grid", gap: 6 }}>Tutorial group *
                          <select value={entry.tutorialGroupNumber} onChange={(event) => updateSelectedGroup(entry.courseOfferingId, "tutorialGroupNumber", event.target.value)}>
                            <option value="">Select a tutorial group</option>
                            {tutorialOptions.map((option) => <option key={option.groupNumber} value={option.groupNumber}>Group {option.groupNumber} · {option.label}</option>)}
                          </select>
                          {!entry.lectureGroupNumber ? <span className="admin-hint">The course must have lecture group {form.groupNumber} before its tutorials can be selected.</span> : null}
                        </label>
                      ) : null}
                      {labRequired ? (
                        <label className="admin-field" style={{ display: "grid", gap: 6 }}>Lab group * (matches the tutorial group)
                          <select value={entry.labGroupNumber} onChange={(event) => updateSelectedGroup(entry.courseOfferingId, "labGroupNumber", event.target.value)} disabled={tutorialRequired && !entry.tutorialGroupNumber}>
                            <option value="">Select a lab group</option>
                            {labOptions.map((option) => <option key={option.groupNumber} value={option.groupNumber}>Group {option.groupNumber} · {option.label}</option>)}
                          </select>
                        </label>
                      ) : null}
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        </section>

        <section className="admin-panel" style={{ marginBottom: 24 }}>
          <h2 style={{ fontSize: "1.1rem", margin: "0 0 4px" }}>Eligible published course offerings</h2>
          <p className="admin-hint" style={{ marginTop: 0 }}>
            {form.major} · Semester {form.semester} · Study group {form.groupNumber} · {terms.find((term) => String(term._id) === String(form.academicTerm)) ? termName(terms.find((term) => String(term._id) === String(form.academicTerm))) : "Select an academic term"}
          </p>
          {loadingOfferings || !offeringsReady ? <p className="admin-hint loading-indicator">Loading eligible offerings…</p> : null}
          {offeringError ? <div className="feedback feedback-error" role="alert">{offeringError}</div> : null}
          {!loadingOfferings && offeringsReady && !offeringError && visibleOfferings.length === 0 ? (
            <p className="admin-hint">No published, schedulable course offerings are eligible for this exact study group.</p>
          ) : null}
          <div style={{ display: "grid", gap: 10 }}>
            {visibleOfferings.map((offering) => {
              const id = String(getOfferingId(offering));
              const course = getOfferingCourse(offering);
              const selected = selectedCourses.some((entry) => entry.courseOfferingId === id);
              const lectureOptions = templateGroupOptions(offering, "LECTURE", form.major, form.groupNumber);
              const needsLecture = componentRequired(offering, "LECTURE");
              const lectureExists = lectureOptions.some((option) => option.groupNumber === groupNumberFrom(form.groupNumber));
              return (
                <label key={id} className="admin-panel" style={{ padding: 14, display: "flex", alignItems: "center", gap: 12, opacity: needsLecture && !lectureExists ? 0.65 : 1 }}>
                  <input type="checkbox" checked={selected} onChange={() => toggleOffering(offering)} disabled={!selected && needsLecture && !lectureExists} />
                  <span style={{ flex: 1 }}>
                    <strong>{course.code || "Unknown course"}</strong>{course.name ? " · " + course.name : ""}
                    <span className="admin-hint" style={{ display: "block" }}>
                      Offering ID {id} · {course.creditHours || 0} credit hours
                      {needsLecture && !lectureExists ? " · No lecture group matching study group " + form.groupNumber : ""}
                    </span>
                  </span>
                  {selected ? <span>Selected</span> : <span>Add</span>}
                </label>
              );
            })}
          </div>
        </section>

        {formError ? <div className="admin-hint" style={{ marginBottom: 16 }}>Before saving: {formError}</div> : null}
        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
          <button type="submit" className="primary-button" disabled={submitting || loadingOfferings || !offeringsReady || clashes.length > 0 || Boolean(formError)}>
            {submitting ? "Saving template…" : isEditing ? "Save changes" : "Create standard template"}
          </button>
          <button type="button" className="secondary-button" onClick={() => navigate("/coordinator/standard-schedules")}>Cancel</button>
        </div>
      </form>
    </AppPageShell>
  );
}
