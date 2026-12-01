/**
 * First-run setup: on a fresh database with no admin, the first visitor creates
 * the admin account from the UI. After that the admin adds services, counters
 * and staff (with their email + password) from the admin console, so no seed is needed.
 */
const express = require("express");
const bcrypt = require("bcryptjs");
const rateLimit = require("express-rate-limit");
const config = require("../config");
const { User, AuditLog } = require("../models");
const v = require("../utils/validate");
const { conflict } = require("../utils/httpError");
const { signToken, publicUser } = require("../middleware/auth");

const DEMO_ADMIN_EMAIL = "admin@queueless.app"; // created only by `npm run seed`

const router = express.Router();

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  skip: () => config.isTest,
  message: { error: "Too many attempts. Please wait a few minutes and try again." },
});

// GET /api/setup/status — does this install still need its first admin?
router.get("/status", async (_req, res) => {
  const [admin, demo] = await Promise.all([User.exists({ role: "admin" }), User.exists({ email: DEMO_ADMIN_EMAIL })]);
  res.json({ needsSetup: !admin, demoData: Boolean(demo) });
});

// POST /api/setup — create the first admin; refused once any admin exists
router.post("/", limiter, async (req, res) => {
  const name = v.str(req.body?.name, "Name", { max: 100 });
  const email = v.email(req.body?.email);
  const password = v.password(req.body?.password);

  const done = conflict("Setup is already complete. Sign in as admin.");
  if (await User.exists({ role: "admin" })) throw done;
  if (await User.exists({ email })) throw conflict("An account with this email already exists.");

  let admin;
  try {
    admin = await User.create({ name, email, role: "admin", setupAdmin: true, passwordHash: await bcrypt.hash(password, config.bcryptRounds) });
  } catch (e) {
    if (e?.code === 11000) throw done; // a concurrent setup request won
    throw e;
  }
  await AuditLog.create({ actorId: admin._id, action: "SETUP", detail: "First admin account created" });
  res.status(201).json({ token: signToken(admin), user: publicUser(admin) });
});

module.exports = router;
