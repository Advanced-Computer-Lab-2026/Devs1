const {
  GRADE_POINTS,
  isPassingGrade,
  calculateGpa,
  standingForGpa,
} = require("./gpaService");
const { semesterForMajor } = require("./curriculumService");

// Checks the hand-written transcripts in server/data/transcripts.js against the
// academic rules and turns them into academic records. Nothing is written here;
// seedTranscripts.js only saves the result when there are no errors at all.

const DERIVED_REASONS = ["PROBATION", "MORE_THAN_TWO_FAILED_COURSES", "UNATTENDED_COURSES"];

// Semester 1 starts in `firstTerm` (a Winter term); each later semester is the
// next regular term, so odd semesters fall in Winter and even ones in Spring.
// Summer terms are not part of the plan.
const termForSemester = (firstTerm, semester) => {
  let { academicYear, season } = firstTerm;
  for (let step = 1; step < semester; step += 1) {
    if (season === "WINTER") {
      season = "SPRING";
    } else {
      const startYear = Number(academicYear.split("/")[1]);
      academicYear = `${startYear}/${startYear + 1}`;
      season = "WINTER";
    }
  }
  return { academicYear, season };
};

// ["CSEN 102", "B+"]            regular attempt
// ["MATH 103", "F", "C"]        failed, passed in the first makeup
// ["MATH 103", "F", "F", "D"]   failed both, passed in the second makeup
// ["CSEN 403", "FA"]            unattended
// "CSEN 501"                    in progress (current semester only)
const parseEntry = (entry) => {
  if (typeof entry === "string") return { code: entry, grades: [] };
  if (Array.isArray(entry) && typeof entry[0] === "string") {
    return { code: entry[0], grades: entry.slice(1) };
  }
  return null;
};

