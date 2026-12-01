const express = require("express");
const bcrypt = require("bcryptjs");
const rateLimit = require("express-rate-limit");
const config = require("../config");
const { User } = require("../models");
const v = require("../utils/validate");
const { unauthorized, conflict } = require("../utils/httpError");
const { signToken, requireAuth, publicUser } = require("../middleware/auth");

const router = express.Router();

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  skip: () => config.isTest,
  message: { error: "Too many attempts. Please wait a few minutes and try again." },
});

// POST /api/auth/register — customers sign themselves up
router.post("/register", limiter, async (req, res) => {
  const name = v.str(req.body?.name, "Name", { max: 100 });
  const email = v.email(req.body?.email);
  const password = v.password(req.body?.password);
  if (await User.exists({ email })) throw conflict("An account with this email already exists.");
  let user;
  try {
    user = await User.create({ name, email, passwordHash: await bcrypt.hash(password, config.bcryptRounds), role: "customer" });
  } catch (e) {
    if (e?.code === 11000) throw conflict("An account with this email already exists.");
    throw e;
  }
  res.status(201).json({ token: signToken(user), user: publicUser(user) });
});

// POST /api/auth/login — verify password, issue JWT
router.post("/login", limiter, async (req, res) => {
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  const user = await User.findOne({ email, isGuest: false }).select("+passwordHash");
  const ok = user && (await bcrypt.compare(password, user.passwordHash));
  if (!ok) throw unauthorized("Incorrect email or password.");
  res.json({ token: signToken(user), user: publicUser(user) });
});

// GET /api/auth/me
router.get("/me", requireAuth, (req, res) => res.json({ user: publicUser(req.user) }));

module.exports = router;
