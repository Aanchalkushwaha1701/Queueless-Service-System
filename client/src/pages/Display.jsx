import { useLive, useNow } from "../context";
import { Loading, Pill } from "../components/ui";

export default function Display() {
  const { data, error } = useLive("/display");
  const now = useNow();
  if (!data) return <Loading error={error} />;
  return (
    <>
      <div className="page-head">
        <div><div className="eyebrow">Live display board</div><h1>Now serving</h1></div>
        <div className="mono" style={{ fontSize: "1.6rem" }}>{new Date(now).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</div>
      </div>
      <div className="board">
        {data.counters.length ? data.counters.map((c) => (
          <div key={c.id} className={`card ${c.current?.status === "CALLED" ? "token-card called" : ""}`}>
            <div className="muted">{c.name}</div>
            <div className="num">{c.current ? c.current.tokenNumber : "—"}</div>
            <div>{c.current ? <Pill status={c.current.status} /> : <span className="muted small">Idle</span>}</div>
          </div>
        )) : <div className="card empty">No counters open.</div>}
      </div>
      <div className="section" style={{ marginTop: "2rem" }}>
        <h2>Up next</h2>
        <div className="grid g4">
          {data.services.map((s) => (
            <div className="card" key={s.id}>
              <h3>{s.name}</h3>
              <div className="chips">{s.next.length ? s.next.map((n) => <span className="chip mono" key={n}>{n}</span>) : <span className="muted small">No one waiting</span>}</div>
              <p className="muted small" style={{ margin: ".75rem 0 0" }}>{s.waiting} waiting</p>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
