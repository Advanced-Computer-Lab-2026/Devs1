import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import api from "../api/axios";
import { getApiErrorMessage } from "../api/authApi";
import { downloadCvDraftDocument, downloadCvDraftPdf, getCvPdfErrorMessage } from "../api/cvDraftApi";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { useAuth } from "../context/useAuth";
import AdvisingStudentNavigationRow from "../components/AdvisingStudentNavigationRow";
import NormalStudentNavigationRow from "../components/NormalStudentNavigationRow";
import { useAdvisorNavigation } from "../components/advisorNavigationContext";
import ConfirmDialog from "./ConfirmDialog";
import "./cvDrafts.css";

const emptyDraft = () => ({
  title: "Untitled CV",
  contact: { fullName: "", email: "", phone: "", location: "", website: "", linkedIn: "" },
  summary: "", education: [], experience: [], projects: [], skills: [], certifications: [], languages: [], activities: [],
});

const sections = [
  ["education", "Education", "Add your degree, institution, location, dates, and relevant details."],
  ["experience", "Experience", "Include internships, employment, volunteering, and practical training."],
  ["projects", "Projects", "Describe academic or personal projects and the work you contributed."],
  ["certifications", "Certifications", "List certificates, courses, and professional training."],
  ["activities", "Activities & leadership", "Add student organizations, leadership, volunteering, and awards."],
];

const creationSteps = [
  { title: "Your details", shortTitle: "Details", note: "Start with how you want people to find you.", icon: "person" },
  { title: "Your profile", shortTitle: "Profile", note: "A few lines and key skills help people see where you’re headed.", icon: "spark" },
  { title: "Your education", shortTitle: "Education", note: "Your studies are part of the story you’re building.", icon: "layers" },
  { title: "Your experience", shortTitle: "Experience", note: "Coursework, internships, and volunteering all count.", icon: "briefcase" },
  { title: "Your projects", shortTitle: "Projects", note: "Show what you’ve explored, created, and learned along the way.", icon: "spark" },
  { title: "Your certifications", shortTitle: "Certificates", note: "Training and certificates show how you keep growing.", icon: "check" },
  { title: "Your activities", shortTitle: "Activities", note: "Clubs, volunteering, and leadership count too.", icon: "layers" },
  { title: "Your languages", shortTitle: "Languages", note: "Add the languages you use and the level you’re comfortable sharing.", icon: "person" },
  { title: "Review & save", shortTitle: "Review", note: "You’ve got the building blocks. Save this version when you’re ready.", icon: "check" },
];

const isoLanguageCodes = "aa ab ae af ak am an ar as av ay az ba be bg bh bi bm bn bo br bs ca ce ch co cr cs cu cv cy da de dv dz ee el en eo es et eu fa ff fi fj fo fr fy ga gd gl gn gu gv ha he hi ho hr ht hu hy hz ia id ie ig ii ik io is it iu ja jv ka kg ki kj kk kl km kn ko kr ks ku kv kw ky la lb lg li ln lo lt lu lv mg mh mi mk ml mn mr ms mt my na nb nd ne ng nl nn no nr nv ny oc oj om or os pi pl ps pt qu rm rn ro ru rw sa sc sd se sg si sk sl sm sn so sq sr ss st su sv sw ta te tg th ti tk tl tn to tr ts tt tw ty ug uk ur uz ve vi vo wa wo xh yi yo za zh zu".split(" ");
const languageNames = new Intl.DisplayNames(["en"], { type: "language" });
const standardLanguages = isoLanguageCodes.map((code) => ({ code, name: languageNames.of(code) || code }))
  .sort((first, second) => first.name.localeCompare(second.name));