const validateTranscripts = (transcripts, { studentsById, coursesByCode }) => {
  const errors = [];
  const warnings = [];
  const plans = [];

  if (!Array.isArray(transcripts)) {
    return { errors: ["The transcripts file must export an array."], warnings, plans };
  }

  const seenStudents = new Set();

  for (const transcript of transcripts) {
    const studentId = transcript?.studentId;
    const fail = (message) => errors.push(`${studentId}: ${message}`);

    if (seenStudents.has(studentId)) {
      fail("appears more than once in the file.");
      continue;
    }
    seenStudents.add(studentId);

    const student = studentsById.get(studentId);
    if (!student) {
      fail("no student with this ID exists. Run seedDatabase.js first.");
      continue;
    }

    const { firstTerm, semesters = [], advisingReasons: extraReasons = [] } = transcript;
    if (!firstTerm || !/^\d{4}\/\d{4}$/.test(firstTerm.academicYear || "")) {
      fail('needs firstTerm like { academicYear: "2023/2024", season: "WINTER" }.');
      continue;
    }
    if (firstTerm.season !== "WINTER") {
      fail("firstTerm must be a WINTER term: odd semesters are taken in Winter and even semesters in Spring.");
      continue;
    }

    const errorCountBefore = errors.length;

    semesters.forEach((semester, index) => {
      if (semester.semester !== index + 1) {
        fail(`semesters must be numbered 1, 2, 3... in order; found ${semester.semester} at position ${index + 1}.`);
      }
      if (semester.current && index !== semesters.length - 1) {
        fail(`only the last semester can be marked current (semester ${semester.semester}).`);
      }
    });

    const last = semesters[semesters.length - 1];
    if (!last || !last.current) {
      fail("the last semester must be marked current: true.");
    } else if (last.semester !== student.currentSemester) {
      fail(`the last semester is ${last.semester} but the student is in semester ${student.currentSemester}.`);
    }

    if (errors.length > errorCountBefore) continue;

    // Latest result of every course attempted so far.
    const passedIn = new Map();
    const lastFailure = new Map();
    const records = [];
    const attempts = [];
    let latestCompletedFailures = 0;

    for (const semester of semesters) {
      const term = termForSemester(firstTerm, semester.semester);
      const where = `semester ${semester.semester}`;
      const takenThisSemester = new Set();
      let failedAfterFirstMakeup = 0;
      let hasSecondMakeup = false;
      let failuresThisSemester = 0;

      for (const rawEntry of semester.courses || []) {
        const entry = parseEntry(rawEntry);
        if (!entry) {
          fail(`${where}: could not read entry ${JSON.stringify(rawEntry)}.`);
          continue;
        }

        const { code, grades } = entry;
        const at = `${where}, ${code}`;
        const course = coursesByCode.get(code);

        if (!course) {
          fail(`${at}: no course with this code exists.`);
          continue;
        }
        if (takenThisSemester.has(code)) {
          fail(`${at}: listed twice in the same semester.`);
          continue;
        }
        takenThisSemester.add(code);

        if (!course.majors.includes(student.major)) {
          fail(`${at}: not part of the ${student.major} curriculum.`);
        }
        const courseSemester = semesterForMajor(course, student.major);
        if (courseSemester && courseSemester > semester.semester) {
          fail(`${at}: belongs to semester ${courseSemester} for ${student.major}, so it cannot be taken in semester ${semester.semester}.`);
        }
        // Odd-semester courses run in Winter and even-semester ones in Spring, so
        // a course (or its retake) can only be taken in a semester of the same
        // parity. Electives are a pool offered in both seasons.
        if (
          courseSemester &&
          course.courseType !== "ELECTIVE" &&
          courseSemester % 2 !== semester.semester % 2
        ) {
          const season = courseSemester % 2 === 1 ? "Winter (odd-semester)" : "Spring (even-semester)";
          fail(`${at}: is a ${season} course, so it cannot be taken or retaken in semester ${semester.semester}.`);
        }
        if (passedIn.has(code)) {
          fail(`${at}: already passed in semester ${passedIn.get(code)}; only failed courses can be retaken.`);
        }

        // A prerequisite counts only when it was passed in an earlier semester.
        for (const prerequisite of course.prerequisiteCodes) {
          const passedSemester = passedIn.get(prerequisite);
          if (!passedSemester || passedSemester >= semester.semester) {
            fail(`${at}: prerequisite ${prerequisite} was not passed before this semester.`);
          }
        }

        const base = {
          courseCode: code,
          course: course._id,
          term,
          creditHours: course.creditHours,
        };

        if (semester.current) {
          if (grades.length > 0) fail(`${at}: current courses have no grades yet.`);
          records.push({ ...base, status: "CURRENT", attemptType: "REGULAR" });
          continue;
        }

        if (grades.length === 0) {
          fail(`${at}: a completed semester needs a grade.`);
          continue;
        }
        if (grades.length > 3) {
          fail(`${at}: at most a regular grade and two makeup grades are allowed.`);
          continue;
        }
        const unknown = grades.find((grade) => !(grade in GRADE_POINTS));
        if (unknown) {
          fail(`${at}: "${unknown}" is not a valid grade (use ${Object.keys(GRADE_POINTS).join(", ")}).`);
          continue;
        }

        const [regular, firstMakeup, secondMakeup] = grades;
        if (firstMakeup !== undefined && regular !== "F") {
          fail(`${at}: a first makeup is only possible after failing the exam (F).`);
        }
        if (secondMakeup !== undefined && firstMakeup !== "F") {
          fail(`${at}: a second makeup is only possible after failing the first makeup.`);
        }
        if (firstMakeup === "FA" || secondMakeup === "FA") {
          fail(`${at}: a makeup result cannot be FA.`);
        }

        const attemptTypes = ["REGULAR", "FIRST_MAKEUP", "SECOND_MAKEUP"];
        grades.forEach((grade, attemptIndex) => {
          const status = isPassingGrade(grade)
            ? "COMPLETED"
            : grade === "FA"
              ? "UNATTENDED"
              : "FAILED";
          records.push({
            ...base,
            status,
            grade,
            attemptType: attemptTypes[attemptIndex],
          });
          attempts.push({
            courseKey: code,
            grade,
            creditHours: course.creditHours,
            ...term,
            attemptType: attemptTypes[attemptIndex],
          });
        });

        if (regular === "F" && (firstMakeup === undefined || firstMakeup === "F")) {
          failedAfterFirstMakeup += 1;
        }
        if (secondMakeup !== undefined) hasSecondMakeup = true;

        const finalGrade = grades[grades.length - 1];
        if (isPassingGrade(finalGrade)) {
          passedIn.set(code, semester.semester);
          lastFailure.delete(code);
        } else {
          lastFailure.set(code, finalGrade);
          failuresThisSemester += 1;
        }
      }

      // Requirement 64: a second makeup exists only for one or two failed courses.
      if (hasSecondMakeup && (failedAfterFirstMakeup < 1 || failedAfterFirstMakeup > 2)) {
        fail(`${where}: second makeups are only allowed when 1 or 2 courses are failed after the first makeup (found ${failedAfterFirstMakeup}).`);
      }

      if (!semester.current) latestCompletedFailures = failuresThisSemester;
    }

    const gpa = calculateGpa(attempts);
    const academicStanding = standingForGpa(gpa);

    const unknownReasons = extraReasons.filter(
      (reason) => !["UNDECLARED_MAJOR", "TRANSFER_STUDENT"].includes(reason)
    );
    if (unknownReasons.length > 0) {
      fail(`advisingReasons may only list UNDECLARED_MAJOR or TRANSFER_STUDENT; the others are calculated (found ${unknownReasons.join(", ")}).`);
    }

    // The other advising reasons follow from the transcript itself.
    const advisingReasons = [];
    if (academicStanding === "PROBATION") advisingReasons.push("PROBATION");
    if (latestCompletedFailures > 2) advisingReasons.push("MORE_THAN_TWO_FAILED_COURSES");
    if ([...lastFailure.values()].includes("FA")) advisingReasons.push("UNATTENDED_COURSES");
    advisingReasons.push(...extraReasons.filter((reason) => !DERIVED_REASONS.includes(reason)));

    if (student.studentType === "ADVISING" && advisingReasons.length === 0) {
      warnings.push(`${studentId}: advising student has no advising reason; add one to advisingReasons in the file.`);
    }

    plans.push({ studentId, student, records, gpa, academicStanding, advisingReasons });
  }

  return { errors, warnings, plans };
};

module.exports = {
  validateTranscripts,
  termForSemester,
};
