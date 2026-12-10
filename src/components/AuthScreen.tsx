import { useEffect, useState, type FormEvent } from 'react';
import { KeyRound, Lock, MailCheck, ShieldCheck, Sparkles, UserPlus } from 'lucide-react';
import type { OtpCapabilities, PublicUser } from '../../shared/types.js';
import {
  loginWithPassword,
  registerStudent,
  requestOtp,
  resetPasswordWithOtp
} from '../api.js';

interface AuthScreenProps {
  otpCapabilities: OtpCapabilities | null;
  onAuthenticated: (user: PublicUser) => void;
}

type AuthMode = 'login' | 'register' | 'reset';

export function AuthScreen({ otpCapabilities, onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Login fields
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Registration fields
  const [fullName, setFullName] = useState('');
  const [collegeEmail, setCollegeEmail] = useState('');
  const [studentId, setStudentId] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // OTP / Password Reset fields
  const [otpChannel, setOtpChannel] = useState<'email' | 'sms'>('sms');
  const [otpTarget, setOtpTarget] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  async function handleLogin(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setInfo(null);
    setSubmitting(true);
    try {
      const user = await loginWithPassword({
        collegeEmail: loginEmail,
        password: loginPassword
      });
      onAuthenticated(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRegister(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setInfo(null);
    setSubmitting(true);
    try {
      const user = await registerStudent({
        fullName,
        collegeEmail,
        studentId,
        mobileNumber,
        password: regPassword,
        confirmPassword
      });
      onAuthenticated(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSendOtp() {
    setError(null);
    setInfo(null);
    setSubmitting(true);
    try {
      const res = await requestOtp({
        channel: otpChannel,
        target: otpTarget,
        purpose: 'password_reset'
      });
      setOtpSent(true);
      setResendCooldown(res.resendCooldownSeconds);
      setInfo('6-digit verification code sent via configured provider.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send OTP.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResetPassword(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setInfo(null);
    setSubmitting(true);
    try {
      const res = await resetPasswordWithOtp({
        channel: otpChannel,
        target: otpTarget,
        otpCode,
        newPassword,
        confirmPassword: confirmNewPassword
      });
      setInfo(res.message);
      setOtpSent(false);
      setMode('login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-screen">
      <div className="auth-shell">
        <section className="auth-hero" aria-label="Platform Overview">
          <div>
            <span className="auth-pill">
              <Sparkles size={14} aria-hidden="true" /> PromptWars × NIAT_KKH
            </span>
            <h1 style={{ fontSize: '2rem', margin: '0.85rem 0 0.5rem', lineHeight: 1.2 }}>
              The Lost &amp; Found Detective
            </h1>
            <p style={{ color: '#cbd5e1', margin: 0 }}>
              Multi-agent campus recovery workspace powered by Google Gemini image analysis,
              attribute-based matching, and human-approved ownership verification.
            </p>
          </div>

          <div style={{ display: 'grid', gap: '0.7rem', color: '#e2e8f0', fontSize: '0.9rem' }}>
            <div>
              <strong>1. Report Lost or Found:</strong> Upload item photos &amp; location clues.
            </div>
            <div>
              <strong>2. Multi-Agent Matching:</strong> Weighted visual, description, location &amp;
              timeline scoring.
            </div>
            <div>
              <strong>3. Verified Recovery:</strong> Private challenge questions + admin approval
              before handoff.
            </div>
          </div>

          <p style={{ fontSize: '0.8rem', color: '#94a3b8', margin: 0 }}>
            Campus account login is separate from the hackathon Innovator Dashboard.
          </p>
        </section>

        <main className="auth-card" aria-labelledby="auth-heading">
          <h2 id="auth-heading" style={{ marginTop: 0, marginBottom: '1rem', fontSize: '1.25rem' }}>
            {mode === 'login'
              ? 'Sign In to Campus Workspace'
              : mode === 'register'
                ? 'Student Account Registration'
                : 'Forgot Password & OTP Reset'}
          </h2>

          <div className="auth-tabs" role="tablist" aria-label="Authentication options">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              className="auth-tab"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              className="auth-tab"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
            >
              Register
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'reset'}
              className="auth-tab"
              onClick={() => {
                setMode('reset');
                setError(null);
              }}
            >
              Forgot Password
            </button>
          </div>

          {error && (
            <div className="alert alert-error" role="alert">
              {error}
            </div>
          )}
          {info && (
            <div className="alert alert-success" role="status">
              {info}
            </div>
          )}

          {mode === 'login' && (
            <form onSubmit={handleLogin}>
              <div className="field">
                <label htmlFor="login-email">College Email *</label>
                <input
                  id="login-email"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="student@college.edu"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                />
              </div>

              <div className="field">
                <label htmlFor="login-password">Password *</label>
                <input
                  id="login-password"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                />
              </div>

              <button
                type="submit"
                className="btn btn-primary"
                style={{ width: '100%' }}
                disabled={submitting}
              >
                <Lock size={16} aria-hidden="true" />
                {submitting ? 'Signing In...' : 'Sign In with Email & Password'}
              </button>
            </form>
          )}

          {mode === 'register' && (
            <form onSubmit={handleRegister}>
              <div className="field">
                <label htmlFor="reg-name">Full Name *</label>
                <input
                  id="reg-name"
                  type="text"
                  required
                  minLength={2}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                />
              </div>

              <div className="form-grid">
                <div className="field">
                  <label htmlFor="reg-email">College Email *</label>
                  <input
                    id="reg-email"
                    type="email"
                    required
                    value={collegeEmail}
                    onChange={(e) => setCollegeEmail(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="reg-student-id">Student ID *</label>
                  <input
                    id="reg-student-id"
                    type="text"
                    required
                    placeholder="NIAT2026-104"
                    value={studentId}
                    onChange={(e) => setStudentId(e.target.value)}
                  />
                </div>
              </div>

              <div className="field">
                <label htmlFor="reg-mobile">Mobile Number *</label>
                <input
                  id="reg-mobile"
                  type="tel"
                  required
                  placeholder="+91 9876543210"
                  value={mobileNumber}
                  onChange={(e) => setMobileNumber(e.target.value)}
                />
              </div>

              <div className="form-grid">
                <div className="field">
                  <label htmlFor="reg-password">Password (min 8 chars) *</label>
                  <input
                    id="reg-password"
                    type="password"
                    required
                    minLength={8}
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="reg-confirm">Confirm Password *</label>
                  <input
                    id="reg-confirm"
                    type="password"
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                  />
                </div>
              </div>

              <button
                type="submit"
                className="btn btn-primary"
                style={{ width: '100%' }}
                disabled={submitting}
              >
                <UserPlus size={16} aria-hidden="true" />
                {submitting ? 'Creating Account...' : 'Create Student Account'}
              </button>
            </form>
          )}

          {mode === 'reset' && (
            <div>
              {otpCapabilities &&
                !otpCapabilities.emailOtpConfigured &&
                !otpCapabilities.smsOtpConfigured && (
                  <div className="alert alert-warning" role="status">
                    <strong>OTP Provider Setup Required:</strong> No real Email (SMTP) or SMS
                    (Twilio) provider is configured on the server yet.
                    <br />
                    {otpCapabilities.smsSetupHint}
                    <br />
                    Use <strong>Email &amp; Password</strong> login or registration above.
                  </div>
                )}

              <form onSubmit={handleResetPassword}>
                <div className="field">
                  <label htmlFor="otp-channel">Verification Channel</label>
                  <select
                    id="otp-channel"
                    value={otpChannel}
                    disabled={otpSent}
                    onChange={(e) => setOtpChannel(e.target.value as 'email' | 'sms')}
                  >
                    <option value="sms">Mobile SMS OTP (Twilio)</option>
                    <option value="email">College Email OTP (SMTP)</option>
                  </select>
                </div>

                <div className="field">
                  <label htmlFor="otp-target">
                    {otpChannel === 'sms' ? 'Registered Mobile Number *' : 'Registered Email *'}
                  </label>
                  <input
                    id="otp-target"
                    type={otpChannel === 'sms' ? 'tel' : 'email'}
                    required
                    disabled={otpSent}
                    value={otpTarget}
                    onChange={(e) => setOtpTarget(e.target.value)}
                  />
                </div>

                {!otpSent ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ width: '100%' }}
                    disabled={submitting || !otpTarget}
                    onClick={() => void handleSendOtp()}
                  >
                    <MailCheck size={16} aria-hidden="true" /> Send 6-Digit OTP
                  </button>
                ) : (
                  <>
                    <div className="tag-row" style={{ marginBottom: '0.85rem' }}>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={resendCooldown > 0 || submitting}
                        onClick={() => void handleSendOtp()}
                      >
                        {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend OTP'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => {
                          setOtpSent(false);
                          setOtpCode('');
                        }}
                      >
                        Change Contact
                      </button>
                    </div>

                    <div className="field">
                      <label htmlFor="otp-code">6-Digit OTP Code *</label>
                      <input
                        id="otp-code"
                        type="text"
                        inputMode="numeric"
                        pattern="\d{6}"
                        maxLength={6}
                        required
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value)}
                      />
                    </div>

                    <div className="form-grid">
                      <div className="field">
                        <label htmlFor="reset-new-pwd">New Password *</label>
                        <input
                          id="reset-new-pwd"
                          type="password"
                          required
                          minLength={8}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="reset-confirm-pwd">Confirm New Password *</label>
                        <input
                          id="reset-confirm-pwd"
                          type="password"
                          required
                          minLength={8}
                          value={confirmNewPassword}
                          onChange={(e) => setConfirmNewPassword(e.target.value)}
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      className="btn btn-primary"
                      style={{ width: '100%' }}
                      disabled={submitting}
                    >
                      <KeyRound size={16} aria-hidden="true" /> Verify OTP &amp; Reset Password
                    </button>
                  </>
                )}
              </form>
            </div>
          )}

          <p
            style={{
              marginTop: '1.15rem',
              marginBottom: 0,
              fontSize: '0.78rem',
              color: '#94a3b8',
              display: 'flex',
              alignItems: 'center',
              gap: '0.35rem'
            }}
          >
            <ShieldCheck size={14} aria-hidden="true" /> Passwords hashed with scrypt; sessions
            secured via HttpOnly cookies.
          </p>
        </main>
      </div>
    </div>
  );
}
