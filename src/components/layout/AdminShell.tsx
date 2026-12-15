import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Award,
  Bell,
  BookOpen,
  Bus,
  CalendarClock,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  GraduationCap,
  HeartPulse,
  KeyRound,
  LayoutDashboard,
  ListOrdered,
  LogOut,
  Megaphone,
  Menu,
  MessageSquareLock,
  School,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  UserCheck,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { getDisplayName } from '../../lib/erpHelpers';
import { supabase } from '../../lib/supabase';
import type { AppRoute } from '../../types/erp';
import { ThemeSwitcher } from '../ui/ThemeSwitcher';

interface NavItem {
  id: AppRoute;
  label: string;
  icon: typeof LayoutDashboard;
  group: 'Overview' | 'Academics & People' | 'Families & Comms' | 'Campus Operations' | 'System';
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'Overview' },
  { id: 'students', label: 'Students', icon: GraduationCap, group: 'Academics & People' },
  { id: 'roll-numbers', label: 'Roll Numbers', icon: ListOrdered, group: 'Academics & People' },
  { id: 'student-accounts', label: 'Student Accounts', icon: UserCheck, group: 'Academics & People' },
  { id: 'teachers', label: 'Teachers', icon: UserCog, group: 'Academics & People' },
  { id: 'teacher-accounts', label: 'Teacher Accounts', icon: ShieldCheck, group: 'Academics & People' },
  { id: 'classes', label: 'Classes & Subjects', icon: BookOpen, group: 'Academics & People' },
  { id: 'timetable', label: 'Timetable', icon: CalendarClock, group: 'Academics & People' },
  { id: 'attendance', label: 'Attendance', icon: CheckSquare, group: 'Academics & People' },
  { id: 'homework', label: 'Homework', icon: ClipboardCheck, group: 'Academics & People' },
  { id: 'promotion', label: 'Year Promotion', icon: School, group: 'Academics & People' },
  { id: 'parents', label: 'Parents', icon: Users, group: 'Families & Comms' },
  { id: 'communication', label: 'Parent–Teacher', icon: MessageSquareLock, group: 'Families & Comms' },
  { id: 'pin-resets', label: 'Parent PIN Reset', icon: KeyRound, group: 'Families & Comms' },
  { id: 'announcements', label: 'Announcements & Events', icon: Megaphone, group: 'Families & Comms' },
  { id: 'transport', label: 'Transport & GPS', icon: Bus, group: 'Campus Operations' },
  { id: 'sick-room', label: 'Sick Room & Infirmary', icon: HeartPulse, group: 'Campus Operations' },
  { id: 'parliament', label: 'Parliament & Duties', icon: Award, group: 'Campus Operations' },
  { id: 'settings', label: 'Admin Settings', icon: Settings, group: 'System' },
  { id: 'about-us', label: 'About Us', icon: Sparkles, group: 'System' },
];

interface LiveAlerts {
  pendingPinResets: number;
  lowStockMedicines: number;
  activeTrips: number;
}

interface AdminShellProps {
  activeRoute: AppRoute;
  onNavigate: (route: AppRoute, searchHint?: string) => void;
  children: ReactNode;
}

