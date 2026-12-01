const express = require("express");
const bcrypt = require("bcryptjs");
const config = require("../config");
const { Service, Counter, Token, User, AuditLog, STATUSES } = require("../models");
const { requireAuth, requireRole, publicUser } = require("../middleware/auth");
const { badRequest, conflict, notFound } = require("../utils/httpError");
const v = require("../utils/validate");
const tokens = require("../services/tokenService");
const { avgServiceMins } = require("../services/eta");
const realtime = require("../services/realtime");
const ser = require("../services/serialize");

const router = express.Router();
router.use(requireAuth, requireRole("admin"));

function parseRange(q) {
  const day = (s, end) => {
    if (!s) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw badRequest("Dates must be YYYY-MM-DD.");
    const d = new Date(`${s}T00:00:00`);
    if (Number.isNaN(d.getTime())) throw badRequest("Invalid date.");
    if (end) d.setDate(d.getDate() + 1);
    return d;
  };
  const from = day(q.from) || (() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; })();
  const to = day(q.to, true) || new Date(from.getTime() + 24 * 3600 * 1000);
  if (to <= from) throw badRequest("'to' must be on or after 'from'.");
  return { from, to };
}

// GET /api/admin/analytics?from=YYYY-MM-DD&to=YYYY-MM-DD — date-range stats (default: today)
router.get("/analytics", async (req, res) => {
  const { from, to } = parseRange(req.query);
  const match = { createdAt: { $gte: from, $lt: to } };
  const [byStatus, byService, waitAgg, serviceAgg, services, byHour] = await Promise.all([
    Token.aggregate([{ $match: match }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
    Token.aggregate([{ $match: match }, { $group: { _id: "$serviceId", n: { $sum: 1 } } }]),
    Token.aggregate([{ $match: { ...match, calledAt: { $ne: null } } }, { $group: { _id: null, avg: { $avg: { $subtract: ["$calledAt", "$createdAt"] } } } }]),
    Token.aggregate([{ $match: { ...match, status: "COMPLETED", startedAt: { $ne: null } } }, { $group: { _id: null, avg: { $avg: { $subtract: ["$completedAt", "$startedAt"] } } } }]),
    Service.find().sort({ code: 1 }).lean(),
    Token.aggregate([{ $match: match }, { $group: { _id: { $hour: { date: "$createdAt", timezone: Intl.DateTimeFormat().resolvedOptions().timeZone } }, n: { $sum: 1 } } }, { $sort: { _id: 1 } }]),
  ]);
  const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  byStatus.forEach((x) => { counts[x._id] = x.n; });
  const perService = Object.fromEntries(byService.map((x) => [String(x._id), x.n]));
  const mins = (agg) => (agg[0]?.avg ? Math.round((agg[0].avg / 60000) * 10) / 10 : null);
  res.json({
    range: { from, to },
    total: Object.values(counts).reduce((a, b) => a + b, 0),
    byStatus: counts,
    byService: services.map((s) => ({ serviceId: String(s._id), name: s.name, code: s.code, count: perService[String(s._id)] || 0 })),
    byHour: byHour.map((h) => ({ hour: h._id, count: h.n })),
    avgWaitMins: mins(waitAgg),
    avgServiceMins: mins(serviceAgg),
  });
});

// GET /api/admin/overview — live counters with current tokens
router.get("/overview", async (_req, res) => {
  const counters = await Counter.find().sort({ createdAt: 1 }).lean();
  const [current, staff, waiting] = await Promise.all([
    Token.find({ counterId: { $in: counters.map((c) => c._id) }, status: { $in: ["CALLED", "IN_SERVICE"] } }).lean(),
    User.find({ _id: { $in: counters.map((c) => c.staffId).filter(Boolean) } }).lean(),
    Token.countDocuments({ status: "WAITING" }),
  ]);
  const staffName = Object.fromEntries(staff.map((u) => [String(u._id), u.name]));
  res.json({
    waiting,
    counters: counters.map((c) => {
      const t = current.find((x) => String(x.counterId) === String(c._id));
      return ser.counter(c, { staffName: c.staffId ? staffName[String(c.staffId)] || "" : null, current: t ? ser.token(t) : null });
    }),
  });
});

/* ---------- services ---------- */
router.get("/services", async (_req, res) => {
  const services = await Service.find().sort({ code: 1 });
  const out = await Promise.all(
    services.map(async (s) => ser.service(s, {
      rollingAvgMins: Math.round((await avgServiceMins(s)) * 10) / 10,
      waiting: await Token.countDocuments({ serviceId: s._id, status: "WAITING" }),
      counters: await Counter.countDocuments({ serviceIds: s._id }),
    }))
  );
  res.json({ services: out });
});

router.post("/services", async (req, res) => {
  const name = v.str(req.body?.name, "Service name", { max: 100 });
  const code = v.str(req.body?.code, "Code", { max: 1 }).toUpperCase();
  if (!/^[A-Z]$/.test(code)) throw badRequest("Code must be a single letter (A–Z).");
  const avg = v.int(req.body?.avgServiceMins, "Average service time", { min: 1, max: 120 });
  if (await Service.exists({ code })) throw conflict(`Code ${code} is already used.`);
  const s = await Service.create({ name, code, avgServiceMins: avg, isActive: true });
  realtime.queueUpdated();
  res.status(201).json({ service: ser.service(s) });
});

router.patch("/services/:id", async (req, res) => {
  const s = await Service.findById(v.objectId(req.params.id, "Service"));
  if (!s) throw notFound("Service not found.");
  if (req.body?.name !== undefined) s.name = v.str(req.body.name, "Service name", { max: 100 });
  if (req.body?.avgServiceMins !== undefined) s.avgServiceMins = v.int(req.body.avgServiceMins, "Average service time", { min: 1, max: 120 });
  if (req.body?.isActive !== undefined) {
    if (typeof req.body.isActive !== "boolean") throw badRequest("isActive must be true or false.");
    s.isActive = req.body.isActive;
  }
  await s.save();
  realtime.queueUpdated();
  res.json({ service: ser.service(s) });
});

/* ---------- counters ---------- */
router.get("/counters", async (_req, res) => {
  const counters = await Counter.find().sort({ createdAt: 1 });
  res.json({ counters: counters.map((c) => ser.counter(c)) });
});

router.post("/counters", async (req, res) => {
  const count = await Counter.countDocuments();
  const name = req.body?.name ? v.str(req.body.name, "Counter name", { max: 60 }) : `Counter ${count + 1}`;
  const first = await Service.findOne().sort({ code: 1 });
  const c = await Counter.create({ name, serviceIds: first ? [first._id] : [], isOpen: false });
  realtime.queueUpdated();
  res.status(201).json({ counter: ser.counter(c) });
});

router.patch("/counters/:id", async (req, res) => {
  const c = await Counter.findById(v.objectId(req.params.id, "Counter"));
  if (!c) throw notFound("Counter not found.");
  const b = req.body || {};

  if (b.name !== undefined) {
    const name = v.str(b.name, "Counter name", { max: 60 });
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (await Counter.exists({ _id: { $ne: c._id }, name: new RegExp(`^${esc}$`, "i") })) throw conflict(`${name} already exists.`);
    c.name = name;
  }
  if (b.serviceIds !== undefined) {
    if (!Array.isArray(b.serviceIds) || !b.serviceIds.length) throw badRequest("A counter needs at least one service.");
    const ids = b.serviceIds.map((x) => v.objectId(x, "Service"));
    if ((await Service.countDocuments({ _id: { $in: ids } })) !== new Set(ids).size) throw badRequest("Unknown service.");
    c.serviceIds = [...new Set(ids)];
  }
  if (b.staffId !== undefined) {
    if (c.busy) throw conflict("Finish the current token before changing staff.");
    if (b.staffId) {
      const staff = await User.findOne({ _id: v.objectId(b.staffId, "Staff member"), role: "staff" });
      if (!staff) throw notFound("Staff member not found.");
      const other = await Counter.findOne({ staffId: staff._id, _id: { $ne: c._id } });
      if (other?.busy) throw conflict(`${staff.name} is serving a token at ${other.name}.`);
      if (other) { other.staffId = null; other.isOpen = false; await other.save(); }
      c.staffId = staff._id;
    } else {
      c.staffId = null;
      c.isOpen = false;
    }
  }
  if (b.isOpen !== undefined) {
    if (typeof b.isOpen !== "boolean") throw badRequest("isOpen must be true or false.");
    if (b.isOpen && !c.staffId) throw badRequest("Assign staff before opening this counter.");
    if (!b.isOpen && c.busy) throw conflict("Finish the current token before closing.");
    c.isOpen = b.isOpen;
  }
  await c.save();
  realtime.queueUpdated();
  res.json({ counter: ser.counter(c) });
});

/* ---------- staff ---------- */
router.get("/staff", async (_req, res) => {
  const [staff, counters] = await Promise.all([User.find({ role: "staff" }).sort({ name: 1 }), Counter.find({ staffId: { $ne: null } }).lean()]);
  res.json({
    staff: staff.map((u) => {
      const c = counters.find((x) => String(x.staffId) === String(u._id));
      return { ...publicUser(u), counterId: c ? String(c._id) : null, counterName: c ? c.name : null };
    }),
  });
});

router.post("/staff", async (req, res) => {
  const name = v.str(req.body?.name, "Name", { max: 100 });
  const email = v.email(req.body?.email);
  const password = v.password(req.body?.password);
  if (await User.exists({ email })) throw conflict("Email already registered.");
  const u = await User.create({ name, email, role: "staff", passwordHash: await bcrypt.hash(password, config.bcryptRounds) });
  realtime.queueUpdated();
  res.status(201).json({ staff: publicUser(u) });
});

/* ---------- walk-in tokens & audit ---------- */
router.post("/walkin", async (req, res) => {
  const serviceId = v.objectId(req.body?.serviceId, "Service");
  const name = req.body?.name ? v.str(req.body.name, "Name", { max: 100 }) : "Walk-in";
  const t = await tokens.walkIn(serviceId, req.user, name);
  res.status(201).json({ token: ser.token(t) });
});

router.get("/audit", async (_req, res) => {
  const logs = await AuditLog.find().sort({ at: -1 }).limit(100).populate("actorId", "name role").populate("tokenId", "tokenNumber").lean();
  res.json({
    logs: logs.map((l) => ({
      id: String(l._id),
      at: l.at,
      action: l.action,
      actor: l.actorId ? `${l.actorId.name} (${l.actorId.role})` : "—",
      tokenNumber: l.tokenId?.tokenNumber || "",
      detail: l.detail || "",
    })),
  });
});

module.exports = router;
