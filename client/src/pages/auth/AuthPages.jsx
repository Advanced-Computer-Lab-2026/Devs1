import { useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { getApiErrorMessage, requestPasswordReset, resetPassword } from "../../api/authApi";
import { useAuth } from "../../context/useAuth";
import GucBrand from "../../components/GucBrand";
import UiIcon from "../../components/UiIcon";

function AuthLayout({ children, title, description, theme, setTheme, recovery = false }) {
  return (
    <main className="portal-auth">
      <header className="portal-auth-header">
        <button type="button" className="portal-theme" onClick={() => setTheme?.(theme === "dark" ? "light" : "dark")} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}><UiIcon name={theme === "dark" ? "sun" : "moon"} size={18} /><span>{theme === "dark" ? "Light mode" : "Dark mode"}</span></button>
      </header>
      <div className={`portal-auth-body${recovery ? " is-recovery" : ""}`}>
        <section className="portal-auth-identity" aria-labelledby="auth-title">
          <Link to="/login" className="portal-auth-brand" aria-label="Veyra Campus sign in"><GucBrand /></Link>
          <div className="portal-auth-heading">
            <p className="portal-eyebrow">Academic scheduling</p>
            <h1 id="auth-title">{title}</h1>
            <p className="portal-form-description">{description}</p>
          </div>
        </section>
        <section className="portal-auth-card" aria-labelledby="auth-title">
          {recovery ? <Link className="portal-back" to="/login"><span aria-hidden="true">←</span> Back to sign in</Link> : null}
          {children}
        </section>
      </div>
      <footer className="portal-auth-footer">Veyra · Software, thoughtfully made.</footer>
    </main>
  );
}

function Feedback({ message, type = "error" }) {
  return message ? <div className={`portal-feedback is-${type}`} role={type === "error" ? "alert" : "status"}><span aria-hidden="true">{type === "error" ? "!" : "✓"}</span><p>{message}</p></div> : null;
}

function PasswordField({ id, label = "Password", value, onChange, name = "password", autoComplete = "current-password", disabled, hint, error, inputRef }) {
  const [visible, setVisible] = useState(false);
  return <div className="portal-field"><label htmlFor={id}>{label}</label><div className="portal-password"><input ref={inputRef} id={id} name={name} type={visible ? "text" : "password"} value={value} onChange={onChange} autoComplete={autoComplete} autoCapitalize="none" spellCheck={false} required disabled={disabled} aria-invalid={error || undefined} aria-describedby={hint ? `${id}-hint` : undefined} /><button type="button" aria-label={`${visible ? "Hide" : "Show"} ${label.toLowerCase()}`} aria-pressed={visible} onClick={() => setVisible(!visible)} disabled={disabled}>{visible ? "Hide" : "Show"}</button></div>{hint ? <p id={`${id}-hint`} className="portal-field-hint">{hint}</p> : null}</div>;
}

function SubmitButton({ loading, children, busyText }) {
  return <button type="submit" className="portal-submit" disabled={loading}><span>{loading ? busyText : children}</span>{loading ? <span className="portal-spinner" aria-hidden="true" /> : <UiIcon name="arrow" size={20} />}</button>;
}

export function LoginPage({ theme, setTheme }) {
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
    if (loading) return;
    setMessage(""); setLoading(true);
    try { await login(form.email.trim(), form.password); navigate("/home", { replace: true }); }
    catch (error) { setMessageType("error"); setMessage(getApiErrorMessage(error, "Unable to sign in. Check your email and password and try again.")); }
    finally { setLoading(false); }
  };
  return <AuthLayout title="Welcome back" description="Sign in with your university account." theme={theme} setTheme={setTheme}>
    <Feedback message={message} type={messageType} />
    <form className="portal-form" onSubmit={handleSubmit} aria-busy={loading}>
      <div className="portal-field"><label htmlFor="email">University email</label><input id="email" name="email" type="email" autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="Your university email" value={form.email} onChange={update} required disabled={loading} /></div>
      <PasswordField id="password" value={form.password} onChange={update} disabled={loading} />
      <Link className="portal-forgot" to="/forgot-password">Forgot password?</Link>
      <SubmitButton loading={loading} busyText="Signing in…">Sign in</SubmitButton>
    </form>
    <p className="portal-account-note">One university account.<br />A workspace made for your role.</p>
  </AuthLayout>;
}

