import { Link } from "react-router-dom";
import { useLive } from "../context";
import { Stat } from "../components/ui";

const STEPS = [
  ["Pick a service", "From any phone, tablet or computer."],
  ["Get a token", "Your token joins an ordered digital queue."],
  ["Track live", "See your position and estimated wait update in real time."],
  ["Get alerted", "You're notified when a counter calls your token."],
  ["Get served", "Staff complete the token and the queue updates for everyone."],
];

const ROLES = [
  ["👤", "Customer", ["Register and log in", "Generate and cancel own tokens", "Track own position and ETA", "Receive turn alerts"]],
  ["🧑‍💼", "Staff / Operator", ["Sees only the assigned counter", "Call Next, Start, Complete", "Mark Skip / No-show", "Cannot edit services or staff"]],
  ["🛠️", "Administrator", ["Create services and counters", "Manage staff and assignments", "Monitor all queues live", "View analytics and reports"]],
];

const COMPARE = [
  ["Long physical lines", "Stand on-site for the whole wait", "Digital token from any device; wait remotely"],
  ["Uncertain waiting time", "No estimate, or a guess by staff", "Estimated wait, refreshed on every change"],
  ["No real-time visibility", "Position visible only on-site", "Live position on the customer dashboard"],
  ["Manual token handling", "Paper slips, verbal calls, disputes", "Unique digital tokens, auditable history"],
  ["Counter coordination", "Manual, causing congestion and idle counters", "Staff console: Call Next, Start, Complete, Skip"],
  ["Reporting", "Manual registers, if any", "Analytics from recorded token timestamps"],
];

const FEATURES = [
  ["⏱️", "Honest wait estimates", "ETA ≈ R + (people ahead ÷ active counters) × rolling average service time. Always shown as an estimate."],
  ["⚛️", "Atomic Call Next", "One atomic MongoDB operation claims the oldest waiting token, so two staff can never call the same person."],
  ["🔁", "Strict token states", "WAITING → CALLED → IN_SERVICE → COMPLETED. Invalid transitions are rejected with 409 Conflict."],
  ["🔐", "Role-based access", "bcrypt passwords, JWT authentication, role middleware, ownership and counter-assignment checks."],
  ["📡", "Real-time updates", "Socket.IO pushes queue changes instantly; MongoDB stays the source of truth."],
  ["📊", "Analytics", "Tokens by service and hour, average wait and service time, cancellations and no-shows."],
];

export default function Landing() {
  const { data } = useLive("/display");
  const counters = data?.counters || [];
  const waiting = data?.services.reduce((a, s) => a + s.waiting, 0) ?? "—";
  const serving = counters.filter((c) => c.current).length;

  return (
    <>
      <section className="hero">
        <div>
          <div className="eyebrow">Smart Digital Queue Management System</div>
          <h1>Smart Queues. <span className="grad">Less Waiting.</span> Better Service.</h1>
          <p className="lead">QueueLess turns a physical line into a managed digital queue. Take a token from any device, watch your live position and estimated wait, and get an alert when it's your turn.</p>
          <div className="row" style={{ marginTop: "1.5rem" }}>
            <Link className="btn primary lg" to="/login">Get a token</Link>
            <Link className="btn lg" to="/login?role=staff">Staff &amp; admin login</Link>
            <Link className="btn ghost lg" to="/display">Live display ↗</Link>
          </div>
          <p className="muted small" style={{ marginTop: "1rem" }}>Works for banks, hospitals, colleges, government offices and service centres.</p>
        </div>
        <div className="card">
          <div className="row between"><h3>Live right now</h3><span className="pill s-OPEN">LIVE</span></div>
          <div className="grid g2" style={{ margin: "1rem 0" }}>
            <Stat value={waiting} label="Waiting" />
            <Stat value={serving} label="At counters" />
          </div>
          <ul className="list">
            {counters.length ? counters.map((c) => (
              <li key={c.id}><span>{c.name}</span><span className="mono">{c.current ? c.current.tokenNumber : <span className="muted">Idle</span>}</span></li>
            )) : <li className="muted">No counters open</li>}
          </ul>
        </div>
      </section>

      <section className="section">
        <h2>How it works</h2>
        <p className="sub">From a physical line to a managed digital queue.</p>
        <div className="flow">
          {STEPS.map(([h, p]) => <div className="card" key={h}><h3>{h}</h3><p className="muted small">{p}</p></div>)}
        </div>
      </section>

      <section className="section">
        <h2>Built for three roles</h2>
        <p className="sub">Each person sees exactly what they need, and nothing they shouldn't.</p>
        <div className="grid g3">
          {ROLES.map(([icon, h, items]) => (
            <div className="card" key={h}><div className="icon">{icon}</div><h3>{h}</h3><ul className="muted small">{items.map((i) => <li key={i}>{i}</li>)}</ul></div>
          ))}
        </div>
      </section>

      <section className="section">
        <h2>Existing system vs QueueLess</h2>
        <p className="sub">What is broken today, and what changes.</p>
        <div className="card table-wrap">
          <table className="cmp">
            <thead><tr><th>Problem area</th><th>Manual system</th><th>QueueLess</th></tr></thead>
            <tbody>{COMPARE.map((r) => <tr key={r[0]}>{r.map((c) => <td key={c}>{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      </section>

      <section className="section">
        <h2>Key features</h2>
        <p className="sub">Designed for correctness under real-world load.</p>
        <div className="grid g3">
          {FEATURES.map(([icon, h, p]) => <div className="card" key={h}><div className="icon">{icon}</div><h3>{h}</h3><p className="muted small">{p}</p></div>)}
        </div>
      </section>

      <section className="section">
        <h2>Technology stack</h2>
        <p className="sub">MERN with a real-time channel.</p>
        <div className="chips">
          {["React.js", "Node.js + Express", "MongoDB + Mongoose", "Socket.IO", "JWT + bcrypt", "Supertest", "Postman", "Git + GitHub"].map((t) => <span className="chip" key={t}>{t}</span>)}
        </div>
      </section>
      <footer className="footer">QueueLess · Smart Queues. Less Waiting. Better Service.</footer>
    </>
  );
}
