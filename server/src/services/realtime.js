/**
 * Socket.IO layer. Sockets only *notify*; MongoDB stays the source of truth
 * and clients re-fetch through REST (also after a reconnect).
 */
const { Server } = require("socket.io");
const config = require("../config");
const { userFromToken } = require("../middleware/auth");

let io = null;

function initRealtime(httpServer) {
  io = new Server(httpServer, { cors: { origin: config.corsOrigins } });

  // Optional auth: logged-in users join their private room; the public display board connects without a token.
  io.use(async (socket, next) => {
    socket.data.user = await userFromToken(socket.handshake.auth?.token);
    next();
  });

  io.on("connection", (socket) => {
    const u = socket.data.user;
    if (u) {
      socket.join(`user:${u._id}`);
      socket.join(`role:${u.role}`);
    }
  });
  return io;
}

const emitAll = (event, payload = {}) => io?.emit(event, payload);
const emitToUser = (userId, event, payload = {}) => io?.to(`user:${userId}`).emit(event, payload);

/** Broadcast that queue state changed; every client re-fetches what it shows. */
const queueUpdated = (detail = {}) => emitAll("queue:updated", { at: Date.now(), ...detail });

module.exports = { initRealtime, emitAll, emitToUser, queueUpdated, getIO: () => io };
