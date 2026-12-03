const service = require("../services/roomService");
const handle = (action) => async (req, res) => {
  try { res.json(await action(req)); }
  catch (error) {
    if (!error.statusCode) console.error("Room operation failed:", error);
    res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : "Unable to load or update rooms. Please try again." });
  }
};
module.exports = {
  metadata: handle((req) => service.metadata(req.user)),
  available: handle((req) => service.findAvailableRooms(req.validated.query, req.user)),
  list: handle((req) => service.listRooms(req.validated.query, req.user)),
  update: handle(async (req) => ({ room: await service.updateRoom(req.params.id, req.validated.body) })),
  importCatalogue: handle(() => service.importRooms()),
};
