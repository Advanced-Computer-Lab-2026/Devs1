const express = require("express");
const auth = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const { validateForecastQuery, validateBacktestQuery, validateRecommendationQuery, validateWhatIfQuery } = require("../validators/demandOracleValidator");
const controller = require("../controllers/demandOracleController");

const router = express.Router();

// Demand Oracle: Administrator only (decision 6).
router.use(auth, requireRole("ADMINISTRATOR"));
router.get("/forecast", validateForecastQuery, controller.getForecast);
router.get("/backtest", validateBacktestQuery, controller.getBacktest);
router.get("/recommendations", validateRecommendationQuery, controller.getGroupRecommendations);
router.get("/what-if", validateWhatIfQuery, controller.getWhatIf);

module.exports = router;
