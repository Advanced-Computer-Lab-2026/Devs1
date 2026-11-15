const jwt = require("jsonwebtoken");
const User = require("../models/User");

const authMiddleware = async (req, res, next) => {
  const authorization = req.headers.authorization;
  const token = authorization?.startsWith("Bearer ")
    ? authorization.slice(7)
    : null;

  if (!token) {
    return res.status(401).json({ message: "Authentication required." });
  }

  let claims;
  try {
    claims = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ message: "Invalid or expired token." });
  }

  if (typeof claims.id !== "string" || !/^[0-9a-f]{24}$/i.test(claims.id)) {
    return res.status(401).json({ message: "Invalid or expired token." });
  }

  try {
    const user = await User.findById(claims.id).select("role accountStatus").lean();
    if (!user || claims.role !== user.role) {
      return res.status(401).json({ message: "Invalid or expired token." });
    }
    if (user.accountStatus !== "ACTIVE") {
      return res.status(403).json({ message: "Account is inactive." });
    }
    req.user = claims;
    return next();
  } catch (error) {
    console.error("Failed to validate authenticated account:", error);
    return res.status(500).json({ message: "Unable to authenticate request." });
  }
};

module.exports = authMiddleware;
