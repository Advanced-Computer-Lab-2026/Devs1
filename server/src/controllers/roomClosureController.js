const Room = require("../models/Room");
const { normalizeRoom } = require("../services/roomService");
const service = require("../services/roomClosureService");

const handle = (action, successStatus = 200) => async (req, res) => {
  try {
    const result = await action(req);
    res.status(successStatus).json(result);
  } catch (error) {
    if (!error.statusCode) console.error("Room closure operation failed:", error);
    const body = {
      message: error.statusCode ? error.message : "Unable to process room closure. Please try again.",
    };
    if (error.conflicts) body.conflicts = error.conflicts;
    res.status(error.statusCode || 500).json(body);
  }
};

module.exports = {
  listRoomsForClosure: handle(async () => {
    const rooms = await Room.find({ isActive: true }).sort({ code: 1 }).lean();
    return { rooms: rooms.map(normalizeRoom) };
  }),
  list: handle((req) => service.listClosures(req.validated.query)),
  create: handle((req) => service.createClosure(req.validated.body, req.user), 201),
  cancel: handle((req) => service.cancelClosure(req.params.id, req.user)),
};
