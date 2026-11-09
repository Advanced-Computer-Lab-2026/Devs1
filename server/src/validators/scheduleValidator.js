const Joi = require("joi");
const { objectId, studentId, runValidation } = require("./commonValidator");

const studentParamsSchema = Joi.object({ studentId: studentId.required() }).required();
const courseParamsSchema = Joi.object({ courseId: objectId.required() }).required();
const studentCourseParamsSchema = Joi.object({
  studentId: studentId.required(),
  courseId: objectId.required(),
}).required();
const swapRequestBodySchema = Joi.object({
  desiredGroupNumbers: Joi.array()
    .items(Joi.number().integer().min(1).max(999).required())
    .min(1)
    .unique(),
  desiredTemplateIds: Joi.array()
    .items(objectId.required())
    .min(1)
    .unique(),
}).xor("desiredGroupNumbers", "desiredTemplateIds").required();
const swapRequestParamsSchema = Joi.object({
  requestId: objectId.required(),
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
  validateSwapRequestBody: runValidation(
    swapRequestBodySchema,
    "body",
    "Select one or more valid destination group numbers."
  ),
  validateSwapRequestParams: runValidation(
    swapRequestParamsSchema,
    "params",
    "Invalid whole-schedule swap request identifier."
  ),
};
