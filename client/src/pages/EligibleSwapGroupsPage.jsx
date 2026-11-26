import ContentSkeleton, { SkeletonLine } from "../components/ContentSkeleton";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
import {
  createSwapRequest,
  getEligibleSwapGroups,
  getMySwapRequests,
  getStudentSchedule,
} from "../api/scheduleApi";
import SwapPageLayout from "./SwapPageLayout";
import SwapGroupPicker from "./SwapGroupPicker";
import AnimatedSwapTimetable from "./AnimatedSwapTimetable";
import SwapDialog, { SwapDialogCloseButton } from "./SwapDialog";
import SwapCourseDetails from "./SwapCourseDetails";
import "./schedule.css";

// Requirement 34: Display weekly schedule for a specific group
function formatGroupSummary(group) {
  const groupNumber = Number(group?.groupNumber);
  const tutorialNumbers = [...new Set((group?.selectedGroups || [])
    .map((selection) => Number(selection?.tutorialGroupNumber))
    .filter((value) => Number.isInteger(value) && value > 0))];
  const lectureNumbers = [...new Set((group?.selectedGroups || [])
    .map((selection) => Number(selection?.lectureGroupNumber))
    .filter((value) => Number.isInteger(value) && value > 0))];

  const parts = [lectureNumbers.length === 1 ? `Lecture ${lectureNumbers[0]}` : `Lecture ${groupNumber}`];
  if (tutorialNumbers.length === 1) {
    parts.push(`Tutorial ${tutorialNumbers[0]}`);
  } else if (tutorialNumbers.length > 1) {
    parts.push(`Tutorials ${tutorialNumbers.join(", ")}`);
  }

  return parts.join(" · ");
}

function MaximizeScheduleButton({ label, expanded, onClick, disabled }) {
  return <button className="swap-icon-button swap-maximize-button" type="button" aria-label={label} title={label}
    aria-haspopup="dialog" aria-expanded={expanded} disabled={disabled} onClick={onClick}>
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path className="swap-expand-corner-top" d="M13 5h6v6" />
      <path className="swap-expand-corner-bottom" d="M5 13v6h6" />
    </svg>
  </button>;
}

