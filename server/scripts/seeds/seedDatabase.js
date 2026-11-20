require("dotenv").config();

const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

const User = require("../../src/models/User");
const Student = require("../../src/models/Student");
const Advisor = require("../../src/models/Advisor");

const users = [
  // 11 Advising Students
  {
    username: "student10001",
    fullName: "Ahmed Hassan",
    email: "ahmed.hassan@student.guc.edu.eg",
    role: "STUDENT",
    accountStatus: "ACTIVE",
    student: {
      studentId: "61-10001",
      studentType: "ADVISING",
      faculty: "MET",
      major: "CS",
      gpa: 2.8,
      currentSemester: 7,
      academicStanding: "GOOD_ACADEMIC_STANDING",
      enrollmentStatus: "ACTIVE",
    },
  },
  {
    username: "student10002",
    fullName: "Omar Mohamed",
    email: "omar.mohamed@student.guc.edu.eg",
    role: "STUDENT",
    accountStatus: "ACTIVE",
    student: {
      studentId: "61-10002",
      studentType: "ADVISING",
      faculty: "MET",
      major: "DMET",
      gpa: 1.9,
      currentSemester: 5,
      academicStanding: "PROBATION",
      enrollmentStatus: "ACTIVE",
    },
  },
  {
    username: "student10003",
    fullName: "Youssef Ali",
    email: "youssef.ali@student.guc.edu.eg",
    role: "STUDENT",
    accountStatus: "ACTIVE",
    student: {
      studentId: "61-10003",
      studentType: "ADVISING",
      faculty: "MET",
      major: "CS",
      gpa: 3.2,
      currentSemester: 7,
      academicStanding: "GOOD_ACADEMIC_STANDING",
      enrollmentStatus: "ACTIVE",
    },
  },
  {
    username: "student10004",
    fullName: "Karim Mahmoud",
    email: "karim.mahmoud@student.guc.edu.eg",
    role: "STUDENT",
    accountStatus: "ACTIVE",
    student: {
      studentId: "61-10004",
      studentType: "ADVISING",
      faculty: "MET",
      major: "DMET",
      gpa: 2.1,
      currentSemester: 5,
      academicStanding: "GOOD_ACADEMIC_STANDING",
      enrollmentStatus: "ACTIVE",
    },
  },
  {
    username: "student10005",
    fullName: "Mostafa Adel",
    email: "mostafa.adel@student.guc.edu.eg",
    role: "STUDENT",
    accountStatus: "ACTIVE",
    student: {
      studentId: "61-10005",
      studentType: "ADVISING",
      faculty: "MET",
      major: "CS",
      gpa: 1.7,
      currentSemester: 3,
      academicStanding: "PROBATION",
      enrollmentStatus: "ACTIVE",
    },
  },
  {
    username: "student10006",
    fullName: "Yassin Ibrahim",
    email: "yassin.ibrahim@student.guc.edu.eg",
    role: "STUDENT",
    accountStatus: "ACTIVE",
    student: {
      studentId: "61-10006",
      studentType: "ADVISING",
      faculty: "MET",
      major: "DMET",
      gpa: 3.5,
      currentSemester: 9,
      academicStanding: "GOOD_ACADEMIC_STANDING",
      enrollmentStatus: "ACTIVE",
    },
  },
  {
    username: "student10007",
    fullName: "Adam Khaled",
    email: "adam.khaled@student.guc.edu.eg",
    role: "STUDENT",
    accountStatus: "ACTIVE",
    student: {
      studentId: "61-10007",
      studentType: "ADVISING",
      faculty: "MET",
      major: "CS",
      gpa: 2.4,
      currentSemester: 5,
      academicStanding: "GOOD_ACADEMIC_STANDING",
      enrollmentStatus: "ACTIVE",
    },
  },
  {
    username: "student10008",
    fullName: "Mahmoud Tarek",
    email: "mahmoud.tarek@student.guc.edu.eg",
    role: "STUDENT",
    accountStatus: "ACTIVE",
    student: {
      studentId: "61-10008",
      studentType: "ADVISING",
      faculty: "MET",
      major: "DMET",
      gpa: 1.6,
      currentSemester: 7,
      academicStanding: "PROBATION",
      enrollmentStatus: "ACTIVE",
    },
  },
  {
    username: "student10009",
    fullName: "Ziad Mostafa",
    email: "mostafa@student.guc.edu.eg",
    role: "STUDENT",
    accountStatus: "ACTIVE",
    student: {
      studentId: "61-10009",
      studentType: "ADVISING",
      faculty: "MET",
      major: "CS",
      gpa: 3.7,
      currentSemester: 9,
      academicStanding: "GOOD_ACADEMIC_STANDING",
      enrollmentStatus: "ACTIVE",
    },
  },
  {
    username: "student10010",
    fullName: "Hassan Samir",
    email: "hassan.samir@student.guc.edu.eg",
    role: "STUDENT",
    accountStatus: "ACTIVE",
    student: {
      studentId: "61-10010",
      studentType: "ADVISING",
      faculty: "MET",
      major: "DMET",
      gpa: 2.0,
      currentSemester: 5,
      academicStanding: "PROBATION",
      enrollmentStatus: "ACTIVE",
    },
  },

  // 6 Advisors
  {
    username: "advisor10001",
    fullName: "Dr. Ahmed Advisor",
    email: "ahmed.advisor@guc.edu.eg",
    role: "ADVISOR",
    accountStatus: "ACTIVE",
    advisor: true,
  },
  {
    username: "advisor10002",
    fullName: "Dr. Sara Advisor",
    email: "sara.advisor@guc.edu.eg",
    role: "ADVISOR",
    accountStatus: "ACTIVE",
    advisor: true,
  },
  {
    username: "advisor10003",
    fullName: "Dr. Mohamed Advisor",
    email: "mohamed.advisor@guc.edu.eg",
    role: "ADVISOR",
    accountStatus: "ACTIVE",
    advisor: true,
  },
  {
    username: "advisor10004",
    fullName: "Dr. Nour Advisor",
    email: "nour.advisor@guc.edu.eg",
    role: "ADVISOR",
    accountStatus: "ACTIVE",
    advisor: true,
  },
  {
    username: "advisor10005",
    fullName: "Dr. Khaled Advisor",
    email: "khaled.advisor@guc.edu.eg",
    role: "ADVISOR",
    accountStatus: "ACTIVE",
    advisor: true,
  },
  {
    username: "noha.hamid",
    fullName: "Noha Hamid",
    email: "noha.hamid@guc.edu.eg",
    role: "ADVISOR",
    accountStatus: "ACTIVE",
    advisor: true,
  },

  // Coordinator
  {
    username: "coordinator10001",
    fullName: "System Coordinator",
    email: "coordinator@guc.edu.eg",
    role: "COORDINATOR",
    accountStatus: "ACTIVE",
  },

  // Administrator
  {
    username: "administrator10001",
    fullName: "System Administrator",
    email: "administrator@guc.edu.eg",
    role: "ADMINISTRATOR",
    accountStatus: "ACTIVE",
  },
  {
  username: "inactive10001",
  fullName: "Inactive Test User",
  email: "inactive10001@student.guc.edu.eg",
  role: "STUDENT",
  accountStatus: "INACTIVE",
  student: {
    studentId: "61-10011",
    studentType: "ADVISING",
    faculty: "MET",
    major: "CS",
    gpa: 2.3,
    currentSemester: 3,
    academicStanding: "GOOD_ACADEMIC_STANDING",
    enrollmentStatus: "INACTIVE",
  },
},
 {
  username: "student10012",
  fullName: "extratestuser",
  email: "testuser@student.guc.edu.eg",
  role: "STUDENT",
  accountStatus: "ACTIVE",
  student: {
    studentId: "61-11111",
    studentType: "ADVISING",
    faculty: "MET",
    major: "CS",
    gpa: 2.3,
    currentSemester: 3,
    academicStanding: "GOOD_ACADEMIC_STANDING",
    enrollmentStatus: "ACTIVE",
  },
},
];

