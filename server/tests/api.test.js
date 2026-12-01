/**
 * Test plan from the project deck (T01–T10). Runs against a separate
 * `queueless_test` database on the local MongoDB.
 */
process.env.NODE_ENV = "test";
process.env.MONGO_URI = process.env.TEST_MONGO_URI || "mongodb://127.0.0.1:27017/queueless_test";

const { describe, test, before: beforeAll, after: afterAll, beforeEach } = require("node:test");
const expect = require("./expect");
const http = require("http");
const mongoose = require("mongoose");
const request = require("supertest");
const { io: ioClient } = require("socket.io-client");
const app = require("../src/app");
const { seed, DEMO } = require("../src/seed");
const { initRealtime } = require("../src/services/realtime");
const { Service, Token, Counter } = require("../src/models");

const api = () => request(app);
const login = async (email, password) => (await api().post("/api/auth/login").send({ email, password })).body.token;
const auth = (t) => ({ Authorization: `Bearer ${t}` });

let adminT, nehaT, raviT, rahulT, acc, cash;

beforeAll(async () => {
  await mongoose.connect(process.env.MONGO_URI);
  await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
});
afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});
beforeEach(async () => {
  await seed();
  [adminT, nehaT, raviT, rahulT] = await Promise.all([
    login(DEMO.admin.email, DEMO.admin.password),
    login("neha@queueless.app", DEMO.staffPassword),
    login("ravi@queueless.app", DEMO.staffPassword),
    login(DEMO.customer.email, DEMO.customer.password),
  ]);
  acc = await Service.findOne({ code: "A" });
  cash = await Service.findOne({ code: "B" });
});

async function freeCounters() {
  // finish the seeded in-service tokens so staff can call
  for (const t of [nehaT, raviT]) {
    const q = (await api().get("/api/staff/queue").set(auth(t))).body;
    if (q.current) await api().post(`/api/staff/tokens/${q.current.id}/complete`).set(auth(t));
  }
}

describe("T01 authentication", () => {
  test("correct password issues a JWT; wrong password is 401", async () => {
    const ok = await api().post("/api/auth/login").send({ email: DEMO.customer.email, password: DEMO.customer.password });
    expect(ok.status).toBe(200);
    expect(ok.body.token).toMatch(/^ey/);
    expect(ok.body.user.role).toBe("customer");
    const bad = await api().post("/api/auth/login").send({ email: DEMO.customer.email, password: "wrong-password" });
    expect(bad.status).toBe(401);
  });
  test("register validates input and rejects duplicates", async () => {
    expect((await api().post("/api/auth/register").send({ name: "A", email: "bad", password: "12345678" })).status).toBe(400);
    expect((await api().post("/api/auth/register").send({ name: "A", email: "a@b.co", password: "short" })).status).toBe(400);
    const r = await api().post("/api/auth/register").send({ name: "Asha", email: "asha@example.com", password: "Password1" });
    expect(r.status).toBe(201);
    expect((await api().post("/api/auth/register").send({ name: "Asha", email: "ASHA@example.com", password: "Password1" })).status).toBe(409);
  });
  test("no token is 401", async () => {
    expect((await api().get("/api/tokens/my")).status).toBe(401);
  });
});

describe("T02 generate token", () => {
  test("next sequence, status WAITING, with position and ETA", async () => {
    const r = await api().post("/api/tokens").set(auth(rahulT)).send({ serviceId: acc.id });
    expect(r.status).toBe(201);
    expect(r.body.token.tokenNumber).toBe("A-113"); // seed issued A-101..A-112 today
    expect(r.body.token.status).toBe("WAITING");
    expect(r.body.token.queue.ahead).toBe(4);
    expect(r.body.token.queue.etaMins).toBeGreaterThan(0);
  });
  test("paused service is rejected with 400", async () => {
    const kyc = await Service.findOne({ code: "D" });
    expect((await api().post("/api/tokens").set(auth(rahulT)).send({ serviceId: kyc.id })).status).toBe(400);
  });
});