// Requirement 34: Display eligible destination groups for whole-schedule swap
export default function EligibleSwapGroupsPage() {
  const navigate = useNavigate();
  const [swapData, setSwapData] = useState(null);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [previewTemplateId, setPreviewTemplateId] = useState("");
  const previewTimetable = useRef(null);
  const expandedPreview = useRef(null);
  const [expanded, setExpanded] = useState(null);
  const [courseSelection, setCourseSelection] = useState(null);
  const [currentSchedule, setCurrentSchedule] = useState(null);
  const [activeRequest, setActiveRequest] = useState(null);
  const [selectedTemplates, setSelectedTemplates] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitMessage, setSubmitMessage] = useState({ text: "", type: "" });
  const [currentTime, setCurrentTime] = useState(() => Date.now());
  const swapDeadline = swapData?.academicTerm?.wholeScheduleSwapDeadline;
  const deadlinePassed = Boolean(swapDeadline && currentTime > new Date(swapDeadline).getTime());

  useEffect(() => {
    if (!swapDeadline || deadlinePassed) return undefined;
    const deadlineTime = new Date(swapDeadline).getTime();
    const timer = window.setTimeout(() => {
      setCurrentTime(Date.now());
    }, Math.min(Math.max(deadlineTime - Date.now() + 1, 1), 2147483647));
    return () => window.clearTimeout(timer);
  }, [swapDeadline, currentTime, deadlinePassed]);

  useEffect(() => {
    if (!deadlinePassed || !swapData) return undefined;
    let cancelled = false;
    getMySwapRequests()
      .then((response) => {
        if (!cancelled) setActiveRequest(response.data.requests?.find((request) => request.status === "OPEN") || null);
      })
      .catch((error) => {
        if (!cancelled) setSubmitMessage({ text: getApiErrorMessage(error, "Unable to refresh swap request status."), type: "error" });
      });
    return () => { cancelled = true; };
  }, [deadlinePassed, swapData]);

  useEffect(() => {
    let cancelled = false;

    Promise.all([getEligibleSwapGroups(), getStudentSchedule(), getMySwapRequests()])
      .then(([groupsResponse, scheduleResponse, requestsResponse]) => {
        if (cancelled) return;
        setSwapData(groupsResponse.data);
        setCurrentSchedule(scheduleResponse.data);
        setActiveRequest(requestsResponse.data.requests?.find((request) => request.status === "OPEN") || null);
      })
      .catch((error) => {
        if (!cancelled) setMessage(getApiErrorMessage(error, "Unable to load eligible swap lectures."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const refreshOnFocus = () => {
      Promise.all([getEligibleSwapGroups(), getMySwapRequests()])
        .then(([groupsResponse, requestsResponse]) => {
          if (cancelled) return;
          setSwapData(groupsResponse.data);
          setActiveRequest(requestsResponse.data.requests?.find((request) => request.status === "OPEN") || null);
          setCurrentTime(Date.now());
        })
        .catch((error) => {
          if (!cancelled) setSubmitMessage({ text: getApiErrorMessage(error, "Unable to refresh the swap deadline."), type: "error" });
        });
    };
    window.addEventListener("focus", refreshOnFocus);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", refreshOnFocus);
    };
  }, []);

  const toggleDesiredTemplate = (templateId) => {
    setSelectedTemplates((current) => current.includes(templateId)
      ? current.filter((id) => id !== templateId)
      : [...current, templateId]);
  };

  const submitRequest = async () => {
    if (submitting) return;
    if (swapDeadline && Date.now() > new Date(swapDeadline).getTime()) {
      setCurrentTime(Date.now());
      setSubmitMessage({ text: "The academic term’s swap deadline has passed. You can no longer submit a swap request.", type: "error" });
      return;
    }
    if (selectedTemplates.length === 0) {
      operationToast.error({
        key: "swap-schedule-required",
        title: "Select a schedule",
        description: "you must select a schedule first, in order to submit a swap request",
      });
      return;
    }
    setSubmitting(true);
    setSubmitMessage({ text: "", type: "" });
    try {
      const selectedLabels = swapData.eligibleGroups
        .filter((group) => selectedTemplates.includes(group.templateId))
        .map(formatGroupSummary);
      await createSwapRequest(selectedTemplates);
      operationToast.success({ title: "Swap request submitted", description: `Requested groups: ${selectedLabels.join("; ")}.` });
      navigate("/schedule/swap-requests", { replace: true });
    } catch (error) {
      setCurrentTime(Date.now());
      setSubmitMessage({ text: getApiErrorMessage(error, "Unable to submit the swap request."), type: "error" });
    } finally {
      setSubmitting(false);
    }
  };

  if (message) {
    return (
      <SwapPageLayout
        title="New swap request"
      >
        <div className="admin-panel error-panel">
          <p className="error-message" role="alert">{message}</p>
        </div>
      </SwapPageLayout>
    );
  }

  if (!swapData && !loading) {
    return (
      <SwapPageLayout
        title="New swap request"
      >
        <div className="admin-panel">
          <p className="admin-hint">Unable to load swap information.</p>
        </div>
      </SwapPageLayout>
    );
  }

  const hasEligibleGroups = Array.isArray(swapData?.eligibleGroups) && swapData?.eligibleGroups.length > 0;
  const eligibleGroups = hasEligibleGroups
    ? swapData.eligibleGroups.slice().sort((a, b) => Number(a.groupNumber) - Number(b.groupNumber))
    : [];
  const previewGroup = eligibleGroups.find((group) => group.templateId === previewTemplateId) || eligibleGroups[0];
  const previewSchedules = [currentSchedule?.weeklyActivities, ...eligibleGroups.map((group) => group.weeklyActivities)];
  const changePreview = (templateId) => {
    if (templateId === previewGroup?.templateId) return;
    previewTimetable.current?.capture();
    expandedPreview.current?.capture();
    setPreviewTemplateId(templateId);
  };
  const showCourse = (activity, activities, scheduleLabel, event) => setCourseSelection({
    activity, activities: activities || [], scheduleLabel, sourceElement: event?.currentTarget,
    course: currentSchedule?.courses?.find((course) => course.code === activity.courseCode || (activity.courseId && course.courseId === activity.courseId)),
  });
  const groupOptions = eligibleGroups.map((group) => ({ value: group.templateId, label: formatGroupSummary(group) }));


  return (
    <SwapPageLayout
      title="New swap request"
      standalonePanels
    >
      <div className="swap-create-grid" aria-busy={loading}>
        <section className="admin-panel swap-compare-card swap-notched-card" aria-labelledby="swap-current-heading">
          <header className="advisor-plan-block-heading swap-compare-heading">
            <div className="advisor-plans-home-slot"><div className="advisor-plans-home-cutout">
              <Link className="page-back-button" to="/my/schedule"><span aria-hidden="true">←</span>My schedule</Link>
            </div></div>
            <div className="swap-compare-cap">
            <div className="swap-compare-title-row swap-current-title-row">
              <h2 className="panel-title" id="swap-current-heading">My Current Schedule</h2>
              <span className="swap-current-group swap-current-group-tag"><span>{loading ? <SkeletonLine width="120px" /> : swapData.currentGroupNumber ? formatGroupSummary({
                  groupNumber: swapData.currentGroupNumber,
                  selectedGroups: currentSchedule?.courses || [],
                }) : "Not assigned"}</span></span>
              <MaximizeScheduleButton label="Expand current schedule" disabled={loading} expanded={expanded === "current"} onClick={() => setExpanded("current")} />
            </div>
            </div>
          </header>
          <div className="swap-compare-body">
            <AnimatedSwapTimetable loading={loading} activities={currentSchedule?.weeklyActivities} schedules={previewSchedules}
              onActivityClick={(activity, event) => showCourse(activity, currentSchedule?.weeklyActivities, "Your current schedule", event)} />
          </div>
        </section>

        <section className="admin-panel swap-compare-card swap-notched-card swap-destination-panel" aria-labelledby="swap-destination-heading">
          <header className="advisor-plan-block-heading swap-compare-heading">
            <div className="swap-compare-cap">
            <div className="swap-compare-title-row">
              <h2 className="panel-title" id="swap-destination-heading">Destination schedule</h2>
              {loading ? <div className="swap-group-picker" aria-hidden="true"><button type="button" className="swap-group-trigger" disabled><SkeletonLine width="120px" /></button></div> : previewGroup && <SwapGroupPicker value={previewGroup.templateId} onChange={changePreview} options={groupOptions} />}
              <MaximizeScheduleButton label="Expand destination schedule" expanded={expanded === "destination"} disabled={!previewGroup} onClick={() => setExpanded("destination")} />
            </div>
            </div>
            <div className="advisor-plans-home-slot coordinator-filter-slot"><div className="advisor-plans-home-cutout coordinator-filter-cutout">
              <Link className="primary-button" to="/schedule/swap-requests">View swap requests</Link>
            </div></div>
          </header>
          <div className="swap-compare-body">
            {loading ? <AnimatedSwapTimetable loading schedules={previewSchedules} /> : previewGroup ? (
              <AnimatedSwapTimetable ref={previewTimetable} activities={previewGroup.weeklyActivities}
                schedules={previewSchedules} onActivityClick={(activity, event) => showCourse(activity, previewGroup.weeklyActivities, `Destination · ${formatGroupSummary(previewGroup)}`, event)} />
            ) : (
              <div className="empty-state-content">
                <h3 className="empty-state-title">No Eligible Lectures</h3>
                <p className="admin-hint">{swapData.message || "No standard schedule lectures match your current course set."}</p>
                <p className="admin-hint">No eligible swap destinations are available for your current schedule. Eligible lectures must have the exact same courses as your current schedule.</p>
              </div>
            )}
          </div>
        </section>

        {(loading || hasEligibleGroups) && (
          <section className="admin-panel swap-submit-panel" aria-labelledby="swap-submit-heading">
            <div className="panel-header">
              <h2 className="panel-title" id="swap-submit-heading">Submit swap request</h2>
              <span className="section-meta">Select one or more destination groups</span>
            </div>
            <p className="admin-hint swap-submit-note">Your current schedule is taken from your processed record and cannot be edited. Requests expire at the academic term’s swap deadline.</p>
            {loading ? <ContentSkeleton label="Loading eligible swap schedules and request options...">
              <div className="swap-destination-options">{[0, 1].map((index) => <div className="swap-destination-option" key={index}><SkeletonLine width="70%" /></div>)}</div>
              <SkeletonLine width="170px" className="swap-submit-button-skeleton" />
            </ContentSkeleton> : activeRequest && !deadlinePassed ? (
              <p className="admin-hint" role="status">
                You already have an open request for {(activeRequest.desiredOptionLabels?.length ? activeRequest.desiredOptionLabels : activeRequest.desiredGroupNumbers.map((group) => `Lecture ${group}`)).join("; ")}. <Link to="/schedule/swap-requests">View or withdraw it</Link>.
              </p>
            ) : (
              <>
                <div className="swap-destination-options">
                  {eligibleGroups.map((group) => {
                    const templateId = group.templateId;
                    return (
                      <label className="swap-destination-option" key={templateId}>
                        <input
                          type="checkbox"
                          checked={selectedTemplates.includes(templateId)}
                          onChange={() => toggleDesiredTemplate(templateId)}
                        />
                        <span>{formatGroupSummary(group)}</span>
                      </label>
                    );
                  })}
                </div>
                <button className="primary-button action-text-button" type="button" onClick={submitRequest} disabled={deadlinePassed || submitting}
                  aria-disabled={deadlinePassed || submitting || selectedTemplates.length === 0}>
                  {submitting ? "Submitting..." : "Submit swap request"}
                </button>
                {deadlinePassed && <p className="admin-hint" role="status">The academic term’s swap deadline has passed. You can no longer submit a swap request.</p>}
              </>
            )}
            {submitMessage.text && <p className={`feedback feedback-${submitMessage.type}`} role={submitMessage.type === "error" ? "alert" : "status"}>{submitMessage.text}</p>}
          </section>
        )}

      </div>
      {expanded && <SwapDialog title={expanded === "current" ? "My Current Schedule" : "Destination schedule"} large headerless onClose={() => setExpanded(null)}>
        <div className="swap-create-grid swap-modal-schedules is-single">
          {expanded === "current" ? <section className="swap-modal-card" aria-label="Expanded current schedule">
            <div className="swap-compare-title-row">
              <h3 className="panel-title">My Current Schedule</h3>
              <span className="swap-current-group swap-current-group-tag"><span>{swapData.currentGroupNumber ? formatGroupSummary({ groupNumber: swapData.currentGroupNumber, selectedGroups: currentSchedule?.courses || [] }) : "Not assigned"}</span></span>
              <SwapDialogCloseButton onClose={() => setExpanded(null)} />
            </div>
            <AnimatedSwapTimetable activities={currentSchedule?.weeklyActivities} schedules={previewSchedules}
              onActivityClick={(activity, event) => showCourse(activity, currentSchedule?.weeklyActivities, "Your current schedule", event)} />
          </section> : <section className="swap-modal-card" aria-label="Expanded destination schedule">
            <div className="swap-compare-title-row"><h3 className="panel-title">Destination schedule</h3>
              {previewGroup && <SwapGroupPicker value={previewGroup.templateId} onChange={changePreview} options={groupOptions} />}
              <SwapDialogCloseButton onClose={() => setExpanded(null)} />
            </div>
            {previewGroup ? <AnimatedSwapTimetable ref={expandedPreview} activities={previewGroup.weeklyActivities} schedules={previewSchedules}
              onActivityClick={(activity, event) => showCourse(activity, previewGroup.weeklyActivities, `Destination · ${formatGroupSummary(previewGroup)}`, event)} /> : <p className="admin-hint">No eligible destination schedules.</p>}
          </section>}
        </div>
      </SwapDialog>}
      {courseSelection && <SwapDialog title={courseSelection.activity.courseCode}
        subtitle={courseSelection.activity.courseName || courseSelection.course?.name}
        caption={courseSelection.course?.creditHours != null ? `${courseSelection.course.creditHours} credit hours` : undefined}
        courseDetails sourceElement={courseSelection.sourceElement} onClose={() => setCourseSelection(null)}>
        <SwapCourseDetails selection={courseSelection} />
      </SwapDialog>}
    </SwapPageLayout>
  );
}
