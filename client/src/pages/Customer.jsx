import { useEffect, useState } from "react";
import { api } from "../api";
import { useAction, useAuth, useLive, useNow, useSocket, useToast } from "../context";
import { Loading, Pill, Stat, clock, elapsed } from "../components/ui";

const STATUS_TEXT = { WAITING: "Waiting", CALLED: "It's your turn", IN_SERVICE: "Being served", COMPLETED: "Completed", CANCELLED: "Cancelled", SKIPPED: "Missed turn" };
const OPEN = ["WAITING", "CALLED", "IN_SERVICE"];

function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.25].forEach((d) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 880; o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.15, ctx.currentTime + d);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + d + 0.2);
      o.start(ctx.currentTime + d); o.stop(ctx.currentTime + d + 0.2);
    });
  } catch { /* audio unavailable */ }
}

function TokenCard({ t, onCancel, now }) {
  const q = t.queue;
  const canCancel = t.status === "WAITING" || t.status === "CALLED";
  return (
    <div className={`token-card ${t.status === "CALLED" ? "called" : ""}`}>
      <div className="row between"><span className="eyebrow" style={{ margin: 0 }}>Your token</span><Pill status={t.status} /></div>
      <div className="row between" style={{ marginTop: ".5rem", alignItems: "flex-end" }}>
        <div className="token-no">{t.tokenNumber}</div>
        <div className="muted small" style={{ textAlign: "right" }}>{t.serviceName}<br />Issued {clock(t.createdAt)}</div>
      </div>
      <div style={{ fontWeight: 700, marginTop: ".5rem" }}>{STATUS_TEXT[t.status]}</div>

      {t.status === "WAITING" && q && (
        <>
          <div className="grid g3" style={{ marginTop: "1.25rem" }}>
            <Stat value={q.ahead} label="People ahead" />
            <Stat value={`#${q.position}`} label="Position" />
            <Stat value={q.etaMins == null ? "—" : q.etaMins < 1 ? "<1m" : `~${q.etaMins}m`} label="Est. wait" />
          </div>
          <div className="progress"><div style={{ width: `${Math.round(((q.totalWaiting - q.ahead) / (q.totalWaiting + 1)) * 100)}%` }} /></div>
          <p className="muted small">
            {q.etaMins == null
              ? "No counter is open for this service yet."
              : `${q.activeCounters} counter${q.activeCounters > 1 ? "s" : ""} active · avg ${q.avgServiceMins} min per customer. ETA is an estimate, not a guarantee.`}
          </p>
        </>
      )}
      {t.status === "CALLED" && (
        <>
          <p style={{ fontSize: "1.2rem", marginTop: "1rem" }}>Please go to <b>{t.counterName}</b> now.</p>
          <p className="muted small">Called at {clock(t.calledAt)} · if you don't arrive, the token may be marked as no-show.</p>
        </>
      )}
      {t.status === "IN_SERVICE" && <p style={{ marginTop: "1rem" }}>Being served at <b>{t.counterName}</b> · {elapsed(t.startedAt, now)} elapsed</p>}
      {t.status === "SKIPPED" && <p className="muted" style={{ marginTop: "1rem" }}>You missed your turn. Please speak to staff — they can requeue your token once.</p>}
      {canCancel && <button className="btn red sm" style={{ marginTop: ".75rem" }} onClick={() => onCancel(t)}>Cancel token</button>}
    </div>
  );
}

