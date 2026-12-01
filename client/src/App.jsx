import { useEffect } from "react";
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { useAuth, useSocket } from "./context";
import Landing from "./pages/Landing";
import Login from "./pages/Login";
import Customer from "./pages/Customer";
import Staff from "./pages/Staff";
import Admin from "./pages/Admin";
import Display from "./pages/Display";

const HOME = { customer: "/customer", staff: "/staff", admin: "/admin" };
const HOME_LABEL = { customer: "My queue", staff: "Staff console", admin: "Admin" };

function Protected({ role, children }) {
  const { user, ready } = useAuth();
  const loc = useLocation();
  if (!ready) return <div className="loading">Loading…</div>;
  if (!user) return <Navigate to={`/login${role !== "customer" ? `?role=${role}` : ""}`} replace state={{ from: loc.pathname }} />;
  if (user.role !== role) {
    return (
      <div className="card empty" style={{ maxWidth: 560, margin: "3rem auto" }}>
        <h3>403 · Not allowed</h3>
        <p>You're signed in as {user.role}. This page is for {role}s.</p>
        <Link className="btn" to={HOME[user.role]}>Go to {HOME_LABEL[user.role]}</Link>
      </div>
    );
  }
  return children;
}

export default function App() {
  const { user, logout } = useAuth();
  const { connected } = useSocket();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]); // newer browsers return a Promise here; don't return it

  return (
    <>
      <header className="topbar">
        <Link className="brand" to="/"><span className="logo">Q</span><span>QueueLess</span></Link>
        <nav className="nav">
          <NavLink to="/" end>Home</NavLink>
          <NavLink to="/display">Display board</NavLink>
          {user ? (
            <>
              <NavLink to={HOME[user.role]}>{HOME_LABEL[user.role]}</NavLink>
              <span className="who">{user.name} · {user.role}</span>
              <button className="linklike" onClick={() => { logout(); navigate("/"); }}>Logout</button>
            </>
          ) : (
            <NavLink to="/login">Login</NavLink>
          )}
          <span className={`conn ${connected ? "on" : ""}`} title={connected ? "Live updates connected" : "Reconnecting…"}>{connected ? "Live" : "Offline"}</span>
        </nav>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<Login />} />
          <Route path="/display" element={<Display />} />
          <Route path="/customer" element={<Protected role="customer"><Customer /></Protected>} />
          <Route path="/staff" element={<Protected role="staff"><Staff /></Protected>} />
          <Route path="/admin" element={<Protected role="admin"><Admin /></Protected>} />
          <Route path="*" element={<div className="card empty" style={{ maxWidth: 560, margin: "3rem auto" }}><h3>404 · Page not found</h3><Link className="btn" to="/">Go home</Link></div>} />
        </Routes>
      </main>
    </>
  );
}
