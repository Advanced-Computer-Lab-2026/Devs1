const {
  listCatalogueCourses,
  listAcademicTerms,
} = require("../services/catalogueService");


const listCourses = async (req, res) => {
  try {
    const courses = await listCatalogueCourses(req.validated.query);
    res.status(200).json({ count: courses.length, courses });
  } catch (error) {
    console.error("Catalogue course lookup failed:", error);
    res.status(500).json({ message: "Something went wrong." });
  }
};

const listTerms = async (req, res) => {
  try {
    const terms = await listAcademicTerms(req.validated.query);
    res.status(200).json({ count: terms.length, terms });
  } catch (error) {
    console.error("Academic term lookup failed:", error);
    res.status(500).json({ message: "Something went wrong." });
  }
};

module.exports = {
  listCourses,
  listTerms,
};
