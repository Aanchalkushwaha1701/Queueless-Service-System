const express = require("express");
const { Service, Token, Counter } = require("../models");
const { requireAuth } = require("../middleware/auth");
const ser = require("../services/serialize");

const router = express.Router();

// GET /api/services — services with live waiting counts and open counters
router.get("/", requireAuth, async (_req, res) => {
  const [services, waiting, counters] = await Promise.all([
    Service.find().sort({ code: 1 }).lean(),
    Token.aggregate([{ $match: { status: "WAITING" } }, { $group: { _id: "$serviceId", n: { $sum: 1 } } }]),
    Counter.find({ isOpen: true, staffId: { $ne: null } }).lean(),
  ]);
  const w = Object.fromEntries(waiting.map((x) => [String(x._id), x.n]));
  res.json({
    services: services.map((s) =>
      ser.service(s, {
        waiting: w[String(s._id)] || 0,
        openCounters: counters.filter((c) => c.serviceIds.some((id) => String(id) === String(s._id))).length,
      })
    ),
  });
});

module.exports = router;
