import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import {
  getApiErrorMessage,
  requestPasswordReset,
  resetPassword,
} from "../../api/authApi";
import { useAuth } from "../../context/useAuth";
import BrandMark from "../../components/BrandMark";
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
const MIN_PASSWORD_LENGTH = 8;
const SHORT_PASSWORD_MESSAGE = "Your new password must be at least 8 characters long.";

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

function AuthLayout({ children, title, description, backTo, backLabel }) {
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
  }, []);

  return (
    <main className="auth-shell login-shell">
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

      <section className="auth-area">
        <div className="auth-card">
          <div className="mobile-brand"><BrandMark /><span>University Schedule<br /><strong>Management System</strong></span></div>
          <h2>{title}</h2>
          <div className="form-description-row">
            <p className="form-description">{description}</p>
          </div>
          {children}
          {backTo && <Link className="text-link centered-link" to={backTo}>{backLabel}</Link>}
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
    <AuthLayout title="Forgot password?" description="Enter your GUC email to request a one-time code." backTo="/login" backLabel="Back to login">
      <form className="auth-form" onSubmit={handleSubmit} aria-busy={loading}>
        <label htmlFor="reset-email">GUC email <span className="required-marker" aria-hidden="true">*</span></label>
        <input id="reset-email" type="email" autoComplete="email" placeholder="name@student.guc.edu.eg" value={email} onChange={(event) => setEmail(event.target.value)} required />
        <button className={(`primary-button${loading ? " loading-button" : ""}`) + " action-text-button"} type="submit" disabled={loading}>{loading ? "Sending code..." : "Send code"}<span aria-hidden="true">→</span></button>
      </form>
      <Feedback message={message} />
    </AuthLayout>
  );
}

export function ResetPasswordPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const resetEmail = location.state?.email;
  const [form, setForm] = useState({ email: resetEmail || "", otp: "", newPassword: "", confirmPassword: "" });
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [codeNotice, setCodeNotice] = useState("");
  const [passwordTooShort, setPasswordTooShort] = useState(false);
  const emailRef = useRef(null);
  const otpRef = useRef(null);
  const newPasswordRef = useRef(null);
  const busy = loading || resending;

  const update = (event) => {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
    if (name === "newPassword" && value.length >= MIN_PASSWORD_LENGTH) setPasswordTooShort(false);
    if (name === "email") setCodeNotice("");
  };
  const showShortPasswordError = () => {
    setPasswordTooShort(true);
    setMessage("");
    setCodeNotice("");
    newPasswordRef.current.focus();
  };
  const resendCode = async () => {
    if (busy || (emailRef.current && !emailRef.current.reportValidity())) return;
    setMessage("");
    setCodeNotice("");
    setResending(true);
    try {
      await requestPasswordReset(form.email);
      setForm((current) => ({ ...current, otp: "" }));
      setCodeNotice("New code requested. Check your GUC email and use the latest code.");
      otpRef.current?.focus();
    } catch (error) {
      setMessage(getApiErrorMessage(error, "Unable to request a new code. Please try again."));
    } finally {
      setResending(false);
    }
  };
  const handleSubmit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setCodeNotice("");
    if (form.newPassword.length < MIN_PASSWORD_LENGTH) {
      showShortPasswordError();
      return;
    }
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
      <AuthLayout title="Password updated." description="You can now sign in with your new password.">
        <div className="auth-form">
          <button className="primary-button action-text-button" type="button" onClick={() => navigate("/login", { replace: true, state: { message: "Password reset successful. You can now log in." } })}>Return to login <span aria-hidden="true">→</span></button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Reset password" description={<>
      Enter the six-digit code {resetEmail ? <>sent to <strong>{resetEmail}</strong></> : "from your GUC email"} and type a new password.
    </>}>
      <form className="auth-form" onSubmit={handleSubmit} aria-busy={busy}>
        {!resetEmail && <>
          <label htmlFor="otp-email">GUC email <span className="required-marker" aria-hidden="true">*</span></label>
          <input id="otp-email" name="email" ref={emailRef} type="email" autoComplete="email" placeholder="name@student.guc.edu.eg" value={form.email} onChange={update} disabled={busy} required />
        </>}
        <label htmlFor="otp">One-time code <span className="required-marker" aria-hidden="true">*</span></label>
        <input id="otp" name="otp" ref={otpRef} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} placeholder="000000" value={form.otp} onChange={update} required />
        <label htmlFor="new-password">New password <span className="required-marker" aria-hidden="true">*</span></label>
        <PasswordInput id="new-password" name="newPassword" ref={newPasswordRef} autoComplete="new-password"
          minLength={MIN_PASSWORD_LENGTH} maxLength={128} placeholder="At least 8 characters" value={form.newPassword} onChange={update}
          aria-invalid={passwordTooShort || undefined} aria-describedby={passwordTooShort ? "new-password-error" : undefined}
          onInvalid={(event) => {
            if (event.currentTarget.value.length < MIN_PASSWORD_LENGTH) {
              event.preventDefault();
              showShortPasswordError();
            }
          }} required />
        {passwordTooShort && <p className="feedback feedback-error auth-field-error" id="new-password-error" role="alert">{SHORT_PASSWORD_MESSAGE}</p>}
        <label htmlFor="confirm-password">Confirm password <span className="required-marker" aria-hidden="true">*</span></label>
        <PasswordInput id="confirm-password" name="confirmPassword" autoComplete="new-password" maxLength={128} placeholder="Repeat your new password" value={form.confirmPassword} onChange={update} required />
        <button className={(`primary-button${loading ? " loading-button" : ""}`) + " action-text-button"} type="submit" disabled={busy}>{loading ? "Resetting password..." : "Reset password"}<span aria-hidden="true">→</span></button>
      </form>
      <Feedback message={message} />
      <Feedback message={codeNotice} type="success" />
      <button className="text-link centered-link auth-resend-button" type="button" disabled={busy} onClick={resendCode}>
        {resending ? "Requesting a new code..." : "Request a new code"}
      </button>
    </AuthLayout>
  );
}
