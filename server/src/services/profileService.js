const User = require("../models/User");
const Student = require("../models/Student");
const AdvisorAssignment = require("../models/AdvisorAssignment");
const Schedule = require("../models/Schedule");
const { getCurrentActiveAcademicTerm } = require("./academicTermService");
const { loadBachelorEligibility } = require("./bachelorProjectService");

const getMyProfile = async (userId) => {
 
  const user = await User.findById(userId).select(
    "fullName email role"
  );

  if (!user) {
    const error = new Error("User account not found.");
    error.statusCode = 404;
    throw error;
  }

  const profile = {
    fullName: user.fullName,
    email: user.email,
    role: user.role,
    student: null,
  };
  
  if (user.role !== "STUDENT") {
    return profile;
  }
  const student = await Student.findOne({
    user: user._id,
  });

  if (!student) {
    const error = new Error(
      "No student profile is linked to this account."
    );
    error.statusCode = 404;
    throw error;
  }


  const advisorAssignment = await AdvisorAssignment.findOne({
    student: student._id,
    status: "ACTIVE",
  }).populate({
    path: "advisor",
    populate: {
      path: "user",
      select: "fullName email",
    },
  });

  let advisor = null;

  if (advisorAssignment?.advisor?.user) {
    advisor = {
      fullName: advisorAssignment.advisor.user.fullName,
      email: advisorAssignment.advisor.user.email,
    };
  }

 
  const currentTerm = await getCurrentActiveAcademicTerm();

  let scheduleStatus = "NO_CURRENT_TERM";

  if (currentTerm) {
    const schedule = await Schedule.findOne({
      student: student._id,
      academicTerm: currentTerm._id,
    });

    scheduleStatus = schedule?.status || "NOT_STARTED";
  }

  profile.student = {
    studentId: student.studentId,
    studentType: student.studentType,
    major: student.major,
    currentSemester: student.currentSemester,
    academicStanding: student.academicStanding,
    advisor,
    scheduleStatus,
    bachelorProject: await loadBachelorEligibility({ student }),
  };

  return profile;
};

module.exports = {
  getMyProfile,
};