export function ForgotPasswordPage({ theme, setTheme }) {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const handleSubmit = async (event) => {
    event.preventDefault();
    if (loading) return;
    setMessage(""); setLoading(true);
    try { await requestPasswordReset(email.trim()); navigate("/reset-password", { state: { email: email.trim() } }); }
    catch (error) { setMessage(getApiErrorMessage(error, "Unable to send a reset code. Please try again.")); }
    finally { setLoading(false); }
  };
  return <AuthLayout title="Let’s get you back in" description="Enter your university email to receive a password reset code." theme={theme} setTheme={setTheme} recovery>
    <Feedback message={message} />
    <form className="portal-form" onSubmit={handleSubmit} aria-busy={loading}>
      <div className="portal-field"><label htmlFor="reset-email">University email</label><input id="reset-email" type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} placeholder="Your university email" value={email} onChange={(event) => setEmail(event.target.value)} required disabled={loading} /></div>
      <SubmitButton loading={loading} busyText="Sending code…">Send reset code</SubmitButton>
    </form>
    <p className="portal-account-note">Check your university inbox and spam folder.</p>
  </AuthLayout>;
}

export function ResetPasswordPage({ theme, setTheme }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: location.state?.email || "", otp: "", newPassword: "", confirmPassword: "" });
  const [message, setMessage] = useState("");
  const [mismatch, setMismatch] = useState(false);
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);
  const confirmation = useRef(null);
  const update = (event) => { setForm({ ...form, [event.target.name]: event.target.value }); setMismatch(false); };
  const handleSubmit = async (event) => {
    event.preventDefault();
    if (loading) return;
    if (form.newPassword.length < 8 || form.newPassword.length > 128) { setMessage("Choose a password between 8 and 128 characters."); return; }
    if (form.newPassword !== form.confirmPassword) { setMessage("The passwords don’t match. Re-enter your new password in both fields."); setMismatch(true); confirmation.current?.focus(); return; }
    setMessage(""); setLoading(true);
    try { await resetPassword(form.email.trim(), form.otp, form.newPassword); setSuccess(true); }
    catch (error) { setMessage(getApiErrorMessage(error, "Unable to reset your password. Check your code and try again.")); }
    finally { setLoading(false); }
  };
  if (success) return <AuthLayout title="You’re all set" description="Your password has been updated. Sign in to return to your workspace." theme={theme} setTheme={setTheme} recovery><div className="portal-reset-success" role="status"><span aria-hidden="true">✓</span>Password updated</div><button className="portal-submit" type="button" onClick={() => navigate("/login", { replace: true, state: { message: "Password updated. Sign in with your new password." } })}>Back to sign in<UiIcon name="arrow" /></button></AuthLayout>;
  return <AuthLayout title="Choose a new password" description="Enter the six-digit code from your university email." theme={theme} setTheme={setTheme} recovery>
    <Feedback message={message} />
    <form className="portal-form" onSubmit={handleSubmit} aria-busy={loading}>
      <div className="portal-field"><label htmlFor="recovery-email">University email</label><input id="recovery-email" name="email" type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} value={form.email} onChange={update} required disabled={loading} /></div>
      <div className="portal-field"><label htmlFor="otp">Reset code</label><input className="portal-code" id="otp" name="otp" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength="6" placeholder="000000" value={form.otp} onChange={update} required disabled={loading} /></div>
      <PasswordField id="new-password" label="New password" name="newPassword" value={form.newPassword} onChange={update} autoComplete="new-password" disabled={loading} hint="Use 8–128 characters." />
      <PasswordField id="confirm-password" inputRef={confirmation} label="Confirm password" name="confirmPassword" value={form.confirmPassword} onChange={update} autoComplete="new-password" disabled={loading} error={mismatch} />
      <SubmitButton loading={loading} busyText="Updating password…">Update password</SubmitButton>
    </form>
    <Link className="portal-resend" to="/forgot-password">Need another code?</Link>
  </AuthLayout>;
}
