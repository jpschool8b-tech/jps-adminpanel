import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Bus,
  Calendar,
  CheckSquare,
  ClipboardCheck,
  RefreshCw,
  ShieldCheck,
  UserCircle2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  formatDate,
  getClassLabel,
  getDisplayName,
  getIsActive,
} from '../lib/erpHelpers';
import {
  getStudentPhotoPath,
  resolveStudentPhotoSignedUrl,
} from '../lib/studentPhotoUtils';
import { formatSupabaseError, requireSupabase } from '../lib/supabase';
import { AboutUsView } from './AboutUsView';
import { StudentShell, type StudentPortalRoute } from '../components/layout/StudentShell';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';
import { StudentAvatar } from '../components/ui/StudentAvatar';
import type { ErpRow } from '../types/erp';

export function StudentPanelView() {
  const { user, profile } = useAuth();
  const [activeRoute, setActiveRoute] = useState<StudentPortalRoute>('dashboard');
  const [student, setStudent] = useState<ErpRow | null>(null);
  const [classRow, setClassRow] = useState<ErpRow | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [attendanceSummary, setAttendanceSummary] = useState<{
    present: number;
    absent: number;
    late: number;
    total: number;
  }>({ present: 0, absent: 0, late: 0, total: 0 });
  const [homeworkList, setHomeworkList] = useState<ErpRow[]>([]);
  const [announcements, setAnnouncements] = useState<ErpRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadStudentPortalData = useCallback(async () => {
    if (!user?.id) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const client = requireSupabase();
      const { data: studentData, error: studentErr } = await client
        .from('students')
        .select('*')
        .eq('user_id', user.id)
        .maybeSingle();

      if (studentErr) throw studentErr;

      setStudent(studentData ?? null);

      const photoPath = getStudentPhotoPath(studentData);
      if (photoPath) {
        const signed = await resolveStudentPhotoSignedUrl(photoPath);
        setPhotoUrl(signed);
      } else {
        setPhotoUrl(null);
      }

      if (studentData?.class_id) {
        const { data: cls } = await client
          .from('classes')
          .select('*')
          .eq('id', studentData.class_id)
          .maybeSingle();
        setClassRow(cls ?? null);
      } else {
        setClassRow(null);
      }

      const [attRes, hwRes, annRes] = await Promise.all([
        studentData?.id
          ? client.from('attendance').select('*').eq('student_id', studentData.id)
          : Promise.resolve({ data: [], error: null }),
        studentData?.class_id
          ? client
              .from('homework')
              .select('*')
              .eq('class_id', studentData.class_id)
              .order('created_at', { ascending: false })
              .limit(5)
          : Promise.resolve({ data: [], error: null }),
        client
          .from('announcements')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(5),
      ]);

      if (!attRes.error && Array.isArray(attRes.data)) {
        let present = 0;
        let absent = 0;
        let late = 0;
        for (const r of attRes.data as ErpRow[]) {
          const st = String(r.status ?? '').toLowerCase();
          if (st === 'present' || st === 'p') present++;
          else if (st === 'absent' || st === 'a') absent++;
          else if (st === 'late' || st === 'l') late++;
        }
        setAttendanceSummary({
          present,
          absent,
          late,
          total: attRes.data.length,
        });
      }

      setHomeworkList(!hwRes.error && Array.isArray(hwRes.data) ? hwRes.data : []);
      setAnnouncements(!annRes.error && Array.isArray(annRes.data) ? annRes.data : []);
    } catch (err) {
      setError(formatSupabaseError(err, 'load student portal'));
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void loadStudentPortalData();
  }, [loadStudentPortalData]);

  const studentName = getDisplayName(
    student ?? profile,
    user?.user_metadata?.full_name ?? user?.email ?? 'Student',
  );
  const classLabel = classRow ? getClassLabel(classRow) : 'Unassigned';
  const srNumber = String(
    student?.sr_number ?? user?.user_metadata?.sr_number ?? '',
  ).trim();
  const admissionNumber = String(student?.admission_number ?? '').trim();
  const rollNumber = String(student?.roll_number ?? '').trim();
  const transportMode = String(student?.mode_of_transport ?? 'Self').trim() || 'Self';
  const busNo = String(student?.bus_no ?? '').trim();
  const isStudentActive = student ? getIsActive(student) : getIsActive(profile);

  return (
    <StudentShell
      activeRoute={activeRoute}
      onNavigate={setActiveRoute}
      studentName={studentName}
      studentSr={srNumber || null}
      studentClassLabel={classLabel}
      photoUrl={photoUrl}
    >
      {activeRoute === 'about-us' ? (
        <AboutUsView />
      ) : activeRoute === 'profile' ? (
        <div>
          <PageHeader
            title="Student Profile"
            subtitle="Your verified academic and personal record from the school database."
            actions={
              <button
                type="button"
                onClick={() => void loadStudentPortalData()}
                disabled={loading}
                className="inline-flex items-center gap-2 rounded-lg border border-erp-border bg-erp-surface px-4 py-2 text-sm font-medium text-erp-ink-2 transition-colors hover:bg-erp-surface-hover disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            }
          />

          {error && (
            <div className="mb-5">
              <ErrorBanner message={error} onRetry={() => void loadStudentPortalData()} />
            </div>
          )}

          {!loading && !student ? (
            <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/45 p-6 text-sm text-amber-900 dark:text-amber-100">
              No student record is linked to your account yet. Contact your School Administrator.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              {/* Photo & Identity Card (Read-Only) */}
              <section className="flex flex-col items-center rounded-xl border border-erp-border bg-erp-surface p-6 text-center shadow-xs">
                <StudentAvatar
                  name={studentName}
                  src={photoUrl}
                  size="2xl"
                  className="shadow-md"
                />
                <h2 className="mt-4 text-xl font-bold text-erp-ink">{studentName}</h2>
                <p className="mt-1 text-sm text-erp-muted">{classLabel}</p>
                <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-xs text-erp-muted">
                  <span>SR: {srNumber || '—'}</span>
                  <span aria-hidden="true">·</span>
                  <span>Roll: {rollNumber || '—'}</span>
                </div>
                <div className="mt-4">
                  <StatusText
                    label={isStudentActive ? 'Active Enrollment' : 'Inactive'}
                    tone={isStudentActive ? 'success' : 'neutral'}
                  />
                </div>
                <div className="mt-5 flex w-full items-start gap-2 rounded-lg border border-erp-border-subtle bg-erp-surface-2 px-3 py-2.5 text-left text-xs text-erp-muted">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-erp-accent-text" />
                  <span>
                    {photoUrl
                      ? 'Profile photo is verified and managed by your School Administrator.'
                      : 'No profile photo uploaded yet. Your School Administrator manages student profile photos.'}
                  </span>
                </div>
              </section>

              {/* Academic & Contact Details */}
              <section className="rounded-xl border border-erp-border bg-erp-surface p-6 shadow-xs lg:col-span-2">
                <div className="flex items-center gap-2 border-b border-erp-border pb-4">
                  <UserCircle2 className="h-5 w-5 text-erp-accent-text" />
                  <h2 className="text-base font-semibold text-erp-ink">
                    Academic &amp; Personal Information
                  </h2>
                </div>
                <dl className="mt-4 grid grid-cols-1 gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-xs text-erp-muted">Full Name</dt>
                    <dd className="mt-0.5 font-medium text-erp-ink">{studentName}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-erp-muted">Class &amp; Section</dt>
                    <dd className="mt-0.5 font-medium text-erp-ink">{classLabel}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-erp-muted">SR Number (Login ID)</dt>
                    <dd className="mt-0.5 font-mono font-medium text-erp-ink tabular-nums">
                      {srNumber || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-erp-muted">Admission Number</dt>
                    <dd className="mt-0.5 font-mono font-medium text-erp-ink tabular-nums">
                      {admissionNumber || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-erp-muted">Roll Number</dt>
                    <dd className="mt-0.5 font-mono font-medium text-erp-ink tabular-nums">
                      {rollNumber || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-erp-muted">House</dt>
                    <dd className="mt-0.5 font-medium text-erp-ink">
                      {student?.house ? String(student.house) : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-erp-muted">Date of Birth</dt>
                    <dd className="mt-0.5 font-medium text-erp-ink">
                      {formatDate(student?.date_of_birth)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-erp-muted">Gender</dt>
                    <dd className="mt-0.5 font-medium text-erp-ink">
                      {student?.gender ? String(student.gender) : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-erp-muted">Blood Group</dt>
                    <dd className="mt-0.5 font-medium text-erp-ink">
                      {student?.blood_group ? String(student.blood_group) : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-erp-muted">Transport Mode</dt>
                    <dd className="mt-0.5 font-medium text-erp-ink">
                      {transportMode === 'Bus' && busNo ? `Bus (${busNo})` : transportMode}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-erp-muted">Contact Phone</dt>
                    <dd className="mt-0.5 font-medium text-erp-ink">
                      {student?.phone ? String(student.phone) : profile?.phone ?? '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-erp-muted">Email</dt>
                    <dd className="mt-0.5 font-medium text-erp-ink">
                      {student?.email ? String(student.email) : profile?.email ?? '—'}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-xs text-erp-muted">Residential Address</dt>
                    <dd className="mt-0.5 font-medium text-erp-ink">
                      {student?.address ? String(student.address) : '—'}
                    </dd>
                  </div>
                </dl>
              </section>
            </div>
          )}
        </div>
      ) : (
        <div>
          <PageHeader
            title="Student Dashboard"
            subtitle="Your academic summary, attendance, homework, and school updates."
            actions={
              <button
                type="button"
                onClick={() => void loadStudentPortalData()}
                disabled={loading}
                className="inline-flex items-center gap-2 rounded-lg border border-erp-border bg-erp-surface px-4 py-2 text-sm font-medium text-erp-ink-2 transition-colors hover:bg-erp-surface-hover disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            }
          />

          {error && (
            <div className="mb-5">
              <ErrorBanner message={error} onRetry={() => void loadStudentPortalData()} />
            </div>
          )}

          {/* Student Welcome Banner with Profile Photo */}
          <section className="mb-6 flex flex-col items-start justify-between gap-5 rounded-xl border border-erp-border bg-erp-surface p-6 shadow-xs sm:flex-row sm:items-center">
            <div className="flex items-center gap-4 min-w-0">
              <StudentAvatar
                name={studentName}
                src={photoUrl}
                size="xl"
                className="shadow-sm"
              />
              <div className="min-w-0">
                <p className="text-xs font-medium text-erp-accent-text">Welcome back</p>
                <h2 className="mt-0.5 truncate text-2xl font-bold text-erp-ink">
                  {studentName}
                </h2>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-erp-muted">
                  <span className="font-medium text-erp-ink-2">{classLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">SR: {srNumber || '—'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">Roll: {rollNumber || '—'}</span>
                  {student?.house && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>House: {String(student.house)}</span>
                    </>
                  )}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveRoute('profile')}
              className="inline-flex items-center gap-2 rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg transition-colors hover:bg-erp-accent-hover whitespace-nowrap shrink-0"
            >
              <span>View Full Profile</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </section>

          {/* 4 Summary KPI Cards */}
          <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-erp-border bg-erp-surface p-5">
              <div className="flex items-center justify-between text-xs font-medium text-erp-muted">
                <span>Class &amp; Section</span>
                <BookOpen className="h-4 w-4 text-erp-accent-text" />
              </div>
              <p className="mt-2 font-display text-xl font-bold text-erp-ink">{classLabel}</p>
              <p className="mt-1 text-xs text-erp-muted tabular-nums">
                Roll No: {rollNumber || 'Not assigned'}
              </p>
            </div>

            <div className="rounded-xl border border-erp-border bg-erp-surface p-5">
              <div className="flex items-center justify-between text-xs font-medium text-erp-muted">
                <span>Attendance Recorded</span>
                <CheckSquare className="h-4 w-4 text-erp-accent-text" />
              </div>
              <p className="mt-2 font-mono text-2xl font-bold text-erp-ink tabular-nums">
                {attendanceSummary.total > 0
                  ? `${Math.round((attendanceSummary.present / attendanceSummary.total) * 100)}%`
                  : '—'}
              </p>
              <p className="mt-1 text-xs text-erp-muted tabular-nums">
                {attendanceSummary.present} present · {attendanceSummary.absent} absent ·{' '}
                {attendanceSummary.late} late
              </p>
            </div>

            <div className="rounded-xl border border-erp-border bg-erp-surface p-5">
              <div className="flex items-center justify-between text-xs font-medium text-erp-muted">
                <span>Class Homework</span>
                <ClipboardCheck className="h-4 w-4 text-erp-accent-text" />
              </div>
              <p className="mt-2 font-mono text-2xl font-bold text-erp-ink tabular-nums">
                {homeworkList.length}
              </p>
              <p className="mt-1 text-xs text-erp-muted">Recent assignments for your class</p>
            </div>

            <div className="rounded-xl border border-erp-border bg-erp-surface p-5">
              <div className="flex items-center justify-between text-xs font-medium text-erp-muted">
                <span>Transport</span>
                <Bus className="h-4 w-4 text-erp-accent-text" />
              </div>
              <p className="mt-2 font-display text-xl font-bold text-erp-ink">
                {transportMode === 'Bus' && busNo ? `Bus ${busNo}` : transportMode}
              </p>
              <p className="mt-1 text-xs text-erp-muted">
                {admissionNumber ? `Admission: ${admissionNumber}` : 'Active school record'}
              </p>
            </div>
          </div>

          {/* Homework & Announcements */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="rounded-xl border border-erp-border bg-erp-surface shadow-xs">
              <div className="flex items-center gap-2 border-b border-erp-border px-5 py-4">
                <ClipboardCheck className="h-4 w-4 text-erp-accent-text" />
                <h2 className="text-base font-semibold text-erp-ink">Recent Homework</h2>
              </div>
              <div className="divide-y divide-erp-border-subtle">
                {loading ? (
                  <div className="space-y-3 p-5">
                    {[1, 2, 3].map((i) => (
                      <div key={i} className="h-10 animate-pulse rounded bg-erp-surface-2" />
                    ))}
                  </div>
                ) : homeworkList.length === 0 ? (
                  <div className="px-5 py-10 text-center text-sm text-erp-muted">
                    No homework assignments posted for your class yet.
                  </div>
                ) : (
                  homeworkList.map((hw, idx) => (
                    <div key={String(hw.id ?? idx)} className="px-5 py-3.5">
                      <p className="text-sm font-medium text-erp-ink">
                        {String(hw.title ?? hw.subject ?? 'Homework Assignment')}
                      </p>
                      <p className="mt-0.5 text-xs text-erp-muted">
                        Due: {formatDate(hw.due_date ?? hw.submission_date)}
                        {hw.description ? ` · ${String(hw.description).slice(0, 90)}` : ''}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </section>

            <section className="rounded-xl border border-erp-border bg-erp-surface shadow-xs">
              <div className="flex items-center gap-2 border-b border-erp-border px-5 py-4">
                <Calendar className="h-4 w-4 text-erp-accent-text" />
                <h2 className="text-base font-semibold text-erp-ink">School Announcements</h2>
              </div>
              <div className="divide-y divide-erp-border-subtle">
                {loading ? (
                  <div className="space-y-3 p-5">
                    {[1, 2, 3].map((i) => (
                      <div key={i} className="h-10 animate-pulse rounded bg-erp-surface-2" />
                    ))}
                  </div>
                ) : announcements.length === 0 ? (
                  <div className="px-5 py-10 text-center text-sm text-erp-muted">
                    No announcements published yet.
                  </div>
                ) : (
                  announcements.map((ann, idx) => (
                    <div key={String(ann.id ?? idx)} className="px-5 py-3.5">
                      <p className="text-sm font-medium text-erp-ink">
                        {String(ann.title ?? ann.subject ?? 'School Notice')}
                      </p>
                      <p className="mt-0.5 text-xs text-erp-muted">
                        {formatDate(ann.created_at ?? ann.published_at)}
                        {ann.content || ann.message
                          ? ` · ${String(ann.content ?? ann.message).slice(0, 90)}`
                          : ''}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </div>
      )}
    </StudentShell>
  );
}
