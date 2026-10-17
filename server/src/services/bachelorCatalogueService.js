const BachelorProject = require("../models/BachelorProject");
const BachelorOffering = require("../models/BachelorOffering");
const AcademicTerm = require("../models/AcademicTerm");

// Requirement 60: the bachelor catalogue and its per-term offerings, managed
// by Administrators like the course catalogue and course offerings.

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const toProject = (project) => ({
  id: String(project._id),
  code: project.code,
  title: project.title,
  description: project.description,
  supervisor: { fullName: project.supervisor?.fullName || "", email: project.supervisor?.email || "" },
  majors: project.majors,
});

const toOffering = (offering) => ({
  id: String(offering._id),
  project: offering.bachelorProject?._id ? toProject(offering.bachelorProject) : null,
  academicTerm: offering.academicTerm?._id ? {
    id: String(offering.academicTerm._id),
    academicYear: offering.academicTerm.academicYear,
    season: offering.academicTerm.season,
  } : null,
  meetingsPerWeek: offering.meetings.length,
  meetings: offering.meetings.map(({ day, startTime, endTime, location }) => ({ day, startTime, endTime, location: location || "" })),
  publicationStatus: offering.publicationStatus,
  assignedStudent: offering.assignedStudent?._id
    ? { id: String(offering.assignedStudent._id), studentId: offering.assignedStudent.studentId }
    : null,
});

const duplicateKey = (error, message) => {
  if (error?.code === 11000) throw httpError(409, message);
  if (error?.name === "ValidationError") {
    throw httpError(400, Object.values(error.errors).map((item) => item.message).join(" "));
  }
  throw error;
};

// Catalogue -----------------------------------------------------------------

const listProjects = async ({ major, search } = {}) => {
  const filter = {};
  if (major) filter.majors = major;
  if (search) {
    const expression = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ code: expression }, { title: expression }, { "supervisor.fullName": expression }];
  }
  const projects = await BachelorProject.find(filter).sort({ code: 1 }).lean();
  return { count: projects.length, projects: projects.map(toProject) };
};

const getProject = async (id) => {
  const project = await BachelorProject.findById(id).lean();
  if (!project) throw httpError(404, "Bachelor project not found.");
  return toProject(project);
};

// An empty supervisor email means "not provided".
const normalizeProject = (data) => ({
  ...data,
  supervisor: { fullName: data.supervisor.fullName, email: data.supervisor.email || undefined },
});

const createProject = async (data) => {
  try {
    return toProject(await new BachelorProject(normalizeProject(data)).save());
  } catch (error) {
    return duplicateKey(error, `A bachelor project with code ${String(data.code).toUpperCase()} already exists.`);
  }
};

const updateProject = async (id, data) => {
  const project = await BachelorProject.findById(id);
  if (!project) throw httpError(404, "Bachelor project not found.");
  project.set(normalizeProject(data));
  try {
    return toProject(await project.save());
  } catch (error) {
    return duplicateKey(error, `A bachelor project with code ${String(data.code).toUpperCase()} already exists.`);
  }
};

const deleteProject = async (id) => {
  const project = await BachelorProject.findById(id).lean();
  if (!project) throw httpError(404, "Bachelor project not found.");
  if (await BachelorOffering.exists({ bachelorProject: project._id })) {
    throw httpError(409, "This project has offerings. Delete its offerings before deleting the project.");
  }
  await BachelorProject.deleteOne({ _id: project._id });
  return toProject(project);
};

// Offerings -----------------------------------------------------------------

const populateOffering = (query) => query
  .populate("bachelorProject")
  .populate("academicTerm", "academicYear season")
  .populate("assignedStudent", "studentId");

const loadOffering = async (id) => {
  const offering = await BachelorOffering.findById(id);
  if (!offering) throw httpError(404, "Bachelor offering not found.");
  return offering;
};

const listOfferings = async ({ academicTerm } = {}) => {
  const offerings = await populateOffering(BachelorOffering.find(academicTerm ? { academicTerm } : {}))
    .sort({ createdAt: 1 }).lean();
  const rows = offerings.map(toOffering).sort((a, b) => (a.project?.code || "").localeCompare(b.project?.code || ""));
  return { count: rows.length, offerings: rows };
};

const createOffering = async ({ bachelorProject, academicTerm, meetings }) => {
  const [project, term] = await Promise.all([
    BachelorProject.exists({ _id: bachelorProject }),
    AcademicTerm.findById(academicTerm).select("season").lean(),
  ]);
  if (!project) throw httpError(404, "Bachelor project not found.");
  if (!term) throw httpError(404, "Academic term not found.");
  if (!["WINTER", "SPRING"].includes(term.season)) {
    throw httpError(409, "Bachelor projects can only be offered in a Winter or Spring term.");
  }
  try {
    const offering = await new BachelorOffering({ bachelorProject, academicTerm, meetings }).save();
    return toOffering(await populateOffering(BachelorOffering.findById(offering._id)).lean());
  } catch (error) {
    return duplicateKey(error, "This project is already offered in the selected term.");
  }
};

// Meetings may change after a student is assigned (the supervisor can move
// them); the project and term stay fixed once the offering exists.
const updateOffering = async (id, { meetings }) => {
  const offering = await loadOffering(id);
  offering.meetings = meetings;
  try {
    await offering.save();
  } catch (error) {
    return duplicateKey(error, "This project is already offered in the selected term.");
  }
  return toOffering(await populateOffering(BachelorOffering.findById(id)).lean());
};

const setOfferingPublication = async (id, publicationStatus) => {
  const offering = await loadOffering(id);
  if (publicationStatus !== "PUBLISHED" && offering.assignedStudent) {
    throw httpError(409, "This offering is in a student's draft schedule; remove it from the draft before unpublishing.");
  }
  const updated = await BachelorOffering.findOneAndUpdate(
    { _id: offering._id, ...(publicationStatus !== "PUBLISHED" ? { assignedStudent: null } : {}) },
    { $set: { publicationStatus } },
    { new: true, runValidators: true }
  );
  if (!updated) throw httpError(409, "This offering was just added to a draft schedule; reload and try again.");
  return toOffering(await populateOffering(BachelorOffering.findById(id)).lean());
};

const deleteOffering = async (id) => {
  const offering = await loadOffering(id);
  const removed = await BachelorOffering.findOneAndDelete({ _id: offering._id, assignedStudent: null });
  if (!removed) {
    throw httpError(409, "This offering is in a student's draft schedule; remove it from the draft before deleting.");
  }
  return { id: String(removed._id) };
};

module.exports = {
  toProject,
  toOffering,
  listProjects,
  getProject,
  createProject,
  updateProject,
  deleteProject,
  listOfferings,
  createOffering,
  updateOffering,
  setOfferingPublication,
  deleteOffering,
};
