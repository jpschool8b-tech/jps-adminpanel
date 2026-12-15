import { useCallback, useEffect, useState, type MouseEvent } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  BookOpen,
  Bus,
  Calendar,
  CheckSquare,
  ClipboardCheck,
  GraduationCap,
  KeyRound,
  RefreshCw,
  UserCog,
  Users,
} from 'lucide-react';
import { Campus3DShowcase } from '../components/three/Campus3DShowcase';
import { AnimatedCounter } from '../components/ui/AnimatedCounter';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';
import { useAuth } from '../context/AuthContext';
import {
  formatDate,
  formatDateTime,
  getTodayIsoDate,
} from '../lib/erpHelpers';
import { formatSupabaseError, requireSupabase } from '../lib/supabase';
import type { AppRoute, ErpRow } from '../types/erp';

interface DashboardViewProps {
  onNavigate: (route: AppRoute) => void;
}

interface DashboardStats {
  students: number | null;
  teachers: number | null;
  parents: number | null;
  classes: number | null;
  attendanceToday: { present: number; absent: number; late: number; total: number } | null;
  pendingHomework: number | null;
  pendingPinResets: number | null;
  busesTotal: number | null;
  activeTrips: number | null;
  upcomingEvents: ErpRow[];
  recentActivities: Array<{
    id: string;
    source: string;
    title: string;
    timestamp: string;
    route: AppRoute;
  }>;
  warnings: string[];
}

