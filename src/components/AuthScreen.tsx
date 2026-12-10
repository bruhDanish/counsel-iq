import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import gsap from 'gsap';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  User,
} from 'lucide-react';
import { auth, googleProvider, isFirebaseConfigured } from '../lib/firebase';
import { diagAuth } from '../utils/authDiagnostics';
import NeuralNetworkBackground from './NeuralNetworkBackground';
import ThemeToggle from './ThemeToggle';

interface AuthScreenProps {
  onContinueLocalDemo?: () => void;
  isTransitioning?: boolean;
}

function formatFirebaseAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code ?? '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password. Please check your credentials and try again.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password should be at least 6 characters long.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in popup was closed before completing sign-in.';
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked by your browser. Please allow popups for this site and retry.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized in Firebase Authentication Console yet.';
    case 'auth/operation-not-allowed':
      return 'This sign-in method is not enabled in Firebase Authentication Console yet.';
    case 'auth/network-request-failed':
      return 'Network request failed while contacting Firebase Authentication. Check your connection and retry.';
    case 'auth/internal-error':
      return 'Firebase authentication encountered an internal initialization error. Refresh the page or check browser extensions/Authorized Domains.';
    default:
      return err instanceof Error ? err.message : 'Authentication failed. Please try again.';
  }
}

const EASE_OUT = [0.22, 1, 0.36, 1] as const;

const PUBLIC_SIGNUP_ENABLED =
  import.meta.env?.VITE_PUBLIC_SIGNUP_ENABLED?.trim().toLowerCase() !== 'false';

const ALLOWED_SIGNUP_DOMAINS = (import.meta.env?.VITE_ALLOWED_EMAIL_DOMAINS ?? '')
  .split(',')
  .map((d: string) => d.trim().toLowerCase())
  .filter(Boolean);

function isEmailAllowedForSignup(rawEmail: string): boolean {
  if (ALLOWED_SIGNUP_DOMAINS.length === 0) return true;
  const domain = rawEmail.trim().toLowerCase().split('@')[1] ?? '';
  return ALLOWED_SIGNUP_DOMAINS.includes(domain);
}

