import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";
import { api, session, setUnauthorizedHandler } from "./api";

/* ---------------- Toasts ---------------- */
const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const push = useCallback((text, kind = "") => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.text}</div>)}
      </div>
    </ToastCtx.Provider>
  );
}

/** Run an API action, toast errors (with status code) and optionally a success message. */
export function useAction() {
  const toast = useToast();
  return useCallback(async (fn, ok) => {
    try {
      const r = await fn();
      if (ok) toast(typeof ok === "function" ? ok(r) : ok, "ok");
      return r;
    } catch (e) {
      toast((e.status ? `${e.status} · ` : "") + e.message, "err");
      return null;
    }
  }, [toast]);
}

/* ---------------- Auth ---------------- */
const AuthCtx = createContext(null);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }) {
  const [auth, setAuth] = useState(() => session.get());
  const [checked, setChecked] = useState(!session.get());

  const logout = useCallback(() => { session.clear(); setAuth(null); }, []);
  const login = useCallback((data) => { session.set(data); setAuth(data); }, []);

  useEffect(() => { setUnauthorizedHandler(logout); }, [logout]);

  // Validate a stored token on load
  useEffect(() => {
    if (!auth?.token || checked) return;
    api("/auth/me")
      .then(({ user }) => { const next = { ...auth, user }; session.set(next); setAuth(next); })
      .catch(() => logout())
      .finally(() => setChecked(true));
  }, [auth, checked, logout]);

  const value = useMemo(() => ({ user: auth?.user || null, token: auth?.token || null, ready: checked, login, logout }), [auth, checked, login, logout]);
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

/* ---------------- Realtime (Socket.IO) ---------------- */
const SocketCtx = createContext({ socket: null, connected: false });
export const useSocket = () => useContext(SocketCtx);

export function SocketProvider({ children }) {
  const { token } = useAuth();
  const [state, setState] = useState({ socket: null, connected: false });
  useEffect(() => {
    const socket = io({ auth: token ? { token } : {}, transports: ["websocket", "polling"] });
    setState({ socket, connected: socket.connected });
    const on = () => setState({ socket, connected: true });
    const off = () => setState({ socket, connected: false });
    socket.on("connect", on);
    socket.on("disconnect", off);
    return () => { socket.off("connect", on); socket.off("disconnect", off); socket.disconnect(); };
  }, [token]);
  return <SocketCtx.Provider value={state}>{children}</SocketCtx.Provider>;
}

const REFRESH_EVENTS = ["queue:updated", "token:called", "token:completed", "token:cancelled", "token:skipped", "token:requeued", "token:started"];

/**
 * Fetch data over REST and re-fetch whenever the server pushes a queue event,
 * and after every (re)connect so the screen resyncs with MongoDB.
 */
export function useLive(path, { enabled = true } = {}) {
  const { socket } = useSocket();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const inflight = useRef(false);
  const again = useRef(false);

  const reload = useCallback(async () => {
    if (!enabled) return;
    if (inflight.current) { again.current = true; return; }
    inflight.current = true;
    try {
      setData(await api(path));
      setError(null);
    } catch (e) {
      setError(e);
    } finally {
      inflight.current = false;
      if (again.current) { again.current = false; reload(); }
    }
  }, [path, enabled]);

  useEffect(() => { reload(); }, [reload]);

  useEffect(() => {
    if (!socket) return;
    const h = () => reload();
    REFRESH_EVENTS.forEach((e) => socket.on(e, h));
    socket.on("connect", h);
    return () => { REFRESH_EVENTS.forEach((e) => socket.off(e, h)); socket.off("connect", h); };
  }, [socket, reload]);

  return { data, error, reload };
}

/** Re-render every `ms` (for elapsed timers). */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(id); }, [ms]);
  return now;
}