export function AdminShell({ activeRoute, onNavigate, children }: AdminShellProps) {
  const { user, profile, signOut } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [quickSearch, setQuickSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [alerts, setAlerts] = useState<LiveAlerts>({
    pendingPinResets: 0,
    lowStockMedicines: 0,
    activeTrips: 0,
  });

  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) setNotifOpen(false);
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) setProfileOpen(false);
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) setSearchOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    if (!supabase) return;
    let active = true;

    const loadAlerts = async () => {
      try {
        const [pinRes, medRes, tripRes] = await Promise.all([
          supabase!
            .from('parent_message_pin_reset_requests')
            .select('*', { count: 'exact', head: true })
            .eq('status', 'pending'),
          supabase!.from('medicines').select('*'),
          supabase!.from('bus_trips').select('*'),
        ]);

        if (!active) return;

        const lowStockCount = Array.isArray(medRes.data)
          ? medRes.data.filter((m: any) => {
              const qty = Number(m.stock_quantity ?? m.quantity ?? m.stock ?? 0);
              const min = Number(m.min_stock_level ?? m.reorder_level ?? 10);
              return !Number.isNaN(qty) && qty <= min;
            }).length
          : 0;

        const activeTripCount = Array.isArray(tripRes.data)
          ? tripRes.data.filter((t: any) => {
              const s = String(t.status ?? '').toLowerCase();
              return s === 'active' || s === 'in_progress' || s === 'ongoing' || s === 'started';
            }).length
          : 0;

        setAlerts({
          pendingPinResets: pinRes.count ?? 0,
          lowStockMedicines: lowStockCount,
          activeTrips: activeTripCount,
        });
      } catch {
        // Keep counts at zero if restricted by RLS
      }
    };

    void loadAlerts();
    return () => {
      active = false;
    };
  }, [activeRoute]);

  const matchingNavItems = quickSearch.trim()
    ? NAV_ITEMS.filter((item) =>
        item.label.toLowerCase().includes(quickSearch.trim().toLowerCase()),
      )
    : [];

  const totalNotifs = alerts.pendingPinResets + alerts.lowStockMedicines;
  const adminName = getDisplayName(profile, user?.email ?? 'Administrator');
  const currentItem = NAV_ITEMS.find((i) => i.id === activeRoute) ?? NAV_ITEMS[0];

  const groups: Array<NavItem['group']> = [
    'Overview',
    'Academics & People',
    'Families & Comms',
    'Campus Operations',
    'System',
  ];

  const renderSidebarNav = (isMobile = false) => (
    <>
      <nav
        className="erp-sidebar-scroll flex-1 space-y-5 overflow-y-auto px-3 py-4"
        aria-label="Primary Sidebar"
      >
        {groups.map((group) => {
          const items = NAV_ITEMS.filter((i) => i.group === group && i.id !== 'about-us');
          return (
            <div key={group}>
              {(!collapsed || isMobile) && (
                <p className="mb-1.5 px-2.5 text-[11px] font-semibold tracking-wider text-blue-200/55 uppercase">
                  {group}
                </p>
              )}
              <ul className="space-y-0.5">
                {items.map((item) => {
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
                        title={collapsed && !isMobile ? item.label : undefined}
                        className={`relative flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors ${
                          active
                            ? 'text-erp-accent-fg'
                            : 'text-slate-200/80 hover:bg-white/10 hover:text-white'
                        } ${collapsed && !isMobile ? 'justify-center' : ''}`}
                      >
                        {active && (
                          <motion.span
                            layoutId={isMobile ? 'sidebar-active-mobile' : 'sidebar-active-desktop'}
                            transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                            className="erp-sidebar-active absolute inset-0 rounded-lg"
                          />
                        )}
                        <Icon className="relative z-10 h-4 w-4 shrink-0" />
                        {(!collapsed || isMobile) && (
                          <span className="relative z-10 truncate whitespace-nowrap">{item.label}</span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      {/* Dedicated Small Bottom About Us Tab */}
      <div className="border-t border-white/10 px-3 py-2.5">
        <button
          type="button"
          onClick={() => {
            onNavigate('about-us');
            setMobileOpen(false);
          }}
          title={collapsed && !isMobile ? 'About Us' : undefined}
          className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition-colors ${
            activeRoute === 'about-us'
              ? 'erp-sidebar-active'
              : 'bg-white/[0.06] text-slate-100/90 hover:bg-white/15 hover:text-white'
          } ${collapsed && !isMobile ? 'justify-center' : 'justify-between'}`}
        >
          <span className="flex items-center gap-2 min-w-0">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-300" />
            {(!collapsed || isMobile) && (
              <span className="truncate whitespace-nowrap">About Us</span>
            )}
          </span>
          {(!collapsed || isMobile) && (
            <span className="text-[10px] font-medium text-amber-200/90 whitespace-nowrap shrink-0">
              Class 8
            </span>
          )}
        </button>
      </div>
    </>
  );

  return (
    <div className="flex min-h-screen bg-erp-canvas text-erp-ink">
      {/* Desktop Sidebar */}
      <aside
        className={`erp-sidebar-surface hidden border-r text-slate-100 lg:flex lg:flex-col lg:shrink-0 transition-[width] duration-150 ${
          collapsed ? 'lg:w-[72px]' : 'lg:w-[260px]'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-white/10 px-4">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full border border-amber-300/60 bg-white shadow-xs">
              <img
                src="/assets/aistudio/image_3101c5ee.png"
                alt="JPS Logo"
                className="h-full w-full object-cover object-left"
              />
            </div>
            {!collapsed && (
              <span className="font-display text-base font-bold tracking-tight text-white whitespace-nowrap truncate">
                JPS ERP
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="rounded-lg p-1.5 text-slate-200/75 transition-colors hover:bg-white/10 hover:text-white"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>
        {renderSidebarNav(false)}
      </aside>

      {/* Mobile Drawer Sidebar */}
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
                  <span className="font-display text-base font-bold text-white">
                    JPS ERP
                  </span>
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
              {renderSidebarNav(true)}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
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
            <div className="hidden sm:flex items-center gap-2 text-sm text-erp-muted whitespace-nowrap">
              <span className="font-semibold text-erp-accent-text">JPS ERP</span>
              <span aria-hidden="true">/</span>
              <span className="font-medium text-erp-ink">{currentItem.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {/* Global Quick Jump / Search */}
            <div ref={searchRef} className="relative hidden md:block w-52 lg:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-erp-muted" />
              <input
                type="search"
                value={quickSearch}
                onFocus={() => setSearchOpen(true)}
                onChange={(e) => {
                  setQuickSearch(e.target.value);
                  setSearchOpen(true);
                }}
                placeholder="Jump to module or search..."
                className="w-full rounded-lg border border-erp-border bg-erp-surface-2 py-1.5 pl-9 pr-3 text-sm text-erp-ink placeholder:text-erp-muted focus:border-erp-accent focus:bg-erp-surface focus:outline-none"
              />
              {searchOpen && quickSearch.trim().length > 0 && (
                <div className="absolute right-0 mt-1.5 w-full rounded-xl border border-erp-border bg-erp-surface p-1.5 shadow-lg">
                  {matchingNavItems.length > 0 && (
                    <div className="mb-1">
                      <p className="px-2.5 py-1 text-[11px] font-semibold text-erp-muted">
                        Modules
                      </p>
                      {matchingNavItems.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            onNavigate(item.id);
                            setQuickSearch('');
                            setSearchOpen(false);
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm text-erp-ink-2 hover:bg-erp-surface-hover hover:text-erp-ink"
                        >
                          <item.icon className="h-4 w-4 text-erp-accent-text" />
                          <span>{item.label}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      onNavigate('students', quickSearch.trim());
                      setQuickSearch('');
                      setSearchOpen(false);
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-erp-accent-text hover:bg-erp-surface-hover"
                  >
                    <span>Search &ldquo;{quickSearch.trim()}&rdquo; in Students</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onNavigate('teachers', quickSearch.trim());
                      setQuickSearch('');
                      setSearchOpen(false);
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-erp-accent-text hover:bg-erp-surface-hover"
                  >
                    <span>Search &ldquo;{quickSearch.trim()}&rdquo; in Teachers</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>

            {/* Multi-Theme Selector (including Light Gradient themes) */}
            <ThemeSwitcher variant="header" />

            {/* Real Database Alerts Popover */}
            <div ref={notifRef} className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                className="relative rounded-lg border border-erp-border bg-erp-surface p-2 text-erp-ink-2 transition-colors hover:bg-erp-surface-hover hover:text-erp-accent-text"
                aria-label="Open notifications"
              >
                <Bell className="h-4 w-4" />
                {totalNotifs > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-600 px-1 font-mono text-[10px] font-semibold text-white tabular-nums">
                    {totalNotifs}
                  </span>
                )}
              </button>
              <AnimatePresence>
                {notifOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.97 }}
                    transition={{ duration: 0.15 }}
                    className="absolute right-0 mt-2 w-80 rounded-xl border border-erp-border bg-erp-surface p-4 text-erp-ink shadow-xl"
                  >
                    <div className="flex items-center justify-between border-b border-erp-border-subtle pb-2.5">
                      <span className="text-sm font-semibold text-erp-ink">Action Queue</span>
                      <span className="text-xs text-erp-muted tabular-nums">Live from Supabase</span>
                    </div>
                    <div className="mt-3 space-y-2.5 text-sm">
                      <button
                        type="button"
                        onClick={() => {
                          setNotifOpen(false);
                          onNavigate('pin-resets');
                        }}
                        className="flex w-full items-center justify-between rounded-lg border border-erp-border-subtle px-3 py-2 text-left transition-colors hover:bg-erp-surface-hover"
                      >
                        <span className="text-erp-ink-2">Pending PIN Resets</span>
                        <span className="font-mono font-semibold text-erp-accent-text tabular-nums">
                          {alerts.pendingPinResets}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setNotifOpen(false);
                          onNavigate('sick-room');
                        }}
                        className="flex w-full items-center justify-between rounded-lg border border-erp-border-subtle px-3 py-2 text-left transition-colors hover:bg-erp-surface-hover"
                      >
                        <span className="text-erp-ink-2">Low-Stock Medicines</span>
                        <span className="font-mono font-semibold text-amber-600 dark:text-amber-400 tabular-nums">
                          {alerts.lowStockMedicines}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setNotifOpen(false);
                          onNavigate('transport');
                        }}
                        className="flex w-full items-center justify-between rounded-lg border border-erp-border-subtle px-3 py-2 text-left transition-colors hover:bg-erp-surface-hover"
                      >
                        <span className="text-erp-ink-2">Active Bus Trips</span>
                        <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                          {alerts.activeTrips}
                        </span>
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Admin Account Menu */}
            <div ref={profileRef} className="relative">
              <button
                type="button"
                onClick={() => setProfileOpen((o) => !o)}
                className="flex items-center gap-2.5 rounded-lg border border-erp-border bg-erp-surface px-3 py-1.5 text-left transition-colors hover:bg-erp-surface-hover"
              >
                <div className="flex h-7 w-7 items-center justify-center rounded-md bg-erp-accent text-xs font-semibold text-erp-accent-fg">
                  {adminName.slice(0, 2).toUpperCase()}
                </div>
                <div className="hidden sm:block max-w-[140px]">
                  <p className="truncate text-xs font-semibold text-erp-ink">{adminName}</p>
                  <p className="truncate text-[11px] text-erp-muted">Admin</p>
                </div>
              </button>

              <AnimatePresence>
                {profileOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.97 }}
                    transition={{ duration: 0.15 }}
                    className="absolute right-0 mt-2 w-60 rounded-xl border border-erp-border bg-erp-surface p-2 text-erp-ink shadow-xl"
                  >
                    <div className="border-b border-erp-border-subtle px-3 py-2">
                      <p className="truncate text-sm font-semibold text-erp-ink">{adminName}</p>
                      <p className="truncate text-xs text-erp-muted">{user?.email}</p>
                    </div>
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setProfileOpen(false);
                          onNavigate('settings');
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-erp-ink-2 transition-colors hover:bg-erp-surface-hover hover:text-erp-ink"
                      >
                        <Settings className="h-4 w-4" />
                        <span>Admin Settings</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setProfileOpen(false);
                          void signOut();
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-red-700 transition-colors hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/50"
                      >
                        <LogOut className="h-4 w-4" />
                        <span>Sign Out</span>
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </header>

        <main className="erp-subtle-grid mx-auto flex w-full max-w-[1440px] flex-1 flex-col justify-between p-4 sm:p-6 lg:p-8">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeRoute}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            >
              {children}
            </motion.div>
          </AnimatePresence>

          <footer className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-erp-border pt-4 text-xs text-erp-muted">
            <span>
              School ERP Project · Harshvardhan, Yugank Vishnoi &amp; Arnav Tyagi (Class 8)
            </span>
            <button
              type="button"
              onClick={() => onNavigate('about-us')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-semibold transition-colors whitespace-nowrap shrink-0 ${
                activeRoute === 'about-us'
                  ? 'bg-erp-accent text-erp-accent-fg shadow-xs'
                  : 'border border-erp-border bg-erp-surface text-erp-accent-text hover:border-erp-accent/50 hover:bg-erp-accent-soft'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-500" />
              <span>About Us</span>
            </button>
          </footer>
        </main>
      </div>
    </div>
  );
}
