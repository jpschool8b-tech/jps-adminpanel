import { useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import { AlertCircle, Eye, EyeOff, Lock, LogOut, Sparkles } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { AboutUsContent } from '../../modules/AboutUsView';
import { Login3DBackdrop } from '../three/Login3DBackdrop';
import { Modal } from '../ui/Modal';
import { ThemeSwitcher } from '../ui/ThemeSwitcher';

export function AdminLoginView() {
  const {
    configured,
    loading,
    session,
    authError,
    signIn,
    signOut,
  } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!email.trim() || !password) {
      setFormError('Enter both your administrator email address and password.');
      return;
    }

    setSubmitting(true);
    const { error } = await signIn(email, password);
    setSubmitting(false);

    if (error) {
      setFormError(error);
    }
  };

  return (
    <div
      className="relative flex min-h-screen flex-col justify-center overflow-hidden px-4 py-12 sm:px-6 lg:px-8"
      style={{ backgroundColor: 'var(--erp-login-bg)' }}
    >
      {/* Interactive 3D Gyroscope Emblem & Constellation Backdrop */}
      <Login3DBackdrop />

      {/* Subtle radial contrast vignette around center card */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 48%, rgba(11, 25, 54, 0.16) 0%, var(--erp-login-vignette) 74%)',
        }}
      />

      {/* Theme Switcher Bar */}
      <div className="relative z-20 mx-auto mb-6 flex justify-center sm:absolute sm:right-6 sm:top-5 sm:mb-0">
        <ThemeSwitcher variant="login" />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
        className="relative z-10 mx-auto w-full max-w-md"
      >
        <div className="mb-7 text-center">
          <motion.div
            initial={{ opacity: 0, scale: 0.88 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.38, delay: 0.06, ease: [0.16, 1, 0.3, 1] }}
            className="mx-auto mb-4 h-16 w-16 overflow-hidden rounded-full border-2 border-amber-300/60 bg-white shadow-lg"
          >
            <img
              src="/assets/aistudio/image_3101c5ee.png"
              alt="Jaycees Public School Logo"
              className="h-full w-full object-cover object-left"
            />
          </motion.div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            JPS ERP
          </h1>
          <p className="mt-1 text-sm font-medium text-slate-200">
            School Admin Department Panel
          </p>
          <p className="mt-1 text-xs text-slate-300/80">
            Authorized administrator sign-in via Supabase Authentication
          </p>
        </div>

        <div className="rounded-xl border border-erp-border bg-erp-surface p-7 text-erp-ink shadow-2xl">
          {!configured ? (
            <div className="space-y-4">
              <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/45 dark:text-amber-100">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-300" />
                <div>
                  <p className="font-semibold">Supabase Configuration Required</p>
                  <p className="mt-1 leading-relaxed text-amber-800 dark:text-amber-200">
                    Connect your existing Supabase project by setting{' '}
                    <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-xs dark:bg-amber-900/60">
                      VITE_SUPABASE_URL
                    </code>{' '}
                    and{' '}
                    <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-xs dark:bg-amber-900/60">
                      VITE_SUPABASE_ANON_KEY
                    </code>{' '}
                    in the environment Secrets panel, then reload the application.
                  </p>
                </div>
              </div>
              <div className="border-t border-erp-border-subtle pt-4 text-xs leading-relaxed text-erp-muted">
                <p>Security policy: public registration is disabled and service-role keys are never used in browser code. All queries run under Supabase Row Level Security.</p>
              </div>
            </div>
          ) : session && authError ? (
            <div className="space-y-5">
              <div className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900 dark:border-red-900/70 dark:bg-red-950/45 dark:text-red-200">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-700 dark:text-red-300" />
                <div>
                  <p className="font-semibold">Administrator Access Denied</p>
                  <p className="mt-1 leading-relaxed">{authError}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={signOut}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-erp-accent px-4 py-2.5 text-sm font-medium text-erp-accent-fg transition-colors hover:bg-erp-accent-hover"
              >
                <LogOut className="h-4 w-4" />
                <span>Sign Out &amp; Switch Account</span>
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5" noValidate>
              {(formError || authError) && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3.5 text-sm text-red-900 dark:border-red-900/70 dark:bg-red-950/45 dark:text-red-200"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700 dark:text-red-300" />
                  <span>{formError || authError}</span>
                </div>
              )}

              <div>
                <label htmlFor="admin-email" className="block text-sm font-medium text-erp-ink-2">
                  Administrator Email
                </label>
                <input
                  id="admin-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@school.edu"
                  className="mt-1.5 w-full rounded-lg border border-erp-border bg-erp-surface px-3.5 py-2.5 text-sm text-erp-ink placeholder:text-erp-muted focus:border-erp-accent focus:outline-none focus:ring-2 focus:ring-erp-accent/20"
                />
              </div>

              <div>
                <label
                  htmlFor="admin-password"
                  className="block text-sm font-medium text-erp-ink-2"
                >
                  Password
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="admin-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full rounded-lg border border-erp-border bg-erp-surface py-2.5 pl-3.5 pr-10 text-sm text-erp-ink placeholder:text-erp-muted focus:border-erp-accent focus:outline-none focus:ring-2 focus:ring-erp-accent/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-erp-muted hover:text-erp-ink"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <motion.button
                type="submit"
                disabled={submitting || loading}
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.985 }}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-erp-accent px-4 py-2.5 text-sm font-medium text-erp-accent-fg shadow-sm transition-colors hover:bg-erp-accent-hover disabled:opacity-60"
              >
                <Lock className="h-4 w-4" />
                <span>
                  {submitting || loading
                    ? 'Verifying Credentials...'
                    : 'Sign In to Admin Panel'}
                </span>
              </motion.button>

              <div className="border-t border-erp-border-subtle pt-4 text-center text-xs text-erp-muted">
                Active <span className="font-mono text-erp-ink-2">role = &apos;admin&apos;</span>{' '}
                profile required · No public registration
              </div>
            </form>
          )}
        </div>

        <div className="mt-5 text-center">
          <button
            type="button"
            onClick={() => setAboutOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-blue-200/90 transition-colors hover:bg-white/10 hover:text-white whitespace-nowrap"
          >
            <Sparkles className="h-3.5 w-3.5 text-amber-300" />
            <span>About Us · Built by Class 8 Students</span>
          </button>
        </div>
      </motion.div>

      <Modal
        open={aboutOpen}
        title="About Us"
        subtitle="Three Young Minds. One Big Vision. A Smarter Future."
        maxWidthClass="max-w-3xl"
        onClose={() => setAboutOpen(false)}
      >
        <AboutUsContent compact />
      </Modal>
    </div>
  );
}
