import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
} from 'firebase/auth';
import gsap from 'gsap';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  Sparkles,
} from 'lucide-react';
import { auth, googleProvider, isFirebaseConfigured } from '../lib/firebase';
import type { DemoPersonaKey, DemoPersonaSummary } from '../types/demo';
import { fetchDemoPersonas } from '../services/demoApi';
import { diagAuth } from '../utils/authDiagnostics';
import NeuralNetworkBackground from './NeuralNetworkBackground';
import ThemeToggle from './ThemeToggle';

interface AuthScreenProps {
  onContinueLocalDemo?: () => void;
  onStartDemoSession?: (persona: DemoPersonaKey) => Promise<void>;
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

const FALLBACK_VISITOR_PERSONAS: DemoPersonaSummary[] = [
  {
    key: 'counselor',
    label: 'Counselor',
    role: 'counselor',
    displayName: 'Meera Krishnan',
    initials: 'MK',
    designation: 'Senior Admissions Counselor',
    email: 'meera.krishnan@demo.counseliq',
    centerIds: ['ctr_bengaluru'],
    centerSummary: 'Bengaluru Center',
    summary: 'Scoped to assigned Bengaluru leads, calls, notepad, and assigned counselor tasks.',
    permissions: [],
  },
  {
    key: 'admin',
    label: 'Admin',
    role: 'admin',
    displayName: 'Arjun Sengupta',
    initials: 'AS',
    designation: 'Regional Center Administrator',
    email: 'arjun.sengupta@demo.counseliq',
    centerIds: ['ctr_bengaluru', 'ctr_lucknow'],
    centerSummary: 'Bengaluru & Lucknow',
    summary: 'Center-level lead visibility, counselor task assignment, and center analytics.',
    permissions: [],
  },
  {
    key: 'lead',
    label: 'Team Lead',
    role: 'lead',
    displayName: 'Neha Kapoor',
    initials: 'NK',
    designation: 'Counseling Team Lead',
    email: 'neha.kapoor@demo.counseliq',
    centerIds: ['ctr_noida'],
    centerSummary: 'Noida Center',
    summary: 'Manages Noida center pipeline, follow-ups, and counselor task execution.',
    permissions: [],
  },
  {
    key: 'super_admin',
    label: 'Super Admin',
    role: 'super_admin',
    displayName: 'Vikramaditya Rao',
    initials: 'VR',
    designation: 'Platform Super Administrator',
    email: 'vikramaditya.rao@demo.counseliq',
    centerIds: ['ctr_bengaluru', 'ctr_lucknow', 'ctr_noida', 'ctr_pune'],
    centerSummary: 'All 4 Centers',
    summary: 'Organization-wide visibility across all centers, task oversight, and center creation.',
    permissions: [],
  },
];

export default function AuthScreen({
  onContinueLocalDemo,
  onStartDemoSession,
  isTransitioning = false,
}: AuthScreenProps) {
  const [mode, setMode] = useState<'signin' | 'reset'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [authSuccess, setAuthSuccess] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [showVisitorDemo, setShowVisitorDemo] = useState(false);
  const [demoPersonas, setDemoPersonas] = useState<DemoPersonaSummary[]>(FALLBACK_VISITOR_PERSONAS);
  const [loadingDemoKey, setLoadingDemoKey] = useState<DemoPersonaKey | null>(null);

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

  useEffect(() => {
    if (!showVisitorDemo || !onStartDemoSession) return;
    let cancelled = false;
    void fetchDemoPersonas()
      .then((list) => {
        if (!cancelled && Array.isArray(list) && list.length > 0) {
          setDemoPersonas(list);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [showVisitorDemo, onStartDemoSession]);

  const switchMode = (nextMode: 'signin' | 'reset') => {
    if (isSubmitting || illuminated) return;
    setMode(nextMode);
    setErrorMsg(null);
    setInfoMsg(null);
  };

  const handleLaunchVisitorDemo = async (personaKey: DemoPersonaKey) => {
    if (!onStartDemoSession || loadingDemoKey || isSubmitting) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setLoadingDemoKey(personaKey);
    try {
      await onStartDemoSession(personaKey);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start Visitor Demo session.');
    } finally {
      setLoadingDemoKey(null);
    }
  };

  const handleEmailSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!auth || illuminated) return;

    setErrorMsg(null);
    setInfoMsg(null);
    setIsSubmitting(true);

    try {
      if (mode === 'signin') {
        const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
        diagAuth('login_success', { method: 'password', uid: cred.user.uid });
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
              <div className="px-3 py-2 rounded-[8px] border border-[var(--border-primary)] bg-[var(--bg-auth-glass-segment)] font-mono text-[11px] text-[var(--text-auth-muted)] text-center">
                {mode === 'reset'
                  ? 'Reset Account Password'
                  : 'Authorized Staff Sign-In (Admin-Provisioned Access)'}
              </div>

              {/* Form */}
              <motion.form
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, delay: 0.18, ease: EASE_OUT }}
                onSubmit={handleEmailSubmit}
                className="space-y-4 text-[13px]"
              >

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
                            autoComplete="current-password"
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
                      disabled={isSubmitting || illuminated || loadingDemoKey !== null}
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

                    {onStartDemoSession && (
                      <div className="pt-2 border-t border-[var(--border-primary)] space-y-2.5">
                        <button
                          type="button"
                          onClick={() => setShowVisitorDemo((v) => !v)}
                          disabled={isSubmitting || illuminated}
                          className="w-full px-3 py-2.5 rounded-[8px] border border-[var(--border-primary)] bg-[var(--bg-auth-glass-segment)] hover:border-[var(--accent-primary)] transition-colors flex items-center justify-between gap-2 text-left"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <Sparkles className="w-3.5 h-3.5 shrink-0 text-[var(--text-primary)]" />
                            <div className="min-w-0">
                              <div className="font-mono text-[11px] font-bold text-[var(--text-primary)]">
                                Visitor Login (Live Demo)
                              </div>
                              <div className="text-[10px] text-[var(--text-auth-muted)] truncate">
                                Explore sandboxed workspaces across 4 role personas
                              </div>
                            </div>
                          </div>
                          {showVisitorDemo ? (
                            <ChevronUp className="w-4 h-4 shrink-0 text-[var(--text-auth-muted)]" />
                          ) : (
                            <ChevronDown className="w-4 h-4 shrink-0 text-[var(--text-auth-muted)]" />
                          )}
                        </button>

                        <AnimatePresence initial={false}>
                          {showVisitorDemo && (
                            <motion.div
                              key="visitor-demo-picker"
                              initial={{ opacity: 0, height: 0 }}
                              animate={{ opacity: 1, height: 'auto' }}
                              exit={{ opacity: 0, height: 0 }}
                              transition={{ duration: 0.22, ease: EASE_OUT }}
                              className="overflow-hidden"
                            >
                              <div className="p-2.5 rounded-[8px] border border-[var(--border-primary)] bg-[var(--bg-secondary)] space-y-2">
                                <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)] px-1">
                                  Select Sandbox Demo Persona (Isolated Session)
                                </div>
                                <div className="grid grid-cols-1 gap-1.5">
                                  {demoPersonas.map((p) => {
                                    const busy = loadingDemoKey === p.key;
                                    return (
                                      <button
                                        key={p.key}
                                        type="button"
                                        disabled={loadingDemoKey !== null}
                                        onClick={() => void handleLaunchVisitorDemo(p.key)}
                                        className="w-full p-2.5 rounded-[8px] border border-[var(--border-primary)] bg-[var(--bg-card)] hover:border-[var(--accent-primary)] text-left transition-colors flex items-center justify-between gap-2.5"
                                      >
                                        <div className="flex items-center gap-2.5 min-w-0">
                                          <span className="w-7 h-7 rounded-full border border-[var(--border-primary)] bg-[var(--bg-secondary)] font-mono text-[10px] font-bold flex items-center justify-center shrink-0">
                                            {p.initials}
                                          </span>
                                          <div className="min-w-0">
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                              <span className="font-mono text-[11px] font-bold text-[var(--text-primary)]">
                                                {p.label}
                                              </span>
                                              <span className="font-mono text-[10px] text-[var(--text-muted)]">
                                                · {p.centerSummary}
                                              </span>
                                            </div>
                                            <p className="text-[11px] text-[var(--text-secondary)] truncate">
                                              {p.displayName} — {p.designation}
                                            </p>
                                          </div>
                                        </div>
                                        {busy ? (
                                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                                        ) : (
                                          <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] shrink-0">
                                            Enter
                                          </span>
                                        )}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    )}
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