const seedDatabase = async () => {
  try {
    await mongoose.connect(process.env.MONGODB_URI);

    console.log("Connected to MongoDB.");

    const passwordHash = await bcrypt.hash("Test1234!", 10);

    for (const data of users) {
      const user = await User.findOneAndUpdate(
        { email: data.email },
        {
          $set: {
            username: data.username,
            fullName: data.fullName,
            role: data.role,
            accountStatus: data.accountStatus,
          },
          $setOnInsert: { passwordHash },
        },
        { returnDocument: "after", upsert: true, runValidators: true }
      );

      if (data.student) {
        await Student.findOneAndUpdate(
          { user: user._id },
          { $set: data.student },
          { upsert: true, returnDocument: "after", runValidators: true }
        );
      }

      if (data.advisor) {
        await Advisor.findOneAndUpdate(
          { user: user._id },
          { $set: { advisingSystemStatus: "ACTIVE" } },
          { upsert: true, returnDocument: "after", runValidators: true }
        );
      }

      console.log(`Ensured: ${data.email}`);
    }

    const counts = await User.aggregate([
      { $match: { email: { $in: users.map(({ email }) => email) } } },
      { $group: { _id: "$role", count: { $sum: 1 } } },
    ]);
    console.log("Seeded role counts:", counts);

    console.log("\nDatabase seeding completed.");
    console.log("Test password for newly created accounts: Test1234!");
  } catch (error) {
    console.error("Seeding failed:", error.message);
  } finally {
    await mongoose.connection.close();
  }
};

seedDatabase();