export function DashboardView({ onNavigate }: DashboardViewProps) {
  const { schema } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<DashboardStats>({
    students: null,
    teachers: null,
    parents: null,
    classes: null,
    attendanceToday: null,
    pendingHomework: null,
    pendingPinResets: null,
    busesTotal: null,
    activeTrips: null,
    upcomingEvents: [],
    recentActivities: [],
    warnings: [],
  });

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    const warnings: string[] = [];

    try {
      const client = requireSupabase();
      const today = getTodayIsoDate();

      const [
        studentsRes,
        teachersRes,
        parentsRes,
        classesRes,
        attendanceRes,
        homeworkRes,
        eventsRes,
        busesRes,
        tripsRes,
        pinResetsRes,
        announcementsRes,
        sickVisitsRes,
      ] = await Promise.all([
        client.from('students').select('*', { count: 'exact', head: true }).eq('is_active', true),
        client.from('teachers').select('*', { count: 'exact', head: true }),
        client.from('parents').select('*', { count: 'exact', head: true }),
        client.from('classes').select('*'),
        client.from('attendance').select('*'),
        client.from('homework').select('*'),
        client.from('events').select('*'),
        client.from('buses').select('*', { count: 'exact', head: true }),
        client.from('bus_trips').select('*'),
        client.from('parent_message_pin_reset_requests').select('*'),
        client.from('announcements').select('*').order('created_at', { ascending: false }).limit(5),
        client.from('sick_room_visits').select('*').order('created_at', { ascending: false }).limit(4),
      ]);

      const checkErr = (res: { error: any }, name: string) => {
        if (res.error) warnings.push(`${name}: ${formatSupabaseError(res.error, `read ${name}`)}`);
      };

      checkErr(studentsRes, 'students');
      checkErr(teachersRes, 'teachers');
      checkErr(parentsRes, 'parents');
      checkErr(classesRes, 'classes');
      checkErr(attendanceRes, 'attendance');
      checkErr(homeworkRes, 'homework');
      checkErr(eventsRes, 'events');
      checkErr(busesRes, 'buses');
      checkErr(tripsRes, 'bus_trips');
      checkErr(pinResetsRes, 'parent_message_pin_reset_requests');

      // Compute today's attendance from matching date column
      let attendanceToday: DashboardStats['attendanceToday'] = null;
      if (!attendanceRes.error && Array.isArray(attendanceRes.data)) {
        const todaysRows = attendanceRes.data.filter((row: ErpRow) => {
          const d = String(row.date ?? row.attendance_date ?? row.created_at ?? '').slice(0, 10);
          return d === today;
        });
        let present = 0;
        let absent = 0;
        let late = 0;
        for (const r of todaysRows) {
          const st = String(r.status ?? '').toLowerCase();
          if (st === 'present' || st === 'p') present++;
          else if (st === 'absent' || st === 'a') absent++;
          else if (st === 'late' || st === 'l') late++;
        }
        attendanceToday = { present, absent, late, total: todaysRows.length };
      }

      // Compute pending homework (due >= today or open status)
      let pendingHomework: number | null = null;
      if (!homeworkRes.error && Array.isArray(homeworkRes.data)) {
        pendingHomework = homeworkRes.data.filter((hw: ErpRow) => {
          const due = String(hw.due_date ?? hw.submission_date ?? '').slice(0, 10);
          const st = String(hw.status ?? '').toLowerCase();
          if (st === 'completed' || st === 'closed' || st === 'archived') return false;
          if (due) return due >= today;
          return true;
        }).length;
      }

      // Upcoming events
      const upcomingEvents: ErpRow[] =
        !eventsRes.error && Array.isArray(eventsRes.data)
          ? eventsRes.data
              .filter((ev: ErpRow) => {
                const d = String(ev.event_date ?? ev.start_date ?? ev.date ?? '').slice(0, 10);
                return !d || d >= today;
              })
              .sort((a: ErpRow, b: ErpRow) =>
                String(a.event_date ?? a.start_date ?? a.date ?? '').localeCompare(
                  String(b.event_date ?? b.start_date ?? b.date ?? ''),
                ),
              )
              .slice(0, 5)
          : [];

      // Active bus trips
      const activeTrips =
        !tripsRes.error && Array.isArray(tripsRes.data)
          ? tripsRes.data.filter((t: ErpRow) => {
              const s = String(t.status ?? '').toLowerCase();
              return s === 'active' || s === 'in_progress' || s === 'ongoing' || s === 'started';
            }).length
          : null;

      // Pending PIN resets
      const pendingPinResets =
        !pinResetsRes.error && Array.isArray(pinResetsRes.data)
          ? pinResetsRes.data.filter(
              (r: ErpRow) => String(r.status ?? 'pending').toLowerCase() === 'pending',
            ).length
          : null;

      // Real recent school activities aggregated from Supabase timestamps
      const activities: DashboardStats['recentActivities'] = [];

      if (!announcementsRes.error && Array.isArray(announcementsRes.data)) {
        for (const a of announcementsRes.data) {
          activities.push({
            id: `ann-${a.id}`,
            source: 'Announcement',
            title: String(a.title ?? a.subject ?? 'School Announcement'),
            timestamp: String(a.created_at ?? a.published_at ?? ''),
            route: 'announcements',
          });
        }
      }
      if (!eventsRes.error && Array.isArray(eventsRes.data)) {
        for (const ev of eventsRes.data.slice(0, 4)) {
          activities.push({
            id: `ev-${ev.id}`,
            source: 'Event',
            title: String(ev.title ?? ev.name ?? 'School Event'),
            timestamp: String(ev.created_at ?? ev.event_date ?? ''),
            route: 'announcements',
          });
        }
      }
      if (!pinResetsRes.error && Array.isArray(pinResetsRes.data)) {
        for (const p of pinResetsRes.data.slice(0, 4)) {
          activities.push({
            id: `pin-${p.id}`,
            source: 'PIN Reset',
            title: `Parent PIN reset request (${p.status ?? 'pending'})`,
            timestamp: String(p.created_at ?? p.requested_at ?? ''),
            route: 'pin-resets',
          });
        }
      }
      if (!sickVisitsRes.error && Array.isArray(sickVisitsRes.data)) {
        for (const s of sickVisitsRes.data) {
          activities.push({
            id: `sick-${s.id}`,
            source: 'Sick Room',
            title: String(s.reason ?? s.symptoms ?? 'Infirmary visit logged'),
            timestamp: String(s.visit_date ?? s.created_at ?? ''),
            route: 'sick-room',
          });
        }
      }

      activities.sort((a, b) => b.timestamp.localeCompare(a.timestamp));

      setStats({
        students: studentsRes.error ? null : (studentsRes.count ?? 0),
        teachers: teachersRes.error ? null : (teachersRes.count ?? 0),
        parents: parentsRes.error ? null : (parentsRes.count ?? 0),
        classes: classesRes.error ? null : (classesRes.data?.length ?? 0),
        attendanceToday,
        pendingHomework,
        pendingPinResets,
        busesTotal: busesRes.error ? null : (busesRes.count ?? 0),
        activeTrips,
        upcomingEvents,
        recentActivities: activities.slice(0, 8),
        warnings,
      });
    } catch (err) {
      setError(formatSupabaseError(err, 'load dashboard statistics'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const handleCardSpotlight = (e: MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--spot-x', `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty('--spot-y', `${e.clientY - rect.top}px`);
  };

  const kpiCards: Array<{
    label: string;
    numericValue: number | null;
    secondaryValue?: number | null;
    detail: string;
    icon: typeof GraduationCap;
    route: AppRoute;
  }> = [
    {
      label: 'Total Students',
      numericValue: stats.students,
      detail: 'Active enrolled students',
      icon: GraduationCap,
      route: 'students',
    },
    {
      label: 'Total Teachers',
      numericValue: stats.teachers,
      detail: 'Faculty & class teachers',
      icon: UserCog,
      route: 'teachers',
    },
    {
      label: 'Total Parents',
      numericValue: stats.parents,
      detail: 'Separate parent accounts',
      icon: Users,
      route: 'parents',
    },
    {
      label: 'Classes & Sections',
      numericValue: stats.classes,
      detail: 'Configured academic sections',
      icon: BookOpen,
      route: 'classes',
    },
    {
      label: "Today's Attendance",
      numericValue: stats.attendanceToday ? stats.attendanceToday.present : null,
      detail: stats.attendanceToday
        ? `${stats.attendanceToday.present} present · ${stats.attendanceToday.absent} absent · ${stats.attendanceToday.late} late`
        : 'Attendance records today',
      icon: CheckSquare,
      route: 'attendance',
    },
    {
      label: 'Pending Homework',
      numericValue: stats.pendingHomework,
      detail: 'Active assignments due',
      icon: ClipboardCheck,
      route: 'homework',
    },
    {
      label: 'Active Bus Trips',
      numericValue: stats.activeTrips,
      secondaryValue: stats.busesTotal ?? 0,
      detail: 'Live trips vs total fleet',
      icon: Bus,
      route: 'transport',
    },
    {
      label: 'Pending PIN Resets',
      numericValue: stats.pendingPinResets,
      detail: 'Awaiting admin review',
      icon: KeyRound,
      route: 'pin-resets',
    },
  ];

  return (
    <div>
      <PageHeader
        title="Administration Overview"
        subtitle="Live operational metrics directly from your Supabase school database."
        actions={
          <button
            type="button"
            onClick={() => void loadDashboard()}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-erp-border bg-erp-surface px-4 py-2 text-sm font-medium text-erp-ink-2 transition-colors hover:bg-erp-surface-hover disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Data</span>
          </button>
        }
      />

      {error && <div className="mb-6"><ErrorBanner message={error} onRetry={() => void loadDashboard()} /></div>}

      {schema && schema.missingTables.length > 0 && (
        <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/45 dark:text-amber-100">
          <span className="font-semibold">Schema Notice:</span> The following expected tables were not found in the inspected Supabase schema:{' '}
          <span className="font-mono text-xs">{schema.missingTables.join(', ')}</span>.
        </div>
      )}

      {/* Interactive 3D Campus Showcase */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
        className="mb-6"
      >
        <Campus3DShowcase
          studentCount={stats.students}
          busCount={stats.busesTotal}
          activeTrips={stats.activeTrips}
        />
      </motion.div>

      {/* 8 Live KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpiCards.map((card, idx) => {
          const Icon = card.icon;
          return (
            <motion.button
              key={card.label}
              type="button"
              onClick={() => onNavigate(card.route)}
              onMouseMove={handleCardSpotlight}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: 0.25,
                delay: idx * 0.035,
                ease: [0.16, 1, 0.3, 1],
              }}
              whileTap={{ scale: 0.99 }}
              className="erp-card-interactive group flex flex-col justify-between overflow-hidden rounded-xl border border-erp-border bg-erp-surface p-5 text-left shadow-xs hover:border-erp-accent/50"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-erp-muted">{card.label}</span>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-erp-accent-soft text-erp-accent-text transition-colors group-hover:bg-erp-accent group-hover:text-erp-accent-fg">
                  <Icon className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-3">
                {loading ? (
                  <div className="h-8 w-20 animate-pulse rounded bg-erp-surface-2" />
                ) : (
                  <p className="font-display text-3xl font-bold tracking-tight text-erp-ink tabular-nums">
                    {card.secondaryValue !== undefined ? (
                      card.numericValue === null ? (
                        '—'
                      ) : (
                        <>
                          <AnimatedCounter value={card.numericValue} />{' '}
                          <span className="text-xl font-medium text-erp-muted">/</span>{' '}
                          <AnimatedCounter value={card.secondaryValue} />
                        </>
                      )
                    ) : (
                      <AnimatedCounter value={card.numericValue} />
                    )}
                  </p>
                )}
                <p className="mt-1.5 flex items-center justify-between gap-2 text-xs text-erp-muted">
                  <span className="truncate">{card.detail}</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 -translate-x-1 text-erp-accent-text opacity-0 transition-all duration-150 group-hover:translate-x-0 group-hover:opacity-100" />
                </p>
              </div>
            </motion.button>
          );
        })}
      </div>

      {/* Upcoming Events & Recent School Activities */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, delay: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className="rounded-xl border border-erp-border bg-erp-surface shadow-xs"
        >
          <div className="flex items-center justify-between border-b border-erp-border px-5 py-4">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-erp-accent-text" />
              <h2 className="text-base font-semibold text-erp-ink">Upcoming Events</h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('announcements')}
              className="inline-flex items-center gap-1 text-xs font-medium text-erp-accent-text hover:underline whitespace-nowrap"
            >
              <span>Manage Events</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="divide-y divide-erp-border-subtle">
            {loading ? (
              <div className="space-y-3 p-5">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-10 animate-pulse rounded bg-erp-surface-2" />
                ))}
              </div>
            ) : stats.upcomingEvents.length === 0 ? (
              <div className="px-5 py-10 text-center text-sm text-erp-muted">
                No upcoming events found in the <code className="font-mono text-xs">events</code> table.
              </div>
            ) : (
              stats.upcomingEvents.map((ev, idx) => (
                <div
                  key={String(ev.id ?? idx)}
                  className="flex items-start justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-erp-surface-hover/70"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-erp-ink">
                      {ev.title ?? ev.name ?? 'Untitled Event'}
                    </p>
                    <p className="mt-0.5 text-xs text-erp-muted">
                      {formatDate(ev.event_date ?? ev.start_date ?? ev.date)}
                      {ev.location ? ` · ${ev.location}` : ''}
                    </p>
                  </div>
                  <StatusText
                    label={ev.is_published === false ? 'Draft' : 'Published'}
                    tone={ev.is_published === false ? 'warning' : 'success'}
                  />
                </div>
              ))
            )}
          </div>
        </motion.section>

        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, delay: 0.24, ease: [0.16, 1, 0.3, 1] }}
          className="rounded-xl border border-erp-border bg-erp-surface shadow-xs"
        >
          <div className="flex items-center justify-between border-b border-erp-border px-5 py-4">
            <h2 className="text-base font-semibold text-erp-ink">Recent School Activities</h2>
            <span className="text-xs text-erp-muted">From live tables</span>
          </div>
          <div className="divide-y divide-erp-border-subtle">
            {loading ? (
              <div className="space-y-3 p-5">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-10 animate-pulse rounded bg-erp-surface-2" />
                ))}
              </div>
            ) : stats.recentActivities.length === 0 ? (
              <div className="px-5 py-10 text-center text-sm text-erp-muted">
                No recent activity records returned by Supabase.
              </div>
            ) : (
              stats.recentActivities.map((act) => (
                <button
                  key={act.id}
                  type="button"
                  onClick={() => onNavigate(act.route)}
                  className="group flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left transition-colors hover:bg-erp-surface-hover/70"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-erp-ink">{act.title}</p>
                    <p className="mt-0.5 text-xs text-erp-muted">
                      {act.source} · {formatDateTime(act.timestamp)}
                    </p>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-erp-muted transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-erp-accent-text" />
                </button>
              ))
            )}
          </div>
        </motion.section>
      </div>

      {stats.warnings.length > 0 && (
        <div className="mt-6 rounded-xl border border-erp-border bg-erp-surface p-5">
          <h3 className="text-sm font-semibold text-erp-ink">Table Query Diagnostics</h3>
          <ul className="mt-2 space-y-1 text-xs text-erp-muted">
            {stats.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
