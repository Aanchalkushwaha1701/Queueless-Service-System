const express = require("express");
const { Token, Service, Counter } = require("../models");
const { requireAuth, requireRole } = require("../middleware/auth");
const { forbidden, notFound } = require("../utils/httpError");
const v = require("../utils/validate");
const tokens = require("../services/tokenService");
const { positionFor } = require("../services/eta");
const ser = require("../services/serialize");

const router = express.Router();
router.use(requireAuth);

async function withDetails(list) {
  const cache = {};
  const serviceIds = [...new Set(list.map((t) => String(t.serviceId)))];
  const counterIds = [...new Set(list.filter((t) => t.counterId).map((t) => String(t.counterId)))];
  const [services, counters] = await Promise.all([Service.find({ _id: { $in: serviceIds } }).lean(), Counter.find({ _id: { $in: counterIds } }).lean()]);
  const sName = Object.fromEntries(services.map((s) => [String(s._id), s.name]));
  const cName = Object.fromEntries(counters.map((c) => [String(c._id), c.name]));
  return Promise.all(
    list.map(async (t) =>
      ser.token(t, {
        serviceName: sName[String(t.serviceId)] || "",
        counterName: t.counterId ? cName[String(t.counterId)] || "" : null,
        queue: await positionFor(t, cache),
      })
    )
  );
}

// POST /api/tokens — generate a token
router.post("/", requireRole("customer"), async (req, res) => {
  const serviceId = v.objectId(req.body?.serviceId, "Service");
  const token = await tokens.createToken(req.user._id, serviceId);
  const [detailed] = await withDetails([token]);
  res.status(201).json({ token: detailed });
});

// GET /api/tokens/my — my tokens (active first, then recent history)
router.get("/my", requireRole("customer"), async (req, res) => {
  const list = await Token.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(30).lean();
  res.json({ tokens: await withDetails(list) });
});

// GET /api/tokens/:id — status, position, ETA (owner, staff or admin)
router.get("/:id", async (req, res) => {
  const id = v.objectId(req.params.id, "Token");
  const token = await Token.findById(id).lean();
  if (!token) throw notFound("Token not found.");
  if (req.user.role === "customer" && String(token.userId) !== String(req.user._id)) throw forbidden();
  const [detailed] = await withDetails([token]);
  res.json({ token: detailed });
});

// POST /api/tokens/:id/cancel — cancel own token
router.post("/:id/cancel", requireRole("customer"), async (req, res) => {
  const id = v.objectId(req.params.id, "Token");
  const token = await tokens.cancelToken(req.user, id);
  res.json({ token: ser.token(token) });
});

module.exports = router;
