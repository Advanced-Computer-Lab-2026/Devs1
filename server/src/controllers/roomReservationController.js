const service = require("../services/roomReservationService");

const handle = (action, successStatus = 200) => async (req, res) => {
  try {
    const result = await action(req);
    res.status(successStatus).json(result);
  } catch (error) {
    if (!error.statusCode) console.error("Room reservation operation failed:", error);
    const body = {
      message: error.statusCode ? error.message : "Unable to process room reservation request. Please try again.",
    };
    if (error.conflicts) body.conflicts = error.conflicts;
    res.status(error.statusCode || 500).json(body);
  }
};

module.exports = {
  create: handle((req) => service.createReservation(req.validated.body, req.user), 201),
  listMine: handle((req) => service.listMyReservations(req.validated.query, req.user)),
  listAll: handle((req) => service.listAllReservations(req.validated.query)),
  approve: handle((req) => service.approveReservation(req.params.id, req.validated.body, req.user)),
  reject: handle((req) => service.rejectReservation(req.params.id, req.validated.body, req.user)),
  cancel: handle((req) => service.cancelReservation(req.params.id, req.validated.body, req.user)),
};
