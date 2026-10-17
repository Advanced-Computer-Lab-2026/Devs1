require("dotenv").config();

const mongoose = require("mongoose");
const Course = require("../../src/models/Course");

const DEFAULT_SEASONS = ["WINTER", "SPRING"];

// Odd semesters run in Winter and even semesters in Spring, so a curriculum
// course is only offered (and retaken) in its own semester's season.
const seasonForSemester = (semester) => [semester % 2 === 1 ? "WINTER" : "SPRING"];

// Source: MET and DMET Curriculum sheet.
// Credit hours are the sheet's "Total Hours": lecture + tutorial + lab hours.
const curriculumCourses = [
  ["CSEN 102", "Introduction to Computer Science", 6, 2, 2, 2, 1],
  ["MATH 103", "Maths", 8, 4, 4, 0, 1],
  ["CHEMP 102", "Chemistry Practical", 2, 0, 0, 2, 1],
  ["CHEMT 102", "Chemistry", 4, 2, 2, 0, 1],
  ["PHYS 101", "Physics", 5, 3, 2, 0, 1],
  ["EDPT 201", "Production Technology", 3, 1, 2, 0, 1],
  ["MATH 203", "Mathematics I", 8, 4, 4, 0, 2, ["MATH 103"]],
  ["PHYS 202", "Physics II", 5, 3, 2, 0, 2, ["PHYS 101"]],
  ["CSEN 202", "Introduction to Computer Programming", 6, 2, 2, 2, 2, ["CSEN 102"]],
  ["ENGD 301", "Engineering Drawing & Design", 3, 1, 2, 0, 2],
  ["ELCT 201", "Digital Logic Design", 4, 2, 2, 0, 2],
  ["MATH 301", "Mathematics III", 8, 4, 4, 0, 3, ["MATH 103", "MATH 203"]],
  ["PHYSP 301", "Physics III Practical", 2, 0, 0, 2, 3],
  ["PHYST 301", "Physics III", 5, 3, 2, 0, 3, ["PHYS 101", "PHYS 202"]],
  ["ELCT 301", "Electric Circuits I", 6, 2, 2, 2, 3],
  ["CSEN 301", "Data Structures and Algorithms", 6, 2, 2, 2, 3, ["CSEN 102", "CSEN 202"]],
  ["MATH 401", "Mathematics IV Probability and Statistics", 4, 2, 2, 0, 4, ["MATH 103", "MATH 203", "MATH 301"]],
  ["CSEN 403", "Concepts of Programming Languages", 4, 2, 2, 0, 4, ["CSEN 202"]],
  ["CSIS 402", "Computer Organization and System Programming", 4, 2, 2, 0, 4, ["ELCT 201"]],
  ["CSEN 401", "Computer Programming Lab", 4, 2, 0, 2, 4, ["CSEN 202", "CSEN 301"]],
  ["ELCT 401", "Electric Circuits II", 6, 2, 2, 2, 4, ["ELCT 301"]],
  ["COMM 401", "Signal and System Theory", 6, 2, 2, 2, 4, ["MATH 103"]],
  ["MATH 501", "Mathematics V (Discrete Math)", 4, 2, 2, 0, 5],
  ["DMET 501", "Introduction to Media Engineering", 4, 2, 2, 0, 5, ["CSEN 202"], ["DMET"]],
  ["CSEN 501", "Data Base I", 6, 2, 2, 2, 5],
  ["CSEN 503", "Introduction to Communication Networks", 4, 2, 2, 0, 5, ["CSEN 301"]],
  ["CSEN 605", "Digital System Design", 4, 2, 2, 0, 5],
  ["CSEN 502", "Theory of Computation", 6, 4, 2, 0, 5, ["CSEN 202"], ["CS"]],
  ["DMET 502", "Computer Graphics", 6, 2, 2, 2, 5, ["CSEN 202", "CSEN 301"], ["CS", "DMET"]],
  ["CSEN 601", "Computer System Architecture", 6, 2, 2, 2, 6, ["ELCT 201", "CSIS 402"]],
  ["CSEN 602", "Operating Systems", 4, 2, 2, 0, 6, ["CSEN 301"]],
  ["MNGT 601", "Introduction to Management", 2, 2, 0, 0, 6],
  ["DMET 602", "Network and Media Lab", 4, 2, 0, 2, 6, ["CSEN 503"], ["DMET"]],
  ["CSEN 603", "Software Engineering", 4, 2, 0, 2, 6, undefined, ["CS"]],
  ["CSEN 604", "Data Bases II", 4, 2, 0, 2, 6, ["CSEN 501"], ["CS"]],
  ["DMET 601", "Web Technologies and Usability", 4, 2, 0, 2, 6, ["CSEN 202"], ["DMET"]],
  ["DMET 603", "Digital Signal Processing", 4, 2, 2, 0, 6, ["COMM 401"], ["DMET"]],
  ["CSEN 701", "Embedded System Architecture", 5, 3, 2, 0, 7],
  ["CSEN 703", "Analysis and Design of Algorithms", 4, 2, 2, 0, 7, undefined, ["CS"]],
  ["CSEN 702", "Microprocessors", 5, 3, 2, 0, 7, ["CSEN 601"], ["CS"]],
  ["CSEN 704", "Advanced Computer Lab", 4, 0, 0, 4, 7, undefined, ["CS"]],
  ["DMET 702", "Visualization and Animation", 7, 3, 2, 2, 7, ["CSEN 202", "CSEN 301", "DMET 502"], ["DMET"]],
  ["DMET 703", "Video and Audio Technology", 4, 2, 2, 0, 7, ["DMET 603"], ["DMET"]],
  ["DMET 704", "Multimedia & Networking", 4, 2, 2, 0, 7, ["CSEN 503"], ["DMET"]],
  ["DMET 706", "Advanced Media Lab", 4, 0, 0, 4, 7, undefined, ["DMET"]],
  ["DMET 901", "Computer Vision", 4, 2, 2, 0, 9, ["DMET 502"], ["DMET"]],
  ["CSEN 901", "Artificial Intelligence", 4, 2, 2, 0, 9, ["CSEN 301"], ["CS"]],
  ["CSEN 903", "Advanced Computer Lab", 4, 0, 0, 4, 9, undefined, ["CS"]],
  ["DMET 902", "Advanced Video Processing", 4, 2, 2, 0, 9, ["DMET 603", "DMET 703"], ["DMET"]],
  ["DMET 904", "Advanced Media Lab", 4, 0, 0, 4, 9, undefined, ["DMET"]],
  ["HUMA 1001", "Project Management", 4, 2, 2, 0, 10, undefined, ["CS", "DMET"], "HUMA"],
  ["CSEN 1001", "Computer and Network Security", 4, 2, 2, 0, 10, undefined, ["CS"]],
  ["CSEN 1002", "Advanced Computer Lab", 4, 0, 0, 4, 10, undefined, ["CS"]],
  ["CSEN 1003", "Compiler", 4, 2, 2, 0, 10, ["CSEN 502"], ["CS"]],
  ["DMET 1001", "Image Processing", 4, 2, 2, 0, 10, ["DMET 603"], ["DMET"]],
  ["DMET 1002", "Advanced Media Lab", 4, 0, 0, 4, 10, undefined, ["DMET"]],
  ["DMET 1003", "Audio and Acoustics", 4, 2, 2, 0, 10, ["DMET 603", "COMM 401"], ["DMET"]],
  ["AS 102", "English for Academic Purposes", 2, 2, 0, 0, 1, undefined, ["CS", "DMET"], "HUMA"],
  // English courses are taken in order: AS 102, SM 101, CPS 402, then RPW 401.
  ["SM 101", "Scientific Methods", 2, 2, 0, 0, 2, ["AS 102"], ["CS", "DMET"], "HUMA"],
  ["CPS 402", "Communication and Presentation Skills", 2, 2, 0, 0, 3, ["SM 101"], ["CS", "DMET"], "HUMA"],
  ["RPW 401", "Research Paper Writing", 2, 2, 0, 0, 4, ["CPS 402"], ["CS", "DMET"], "HUMA"],
  ["DE 101", "German 1", 4, 4, 0, 0, 1, undefined, ["CS", "DMET"], "HUMA"],
  ["DE 202", "German 2", 4, 4, 0, 0, 2, ["DE 101"], ["CS", "DMET"], "HUMA"],
  ["DE 303", "German 3", 4, 4, 0, 0, 3, ["DE 202"], ["CS", "DMET"], "HUMA"],
  ["DE 404", "German 4", 4, 4, 0, 0, 4, ["DE 303"], ["CS", "DMET"], "HUMA"],
];

const electiveCourses = Array.from({ length: 10 }, (_, index) => ({
  code: `ELEC ${901 + index}`,
  name: `MET/DMET Elective ${index + 1}`,
  creditHours: 4,
  lectureHours: 2,
  tutorialHours: 2,
  labHours: 0,
  courseType: "ELECTIVE",
  faculty: "MET",
  majors: ["CS", "DMET"],
  recommendedSemester: 9,
  majorSemesters: [],
  offeringSeasons: DEFAULT_SEASONS,
  prerequisites: [],
}));

// Courses whose semester differs by major: the sheet lists Computer Graphics
// in semester 5 for DMET but in semester 7 for CSEN.
const MAJOR_SEMESTERS = {
  "DMET 502": [{ major: "CS", semester: 7 }],
};

// Courses offered in more seasons than their semester's own season.
const OFFERING_SEASONS = {
  "CPS 402": ["WINTER", "SPRING"],
};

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
    majorSemesters: MAJOR_SEMESTERS[code] || [],
    offeringSeasons: OFFERING_SEASONS[code] || seasonForSemester(recommendedSemester),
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
      { upsert: true, returnDocument: "after", runValidators: true }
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
