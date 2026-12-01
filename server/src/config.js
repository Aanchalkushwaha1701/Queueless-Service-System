require("dotenv").config({ quiet: true });

// Some networks' DNS cannot resolve MongoDB Atlas "mongodb+srv" records (querySrv ECONNREFUSED).
// DNS_SERVERS=8.8.8.8,1.1.1.1 makes Node use those resolvers instead.
if (process.env.DNS_SERVERS) {
  require("dns").setServers(process.env.DNS_SERVERS.split(",").map((s) => s.trim()).filter(Boolean));
}

const env = process.env.NODE_ENV || "development";

let jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret) {
  if (env === "production") throw new Error("JWT_SECRET must be set in production");
  jwtSecret = "dev-only-secret-change-me";
}

module.exports = {
  env,
  isTest: env === "test",
  port: Number(process.env.PORT) || 5000,
  mongoUri: process.env.MONGO_URI || "mongodb://127.0.0.1:27017/queueless",
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "8h",
  corsOrigins: (process.env.CORS_ORIGINS || "http://localhost:5180").split(",").map((s) => s.trim()),
  seedDemo: process.env.SEED_DEMO === "true",
  bcryptRounds: Number(process.env.BCRYPT_ROUNDS) || 10,
};
