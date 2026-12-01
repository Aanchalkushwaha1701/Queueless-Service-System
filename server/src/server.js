const http = require("http");
const mongoose = require("mongoose");
const config = require("./config");
const app = require("./app");
const { initRealtime } = require("./services/realtime");
const { seed } = require("./seed");
const { Service, User } = require("./models");

async function main() {
  await mongoose.connect(config.mongoUri);
  console.log(`MongoDB connected: ${config.mongoUri.replace(/\/\/[^@]*@/, "//***@")}`);
  await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));

  // A fresh database starts empty: open the web app and create the admin from the UI.
  // Demo data loads only when asked for (SEED_DEMO=true, or `npm run seed`).
  if (config.seedDemo && !(await Service.exists({}))) {
    console.log("Empty database and SEED_DEMO=true: loading demo data…");
    await seed();
  } else if (!(await User.exists({ role: "admin" }))) {
    console.log("No admin yet: open the web app to create the admin account.");
  }

  const server = http.createServer(app);
  initRealtime(server);
  server.listen(config.port, () => console.log(`QueueLess API listening on http://localhost:${config.port}`));

  const shutdown = async () => {
    server.close();
    await mongoose.disconnect();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("Failed to start:", err.message);
  process.exit(1);
});
