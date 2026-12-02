# QueueLess — Smart Digital Queue Management System (MERN)

*Smart Queues. Less Waiting. Better Service.*



A full-stack web app that turns a physical line into a managed digital queue:
customers take tokens from any device and see their live position and estimated wait,
staff run their counter with Call Next / Start / Complete / Skip, and admins configure
services, counters and staff and see analytics. Updates are pushed live with Socket.IO.

## Live demo

**Deployed app:** _add the Render link here_ (e.g. `https://queueless-service-system.onrender.com`)

> Hosted on Render's free plan: after 15 minutes without visitors the server sleeps,
> so the first page load can take 30–60 seconds.

### Admin login

| Role | Email | Password |
|---|---|---|
| Admin | Aaanchal002@gmail.com | Aanchal1701 |

Staff logins are created by the admin (Admin → **Staff** tab). Customers sign up themselves
from the **Customer** tab on the login page.

## How to use

### Admin: set up the place

1. Open the app → **Login** → **Admin** tab → sign in with the admin login above.
2. **Services** tab: add each service (name, one-letter code, average minutes).
   Use **✎ Edit** to rename a service and **Pause / Activate** to stop or allow new tokens.
3. **Staff** tab: create a login (name, email, password) for each staff member and share it with them.
4. **Counters** tab: **+ Add counter**, pick the services it handles, choose the staff member
   from the dropdown and press **Open**. Use **✎ Edit** to rename a counter.
5. **Overview** tab: live counters, tokens by service and by hour, average wait,
   and **Issue walk-in token** for a customer without a phone.
6. **Audit** tab: who did what and when.

### Staff: run a counter

1. **Login** → **Staff** tab → sign in with the email and password the admin gave you.
2. **Open counter** (close it for a break).
3. **Call Next** calls the customer who has waited longest for your counter's services.
4. **Start** when they reach the counter, **Complete** when done, or **Skip / No-show**
   if they don't come. A skipped customer can be **Requeued** once.

### Customer: take a token

1. **Login** → **Customer** tab → **Create an account** (first time) or sign in.
2. Pick a service and take a token (e.g. `A-105`).
3. Watch your live position and estimated wait. Press **🔔 Enable turn alerts** to get a
   browser notification when you are called.
4. When it's your turn, the screen shows which counter to go to. You can also cancel your token.

### Display board

Open **/display** on a TV or big screen near the counters. It shows the "Now serving" token at
each counter and needs no login.

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, React Router, Vite |
| Backend | Node.js, Express 5, REST JSON API |
| Database | MongoDB with Mongoose |
| Real-time | Socket.IO (same Node server) |
| Auth | bcrypt password hashing, JWT, role-based access control |
| Security | Helmet, CORS allow-list, rate limiting on login/register, input validation, audit log |
| Testing | Node test runner + Supertest (T01–T10), Postman collection |

## Quick start

Requirements: Node.js 20+ and MongoDB running on `mongodb://127.0.0.1:27017`.

```bash
npm run install:all     # installs root, server and client dependencies
npm run dev             # API on http://localhost:5000, web app on http://localhost:5180
```

Open **http://localhost:5180** and go to **Login**.

### First-time setup (no seed needed)

A fresh database starts empty, and the login page shows **Create admin account**.
This screen appears only while no admin exists, and only one request can win.

1. Create the admin (name, email, password). You land in the admin console.
2. Follow the **Getting started** checklist there:
   - **Services**: add the services you offer.
   - **Counters**: add a counter and pick its services.
   - **Staff**: create each staff login (email + password) and share it with them.
   - **Counters**: assign staff to a counter and open it.
3. Staff sign in on the **Staff** tab with the email and password the admin gave them.
   Customers create their own account from the **Customer** tab.

### Demo data (optional)

Run `npm run seed` to wipe the database and load the demo data and logins below, or set
`SEED_DEMO=true` in `server/.env` to load it automatically into an empty database.

Server settings live in `server/.env` (copy `server/.env.example`): `PORT`, `MONGO_URI`, `SEED_DEMO`,
`JWT_SECRET`, `JWT_EXPIRES_IN`, `CORS_ORIGINS`.

### Forgot a password?

Reset any account (admin, staff or customer) from the terminal. It uses `MONGO_URI` from
`server/.env`, so it works on local MongoDB and on Atlas. The new password is typed at a hidden prompt.

```bash
npm run reset-password --prefix server -- admin@example.com
```

### Demo logins

| Role | Email | Password |
|---|---|---|
| Admin | admin@queueless.app | Admin@123 |
| Staff (Counter 2) | neha@queueless.app | Staff@123 |
| Staff (Counter 1 / 3) | ravi@queueless.app / aman@queueless.app | Staff@123 |
| Customer | rahul@example.com | Customer@123 |

Customers can also create their own account from the login page.
When demo data is loaded, the login page shows a **Fill in** button for each demo account.

### Live demo tip

Each browser tab keeps its own login, so open two tabs: sign in as the **customer** in one
and as **staff (Neha, Counter 2)** in the other. Take an Account Services token as the customer,
then press **Call Next** as staff until that token is called — the customer tab shows
"It's your turn" instantly. Put `/display` on a big screen as the "Now serving" board.

## Production build

```bash
npm run build           # builds client/dist
npm start               # Express serves the API, Socket.IO and the built React app on :5000
```

