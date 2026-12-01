/**
 * Optional demo data. Runs with `npm run seed` (wipes and reloads the QueueLess database),
 * or on first start of an empty database when SEED_DEMO=true. Without it, the app starts
 * empty and the first admin is created from the web UI.
 *
 * Demo logins (password for all staff: Staff@123):
 *   admin@queueless.app   / Admin@123
 *   neha@queueless.app    / Staff@123   (Counter 2)
 *   rahul@example.com     / Customer@123
 */
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const config = require("./config");
const { User, Service, Counter, Queue, Token, Notification, AuditLog } = require("./models");
const { today } = require("./services/tokenService");

const DEMO = {
  admin: { name: "Admin", email: "admin@queueless.app", password: "Admin@123" },
  staff: [
    { name: "Ravi Kumar", email: "ravi@queueless.app" },
    { name: "Neha Sharma", email: "neha@queueless.app" },
    { name: "Aman Gupta", email: "aman@queueless.app" },
    { name: "Priya Singh", email: "priya@queueless.app" },
  ],
  staffPassword: "Staff@123",
  customer: { name: "Rahul Verma", email: "rahul@example.com", password: "Customer@123" },
};

async function seed() {
  await Promise.all([User, Service, Counter, Queue, Token, Notification, AuditLog].map((m) => m.deleteMany({})));
  const MIN = 60000;
  const t = Date.now();
  const hash = (p) => bcrypt.hash(p, config.bcryptRounds);

  const admin = await User.create({ ...DEMO.admin, passwordHash: await hash(DEMO.admin.password), role: "admin" });
  const staffHash = await hash(DEMO.staffPassword);
  const [ravi, neha, aman] = await User.insertMany(DEMO.staff.map((s) => ({ ...s, role: "staff", passwordHash: staffHash })));
  await User.create({ ...DEMO.customer, role: "customer", passwordHash: await hash(DEMO.customer.password) });

  const [acc, cash, loan] = await Service.insertMany([
    { name: "Account Services", code: "A", avgServiceMins: 4, isActive: true },
    { name: "Cash Deposit", code: "B", avgServiceMins: 3, isActive: true },
    { name: "Loan Enquiry", code: "C", avgServiceMins: 8, isActive: true },
    { name: "KYC Update", code: "D", avgServiceMins: 5, isActive: false },
  ]);
  const [c1, c2, c3] = await Counter.insertMany([
    { name: "Counter 1", serviceIds: [acc._id], staffId: ravi._id, isOpen: true, busy: true, busySince: new Date() },
    { name: "Counter 2", serviceIds: [acc._id], staffId: neha._id, isOpen: true, busy: true, busySince: new Date() },
    { name: "Counter 3", serviceIds: [cash._id, loan._id], staffId: aman._id, isOpen: true, busy: true, busySince: new Date() },
    { name: "Counter 4", serviceIds: [cash._id], staffId: null, isOpen: false },
  ]);

  const names = ["Kavya", "Arjun", "Meera", "Rohan", "Sneha", "Vikram", "Isha", "Karan", "Pooja", "Aditya", "Nikhil", "Tanya", "Divya", "Harsh", "Anjali", "Siddharth", "Riya", "Manish"];
  const guestHash = await bcrypt.hash("guest-account-no-login", 4);
  const guests = await User.insertMany(names.map((n, i) => ({ name: n, email: `guest${i + 1}@guest.queueless.local`, role: "customer", isGuest: true, passwordHash: guestHash })));
  let g = 0;

  const queues = {};
  for (const s of [acc, cash, loan]) queues[s._id] = await Queue.create({ serviceId: s._id, date: today(), lastSequence: 0 });

  const docs = [];
  const mk = (service, status, { created, called, started, completed, skipped, counter, requeued = false }) => {
    const q = queues[service._id];
    q.lastSequence += 1;
    docs.push({
      tokenNumber: `${service.code}-${100 + q.lastSequence}`,
      sequenceNo: q.lastSequence,
      userId: guests[g++ % guests.length]._id,
      serviceId: service._id,
      queueId: q._id,
      counterId: counter?._id || null,
      status,
      isActive: ["WAITING", "CALLED", "IN_SERVICE"].includes(status),
      requeued,
      order: new Date(created),
      createdAt: new Date(created),
      calledAt: called ? new Date(called) : undefined,
      startedAt: started ? new Date(started) : undefined,
      completedAt: completed ? new Date(completed) : undefined,
      skippedAt: skipped ? new Date(skipped) : undefined,
    });
  };

  // Earlier today: completed tokens (feed analytics and the rolling average)
  const done = [[acc, 4.5, c2], [acc, 3.8, c1], [cash, 2.6, c3], [acc, 5.1, c2], [loan, 7.4, c3], [cash, 3.3, c3], [acc, 4.2, c1], [acc, 4.9, c2], [cash, 2.9, c3], [loan, 8.6, c3]];
  done.forEach(([s, dur, c], i) => {
    const created = t - (130 - i * 10) * MIN;
    const called = created + (6 + (i % 4) * 3) * MIN;
    mk(s, "COMPLETED", { created, called, started: called + 0.5 * MIN, completed: called + (0.5 + dur) * MIN, counter: c });
  });
  mk(acc, "CANCELLED", { created: t - 50 * MIN, completed: t - 44 * MIN });
  mk(cash, "SKIPPED", { created: t - 40 * MIN, called: t - 30 * MIN, skipped: t - 27 * MIN, counter: c3, requeued: true });
  // Right now
  mk(acc, "IN_SERVICE", { created: t - 24 * MIN, called: t - 3.5 * MIN, started: t - 3 * MIN, counter: c1 });
  mk(acc, "IN_SERVICE", { created: t - 22 * MIN, called: t - 2 * MIN, started: t - 1.5 * MIN, counter: c2 });
  mk(cash, "IN_SERVICE", { created: t - 15 * MIN, called: t - 1.2 * MIN, started: t - 1 * MIN, counter: c3 });
  [12, 9, 7, 4].forEach((m) => mk(acc, "WAITING", { created: t - m * MIN }));
  [8, 3].forEach((m) => mk(cash, "WAITING", { created: t - m * MIN }));
  mk(loan, "WAITING", { created: t - 5 * MIN });

  // insertMany via the driver so our createdAt values are kept
  await Token.collection.insertMany(docs.map((d) => ({ ...d, updatedAt: new Date() })));
  await Promise.all(Object.values(queues).map((q) => q.save()));
  await AuditLog.create({ actorId: admin._id, action: "SEED", detail: "Demo data loaded" });
  return { tokens: docs.length };
}

module.exports = { seed, DEMO };

if (require.main === module) {
  (async () => {
    await mongoose.connect(config.mongoUri);
    await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
    const r = await seed();
    console.log(`Seeded ${r.tokens} tokens into ${config.mongoUri}`);
    console.log("Logins: admin@queueless.app / Admin@123 · neha@queueless.app / Staff@123 · rahul@example.com / Customer@123");
    await mongoose.disconnect();
  })().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
