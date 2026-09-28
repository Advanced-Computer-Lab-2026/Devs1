require("dotenv").config();

const mongoose = require("mongoose");
const Course = require("./src/models/Course");

const DEFAULT_SEASONS = ["WINTER", "SPRING"];

// Source: MET and DMET Curriculum sheet.
// Credit hours are derived from the sheet's rule: 2 contact hours = 1 credit hour.
const curriculumCourses = [
  ["CSEN 102", "Introduction to Computer Science", 3, 2, 2, 2, 1],
  ["MATH 103", "Maths", 4, 4, 4, 0, 1],
  ["CHEMP 102", "Chemistry Practical", 1, 0, 0, 2, 1],
  ["CHEMT 102", "Chemistry", 2, 2, 2, 0, 1],
  ["PHYS 101", "Physics", 2.5, 3, 2, 0, 1],
  ["EDPT 201", "Production Technology", 1.5, 1, 2, 0, 1],
  ["MATH 203", "Mathematics I", 4, 4, 4, 0, 2, ["MATH 103"]],
  ["PHYS 202", "Physics II", 2.5, 3, 2, 0, 2, ["PHYS 101"]],
  ["CSEN 202", "Introduction to Computer Programming", 3, 2, 2, 2, 2, ["CSEN 102"]],
  ["ENGD 301", "Engineering Drawing & Design", 1.5, 1, 2, 0, 2],
  ["ELCT 201", "Digital Logic Design", 2, 2, 2, 0, 2],
  ["MATH 301", "Mathematics III", 4, 4, 4, 0, 3, ["MATH 103", "MATH 203"]],
  ["PHYSP 301", "Physics III Practical", 1, 0, 0, 2, 3],
  ["PHYST 301", "Physics III", 2.5, 3, 2, 0, 3, ["PHYS 101", "PHYS 202"]],
  ["ELCT 301", "Electric Circuits I", 3, 2, 2, 2, 3],
  ["CSEN 301", "Data Structures and Algorithms", 3, 2, 2, 2, 3, ["CSEN 102", "CSEN 202"]],
  ["MATH 401", "Mathematics IV Probability and Statistics", 2, 2, 2, 0, 4, ["MATH 103", "MATH 203", "MATH 301"]],
  ["CSEN 403", "Concepts of Programming Languages", 2, 2, 2, 0, 4, ["CSEN 202"]],
  ["CSIS 402", "Computer Organization and System Programming", 2, 2, 2, 0, 4, ["ELCT 201"]],
  ["CSEN 401", "Computer Programming Lab", 2, 2, 0, 2, 4, ["CSEN 202", "CSEN 301"]],
  ["ELCT 401", "Electric Circuits II", 3, 2, 2, 2, 4, ["ELCT 301"]],
  ["COMM 401", "Signal and System Theory", 3, 2, 2, 2, 4, ["MATH 103"]],
  ["MATH 501", "Mathematics V (Discrete Math)", 2, 2, 2, 0, 5],
  ["DMET 501", "Introduction to Media Engineering", 2, 2, 2, 0, 5, ["CSEN 202"], ["DMET"]],
  ["CSEN 501", "Data Base I", 3, 2, 2, 2, 5],
  ["CSEN 503", "Introduction to Communication Networks", 2, 2, 2, 0, 5, ["CSEN 301"]],
  ["CSEN 605", "Digital System Design", 2, 2, 2, 0, 5],
  ["CSEN 502", "Theory of Computation", 3, 4, 2, 0, 5, ["CSEN 202"], ["CS"]],
  ["DMET 502", "Computer Graphics", 3, 2, 2, 2, 5, ["CSEN 202", "CSEN 301"], ["DMET"]],
  ["CSEN 601", "Computer System Architecture", 3, 2, 2, 2, 6, ["ELCT 201", "CSIS 402"]],
  ["CSEN 602", "Operating Systems", 2, 2, 2, 0, 6, ["CSEN 301"]],
  ["MNGT 601", "Introduction to Management", 1, 2, 0, 0, 6],
  ["DMET 602", "Network and Media Lab", 2, 2, 0, 2, 6, ["CSEN 503"], ["DMET"]],
  ["CSEN 603", "Software Engineering", 2, 2, 0, 2, 6, undefined, ["CS"]],
  ["CSEN 604", "Data Bases II", 2, 2, 0, 2, 6, ["CSEN 501"], ["CS"]],
  ["DMET 601", "Web Technologies and Usability", 2, 2, 0, 2, 6, ["CSEN 202"], ["DMET"]],
  ["DMET 603", "Digital Signal Processing", 2, 2, 2, 0, 6, ["COMM 401"], ["DMET"]],
  ["CSEN 701", "Embedded System Architecture", 2.5, 3, 2, 0, 7],
  ["CSEN 703", "Analysis and Design of Algorithms", 2, 2, 2, 0, 7, undefined, ["CS"]],
  ["CSEN 702", "Microprocessors", 2.5, 3, 2, 0, 7, ["CSEN 601"], ["CS"]],
  ["CSEN 704", "Advanced Computer Lab", 2, 0, 0, 4, 7, undefined, ["CS"]],
  ["DMET 702", "Visualization and Animation", 3.5, 3, 2, 2, 7, ["CSEN 202", "CSEN 301", "DMET 502"], ["DMET"]],
  ["DMET 703", "Video and Audio Technology", 2, 2, 2, 0, 7, ["DMET 603"], ["DMET"]],
  ["DMET 704", "Multimedia & Networking", 2, 2, 2, 0, 7, ["CSEN 503"], ["DMET"]],
  ["DMET 706", "Advanced Media Lab", 2, 0, 0, 4, 7, undefined, ["DMET"]],
  ["DMET 901", "Computer Vision", 2, 2, 2, 0, 9, ["DMET 502"], ["DMET"]],
  ["CSEN 901", "Artificial Intelligence", 2, 2, 2, 0, 9, ["CSEN 301"], ["CS"]],
  ["CSEN 903", "Advanced Computer Lab", 2, 0, 0, 4, 9, undefined, ["CS"]],
  ["DMET 902", "Advanced Video Processing", 2, 2, 2, 0, 9, ["DMET 603", "DMET 703"], ["DMET"]],
  ["DMET 904", "Advanced Media Lab", 2, 0, 0, 4, 9, undefined, ["DMET"]],
  ["HUMA 1001", "Project Management", 2, 2, 2, 0, 10, undefined, ["CS", "DMET"], "HUMA"],
  ["CSEN 1001", "Computer and Network Security", 2, 2, 2, 0, 10, undefined, ["CS"]],
  ["CSEN 1002", "Advanced Computer Lab", 2, 0, 0, 4, 10, undefined, ["CS"]],
  ["CSEN 1003", "Compiler", 2, 2, 2, 0, 10, ["CSEN 502"], ["CS"]],
  ["DMET 1001", "Image Processing", 2, 2, 2, 0, 10, ["DMET 603"], ["DMET"]],
  ["DMET 1002", "Advanced Media Lab", 2, 0, 0, 4, 10, undefined, ["DMET"]],
  ["DMET 1003", "Audio and Acoustics", 2, 2, 2, 0, 10, ["DMET 603", "COMM 401"], ["DMET"]],
  ["AS 102", "English for Academic Purposes", 1, 2, 0, 0, 1, undefined, ["CS", "DMET"], "HUMA"],
  ["SM 101", "Scientific Methods", 1, 2, 0, 0, 2, undefined, ["CS", "DMET"], "HUMA"],
  ["CPS 402", "Communication and Presentation Skills", 1, 2, 0, 0, 4, undefined, ["CS", "DMET"], "HUMA"],
  ["RPW 401", "Research Paper Writing", 1, 2, 0, 0, 4, undefined, ["CS", "DMET"], "HUMA"],
  ["DE 101", "German 1", 2, 4, 0, 0, 1, undefined, ["CS", "DMET"], "HUMA"],
  ["DE 202", "German 2", 2, 4, 0, 0, 2, ["DE 101"], ["CS", "DMET"], "HUMA"],
  ["DE 303", "German 3", 2, 4, 0, 0, 3, ["DE 202"], ["CS", "DMET"], "HUMA"],
  ["DE 404", "German 4", 2, 4, 0, 0, 4, ["DE 303"], ["CS", "DMET"], "HUMA"],
];

