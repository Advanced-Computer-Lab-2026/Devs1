import { useEffect, useState } from "react";
import { Navigate, Route, Routes, Link, useLocation, useNavigate } from "react-router-dom";
import { getApiErrorMessage, requestPasswordReset, resetPassword } from "./api/authApi";
import { getMyProfile } from "./api/profileApi";
import { useAuth } from "./context/useAuth";
import CourseOfferingListPage from "./pages/CourseOfferingListPage";
import NotificationsPage from "./pages/NotificationsPage";
import CourseOfferingFormPage from "./pages/CourseOfferingFormPage";
import CourseOfferingDetailPage from "./pages/CourseOfferingDetailPage";
import AcademicTermsPage from "./pages/AcademicTermsPage";
import CourseCataloguePage from "./pages/CourseCataloguePage";
import AdvisingStudentsPage from "./pages/AdvisingStudentsPage";
import AdvisingStudentDetailPage from "./pages/AdvisingStudentDetailPage";
import AcademicHistoryPage from "./pages/AcademicHistoryPage";
import WalletPage from "./pages/WalletPage";
import CoordinatorStudentsPage from "./pages/CoordinatorStudentsPage";
import StandardScheduleListPage from "./pages/StandardScheduleListPage";
import StandardScheduleFormPage from "./pages/StandardScheduleFormPage";
import SchedulePage from "./pages/SchedulePage";
import EligibleSwapGroupsPage from "./pages/EligibleSwapGroupsPage";
import SchedulingPreferencesPage from "./pages/SchedulingPreferencesPage";
import AdminHomePage from "./pages/AdminHomePage";
import ProfilePage from "./pages/ProfilePage";
import "./App.css";
import "./pages/courseOffering.css";
import "./frontendTheme.css";

function BrandMark() {
  return <span className="brand-mark" aria-hidden="true"><span>U</span></span>;
}

function AuthLayout({ children, title, description, descriptionAction }) {
  return (
    <main className="auth-shell">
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
        <div className="visual-footer">Secure access for every GUC account</div>
      </section>
      
      <section className="auth-area">
        <div className="auth-card">
          <div className="mobile-brand"><BrandMark /><span>University Schedule<br /><strong>Management System</strong></span></div>
          <h2>{title}</h2>
          <div className="form-description-row">
            <p className="form-description">{description}</p>
            {descriptionAction}
          </div>
          {children}
        </div>
      </section>
    </main>
  );
}

function Feedback({ message, type = "error" }) {
  return message ? (
    <p className={`feedback feedback-${type}`} role={type === "error" ? "alert" : "status"}>{message}</p>
  ) : null;
}

function ThemeControl({ theme, onChange }) {
  return (
    <div className="theme-control auth-theme-control" aria-label="Choose interface theme">
      <button type="button" className={theme === "light" ? "active" : ""} onClick={() => onChange("light")} aria-label="Use light theme">☼</button>
      <button type="button" className={theme === "dark" ? "active" : ""} onClick={() => onChange("dark")} aria-label="Use dark theme">☾</button>
    </div>
  );
}

