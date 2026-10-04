import { useState } from "react";
import { Navigate, Route, Routes, Link, useLocation, useNavigate } from "react-router-dom";
import { getApiErrorMessage, requestPasswordReset, resetPassword } from "./api/authApi";
import { useAuth } from "./context/useAuth";
import CourseOfferingListPage from "./pages/CourseOfferingListPage";
import CourseOfferingFormPage from "./pages/CourseOfferingFormPage";
import CourseOfferingDetailPage from "./pages/CourseOfferingDetailPage";
import AcademicTermsPage from "./pages/AcademicTermsPage";
import CourseCataloguePage from "./pages/CourseCataloguePage";
import AdvisingStudentsPage from "./pages/AdvisingStudentsPage";
import AcademicHistoryPage from "./pages/AcademicHistoryPage";
import WalletPage from "./pages/WalletPage";
import CoordinatorStudentsPage from "./pages/CoordinatorStudentsPage";
import SchedulePage from "./pages/SchedulePage";
import ThemeToggle from "./pages/ThemeToggle";
import WorkspaceSidebar from "./pages/WorkspaceSidebar";
import "./App.css";
import "./pages/courseOffering.css";

function BrandMark() {
  return <span className="brand-mark" aria-hidden="true"><span>U</span></span>;
}

function AuthLayout({ children, title, description, step }) {
  return (
    <main className="auth-shell">
      <div className="auth-theme-control"><ThemeToggle /></div>
      <section className="auth-visual" aria-label="University Schedule Management System">
        <div className="visual-topline"><BrandMark /><span>University Schedule<br />Management System</span></div>
        <div className="visual-copy">
          <p className="kicker">GUC · ONE CAMPUS VIEW</p>
          <h1>Make room for<br /><em>what matters.</em></h1>
          <p>Schedules, courses, and campus access gathered in one calm place.</p>
        </div>
        <div className="schedule-preview" aria-hidden="true">
          <div className="preview-bar"><span>My schedule</span><span>Week 04</span></div>
          <div className="preview-grid">
            <span>08:00</span><i /><i /><i /><span>10:00</span><b /><i /><i /><span>12:00</span><i /><b /><i />
          </div>
        </div>
        <div className="visual-footer"><span className="status-dot" /> Secure access for every GUC role</div>
      </section>
      <section className="auth-area">
        <div className="auth-card">
          <div className="mobile-brand"><BrandMark /><span>University Schedule</span></div>
          <div className="step-label">{step}</div>
          <h2>{title}</h2>
          <p className="form-description">{description}</p>
          {children}
        </div>
      </section>
    </main>
  );
}

function Feedback({ message, type = "error" }) {
  return message ? <p className={`feedback feedback-${type}`} role="status">{message}</p> : null;
}

function LoginPage() {
  const { login, isAuthenticated } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: "", password: "" });
  const [message, setMessage] = useState(location.state?.message || "");
  const [loading, setLoading] = useState(false);

  if (isAuthenticated) return <Navigate to="/home" replace />;

  const update = (event) => setForm({ ...form, [event.target.name]: event.target.value });
  const handleSubmit = async (event) => {
    event.preventDefault();
    setMessage("");
    setLoading(true);
    try {
      await login(form.email, form.password);
      navigate("/home", { replace: true });
    } catch (error) {
      setMessage(getApiErrorMessage(error, "Unable to log in. Please check your details."));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout step="01 / ACCESS" title="Welcome back." description="Sign in with your GUC credentials to continue.">
      <form className="auth-form" onSubmit={handleSubmit}>
        <label htmlFor="email">GUC email <span className="required-marker" aria-hidden="true">*</span></label>
        <input id="email" name="email" type="email" autoComplete="email" placeholder="name@student.guc.edu.eg" value={form.email} onChange={update} required />
        <label htmlFor="password">Password <span className="required-marker" aria-hidden="true">*</span></label>
        <input id="password" name="password" type="password" autoComplete="current-password" placeholder="Enter your password" value={form.password} onChange={update} required />
        <button className="primary-button" type="submit" disabled={loading}>{loading ? "Logging in..." : "Log in"}<span aria-hidden="true">→</span></button>
      </form>
      <Feedback message={message} />
      <Link className="text-link centered-link" to="/forgot-password">Forgot password?</Link>
    </AuthLayout>
  );
}

