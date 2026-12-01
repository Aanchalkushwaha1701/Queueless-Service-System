/**
 * Queue engine: token creation, the token state machine and the atomic Call Next.
 *
 * Every state change is a single findOneAndUpdate that also filters on the
 * current status, so two concurrent requests can never both succeed.
 */
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const { Token, Service, Counter, Queue, User, Notification, AuditLog } = require("../models");
const { badRequest, forbidden, notFound, conflict } = require("../utils/httpError");
const realtime = require("./realtime");

const ALLOWED = {
  WAITING: ["CALLED", "CANCELLED"],
  CALLED: ["IN_SERVICE", "SKIPPED", "CANCELLED"],
  IN_SERVICE: ["COMPLETED"],
  SKIPPED: ["WAITING"],
  COMPLETED: [],
  CANCELLED: [],
};
const fromStates = (to) => Object.keys(ALLOWED).filter((s) => ALLOWED[s].includes(to));
const AFTER = { returnDocument: "after" };
const STALE_BUSY_MS = 30 * 1000;

function today(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const audit = (actorId, action, tokenId, detail = "") => AuditLog.create({ actorId, action, tokenId, detail });
const isDupKey = (e) => e?.code === 11000;

/** Atomically take the next sequence number for a service's queue today ($inc). */
async function nextSequence(serviceId) {
  const filter = { serviceId, date: today() };
  const update = { $inc: { lastSequence: 1 }, $setOnInsert: { status: "OPEN" } };
  try {
    return await Queue.findOneAndUpdate(filter, update, { ...AFTER, upsert: true });
  } catch (e) {
    // Two first-tokens-of-the-day raced on the upsert: the queue exists now, so retry once.
    if (isDupKey(e)) return Queue.findOneAndUpdate(filter, update, AFTER);
    throw e;
  }
}

async function createToken(userId, serviceId, actorId = userId) {
  const service = await Service.findById(serviceId);
  if (!service) throw notFound("Service not found.");
  if (!service.isActive) throw badRequest(`${service.name} is currently unavailable.`);

  const existing = await Token.findOne({ userId, serviceId, isActive: true });
  if (existing) throw conflict(`You already have token ${existing.tokenNumber} for ${service.name}.`);

  const queue = await nextSequence(service._id);
  let token;
  try {
    token = await Token.create({
      tokenNumber: `${service.code}-${100 + queue.lastSequence}`,
      sequenceNo: queue.lastSequence,
      userId,
      serviceId: service._id,
      queueId: queue._id,
      order: new Date(),
    });
  } catch (e) {
    // The partial unique index caught a concurrent duplicate (e.g. a double-click).
    if (isDupKey(e)) throw conflict(`You already have an active token for ${service.name}.`);
    throw e;
  }
  await audit(actorId, "CREATE", token._id);
  realtime.queueUpdated({ serviceId: String(service._id) });
  return token;
}

/** Status-filtered atomic transition. Returns the updated token or throws 404 / 409. */
async function transition(tokenId, to, set = {}, extraFilter = {}) {
  const token = await Token.findOneAndUpdate(
    { _id: tokenId, status: { $in: fromStates(to) }, ...extraFilter },
    { $set: { status: to, ...set } },
    AFTER
  );
  if (token) return token;
  const current = await Token.findById(tokenId);
  if (!current) throw notFound("Token not found.");
  throw conflict(`Invalid transition ${current.status} → ${to}.`);
}

const releaseCounter = (counterId) => counterId && Counter.updateOne({ _id: counterId }, { $set: { busy: false } });

async function cancelToken(user, tokenId) {
  const token = await Token.findById(tokenId);
  if (!token) throw notFound("Token not found.");
  if (String(token.userId) !== String(user._id)) throw forbidden("You can only cancel your own token.");
  const updated = await transition(tokenId, "CANCELLED", { isActive: false, completedAt: new Date() }, { userId: user._id });
  await releaseCounter(updated.counterId);
  await audit(user._id, "CANCEL", updated._id);
  realtime.emitToUser(updated.userId, "token:cancelled", { tokenId: String(updated._id) });
  realtime.queueUpdated({ serviceId: String(updated.serviceId) });
  return updated;
}

async function counterForStaff(staff) {
  const counter = await Counter.findOne({ staffId: staff._id });
  if (!counter) throw notFound("No counter is assigned to you. Ask an administrator.");
  return counter;
}

/**
 * Call Next: (1) atomically claim the counter (busy=false → true), then
 * (2) atomically claim the oldest WAITING token for the counter's active services.
 */
async function callNext(staff) {
  const counter = await counterForStaff(staff);
  if (!counter.isOpen) throw badRequest("Open the counter before calling tokens.");

  const claim = () =>
    Counter.findOneAndUpdate({ _id: counter._id, isOpen: true, busy: false }, { $set: { busy: true, busySince: new Date() } }, AFTER);
  let claimed = await claim();
  if (!claimed) {
    const current = await Token.findOne({ counterId: counter._id, status: { $in: ["CALLED", "IN_SERVICE"] } });
    if (current) throw conflict(`Finish ${current.tokenNumber} before calling the next token.`);
    // Busy with no token: either another Call Next is in flight (→ 409), or a request
    // crashed mid-way long ago. Only heal a flag that has been stuck for over 30 seconds.
    const healed = await Counter.updateOne(
      { _id: counter._id, busy: true, busySince: { $lt: new Date(Date.now() - STALE_BUSY_MS) } },
      { $set: { busy: false } }
    );
    if (healed.modifiedCount) claimed = await claim();
    if (!claimed) throw conflict("Another Call Next is in progress at this counter.");
  }

  try {
    const activeServices = await Service.find({ _id: { $in: counter.serviceIds }, isActive: true }).select("_id").lean();
    const token = await Token.findOneAndUpdate(
      { status: "WAITING", serviceId: { $in: activeServices.map((s) => s._id) } },
      { $set: { status: "CALLED", counterId: counter._id, calledAt: new Date() } },
      { ...AFTER, sort: { order: 1 } }
    );
    if (!token) {
      await releaseCounter(counter._id);
      return null;
    }
    await Notification.create({ userId: token.userId, tokenId: token._id, type: "TURN_ALERT" });
    await audit(staff._id, "CALL", token._id, counter.name);
    realtime.emitToUser(token.userId, "token:called", { tokenId: String(token._id), tokenNumber: token.tokenNumber, counter: counter.name });
    realtime.queueUpdated({ serviceId: String(token.serviceId) });
    return token;
  } catch (e) {
    await releaseCounter(counter._id);
    throw e;
  }
}

async function staffAction(staff, tokenId, action) {
  const counter = await counterForStaff(staff);
  const token = await Token.findById(tokenId);
  if (!token) throw notFound("Token not found.");

  let updated;
  const now = new Date();
  if (action === "start" || action === "complete" || action === "skip") {
    if (String(token.counterId) !== String(counter._id)) throw forbidden("This token is not at your counter.");
    const onCounter = { counterId: counter._id };
    if (action === "start") updated = await transition(tokenId, "IN_SERVICE", { startedAt: now }, onCounter);
    if (action === "complete") updated = await transition(tokenId, "COMPLETED", { completedAt: now, isActive: false }, onCounter);
    if (action === "skip") updated = await transition(tokenId, "SKIPPED", { skippedAt: now, isActive: false }, onCounter);
    if (action !== "start") await releaseCounter(counter._id);
  } else if (action === "requeue") {
    if (!counter.serviceIds.some((s) => String(s) === String(token.serviceId))) throw forbidden("This token is not for your counter's services.");
    if (token.requeued) throw conflict("This token was already requeued once.");
    try {
      updated = await transition(tokenId, "WAITING", { isActive: true, requeued: true, counterId: null, calledAt: null, order: now }, { requeued: false });
    } catch (e) {
      if (isDupKey(e)) throw conflict("This customer already has another active token for this service.");
      throw e;
    }
  } else {
    throw badRequest("Unknown action.");
  }

  await audit(staff._id, action.toUpperCase(), updated._id, counter.name);
  const events = { complete: "token:completed", skip: "token:skipped", requeue: "token:requeued", start: "token:started" };
  realtime.emitToUser(updated.userId, events[action], { tokenId: String(updated._id), tokenNumber: updated.tokenNumber });
  if (action === "complete" || action === "skip") {
    await Notification.create({ userId: updated.userId, tokenId: updated._id, type: action === "skip" ? "SKIPPED" : "COMPLETED" });
  }
  realtime.queueUpdated({ serviceId: String(updated.serviceId) });
  return updated;
}

/** Kiosk: issue a token for a walk-in customer without an account. */
async function walkIn(serviceId, actor, name = "Walk-in") {
  const guest = await User.create({
    name,
    email: `walkin-${crypto.randomUUID()}@guest.queueless.local`,
    passwordHash: await bcrypt.hash(crypto.randomUUID(), 4),
    role: "customer",
    isGuest: true,
  });
  return createToken(guest._id, serviceId, actor._id);
}

module.exports = { ALLOWED, today, createToken, cancelToken, callNext, staffAction, counterForStaff, walkIn, transition };
