import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import {
  getApiErrorMessage,
  requestPasswordReset,
  resetPassword,
} from "../../api/authApi";
import { useAuth } from "../../context/useAuth";
import BrandMark from "../../components/BrandMark";
import HistoryBackLink from "../../components/HistoryBackLink";
import { operationToast } from "../../utils/operationToast";
import loginLogo from "../../assets/login-logo.png";
import "./login.css";

const loginPhrases = [
  "Plan.",
  "Stay focused.",
  "Track your progress.",
  "Stay organized.",
  "Excel.",
];

function PasswordInput(props) {
  const [visible, setVisible] = useState(false);
  const label = visible ? "Hide password" : "Show password";
  return <div className="password-input-wrapper">
    <input {...props} type={visible ? "text" : "password"} />
    <button className="password-visibility-toggle" type="button" title={label} aria-label={label} aria-controls={props.id} onClick={() => setVisible((value) => !value)}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
        <circle cx="12" cy="12" r="3" />
        {visible && <path d="m3 3 18 18" />}
      </svg>
    </button>
  </div>;
}

function AuthLayout({ children, title, description, backTo, login = false }) {
  const visualRef = useRef(null);

  useEffect(() => {
    const background = visualRef.current;
    if (!background) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const randomGlowTransform = () => {
      const x = Math.random() * 36 - 18;
      const y = Math.random() * 26 - 13;
      const angle = Math.random() * 42 - 21;
      const scale = 0.9 + Math.random() * 0.22;
      return `translate(${x}%, ${y}%) rotate(${angle}deg) scale(${scale})`;
    };
    const moveGlow = () => {
      if (reducedMotion.matches) return;
      background.style.setProperty("--login-teal-transform", randomGlowTransform());
      background.style.setProperty("--login-blue-transform", randomGlowTransform());
    };

    const firstMove = window.setTimeout(moveGlow, 100);
    const drift = window.setInterval(moveGlow, 5000);
    return () => {
      window.clearTimeout(firstMove);
      window.clearInterval(drift);
      background.style.removeProperty("--login-teal-transform");
      background.style.removeProperty("--login-blue-transform");
    };
  }, [login]);

  return (
    <main className={login ? "auth-shell login-shell" : "auth-shell"}>
      {login ? (
        <section ref={visualRef} className="login-visual" aria-label="University Schedule Management System">
          <img className="login-panel-logo" src={loginLogo} alt="1DEVS" />
          <div className="login-visual-copy" aria-hidden="true">
            <p>Make progress.</p>
            <div className="login-phrases">
              {loginPhrases.map((phrase, index) => (
                <span key={phrase} style={{ animationDelay: `${index * 3}s` }}>{phrase}</span>
              ))}
            </div>
          </div>
        </section>
      ) : (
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
            <span>8:00 AM</span><i /><i /><i /><span>10:00 AM</span><b /><i /><i /><span>12:00 PM</span><i /><b /><i />
          </div>
        </div>
        <div className="visual-footer">Secure access for every GUC account</div>
      </section>
      )}

      <section className="auth-area">
        {backTo ? <HistoryBackLink className="page-back-button auth-page-back" to={backTo}>← Back</HistoryBackLink> : null}
        <div className="auth-card">
          <div className="mobile-brand"><BrandMark /><span>University Schedule<br /><strong>Management System</strong></span></div>
          <h2>{title}</h2>
          <div className="form-description-row">
            <p className="form-description">{description}</p>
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

export function LoginPage() {
  const { login, isAuthenticated } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: "", password: "" });
  const [message, setMessage] = useState(location.state?.message || "");
  const [messageType, setMessageType] = useState("success");
  const [loading, setLoading] = useState(false);

  if (isAuthenticated) return <Navigate to="/home" replace />;

  const update = (event) => setForm({ ...form, [event.target.name]: event.target.value });
  const handleSubmit = async (event) => {
    event.preventDefault();
    setMessage("");
    setLoading(true);
    try {
      const result = await login(form.email, form.password);
      navigate("/home", { replace: true });
      if (result.probationWarning) {
        operationToast.warning({
          key: `probation-warning:${result.probationWarning.id}`,
          title: result.probationWarning.title,
          description: result.probationWarning.message,
          button: { title: "View notification", onClick: () => navigate("/notifications") },
        });
      }
    } catch (error) {
      setMessageType("error");
      setMessage(getApiErrorMessage(error, "Unable to log in. Please check your details."));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      login
      title="Welcome back."
      description="Sign in with your GUC credentials to continue."
    >
      <form className="auth-form" onSubmit={handleSubmit}>
        <label htmlFor="email">GUC email <span className="required-marker" aria-hidden="true">*</span></label>
        <input id="email" name="email" type="email" autoComplete="email" placeholder="name@student.guc.edu.eg" value={form.email} onChange={update} required />
        <label htmlFor="password">Password <span className="required-marker" aria-hidden="true">*</span></label>
        <PasswordInput id="password" name="password" autoComplete="current-password" placeholder="Enter your password" value={form.password} onChange={update} required />
        <button className={(`primary-button${loading ? " loading-button" : ""}`) + " action-text-button"} type="submit" disabled={loading}>{loading ? "Logging in..." : "Log in"}<span aria-hidden="true">→</span></button>
      </form>
      <Feedback message={message} type={messageType} />
      <Link className="text-link centered-link" to="/forgot-password">Forgot password?</Link>
    </AuthLayout>
  );
}

export function ForgotPasswordPage() {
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
    <AuthLayout title="Reset access." description="We will send a one-time code to your GUC email." backTo="/login">
      <form className="auth-form" onSubmit={handleSubmit}>
        <label htmlFor="reset-email">GUC email <span className="required-marker" aria-hidden="true">*</span></label>
        <input id="reset-email" type="email" autoComplete="email" placeholder="name@student.guc.edu.eg" value={email} onChange={(event) => setEmail(event.target.value)} required />
        <button className={(`primary-button${loading ? " loading-button" : ""}`) + " action-text-button"} type="submit" disabled={loading}>{loading ? "Sending OTP..." : "Send OTP"}<span aria-hidden="true">→</span></button>
      </form>
      <Feedback message={message} />
    </AuthLayout>
  );
}

