import { useState } from "react";
import { api } from "../api";
import { useAction, useLive } from "../context";
import { Loading, Pill, Stat } from "../components/ui";

const TABS = ["overview", "services", "counters", "staff", "audit"];
const COLORS = ["var(--violet)", "var(--cyan)", "var(--green)", "var(--amber)", "var(--red)"];
const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function Overview() {
  const act = useAction();
  const [range, setRange] = useState("today");
  const [custom, setCustom] = useState({ from: isoDay(new Date()), to: isoDay(new Date()) });
  const today = new Date();
  const week = new Date(Date.now() - 6 * 86400000);
  const q = range === "today" ? "" : range === "7d" ? `?from=${isoDay(week)}&to=${isoDay(today)}` : `?from=${custom.from}&to=${custom.to}`;
  const analytics = useLive(`/admin/analytics${q}`);
  const overview = useLive("/admin/overview");
  const services = useLive("/services");
  const [walkSvc, setWalkSvc] = useState("");

  if (!analytics.data || !overview.data || !services.data) return <Loading error={analytics.error || overview.error || services.error} />;
  const A = analytics.data;
  const max = Math.max(1, ...A.byService.map((b) => b.count));
  const maxHour = Math.max(1, ...A.byHour.map((h) => h.count));
  const active = services.data.services.filter((s) => s.isActive);
  const walkIn = (e) => {
    e.preventDefault();
    const serviceId = walkSvc || active[0]?.id;
    if (serviceId) act(() => api("/admin/walkin", { method: "POST", body: { serviceId } }), (r) => `Walk-in token ${r.token.tokenNumber} issued.`);
  };

  return (
    <>
      <div className="row" style={{ marginBottom: "1rem" }}>
        {[["today", "Today"], ["7d", "7 days"], ["custom", "Custom"]].map(([k, l]) => (
          <button key={k} className={`chip ${range === k ? "on" : ""}`} onClick={() => setRange(k)}>{l}</button>
        ))}
        {range === "custom" && (
          <>
            <input type="date" aria-label="From" style={{ width: "auto" }} value={custom.from} max={custom.to} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} />
            <input type="date" aria-label="To" style={{ width: "auto" }} value={custom.to} min={custom.from} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} />
          </>
        )}
      </div>
      <div className="grid g5" style={{ marginBottom: "1rem" }}>
        <Stat value={A.total} label="Total tokens" />
        <Stat value={A.byStatus.WAITING} label="Waiting" color="var(--cyan)" />
        <Stat value={A.byStatus.COMPLETED} label="Completed" color="var(--green)" />
        <Stat value={A.byStatus.CANCELLED} label="Cancelled" color="var(--red)" />
        <Stat value={A.byStatus.SKIPPED} label="Skipped" color="#fb923c" />
      </div>
      <div className="split">
        <div className="stack">
          <div className="card">
            <h3>Tokens by service</h3>
            {A.byService.map((b, i) => (
              <div className="bar-row" key={b.serviceId}>
                <span>{b.name}</span>
                <div className="bar"><div style={{ width: `${(b.count / max) * 100}%`, background: COLORS[i % COLORS.length] }} /></div>
                <b className="mono">{b.count}</b>
              </div>
            ))}
            <div className="grid g2" style={{ marginTop: "1rem" }}>
              <Stat value={A.avgWaitMins == null ? "—" : `${A.avgWaitMins} min`} label="Avg wait before call" />
              <Stat value={A.avgServiceMins == null ? "—" : `${A.avgServiceMins} min`} label="Avg service time" />
            </div>
          </div>
          <div className="card">
            <h3>Tokens by hour</h3>
            {A.byHour.length ? (
              <div className="hours">
                {A.byHour.map((h) => (
                  <div key={h.hour} title={`${h.count} tokens`}>
                    <span style={{ height: `${(h.count / maxHour) * 85}%` }} />
                    <span>{String(h.hour).padStart(2, "0")}</span>
                  </div>
                ))}
              </div>
            ) : <p className="muted small">No tokens in this range.</p>}
          </div>
        </div>
        <div className="stack">
          <div className="card">
            <h3>Live counters</h3>
            <ul className="list">
              {overview.data.counters.map((c) => (
                <li key={c.id}>
                  <span><b>{c.name}</b> <span className="muted small">· {c.staffName || "no staff"}</span></span>
                  <span>{c.isOpen ? (c.current ? <><span className="mono">{c.current.tokenNumber}</span> <Pill status={c.current.status} /></> : <span className="muted small">Idle</span>) : <Pill status="CLOSED" />}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="card">
            <h3>Issue walk-in token (kiosk)</h3>
            <form className="row" style={{ alignItems: "flex-end" }} onSubmit={walkIn}>
              <div style={{ flex: 1, minWidth: 160 }}>
                <label htmlFor="walk-svc">Service</label>
                <select id="walk-svc" value={walkSvc || active[0]?.id || ""} onChange={(e) => setWalkSvc(e.target.value)}>
                  {active.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
              <button className="btn primary" disabled={!active.length}>Issue token</button>
            </form>
          </div>
        </div>
      </div>
    </>
  );
}

function Services() {
  const act = useAction();
  const { data, error, reload } = useLive("/admin/services");
  const [form, setForm] = useState({ name: "", code: "", avgServiceMins: 5 });
  const [edit, setEdit] = useState(null); // { id, name } while renaming a service
  if (!data) return <Loading error={error} />;
  const rename = async (e, s) => {
    e.preventDefault();
    const name = edit.name.trim();
    if (!name || name === s.name) return setEdit(null);
    const r = await act(() => api(`/admin/services/${s.id}`, { method: "PATCH", body: { name } }), `Renamed to ${name}.`);
    if (r) { setEdit(null); reload(); }
  };
  const add = async (e) => {
    e.preventDefault();
    const r = await act(() => api("/admin/services", { method: "POST", body: { ...form, avgServiceMins: Number(form.avgServiceMins) } }), (x) => `${x.service.name} added.`);
    if (r) { setForm({ name: "", code: "", avgServiceMins: 5 }); reload(); }
  };
  const toggle = (s) => act(() => api(`/admin/services/${s.id}`, { method: "PATCH", body: { isActive: !s.isActive } }), `${s.name} ${s.isActive ? "paused" : "activated"}.`).then(reload);
  return (
    <div className="split">
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Code</th><th>Service</th><th>Avg (min)</th><th>Waiting</th><th>Counters</th><th>Status</th><th /></tr></thead>
          <tbody>
            {data.services.map((s) => (
              <tr key={s.id}>
                <td className="mono">{s.code}</td>
                <td>
                  {edit?.id === s.id ? (
                    <form className="row" style={{ flexWrap: "nowrap", gap: ".4rem" }} onSubmit={(e) => rename(e, s)}>
                      <input aria-label={`New name for ${s.name}`} value={edit.name} maxLength={100} required autoFocus
                        onChange={(e) => setEdit({ ...edit, name: e.target.value })}
                        onKeyDown={(e) => e.key === "Escape" && setEdit(null)} style={{ minWidth: 140 }} />
                      <button className="btn sm primary">Save</button>
                      <button type="button" className="btn sm" onClick={() => setEdit(null)}>Cancel</button>
                    </form>
                  ) : (
                    <span className="row" style={{ flexWrap: "nowrap", gap: ".4rem" }}>
                      {s.name}
                      <button className="btn sm" aria-label={`Edit name of ${s.name}`} title="Edit name" onClick={() => setEdit({ id: s.id, name: s.name })}>✎ Edit</button>
                    </span>
                  )}
                </td><td title="Rolling average of recent services">{s.rollingAvgMins}</td><td>{s.waiting}</td><td>{s.counters}</td>
                <td><Pill status={s.isActive ? "OPEN" : "CLOSED"}>{s.isActive ? "ACTIVE" : "PAUSED"}</Pill></td>
                <td><button className="btn sm" onClick={() => toggle(s)}>{s.isActive ? "Pause" : "Activate"}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card">
        <h3>Add service</h3>
        <form onSubmit={add}>
          <div className="field"><label htmlFor="sv-name">Name</label><input id="sv-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Card Services" required /></div>
          <div className="grid g2">
            <div className="field"><label htmlFor="sv-code">Code (1 letter)</label><input id="sv-code" maxLength={1} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder="E" required /></div>
            <div className="field"><label htmlFor="sv-avg">Avg service (min)</label><input id="sv-avg" type="number" min={1} max={120} value={form.avgServiceMins} onChange={(e) => setForm({ ...form, avgServiceMins: e.target.value })} required /></div>
          </div>
          <button className="btn primary" style={{ width: "100%" }}>+ Add service</button>
        </form>
      </div>
    </div>
  );
}

function Counters() {
  const act = useAction();
  const counters = useLive("/admin/overview");
  const staff = useLive("/admin/staff");
  const services = useLive("/services");
  const [edit, setEdit] = useState(null); // { id, name } while renaming a counter
  if (!counters.data || !staff.data || !services.data) return <Loading error={counters.error || staff.error || services.error} />;
  const rename = async (e, c) => {
    e.preventDefault();
    const name = edit.name.trim();
    if (!name || name === c.name) return setEdit(null);
    const r = await act(() => api(`/admin/counters/${c.id}`, { method: "PATCH", body: { name } }), `Renamed to ${name}.`);
    if (r) { setEdit(null); counters.reload(); staff.reload(); }
  };
  const patch = (c, body, msg) => act(() => api(`/admin/counters/${c.id}`, { method: "PATCH", body }), msg).then(() => { counters.reload(); staff.reload(); });
  const toggleSvc = (c, sid) => {
    const ids = c.serviceIds.includes(sid) ? c.serviceIds.filter((x) => x !== sid) : [...c.serviceIds, sid];
    patch(c, { serviceIds: ids });
  };
  return (
    <div className="card table-wrap">
      <table>
        <thead><tr><th>Counter</th><th>Staff</th><th>Services</th><th>Status</th><th /></tr></thead>
        <tbody>
          {counters.data.counters.map((c) => (
            <tr key={c.id}>
              <td style={{ minWidth: 150 }}>
                {edit?.id === c.id ? (
                  <form className="row" style={{ flexWrap: "nowrap", gap: ".4rem" }} onSubmit={(e) => rename(e, c)}>
                    <input aria-label={`New name for ${c.name}`} value={edit.name} maxLength={60} required autoFocus
                      onChange={(e) => setEdit({ ...edit, name: e.target.value })}
                      onKeyDown={(e) => e.key === "Escape" && setEdit(null)} style={{ minWidth: 110 }} />
                    <button className="btn sm primary">Save</button>
                    <button type="button" className="btn sm" onClick={() => setEdit(null)}>Cancel</button>
                  </form>
                ) : (
                  <span className="row" style={{ flexWrap: "nowrap", gap: ".4rem" }}>
                    <b>{c.name}</b>
                    <button className="btn sm" aria-label={`Edit name of ${c.name}`} title="Edit name" onClick={() => setEdit({ id: c.id, name: c.name })}>✎ Edit</button>
                  </span>
                )}
                {c.current && <div className="mono small muted">{c.current.tokenNumber}</div>}
              </td>
              <td style={{ minWidth: 160 }}>
                <select aria-label={`Staff for ${c.name}`} value={c.staffId || ""} onChange={(e) => patch(c, { staffId: e.target.value || null }, "Staff assignment updated.")}>
                  <option value="">— none —</option>
                  {staff.data.staff.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              </td>
              <td><div className="chips">{services.data.services.map((s) => (
                <button key={s.id} className={`chip ${c.serviceIds.includes(s.id) ? "on" : ""}`} onClick={() => toggleSvc(c, s.id)}>{s.code} · {s.name}</button>
              ))}</div></td>
              <td><Pill status={c.isOpen ? "OPEN" : "CLOSED"} /></td>
              <td><button className="btn sm" onClick={() => patch(c, { isOpen: !c.isOpen }, `${c.name} ${c.isOpen ? "closed" : "opened"}.`)}>{c.isOpen ? "Close" : "Open"}</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="btn sm" style={{ marginTop: "1rem" }} onClick={() => act(() => api("/admin/counters", { method: "POST", body: {} }), (r) => `${r.counter.name} added.`).then(counters.reload)}>+ Add counter</button>
    </div>
  );
}

function StaffTab() {
  const act = useAction();
  const { data, error, reload } = useLive("/admin/staff");
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  if (!data) return <Loading error={error} />;
  const add = async (e) => {
    e.preventDefault();
    const r = await act(() => api("/admin/staff", { method: "POST", body: form }), (x) => `${x.staff.name} added. They sign in on the Staff tab with ${x.staff.email}.`);
    if (r) { setForm({ name: "", email: "", password: "" }); reload(); }
  };
  return (
    <div className="split">
      <div className="card">
        <h3>Staff</h3>
        <ul className="list">
          {data.staff.map((u) => (
            <li key={u.id}><span><b>{u.name}</b><br /><span className="muted small">{u.email}</span></span><span className="muted small">{u.counterName || "Unassigned"}</span></li>
          ))}
        </ul>
      </div>
      <div className="card">
        <h3>Add staff member</h3>
        <form onSubmit={add}>
          <div className="field"><label htmlFor="st-name">Name</label><input id="st-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></div>
          <div className="field"><label htmlFor="st-email">Email</label><input id="st-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></div>
          <div className="field"><label htmlFor="st-pass">Password (min 8 characters)</label><input id="st-pass" type="text" minLength={8} autoComplete="off" spellCheck={false} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required /></div>
          <button className="btn primary" style={{ width: "100%" }}>Add staff</button>
        </form>
        <p className="muted small" style={{ marginTop: ".75rem" }}>Share this email and password with the staff member, then assign them to a counter from the Counters tab.</p>
      </div>
    </div>
  );
}

function Audit() {
  const { data, error } = useLive("/admin/audit");
  if (!data) return <Loading error={error} />;
  return (
    <div className="card table-wrap">
      <table>
        <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Token</th><th>Detail</th></tr></thead>
        <tbody>
          {data.logs.length ? data.logs.map((l) => (
            <tr key={l.id}>
              <td className="mono small">{new Date(l.at).toLocaleTimeString()}</td><td>{l.actor}</td>
              <td><span className="pill s-WAITING">{l.action}</span></td><td className="mono">{l.tokenNumber}</td><td className="muted small">{l.detail}</td>
            </tr>
          )) : <tr><td colSpan={5} className="empty">No actions yet.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

/** Checklist for a fresh install: services → counters → staff → assign. Hidden once all are done. */
function GettingStarted({ go }) {
  const services = useLive("/admin/services");
  const counters = useLive("/admin/counters");
  const staff = useLive("/admin/staff");
  if (!services.data || !counters.data || !staff.data) return null;
  const steps = [
    ["services", "Add a service", services.data.services.length > 0],
    ["counters", "Add a counter and pick its services", counters.data.counters.some((c) => c.serviceIds.length)],
    ["staff", "Create a staff login (email + password)", staff.data.staff.length > 0],
    ["counters", "Assign staff to a counter and open it", counters.data.counters.some((c) => c.staffId && c.isOpen)],
  ];
  if (steps.every((x) => x[2])) return null;
  return (
    <div className="card" style={{ marginBottom: "1rem" }}>
      <h3>Getting started</h3>
      <ol style={{ margin: 0, paddingLeft: "1.25rem", lineHeight: 2 }}>
        {steps.map(([t, label, ok], i) => (
          <li key={i} style={ok ? { textDecoration: "line-through", opacity: 0.6 } : undefined}>
            {ok ? label : <button type="button" className="linklike" style={{ background: "none", border: 0, padding: 0, color: "var(--violet)", cursor: "pointer", font: "inherit" }} onClick={() => go(t)}>{label}</button>}
          </li>
        ))}
      </ol>
    </div>
  );
}

export default function Admin() {
  const [tab, setTab] = useState("overview");
  const View = { overview: Overview, services: Services, counters: Counters, staff: StaffTab, audit: Audit }[tab];
  return (
    <>
      <div className="page-head">
        <div><div className="eyebrow">Admin console</div><h1>Operations overview</h1><p className="muted" style={{ margin: 0 }}>City Branch · all services</p></div>
      </div>
      <div className="tabs" style={{ maxWidth: 640 }}>
        {TABS.map((t) => <button key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>{t[0].toUpperCase() + t.slice(1)}</button>)}
      </div>
      <GettingStarted go={setTab} />
      <View />
    </>
  );
}
