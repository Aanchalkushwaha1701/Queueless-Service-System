const mongoose = require("mongoose");
const { Schema, Types } = mongoose;
const ref = (model) => ({ type: Types.ObjectId, ref: model });

/* USERS */
const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ["customer", "staff", "admin"], default: "customer", index: true },
    isGuest: { type: Boolean, default: false },
    // Set only on the admin created by first-run setup; the unique index below
    // lets exactly one such request succeed even if two arrive together.
    setupAdmin: { type: Boolean },
  },
  { timestamps: true }
);
userSchema.index({ setupAdmin: 1 }, { unique: true, partialFilterExpression: { setupAdmin: true } });

/* SERVICES */
const serviceSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    code: { type: String, required: true, unique: true, uppercase: true, match: /^[A-Z]$/ },
    avgServiceMins: { type: Number, required: true, min: 1, max: 120 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

/* COUNTERS (busy = a token is CALLED or IN_SERVICE here; claimed atomically by Call Next) */
const counterSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    serviceIds: [ref("Service")],
    staffId: { ...ref("User"), default: null },
    isOpen: { type: Boolean, default: false },
    busy: { type: Boolean, default: false },
    busySince: { type: Date, default: null },
  },
  { timestamps: true }
);

/* QUEUES: one per service per day; lastSequence is incremented atomically ($inc) */
const queueSchema = new Schema(
  {
    serviceId: { ...ref("Service"), required: true },
    date: { type: String, required: true }, // YYYY-MM-DD
    lastSequence: { type: Number, default: 0 },
    status: { type: String, enum: ["OPEN", "CLOSED"], default: "OPEN" },
  },
  { timestamps: true }
);
queueSchema.index({ serviceId: 1, date: 1 }, { unique: true });

/* TOKENS */
const STATUSES = ["WAITING", "CALLED", "IN_SERVICE", "COMPLETED", "CANCELLED", "SKIPPED"];
const tokenSchema = new Schema(
  {
    tokenNumber: { type: String, required: true },
    sequenceNo: { type: Number, required: true },
    userId: { ...ref("User"), required: true },
    serviceId: { ...ref("Service"), required: true },
    queueId: { ...ref("Queue"), required: true },
    counterId: { ...ref("Counter"), default: null },
    status: { type: String, enum: STATUSES, default: "WAITING" },
    isActive: { type: Boolean, default: true }, // true while WAITING / CALLED / IN_SERVICE
    requeued: { type: Boolean, default: false },
    order: { type: Date, required: true }, // position key; reset on requeue
    calledAt: Date,
    startedAt: Date,
    completedAt: Date,
    skippedAt: Date,
  },
  { timestamps: true }
);
tokenSchema.index({ queueId: 1, sequenceNo: 1 }, { unique: true });
tokenSchema.index({ status: 1, serviceId: 1, order: 1 }); // Call Next / position lookups
tokenSchema.index({ counterId: 1, status: 1 });
// One active token per user per service, enforced by the database.
tokenSchema.index({ userId: 1, serviceId: 1 }, { unique: true, partialFilterExpression: { isActive: true } });

/* NOTIFICATIONS */
const notificationSchema = new Schema({
  userId: { ...ref("User"), required: true, index: true },
  tokenId: { ...ref("Token"), required: true },
  type: { type: String, enum: ["TURN_ALERT", "COMPLETED", "SKIPPED", "CANCELLED"], required: true },
  channel: { type: String, enum: ["in-app", "email", "sms"], default: "in-app" },
  sentAt: { type: Date, default: Date.now },
});

/* AUDIT LOG */
const auditSchema = new Schema({
  actorId: ref("User"),
  action: { type: String, required: true },
  tokenId: ref("Token"),
  detail: String,
  at: { type: Date, default: Date.now, index: true },
});

module.exports = {
  STATUSES,
  User: mongoose.model("User", userSchema),
  Service: mongoose.model("Service", serviceSchema),
  Counter: mongoose.model("Counter", counterSchema),
  Queue: mongoose.model("Queue", queueSchema),
  Token: mongoose.model("Token", tokenSchema),
  Notification: mongoose.model("Notification", notificationSchema),
  AuditLog: mongoose.model("AuditLog", auditSchema),
};