const electiveCourses = Array.from({ length: 10 }, (_, index) => ({
  code: `ELEC ${901 + index}`,
  name: `MET/DMET Elective ${index + 1}`,
  creditHours: 2,
  lectureHours: 2,
  tutorialHours: 2,
  labHours: 0,
  courseType: "ELECTIVE",
  faculty: "MET",
  majors: ["CS", "DMET"],
  recommendedSemester: 9,
  offeringSeasons: DEFAULT_SEASONS,
  prerequisites: [],
}));

const toCourse = (entry) => {
  const [code, name, creditHours, lectureHours, tutorialHours, labHours, recommendedSemester, prerequisites = [], majors = ["CS", "DMET"], courseType = "CORE"] = entry;
  return {
    code,
    name,
    creditHours,
    lectureHours,
    tutorialHours,
    labHours,
    courseType,
    faculty: "MET",
    majors,
    recommendedSemester,
    offeringSeasons: DEFAULT_SEASONS,
    prerequisiteCodes: prerequisites,
  };
};

const seedCourses = async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  const catalog = [...curriculumCourses.map(toCourse), ...electiveCourses];
  const idsByCode = new Map();

  for (const course of catalog) {
    const saved = await Course.findOneAndUpdate(
      { code: course.code },
      { $set: { ...course, prerequisites: [] } },
      { upsert: true, new: true, runValidators: true }
    );
    idsByCode.set(course.code, saved._id);
  }

  for (const course of catalog) {
    const prerequisites = (course.prerequisiteCodes || [])
      .map((code) => idsByCode.get(code))
      .filter(Boolean);
    await Course.updateOne({ code: course.code }, { $set: { prerequisites } });
  }

  console.log(`Seeded ${catalog.length} courses (${electiveCourses.length} electives).`);
  await mongoose.connection.close();
};

seedCourses().catch(async (error) => {
  console.error("Course seeding failed:", error.message);
  await mongoose.connection.close();
  process.exitCode = 1;
});
