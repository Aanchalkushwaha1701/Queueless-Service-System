const jwt = require("jsonwebtoken");
const config = require("../config");
const { User } = require("../models");
const { unauthorized, forbidden } = require("../utils/httpError");

function signToken(user) {
  return jwt.sign({ sub: String(user._id), role: user.role }, config.jwtSecret, { expiresIn: config.jwtExpiresIn });
}

/** Verify a JWT and load the user; returns null when invalid. Used by HTTP and Socket.IO. */
async function userFromToken(token) {
  if (!token) return null;
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    return await User.findById(payload.sub);
  } catch {
    return null;
  }
}

async function requireAuth(req, _res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  const user = await userFromToken(token);
  if (!user) throw unauthorized(token ? "Session expired. Please log in again." : "Please log in.");
  req.user = user;
  next();
}

const requireRole = (...roles) => (req, _res, next) => {
  if (!roles.includes(req.user.role)) throw forbidden();
  next();
};

const publicUser = (u) => ({ id: String(u._id), name: u.name, email: u.email, role: u.role });

module.exports = { signToken, userFromToken, requireAuth, requireRole, publicUser };
