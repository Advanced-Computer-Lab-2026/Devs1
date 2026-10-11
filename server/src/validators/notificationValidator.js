const Joi = require("joi");
const { objectId, runValidation } = require("./commonValidator");

module.exports = {
  validateNotificationParams: runValidation(
    Joi.object({ notificationId: objectId.required() }).required(),
    "params",
    "Invalid notification identifier."
  ),
};