export default function AuthScreen({
  onContinueLocalDemo,
  isTransitioning = false,
}: AuthScreenProps) {
  const [mode, setMode] = useState<'signin' | 'signup' | 'reset'>('signin');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [authSuccess, setAuthSuccess] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const authStageRef = useRef<HTMLDivElement | null>(null);
  const loadingStatusRef = useRef<HTMLDivElement | null>(null);

  const illuminated = authSuccess || isTransitioning;

  useEffect(() => {
    const stageEl = authStageRef.current;
    const statusEl = loadingStatusRef.current;
    if (!stageEl || !statusEl) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const ctx = gsap.context(() => {
      if (!illuminated) {
        gsap.set(stageEl, { clearProps: 'opacity,transform' });
        gsap.set(statusEl, { opacity: 0, y: 10 });
        return;
      }

      if (prefersReducedMotion) {
        gsap.set(stageEl, { opacity: 0 });
        gsap.set(statusEl, { opacity: 1, y: 0 });
        return;
      }

      const tl = gsap.timeline();
      tl.to(
        stageEl,
        {
          opacity: 0,
          y: -8,
          scale: 0.96,
          duration: 0.3,
          ease: 'power3.out',
        },
        0
      ).fromTo(
        statusEl,
        { opacity: 0, y: 10 },
        {
          opacity: 1,
          y: 0,
          duration: 0.34,
          ease: 'power2.out',
        },
        0.18
      );
    });

    return () => ctx.revert();
  }, [illuminated]);

  const switchMode = (nextMode: 'signin' | 'signup' | 'reset') => {
    if (isSubmitting || illuminated) return;
    if (nextMode === 'signup' && !PUBLIC_SIGNUP_ENABLED) {
      setErrorMsg('Self-service account creation is disabled. Please contact your institution administrator.');
      return;
    }
    setMode(nextMode);
    setErrorMsg(null);
    setInfoMsg(null);
  };

  const handleEmailSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!auth || illuminated) return;

    setErrorMsg(null);
    setInfoMsg(null);

    if (mode === 'signup') {
      if (!PUBLIC_SIGNUP_ENABLED) {
        setErrorMsg('Self-service account creation is disabled by administrator policy.');
        return;
      }
      if (!isEmailAllowedForSignup(email)) {
        setErrorMsg(
          `Registration is restricted to approved institutional domains (${ALLOWED_SIGNUP_DOMAINS.join(', ')}).`
        );
        return;
      }
    }

    setIsSubmitting(true);

    try {
      if (mode === 'signin') {
        const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
        diagAuth('login_success', { method: 'password', uid: cred.user.uid });
        setAuthSuccess(true);
      } else if (mode === 'signup') {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        if (displayName.trim()) {
          await updateProfile(cred.user, { displayName: displayName.trim() }).catch(() => {});
          await cred.user.getIdToken(true).catch(() => {});
        }
        await sendEmailVerification(cred.user).catch(() => {});
        diagAuth('login_success', { method: 'signup', uid: cred.user.uid });
        setAuthSuccess(true);
      } else {
        await sendPasswordResetEmail(auth, email.trim());
        setInfoMsg('Password reset link sent. Check your inbox and return to sign in.');
        setMode('signin');
      }
    } catch (err) {
      const code = (err as { code?: string })?.code ?? 'unknown';
      diagAuth('login_failure', { method: mode, code });
      setErrorMsg(formatFirebaseAuthError(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (!auth || !googleProvider || illuminated) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setIsSubmitting(true);

    try {
      const cred = await signInWithPopup(auth, googleProvider);
      diagAuth('login_success', { method: 'google', uid: cred.user.uid });
      setAuthSuccess(true);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? 'unknown';
      diagAuth('login_failure', { method: 'google', code });
      setErrorMsg(formatFirebaseAuthError(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative min-h-[100dvh] bg-[var(--bg-main)] flex flex-col items-center justify-center p-3 sm:p-4 overflow-x-hidden">
        <NeuralNetworkBackground illuminated={illuminated} />

        <div
          ref={loadingStatusRef}
          aria-live="polite"
          className="fixed inset-0 z-20 pointer-events-none flex flex-col items-center justify-center opacity-0"
        >
          <div className="mt-[200px] sm:mt-[255px] flex flex-col items-center gap-1.5 text-center px-4">
            <span className="font-mono text-[13px] font-bold tracking-tight text-[var(--text-primary)]">
              CounselIQ
            </span>
            <span className="font-mono text-[11px] text-[var(--text-secondary)]">
              Initializing workspace...
            </span>
          </div>
        </div>

        <div
          ref={authStageRef}
          style={{ pointerEvents: illuminated ? 'none' : 'auto' }}
          className="relative z-10 w-full max-w-[430px]"
        >
          <motion.div
            layout
            initial={{ opacity: 0, y: 16, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{
              duration: 0.4,
              ease: EASE_OUT,
              layout: { duration: 0.25, ease: EASE_OUT },
            }}
            className="ciq-auth-glass overflow-hidden"
          >
          {/* Card Header */}
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, delay: 0.06, ease: EASE_OUT }}
            className="px-4 sm:px-6 py-4 sm:py-5 border-b border-[var(--border-primary)] bg-[var(--bg-auth-glass-header)]"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[20px] font-bold tracking-tight text-[var(--text-primary)]">
                    CounselIQ
                  </span>
                  <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-[var(--bg-auth-glass-segment)] text-[var(--text-auth-label)] border border-[var(--border-primary)]">
                    AI
                  </span>
                </div>
                <p className="text-[13px] text-[var(--text-auth-muted)] mt-1">
                  Admissions Intelligence &amp; Co-Pilot Workspace
                </p>
              </div>
              <div className="shrink-0">
                <ThemeToggle />
              </div>
            </div>
          </motion.div>

          {!isFirebaseConfigured ? (
            <div className="p-4 sm:p-6 space-y-4 text-[13px] bg-transparent">
              <div
                className="p-4 rounded-[8px] border space-y-2"
                style={{
                  backgroundColor: 'var(--status-warning-bg)',
                  borderColor: 'var(--status-warning-border)',
                  color: 'var(--status-warning-text)',
                }}
              >
                <div className="flex items-center gap-2 font-mono text-[12px] font-bold">
                  <Database className="w-4 h-4 shrink-0" />
                  Firebase Configuration Needed in .env
                </div>
                <p className="leading-relaxed">
                  Add your Firebase Web App credentials from Firebase Console → Project Settings to{' '}
                  <code className="font-mono bg-[var(--bg-elevated)] px-1.5 py-0.5 rounded border border-[var(--border-primary)]">
                    .env
                  </code>{' '}
                  and restart{' '}
                  <code className="font-mono bg-[var(--bg-elevated)] px-1.5 py-0.5 rounded border border-[var(--border-primary)]">
                    npm run dev
                  </code>
                  :
                </p>
                <pre className="p-3 bg-[var(--bg-elevated)] border border-[var(--border-primary)] rounded-[8px] font-mono text-[11px] text-[var(--text-primary)] overflow-x-auto">
{`VITE_FIREBASE_API_KEY="..."
VITE_FIREBASE_AUTH_DOMAIN="..."
VITE_FIREBASE_PROJECT_ID="..."
VITE_FIREBASE_STORAGE_BUCKET="..."
VITE_FIREBASE_MESSAGING_SENDER_ID="..."
VITE_FIREBASE_APP_ID="..."`}
                </pre>
              </div>

              {onContinueLocalDemo && (
                <button
                  type="button"
                  onClick={onContinueLocalDemo}
                  className="ciq-btn-primary w-full"
                >
                  Continue in Local Offline Mode (Until Keys Are Added)
                </button>
              )}
            </div>
          ) : (
            <div className="p-4 sm:p-6 space-y-5 bg-transparent">
              {/* Animated Mode Switcher */}
              {PUBLIC_SIGNUP_ENABLED ? (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.3, delay: 0.12, ease: EASE_OUT }}
                  className="relative grid grid-cols-2 p-1 bg-[var(--bg-auth-glass-segment)] border border-[var(--border-primary)] rounded-[10px]"
                  role="tablist"
                  aria-label="Authentication mode"
                >
                  {(
                    [
                      ['signin', 'Sign In'],
                      ['signup', 'Create Account'],
                    ] as const
                  ).map(([key, label]) => {
                    const active = mode === key || (mode === 'reset' && key === 'signin');
                    return (
                      <button
                        key={key}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => switchMode(key)}
                        className={`relative z-10 py-2 font-mono text-[12px] rounded-[7px] transition-colors ${
                          active
                            ? 'font-bold text-[var(--btn-primary-text)]'
                            : 'font-normal text-[var(--text-auth-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="auth-active-tab"
                            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                            className="absolute inset-0 rounded-[7px] bg-[var(--btn-primary-bg)] -z-10"
                          />
                        )}
                        {label}
                      </button>
                    );
                  })}
                </motion.div>
              ) : (
                <div className="px-3 py-2 rounded-[8px] border border-[var(--border-primary)] bg-[var(--bg-auth-glass-segment)] font-mono text-[11px] text-[var(--text-auth-muted)] text-center">
                  Authorized Counselor Sign-In (Admin-Provisioned Access)
                </div>
              )}

              {/* Form */}
              <motion.form
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, delay: 0.18, ease: EASE_OUT }}
                onSubmit={handleEmailSubmit}
                className="space-y-4 text-[13px]"
              >
                <AnimatePresence initial={false}>
                  {mode === 'signup' && (
                    <motion.div
                      key="signup-name-field"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.24, ease: EASE_OUT }}
                      className="overflow-hidden"
                    >
                      <div className="pb-0.5">
                        <label
                          htmlFor="auth-name"
                          className="block font-mono text-[11px] font-bold text-[var(--text-auth-label)] mb-1.5"
                        >
                          Counselor Full Name
                        </label>
                        <div className="relative">
                          <User className="w-4 h-4 text-[var(--text-auth-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            id="auth-name"
                            type="text"
                            required={mode === 'signup'}
                            value={displayName}
                            onChange={(e) => setDisplayName(e.target.value)}
                            placeholder="e.g., Ananya Sharma"
                            disabled={isSubmitting || illuminated}
                            className="ciq-input w-full pl-10 bg-[var(--bg-auth-glass-input)]"
                          />
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                <div>
                  <label
                    htmlFor="auth-email"
                    className="block font-mono text-[11px] font-bold text-[var(--text-auth-label)] mb-1.5"
                  >
                    Work Email
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[var(--text-auth-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="auth-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="counselor@university.edu"
                      disabled={isSubmitting || illuminated}
                      className="ciq-input w-full pl-10 bg-[var(--bg-auth-glass-input)]"
                    />
                  </div>
                </div>

                <AnimatePresence initial={false}>
                  {mode !== 'reset' && (
                    <motion.div
                      key="password-field"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.24, ease: EASE_OUT }}
                      className="overflow-hidden"
                    >
                      <div className="pb-0.5">
                        <div className="flex items-center justify-between mb-1.5">
                          <label
                            htmlFor="auth-password"
                            className="block font-mono text-[11px] font-bold text-[var(--text-auth-label)]"
                          >
                            Password
                          </label>
                          {mode === 'signin' && (
                            <button
                              type="button"
                              onClick={() => switchMode('reset')}
                              className="font-mono text-[11px] font-bold text-[var(--text-auth-label)] hover:text-[var(--text-primary)] underline underline-offset-2 transition-colors"
                            >
                              Forgot password?
                            </button>
                          )}
                        </div>
                        <div className="relative">
                          <Lock className="w-4 h-4 text-[var(--text-auth-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            id="auth-password"
                            type={showPassword ? 'text' : 'password'}
                            required
                            minLength={6}
                            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="••••••••"
                            disabled={isSubmitting || illuminated}
                            className="ciq-input w-full pl-10 pr-11 bg-[var(--bg-auth-glass-input)]"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((v) => !v)}
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                            title={showPassword ? 'Hide password' : 'Show password'}
                            disabled={isSubmitting || illuminated}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded text-[var(--text-auth-muted)] hover:text-[var(--text-primary)] transition-colors"
                          >
                            {showPassword ? (
                              <EyeOff className="w-4 h-4" />
                            ) : (
                              <Eye className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                <AnimatePresence mode="wait">
                  {errorMsg && (
                    <motion.div
                      key="auth-error"
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.18 }}
                      className="p-3 rounded-[8px] border flex items-start gap-2 text-[12px]"
                      style={{
                        backgroundColor: 'var(--status-danger-bg)',
                        borderColor: 'var(--status-danger-border)',
                        color: 'var(--status-danger-text)',
                      }}
                    >
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{errorMsg}</span>
                    </motion.div>
                  )}

                  {infoMsg && (
                    <motion.div
                      key="auth-info"
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.18 }}
                      className="p-3 rounded-[8px] border flex items-start gap-2 text-[12px]"
                      style={{
                        backgroundColor: 'var(--status-success-bg)',
                        borderColor: 'var(--status-success-border)',
                        color: 'var(--status-success-text)',
                      }}
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{infoMsg}</span>
                    </motion.div>
                  )}

                  {illuminated && (
                    <motion.div
                      key="auth-success"
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.2 }}
                      className="p-3 rounded-[8px] border flex items-center gap-2 font-mono text-[12px] font-bold"
                      style={{
                        backgroundColor: 'var(--status-success-bg)',
                        borderColor: 'var(--status-success-border)',
                        color: 'var(--status-success-text)',
                      }}
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>Authenticated — Entering Workspace...</span>
                    </motion.div>
                  )}
                </AnimatePresence>

                <button
                  type="submit"
                  disabled={isSubmitting || illuminated}
                  className="ciq-btn-primary w-full !min-h-[40px]"
                >
                  {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  {illuminated
                    ? 'Entering Workspace...'
                    : mode === 'signin'
                      ? 'Sign In to Workspace'
                      : mode === 'signup'
                        ? 'Create Account & Initialize DB'
                        : 'Send Password Reset Link'}
                </button>

                {mode === 'reset' && (
                  <button
                    type="button"
                    onClick={() => switchMode('signin')}
                    className="ciq-btn-ghost w-full"
                  >
                    Back to Sign In
                  </button>
                )}
              </motion.form>

              {/* SSO Divider + Google Sign-In */}
              <AnimatePresence initial={false}>
                {mode !== 'reset' && (
                  <motion.div
                    key="google-sso-block"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.25, delay: 0.22, ease: EASE_OUT }}
                    className="space-y-4"
                  >
                    <div className="flex items-center gap-3">
                      <div className="h-px flex-1 bg-[var(--border-primary)]" />
                      <span className="font-mono text-[11px] uppercase text-[var(--text-auth-muted)]">
                        Or continue with
                      </span>
                      <div className="h-px flex-1 bg-[var(--border-primary)]" />
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleGoogleSignIn()}
                      disabled={isSubmitting || illuminated}
                      className="ciq-btn-secondary w-full !min-h-[40px]"
                    >
                      <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          fill="#4285F4"
                          d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                        />
                        <path
                          fill="#34A853"
                          d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                        />
                        <path
                          fill="#EA4335"
                          d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                        />
                      </svg>
                      Continue with Google
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}
        </motion.div>
        </div>
      </div>
    </MotionConfig>
  );
}
