const GraduationPlan = require("../models/GraduationPlan");

// Shared by extra-hours submission and approval: an accepted plan must finish
// between the current decision time and one year later. A missing term cannot
// establish eligibility. The optional session keeps approval reads together.
const graduatingWithinOneYear = async (studentId, referenceDate = new Date(), session = null) => {
  const cutoff = new Date(referenceDate);
  cutoff.setFullYear(cutoff.getFullYear() + 1);
  let query = GraduationPlan.find({ student: studentId, status: "ACCEPTED" })
    .select("terms.academicTerm")
    .populate("terms.academicTerm", "termEndDate");
  if (session) query = query.session(session);
  const plans = await query.lean();
  return plans.some((plan) => {
    if (!plan.terms?.length || plan.terms.some((term) => !term.academicTerm?.termEndDate)) return false;
    const finalTermEnd = plan.terms.reduce((latest, term) =>
      term.academicTerm.termEndDate > latest ? term.academicTerm.termEndDate : latest,
    plan.terms[0].academicTerm.termEndDate);
    return finalTermEnd >= referenceDate && finalTermEnd <= cutoff;
  });
};

module.exports = { graduatingWithinOneYear };