Set a long random `JWT_SECRET` and `NODE_ENV=production` in production.

## Tests

```bash
npm test                # 23 API tests against a separate queueless_test database
postman collection run postman/QueueLess.postman_collection.json --env-var baseUrl=http://localhost:5000
```

| ID | Scenario | Covered by |
|---|---|---|
| T01 | Login with correct / wrong password | JWT issued; wrong password 401 |
| T02 | Generate token for an open service | Next sequence, WAITING, position + ETA |
| T03 | Double-click Generate Token | One active token; second 409 |
| T04 | Two staff Call Next at the same instant | Different tokens; double-click calls one |
| T05 | Customer ahead cancels | Positions and ETAs shift |
| T06 | Customer JWT calls /api/staff/* | 403; no state change |
| T07 | Complete a token in the wrong state | 409; status unchanged; skip → requeue once |
| T08 | Socket event + resync | `token:called` received; REST returns latest state |
| T09 | Bad input / unknown ids | Clean error; no partial token |
| T10 | Phone, tablet, desktop | Responsive layout, checked in the browser |

> The tests use Node's built-in runner with a small Jest-style `expect` helper:
> the MongoDB 7 driver cannot connect from inside Jest's sandbox.

## How the queue engine works

**Token states** — `WAITING → CALLED → IN_SERVICE → COMPLETED`, plus `CANCELLED` and
`SKIPPED` (no-show, can be requeued once). Every change is a single `findOneAndUpdate`
that also filters on the current status, so an invalid or concurrent change returns **409**.

**Token numbers** — one queue document per service per day; `lastSequence` is taken with an
atomic `$inc`, and `{queueId, sequenceNo}` is a unique index. A partial unique index on
`{userId, serviceId}` (active tokens only) enforces one active token per customer per service.

**Call Next** — first claims the counter atomically (`busy: false → true`), then claims the
oldest `WAITING` token for the counter's active services with one sorted `findOneAndUpdate`.
Two staff can never call the same token, and one counter can never call two.

**Waiting-time estimate** — `ETA ≈ R + (people ahead ÷ active counters) × avg`, where `avg` is
the rolling average of the last 10 completed services and `R` is the shortest remaining time
of services in progress (0 if a counter is free). It is always shown as an estimate.

**Real-time** — the server emits `queue:updated` to everyone and `token:called`,
`token:completed`, `token:skipped`, `token:cancelled` to the customer's private room.
Sockets only notify: screens re-fetch from the REST API, also after every reconnect,
so MongoDB stays the source of truth.

## API

| Method | Endpoint | Purpose | Access |
|---|---|---|---|
| POST | /api/auth/register | Create account | Public |
| POST | /api/auth/login | Verify password, issue JWT | Public |
| GET | /api/auth/me | Current user | User |
| GET | /api/services | Services with waiting counts | User |
| POST | /api/tokens | Generate token | Customer |
| GET | /api/tokens/my | My tokens | Customer |
| GET | /api/tokens/:id | Status, position, ETA | Owner / staff / admin |
| POST | /api/tokens/:id/cancel | Cancel own token | Owner |
| GET | /api/staff/queue | My counter's queue and stats | Staff |
| PATCH | /api/staff/counter | Open / close my counter | Staff |
| POST | /api/staff/queue/call-next | Atomic Call Next | Staff |
| POST | /api/staff/tokens/:id/start · complete · skip · requeue | Token actions | Staff |
| GET | /api/admin/analytics?from&to | Date-range stats | Admin |
| GET | /api/admin/overview | Live counters | Admin |
| GET / POST / PATCH | /api/admin/services | Manage services | Admin |
| GET / POST / PATCH | /api/admin/counters | Manage counters, staff, services | Admin |
| GET / POST | /api/admin/staff | Manage staff | Admin |
| POST | /api/admin/walkin | Kiosk token for a walk-in | Admin |
| GET | /api/admin/audit | Audit log | Admin |
| GET | /api/display | "Now serving" board (no personal data) | Public |

Errors: `400` invalid input · `401` not logged in · `403` wrong role or not yours ·
`404` not found · `409` invalid state or duplicate.

## Project structure

```
queueless-mern/
├── server/
│   ├── src/
│   │   ├── app.js              Express app (routes, security, static client)
│   │   ├── server.js           HTTP + Socket.IO + MongoDB startup
│   │   ├── seed.js             Demo data
│   │   ├── config.js
│   │   ├── models/index.js     Users, Services, Counters, Queues, Tokens, Notifications, AuditLog
│   │   ├── middleware/         JWT auth + roles, error handler
│   │   ├── services/           tokenService (state machine, Call Next), eta, realtime
│   │   ├── resetPassword.js    npm run reset-password (forgotten passwords)
│   │   └── routes/             setup, auth, services, tokens, staff, admin, display
│   └── tests/api.test.js
├── client/
│   └── src/
│       ├── App.jsx, context.jsx (auth, socket, live data), api.js
│       └── pages/              Landing, Login, Customer, Staff, Admin, Display
└── postman/QueueLess.postman_collection.json
```

## Future scope

Mobile app · QR token verification · SMS / WhatsApp alerts · multi-branch support ·
priority-service rules · ML-based ETA prediction · kiosk mode for walk-ins.
