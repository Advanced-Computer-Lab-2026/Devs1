import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { formatTime } from "../utils/timeFormat";
import { seasonLabel } from "./advisingFormat";
import "./directoryScrollbar.css";
import "./bachelorAdmin.css";
import { ProjectMajorTags } from "./BachelorMajors";

function BachelorOfferingDetails({ offering, anotherInDraft, busy, disabled, canChange, feedback, onClose, onAdd, onRemove }) {
  const dialogRef = useRef(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = dialogRef.current;
    const previousFocus = document.activeElement;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, []);
  const dismiss = () => onClose();
  return createPortal(<dialog ref={dialogRef} className="bachelor-project-dialog bachelor-offering-dialog bachelor-project-details-dialog bachelor-offering-details-dialog" aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); dismiss(); }}
    onClick={event => {
      if (event.target !== event.currentTarget) return;
      const bounds = event.currentTarget.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dismiss();
    }}>
    <div>
      <header className="bachelor-project-dialog-header">
        <div className="bachelor-edit-meetings-heading"><h2 className="panel-title" id={titleId}>{offering.code}</h2><p className="bachelor-edit-meetings-subtitle">{offering.title}</p></div>
        <button type="button" className="advisor-plan-action" aria-label="Close project details" onClick={dismiss}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg></button>
      </header>
      <div>
        {feedback?.type === "error" ? <p className="eligible-courses-error" role="alert">{feedback.text}</p> : null}
        <dl className="bachelor-project-details">
          <div><dt>Supervisor</dt><dd>{offering.supervisor.fullName}</dd></div>
          <div><dt>Supervisor email</dt><dd>{offering.supervisor.email ? <a href={`mailto:${offering.supervisor.email}`}>{offering.supervisor.email}</a> : "Not provided"}</dd></div>
          <div><dt>Required majors</dt><dd><ProjectMajorTags majors={offering.majors} /></dd></div>
          {offering.description ? <div className="bachelor-project-description bachelor-offering-description"><dt>Project description</dt><dd>{offering.description}</dd></div> : null}
          <div className="bachelor-project-description bachelor-offering-weekly-meetings"><dt>Weekly meetings</dt>
            <dd><ul className="bachelor-meeting-list" style={{ "--meeting-count": offering.meetings.length || 1 }}>{offering.meetings.map(meeting => <li key={`${meeting.day}-${meeting.startTime}`}>
              <span className="bachelor-meeting-card-day">{seasonLabel(meeting.day)}</span>
              <span className="bachelor-meeting-card-detail">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
                <span>{formatTime(meeting.startTime)}–{formatTime(meeting.endTime)}</span>
              </span>
              {meeting.location ? <span className="bachelor-meeting-card-detail">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>
                <span>{meeting.location}</span>
              </span> : null}
            </li>)}</ul></dd>
          </div>
        </dl>
        {!offering.inDraft && anotherInDraft ? <p className="admin-hint">Remove the current bachelor project from the draft before choosing another.</p> : null}
      </div>
      <footer className="bachelor-draft-details-actions">
        <button className="primary-button action-text-button" type="button"
          disabled={busy || disabled || !canChange || (!offering.inDraft && anotherInDraft)}
          onClick={() => offering.inDraft ? onRemove(offering) : onAdd(offering)}>
          {busy ? offering.inDraft ? "Removing..." : "Adding..." : offering.inDraft ? "Remove from draft" : "Add to draft"}
        </button>
      </footer>
    </div>
  </dialog>, document.body);
}

// Keep details in a portal so draft-card details also open from the Courses step.
export default function BachelorOfferingChoices({ offerings, selectedDraftOffering, selectedOfferingId, onSelectOffering, onCloseDetails, busyId, disabled, canChange, onAdd, onRemove, feedback }) {
  const inDraft = offerings.find(offering => offering.inDraft) || selectedDraftOffering;
  const selected = offerings.find(offering => offering.offeringId === selectedOfferingId) || (selectedDraftOffering?.offeringId === selectedOfferingId ? selectedDraftOffering : null);
  return <div className="bachelor-choices">
    {offerings.length === 0 ? <p className="admin-hint">No published bachelor projects are available for this student's major in this term yet.</p> : (
      <div className="bachelor-project-table-scroll directory-scrollbar" role="region" aria-label="Bachelor projects table" tabIndex={0}>
      <table className="group-table eligible-courses-table bachelor-project-table">
        <caption className="visually-hidden">Bachelor project offerings</caption>
        <thead><tr><th scope="col">Bachelor projects</th></tr></thead>
        <tbody>{offerings.map(offering => {
          const chosen = inDraft?.offeringId === offering.offeringId;
          return <tr key={offering.offeringId} className={`bachelor-offering-row${chosen ? " is-in-draft" : ""}`} onClick={() => onSelectOffering(offering.offeringId)}>
          <td><button className="bachelor-project-row-button" type="button" aria-label={`View details for ${offering.code}`} aria-describedby={chosen ? `draft-project-${offering.offeringId}` : undefined} onClick={event => { event.stopPropagation(); onSelectOffering(offering.offeringId); }}>
            <div className="bachelor-project-row-heading"><strong>{offering.code}</strong>{chosen ? <span className="bachelor-project-draft-badge" id={`draft-project-${offering.offeringId}`}>In draft</span> : null}</div><span>{offering.title}</span>
          </button></td>
        </tr>;
        })}</tbody>
      </table>
      </div>
    )}
    {selected ? <BachelorOfferingDetails key={selected.offeringId} offering={selected} anotherInDraft={Boolean(inDraft)} busy={Boolean(busyId)} disabled={disabled} canChange={canChange}
      feedback={feedback} onClose={onCloseDetails} onAdd={onAdd} onRemove={onRemove} /> : null}
  </div>;
}