export function ResetPasswordPage() {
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
      <AuthLayout title="You are all set." description="Your password has been updated successfully." backTo="/login">
        <div className="success-panel"><span className="success-icon">✓</span><p>You can now sign in with your new password.</p></div>
        <button className="primary-button" type="button" onClick={() => navigate("/login", { replace: true, state: { message: "Password reset successful. You can now log in." } })}>Return to login <span aria-hidden="true">→</span></button>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Enter your code." description="Use the six-digit OTP from your GUC email, then choose a new password." backTo="/login">
      <form className="auth-form" onSubmit={handleSubmit}>
        <label htmlFor="otp">One-time password <span className="required-marker" aria-hidden="true">*</span></label>
        <input id="otp" name="otp" inputMode="numeric" pattern="[0-9]{6}" maxLength="6" placeholder="000000" value={form.otp} onChange={update} required />
        <label htmlFor="new-password">New password <span className="required-marker" aria-hidden="true">*</span></label>
        <PasswordInput id="new-password" name="newPassword" autoComplete="new-password" placeholder="Choose a new password" value={form.newPassword} onChange={update} required />
        <label htmlFor="confirm-password">Confirm password <span className="required-marker" aria-hidden="true">*</span></label>
        <PasswordInput id="confirm-password" name="confirmPassword" autoComplete="new-password" placeholder="Repeat your new password" value={form.confirmPassword} onChange={update} required />
        <button className={(`primary-button${loading ? " loading-button" : ""}`) + " action-text-button"} type="submit" disabled={loading}>{loading ? "Resetting password..." : "Reset password"}<span aria-hidden="true">→</span></button>
      </form>
      <Feedback message={message} />
    </AuthLayout>
  );
}
