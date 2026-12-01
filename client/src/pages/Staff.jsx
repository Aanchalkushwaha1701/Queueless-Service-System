import { api } from "../api";
import { useAction, useAuth, useLive, useNow } from "../context";
import { Loading, Pill, Stat, clock, elapsed } from "../components/ui";

// Same table as the server: only valid transitions are enabled.
const ALLOWED = { WAITING: ["CALLED", "CANCELLED"], CALLED: ["IN_SERVICE", "SKIPPED", "CANCELLED"], IN_SERVICE: ["COMPLETED"], SKIPPED: ["WAITING"] };

export default function Staff() {
  const { user } = useAuth();
  const act = useAction();
  const now = useNow();
  const { data, error, reload } = useLive("/staff/queue");

  if (error?.status === 404) {
    return <div className="card empty" style={{ maxWidth: 560, margin: "3rem auto" }}><h3>No counter assigned</h3><p>Ask an administrator to assign you to a counter.</p></div>;
  }
  if (!data) return <Loading error={error} />;

  const { counter, current: cur, waiting, skipped, stats } = data;
  const can = (next) => !!cur && (ALLOWED[cur.status] || []).includes(next);
  const doAction = (op) => act(() => api(`/staff/tokens/${cur.id}/${op}`, { method: "POST" }), (r) => `${r.token.tokenNumber} → ${r.token.status}`).then(reload);
  const callNext = () => act(() => api("/staff/queue/call-next", { method: "POST" })).then((r) => { if (r) reload(); });
  const requeue = (t) => act(() => api(`/staff/tokens/${t.id}/requeue`, { method: "POST" }), `${t.tokenNumber} requeued.`).then(reload);
  const toggle = () => act(() => api("/staff/counter", { method: "PATCH", body: { isOpen: !counter.isOpen } }), counter.isOpen ? "Counter closed." : "Counter opened.").then(reload);

  let hint = "Call the next token to begin.";
  if (cur?.status === "CALLED") hint = `Waiting for ${cur.tokenNumber} to arrive. Start once they're at the counter, or mark Skip if they don't show.`;
  if (cur?.status === "IN_SERVICE") hint = `Only valid transitions are enabled; Start is off because ${cur.tokenNumber} is already IN_SERVICE.`;
  if (!counter.isOpen) hint = "Open the counter to start calling tokens.";

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Staff console</div>
          <h1>{counter.name} · {counter.services.map((s) => s.name).join(", ")}</h1>
          <p className="muted" style={{ margin: 0 }}>Operator: {user.name}</p>
        </div>
        <div className="row">
          <Pill status={counter.isOpen ? "OPEN" : "CLOSED"}>{counter.isOpen ? "COUNTER OPEN" : "COUNTER CLOSED"}</Pill>
          <button className="btn sm" onClick={toggle}>{counter.isOpen ? "Close counter" : "Open counter"}</button>
        </div>
      </div>
      <div className="split">
        <div className="stack">
          <div className="token-card">
            <div className="row between"><span className="eyebrow" style={{ margin: 0 }}>Now serving</span>{cur && <Pill status={cur.status} />}</div>
            <div className="token-no" style={{ margin: ".5rem 0" }}>{cur ? cur.tokenNumber : <span className="muted">—</span>}</div>
            <p className="muted small">
              {cur
                ? `${cur.customerName} · ${cur.serviceName} · ${cur.status === "IN_SERVICE" ? `started ${clock(cur.startedAt)} · ${elapsed(cur.startedAt, now)} elapsed` : `called ${clock(cur.calledAt)} · ${elapsed(cur.calledAt, now)} ago`}`
                : "Counter is free."}
            </p>
            <div className="row">
              <button className="btn primary" disabled={!can("IN_SERVICE")} onClick={() => doAction("start")}>Start</button>
              <button className="btn green" disabled={!can("COMPLETED")} onClick={() => doAction("complete")}>Complete</button>
              <button className="btn amber" disabled={!can("SKIPPED")} onClick={() => doAction("skip")}>Skip / No-show</button>
            </div>
            <p className="muted small" style={{ margin: ".75rem 0 0" }}>{hint}</p>
          </div>
          <div className="card row between">
            <div>
              <div className="eyebrow" style={{ margin: 0 }}>Next eligible</div>
              <div className="mono" style={{ fontSize: "1.8rem", fontWeight: 700 }}>{waiting[0]?.tokenNumber || "—"}</div>
            </div>
            <button className="btn primary lg" disabled={!!cur || !waiting.length || !counter.isOpen} onClick={callNext}>Call Next</button>
          </div>
          <div className="grid g4">
            <Stat value={stats.waiting} label="Waiting" />
            <Stat value={stats.servedToday} label="Served today" />
            <Stat value={stats.avgServiceMins ?? "—"} label="Avg service (min)" />
            <Stat value={stats.skippedToday} label="Skipped" />
          </div>
        </div>
        <div className="stack">
          <div className="card">
            <h3>Waiting queue <span className="muted small">· updates live</span></h3>
            {waiting.length ? (
              <ul className="list">
                {waiting.map((t) => (
                  <li key={t.id}>
                    <span><b className="mono">{t.tokenNumber}</b> <span className="muted small">· {t.customerName} · {t.serviceName}</span></span>
                    <span className="muted small">waiting {Math.max(0, Math.round((now - new Date(t.createdAt)) / 60000))}m</span>
                  </li>
                ))}
              </ul>
            ) : <p className="muted small" style={{ margin: 0 }}>Queue is empty.</p>}
          </div>
          {skipped.length > 0 && (
            <div className="card">
              <h3>Skipped / no-show today</h3>
              <ul className="list">
                {skipped.map((t) => (
                  <li key={t.id}>
                    <span><b className="mono">{t.tokenNumber}</b> <span className="muted small">· {t.customerName}</span></span>
                    {t.requeued ? <span className="muted small">already requeued</span> : <button className="btn sm" onClick={() => requeue(t)}>Requeue</button>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
