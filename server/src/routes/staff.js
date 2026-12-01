const express = require("express");
const { Token, Service, User, Counter } = require("../models");
const { requireAuth, requireRole } = require("../middleware/auth");
const { badRequest, conflict } = require("../utils/httpError");
const v = require("../utils/validate");
const tokens = require("../services/tokenService");
const realtime = require("../services/realtime");
const ser = require("../services/serialize");

const router = express.Router();
router.use(requireAuth, requireRole("staff"));

const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };

// GET /api/staff/queue — my counter, current token, waiting queue and today's stats
router.get("/queue", async (req, res) => {
  const counter = await tokens.counterForStaff(req.user);
  const services = await Service.find({ _id: { $in: counter.serviceIds } }).lean();
  const activeIds = services.filter((s) => s.isActive).map((s) => s._id);
  const since = startOfToday();
  const [current, waiting, skipped, servedToday, skippedToday] = await Promise.all([
    Token.findOne({ counterId: counter._id, status: { $in: ["CALLED", "IN_SERVICE"] } }).lean(),
    Token.find({ status: "WAITING", serviceId: { $in: activeIds } }).sort({ order: 1 }).limit(100).lean(),
    Token.find({ status: "SKIPPED", serviceId: { $in: counter.serviceIds }, skippedAt: { $gte: since } }).sort({ skippedAt: -1 }).limit(20).lean(),
    Token.find({ counterId: counter._id, status: "COMPLETED", completedAt: { $gte: since } }).select("startedAt completedAt").lean(),
    Token.countDocuments({ counterId: counter._id, status: "SKIPPED", skippedAt: { $gte: since } }),
  ]);
  const userIds = [current, ...waiting, ...skipped].filter(Boolean).map((t) => t.userId);
  const users = await User.find({ _id: { $in: userIds } }).select("name").lean();
  const uName = Object.fromEntries(users.map((u) => [String(u._id), u.name]));
  const sName = Object.fromEntries(services.map((s) => [String(s._id), s.name]));
  const detail = (t) => ser.token(t, { customerName: uName[String(t.userId)] || "", serviceName: sName[String(t.serviceId)] || "" });
  const durations = servedToday.filter((t) => t.startedAt).map((t) => (t.completedAt - t.startedAt) / 60000);

  res.json({
    counter: ser.counter(counter, { services: services.map((s) => ser.service(s)) }),
    current: current ? detail(current) : null,
    waiting: waiting.map(detail),
    skipped: skipped.map(detail),
    stats: {
      waiting: waiting.length,
      servedToday: servedToday.length,
      skippedToday,
      avgServiceMins: durations.length ? Math.round((durations.reduce((a, b) => a + b, 0) / durations.length) * 10) / 10 : null,
    },
  });
});

// PATCH /api/staff/counter — open or close my counter
router.patch("/counter", async (req, res) => {
  if (typeof req.body?.isOpen !== "boolean") throw badRequest("isOpen must be true or false.");
  const counter = await tokens.counterForStaff(req.user);
  if (!req.body.isOpen) {
    const closed = await Counter.findOneAndUpdate({ _id: counter._id, busy: false }, { $set: { isOpen: false } }, { returnDocument: "after" });
    if (!closed) throw conflict("Finish the current token before closing the counter.");
    realtime.queueUpdated();
    return res.json({ counter: ser.counter(closed) });
  }
  counter.isOpen = true;
  await counter.save();
  realtime.queueUpdated();
  res.json({ counter: ser.counter(counter) });
});

// POST /api/staff/queue/call-next — atomic Call Next
router.post("/queue/call-next", async (req, res) => {
  const token = await tokens.callNext(req.user);
  if (!token) return res.json({ token: null, message: "Queue empty" });
  res.json({ token: ser.token(token) });
});

// POST /api/staff/tokens/:id/(start|complete|skip|requeue)
for (const action of ["start", "complete", "skip", "requeue"]) {
  router.post(`/tokens/:id/${action}`, async (req, res) => {
    const id = v.objectId(req.params.id, "Token");
    const token = await tokens.staffAction(req.user, id, action);
    res.json({ token: ser.token(token) });
  });
}

module.exports = router;
