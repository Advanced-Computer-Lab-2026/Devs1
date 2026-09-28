// Role based access control built on top of authMiddleware.
// It lives in its own file so the existing auth middleware is never modified.
// Usage: router.post("/", authMiddleware, allowRoles("ADMINISTRATOR"), handler);
const allowRoles = (...roles) => (req, res, next) => {
  // authMiddleware must run first: this guard reads the decoded req.user.
  if (!req.user) {
    return res.status(401).json({ message: "Authentication required." });
  }

  if (!roles.includes(req.user.role)) {
    return res.status(403).json({
      message: "You are not allowed to perform this action.",
    });
  }

  next();
};

module.exports = {
  allowRoles,
};
