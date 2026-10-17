// Academic transcripts used by seedTranscripts.js (requirements 54 and 56).
//
// Every course each student took, semester by semester, with its grades. Edit
// this file by hand, then check it and load it into the database:
//
//   node scripts/seeds/seedTranscripts.js --check   validate only, writes nothing
//   node scripts/seeds/seedTranscripts.js           replace these students' academic records
//
// Semester 1 is taken in firstTerm, which must be a Winter term, and every later
// semester in the next regular term: odd semesters are in Winter and even ones
// in Spring (semester 1 in Winter 2023/2024, semester 2 in Spring 2023/2024).
// The last semester is the current one: its courses are in progress and have
// no grades.
//
// A failed grade stays in the semester it happened; a retake that is passed
// appears in the semester it was passed. The GPA counts only the latest attempt.
//
// Course entries:
//   ["CSEN 102", "B+"]            passed
//   ["MATH 103", "F", "C"]        failed, passed in the first makeup
//   ["MATH 103", "F", "F", "D"]   failed, failed the first makeup, passed the second
//   ["CSEN 403", "FA"]            unattended (no makeup)
//   "CSEN 501"                    in progress (current semester only)
//
// Grades: A+ 0.7, A 1.0, A- 1.3, B+ 1.7, B 2.0, B- 2.3, C+ 2.7, C 3.0, C- 3.3,
// D+ 3.7, D 4.0 (worst pass), F and FA 5.0 (fail).
//
// The seed rejects the whole file if any of these rules is broken:
//   - firstTerm is a Winter term (odd semesters in Winter, even in Spring)
//   - a course is never taken before its semester for the student's major
//   - a course belongs to the student's major
//   - every prerequisite was passed in an earlier semester
//   - only failed courses are retaken, in a later semester of the same season:
//     odd-semester courses only in odd semesters, even ones only in even ones
//     (electives excepted)
//   - a makeup follows a failed exam (F) in the same term; a second makeup is
//     only allowed when 1 or 2 courses are still failed after the first makeup
//   - the last semester is marked current and matches the student's semester
//
// GPA and academic standing are calculated from these grades (weighted by
// credit hours, latest attempt of each course; 3.70 or worse is probation).
// PROBATION, MORE_THAN_TWO_FAILED_COURSES and UNATTENDED_COURSES advising
// reasons are calculated too; advisingReasons only lists the reasons a
// transcript cannot show (TRANSFER_STUDENT, UNDECLARED_MAJOR).

