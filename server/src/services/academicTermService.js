const AcademicTerm = require("../models/AcademicTerm");

const createAcademicTerm = async (termData) => {
  const existingTerm = await AcademicTerm.findOne({
    academicYear: termData.academicYear,
    season: termData.season,
  });

  if (existingTerm) {
    const error = new Error(`Academic term ${termData.season} ${termData.academicYear} already exists.`);
    error.statusCode = 409;
    throw error;
  }

  const term = new AcademicTerm(termData);
  await term.save();
  return term;
};

const getAllAcademicTerms = async () => {
  return await AcademicTerm.find().sort({ termStartDate: -1 });
};

const getAcademicTermById = async (termId) => {
  const term = await AcademicTerm.findById(termId);
  if (!term) {
    const error = new Error("Academic term not found.");
    error.statusCode = 404;
    throw error;
  }
  return term;
};

const getCurrentActiveAcademicTerm = async (referenceDate = new Date()) => {
  // First attempt: currently active by term start and end date
  let activeTerm = await AcademicTerm.findOne({
    termStartDate: { $lte: referenceDate },
    termEndDate: { $gte: referenceDate },
  });

  // Second attempt: if no term currently in session, pick the nearest upcoming term
  if (!activeTerm) {
    activeTerm = await AcademicTerm.findOne({
      termStartDate: { $gte: referenceDate },
    }).sort({ termStartDate: 1 });
  }

  // Fallback: most recent term
  if (!activeTerm) {
    activeTerm = await AcademicTerm.findOne().sort({ termEndDate: -1 });
  }

  return activeTerm;
};

const updateAcademicTerm = async (termId, updateData) => {
  if (updateData.academicYear || updateData.season) {
    const existing = await AcademicTerm.findOne({
      _id: { $ne: termId },
      academicYear: updateData.academicYear,
      season: updateData.season,
    });
    if (existing) {
      const error = new Error(
        `Another academic term for ${updateData.season} ${updateData.academicYear} already exists.`
      );
      error.statusCode = 409;
      throw error;
    }
  }

  const updated = await AcademicTerm.findByIdAndUpdate(
    termId,
    { $set: updateData },
    { new: true, runValidators: true }
  );

  if (!updated) {
    const error = new Error("Academic term not found.");
    error.statusCode = 404;
    throw error;
  }

  return updated;
};

const deleteAcademicTerm = async (termId) => {
  const deleted = await AcademicTerm.findByIdAndDelete(termId);
  if (!deleted) {
    const error = new Error("Academic term not found.");
    error.statusCode = 404;
    throw error;
  }
  return deleted;
};

module.exports = {
  createAcademicTerm,
  getAllAcademicTerms,
  getAcademicTermById,
  getCurrentActiveAcademicTerm,
  updateAcademicTerm,
  deleteAcademicTerm,
};
