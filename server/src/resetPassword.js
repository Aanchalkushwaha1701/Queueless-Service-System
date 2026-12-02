/**
 * Reset any account's password from the terminal (e.g. a forgotten admin password).
 * Uses MONGO_URI from server/.env, so it works on local MongoDB or Atlas.
 *
 *   npm run reset-password -- admin@example.com
 *
 * The new password is typed at a hidden prompt, so it never appears on screen or in shell history.
 */
const readline = require("readline");
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const config = require("./config");
const { User } = require("./models");
const v = require("./utils/validate");

// One readline for the whole run, with a queue so no typed or piped line is lost between prompts.
let rl = null;
let closed = false;
const lines = [];
const waiting = [];
function askHidden(question) {
  if (!rl) {
    rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: Boolean(process.stdin.isTTY) });
    rl._writeToOutput = () => {}; // never echo what is typed
    rl.on("line", (line) => (waiting.length ? waiting.shift()(line) : lines.push(line)));
    rl.on("close", () => { closed = true; while (waiting.length) waiting.shift()(""); });
  }
  process.stdout.write(question);
  return new Promise((resolve) => {
    const done = (answer) => { process.stdout.write("\n"); resolve(answer); };
    if (lines.length) done(lines.shift());
    else if (closed) done(""); // input ended (e.g. Ctrl+Z / Ctrl+D): treat as empty
    else waiting.push(done);
  });
}

async function main() {
  const email = (process.argv[2] || "").trim().toLowerCase();
  if (!email) {
    console.log("Usage: npm run reset-password -- <email>");
    process.exit(1);
  }
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 15000 });
  console.log(`Database: ${config.mongoUri.replace(/\/\/[^@]*@/, "//***@")}`);

  const user = await User.findOne({ email, isGuest: false });
  if (!user) {
    const staffLike = await User.find({ role: { $in: ["admin", "staff"] } }).select("email role").lean();
    console.log(`No account with email ${email}.`);
    if (staffLike.length) console.log("Admin / staff accounts:\n" + staffLike.map((u) => `  ${u.role}: ${u.email}`).join("\n"));
    process.exitCode = 1;
    return;
  }

  const password = await askHidden(`New password for ${user.role} ${user.email} (min 8 characters): `);
  const confirm = await askHidden("Type it again: ");
  if (password !== confirm) {
    console.log("Passwords do not match. Nothing changed.");
    process.exitCode = 1;
    return;
  }
  try {
    v.password(password);
  } catch (e) {
    console.log(`${e.message} Nothing changed.`);
    process.exitCode = 1;
    return;
  }
  await User.updateOne({ _id: user._id }, { $set: { passwordHash: await bcrypt.hash(password, config.bcryptRounds) } });
  console.log(`Password updated for ${user.email}. Sign in on the ${user.role[0].toUpperCase() + user.role.slice(1)} tab.`);
}

main()
  .catch((e) => { console.error(e.message); process.exitCode = 1; })
  .finally(() => { rl?.close(); return mongoose.disconnect(); });
