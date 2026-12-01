/**
 * Waiting-time estimation (deck slide 11):
 *   ETA ≈ R + (people ahead ÷ active counters) × avg
 * R   = shortest remaining time of services in progress (0 if a counter is free)
 * avg = rolling average of the last 10 completed services (falls back to the configured average)
 */
const { Token, Counter, Service } = require("../models");

const MIN = 60 * 1000;

async function avgServiceMins(service) {
  const recent = await Token.find({ serviceId: service._id, status: "COMPLETED", startedAt: { $ne: null }, completedAt: { $ne: null } })
    .sort({ completedAt: -1 })
    .limit(10)
    .select("startedAt completedAt")
    .lean();
  if (!recent.length) return service.avgServiceMins;
  return recent.reduce((s, t) => s + (t.completedAt - t.startedAt), 0) / recent.length / MIN;
}

const activeCountersFor = (serviceId) => Counter.find({ isOpen: true, staffId: { $ne: null }, serviceIds: serviceId }).lean();

/** Position, people ahead and ETA for a WAITING token. Returns null for other states. */
async function positionFor(token, cache = {}) {
  if (token.status !== "WAITING") return null;
  const sid = String(token.serviceId._id || token.serviceId);
  if (!cache[sid]) {
    const service = await Service.findById(sid).lean();
    const waiting = await Token.find({ serviceId: sid, status: "WAITING" }).sort({ order: 1 }).select("_id").lean();
    const counters = await activeCountersFor(sid);
    const avg = await avgServiceMins(service);
    let R = 0;
    if (counters.length) {
      const current = await Token.find({ counterId: { $in: counters.map((c) => c._id) }, status: { $in: ["CALLED", "IN_SERVICE"] } }).lean();
      if (current.length >= counters.length) {
        R = Math.min(...current.map((c) => (c.status === "IN_SERVICE" ? Math.max(0, avg - (Date.now() - c.startedAt) / MIN) : avg)));
      }
    }
    cache[sid] = { ids: waiting.map((w) => String(w._id)), activeCounters: counters.length, avg, R };
  }
  const q = cache[sid];
  const ahead = q.ids.indexOf(String(token._id));
  if (ahead < 0) return null;
  const eta = q.activeCounters ? q.R + (ahead / q.activeCounters) * q.avg : null;
  return {
    ahead,
    position: ahead + 1,
    totalWaiting: q.ids.length,
    activeCounters: q.activeCounters,
    avgServiceMins: Math.round(q.avg * 10) / 10,
    etaMins: eta == null ? null : Math.round(eta),
  };
}

module.exports = { avgServiceMins, positionFor, activeCountersFor, MIN };
