import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Calendar, ChevronLeft, ChevronRight, Clock, Edit3, Plus, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { useAuth } from '../context/AuthContext';
import { filterPayloadBySchema, getClassLabel, getDisplayName } from '../lib/erpHelpers';
import { formatSupabaseError, requireSupabase } from '../lib/supabase';
import type { ErpRow } from '../types/erp';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function parseDayToInt(dayStr: string): number {
  const idx = DAYS.indexOf(dayStr);
  return idx >= 0 ? idx + 1 : 1;
}

function formatDayString(dayVal: any): string {
  if (typeof dayVal === 'number') {
    return DAYS[dayVal - 1] ?? DAYS[dayVal] ?? 'Monday';
  }
  if (typeof dayVal === 'string' && dayVal.trim()) {
    const num = Number(dayVal);
    if (!Number.isNaN(num)) {
      return DAYS[num - 1] ?? DAYS[num] ?? dayVal;
    }
    return dayVal;
  }
  return 'Monday';
}

export function TimetableView() {
  const { schema } = useAuth();
  const [entries, setEntries] = useState<ErpRow[]>([]);
  const [classes, setClasses] = useState<ErpRow[]>([]);
  const [subjects, setSubjects] = useState<ErpRow[]>([]);
  const [teachers, setTeachers] = useState<ErpRow[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const [viewMode, setViewMode] = useState<'class' | 'teacher'>('class');
  const [classFilter, setClassFilter] = useState('all');
  const [subjectFilter, setSubjectFilter] = useState('all');
  const [teacherFilter, setTeacherFilter] = useState('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ErpRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ErpRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [form, setForm] = useState({
    class_id: '',
    subject_id: '',
    teacher_id: '',
    day: 'Monday',
    period: '1',
    start_time: '',
    end_time: '',
    room: '',
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const client = requireSupabase();
      const [ttRes, cRes, sRes, tRes] = await Promise.all([
        client.from('timetable').select('*'),
        client.from('classes').select('*'),
        client.from('subjects').select('*'),
        client.from('teachers').select('*'),
      ]);
      if (ttRes.error) throw ttRes.error;
      setEntries(ttRes.data ?? []);
      setClasses(cRes.data ?? []);
      setSubjects(sRes.data ?? []);
      setTeachers(tRes.data ?? []);
    } catch (err) {
      setError(formatSupabaseError(err, 'load timetable'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const classMap = useMemo(() => new Map(classes.map((c) => [String(c.id), c])), [classes]);
  const subjectMap = useMemo(() => new Map(subjects.map((s) => [String(s.id), s])), [subjects]);
  const teacherMap = useMemo(() => new Map(teachers.map((t) => [String(t.id), t])), [teachers]);

  const filtered = useMemo(() => {
    return entries.filter((e) => {
      if (classFilter !== 'all' && String(e.class_id ?? '') !== classFilter) return false;
      if (subjectFilter !== 'all' && String(e.subject_id ?? '') !== subjectFilter) return false;
      if (teacherFilter !== 'all' && String(e.teacher_id ?? '') !== teacherFilter) return false;
      return true;
    });
  }, [entries, classFilter, subjectFilter, teacherFilter]);

  const [page, setPage] = useState(1);
  const PAGE_SIZE = 9;

  const sortedEntries = useMemo(() => {
    return [...filtered].sort((a, b) => {
      const dayA = parseDayToInt(formatDayString(a.day ?? a.day_of_week));
      const dayB = parseDayToInt(formatDayString(b.day ?? b.day_of_week));
      if (dayA !== dayB) return dayA - dayB;
      const periodA = Number(a.period ?? a.period_number ?? 0);
      const periodB = Number(b.period ?? b.period_number ?? 0);
      if (periodA !== periodB) return periodA - periodB;
      const timeA = String(a.start_time ?? '');
      const timeB = String(b.start_time ?? '');
      return timeA.localeCompare(timeB);
    });
  }, [filtered]);

  const totalRecords = sortedEntries.length;
  const totalPages = Math.max(1, Math.ceil(totalRecords / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, page), totalPages);

  const startIndex = (safePage - 1) * PAGE_SIZE;
  const endIndex = Math.min(startIndex + PAGE_SIZE, totalRecords);
  const pagedEntries = useMemo(() => {
    return sortedEntries.slice(startIndex, endIndex);
  }, [sortedEntries, startIndex, endIndex]);

  interface DayGroup {
    dayName: string;
    dayInt: number;
    entries: ErpRow[];
  }

  const pagedDayGroups = useMemo(() => {
    const map = new Map<number, DayGroup>();
    for (const entry of pagedEntries) {
      const dayStr = formatDayString(entry.day ?? entry.day_of_week);
      const dayInt = parseDayToInt(dayStr);
      let group = map.get(dayInt);
      if (!group) {
        group = {
          dayName: dayStr,
          dayInt,
          entries: [],
        };
        map.set(dayInt, group);
      }
      group.entries.push(entry);
    }
    return Array.from(map.values()).sort((a, b) => a.dayInt - b.dayInt);
  }, [pagedEntries]);

  const openAdd = () => {
    setEditing(null);
    setActionError(null);
    setForm({
      class_id: classFilter !== 'all' ? classFilter : '',
      subject_id: '',
      teacher_id: teacherFilter !== 'all' ? teacherFilter : '',
      day: 'Monday',
      period: '1',
      start_time: '',
      end_time: '',
      room: '',
    });
    setModalOpen(true);
  };

  const openEdit = (entry: ErpRow) => {
    setEditing(entry);
    setActionError(null);
    setForm({
      class_id: String(entry.class_id ?? ''),
      subject_id: String(entry.subject_id ?? ''),
      teacher_id: String(entry.teacher_id ?? ''),
      day: formatDayString(entry.day ?? entry.day_of_week),
      period: String(entry.period ?? entry.period_number ?? '1'),
      start_time: entry.start_time ? String(entry.start_time).slice(0, 5) : '',
      end_time: entry.end_time ? String(entry.end_time).slice(0, 5) : '',
      room: String(entry.room ?? entry.room_number ?? ''),
    });
    setModalOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setActionError(null);
    if (!form.class_id || !form.subject_id || !form.teacher_id) {
      setActionError('Select a class, subject, and teacher for the timetable entry.');
      return;
    }

    const parsedPeriod = Number(form.period);
    if (form.period.trim() === '' || Number.isNaN(parsedPeriod) || parsedPeriod < 0 || parsedPeriod > 8) {
      setActionError('Period number must be between 0 and 8.');
      return;
    }
    const periodNum = Math.floor(parsedPeriod);

    // Teacher conflict check on same day & period
    const conflict = entries.find((item) => {
      if (editing && String(item.id) === String(editing.id)) return false;
      const sameDay =
        formatDayString(item.day ?? item.day_of_week).toLowerCase() === form.day.toLowerCase();
      const itemPeriod = Number(item.period ?? item.period_number ?? -1);
      const samePeriod = itemPeriod === periodNum;
      const sameTeacher = String(item.teacher_id ?? '') === form.teacher_id;
      return sameDay && samePeriod && sameTeacher;
    });
    if (conflict) {
      setActionError(
        `Schedule conflict: that teacher is already scheduled for ${form.day} Period ${periodNum}.`,
      );
      return;
    }

    setSaving(true);
    try {
      const client = requireSupabase();
      const dayInt = parseDayToInt(form.day);
      const payload = filterPayloadBySchema(
        'timetable',
        {
          class_id: form.class_id,
          subject_id: form.subject_id,
          teacher_id: form.teacher_id,
          day: dayInt,
          period: periodNum,
          period_number: periodNum,
          start_time: form.start_time.trim() || null,
          end_time: form.end_time.trim() || null,
          room_number: form.room.trim() || null,
          room: form.room.trim() || null,
        },
        schema,
      );

      if (editing) {
        const { error: err } = await client.from('timetable').update(payload).eq('id', editing.id);
        if (err) throw err;
        setActionNotice('Timetable slot updated.');
      } else {
        const { error: err } = await client.from('timetable').insert(payload);
        if (err) throw err;
        setActionNotice('Timetable slot added.');
      }

      setModalOpen(false);
      await loadData();
    } catch (err) {
      setActionError(formatSupabaseError(err, 'save timetable entry'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setActionError(null);
    try {
      const client = requireSupabase();
      const { error: err } = await client.from('timetable').delete().eq('id', deleteTarget.id);
      if (err) throw err;
      setDeleteTarget(null);
      setActionNotice('Timetable slot deleted.');
      await loadData();
    } catch (err) {
      setActionError(formatSupabaseError(err, 'delete timetable entry'));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Timetable & Schedules"
        subtitle="Inspect class timetables and teacher schedules with conflict detection."
        actions={
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-2 rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg hover:bg-erp-accent-hover whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>Add Timetable Entry</span>
          </button>
        }
      />

      <div className="mb-5 flex items-center gap-1 rounded-lg border border-erp-border bg-erp-surface-2 p-1 w-fit">
        <button
          type="button"
          onClick={() => {
            setViewMode('class');
            setPage(1);
          }}
          className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
            viewMode === 'class' ? 'bg-erp-surface text-erp-ink shadow-sm' : 'text-erp-ink-2'
          }`}
        >
          Class Timetables
        </button>
        <button
          type="button"
          onClick={() => {
            setViewMode('teacher');
            setPage(1);
          }}
          className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
            viewMode === 'teacher' ? 'bg-erp-surface text-erp-ink shadow-sm' : 'text-erp-ink-2'
          }`}
        >
          Teacher Schedules
        </button>
      </div>

      {actionError && (
        <div className="mb-4">
          <ErrorBanner message={actionError} onDismiss={() => setActionError(null)} />
        </div>
      )}
      {actionNotice && (
        <div className="mb-4 rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/45 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-100">
          {actionNotice}
        </div>
      )}

      {/* Main Timetable Card with Filter Bar, Day Groups, and Pagination */}
      <div className="rounded-xl border border-erp-border bg-erp-surface shadow-[0_1px_2px_rgba(15,41,66,0.03)]">
        {/* Filter Bar */}
        <div className="flex flex-col gap-3 border-b border-erp-border px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={classFilter}
              onChange={(e) => {
                setClassFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm text-erp-ink-2 focus:border-erp-accent focus:outline-none"
              aria-label="Filter by class"
            >
              <option value="all">All Classes</option>
              {classes.map((c) => (
                <option key={String(c.id)} value={String(c.id)}>
                  {getClassLabel(c)}
                </option>
              ))}
            </select>
            <select
              value={subjectFilter}
              onChange={(e) => {
                setSubjectFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm text-erp-ink-2 focus:border-erp-accent focus:outline-none"
              aria-label="Filter by subject"
            >
              <option value="all">All Subjects</option>
              {subjects.map((s) => (
                <option key={String(s.id)} value={String(s.id)}>
                  {s.name ?? s.subject_name}
                </option>
              ))}
            </select>
            <select
              value={teacherFilter}
              onChange={(e) => {
                setTeacherFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm text-erp-ink-2 focus:border-erp-accent focus:outline-none"
              aria-label="Filter by teacher"
            >
              <option value="all">All Teachers</option>
              {teachers.map((t) => (
                <option key={String(t.id)} value={String(t.id)}>
                  {getDisplayName(t)}
                </option>
              ))}
            </select>
            {(classFilter !== 'all' || subjectFilter !== 'all' || teacherFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setClassFilter('all');
                  setSubjectFilter('all');
                  setTeacherFilter('all');
                  setPage(1);
                }}
                className="text-xs font-medium text-erp-accent-text hover:underline"
              >
                Reset Filters
              </button>
            )}
          </div>
          <div className="flex items-center gap-2 text-xs text-erp-muted tabular-nums">
            <span className="rounded bg-erp-surface-2 px-2 py-0.5 font-medium text-erp-ink-2">
              Max 9 records / page
            </span>
            <span>
              Total {totalRecords} {totalRecords === 1 ? 'record' : 'records'}
            </span>
          </div>
        </div>

        {/* Content Body */}
        {error ? (
          <div className="p-6 text-center">
            <p className="text-sm font-medium text-red-800 dark:text-red-200">{error}</p>
            <button
              type="button"
              onClick={() => void loadData()}
              className="mt-3 rounded-lg border border-erp-border bg-erp-surface px-4 py-2 text-xs font-medium text-erp-ink-2 transition-colors hover:bg-erp-surface-hover"
            >
              Retry Query
            </button>
          </div>
        ) : loading ? (
          <div className="divide-y divide-erp-border-subtle p-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="flex items-center gap-4 py-3">
                <div className="h-4 w-1/5 animate-pulse rounded bg-erp-surface-2" />
                <div className="h-4 w-1/4 animate-pulse rounded bg-erp-surface-2" />
                <div className="h-4 w-1/5 animate-pulse rounded bg-erp-surface-2" />
                <div className="h-4 flex-1 animate-pulse rounded bg-erp-surface-2" />
              </div>
            ))}
          </div>
        ) : pagedDayGroups.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <p className="text-base font-semibold text-erp-ink">No timetable entries found</p>
            <p className="mt-1 max-w-md text-sm text-erp-muted">
              No timetable periods match the selected class, subject, or teacher filter.
            </p>
            <button
              type="button"
              onClick={openAdd}
              className="mt-4 inline-flex items-center gap-2 rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg hover:bg-erp-accent-hover"
            >
              <Plus className="h-4 w-4" />
              <span>Add Timetable Entry</span>
            </button>
          </div>
        ) : (
          <div className="divide-y divide-erp-border">
            {pagedDayGroups.map((group) => (
              <div key={group.dayInt} className="p-4 sm:p-5">
                {/* Clearly Separated Day Group Header */}
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-erp-border-subtle pb-2.5">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-erp-accent-soft text-erp-accent-text">
                      <Calendar className="h-4 w-4" />
                    </span>
                    <h3 className="font-semibold text-erp-ink text-sm sm:text-base">
                      {group.dayName}
                    </h3>
                    <span className="rounded-full bg-erp-surface-2 px-2.5 py-0.5 text-xs font-medium text-erp-ink-2 tabular-nums">
                      {group.entries.length} {group.entries.length === 1 ? 'Period' : 'Periods'} on this page
                    </span>
                  </div>
                </div>

                {/* Day Table Row */}
                <div className="overflow-x-auto rounded-lg border border-erp-border-subtle bg-erp-surface">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-erp-border bg-erp-surface-2/75 text-xs font-semibold text-erp-ink-2">
                        <th className="px-4 py-2.5 whitespace-nowrap">Period &amp; Time</th>
                        <th className="px-4 py-2.5 whitespace-nowrap">Class &amp; Section</th>
                        <th className="px-4 py-2.5 whitespace-nowrap">Subject</th>
                        <th className="px-4 py-2.5 whitespace-nowrap">Teacher</th>
                        <th className="px-4 py-2.5 whitespace-nowrap">Room</th>
                        <th className="px-4 py-2.5 text-right whitespace-nowrap">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-erp-border-subtle">
                      {group.entries.map((t, idx) => {
                        const start = t.start_time ? String(t.start_time).slice(0, 5) : '-----';
                        const end = t.end_time ? String(t.end_time).slice(0, 5) : '-----';
                        const timeStr = `${start}–${end}`;
                        const sub = subjectMap.get(String(t.subject_id));
                        const teacher = teacherMap.get(String(t.teacher_id));
                        const cls = classMap.get(String(t.class_id));

                        return (
                          <tr
                            key={String(t.id ?? idx)}
                            className="transition-colors duration-150 hover:bg-erp-surface-hover/90"
                          >
                            <td className="px-4 py-3 whitespace-nowrap">
                              <div className="flex items-center gap-2">
                                <span className="inline-flex items-center rounded-md bg-erp-accent-soft px-2 py-0.5 font-mono text-xs font-semibold text-erp-accent-text tabular-nums">
                                  Period {t.period ?? t.period_number ?? '—'}
                                </span>
                                <span className="inline-flex items-center gap-1 font-mono text-xs text-erp-muted tabular-nums">
                                  <Clock className="h-3 w-3 text-erp-muted" />
                                  {timeStr}
                                </span>
                              </div>
                            </td>
                            <td className="px-4 py-3 font-medium text-erp-ink whitespace-nowrap">
                              {getClassLabel(cls)}
                            </td>
                            <td className="px-4 py-3 text-erp-ink-2 whitespace-nowrap">
                              {sub?.name ?? sub?.subject_name ?? '—'}
                            </td>
                            <td className="px-4 py-3 text-erp-ink-2 whitespace-nowrap">
                              {teacher ? getDisplayName(teacher) : '—'}
                            </td>
                            <td className="px-4 py-3 font-mono text-xs text-erp-ink-2 whitespace-nowrap">
                              {t.room_number ?? t.room ?? '—'}
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center justify-end gap-1">
                                <button
                                  type="button"
                                  onClick={() => openEdit(t)}
                                  className="rounded-lg p-1.5 text-erp-muted hover:bg-erp-surface-hover hover:text-erp-accent-text"
                                  title="Edit slot"
                                  aria-label={`Edit ${group.dayName} Period ${t.period}`}
                                >
                                  <Edit3 className="h-4 w-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(t)}
                                  className="rounded-lg p-1.5 text-erp-muted hover:bg-red-50 dark:hover:bg-red-950/50 hover:text-red-700 dark:hover:text-red-300"
                                  title="Delete slot"
                                  aria-label={`Delete ${group.dayName} Period ${t.period}`}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Previous and Next Pagination Controls */}
        {totalRecords > 0 && (
          <div className="flex flex-col gap-3 border-t border-erp-border px-4 py-3.5 text-xs text-erp-muted sm:flex-row sm:items-center sm:justify-between">
            <span className="tabular-nums">
              Showing <strong className="font-semibold text-erp-ink">{startIndex + 1}</strong>–
              <strong className="font-semibold text-erp-ink">{endIndex}</strong> of{' '}
              <strong className="font-semibold text-erp-ink">{totalRecords}</strong> records across timetable
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={safePage <= 1}
                className="inline-flex items-center gap-1 rounded-lg border border-erp-border bg-erp-surface px-3 py-1.5 font-medium text-erp-ink-2 shadow-sm transition-all hover:bg-erp-surface-hover active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap"
              >
                <ChevronLeft className="h-4 w-4" />
                <span>Previous</span>
              </button>
              <span className="px-2 font-mono tabular-nums text-erp-ink-2">
                Page <strong className="text-erp-ink">{safePage}</strong> of{' '}
                <strong className="text-erp-ink">{totalPages}</strong>
              </span>
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages}
                className="inline-flex items-center gap-1 rounded-lg border border-erp-border bg-erp-surface px-3 py-1.5 font-medium text-erp-ink-2 shadow-sm transition-all hover:bg-erp-surface-hover active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap"
              >
                <span>Next</span>
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      <Modal
        open={modalOpen}
        title={editing ? 'Edit Timetable Slot' : 'Add Timetable Entry'}
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">Class *</label>
              <select
                required
                value={form.class_id}
                onChange={(e) => setForm({ ...form, class_id: e.target.value })}
                className="mt-1 w-full rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              >
                <option value="">Select class</option>
                {classes.map((c) => (
                  <option key={String(c.id)} value={String(c.id)}>
                    {getClassLabel(c)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">Subject *</label>
              <select
                required
                value={form.subject_id}
                onChange={(e) => setForm({ ...form, subject_id: e.target.value })}
                className="mt-1 w-full rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              >
                <option value="">Select subject</option>
                {subjects.map((s) => (
                  <option key={String(s.id)} value={String(s.id)}>
                    {s.name ?? s.subject_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">Teacher *</label>
              <select
                required
                value={form.teacher_id}
                onChange={(e) => setForm({ ...form, teacher_id: e.target.value })}
                className="mt-1 w-full rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              >
                <option value="">Select teacher</option>
                {teachers.map((t) => (
                  <option key={String(t.id)} value={String(t.id)}>
                    {getDisplayName(t)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">Day of Week *</label>
              <select
                value={form.day}
                onChange={(e) => setForm({ ...form, day: e.target.value })}
                className="mt-1 w-full rounded-lg border border-erp-border bg-erp-surface px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              >
                {DAYS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">Period No. (0–8) *</label>
              <input
                type="number"
                min={0}
                max={8}
                required
                value={form.period}
                onChange={(e) => setForm({ ...form, period: e.target.value })}
                className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 font-mono text-sm focus:border-erp-accent focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">Room</label>
              <input
                type="text"
                value={form.room}
                onChange={(e) => setForm({ ...form, room: e.target.value })}
                className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">Start Time (Optional)</label>
              <input
                type="time"
                value={form.start_time}
                onChange={(e) => setForm({ ...form, start_time: e.target.value })}
                className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-erp-ink-2">End Time (Optional)</label>
              <input
                type="time"
                value={form.end_time}
                onChange={(e) => setForm({ ...form, end_time: e.target.value })}
                className="mt-1 w-full rounded-lg border border-erp-border px-3 py-2 text-sm focus:border-erp-accent focus:outline-none"
              />
            </div>
          </div>
          <div className="flex justify-end gap-3 border-t border-erp-border-subtle pt-4">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-erp-border bg-erp-surface px-4 py-2 text-sm font-medium text-erp-ink-2 hover:bg-erp-surface-hover"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-erp-accent px-4 py-2 text-sm font-medium text-erp-accent-fg hover:bg-erp-accent-hover disabled:opacity-60"
            >
              {saving ? 'Saving...' : editing ? 'Save Slot' : 'Create Slot'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Timetable Entry"
        description="Remove this scheduled period from the timetable?"
        confirmLabel="Delete"
        variant="danger"
        loading={deleting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
