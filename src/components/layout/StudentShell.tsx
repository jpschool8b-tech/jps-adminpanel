import { useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  LayoutDashboard,
  LogOut,
  Menu,
  Sparkles,
  UserCircle2,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { StudentAvatar } from '../ui/StudentAvatar';
import { ThemeSwitcher } from '../ui/ThemeSwitcher';

export type StudentPortalRoute = 'dashboard' | 'profile' | 'about-us';

interface StudentShellProps {
  activeRoute: StudentPortalRoute;
  onNavigate: (route: StudentPortalRoute) => void;
  studentName: string;
  studentSr?: string | null;
  studentClassLabel?: string | null;
  photoUrl?: string | null;
  children: ReactNode;
}

const STUDENT_NAV_ITEMS: Array<{
  id: StudentPortalRoute;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'profile', label: 'My Profile', icon: UserCircle2 },
];

export function StudentShell({
  activeRoute,
  onNavigate,
  studentName,
  studentSr,
  studentClassLabel,
  photoUrl,
  children,
}: StudentShellProps) {
  const { signOut } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  const currentLabel =
    activeRoute === 'profile'
      ? 'My Profile'
      : activeRoute === 'about-us'
      ? 'About Us'
      : 'Student Dashboard';

  const renderNav = (isMobile = false) => (
    <>
      <nav className="erp-sidebar-scroll flex-1 space-y-5 overflow-y-auto px-3 py-4" aria-label="Student Navigation">
        <div>
          <p className="mb-1.5 px-2.5 text-[11px] font-semibold tracking-wider text-blue-200/55 uppercase">
            Student Panel
          </p>
          <ul className="space-y-1">
            {STUDENT_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeRoute === item.id;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onNavigate(item.id);
                      setMobileOpen(false);
                    }}
                    className={`relative flex w-full items-center gap-3 rounded-lg px-2.5 py-2.5 text-sm font-medium transition-colors ${
                      active
                        ? 'text-erp-accent-fg'
                        : 'text-slate-200/85 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId={isMobile ? 'student-nav-mobile' : 'student-nav-desktop'}
                        transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                        className="erp-sidebar-active absolute inset-0 rounded-lg"
                      />
                    )}
                    <Icon className="relative z-10 h-4 w-4 shrink-0" />
                    <span className="relative z-10 truncate whitespace-nowrap">{item.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </nav>

      <div className="space-y-2 border-t border-white/10 px-3 py-3">
        <button
          type="button"
          onClick={() => {
            onNavigate('about-us');
            setMobileOpen(false);
          }}
          className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold transition-colors ${
            activeRoute === 'about-us'
              ? 'erp-sidebar-active'
              : 'bg-white/[0.06] text-slate-100/90 hover:bg-white/15 hover:text-white'
          }`}
        >
          <span className="flex items-center gap-2 min-w-0">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-300" />
            <span className="truncate whitespace-nowrap">About Us</span>
          </span>
          <span className="text-[10px] font-medium text-amber-200/90 whitespace-nowrap shrink-0">
            Class 8
          </span>
        </button>

        <button
          type="button"
          onClick={() => void signOut()}
          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium text-red-200 transition-colors hover:bg-red-500/20 hover:text-white"
        >
          <LogOut className="h-3.5 w-3.5 shrink-0" />
          <span className="whitespace-nowrap">Sign Out</span>
        </button>
      </div>
    </>
  );

  return (
    <div className="flex min-h-screen bg-erp-canvas text-erp-ink">
      {/* Desktop Sidebar */}
      <aside className="erp-sidebar-surface hidden border-r text-slate-100 lg:flex lg:w-[260px] lg:flex-col lg:shrink-0">
        <div className="flex h-16 items-center gap-2.5 border-b border-white/10 px-4">
          <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full border border-amber-300/60 bg-white shadow-xs">
            <img
              src="/assets/aistudio/image_3101c5ee.png"
              alt="JPS Logo"
              className="h-full w-full object-cover object-left"
            />
          </div>
          <div className="min-w-0">
            <span className="block font-display text-base font-bold tracking-tight text-white whitespace-nowrap truncate">
              JPS ERP
            </span>
            <span className="block text-[11px] text-blue-200/75 whitespace-nowrap truncate">
              Student Portal
            </span>
          </div>
        </div>

        {/* Sidebar Student Identity Card */}
        <div className="border-b border-white/10 px-4 py-4">
          <div className="flex items-center gap-3">
            <StudentAvatar
              name={studentName}
              src={photoUrl}
              size="md"
              className="border-white/30 shadow-sm"
            />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-white">{studentName}</p>
              <p className="truncate text-xs text-blue-100/75">
                {studentClassLabel || 'Student'}
                {studentSr ? ` · SR ${studentSr}` : ''}
              </p>
            </div>
          </div>
        </div>

        {renderNav(false)}
      </aside>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="fixed inset-0 bg-black/60 backdrop-blur-[2px]"
              onClick={() => setMobileOpen(false)}
              aria-hidden="true"
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', stiffness: 380, damping: 36 }}
              className="erp-sidebar-surface relative z-10 flex w-72 max-w-[85vw] flex-col text-slate-100 shadow-2xl"
            >
              <div className="flex h-16 items-center justify-between border-b border-white/10 px-4">
                <div className="flex items-center gap-2.5">
                  <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full border border-amber-300/60 bg-white">
                    <img
                      src="/assets/aistudio/image_3101c5ee.png"
                      alt="JPS Logo"
                      className="h-full w-full object-cover object-left"
                    />
                  </div>
                  <span className="font-display text-base font-bold text-white">JPS Student</span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  className="rounded-lg p-1.5 text-slate-200/80 hover:bg-white/10 hover:text-white"
                  aria-label="Close navigation menu"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              {renderNav(true)}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header
          className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-erp-border px-4 backdrop-blur-md sm:px-6"
          style={{ background: 'var(--erp-topbar-bg)' }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-2 text-erp-ink-2 hover:bg-erp-surface-hover lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm text-erp-muted whitespace-nowrap truncate">
              <span className="font-semibold text-erp-accent-text">Student Portal</span>
              <span aria-hidden="true">/</span>
              <span className="font-medium text-erp-ink">{currentLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <ThemeSwitcher variant="header" />
            <button
              type="button"
              onClick={() => onNavigate('profile')}
              className="inline-flex items-center gap-2 rounded-lg border border-erp-border bg-erp-surface px-2.5 py-1.5 text-xs font-medium text-erp-ink-2 transition-colors hover:bg-erp-surface-hover whitespace-nowrap shrink-0"
              title="Open Student Profile"
            >
              <StudentAvatar name={studentName} src={photoUrl} size="xs" />
              <span className="hidden sm:inline max-w-[130px] truncate">{studentName}</span>
            </button>
            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-erp-border bg-erp-surface px-2.5 py-1.5 text-xs font-medium text-red-700 dark:text-red-300 transition-colors hover:bg-red-50 dark:hover:bg-red-950/50 whitespace-nowrap shrink-0"
              aria-label="Sign out"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Sign Out</span>
            </button>
          </div>
        </header>

        <main className="erp-subtle-grid flex-1 p-4 sm:p-6 lg:p-8">
          <div className="mx-auto max-w-[1200px]">{children}</div>
        </main>
      </div>
    </div>
  );
}