function StepIcon({ name }) {
  const paths = {
    person: <><circle cx="12" cy="8" r="3.2" /><path d="M5 20c.7-3.4 3.1-5.2 7-5.2s6.3 1.8 7 5.2" /></>,
    spark: <><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z" /><path d="m19 16 .8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z" /></>,
    briefcase: <><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18M10 12v2h4v-2" /></>,
    layers: <><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 12 9 5 9-5M3 16l9 5 9-5" /></>,
    check: <><circle cx="12" cy="12" r="9" /><path d="m8 12 2.5 2.5L16.5 9" /></>,
  };
  return <svg className="cv-step-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

function CvStepProgress({ currentStep }) {
  return <ol className="cv-stepper" aria-label="CV creation progress">
    {creationSteps.map((step, index) => <li className={index <= currentStep ? "is-reached" : ""} aria-current={index === currentStep ? "step" : undefined} key={step.title}>
      <span className="cv-step-dot" aria-hidden="true"><StepIcon name={step.icon} /></span>
      <span className="cv-step-label" aria-hidden="true">{step.shortTitle}</span>
      <span className="visually-hidden">Step {index + 1}: {step.title}{index === currentStep ? ", current step" : index < currentStep ? ", completed" : ", upcoming"}</span>
    </li>)}
  </ol>;
}

const editableDraft = (value) => ({
  title: value.title,
  contact: value.contact,
  summary: value.summary,
  education: (value.education || []).map(({ title, organization, location, startDate, endDate, description }) => ({ title, organization, location, startDate, endDate, description })),
  experience: (value.experience || []).map(({ title, organization, location, startDate, endDate, description }) => ({ title, organization, location, startDate, endDate, description })),
  projects: (value.projects || []).map(({ title, toolsUsed, skills, organization, location, startDate, endDate, description }) => ({ title, toolsUsed, skills, organization, location, startDate, endDate, description })),
  certifications: (value.certifications || []).map(({ title, organization, location, startDate, endDate, description }) => ({ title, organization, location, startDate, endDate, description })),
  activities: (value.activities || []).map(({ title, organization, location, startDate, endDate, description }) => ({ title, organization, location, startDate, endDate, description })),
  skills: value.skills || [],
  languages: value.languages || [],
});

function EntryFields({ entry, onChange, onRemove, label, sectionKey }) {
  const isEducation = sectionKey === "education";
  const isProject = sectionKey === "projects";
  const [showExtraDetails, setShowExtraDetails] = useState(Boolean(entry.description) && !isProject);
  const roleLabel = sectionKey === "experience" ? "Role" : sectionKey === "activities" ? "Activity" : sectionKey === "certifications" ? "Certification" : "Role, degree, or project";
  const fields = isProject
    ? [["title", "Project name"], ["toolsUsed", "Tools used"], ["skills", "Skills"]]
    : isEducation
    ? [["organization", "School or university"], ["title", "Degree"], ["location", "Location"], ["startDate", "Start date"], ["endDate", "End date"]]
    : [["title", roleLabel], ["organization", "Organization or institution"], ["location", "Location"], ["startDate", "Start date"], ["endDate", "End date"]];
  return <fieldset className={`cv-entry${isProject ? " cv-entry-project" : ""}`}><legend>{label}</legend><button className="cv-remove cv-entry-remove" type="button" onClick={onRemove} aria-label={`Remove ${label.toLowerCase()}`} title={`Remove ${label}`}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18m-2 0-.9 14H5.9L5 6m4 0V4h6v2m-5 4v6m4-6v6" /></svg></button>
    <div className="cv-field-grid">{fields.map(([key, title]) => {
      const isDate = key === "startDate" || key === "endDate";
      const hasLegacyDate = isDate && entry[key] && !/^\d{4}-\d{2}-\d{2}$/.test(entry[key]);
      if (key === "toolsUsed") return <div className="cv-project-suggestion-field cv-project-tools-field" key={key}>
        <label>Tools used<input maxLength="500" value={entry.toolsUsed || ""} onChange={(event) => onChange("toolsUsed", event.target.value)} /></label>
        <ToolSuggestions value={entry.toolsUsed || ""} onChange={(value) => onChange("toolsUsed", value)} />
      </div>;
      if (key === "skills") return <div className="cv-project-suggestion-field cv-project-skills-field" key={key}>
        <label>Skills<input maxLength="1000" value={entry.skills || ""} onChange={(event) => onChange("skills", event.target.value)} /></label>
        <ProjectSkillSuggestions value={entry.skills || ""} onChange={(value) => onChange("skills", value)} />
      </div>;
      return <label className={isProject && key === "title" ? "cv-project-name-field" : undefined} key={key}>{title}
        <input type={isDate ? "date" : "text"} maxLength={isDate ? undefined : key === "toolsUsed" ? 500 : key === "skills" ? 1000 : 160} value={hasLegacyDate ? "" : entry[key] || ""} onChange={(event) => onChange(key, event.target.value)} />
        {hasLegacyDate && <small className="cv-entry-date-note">Previously saved: {entry[key]}</small>}
      </label>;
    })}
      {isProject ? <label className="cv-wide cv-entry-project-description">Brief description<textarea rows="3" maxLength="1000" value={entry.description || ""} onChange={(event) => onChange("description", event.target.value)} /></label> : showExtraDetails ? <div className="cv-wide cv-entry-extra-details"><label>Extra details<textarea rows="3" maxLength="3000" value={entry.description || ""} onChange={(event) => onChange("description", event.target.value)} /></label><button className="cv-entry-extra-details-remove" type="button" onClick={() => { onChange("description", ""); setShowExtraDetails(false); }} aria-label="Remove extra details" title="Remove extra details">×</button></div> : <div className="cv-wide cv-entry-extra-details"><button className="cv-secondary-button" type="button" onClick={() => setShowExtraDetails(true)}>Add extra details</button></div>}
    </div>
  </fieldset>;
}

function CvCardIcon({ icon }) {
  const icons = {
    contact: <><circle cx="12" cy="8" r="3.2" /><path d="M5 20c.7-3.4 3.1-5.2 7-5.2s6.3 1.8 7 5.2" /></>,
    profile: <><path d="M7 3h7l4 4v14H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" /><path d="M14 3v5h5M9 12h6m-6 4h6" /></>,
    skills: <><path d="m9 12 2 2 4-4" /><path d="M19 12v7H5V5h9" /><path d="M16 3h5v5" /></>,
    education: <><path d="m2 9 10-5 10 5-10 5L2 9Z" /><path d="M6 11v5c3.5 3 8.5 3 12 0v-5M22 9v6" /></>,
    experience: <><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18M10 12v2h4v-2" /></>,
    projects: <><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10H3V7Z" /><path d="M3 11h18" /></>,
    certifications: <><circle cx="12" cy="9" r="6" /><path d="m8 14-1 7 5-3 5 3-1-7m-6-5 1.5 1.5L15 8" /></>,
    activities: <><circle cx="9" cy="8" r="3" /><path d="M3 20c.5-3 2.5-4.5 6-4.5s5.5 1.5 6 4.5m1-12a3 3 0 0 1 0 6m1 2c2.4.4 3.7 1.7 4 4" /></>,
    languages: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a15 15 0 0 1 0 18m0-18a15 15 0 0 0 0 18" /></>,
    review: <><path d="M8 4H6a2 2 0 0 0-2 2v14h16V6a2 2 0 0 0-2-2h-2" /><rect x="8" y="2" width="8" height="4" rx="1" /><path d="m8 13 2.5 2.5L16 10" /></>,
  };
  return <span className="cv-card-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{icons[icon]}</svg></span>;
}

function CvCardTitle({ icon, title }) {
  return <div className="cv-card-title"><CvCardIcon icon={icon} /><h2>{title}</h2></div>;
}

function CvBentoCard({ sectionKey, icon, title, description, className = "", collapsible = true, openSection, detailHost, onToggleSection, children }) {
  const expanded = !collapsible || openSection === sectionKey;
  const classNames = `cv-form-section${className ? ` ${className}` : ""}${collapsible ? ` cv-bento-card${expanded ? " is-open" : ""}` : ""}`;

  if (!collapsible) return <section className={classNames}>
    <div className="cv-section-heading"><div><CvCardTitle icon={icon} title={title} />{description && <p>{description}</p>}</div></div>
    {children}
  </section>;

  return <>
    <section className={classNames}>
      <button className="cv-bento-toggle" type="button" aria-expanded={expanded} onClick={() => onToggleSection(sectionKey)}>
        <CvCardIcon icon={icon} /><span className="cv-bento-title">{title}</span><svg className="cv-bento-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
      </button>
    </section>
    {expanded && detailHost && createPortal(<section className={`cv-form-section cv-bento-detail-card${className ? ` ${className}` : ""}`}>
      <div className="cv-bento-detail-heading"><CvCardTitle icon={icon} title={title} /><button className="cv-bento-close" type="button" onClick={() => onToggleSection(sectionKey)} aria-label={`Close ${title}`} title="Close section">×</button></div>
      {description && <p className="cv-bento-description">{description}</p>}
      <div className="cv-bento-detail-content">{children}</div>
    </section>, detailHost, sectionKey)}
  </>;
}

function CvEntrySection({ sectionKey, title, description, entries, onChange, collapsible, gridMode = false, openSection, detailHost, onToggleSection }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const visibleIndex = Math.min(activeIndex, Math.max(0, entries.length - 1));
  const addLabel = { education: "education", experience: "experience", projects: "project", certifications: "certification", activities: "activity" }[sectionKey];
  const addEntry = () => {
    onChange([...entries, {}]);
    setActiveIndex(entries.length);
  };
  const removeEntryAt = (removeIndex) => {
    const nextEntries = entries.filter((_, index) => index !== removeIndex);
    onChange(nextEntries);
    setActiveIndex((index) => Math.min(index, Math.max(0, nextEntries.length - 1)));
  };
  const removeEntry = () => removeEntryAt(visibleIndex);
  const updateEntry = (entryIndex, field, value) => onChange(entries.map((item, index) => index === entryIndex ? { ...item, [field]: value } : item));

  return <CvBentoCard sectionKey={sectionKey} icon={sectionKey} title={title} description={description} className={`cv-entry-section cv-${sectionKey}-section`} collapsible={collapsible} openSection={openSection} detailHost={detailHost} onToggleSection={onToggleSection}>
    {!gridMode && <div className="cv-section-heading cv-entry-section-heading"><button className="cv-secondary-button cv-add-icon-button" type="button" onClick={addEntry} aria-label={`Add ${addLabel}`} title={`Add ${addLabel}`}>+</button></div>}
    {gridMode ? <div className="cv-entry-grid">
      {entries.map((entry, index) => <EntryFields key={entry._id || index} sectionKey={sectionKey} label={`${title} ${index + 1}`} entry={entry} onChange={(field, value) => updateEntry(index, field, value)} onRemove={() => removeEntryAt(index)} />)}
      <button className="cv-secondary-button cv-add-icon-button cv-entry-grid-add" type="button" onClick={addEntry} aria-label={`Add ${addLabel}`} title={`Add ${addLabel}`}>+</button>
    </div> : entries.length ? <div className="cv-entry-carousel">
      <button className="cv-entry-arrow" type="button" disabled={visibleIndex === 0} onClick={() => setActiveIndex((index) => Math.max(0, index - 1))} aria-label={`Show previous ${addLabel} entry`} title={`Previous ${addLabel}`}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg></button>
      <div className="cv-entry-card-slot" aria-live="polite"><EntryFields key={entries[visibleIndex]._id || visibleIndex} sectionKey={sectionKey} label={`${title} ${visibleIndex + 1}`} entry={entries[visibleIndex]} onChange={(field, value) => updateEntry(visibleIndex, field, value)} onRemove={removeEntry} /></div>
      <button className="cv-entry-arrow" type="button" disabled={visibleIndex >= entries.length - 1} onClick={() => setActiveIndex((index) => Math.min(entries.length - 1, index + 1))} aria-label={`Show next ${addLabel} entry`} title={`Next ${addLabel}`}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg></button>
      <span className="cv-entry-position">{visibleIndex + 1} of {entries.length}</span>
    </div> : <p className="cv-empty-inline">No {title.toLowerCase()} added yet.</p>}
  </CvBentoCard>;
}

const suggestedSkills = ["Communication", "Teamwork", "Problem-solving", "Time management", "Adaptability", "Critical thinking", "Python", "Microsoft Excel", "Data analysis", "Project management", "Leadership", "Public speaking"];
const suggestedTools = ["React", "Node.js", "Express", "MongoDB", "JavaScript", "TypeScript", "Python", "Git", "Docker", "Figma", "PostgreSQL", "AWS"];

function ToolSuggestions({ value, onChange }) {
  const values = value.split(",").map((item) => item.trim()).filter(Boolean);
  const existing = new Set(values.map((item) => item.toLocaleLowerCase()));
  const available = suggestedTools.filter((tool) => !existing.has(tool.toLocaleLowerCase()));
  if (!available.length) return null;

  return <div className="cv-skill-suggestions" role="group" aria-label="Suggested tools to add">
    <p>Suggested tools</p>
    <div>{available.map((tool) => <button className="cv-skill-suggestion" type="button" key={tool} onClick={() => onChange([...values, tool].join(", "))} aria-label={`Add ${tool} to tools used`}>+ {tool}</button>)}</div>
  </div>;
}

function ProjectSkillSuggestions({ value, onChange }) {
  const values = value.split(",").map((item) => item.trim()).filter(Boolean);
  const existing = new Set(values.map((item) => item.toLocaleLowerCase()));
  const available = suggestedSkills.filter((skill) => !existing.has(skill.toLocaleLowerCase()));
  if (!available.length) return null;

  return <div className="cv-skill-suggestions" role="group" aria-label="Suggested project skills to add">
    <p>Suggested skills</p>
    <div>{available.map((skill) => <button className="cv-skill-suggestion" type="button" key={skill} onClick={() => onChange([...values, skill].join(", "))} aria-label={`Add ${skill} to project skills`}>+ {skill}</button>)}</div>
  </div>;
}

function SkillSuggestions({ values, onChange }) {
  const existing = new Set(values.map((value) => value.trim().toLocaleLowerCase()));
  const available = suggestedSkills.filter((skill) => !existing.has(skill.toLocaleLowerCase()));
  if (!available.length) return null;

  return <div className="cv-skill-suggestions" role="group" aria-label="Suggested skills to add">
    <p>Suggested skills</p>
    <div>{available.map((skill) => <button className="cv-skill-suggestion" type="button" key={skill} onClick={() => onChange([...values, skill])} aria-label={`Add ${skill} to skills`}>+ {skill}</button>)}</div>
  </div>;
}

function SkillValueChips({ values, onChange, showAdd = false }) {
  return <div className="cv-skill-values">
    {values.map((value, index) => <div className="cv-string-row cv-string-row-skill" key={index}>
      <label><span className="visually-hidden">Skill {index + 1}</span><input size={Math.max(8, Math.min((value || "").length, 22))} maxLength="100" placeholder="Skill" value={value} onChange={(event) => onChange(values.map((item, itemIndex) => itemIndex === index ? event.target.value : item))} /></label>
      <button className="cv-skill-remove" type="button" onClick={() => onChange(values.filter((_, itemIndex) => itemIndex !== index))} aria-label={`Remove skill ${index + 1}`}><span aria-hidden="true">×</span></button>
    </div>)}
    {!values.length && <p className="cv-empty-inline">No skills added yet.</p>}
    {showAdd && <button className="cv-secondary-button cv-add-icon-button" type="button" onClick={() => onChange([...values, ""])} aria-label="Add skill" title="Add skill">+</button>}
  </div>;
}

function StringList({ title, description, values, onChange, openSection, detailHost, onToggleSection }) {
  const sectionKey = title === "Skills" ? "skills" : "languages";
  return <CvBentoCard sectionKey={sectionKey} icon={sectionKey} title={title} description={description} className={`cv-${sectionKey}-section`} openSection={openSection} detailHost={detailHost} onToggleSection={onToggleSection}>
    <div className="cv-section-heading cv-entry-section-heading"><button className="cv-secondary-button cv-add-icon-button" type="button" onClick={() => onChange([...values, ""])} aria-label={`Add ${title === "Skills" ? "skill" : "language"}`} title={`Add ${title === "Skills" ? "skill" : "language"}`}>+</button></div>
    {title === "Skills" && <SkillSuggestions values={values} onChange={onChange} />}
    {title === "Skills" ? <SkillValueChips values={values} onChange={onChange} /> : values.length ? values.map((value, index) => <div className="cv-string-row" key={index}><label><span className="visually-hidden">{title} {index + 1}</span><input maxLength="100" value={value} onChange={(event) => onChange(values.map((item, itemIndex) => itemIndex === index ? event.target.value : item))} /></label><button className="cv-remove" type="button" onClick={() => onChange(values.filter((_, itemIndex) => itemIndex !== index))} aria-label={`Remove ${title.toLowerCase()} ${index + 1}`}>Remove</button></div>) : <p className="cv-empty-inline">No {title.toLowerCase()} added yet.</p>}
  </CvBentoCard>;
}

function GuidedStringList({ title, description, values, onChange }) {
  return <section className="cv-form-section"><div className="cv-section-heading"><div><CvCardTitle icon={title === "Skills" ? "skills" : "languages"} title={title} /><p>{description}</p></div></div>
    {title === "Skills" ? <SkillValueChips values={values} onChange={onChange} showAdd /> : <label>{title}, one per line<textarea rows="5" maxLength="4000" value={values.join("\n")} onChange={(event) => onChange(event.target.value.split("\n").slice(0, 50))} /></label>}
    {title === "Skills" && <SkillSuggestions values={values} onChange={onChange} />}
  </section>;
}

function LanguagePicker({ values, onChange, collapsible = true, openSection, detailHost, onToggleSection }) {
  const [query, setQuery] = useState("");
  const normalized = (value) => value.trim().toLocaleLowerCase();
  const knownNames = new Set(standardLanguages.map(({ name }) => normalized(name)));
  const customLanguages = [...new Set(values.filter((value) => typeof value === "string" && value.trim() && !knownNames.has(normalized(value))))]
    .map((name) => ({ code: `custom-${name}`, name }));
  const options = [...standardLanguages, ...customLanguages];
  const searchQuery = query.trim().toLocaleLowerCase();
  const filtered = searchQuery ? options.filter(({ name, code }) => `${name} ${code}`.toLocaleLowerCase().includes(searchQuery)) : [];
  const visibleResults = filtered.slice(0, 5);
  const selectedCount = values.filter((value) => typeof value === "string" && value.trim()).length;
  const selectedLanguages = [...new Map(values.filter((value) => typeof value === "string" && value.trim()).map((value) => [normalized(value), value.trim()])).values()];
  const toggleLanguage = (name) => {
    const selected = values.some((value) => normalized(value) === normalized(name));
    if (selected) onChange(values.filter((value) => normalized(value) !== normalized(name)));
    else if (selectedCount < 50) onChange([...values, name]);
  };

  return <CvBentoCard sectionKey="languages" icon="languages" title="Languages" className="cv-language-section" collapsible={collapsible} openSection={openSection} detailHost={detailHost} onToggleSection={onToggleSection}>
    <div className="cv-language-layout">
      <div className="cv-language-panel">
        <label className="cv-language-search">Search languages<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Type a language name" /></label>
        <div className="cv-language-options" role="group" aria-label="Available languages">
          {searchQuery && visibleResults.length ? visibleResults.map(({ code, name }) => {
            const checked = values.some((value) => normalized(value) === normalized(name));
            return <label className="cv-language-option" key={code}>
              <input type="checkbox" checked={checked} disabled={!checked && selectedCount >= 50} onChange={() => toggleLanguage(name)} />
              <span>{name}</span>
            </label>;
          }) : searchQuery ? <p className="cv-empty-inline">No languages match your search.</p> : null}
          {filtered.length > visibleResults.length && <p className="cv-empty-inline">More matches available. Type to narrow your search.</p>}
        </div>
      </div>
      <div className="cv-language-panel cv-language-selected-panel">
        <div className="cv-language-panel-heading"><h3>Languages you know</h3><span className="cv-language-count" role="status">{selectedCount} of 50</span></div>
        <div className="cv-language-selected-list" role="list" aria-label="Selected languages">
          {selectedLanguages.length ? selectedLanguages.map((name) => <div className="cv-string-row-skill cv-language-selected" role="listitem" key={normalized(name)}>
            <span>{name}</span>
            <button className="cv-skill-remove" type="button" onClick={() => toggleLanguage(name)} aria-label={`Remove ${name}`}><span aria-hidden="true">×</span></button>
          </div>) : <p className="cv-empty-inline">Your selected languages will appear here.</p>}
        </div>
      </div>
    </div>
  </CvBentoCard>;
}

function CvDraftPdfPreview({ draftId, title, children }) {
  const previewRef = useRef(null);
  const [shouldLoad, setShouldLoad] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [pdfUrl, setPdfUrl] = useState("");
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState("");

  useEffect(() => {
    if (!previewRef.current) return undefined;
    if (!("IntersectionObserver" in window)) { setShouldLoad(true); return undefined; }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setShouldLoad(true); observer.disconnect(); }
    }, { rootMargin: "180px" });
    observer.observe(previewRef.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!shouldLoad) return undefined;
    let active = true;
    let objectUrl = "";
    let loadingTask;
    let renderTask;
    let pdfReceived = false;
    setPdfUrl(""); setPreviewError(""); setLoadingPreview(true);
    const renderFirstPage = async () => {
      try {
        const response = await downloadCvDraftPdf(draftId);
        pdfReceived = true;
        if (!active) return;
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
        loadingTask = pdfjs.getDocument({ data: new Uint8Array(await response.data.arrayBuffer()) });
        const pdf = await loadingTask.promise;
        const page = await pdf.getPage(1);
        const viewport = page.getViewport({ scale: 1.5 });
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const context = canvas.getContext("2d", { alpha: false });
        if (!context) throw new Error("Canvas rendering is unavailable.");
        renderTask = page.render({ canvasContext: context, viewport });
        await renderTask.promise;
        renderTask = undefined;
        const imageBlob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
        canvas.width = 0; canvas.height = 0;
        if (!imageBlob) throw new Error("The PDF preview image could not be created.");
        objectUrl = URL.createObjectURL(imageBlob);
        if (active) setPdfUrl(objectUrl);
        await pdf.destroy();
        loadingTask = undefined;
      } catch (error) {
        if (active) {
          const message = pdfReceived ? "The PDF loaded, but its first-page image could not be rendered." : await getCvPdfErrorMessage(error, "The first-page preview could not be rendered.");
          setPreviewError(message);
        }
      } finally { if (active) setLoadingPreview(false); }
    };
    renderFirstPage();
    return () => {
      active = false;
      renderTask?.cancel();
      loadingTask?.destroy();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [draftId, retryCount, shouldLoad]);

  return <div className="cv-draft-pdf-preview" ref={previewRef}>
    {pdfUrl ? <img alt={`First page of ${title} CV PDF`} src={pdfUrl} /> : previewError
      ? <div className="cv-pdf-preview-message" role="alert"><span>{previewError}</span><button type="button" className="cv-secondary-button" onClick={() => setRetryCount((count) => count + 1)}>Retry preview</button></div>
      : <p role="status">{loadingPreview ? "Preparing first-page preview…" : "PDF preview will load when this card is nearby."}</p>}
    {children}
  </div>;
}

