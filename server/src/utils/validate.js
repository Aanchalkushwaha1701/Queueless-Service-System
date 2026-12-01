const mongoose = require("mongoose");
const { badRequest, notFound } = require("./httpError");

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function str(value, field, { min = 1, max = 200 } = {}) {
  if (typeof value !== "string") throw badRequest(`${field} is required.`);
  const v = value.trim();
  if (v.length < min) throw badRequest(min <= 1 ? `${field} is required.` : `${field} must be at least ${min} characters.`);
  if (v.length > max) throw badRequest(`${field} must be at most ${max} characters.`);
  return v;
}

function email(value) {
  const v = str(value, "Email", { max: 254 }).toLowerCase();
  if (!EMAIL_RE.test(v)) throw badRequest("Please enter a valid email.");
  return v;
}

function password(value) {
  if (typeof value !== "string" || value.length < 8) throw badRequest("Password must be at least 8 characters.");
  if (value.length > 128) throw badRequest("Password is too long.");
  return value;
}

function objectId(value, what = "Resource") {
  if (!mongoose.isValidObjectId(value)) throw notFound(`${what} not found.`);
  return String(value);
}

function int(value, field, { min, max }) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) throw badRequest(`${field} must be between ${min} and ${max}.`);
  return n;
}

module.exports = { str, email, password, objectId, int };
