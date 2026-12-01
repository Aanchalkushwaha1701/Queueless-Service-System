const mongoose = require("mongoose");
const { HttpError } = require("../utils/httpError");
const config = require("../config");

function notFoundRoute(req, res) {
  res.status(404).json({ error: `No route for ${req.method} ${req.originalUrl}` });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, _next) {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err instanceof mongoose.Error.ValidationError) {
    return res.status(400).json({ error: Object.values(err.errors).map((e) => e.message).join(" ") });
  }
  if (err instanceof mongoose.Error.CastError) return res.status(404).json({ error: "Resource not found." });
  if (err?.code === 11000) return res.status(409).json({ error: "This record already exists." });
  if (err?.type === "entity.parse.failed") return res.status(400).json({ error: "Invalid JSON body." });
  if (!config.isTest) console.error(err);
  res.status(500).json({ error: "Something went wrong. Please try again." });
}

module.exports = { notFoundRoute, errorHandler };
