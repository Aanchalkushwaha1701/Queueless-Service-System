export const Pill = ({ status, children }) => <span className={`pill s-${status}`}>{children || status}</span>;

export const Stat = ({ value, label, color }) => (
  <div className="stat">
    <div className="v" style={color ? { color } : undefined}>{value}</div>
    <div className="l">{label}</div>
  </div>
);

export const Loading = ({ error }) => (
  <div className="loading">{error ? `Could not load: ${error.message}` : "Loading…"}</div>
);

export const clock = (t) => (t ? new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—");

export function elapsed(t, now = Date.now()) {
  const s = Math.max(0, Math.floor((now - new Date(t).getTime()) / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export const fmtMins = (m) => (m == null ? "—" : `${m} min`);
