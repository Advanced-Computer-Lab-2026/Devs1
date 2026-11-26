import { useId, useState } from "react";
import StudentWeeklyTimetable from "./StudentWeeklyTimetable";
import SwapGroupPicker from "./SwapGroupPicker";
import { DAYS, SLOT_TIME_PAIRS } from "./courseOfferingConstants";
import { requestDateTime, requestDestinations, requestFrom, requestStatus, requestStatusLabel, requestTerm } from "./swapRequestFormat";

function timetableRows(activities) {
  return SLOT_TIME_PAIRS.map(({ start }) => {
    const count = Math.max(1, ...DAYS.map((day) => activities.filter((activity) => activity.dayName.toUpperCase() === day && activity.startTime === start).length));
    return `minmax(0, ${count}fr)`;
  }).join(" ");
}

export default function SwapRequestDetails({ request, kind, activeTermId, pendingRequestId, onComplete, onWithdraw, available }) {
  const status = requestStatus(request);
  const busy = Boolean(pendingRequestId);
  const [scheduleIndex, setScheduleIndex] = useState(0);
  const [view, setView] = useState("details");
  const viewId = useId();
  const schedules = kind === "open"
    ? request.schedule ? [{ description: "Schedule you would receive", schedule: request.schedule }] : []
    : request.displaySchedules?.length ? request.displaySchedules
      : request.schedule ? [{ description: status === "COMPLETED" ? "Schedule you received" : "Requested destination schedule", schedule: request.schedule }] : [];

  const activeIndex = Math.min(scheduleIndex, Math.max(0, schedules.length - 1));
  const item = schedules[activeIndex];
  const options = schedules.map((schedule, index) => ({value:String(index),label:schedule.optionLabel || schedule.description || `Schedule ${index + 1}`}));

  return <div className="swap-request-detail" data-view={item ? view : "details"}>
    {item && <div className="swap-request-view-switch" role="group" aria-label="Request view">
      <button type="button" aria-pressed={view === "details"} aria-controls={`${viewId}-details`} onClick={() => setView("details")}>Details</button>
      <button type="button" aria-pressed={view === "schedule"} aria-controls={`${viewId}-schedule`} onClick={() => setView("schedule")}>Schedule</button>
    </div>}
    <div className="swap-request-summary-pane" id={`${viewId}-details`}>
    <dl className="swap-request-detail-meta">
      <div><dt>From</dt><dd>{requestFrom(request)}</dd></div>
      <div><dt>To</dt><dd>{requestDestinations(request).length ? requestDestinations(request).map((label) => <span className="swap-request-destination" key={label}>{label}</span>) : "Not available"}</dd></div>
      <div><dt>Status</dt><dd><span className="status-badge" data-status={status.toLowerCase()}>{requestStatusLabel(request)}</span></dd></div>
      <div><dt>Term</dt><dd>{requestTerm(request)}</dd></div>
      <div><dt>Submission date and time</dt><dd>{requestDateTime(request.submittedAt)}</dd></div>
      {request.completedAt && <div><dt>Completed</dt><dd>{requestDateTime(request.completedAt)}</dd></div>}
      {request.withdrawnAt && <div><dt>Withdrawn</dt><dd>{requestDateTime(request.withdrawnAt)}</dd></div>}
      {request.expiredAt && <div><dt>Expired</dt><dd>{requestDateTime(request.expiredAt)}</dd></div>}
      {(request.myResultingOptionLabel || request.myResultingGroupNumber) && <div><dt>Your received schedule</dt><dd>{request.myResultingOptionLabel || `Lecture ${request.myResultingGroupNumber}`}</dd></div>}
    </dl>
    {kind !== "open" && !request.completedByMe && (request.withdrawnForMe || request.affectedByRequest) && <p className="admin-hint">{request.withdrawnForMe ? "Your option is no longer available because another selected schedule was accepted first."
        : "This request includes an option matching your schedule."}</p>}
    {status === "EXPIRED" && <p className="swap-expired-note" role="status">This request expired because the academic term’s schedule swap deadline passed. It can no longer be completed.</p>}
    {kind === "open" && !available && <p className="admin-hint" role="status">This request is no longer available to complete.</p>}
    </div>
    {item && <section className="swap-request-detail-schedule" id={`${viewId}-schedule`}>
      <div className="panel-header"><h3 className="panel-title">{item.description || item.optionLabel || "Schedule"}</h3>
        {schedules.length > 1 && <SwapGroupPicker options={options} value={String(activeIndex)} onChange={(value) => setScheduleIndex(Number(value))} label="Schedule to view" listLabel="Request schedules" />}
        {item.schedule?.registeredCreditHours != null && <span className="section-meta">{item.schedule.registeredCreditHours} credit hours</span>}
      </div>
      {status !== "WITHDRAWN" && item.resolutionNote && <p className="admin-hint">{item.resolutionNote}</p>}
      {item.schedule?.weeklyActivities?.length ? <div className="swap-schedule-preview" style={{"--request-timetable-rows":timetableRows(item.schedule.weeklyActivities)}}>
        <StudentWeeklyTimetable activities={item.schedule.weeklyActivities} daysOff={item.schedule.daysOff || []} showEndTimes scrollClassName="directory-scrollbar"
          courseDetails={Object.fromEntries((item.schedule.courses || []).map((course) => [course.courseId, course]))} />
      </div> : <p className="admin-hint">No timetable is available for this schedule.</p>}
      {!!item.schedule?.courses?.length && <p className="swap-request-course-list">{item.schedule.courses.map((course) => `${course.code}${course.name ? ` · ${course.name}` : ""}`).join("; ")}</p>}
    </section>}
    {!schedules.length && <p className="admin-hint">No schedule is available for this request.</p>}
    <div className="swap-request-detail-actions">
      {kind === "open" && available && status === "OPEN" && <button className="primary-button action-text-button" type="button" onClick={() => onComplete(request.requestId)} disabled={busy}>
        {pendingRequestId === request.requestId ? "Completing..." : `Swap into ${requestFrom(request)}`}
      </button>}
      {kind !== "open" && available && request.submittedByMe && status === "OPEN" && request.academicTerm?.id === activeTermId && <button className="primary-button action-text-button" type="button" onClick={() => onWithdraw(request.requestId)} disabled={busy}>
        {pendingRequestId === request.requestId ? "Withdrawing..." : "Withdraw request"}
      </button>}
    </div>
  </div>;
}
