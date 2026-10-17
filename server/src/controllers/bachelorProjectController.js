const service = require("../services/bachelorCatalogueService");

// Requirement 60: bachelor catalogue and bachelor offerings. Request data has
// already passed Joi; Express 5 keeps req.query read-only, so the normalized
// copies in req.validated are used.
const handle = (run, { status = 200, failure, message } = {}) => async (req, res) => {
  try {
    const result = await run(req);
    res.status(status).json(message ? { message, ...result } : result);
  } catch (error) {
    if (!error.statusCode) console.error(`${failure}:`, error);
    res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : `${failure}.` });
  }
};

module.exports = {
  listBachelorProjects: handle((req) => service.listProjects(req.validated.query),
    { failure: "Unable to load bachelor projects" }),
  getBachelorProject: handle(async (req) => ({ project: await service.getProject(req.validated.params.id) }),
    { failure: "Unable to load the bachelor project" }),
  createBachelorProject: handle(async (req) => ({ project: await service.createProject(req.validated.body) }),
    { status: 201, message: "Bachelor project created.", failure: "Unable to create the bachelor project" }),
  updateBachelorProject: handle(async (req) => ({ project: await service.updateProject(req.validated.params.id, req.validated.body) }),
    { message: "Bachelor project updated.", failure: "Unable to update the bachelor project" }),
  deleteBachelorProject: handle(async (req) => ({ project: await service.deleteProject(req.validated.params.id) }),
    { message: "Bachelor project deleted.", failure: "Unable to delete the bachelor project" }),

  listBachelorOfferings: handle((req) => service.listOfferings(req.validated.query),
    { failure: "Unable to load bachelor offerings" }),
  createBachelorOffering: handle(async (req) => ({ offering: await service.createOffering(req.validated.body) }),
    { status: 201, message: "Bachelor offering created.", failure: "Unable to create the bachelor offering" }),
  updateBachelorOffering: handle(async (req) => ({ offering: await service.updateOffering(req.validated.params.id, req.validated.body) }),
    { message: "Bachelor offering updated.", failure: "Unable to update the bachelor offering" }),
  setBachelorOfferingPublication: handle(async (req) => ({
    offering: await service.setOfferingPublication(req.validated.params.id, req.validated.body.publicationStatus),
  }), { message: "Bachelor offering publication updated.", failure: "Unable to update the bachelor offering" }),
  deleteBachelorOffering: handle(async (req) => ({ offering: await service.deleteOffering(req.validated.params.id) }),
    { message: "Bachelor offering deleted.", failure: "Unable to delete the bachelor offering" }),
};
