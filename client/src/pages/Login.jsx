import { useEffect, useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../context";

const HOME = { customer: "/customer", staff: "/staff", admin: "/admin" };

// Seeded demo accounts (see server/src/seed.js)
const DEMO = {
  customer: { email: "rahul@example.com", password: "Customer@123" },
  staff: { email: "neha@queueless.app", password: "Staff@123" },
  admin: { email: "admin@queueless.app", password: "Admin@123" },
};

export default function Login() {
  const [params] = useSearchParams();
  const [tab, setTab] = useState(["staff", "admin"].includes(params.get("role")) ? params.get("role") : "customer");
  const [mode, setMode] = useState("login"); // customers can also register
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { user, login } = useAuth();
  const navigate = useNavigate();
  // { needsSetup, demoData } — a fresh install has no admin yet
  const [setup, setSetup] = useState(null);

  useEffect(() => {
    api("/setup/status").then(setSetup).catch(() => setSetup({ needsSetup: false, demoData: false }));
  }, []);

  if (user) return <Navigate to={HOME[user.role]} replace />;
  if (!setup) return <p className="muted" style={{ textAlign: "center", marginTop: "3rem" }}>Loading…</p>;
  if (setup.needsSetup) return <FirstAdmin onDone={(data) => { login(data); navigate("/admin", { replace: true }); }} />;

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const register = tab === "customer" && mode === "register";

  async function submit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const data = register
        ? await api("/auth/register", { method: "POST", body: form })
        : await api("/auth/login", { method: "POST", body: { email: form.email, password: form.password } });
      if (data.user.role !== tab) {
        setError(`This is a ${data.user.role} account. Use the ${data.user.role} tab.`);
        return;
      }
      login(data);
      navigate(HOME[data.user.role], { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ maxWidth: 440, margin: "2rem auto" }}>
      <div className="eyebrow" style={{ textAlign: "center" }}>Welcome to QueueLess</div>
      <h1 style={{ textAlign: "center", marginBottom: "1.5rem" }}>{register ? "Create account" : "Sign in"}</h1>
      <div className="card">
        <div className="tabs">
          {["customer", "staff", "admin"].map((t) => (
            <button key={t} type="button" className={tab === t ? "on" : ""} onClick={() => { setTab(t); setMode("login"); setError(""); }}>
              {t[0].toUpperCase() + t.slice(1)}
            </button>
          ))}
        </div>
        <form onSubmit={submit}>
          {register && (
            <div className="field"><label htmlFor="name">Full name</label><input id="name" autoComplete="name" value={form.name} onChange={set("name")} required maxLength={100} /></div>
          )}
          <div className="field"><label htmlFor="email">Email</label><input id="email" type="email" autoComplete="email" value={form.email} onChange={set("email")} required /></div>
          <div className="field"><label htmlFor="password">Password</label><input id="password" type="password" autoComplete={register ? "new-password" : "current-password"} value={form.password} onChange={set("password")} required minLength={register ? 8 : 1} /></div>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="btn primary" style={{ width: "100%" }} disabled={busy}>{busy ? "Please wait…" : register ? "Create account" : "Sign in"}</button>
        </form>
        {tab === "customer" && (
          <p className="muted small" style={{ marginTop: "1rem", textAlign: "center" }}>
            {register ? "Already have an account? " : "New here? "}
            <button type="button" className="linklike" style={{ background: "none", border: 0, color: "var(--violet)", cursor: "pointer", font: "inherit" }} onClick={() => { setMode(register ? "login" : "register"); setError(""); }}>
              {register ? "Sign in" : "Create an account"}
            </button>
          </p>
        )}
      </div>
      {tab === "staff" && <p className="muted small" style={{ marginTop: "1rem", textAlign: "center" }}>Staff accounts are created by the admin. Ask your admin for your email and password.</p>}
      {setup.demoData && (
        <p className="note demo-logins" style={{ marginTop: "1rem" }}>
          Demo {tab} login: <b>{DEMO[tab].email}</b> / <b>{DEMO[tab].password}</b>{" "}
          <button type="button" onClick={() => { setMode("login"); setForm((f) => ({ ...f, ...DEMO[tab] })); }}>Fill in</button>
        </p>
      )}
    </div>
  );
}

/** First-run setup: create the admin account when the database has none. */
function FirstAdmin({ onDone }) {
  const [form, setForm] = useState({ name: "", email: "", password: "", confirm: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    if (form.password !== form.confirm) return setError("Passwords do not match.");
    setError("");
    setBusy(true);
    try {
      onDone(await api("/setup", { method: "POST", body: { name: form.name, email: form.email, password: form.password } }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ maxWidth: 440, margin: "2rem auto" }}>
      <div className="eyebrow" style={{ textAlign: "center" }}>First-time setup</div>
      <h1 style={{ textAlign: "center", marginBottom: ".5rem" }}>Create admin account</h1>
      <p className="muted" style={{ textAlign: "center", marginBottom: "1.5rem" }}>
        No admin exists yet. This account will add services, counters and staff logins.
      </p>
      <div className="card">
        <form onSubmit={submit}>
          <div className="field"><label htmlFor="ad-name">Full name</label><input id="ad-name" autoComplete="name" value={form.name} onChange={set("name")} required maxLength={100} /></div>
          <div className="field"><label htmlFor="ad-email">Email</label><input id="ad-email" type="email" autoComplete="email" value={form.email} onChange={set("email")} required /></div>
          <div className="field"><label htmlFor="ad-pass">Password</label><input id="ad-pass" type="password" autoComplete="new-password" minLength={8} value={form.password} onChange={set("password")} required /></div>
          <div className="field"><label htmlFor="ad-confirm">Confirm password</label><input id="ad-confirm" type="password" autoComplete="new-password" minLength={8} value={form.confirm} onChange={set("confirm")} required /></div>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="btn primary" style={{ width: "100%" }} disabled={busy}>{busy ? "Please wait…" : "Create admin & continue"}</button>
        </form>
      </div>
    </div>
  );
}