function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setMessage("");
    setLoading(true);
    try {
      await requestPasswordReset(email);
      navigate("/reset-password", { state: { email } });
    } catch (error) {
      setMessage(getApiErrorMessage(error, "Unable to request a password reset."));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout step="02 / RECOVERY" title="Reset access." description="We will send a one-time code to your GUC email.">
      <form className="auth-form" onSubmit={handleSubmit}>
        <label htmlFor="reset-email">GUC email</label>
        <input id="reset-email" type="email" autoComplete="email" placeholder="name@student.guc.edu.eg" value={email} onChange={(event) => setEmail(event.target.value)} required />
        <button className="primary-button" type="submit" disabled={loading}>{loading ? "Sending OTP..." : "Send OTP"}<span aria-hidden="true">→</span></button>
      </form>
      <Feedback message={message} />
      <Link className="text-link centered-link" to="/login">Back to login</Link>
    </AuthLayout>
  );
}

function ResetPasswordPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: location.state?.email || "", otp: "", newPassword: "", confirmPassword: "" });
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);

  const update = (event) => setForm({ ...form, [event.target.name]: event.target.value });
  const handleSubmit = async (event) => {
    event.preventDefault();
    if (form.newPassword !== form.confirmPassword) {
      setMessage("Passwords do not match.");
      return;
    }
    setMessage("");
    setLoading(true);
    try {
      await resetPassword(form.email, form.otp, form.newPassword);
      setSuccess(true);
    } catch (error) {
      setMessage(getApiErrorMessage(error, "Unable to reset your password."));
    } finally {
      setLoading(false);
    }
  };

  if (success) {
    return (
      <AuthLayout step="03 / COMPLETE" title="You are all set." description="Your password has been updated successfully.">
        <div className="success-panel"><span className="success-icon">✓</span><p>You can now sign in with your new password.</p></div>
        <button className="primary-button" type="button" onClick={() => navigate("/login", { replace: true, state: { message: "Password reset successful. You can now log in." } })}>Return to login <span aria-hidden="true">→</span></button>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout step="03 / VERIFY" title="Enter your code." description="Use the six-digit OTP from your GUC email, then choose a new password.">
      <form className="auth-form" onSubmit={handleSubmit}>
        <label htmlFor="otp">One-time password</label>
        <input id="otp" name="otp" inputMode="numeric" pattern="[0-9]{6}" maxLength="6" placeholder="000000" value={form.otp} onChange={update} required />
        <label htmlFor="new-password">New password</label>
        <input id="new-password" name="newPassword" type="password" autoComplete="new-password" placeholder="Choose a new password" value={form.newPassword} onChange={update} required />
        <label htmlFor="confirm-password">Confirm password</label>
        <input id="confirm-password" name="confirmPassword" type="password" autoComplete="new-password" placeholder="Repeat your new password" value={form.confirmPassword} onChange={update} required />
        <button className="primary-button" type="submit" disabled={loading}>{loading ? "Resetting password..." : "Reset password"}<span aria-hidden="true">→</span></button>
      </form>
      <Feedback message={message} />
      <Link className="text-link centered-link" to="/login">Back to login</Link>
    </AuthLayout>
  );
}