export default function Customer() {
  const { user } = useAuth();
  const { socket } = useSocket();
  const toast = useToast();
  const act = useAction();
  const now = useNow();
  const mine = useLive("/tokens/my");
  const services = useLive("/services");
  const [notifyPerm, setNotifyPerm] = useState(() => (window.Notification ? Notification.permission : "unsupported"));

  // Turn alert pushed over Socket.IO to this user's private room
  useEffect(() => {
    if (!socket) return;
    const onCalled = (e) => {
      beep();
      toast(`🔔 ${e.tokenNumber}: please go to ${e.counter}`, "ok");
      try { if (window.Notification && Notification.permission === "granted") new Notification("QueueLess: it's your turn", { body: `${e.tokenNumber} — please go to ${e.counter}` }); } catch { /* ignore */ }
    };
    const onDone = (e) => toast(`${e.tokenNumber} completed. Thank you!`, "ok");
    const onSkip = (e) => toast(`${e.tokenNumber} was marked as no-show.`, "err");
    socket.on("token:called", onCalled);
    socket.on("token:completed", onDone);
    socket.on("token:skipped", onSkip);
    return () => { socket.off("token:called", onCalled); socket.off("token:completed", onDone); socket.off("token:skipped", onSkip); };
  }, [socket, toast]);

  const tokens = mine.data?.tokens || [];
  if (!mine.data || !services.data) return <Loading error={mine.error || services.error} />;

  const active = tokens.filter((t) => [...OPEN, "SKIPPED"].includes(t.status) && !(t.status === "SKIPPED" && t.requeued));
  const history = tokens.filter((t) => !active.includes(t));
  const called = tokens.find((t) => t.status === "CALLED");
  const hr = new Date().getHours();
  const greet = hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Good evening";

  const join = (s) => act(() => api("/tokens", { method: "POST", body: { serviceId: s.id } }), (r) => `Token ${r.token.tokenNumber} generated.`).then(() => { mine.reload(); services.reload(); });
  const cancel = (t) => {
    if (!window.confirm(`Cancel ${t.tokenNumber}? You'll lose your place in the queue.`)) return;
    act(() => api(`/tokens/${t.id}/cancel`, { method: "POST" }), "Token cancelled.").then(mine.reload);
  };

  return (
    <>
      {called && <div className="alert-banner" style={{ margin: "-1rem 0 1.5rem", borderRadius: 12 }}>🔔 It's your turn! Token {called.tokenNumber} — please go to {called.counterName}.</div>}
      <div className="page-head">
        <div>
          <div className="eyebrow">Customer portal</div>
          <h1>{greet}, {user.name.split(" ")[0]}</h1>
          <p className="muted" style={{ margin: 0 }}>Here is your live queue status.</p>
        </div>
        {notifyPerm === "default" && <button className="btn sm" onClick={() => Notification.requestPermission().then(setNotifyPerm)}>🔔 Enable turn alerts</button>}
      </div>
      <div className="split">
        <div className="stack">
          {active.length ? active.map((t) => <TokenCard key={t.id} t={t} onCancel={cancel} now={now} />) : (
            <div className="card empty"><h3>No active token</h3><p>Pick a service to join its queue.</p></div>
          )}
          <div className="card">
            <h3>Recent token history</h3>
            {history.length ? (
              <ul className="list">
                {history.slice(0, 10).map((t) => (
                  <li key={t.id}>
                    <span><b className="mono">{t.tokenNumber}</b> <span className="muted small">· {t.serviceName} · {new Date(t.createdAt).toLocaleDateString([], { day: "2-digit", month: "short" })}</span></span>
                    <Pill status={t.status} />
                  </li>
                ))}
              </ul>
            ) : <p className="muted small" style={{ margin: 0 }}>Completed and cancelled tokens will appear here.</p>}
          </div>
        </div>
        <div className="card">
          <h3>Available services</h3>
          <ul className="list">
            {services.data.services.map((s) => {
              const has = tokens.some((t) => t.serviceId === s.id && OPEN.includes(t.status));
              return (
                <li key={s.id}>
                  <span><b>{s.name}</b><br /><span className="muted small">{s.isActive ? `${s.waiting} waiting · ${s.openCounters} counter${s.openCounters === 1 ? "" : "s"} open` : "Closed"}</span></span>
                  {s.isActive
                    ? <button className={`btn sm ${has ? "" : "primary"}`} disabled={has} onClick={() => join(s)}>{has ? "Joined" : "Join"}</button>
                    : <Pill status="CLOSED" />}
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </>
  );
}
