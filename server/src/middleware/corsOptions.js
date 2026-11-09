// Only calendar authorization needs cookies; existing API CORS behavior is preserved elsewhere.
module.exports = (req, done) => done(null, /^\/api\/calendar(?:\/|$)/.test(req.path)
  ? { origin: process.env.CLIENT_ORIGIN || "http://localhost:5173", credentials: true }
  : {});