module.exports = [
  // Ahmed Hassan, CS
  {
    studentId: "61-10001",
    firstTerm: { academicYear: "2023/2024", season: "WINTER" },
    advisingReasons: ["TRANSFER_STUDENT"],
    semesters: [
      { semester: 1, courses: [
        ["CSEN 102", "B+"], ["MATH 103", "A+"], ["CHEMP 102", "B-"], ["CHEMT 102", "B"],
        ["PHYS 101", "B"], ["EDPT 201", "A-"], ["AS 102", "B+"], ["DE 101", "C+"],
      ] },
      { semester: 2, courses: [
        ["MATH 203", "B+"], ["PHYS 202", "B+"], ["CSEN 202", "C"], ["ENGD 301", "A"],
        ["ELCT 201", "A"], ["SM 101", "A-"], ["DE 202", "B"],
      ] },
      { semester: 3, courses: [
        ["MATH 301", "A-"], ["PHYSP 301", "B"], ["PHYST 301", "B"], ["ELCT 301", "F", "C+"],
        ["CSEN 301", "A+"], ["DE 303", "B+"], ["CPS 402", "B"],
      ] },
      { semester: 4, courses: [
        ["MATH 401", "F", "F", "D+"], ["CSEN 403", "FA"], ["CSIS 402", "B"], ["CSEN 401", "B+"],
        ["ELCT 401", "A+"], ["COMM 401", "B"], ["RPW 401", "A+"], ["DE 404", "A-"],
      ] },
      { semester: 5, courses: [
        ["MATH 501", "A"], ["CSEN 501", "C"], ["CSEN 503", "B"], ["CSEN 605", "C+"],
        ["CSEN 502", "A-"],
      ] },
      { semester: 6, courses: [
        ["CSEN 403", "A-"], ["CSEN 601", "B+"], ["CSEN 602", "B-"], ["MNGT 601", "B-"],
        ["CSEN 603", "A"], ["CSEN 604", "B+"],
      ] },
      { semester: 7, current: true, courses: [
        "DMET 502", "CSEN 701", "CSEN 703", "CSEN 702", "CSEN 704",
      ] },
    ],
  },
  // Omar Mohamed, DMET
  {
    studentId: "61-10002",
    firstTerm: { academicYear: "2024/2025", season: "WINTER" },
    semesters: [
      { semester: 1, courses: [
        ["CSEN 102", "C-"], ["MATH 103", "F", "F", "D"], ["CHEMP 102", "D+"], ["CHEMT 102", "D+"],
        ["PHYS 101", "D+"], ["EDPT 201", "D"], ["AS 102", "D+"], ["DE 101", "D"],
      ] },
      { semester: 2, courses: [
        ["MATH 203", "D"], ["PHYS 202", "D"], ["CSEN 202", "D+"], ["ENGD 301", "C-"],
        ["ELCT 201", "D"], ["SM 101", "C-"], ["DE 202", "D"],
      ] },
      { semester: 3, courses: [
        ["MATH 301", "D+"], ["PHYSP 301", "D"], ["PHYST 301", "D"], ["ELCT 301", "C-"],
        ["CSEN 301", "D+"], ["DE 303", "D+"], ["CPS 402", "F", "F", "D"],
      ] },
      { semester: 4, courses: [
        ["MATH 401", "F", "F"], ["CSEN 403", "D"], ["CSIS 402", "C-"], ["CSEN 401", "D+"],
        ["ELCT 401", "F"], ["COMM 401", "D+"], ["RPW 401", "D+"],
        ["DE 404", "D"],
      ] },
      { semester: 5, current: true, courses: [
        "MATH 501", "DMET 501", "CSEN 501", "CSEN 503", "CSEN 605", "DMET 502",
      ] },
    ],
  },
  // Youssef Ali, CS
  {
    studentId: "61-10003",
    firstTerm: { academicYear: "2023/2024", season: "WINTER" },
    semesters: [
      { semester: 1, courses: [
        ["CSEN 102", "B-"], ["MATH 103", "A-"], ["CHEMP 102", "B+"], ["CHEMT 102", "B+"],
        ["PHYS 101", "C+"], ["EDPT 201", "B"], ["AS 102", "A-"], ["DE 101", "B"],
      ] },
      { semester: 2, courses: [
        ["MATH 203", "B-"], ["PHYS 202", "B"], ["CSEN 202", "A-"], ["ENGD 301", "B+"],
        ["ELCT 201", "B+"], ["SM 101", "A+"], ["DE 202", "B+"],
      ] },
      { semester: 3, courses: [
        ["MATH 301", "B+"], ["PHYSP 301", "B+"], ["PHYST 301", "A-"], ["ELCT 301", "C+"],
        ["CSEN 301", "F", "B-"], ["DE 303", "A-"], ["CPS 402", "A"],
      ] },
      { semester: 4, courses: [
        ["MATH 401", "C"], ["CSEN 403", "B+"], ["CSIS 402", "C+"], ["CSEN 401", "B-"],
        ["ELCT 401", "A-"], ["COMM 401", "C"], ["RPW 401", "B+"], ["DE 404", "A"],
      ] },
      { semester: 5, courses: [
        ["MATH 501", "B+"], ["CSEN 501", "A-"], ["CSEN 503", "C"], ["CSEN 605", "A"],
        ["CSEN 502", "B"],
      ] },
      { semester: 6, courses: [
        ["CSEN 601", "B"], ["CSEN 602", "A+"], ["MNGT 601", "A+"], ["CSEN 603", "FA"],
        ["CSEN 604", "B-"],
      ] },
      { semester: 7, current: true, courses: [
        "DMET 502", "CSEN 701", "CSEN 703", "CSEN 702", "CSEN 704",
      ] },
    ],
  },
  // Karim Mahmoud, DMET
  {
    studentId: "61-10004",
    firstTerm: { academicYear: "2024/2025", season: "WINTER" },
    advisingReasons: ["TRANSFER_STUDENT"],
    semesters: [
      { semester: 1, courses: [
        ["CSEN 102", "B+"], ["MATH 103", "C"], ["CHEMP 102", "C+"], ["CHEMT 102", "B-"],
        ["PHYS 101", "B+"], ["EDPT 201", "A-"], ["AS 102", "A"], ["DE 101", "B"],
      ] },
      { semester: 2, courses: [
        ["MATH 203", "B+"], ["PHYS 202", "F", "F"], ["CSEN 202", "C+"], ["ENGD 301", "A+"],
        ["ELCT 201", "A+"], ["SM 101", "C"], ["DE 202", "B+"],
      ] },
      { semester: 3, courses: [
        ["MATH 301", "A"], ["PHYSP 301", "B-"], ["ELCT 301", "B+"], ["CSEN 301", "C"],
        ["DE 303", "A-"], ["CPS 402", "B"],
      ] },
      { semester: 4, courses: [
        ["PHYS 202", "B+"], ["MATH 401", "B"], ["CSEN 403", "A"], ["CSIS 402", "B+"],
        ["CSEN 401", "B+"], ["ELCT 401", "C"], ["COMM 401", "B"],
        ["RPW 401", "A+"], ["DE 404", "A+"],
      ] },
      { semester: 5, current: true, courses: [
        "PHYST 301", "MATH 501", "DMET 501", "CSEN 501", "CSEN 503", "CSEN 605", "DMET 502",
      ] },
    ],
  },
  // Mostafa Adel, CS
  {
    studentId: "61-10005",
    firstTerm: { academicYear: "2025/2026", season: "WINTER" },
    semesters: [
      { semester: 1, courses: [
        ["CSEN 102", "D"], ["MATH 103", "F", "F"], ["CHEMP 102", "D"], ["CHEMT 102", "D"],
        ["PHYS 101", "D"], ["EDPT 201", "D+"], ["AS 102", "D"], ["DE 101", "C-"],
      ] },
      { semester: 2, courses: [
        ["PHYS 202", "D+"], ["CSEN 202", "D"], ["ENGD 301", "D"], ["ELCT 201", "D+"],
        ["SM 101", "D"], ["DE 202", "D+"],
      ] },
      { semester: 3, current: true, courses: [
        "MATH 103", "PHYSP 301", "PHYST 301", "ELCT 301", "CSEN 301", "DE 303", "CPS 402",
      ] },
    ],
  },
  // Yassin Ibrahim, DMET
  {
    studentId: "61-10006",
    firstTerm: { academicYear: "2022/2023", season: "WINTER" },
    advisingReasons: ["TRANSFER_STUDENT"],
    semesters: [
      { semester: 1, courses: [
        ["CSEN 102", "B"], ["MATH 103", "A-"], ["CHEMP 102", "B"], ["CHEMT 102", "B+"],
        ["PHYS 101", "B-"], ["EDPT 201", "B+"], ["AS 102", "C"], ["DE 101", "B+"],
      ] },
      { semester: 2, courses: [
        ["MATH 203", "B"], ["PHYS 202", "B"], ["CSEN 202", "A"], ["ENGD 301", "A-"],
        ["ELCT 201", "A-"], ["SM 101", "B-"], ["DE 202", "A-"],
      ] },
      { semester: 3, courses: [
        ["MATH 301", "B+"], ["PHYSP 301", "C+"], ["PHYST 301", "B-"], ["ELCT 301", "B-"],
        ["CSEN 301", "A-"], ["DE 303", "A+"], ["CPS 402", "A"],
      ] },
      { semester: 4, courses: [
        ["MATH 401", "C+"], ["CSEN 403", "B+"], ["CSIS 402", "B-"], ["CSEN 401", "B"],
        ["ELCT 401", "A-"], ["COMM 401", "C+"], ["RPW 401", "B+"],
        ["DE 404", "C+"],
      ] },
      { semester: 5, courses: [
        ["MATH 501", "A-"], ["DMET 501", "A+"], ["CSEN 501", "A"], ["CSEN 503", "C+"],
        ["CSEN 605", "A+"], ["DMET 502", "B+"],
      ] },
      { semester: 6, courses: [
        ["CSEN 601", "B"], ["CSEN 602", "C"], ["MNGT 601", "C"], ["DMET 602", "C+"],
        ["DMET 601", "B+"], ["DMET 603", "F", "F"],
      ] },
      { semester: 7, courses: [
        ["CSEN 701", "A+"], ["DMET 702", "A-"], ["DMET 704", "A+"], ["DMET 706", "B-"],
      ] },
      { semester: 8, courses: [
        ["DMET 603", "B-"],
      ] },
      { semester: 9, current: true, courses: [
        "DMET 703", "DMET 901", "DMET 904",
      ] },
    ],
  },
  // Adam Khaled, CS
  {
    studentId: "61-10007",
    firstTerm: { academicYear: "2024/2025", season: "WINTER" },
    semesters: [
      { semester: 1, courses: [
        ["CSEN 102", "C"], ["MATH 103", "C+"], ["CHEMP 102", "C"], ["CHEMT 102", "C+"],
        ["PHYS 101", "B+"], ["EDPT 201", "A"], ["AS 102", "C+"], ["DE 101", "A-"],
      ] },
      { semester: 2, courses: [
        ["MATH 203", "A-"], ["PHYS 202", "A-"], ["CSEN 202", "B+"], ["ENGD 301", "C"],
        ["ELCT 201", "C"], ["SM 101", "B"], ["DE 202", "A"],
      ] },
      { semester: 3, courses: [
        ["MATH 301", "A+"], ["PHYSP 301", "A-"], ["PHYST 301", "A"], ["ELCT 301", "B+"],
        ["CSEN 301", "B+"], ["DE 303", "C"], ["CPS 402", "B"],
      ] },
      { semester: 4, courses: [
        ["MATH 401", "B+"], ["CSEN 403", "B"], ["CSIS 402", "B+"], ["CSEN 401", "FA"],
        ["ELCT 401", "C+"], ["COMM 401", "B+"], ["RPW 401", "B+"],
        ["DE 404", "B-"],
      ] },
      { semester: 5, current: true, courses: [
        "MATH 501", "CSEN 501", "CSEN 503", "CSEN 605", "CSEN 502",
      ] },
    ],
  },
  // Mahmoud Tarek, DMET
  {
    studentId: "61-10008",
    firstTerm: { academicYear: "2023/2024", season: "WINTER" },
    semesters: [
      { semester: 1, courses: [
        ["CSEN 102", "D+"], ["MATH 103", "D"], ["CHEMP 102", "D+"], ["CHEMT 102", "D+"],
        ["PHYS 101", "D+"], ["EDPT 201", "D"], ["AS 102", "D+"], ["DE 101", "D"],
      ] },
      { semester: 2, courses: [
        ["MATH 203", "D"], ["PHYS 202", "D"], ["CSEN 202", "D"], ["ENGD 301", "C-"],
        ["ELCT 201", "D"], ["SM 101", "C-"], ["DE 202", "D"],
      ] },
      { semester: 3, courses: [
        ["MATH 301", "D"], ["PHYSP 301", "D+"], ["PHYST 301", "D+"], ["ELCT 301", "C-"],
        ["CSEN 301", "F", "F"], ["DE 303", "D+"], ["CPS 402", "D+"],
      ] },
      { semester: 4, courses: [
        ["MATH 401", "D"], ["CSEN 403", "C-"], ["CSIS 402", "C-"], ["ELCT 401", "D+"],
        ["COMM 401", "D+"], ["RPW 401", "D"], ["DE 404", "FA"],
      ] },
      { semester: 5, courses: [
        ["CSEN 301", "D"], ["MATH 501", "C-"], ["DMET 501", "C-"], ["CSEN 501", "D"],
        ["CSEN 605", "D"],
      ] },
      { semester: 6, courses: [
        ["CSEN 401", "D"], ["DE 404", "D+"], ["CSEN 601", "C-"], ["CSEN 602", "D+"],
        ["MNGT 601", "D"], ["DMET 601", "D+"], ["DMET 603", "D"],
      ] },
      { semester: 7, current: true, courses: [
        "CSEN 503", "DMET 502", "CSEN 701", "DMET 703", "DMET 706",
      ] },
    ],
  },
  // Ziad Mostafa, CS
  {
    studentId: "61-10009",
    firstTerm: { academicYear: "2022/2023", season: "WINTER" },
    advisingReasons: ["TRANSFER_STUDENT"],
    semesters: [
      { semester: 1, courses: [
        ["CSEN 102", "A-"], ["MATH 103", "B-"], ["CHEMP 102", "B"], ["CHEMT 102", "B"],
        ["PHYS 101", "B"], ["EDPT 201", "B+"], ["AS 102", "B"], ["DE 101", "A"],
      ] },
      { semester: 2, courses: [
        ["MATH 203", "A-"], ["PHYS 202", "B+"], ["CSEN 202", "B"], ["ENGD 301", "A-"],
        ["ELCT 201", "A-"], ["SM 101", "B+"], ["DE 202", "C"],
      ] },
      { semester: 3, courses: [
        ["MATH 301", "C"], ["PHYSP 301", "C"], ["PHYST 301", "C+"], ["ELCT 301", "B"],
        ["CSEN 301", "B-"], ["DE 303", "B-"], ["CPS 402", "A"],
      ] },
      { semester: 4, courses: [
        ["MATH 401", "B+"], ["CSEN 403", "C"], ["CSIS 402", "B"], ["CSEN 401", "A-"],
        ["ELCT 401", "A"], ["COMM 401", "B-"], ["RPW 401", "C+"], ["DE 404", "B"],
      ] },
      { semester: 5, courses: [
        ["MATH 501", "C+"], ["CSEN 501", "B"], ["CSEN 503", "B+"], ["CSEN 605", "B"],
        ["CSEN 502", "A+"],
      ] },
      { semester: 6, courses: [
        ["CSEN 601", "A"], ["CSEN 602", "B+"], ["MNGT 601", "C+"], ["CSEN 603", "C+"],
        ["CSEN 604", "A-"],
      ] },
      { semester: 7, courses: [
        ["DMET 502", "A-"], ["CSEN 701", "B"], ["CSEN 703", "A-"], ["CSEN 702", "F", "C"],
        ["CSEN 704", "B"],
      ] },
      { semester: 8, courses: [] },
      { semester: 9, current: true, courses: [
        "CSEN 901", "CSEN 903", "ELEC 901",
      ] },
    ],
  },
  // Hassan Samir, DMET
  {
    studentId: "61-10010",
    firstTerm: { academicYear: "2024/2025", season: "WINTER" },
    semesters: [
      { semester: 1, courses: [
        ["CSEN 102", "D"], ["MATH 103", "D+"], ["CHEMP 102", "D"], ["CHEMT 102", "D"],
        ["PHYS 101", "D"], ["EDPT 201", "D"], ["AS 102", "D"], ["DE 101", "C-"],
      ] },
      { semester: 2, courses: [
        ["MATH 203", "F", "F"], ["PHYS 202", "D+"], ["CSEN 202", "C-"], ["ENGD 301", "D"],
        ["ELCT 201", "D"], ["SM 101", "D"], ["DE 202", "D+"],
      ] },
      { semester: 3, courses: [
        ["PHYSP 301", "D+"], ["PHYST 301", "D+"], ["ELCT 301", "D"], ["CSEN 301", "C-"],
        ["DE 303", "D"], ["CPS 402", "D"],
      ] },
      { semester: 4, courses: [
        ["MATH 203", "D+"], ["CSEN 403", "D"], ["CSIS 402", "D"], ["CSEN 401", "D+"],
        ["ELCT 401", "C-"], ["COMM 401", "C-"], ["RPW 401", "D"], ["DE 404", "C-"],
      ] },
      { semester: 5, current: true, courses: [
        "MATH 301", "MATH 501", "DMET 501", "CSEN 501", "CSEN 503", "CSEN 605", "DMET 502",
      ] },
    ],
  },
  // extratestuser, CS
  {
    studentId: "61-11111",
    firstTerm: { academicYear: "2025/2026", season: "WINTER" },
    advisingReasons: ["UNDECLARED_MAJOR"],
    semesters: [
      { semester: 1, courses: [
        ["CSEN 102", "A-"], ["MATH 103", "C+"], ["CHEMP 102", "A-"], ["CHEMT 102", "A-"],
        ["PHYS 101", "B+"], ["EDPT 201", "A"], ["AS 102", "A-"], ["DE 101", "B+"],
      ] },
      { semester: 2, courses: [
        ["MATH 203", "A-"], ["PHYS 202", "A-"], ["CSEN 202", "B-"], ["ENGD 301", "C"],
        ["ELCT 201", "C"], ["SM 101", "B-"], ["DE 202", "A-"],
      ] },
      { semester: 3, current: true, courses: [
        "MATH 301", "PHYSP 301", "PHYST 301", "ELCT 301", "CSEN 301", "DE 303", "CPS 402",
      ] },
    ],
  },
];