function HomePage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  // Only administrators get a way in; the server still enforces this with 403.
  const isAdministrator = user.role === "ADMINISTRATOR";
  const isAdvisingStaff = user.role === "ADVISOR" || user.role === "COORDINATOR";
  const isCoordinator = user.role === "COORDINATOR";
  const isStudent = user.role === "STUDENT";

  const handleLogout = async () => {
    setLoading(true);
    await logout();
    navigate("/login", { replace: true });
  };

  const feature = isAdministrator
    ? {
        eyebrow: "COURSE OPERATIONS",
        title: "Keep the course cycle moving.",
        description: "Create and maintain the course offerings students will use to plan their semester.",
        link: "/admin/course-offerings",
        action: "Manage offerings",
        motif: "02",
      }
    : isStudent
      ? {
          eyebrow: "YOUR ACADEMIC RECORD",
          title: "See how far you’ve come.",
          description: "Review your grades, completed credits, current courses, and transcript in one place.",
          link: "/my/academic-history",
          action: "Open academic history",
          motif: "A+",
        }
      : isCoordinator
        ? {
            eyebrow: "STUDENT SERVICES",
            title: "A clearer view of every student.",
            description: "Find a student, review their scheduling workflow, and manage advisor membership.",
            link: "/coordinator/students",
            action: "Open student directory",
            motif: "G",
          }
        : {
            eyebrow: "ADVISING WORKSPACE",
            title: "Make every advising conversation count.",
            description: "See advising status, identify blockers, and open student schedules from the same workspace.",
            link: "/advising/students",
            action: "Open advising workspace",
            motif: "↗",
          };

  return (
    <main className="home-shell app-shell home-dashboard">
      <WorkspaceSidebar user={user} onLogout={handleLogout} logoutLoading={loading} />
      <div className="app-main">
        <header className="app-topbar">
          <div className="topbar-context">
            <span className="topbar-label">GERMAN UNIVERSITY IN CAIRO</span>
            <span className="topbar-separator">/</span>
            <span className="topbar-current">Campus workspace</span>
          </div>
          <div className="topbar-status"><span className="campus-state-dot" /> Private session</div>
        </header>

        <section className="home-content">
          <div className="dashboard-intro">
            <p className="kicker">A BETTER VIEW OF YOUR UNIVERSITY</p>
            <h1>Welcome, <span>{user.fullName.split(" ")[0]}</span>.</h1>
            <p>Your tools and next steps, gathered in one place.</p>
          </div>

          <section className={`featured-card${isStudent ? " is-academic" : ""}`} aria-labelledby="featured-heading">
            <div className="featured-copy">
              <p className="featured-eyebrow"><span className="featured-eyebrow-mark" />{feature.eyebrow}</p>
              <h2 id="featured-heading">{feature.title}</h2>
              <p>{feature.description}</p>
              <Link className="featured-action" to={feature.link}>
                <span>{feature.action}</span><span className="featured-action-arrow" aria-hidden="true">→</span>
              </Link>
            </div>
            <div className="featured-art" aria-hidden="true">
              <span className="art-orbit art-orbit-one" />
              <span className="art-orbit art-orbit-two" />
              <span className="art-sun" />
              <span className="art-slab art-slab-one" />
              <span className="art-slab art-slab-two" />
              <span className="art-index">{feature.motif}</span>
              <span className="art-caption">PLAN · REVIEW · MOVE FORWARD</span>
            </div>
          </section>

          {(isAdministrator || isStudent || isCoordinator) ? (
            <section className="dashboard-actions" aria-labelledby="actions-heading">
              <div className="dashboard-section-heading">
                <div>
                  <p className="kicker">THE REST OF YOUR TOOLKIT</p>
                  <h2 id="actions-heading">Quick access</h2>
                </div>
                <span className="dashboard-section-note">Choose a space to continue</span>
              </div>
              <div className="dashboard-action-grid">
                {isAdministrator && (
                  <Link className="dashboard-action-card" to="/coordinator/students">
                    <span className="action-card-index">01</span>
                    <span className="action-card-copy"><small>STUDENT SERVICES</small><strong>Student directory</strong><span>Search students and review their scheduling workflow.</span></span>
                    <span className="action-card-arrow" aria-hidden="true">↗</span>
                  </Link>
                )}
                {isCoordinator && (
                  <Link className="dashboard-action-card" to="/advising/students">
                    <span className="action-card-index">01</span>
                    <span className="action-card-copy"><small>ADVISOR WORKFLOW</small><strong>Advising students</strong><span>Review advising status and what is blocking a schedule.</span></span>
                    <span className="action-card-arrow" aria-hidden="true">↗</span>
                  </Link>
                )}
                {isAdministrator && (
                  <Link className="dashboard-action-card" to="/admin/terms">
                    <span className="action-card-index">02</span>
                    <span className="action-card-copy"><small>ACADEMIC CALENDAR</small><strong>Terms & deadlines</strong><span>Set teaching dates and advising or swap deadlines.</span></span>
                    <span className="action-card-arrow" aria-hidden="true">↗</span>
                  </Link>
                )}
                {isStudent && (
                  <Link className="dashboard-action-card" to="/my/schedule">
                    <span className="action-card-index">01</span>
                    <span className="action-card-copy"><small>YOUR WEEK</small><strong>My schedule</strong><span>See class times, locations, and days off.</span></span>
                    <span className="action-card-arrow" aria-hidden="true">↗</span>
                  </Link>
                )}
                {isStudent && (
                  <Link className="dashboard-action-card" to="/my/wallet">
                    <span className="action-card-index">02</span>
                    <span className="action-card-copy"><small>STUDENT FINANCES</small><strong>My wallet</strong><span>Check your balance and transaction history.</span></span>
                    <span className="action-card-arrow" aria-hidden="true">↗</span>
                  </Link>
                )}
                {isAdministrator && (
                  <Link className="dashboard-action-card" to="/courses">
                    <span className="action-card-index">03</span>
                    <span className="action-card-copy"><small>ACADEMIC CATALOGUE</small><strong>Course catalogue</strong><span>Browse and manage core, elective, and humanities courses.</span></span>
                    <span className="action-card-arrow" aria-hidden="true">↗</span>
                  </Link>
                )}
              </div>
            </section>
          ) : null}

          <footer className="dashboard-footer">
            <span>GUC · UNIVERSITY SCHEDULE MANAGEMENT</span>
            <span>Signed in as {user.role.toLowerCase()}</span>
          </footer>
        </section>
      </div>
    </main>
  );
}
function ProtectedRoute({ children }) {
  const { isAuthenticated } = useAuth();
  return isAuthenticated ? children : <Navigate to="/login" replace />;
}

