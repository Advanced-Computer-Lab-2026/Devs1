const Joi = require("joi");

const emailSchema = Joi.string()
  .trim()
  .lowercase()
  .email({ tlds: false })
  .custom((value, helpers) => {
    if (!value.endsWith("@student.guc.edu.eg") && !value.endsWith("@guc.edu.eg")) {
      return helpers.error("string.gucEmail");
    }
    return value;
  })
  .messages({
    "string.gucEmail": "Email must end in @guc.edu.eg or @student.guc.edu.eg.",
  });

const passwordSchema = Joi.string().min(8).max(128);

const schemas = {
  login: Joi.object({
    email: emailSchema.required(),
    password: passwordSchema.required(),
  }).required(),
  forgotPassword: Joi.object({ email: emailSchema.required() }).required(),
  resetPassword: Joi.object({
    email: emailSchema.required(),
    otp: Joi.string().pattern(/^\d{6}$/).required().messages({
      "string.pattern.base": "OTP must be exactly 6 digits.",
    }),
    newPassword: passwordSchema.required(),
  }).required(),
};

const validate = (schema) => (req, res, next) => {
  const { error, value } = schema.validate(req.body, {
    abortEarly: false,
    allowUnknown: false,
    convert: true,
  });

  if (error) {
    return res.status(400).json({
      message: "Invalid request.",
      errors: error.details.map(({ message, path }) => ({
        field: path.join("."),
        message,
      })),
    });
  }

  req.body = value;
  next();
};

const validateLogin = validate(schemas.login);
const validateForgotPassword = validate(schemas.forgotPassword);
const validateResetPassword = validate(schemas.resetPassword);

module.exports = {
  emailSchema,
  validateLogin,
  validateForgotPassword,
  validateResetPassword,
};
