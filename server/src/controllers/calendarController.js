const service = require("../services/calendarService");
const { config } = require("../services/calendarSecurity");
const COOKIE = "devs1_calendar_oauth";
const cookieOptions = () => ({ httpOnly: true, sameSite: "lax", secure: new URL(config().redirectUri).protocol === "https:", path: "/api/calendar/google/callback" });
const respondError = (res, error) => res.status(error.statusCode || 500).json({
  message: error.statusCode ? error.message : "Unable to complete the calendar operation. Please try again.",
});
const status = async (req, res) => {
  try { res.json(await service.getCalendarStatus(req.user)); } catch (error) { respondError(res, error); }
};
const authorize = async (req, res) => {
  try {
    const result = await service.beginCalendarAuthorization(req.user);
    res.cookie(COOKIE, result.browserNonce, { ...cookieOptions(), maxAge: 10 * 60000 });
    res.json({ authorizationUrl: result.authorizationUrl });
  } catch (error) { respondError(res, error); }
};
const callback = async (req, res) => {
  res.set("Cache-Control", "no-store");
  res.set("Referrer-Policy", "no-referrer");
  try {
    const cookie = (req.headers.cookie || "").split(";").map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE}=`));
    const nonce = cookie ? cookie.slice(COOKIE.length + 1) : "";
    const result = await service.completeCalendarAuthorization(req.validated.query, nonce);
    res.clearCookie(COOKIE, cookieOptions());
    res.redirect(303, `${config().clientOrigin}/my/profile?calendar=${result}`);
  } catch (error) { respondError(res, error); }
};
const synchronize = async (req, res) => {
  try { res.json(await service.synchronizeCalendar(req.user)); } catch (error) { respondError(res, error); }
};
const disconnect = async (req, res) => {
  try { res.json(await service.disconnectCalendar(req.user)); } catch (error) { respondError(res, error); }
};

module.exports = { status, authorize, callback, synchronize, disconnect };
