const studentEventService = require("../services/studentEventService");

const respondError = (res, error) =>
  res.status(error.statusCode || 500).json({
    message: error.statusCode ? error.message : "Unable to complete the event request.",
  });

const listEvents = async (req, res) => {
  try {
    res.json(await studentEventService.listMyEvents(req.user, req.validated?.query || {}));
  } catch (error) {
    respondError(res, error);
  }
};

const createEvent = async (req, res) => {
  try {
    res.status(201).json(await studentEventService.createMyEvent(req.user, req.validated.body));
  } catch (error) {
    respondError(res, error);
  }
};

const updateEvent = async (req, res) => {
  try {
    res.json(
      await studentEventService.updateMyEvent(
        req.user,
        req.validated.params.eventId,
        req.validated.body
      )
    );
  } catch (error) {
    respondError(res, error);
  }
};

const deleteEvent = async (req, res) => {
  try {
    res.json(await studentEventService.deleteMyEvent(req.user, req.validated.params.eventId));
  } catch (error) {
    respondError(res, error);
  }
};

const syncEvent = async (req, res) => {
  try {
    res.json(await studentEventService.syncMyEvent(req.user, req.validated.params.eventId));
  } catch (error) {
    respondError(res, error);
  }
};

module.exports = {
  listEvents,
  createEvent,
  updateEvent,
  deleteEvent,
  syncEvent,
};