export default function CvDraftsPage() {
  const { draftId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const stepFieldsRef = useRef(null);
  const [detailHost, setDetailHost] = useState(null);
  const showIsland = useAdvisorNavigation()?.enabled;
  const isNew = !draftId && location.pathname.endsWith("/new");
  const initialStep = Number.parseInt(new URLSearchParams(location.search).get("step") || "0", 10);
  const [stepIndex, setStepIndex] = useState(Number.isFinite(initialStep) ? Math.max(0, Math.min(creationSteps.length - 1, initialStep)) : 0);
  const [activeDraftId, setActiveDraftId] = useState(draftId || null);
  const guidedCreation = isNew || new URLSearchParams(location.search).get("guided") === "1";
  const StringCollection = guidedCreation ? GuidedStringList : StringList;
  const [openBentoSection, setOpenBentoSection] = useState("");
  const [drafts, setDrafts] = useState([]);
  const [draftSearchQuery, setDraftSearchQuery] = useState("");
  const [draft, setDraft] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [downloadingId, setDownloadingId] = useState("");
  const [downloadingFormat, setDownloadingFormat] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [validationErrors, setValidationErrors] = useState([]);
  const [pendingDelete, setPendingDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const showCvNavigation = showIsland && !guidedCreation && !isNew && !draftId;

  const loadDrafts = useCallback(async () => {
    const { data } = await api.get("/api/cv-drafts/me");
    setDrafts(data.drafts || []);
  }, []);

  useEffect(() => {
    let active = true;
    setActiveDraftId(draftId || null);
    setLoading(true); setError(""); setMessage(""); setValidationErrors([]);
    const request = draftId ? api.get(`/api/cv-drafts/me/${encodeURIComponent(draftId)}`).then(({ data }) => data.draft)
      : isNew ? Promise.resolve(emptyDraft()) : loadDrafts().then(() => null);
    request.then((value) => { if (active) setDraft(value); })
      .catch((requestError) => { if (active) setError(getApiErrorMessage(requestError, "Unable to load your CV drafts.")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [draftId, isNew, loadDrafts]);

  useEffect(() => {
    const requested = Number.parseInt(new URLSearchParams(location.search).get("step") || "0", 10);
    setStepIndex(Number.isFinite(requested) ? Math.max(0, Math.min(creationSteps.length - 1, requested)) : 0);
  }, [location.search]);

  const update = (key, value) => setDraft((current) => ({ ...current, [key]: value }));
  const updateContact = (key, value) => setDraft((current) => ({ ...current, contact: { ...current.contact, [key]: value } }));
  const toggleBentoSection = (sectionKey) => setOpenBentoSection((current) => current === sectionKey ? "" : sectionKey);
  const validateCurrentStep = () => {
    if (!guidedCreation || !stepFieldsRef.current) return true;
    const controls = [...stepFieldsRef.current.querySelectorAll("input, textarea, select")];
    const invalidControls = controls.filter((control) => !control.checkValidity());
    if (!invalidControls.length) return true;

    const details = invalidControls.map((control) => {
      const label = control.closest("label")?.innerText?.split("\n")[0]?.trim() || control.getAttribute("aria-label") || "This field";
      const field = control.name || label;
      return { field, message: control.validationMessage || "Check this value and try again." };
    });
    setValidationErrors(details);
    setError(`Please correct ${details.length === 1 ? "this field" : "these fields"} in ${creationSteps[stepIndex].shortTitle.toLowerCase()} before continuing.`);
    invalidControls[0].focus();
    invalidControls[0].reportValidity();
    return false;
  };
  const save = async (event) => {
    event.preventDefault();
    setError(""); setMessage(""); setValidationErrors([]);
    if (!validateCurrentStep()) return;
    setSaving(true);
    try {
      const payload = editableDraft(draft);
      const savedDraftId = activeDraftId || draftId;
      const response = savedDraftId
        ? await api.put(`/api/cv-drafts/me/${encodeURIComponent(savedDraftId)}`, payload)
        : await api.post("/api/cv-drafts/me", payload);
      setDraft(response.data.draft);
      setMessage(guidedCreation ? "" : "CV draft saved.");
      if (guidedCreation && stepIndex < creationSteps.length - 1) {
        setActiveDraftId(response.data.draft._id);
        setStepIndex((current) => current + 1);
      } else if (guidedCreation) navigate("/my/cvs", { replace: true });
      else if (!draftId) navigate(`/my/cvs/${response.data.draft._id}`, { replace: true });
      else await loadDrafts();
    } catch (saveError) {
      const details = Array.isArray(saveError.response?.data?.errors) ? saveError.response.data.errors : [];
      setValidationErrors(details.filter((item) => item && typeof item.message === "string"));
      setError(getApiErrorMessage(saveError, "Unable to save your CV draft. Your entries are still here; please try again."));
    }
    finally { setSaving(false); }
  };

  const downloadExport = async (id, filename, format = "pdf") => {
    if (!id || downloadingId) return;
    setDownloadingId(id); setDownloadingFormat(format); setError("");
    try {
      const isDocument = format === "document";
      const response = isDocument ? await downloadCvDraftDocument(id) : await downloadCvDraftPdf(id);
      const extension = isDocument ? "rtf" : "pdf";
      const mimeType = isDocument ? "application/rtf" : "application/pdf";
      const url = URL.createObjectURL(new Blob([response.data], { type: mimeType }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${(filename || "student-cv").replace(/[^a-z0-9_-]+/gi, "-").replace(/^-|-$/g, "") || "student-cv"}.${extension}`;
      document.body.appendChild(anchor); anchor.click(); anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (downloadError) {
      setError(await getCvPdfErrorMessage(downloadError, format === "document" ? "Unable to download this CV as a document. Please try again." : "Unable to download this CV as a PDF. Please try again."));
    } finally { setDownloadingId(""); setDownloadingFormat(""); }
  };
  const downloadPdf = (id, filename) => downloadExport(id, filename, "pdf");
  const downloadDocument = (id, filename) => downloadExport(id, filename, "document");

  const removeDraft = async (id) => {
    const target = drafts.find((item) => item._id === id);
    if (!target) return;
    setDeleteError("");
    setPendingDelete(target);
  };

  const confirmDeleteDraft = async () => {
    if (!pendingDelete || deleting) return;
    setDeleting(true); setDeleteError("");
    try {
      await api.delete(`/api/cv-drafts/me/${encodeURIComponent(pendingDelete._id)}`, { data: {} });
      setDrafts((items) => items.filter((item) => item._id !== pendingDelete._id));
      setPendingDelete(null);
    } catch (requestError) {
      setDeleteError(getApiErrorMessage(requestError, "Unable to delete this CV draft. Please try again."));
    } finally { setDeleting(false); }
  };

  const pageTitle = draft ? (draft.title || "Edit CV draft") : "My CVs";
  const isEntrySectionOpen = ["education", "experience", "projects", "certifications", "activities"].includes(openBentoSection);
  const isLanguageSectionOpen = openBentoSection === "languages";
  const normalizedDraftSearch = draftSearchQuery.trim().toLocaleLowerCase();
  const filteredDrafts = normalizedDraftSearch ? drafts.filter((item) => {
    const nameText = [item.title, item.contact?.fullName].filter(Boolean).join(" ").toLocaleLowerCase();
    const dateText = [item.createdAt, item.updatedAt].filter(Boolean).flatMap((dateValue) => {
      const date = new Date(dateValue);
      return Number.isNaN(date.getTime()) ? [] : [date.toLocaleDateString(), date.toLocaleString(), date.toLocaleDateString(undefined, { month: "long" }), date.toLocaleDateString(undefined, { month: "short" }), date.toISOString().slice(0, 10)];
    }).join(" ").toLocaleLowerCase();
    return nameText.includes(normalizedDraftSearch) || dateText.includes(normalizedDraftSearch);
  }) : drafts;
  const studentDraftList = ["NORMAL", "ADVISING"].includes(user?.studentType) && !draft && !isNew && !draftId;
  const createCvLink = <Link className="cv-create-ribbon" to="/my/cvs/new" aria-label="Create new CV"><span>Create new CV</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></Link>;
  return <main className={`student-home-page cv-page${studentDraftList ? " is-list-page" : ""}${guidedCreation ? " is-guided-page" : ""}${draft && !guidedCreation ? " is-editor-page" : ""}${showCvNavigation ? ` advisor-island-page ${user?.studentType === "ADVISING" ? "advising-student-island-page" : "normal-student-island-page"}` : ""}`}>
    <div className="student-home-shell cv-shell">
      <section className="student-home-panel cv-panel" aria-labelledby="cv-page-title">
        <header className="cv-header">
          <div className="cv-navigation-container">
            {showCvNavigation && (user?.studentType === "ADVISING" ? <AdvisingStudentNavigationRow /> : <NormalStudentNavigationRow />)}
            <div className="cv-header-title"><h1 id="cv-page-title">{pageTitle}</h1><p>{draft ? "Build and save your CV as a private draft. You can return and edit it at any time." : "Create and manage your CV drafts."}</p></div>
            {studentDraftList && <div className="cv-header-action-cutout">{createCvLink}</div>}
          </div>
        </header>
        <div className={`cv-content${!draft && !loading && !isNew ? " cv-list-content" : ""}`}>
          {error && <div className="cv-alert" role="alert" aria-live="assertive"><strong>{error}</strong>
            {validationErrors.length > 0 && <><p>Review these fields and correct each item before saving:</p><ul>{validationErrors.map((item, index) => <li key={`${item.field || "request"}-${index}`}><strong>{item.field ? item.field.replaceAll(".", " → ") : "CV details"}:</strong> {item.message}</li>)}</ul></>}
          </div>}{message && <p className="cv-success" role="status">{message}</p>}
          {loading ? <p role="status">Loading your CV drafts…</p> : draft ? <>
            <div className="cv-toolbar"><Link className="cv-back-link" to="/my/cvs">← All CV drafts</Link><div className="cv-toolbar-actions">{(draftId || activeDraftId) && <>
              <button className="cv-create-ribbon cv-download-ribbon" type="button" disabled={Boolean(downloadingId)} onClick={() => downloadPdf(draftId || activeDraftId, draft.title)} aria-label={downloadingFormat === "pdf" ? "Preparing saved PDF" : "Download saved PDF"} title={downloadingFormat === "pdf" ? "Preparing PDF…" : "Download saved PDF"}><span>{downloadingFormat === "pdf" ? "Preparing PDF…" : "Download saved PDF"}</span>{downloadingFormat === "pdf" ? <svg className="is-loading" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" strokeDasharray="40 18" /></svg> : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12m0 0 4-4m-4 4-4-4M4 17v3h16v-3" /></svg>}</button>
              <button className="cv-create-ribbon cv-download-ribbon cv-document-ribbon" type="button" disabled={Boolean(downloadingId)} onClick={() => downloadDocument(draftId || activeDraftId, draft.title)} aria-label={downloadingFormat === "document" ? "Preparing document" : "Download document"} title={downloadingFormat === "document" ? "Preparing document…" : "Download document"}><span>{downloadingFormat === "document" ? "Preparing document…" : "Download document"}</span>{downloadingFormat === "document" ? <svg className="is-loading" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" strokeDasharray="40 18" /></svg> : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 3h8l5 5v13H6zM14 3v5h5M9 13h7m-7 3h7" /></svg>}</button>
            </>}</div></div>
            <form onSubmit={save} className={`cv-form${guidedCreation ? " is-guided" : ""}${guidedCreation && stepIndex === 4 ? " is-projects-step" : ""}`}>
              {guidedCreation && <CvStepProgress currentStep={stepIndex} />}
              {guidedCreation && <p key={`motivation-${stepIndex}`} className="cv-guided-motivation"><span className="visually-hidden">{creationSteps[stepIndex].note}</span><span aria-hidden="true">{Array.from(creationSteps[stepIndex].note).map((character, index) => character === " " ? " " : <span className="cv-guided-motivation-letter" style={{ "--cv-letter-delay": `${index * 18}ms` }} key={`${stepIndex}-${index}`}>{character}</span>)}</span></p>}
              <div className={guidedCreation ? "cv-guided-workspace" : "cv-editor-layout"}>
              <div key={guidedCreation ? `guided-step-${stepIndex}` : "full-form"} ref={stepFieldsRef} className={guidedCreation ? `cv-step-fields${stepIndex === 1 ? " is-profile-step" : ""}` : "cv-form-fields"}>
              {(!guidedCreation || stepIndex === 0) && <>
              <CvBentoCard sectionKey="contact" icon="contact" title="Contact information" description="Give this version a name and add the details employers can use to reach you." className="cv-contact-section" collapsible={!guidedCreation} openSection={openBentoSection} detailHost={detailHost} onToggleSection={toggleBentoSection}>
                <label className="cv-title-field">CV version name<input required maxLength="100" value={draft.title || ""} onChange={(event) => update("title", event.target.value)} /></label>
                <div className="cv-field-grid">{[["fullName", "Full name"], ["email", "Email address"], ["phone", "Phone number"], ["location", "City and country"], ["website", "Portfolio or website"], ["linkedIn", "LinkedIn profile"]].map(([key, label]) => <label key={key}>{label}<input type={key === "email" ? "email" : "text"} maxLength={key === "email" ? 254 : 300} value={draft.contact?.[key] || ""} onChange={(event) => updateContact(key, event.target.value)} /></label>)}</div>
              </CvBentoCard></>}
              {(!guidedCreation || stepIndex === 1) && <>
                <CvBentoCard sectionKey="profile" icon="profile" title="Professional profile" description="Summarize your focus, strengths, and the value you bring." className="cv-profile-section" collapsible={!guidedCreation} openSection={openBentoSection} detailHost={detailHost} onToggleSection={toggleBentoSection}><label>Profile summary<textarea rows="5" maxLength="3000" value={draft.summary || ""} onChange={(event) => update("summary", event.target.value)} /></label></CvBentoCard>
                <StringCollection title="Skills" description="Add technical and transferable strengths that are relevant to your goals." values={draft.skills || []} onChange={(value) => update("skills", value)} openSection={openBentoSection} detailHost={detailHost} onToggleSection={toggleBentoSection} />
              </>}
              {(!guidedCreation || stepIndex === 2) && sections.filter(([key]) => key === "education").map(([key, title, description]) => <CvEntrySection key={key} sectionKey={key} title={title} description={description} entries={draft[key] || []} onChange={(entries) => update(key, entries)} collapsible={!guidedCreation} gridMode={guidedCreation} openSection={openBentoSection} detailHost={detailHost} onToggleSection={toggleBentoSection} />)}
              {(!guidedCreation || stepIndex === 3) && sections.filter(([key]) => key === "experience").map(([key, title, description]) => <CvEntrySection key={key} sectionKey={key} title={title} description={description} entries={draft[key] || []} onChange={(entries) => update(key, entries)} collapsible={!guidedCreation} gridMode={guidedCreation} openSection={openBentoSection} detailHost={detailHost} onToggleSection={toggleBentoSection} />)}
              {(!guidedCreation || stepIndex === 4) && sections.filter(([key]) => key === "projects").map(([key, title, description]) => <CvEntrySection key={key} sectionKey={key} title={title} description={description} entries={draft[key] || []} onChange={(entries) => update(key, entries)} collapsible={!guidedCreation} gridMode={guidedCreation} openSection={openBentoSection} detailHost={detailHost} onToggleSection={toggleBentoSection} />)}
              {(!guidedCreation || stepIndex === 5) && sections.filter(([key]) => key === "certifications").map(([key, title, description]) => <CvEntrySection key={key} sectionKey={key} title={title} description={description} entries={draft[key] || []} onChange={(entries) => update(key, entries)} collapsible={!guidedCreation} gridMode={guidedCreation} openSection={openBentoSection} detailHost={detailHost} onToggleSection={toggleBentoSection} />)}
              {(!guidedCreation || stepIndex === 6) && sections.filter(([key]) => key === "activities").map(([key, title, description]) => <CvEntrySection key={key} sectionKey={key} title={title} description={description} entries={draft[key] || []} onChange={(entries) => update(key, entries)} collapsible={!guidedCreation} gridMode={guidedCreation} openSection={openBentoSection} detailHost={detailHost} onToggleSection={toggleBentoSection} />)}
              {(!guidedCreation || stepIndex === 7) && <LanguagePicker values={draft.languages || []} onChange={(value) => update("languages", value)} collapsible={!guidedCreation} openSection={openBentoSection} detailHost={detailHost} onToggleSection={toggleBentoSection} />}
              {guidedCreation && stepIndex === 8 && <section className="cv-form-section cv-review"><CvCardTitle icon="review" title="Ready when you are" /><p>Your draft can be changed any time. You don’t need to fill every section before saving.</p><dl><div><dt>CV title</dt><dd>{draft.title || "Untitled CV"}</dd></div><div><dt>Education entries</dt><dd>{draft.education?.length || 0}</dd></div><div><dt>Experience entries</dt><dd>{draft.experience?.length || 0}</dd></div><div><dt>Projects</dt><dd>{draft.projects?.length || 0}</dd></div><div><dt>Skills</dt><dd>{draft.skills?.filter(Boolean).length || 0}</dd></div></dl></section>}
              </div>
              {!guidedCreation && <aside ref={setDetailHost} className={`cv-editor-detail${isEntrySectionOpen ? " is-entry-display" : ""}${isLanguageSectionOpen ? " is-language-display" : ""}`} aria-label="Selected CV section">
                {!openBentoSection && <div className="cv-editor-empty-detail"><CvCardIcon icon="profile" /><h2>Choose a section to edit</h2><p>Select any tile on the left to open its details here.</p></div>}
              </aside>}
              </div>
              <div className="cv-actions">
                <span className="cv-save-status">Draft · Last saved {draft.updatedAt ? new Date(draft.updatedAt).toLocaleString() : "not saved yet"}</span>
                {guidedCreation ? <>
                  {stepIndex > 0 ? <button className="cv-secondary-button cv-step-arrow-button" type="button" onClick={() => setStepIndex((current) => Math.max(0, current - 1))} aria-label="Go to previous step" title="Previous step"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5m7 7-7-7 7-7" /></svg></button> : <Link className="cv-secondary-button cv-step-arrow-button" to="/my/cvs" aria-label="Exit CV creation and return to drafts" title="Return to drafts"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5m7 7-7-7 7-7" /></svg></Link>}
                  <button className="cv-primary-button cv-step-arrow-button" disabled={saving} aria-label={saving ? "Saving CV draft" : stepIndex < creationSteps.length - 1 ? "Save and continue to next step" : "Save CV draft"} title={saving ? "Saving…" : stepIndex < creationSteps.length - 1 ? "Save and continue" : "Save CV draft"}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14m-7-7 7 7-7 7" /></svg></button>
                </> : <><Link className="cv-secondary-button" to="/my/cvs">Cancel</Link><button className="cv-primary-button" disabled={saving}>{saving ? "Saving…" : "Save draft"}</button></>}
              </div>
            </form>
          </> : <>
            {!studentDraftList && <div className="cv-list-create-bar">{createCvLink}</div>}
            <div className="cv-list-scroll">
            <div className="cv-list-heading"><div><h2>Saved drafts</h2><p>Each draft is private to your student account and can be edited whenever you need.</p></div></div>
            {drafts.length > 0 && <label className="cv-draft-search"><span className="visually-hidden">Search CV drafts by name or date</span><input type="search" value={draftSearchQuery} onChange={(event) => setDraftSearchQuery(event.target.value)} placeholder="Search by CV name or date" /></label>}
            {drafts.length ? filteredDrafts.length ? <ul className="cv-draft-list">{filteredDrafts.map((item) => <li key={item._id}>
              <div className="cv-draft-main">
                <Link className="cv-draft-card-link" to={`/my/cvs/${item._id}`}><div className="cv-draft-card-heading"><strong>{item.title}</strong><span>{item.contact?.fullName || "No name added"}</span></div></Link>
                <CvDraftPdfPreview draftId={item._id} title={item.title}>
                  <div className="cv-draft-actions">
                    <button className="cv-draft-download" type="button" disabled={Boolean(downloadingId)} onClick={() => downloadPdf(item._id, item.title)} aria-label={downloadingId === item._id && downloadingFormat === "pdf" ? `Preparing ${item.title} PDF` : `Download ${item.title} PDF`} title={downloadingId === item._id && downloadingFormat === "pdf" ? "Preparing PDF…" : "Download PDF"}>
                      {downloadingId === item._id && downloadingFormat === "pdf" ? <svg className="is-loading" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" strokeDasharray="40 18" /></svg> : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12m0 0 4-4m-4 4-4-4M4 17v3h16v-3" /></svg>}
                      <span className="visually-hidden">{downloadingId === item._id && downloadingFormat === "pdf" ? "Preparing PDF…" : "Download PDF"}</span>
                    </button>
                    <button className="cv-draft-download cv-draft-document" type="button" disabled={Boolean(downloadingId)} onClick={() => downloadDocument(item._id, item.title)} aria-label={downloadingId === item._id && downloadingFormat === "document" ? `Preparing ${item.title} document` : `Download ${item.title} document`} title={downloadingId === item._id && downloadingFormat === "document" ? "Preparing document…" : "Download document"}>
                      {downloadingId === item._id && downloadingFormat === "document" ? <svg className="is-loading" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" strokeDasharray="40 18" /></svg> : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 3h8l5 5v13H6zM14 3v5h5M9 13h7m-7 3h7" /></svg>}
                      <span className="visually-hidden">{downloadingId === item._id && downloadingFormat === "document" ? "Preparing document…" : "Download document"}</span>
                    </button>
                    <button className="cv-draft-delete" type="button" onClick={() => removeDraft(item._id)} aria-label={`Delete ${item.title}`} title="Delete CV"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18m-2 0-.9 14H5.9L5 6m4 0V4h6v2m-5 4v6m4-6v6" /></svg></button>
                  </div>
                </CvDraftPdfPreview>
                <small className="cv-draft-last-edited">Last edited {new Date(item.updatedAt).toLocaleDateString()}</small>
              </div>
            </li>)}</ul> : <p className="cv-no-search-results" role="status">No CV drafts match “{draftSearchQuery}”. Try another name or date.</p>
              : <div className="cv-empty"><h2>No CV drafts yet</h2><p>Start with your contact details, then add the experience and skills you want to highlight.</p><Link className="cv-primary-button" to="/my/cvs/new">Create your first CV</Link></div>}
            </div>
          </>}
        </div>
      </section>
    </div>
    <ConfirmDialog
      isOpen={Boolean(pendingDelete)}
      title="Delete this CV draft?"
      description={pendingDelete ? `“${pendingDelete.title}” will be permanently deleted. This action cannot be undone.` : "This CV draft will be permanently deleted."}
      confirmLabel="Delete CV"
      busyLabel="Deleting CV…"
      busy={deleting}
      error={deleteError}
      onConfirm={confirmDeleteDraft}
      onCancel={() => { if (!deleting) { setPendingDelete(null); setDeleteError(""); } }}
    />
  </main>;
}
