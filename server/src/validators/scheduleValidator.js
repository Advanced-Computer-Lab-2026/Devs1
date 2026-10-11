const Joi = require("joi");
const { objectId, studentId, runValidation } = require("./commonValidator");

const studentParamsSchema = Joi.object({ studentId: studentId.required() }).required();
const courseParamsSchema = Joi.object({ courseId: objectId.required() }).required();
const studentCourseParamsSchema = Joi.object({
  studentId: studentId.required(),
  courseId: objectId.required(),
}).required();

module.exports = {
  validateScheduleStudentParams: runValidation(
    studentParamsSchema,
    "params",
    "Invalid student identifier."
  ),
  validateScheduleCourseParams: runValidation(
    courseParamsSchema,
    "params",
    "Invalid course identifier."
  ),
  validateScheduleStudentCourseParams: runValidation(
    studentCourseParamsSchema,
    "params",
    "Invalid schedule or course identifier."
  ),
};