describe("T03 duplicate protection", () => {
  test("double-click Generate Token: one token, second is 409", async () => {
    const [a, b] = await Promise.all([
      api().post("/api/tokens").set(auth(rahulT)).send({ serviceId: cash.id }),
      api().post("/api/tokens").set(auth(rahulT)).send({ serviceId: cash.id }),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const user = (await api().get("/api/auth/me").set(auth(rahulT))).body.user;
    expect(await Token.countDocuments({ userId: user.id, serviceId: cash._id, isActive: true })).toBe(1);
  });
});

describe("T04 concurrent Call Next", () => {
  test("two staff calling at the same instant get different tokens", async () => {
    await freeCounters();
    const [a, b] = await Promise.all([
      api().post("/api/staff/queue/call-next").set(auth(nehaT)),
      api().post("/api/staff/queue/call-next").set(auth(raviT)),
    ]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(a.body.token.id).not.toBe(b.body.token.id);
    expect(await Token.countDocuments({ status: "CALLED" })).toBe(2);
  });
  test("same staff double-clicking Call Next calls only one token", async () => {
    await freeCounters();
    const rs = await Promise.all([1, 2, 3].map(() => api().post("/api/staff/queue/call-next").set(auth(nehaT))));
    expect(rs.filter((r) => r.status === 200).length).toBe(1);
    expect(rs.filter((r) => r.status === 409).length).toBe(2);
  });
  test("calls the oldest waiting token first", async () => {
    await freeCounters();
    const oldest = await Token.findOne({ serviceId: acc._id, status: "WAITING" }).sort({ order: 1 });
    const r = await api().post("/api/staff/queue/call-next").set(auth(nehaT));
    expect(r.body.token.id).toBe(String(oldest._id));
  });
});

describe("T05 cancel shifts positions", () => {
  test("customer ahead cancels → my position and ETA move up", async () => {
    // Rahul takes a token, then a second customer joins behind him
    const mine = (await api().post("/api/tokens").set(auth(rahulT)).send({ serviceId: acc.id })).body.token;
    const reg = await api().post("/api/auth/register").send({ name: "Second", email: "second@example.com", password: "Password1" });
    const other = (await api().post("/api/tokens").set(auth(reg.body.token)).send({ serviceId: acc.id })).body.token;
    expect(other.queue.ahead).toBe(mine.queue.ahead + 1);
    expect((await api().post(`/api/tokens/${mine.id}/cancel`).set(auth(rahulT))).status).toBe(200);
    const after = (await api().get(`/api/tokens/${other.id}`).set(auth(reg.body.token))).body.token;
    expect(after.queue.ahead).toBe(other.queue.ahead - 1);
    expect(after.queue.etaMins).toBeLessThanOrEqual(other.queue.etaMins);
  });
  test("cannot cancel someone else's token (403)", async () => {
    const tok = await Token.findOne({ status: "WAITING" });
    expect((await api().post(`/api/tokens/${tok.id}/cancel`).set(auth(rahulT))).status).toBe(403);
  });
});

describe("T06 role-based access", () => {
  test("customer JWT on /api/staff/* and /api/admin/* is 403 with no state change", async () => {
    const before = await Token.countDocuments({ status: "CALLED" });
    expect((await api().post("/api/staff/queue/call-next").set(auth(rahulT))).status).toBe(403);
    expect((await api().get("/api/admin/analytics").set(auth(rahulT))).status).toBe(403);
    expect((await api().get("/api/admin/analytics").set(auth(nehaT))).status).toBe(403);
    expect(await Token.countDocuments({ status: "CALLED" })).toBe(before);
  });
  test("staff cannot act on another counter's token", async () => {
    const raviCurrent = (await api().get("/api/staff/queue").set(auth(raviT))).body.current;
    expect((await api().post(`/api/staff/tokens/${raviCurrent.id}/complete`).set(auth(nehaT))).status).toBe(403);
  });
});

describe("T07 state machine", () => {
  test("completing a WAITING token is 409 and status is unchanged", async () => {
    await freeCounters();
    const called = (await api().post("/api/staff/queue/call-next").set(auth(nehaT))).body.token;
    expect((await api().post(`/api/staff/tokens/${called.id}/complete`).set(auth(nehaT))).status).toBe(409);
    expect((await Token.findById(called.id)).status).toBe("CALLED");
  });
  test("full lifecycle CALLED → IN_SERVICE → COMPLETED frees the counter", async () => {
    await freeCounters();
    const t = (await api().post("/api/staff/queue/call-next").set(auth(nehaT))).body.token;
    expect((await api().post(`/api/staff/tokens/${t.id}/start`).set(auth(nehaT))).body.token.status).toBe("IN_SERVICE");
    expect((await api().post(`/api/staff/tokens/${t.id}/start`).set(auth(nehaT))).status).toBe(409);
    expect((await api().post(`/api/staff/tokens/${t.id}/complete`).set(auth(nehaT))).body.token.status).toBe("COMPLETED");
    const c = await Counter.findOne({ name: "Counter 2" });
    expect(c.busy).toBe(false);
  });
  test("skip then requeue only once", async () => {
    await freeCounters();
    const t = (await api().post("/api/staff/queue/call-next").set(auth(nehaT))).body.token;
    expect((await api().post(`/api/staff/tokens/${t.id}/skip`).set(auth(nehaT))).body.token.status).toBe("SKIPPED");
    expect((await api().post(`/api/staff/tokens/${t.id}/requeue`).set(auth(nehaT))).body.token.status).toBe("WAITING");
    const again = (await api().post("/api/staff/queue/call-next").set(auth(nehaT))).body.token;
    // requeued token goes to the back, so a different token is called next
    expect(again.id).not.toBe(t.id);
  });
});

describe("T08 real-time + resync", () => {
  test("customer socket receives token:called, and REST returns the latest state", async () => {
    await freeCounters();
    const server = http.createServer(app);
    initRealtime(server);
    await new Promise((r) => server.listen(0, r));
    const url = `http://127.0.0.1:${server.address().port}`;
    try {
      // make Rahul the next customer for Counter 2
      await Token.updateMany({ status: "WAITING", serviceId: acc._id }, { $set: { status: "CANCELLED", isActive: false } });
      const mine = (await api().post("/api/tokens").set(auth(rahulT)).send({ serviceId: acc.id })).body.token;
      const socket = ioClient(url, { auth: { token: rahulT }, transports: ["websocket"] });
      await new Promise((r) => socket.on("connect", r));
      const got = new Promise((r) => socket.on("token:called", r));
      await request(server).post("/api/staff/queue/call-next").set(auth(nehaT));
      const evt = await got;
      expect(evt.tokenNumber).toBe(mine.tokenNumber);
      socket.disconnect();
      const latest = (await api().get(`/api/tokens/${mine.id}`).set(auth(rahulT))).body.token;
      expect(latest.status).toBe("CALLED");
      expect(latest.counterName).toBe("Counter 2");
    } finally {
      await new Promise((r) => server.close(r));
    }
  });
});

describe("T09 errors leave no partial state", () => {
  test("invalid ids and unknown services return clean errors, no token created", async () => {
    const before = await Token.countDocuments();
    expect((await api().post("/api/tokens").set(auth(rahulT)).send({ serviceId: "not-an-id" })).status).toBe(404);
    expect((await api().post("/api/tokens").set(auth(rahulT)).send({ serviceId: new mongoose.Types.ObjectId().toString() })).status).toBe(404);
    expect((await api().post("/api/tokens").set(auth(rahulT)).set("Content-Type", "application/json").send("{bad json")).status).toBe(400);
    expect(await Token.countDocuments()).toBe(before);
  });
});

describe("Admin", () => {
  test("analytics, services, counters, staff and walk-in", async () => {
    const a = (await api().get("/api/admin/analytics").set(auth(adminT))).body;
    expect(a.total).toBe(await Token.countDocuments());
    expect(a.byStatus.COMPLETED).toBe(10);

    const s = await api().post("/api/admin/services").set(auth(adminT)).send({ name: "Card Services", code: "e", avgServiceMins: 6 });
    expect(s.status).toBe(201);
    expect(s.body.service.code).toBe("E");
    expect((await api().post("/api/admin/services").set(auth(adminT)).send({ name: "X", code: "E", avgServiceMins: 6 })).status).toBe(409);

    const w = await api().post("/api/admin/walkin").set(auth(adminT)).send({ serviceId: s.body.service.id });
    expect(w.body.token.tokenNumber).toBe("E-101");

    const st = await api().post("/api/admin/staff").set(auth(adminT)).send({ name: "New Staff", email: "new@queueless.app", password: "Staff@1234" });
    expect(st.status).toBe(201);
    const c4 = await Counter.findOne({ name: "Counter 4" });
    expect((await api().patch(`/api/admin/counters/${c4.id}`).set(auth(adminT)).send({ isOpen: true })).status).toBe(400);
    expect((await api().patch(`/api/admin/counters/${c4.id}`).set(auth(adminT)).send({ staffId: st.body.staff.id, isOpen: true })).body.counter.isOpen).toBe(true);
    expect((await api().get("/api/admin/audit").set(auth(adminT))).body.logs.length).toBeGreaterThan(0);
  });
  test("rename a counter; duplicate names are refused", async () => {
    const c4 = await Counter.findOne({ name: "Counter 4" });
    const r = await api().patch(`/api/admin/counters/${c4.id}`).set(auth(adminT)).send({ name: "  Cash Window " });
    expect(r.status).toBe(200);
    expect(r.body.counter.name).toBe("Cash Window");
    expect((await api().patch(`/api/admin/counters/${c4.id}`).set(auth(adminT)).send({ name: "counter 1" })).status).toBe(409);
    expect((await api().patch(`/api/admin/counters/${c4.id}`).set(auth(adminT)).send({ name: "   " })).status).toBe(400);
  });
  test("public display board shows token numbers only", async () => {
    const d = (await api().get("/api/display")).body;
    expect(d.counters.length).toBe(3);
    expect(JSON.stringify(d)).not.toMatch(/guest|@/);
  });
});

describe("First-run setup (no seed needed)", () => {
  test("seeded install: setup is closed", async () => {
    expect((await api().get("/api/setup/status")).body).toEqual({ needsSetup: false, demoData: true });
    const r = await api().post("/api/setup").send({ name: "X", email: "x@shop.in", password: "Admin@1234" });
    expect(r.status).toBe(409);
  });

  test("empty install: create admin from UI, admin creates staff, staff signs in", async () => {
    await Promise.all(Object.values(mongoose.models).map((m) => m.deleteMany({})));
    expect((await api().get("/api/setup/status")).body).toEqual({ needsSetup: true, demoData: false });

    // Two setup requests at the same instant: exactly one admin is created
    const body = (email) => ({ name: "Owner", email, password: "Owner@1234" });
    const [a, b] = await Promise.all([api().post("/api/setup").send(body("owner1@shop.in")), api().post("/api/setup").send(body("owner2@shop.in"))]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const won = a.status === 201 ? a : b;
    expect(won.body.user.role).toBe("admin");
    expect((await api().get("/api/setup/status")).body.needsSetup).toBe(false);

    const ownerT = won.body.token;
    const svc = await api().post("/api/admin/services").set(auth(ownerT)).send({ name: "Haircut", code: "H", avgServiceMins: 15 });
    expect(svc.status).toBe(201);
    const st = await api().post("/api/admin/staff").set(auth(ownerT)).send({ name: "Sita", email: "sita@shop.in", password: "Sita@1234" });
    expect(st.status).toBe(201);
    const c = await api().post("/api/admin/counters").set(auth(ownerT)).send({});
    const opened = await api().patch(`/api/admin/counters/${c.body.counter.id}`).set(auth(ownerT)).send({ staffId: st.body.staff.id, isOpen: true });
    expect(opened.body.counter.isOpen).toBe(true);

    const staffLogin = await api().post("/api/auth/login").send({ email: "sita@shop.in", password: "Sita@1234" });
    expect(staffLogin.status).toBe(200);
    expect(staffLogin.body.user.role).toBe("staff");
  });
});
