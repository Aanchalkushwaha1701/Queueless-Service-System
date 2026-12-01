const express = require("express");
const { Counter, Token, Service } = require("../models");

const router = express.Router();

// GET /api/display — public "Now serving" board. Token numbers only, no personal data.
router.get("/", async (_req, res) => {
  const [counters, services] = await Promise.all([
    Counter.find({ isOpen: true }).sort({ createdAt: 1 }).lean(),
    Service.find({ isActive: true }).sort({ code: 1 }).lean(),
  ]);
  const [current, waiting] = await Promise.all([
    Token.find({ counterId: { $in: counters.map((c) => c._id) }, status: { $in: ["CALLED", "IN_SERVICE"] } }).lean(),
    Token.find({ status: "WAITING", serviceId: { $in: services.map((s) => s._id) } }).sort({ order: 1 }).select("tokenNumber serviceId").lean(),
  ]);
  res.json({
    counters: counters.map((c) => {
      const t = current.find((x) => String(x.counterId) === String(c._id));
      return { id: String(c._id), name: c.name, current: t ? { tokenNumber: t.tokenNumber, status: t.status } : null };
    }),
    services: services.map((s) => {
      const q = waiting.filter((w) => String(w.serviceId) === String(s._id));
      return { id: String(s._id), name: s.name, code: s.code, waiting: q.length, next: q.slice(0, 6).map((w) => w.tokenNumber) };
    }),
  });
});

module.exports = router;