function AdminRoute({ children }) {
  const { isAuthenticated, user } = useAuth();
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (user?.role !== "ADMINISTRATOR") return <Navigate to="/home" replace />;
  return children;
}

function RoleRoute({ roles, children }) {
  const { isAuthenticated, user } = useAuth();
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (!roles.includes(user?.role)) return <Navigate to="/home" replace />;
  return children;
}

function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route
        path="/home"
        element={
          <ProtectedRoute>
            <HomePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/admin/terms"
        element={
          <AdminRoute>
            <AcademicTermsPage />
          </AdminRoute>
        }
      />
      <Route
        path="/courses"
        element={
          <ProtectedRoute>
            <CourseCataloguePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/admin/course-offerings"
        element={
          <AdminRoute>
            <CourseOfferingListPage />
          </AdminRoute>
        }
      />
      <Route
        path="/admin/course-offerings/new"
        element={
          <AdminRoute>
            <CourseOfferingFormPage />
          </AdminRoute>
        }
      />
      <Route
        path="/admin/course-offerings/:offeringId"
        element={
          <AdminRoute>
            <CourseOfferingDetailPage />
          </AdminRoute>
        }
      />
      <Route
        path="/admin/course-offerings/:offeringId/edit"
        element={
          <AdminRoute>
            <CourseOfferingFormPage />
          </AdminRoute>
        }
      />
      <Route
        path="/advising/students"
        element={
          <RoleRoute roles={["ADVISOR", "COORDINATOR"]}>
            <AdvisingStudentsPage />
          </RoleRoute>
        }
      />
      <Route
        path="/coordinator/students"
        element={
          <RoleRoute roles={["COORDINATOR", "ADMINISTRATOR"]}>
            <CoordinatorStudentsPage />
          </RoleRoute>
        }
      />
      <Route
        path="/advising/students/:studentId/academic-history"
        element={
          <RoleRoute roles={["ADVISOR", "COORDINATOR"]}>
            <AcademicHistoryPage />
          </RoleRoute>
        }
      />
      <Route
        path="/my/academic-history"
        element={
          <RoleRoute roles={["STUDENT"]}>
            <AcademicHistoryPage />
          </RoleRoute>
        }
      />
      <Route
        path="/my/wallet"
        element={
          <RoleRoute roles={["STUDENT"]}>
            <WalletPage />
          </RoleRoute>
        }
      />
      <Route
        path="/my/schedule"
        element={
          <RoleRoute roles={["STUDENT", "ADVISOR", "COORDINATOR", "ADMINISTRATOR"]}>
            <SchedulePage />
          </RoleRoute>
        }
      />
      <Route
        path="/advising/students/:studentId/schedule"
        element={
          <RoleRoute roles={["ADVISOR", "COORDINATOR"]}>
            <SchedulePage />
          </RoleRoute>
        }
      />
      <Route
        path="/admin/students/:studentId/schedule"
        element={
          <RoleRoute roles={["ADMINISTRATOR"]}>
            <SchedulePage />
          </RoleRoute>
        }
      />
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  );
}

export default App;