function LoginPage({ theme, setTheme }) {
  const { login, isAuthenticated } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: "", password: "" });
  const [message, setMessage] = useState(location.state?.message || "");
  // A message handed over from another page (e.g. after a password reset) is a success.
  const [messageType, setMessageType] = useState("success");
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
      setMessageType("error");
      setMessage(getApiErrorMessage(error, "Unable to log in. Please check your details."));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Welcome back."
      description="Sign in with your GUC credentials to continue."
      descriptionAction={<ThemeControl theme={theme} onChange={setTheme} />}
    >
      <form className="auth-form" onSubmit={handleSubmit}>
        <label htmlFor="email">GUC email <span className="required-marker" aria-hidden="true">*</span></label>
        <input id="email" name="email" type="email" autoComplete="email" placeholder="name@student.guc.edu.eg" value={form.email} onChange={update} required />
        <label htmlFor="password">Password <span className="required-marker" aria-hidden="true">*</span></label>
        <input id="password" name="password" type="password" autoComplete="current-password" placeholder="Enter your password" value={form.password} onChange={update} required />
        <button className={`primary-button${loading ? " loading-button" : ""}`} type="submit" disabled={loading}>{loading ? "Logging in..." : "Log in"}<span aria-hidden="true">→</span></button>
      </form>
      <Feedback message={message} type={messageType} />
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
    <AuthLayout title="Reset access." description="We will send a one-time code to your GUC email.">
      <form className="auth-form" onSubmit={handleSubmit}>
        <label htmlFor="reset-email">GUC email <span className="required-marker" aria-hidden="true">*</span></label>
        <input id="reset-email" type="email" autoComplete="email" placeholder="name@student.guc.edu.eg" value={email} onChange={(event) => setEmail(event.target.value)} required />
        <button className={`primary-button${loading ? " loading-button" : ""}`} type="submit" disabled={loading}>{loading ? "Sending OTP..." : "Send OTP"}<span aria-hidden="true">→</span></button>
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
      <AuthLayout title="You are all set." description="Your password has been updated successfully.">
        <div className="success-panel"><span className="success-icon">✓</span><p>You can now sign in with your new password.</p></div>
        <button className="primary-button" type="button" onClick={() => navigate("/login", { replace: true, state: { message: "Password reset successful. You can now log in." } })}>Return to login <span aria-hidden="true">→</span></button>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Enter your code." description="Use the six-digit OTP from your GUC email, then choose a new password.">
      <form className="auth-form" onSubmit={handleSubmit}>
        <label htmlFor="otp">One-time password <span className="required-marker" aria-hidden="true">*</span></label>
        <input id="otp" name="otp" inputMode="numeric" pattern="[0-9]{6}" maxLength="6" placeholder="000000" value={form.otp} onChange={update} required />
        <label htmlFor="new-password">New password <span className="required-marker" aria-hidden="true">*</span></label>
        <input id="new-password" name="newPassword" type="password" autoComplete="new-password" placeholder="Choose a new password" value={form.newPassword} onChange={update} required />
        <label htmlFor="confirm-password">Confirm password <span className="required-marker" aria-hidden="true">*</span></label>
        <input id="confirm-password" name="confirmPassword" type="password" autoComplete="new-password" placeholder="Repeat your new password" value={form.confirmPassword} onChange={update} required />
        <button className={`primary-button${loading ? " loading-button" : ""}`} type="submit" disabled={loading}>{loading ? "Resetting password..." : "Reset password"}<span aria-hidden="true">→</span></button>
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
  const [studentType, setStudentType] = useState(user?.studentType || null);

  useEffect(() => {
    if (user?.role === "STUDENT" && !user?.studentType) {
      getMyProfile()
        .then((res) => {
          const type = res?.data?.student?.studentType;
          if (type) {
            setStudentType(type);
          }
        })
        .catch(() => {});
    }
  }, [user]);

  const effectiveStudentType = user?.studentType || studentType;

  // Only administrators get a way in; the server still enforces this with 403.
  const isAdministrator = user.role === "ADMINISTRATOR";
  const isAdvisingStaff = user.role === "ADVISOR" || user.role === "COORDINATOR";
  const isCoordinator = user.role === "COORDINATOR";
  const isAdvisor = user.role === "ADVISOR";
  const isStudent = user.role === "STUDENT";

  const handleLogout = async () => {
    setLoading(true);
    await logout();
    navigate("/login", { replace: true });
  };

  // Render the new mockup-style dashboard for administrators
  if (isAdministrator) {
    return <AdminHomePage />;
  }

  return (
    <main className="home-shell">
      <header className="home-header">
        <button className={`primary-button logout-button${loading ? " loading-button" : ""}`} type="button" onClick={handleLogout} disabled={loading}>
          <span aria-hidden="true">←</span>{loading ? "Logging out..." : "Log out"}
        </button>
        <div className="home-brand">
          <BrandMark />
          <span>University Schedule<br /><strong>Management System</strong></span>
        </div>
      </header>



      <section className="home-content">
        <p className="kicker">YOUR CAMPUS AT A GLANCE</p>
        <h1>Welcome, {user.fullName.split(" ")[0]}.</h1>
        <p className="home-intro">Your account is ready. More of your university workspace will appear here as you move through the system.</p>
        {isAdministrator ? (
          <div className="home-nav">
            <Link className="primary-button home-cta" to="/admin/course-offerings">
              Manage course offerings <span aria-hidden="true">→</span>
            </Link>
          </div>
        ) : null}
        {(isAdministrator || isCoordinator) ? (
          <div className="admin-action-card">
            <div>
              <h3>Student Directory</h3>
              <p>Search students, review their scheduling workflow, and manage advisor membership.</p>
            </div>
            <Link
              to={isAdministrator ? "/admin/students" : "/coordinator/students"}
              className="admin-nav-button"
            >
              View Students <span>→</span>
            </Link>
          </div>
        ) : null}
        {(isAdministrator || isCoordinator) ? (
          <div className="admin-action-card">
            <div>
              <h3>Standard Schedule Templates</h3>
              <p>Configure standard weekly schedule templates, course offerings, and assign normal students.</p>
            </div>
            <Link to="/coordinator/standard-schedules" className="admin-nav-button">
              Manage Templates <span>→</span>
            </Link>
          </div>
        ) : null}
        <div className="identity-card">
          <div className="avatar">{user.fullName.charAt(0)}</div>
          <div>
            <p className="identity-name">{user.fullName}</p>
            <p className="identity-email">{user.email}</p>
          </div>
        </div>
        <div className="admin-action-card">
          <div>
            <h3>My Profile</h3>
            <p>View your account information and role-specific details.</p>
          </div>
          <Link to="/my/profile" className="admin-nav-button">
            View Profile <span>→</span>
          </Link>
        </div>
        <div className="admin-action-card">
  <div>
    <h3>My Notifications</h3>
    <p>
      View your in-app notifications and mark them as read.
    </p>
  </div>

  <Link to="/notifications" className="admin-nav-button">
    View Notifications <span>→</span>
  </Link>
</div>

        {/* Academic Terms Quick Action Card */}
        {isAdministrator && (
          <div className="admin-action-card">
            <div>
              <h3>Academic Terms & Deadlines</h3>
              <p>Create new terms, adjust teaching dates, and configure advising/schedule-swap deadlines.</p>
            </div>
            <Link to="/admin/terms" className="admin-nav-button">
              Manage Terms <span>→</span>
            </Link>
          </div>
        )}

        {/* Advising Students Quick Action Card (requirement 50) */}
        {isAdvisingStaff && (
          <div className="admin-action-card">
            <div>
              <h3>Advising Students</h3>
              <p>See every advising student with their assigned advisor, workflow status and what is blocking their schedule.</p>
            </div>
            <Link to="/advising/students" className="admin-nav-button">
              View Students <span>→</span>
            </Link>
          </div>
        )}

        {/* Academic History Quick Action Card (requirements 54 and 56) */}
        {isStudent && (
          <div className="admin-action-card">
            <div>
              <h3>My Academic History</h3>
              <p>Review your completed courses and grades, current courses and remaining courses, and download your transcript as a PDF.</p>
            </div>
            <Link to="/my/academic-history" className="admin-nav-button">
              View History <span>→</span>
            </Link>
          </div>
        )}

              {/* Student Wallet Quick Action Card (requirement 89) */}
          {isStudent && (
            <div className="admin-action-card">
              <div>
                <h3>My Wallet</h3>
                <p>View your wallet balance, refund credits, payment debits, and transaction history.</p>
              </div>
              <Link to="/my/wallet" className="admin-nav-button">
                View Wallet <span>→</span>
              </Link>
            </div>
          )}
          
          {/* Student Scheduling Preferences Quick Action Card (requirement 57) - Advising students only */}
          {isStudent && effectiveStudentType === "ADVISING" && (
            <div className="admin-action-card">
              <div>
                <h3>Scheduling Preferences</h3>
                <p>Submit your scheduling preferences including preferred days, times, and groups for your advisor to consider.</p>
              </div>
              <Link to="/my/scheduling-preferences" className="admin-nav-button">
                Set Preferences <span>→</span>
              </Link>
            </div>
          )}
        {/* Schedule Quick Action Card (requirement 31) */}
        {isStudent && (
          <div className="admin-action-card">
            <div>
              <h3>My Schedule</h3>
              <p>View your current weekly schedule including course times, locations, and days off.</p>
            </div>
            <Link to="/my/schedule" className="admin-nav-button">
              View Schedule <span>→</span>
            </Link>
          </div>
        )}

        {/* Course Catalogue Quick Action Card */}
        {isAdministrator && (
          <div className="admin-action-card">
            <div>
              <h3>Course Catalogue</h3>
              <p>Browse, search, and manage the university's complete catalogue of core, elective, and humanities courses.</p>
            </div>
            <Link to="/courses" className="admin-nav-button">
              View Catalogue <span>→</span>
            </Link>
          </div>
        )}

      </section>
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
  const [theme, setTheme] = useState(() => window.localStorage.getItem("guc-theme") || "dark");

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    window.localStorage.setItem("guc-theme", theme);
  }, [theme]);

  return (
    <div className={`app-root theme-${theme}`}>
      <Routes>
      <Route path="/login" element={<LoginPage theme={theme} setTheme={setTheme} />} />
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
  path="/notifications"
  element={
    <ProtectedRoute>
      <NotificationsPage />
    </ProtectedRoute>
  }
/>
      <Route
        path="/my/profile"
        element={
          <ProtectedRoute>
            <ProfilePage />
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
        path="/admin/students"
        element={
          <AdminRoute>
            <CoordinatorStudentsPage />
          </AdminRoute>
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
        path="/coordinator/standard-schedules"
        element={
          <RoleRoute roles={["COORDINATOR", "ADMINISTRATOR"]}>
            <StandardScheduleListPage />
          </RoleRoute>
        }
      />
      <Route
        path="/coordinator/standard-schedules/new"
        element={
          <RoleRoute roles={["COORDINATOR"]}>
            <StandardScheduleFormPage />
          </RoleRoute>
        }
      />
      <Route
        path="/coordinator/standard-schedules/:templateId/edit"
        element={
          <RoleRoute roles={["COORDINATOR"]}>
            <StandardScheduleFormPage />
          </RoleRoute>
        }
      />
      <Route
        path="/advising/students/:studentId"
        element={
          <RoleRoute roles={["ADVISOR", "COORDINATOR"]}>
            <AdvisingStudentDetailPage />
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
        path="/my/scheduling-preferences"
        element={
          <RoleRoute roles={["STUDENT"]}>
            <SchedulingPreferencesPage />
          </RoleRoute>
        }
      />
      <Route
        path="/advising/students/:studentId/scheduling-preferences"
        element={
          <RoleRoute roles={["ADVISOR", "COORDINATOR"]}>
            <SchedulingPreferencesPage />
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
      <Route
        path="/coordinator/students/:studentId/schedule"
        element={
          <RoleRoute roles={["COORDINATOR"]}>
            <SchedulePage />
          </RoleRoute>
        }
      />
      <Route
        path="/schedule/swap-groups"
        element={
          <RoleRoute roles={["STUDENT"]}>
            <EligibleSwapGroupsPage />
          </RoleRoute>
        }
      />
      <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </div>
  );
}

export default App;
