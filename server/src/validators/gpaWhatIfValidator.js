const Joi = require("joi");
const { GRADE_POINTS } = require("../services/gpaService");
const { objectId, runValidation } = require("./commonValidator");

// Extra feature: GPA what-if simulator. Each planned course appears once with a
// grade on the GUC scale; nothing else is accepted in the body.
const gpaWhatIfBody = Joi.object({
  hypotheticals: Joi.array()
    .items(
      Joi.object({
        courseId: objectId.required(),
        grade: Joi.string()
          .valid(...Object.keys(GRADE_POINTS))
          .required()
          .messages({ "any.only": "Grade must be one of the GUC grades, for example A, B+ or F." }),
      }).required()
    )
    .max(30)
    .unique("courseId")
    .default([]),
}).required();

module.exports = {
  validateGpaWhatIfBody: runValidation(gpaWhatIfBody, "body"),
};
